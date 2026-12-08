import fs from 'node:fs/promises';
import path from 'node:path';
import type { Octokit } from '@octokit/rest';
import {
  maskSecrets,
  parseUnifiedDiff,
  safeResolveInside,
  toPosixPath,
  type CodePulseDatabase,
  type PrThreadRecord,
  type ReviewOutput
} from '@codepulse-oss/core';

export interface BabysitResult {
  checkedThreads: number;
  resolvedThreads: string[];
  stillOpenThreads: string[];
}

/**
 * PR Thread Babysitter (`babysit-pr` pattern from `review-skills`):
 * Tracks open review threads across PR commit rounds, verifies whether new commits
 * actually resolved each finding in the latest review, posts evidence-backed replies
 * citing the commit SHA, and updates `pr_threads`.
 */
export async function babysitPrThreads(options: {
  db: CodePulseDatabase;
  octokit?: Octokit;
  repoId: string;
  repoPath?: string;
  owner: string;
  repo: string;
  prNumber: number;
  headSha: string;
  latestReview: ReviewOutput;
  prDiffText: string;
  isIncrementalScope?: boolean;
}): Promise<BabysitResult> {
  const { db, octokit, repoId, repoPath, owner, repo, prNumber, headSha, latestReview, prDiffText, isIncrementalScope = false } = options;

  const existingThreads = db.listPrThreads(repoId, prNumber);
  const diffFiles = parseUnifiedDiff(prDiffText);
  const diffByFile = new Map(diffFiles.map((f) => [toPosixPath(f.newPath), f]));

  const activeFindingsByKey = new Set(
    latestReview.findings
      .filter((f) => f.status !== 'verified_fixed' && f.status !== 'dismissed')
      .map((f) => `${toPosixPath(f.file)}:${f.rule_id ?? f.title.toLowerCase()}`)
  );

  const resolvedThreads: string[] = [];
  const stillOpenThreads: string[] = [];

  for (const thread of existingThreads) {
    if (thread.status === 'resolved') continue;

    const linkedFinding = thread.findingId ? db.getFinding(thread.findingId) : null;
    const key = linkedFinding
      ? `${toPosixPath(linkedFinding.file)}:${linkedFinding.rule_id ?? linkedFinding.title.toLowerCase()}`
      : null;

    const fileChangedInLatestDiff = diffByFile.has(toPosixPath(thread.file));
    const stillPresentInLatestReview =
      (key && activeFindingsByKey.has(key)) ||
      latestReview.findings.some(
        (f) =>
          toPosixPath(f.file) === toPosixPath(thread.file) &&
          Math.abs(f.line_start - thread.line) <= 5 &&
          f.status !== 'verified_fixed'
      );

    let verifiedAbsentOnDisk = false;
    if (!fileChangedInLatestDiff && repoPath && linkedFinding?.evidence) {
      try {
        const absFile = safeResolveInside(path.resolve(repoPath), thread.file);
        const diskContent = await fs.readFile(absFile, 'utf8');
        verifiedAbsentOnDisk = !diskContent.includes(linkedFinding.evidence.trim());
      } catch {
        verifiedAbsentOnDisk = true; // File removed on HEAD
      }
    }

    const totalEligible = latestReview.pipelineMetrics?.totalEligibleFiles ?? 0;
    const auditedByAi = latestReview.pipelineMetrics?.filesAuditedByAi ?? 0;
    const scanIncomplete =
      latestReview.findings.length === 0 &&
      totalEligible > 0 &&
      auditedByAi === 0 &&
      !verifiedAbsentOnDisk;

    const canMarkResolved = !scanIncomplete && (isIncrementalScope
      ? !stillPresentInLatestReview && (fileChangedInLatestDiff || verifiedAbsentOnDisk)
      : !stillPresentInLatestReview && (fileChangedInLatestDiff || verifiedAbsentOnDisk || Boolean(linkedFinding)));

    if (canMarkResolved) {
      db.upsertPrThread({
        ...thread,
        status: 'resolved',
        lastCommitSha: headSha,
        roundNumber: thread.roundNumber + 1
      });
      if (thread.findingId) {
        db.updateFindingStatus(thread.findingId, 'verified_fixed');
      }
      resolvedThreads.push(thread.id);

      if (octokit && thread.githubCommentId && /^\d+$/.test(thread.githubCommentId)) {
        try {
          await octokit.pulls.createReplyForReviewComment({
            owner,
            repo,
            pull_number: prNumber,
            comment_id: Number(thread.githubCommentId),
            body: maskSecrets(
              `Verified resolved on commit \`${headSha.slice(0, 7)}\`. The finding at \`${thread.file}:${thread.line}\` no longer reproduces in the latest scan.`
            )
          });
        } catch {
          // Best-effort reply
        }
      }
    } else {
      db.upsertPrThread({
        ...thread,
        status: 'still_open',
        lastCommitSha: headSha,
        roundNumber: thread.roundNumber + 1
      });
      stillOpenThreads.push(thread.id);
    }
  }

  // Register any newly opened findings into pr_threads for future rounds
  for (const finding of latestReview.findings) {
    if (finding.status === 'verified_fixed' || finding.status === 'dismissed') continue;
    const threadId = `${repoId}:pr${prNumber}:${finding.id}`;
    const alreadyTracked = existingThreads.some((t) => t.id === threadId || t.findingId === finding.id);
    if (!alreadyTracked) {
      const record: Omit<PrThreadRecord, 'updatedAt'> = {
        id: threadId,
        repoId,
        prNumber,
        githubCommentId: null,
        file: toPosixPath(finding.file),
        line: finding.line_start,
        findingId: finding.id,
        status: 'open',
        lastCommitSha: headSha,
        roundNumber: 1
      };
      db.upsertPrThread(record);
    }
  }

  return {
    checkedThreads: existingThreads.length,
    resolvedThreads,
    stillOpenThreads
  };
}

/**
 * Auto-resolve outdated CodePulse PR review comments & threads directly when `/revalidate`
 * confirms those finding IDs as `verified_fixed`.
 */
export async function autoResolveRevalidatedThreads(options: {
  db: CodePulseDatabase;
  octokit?: Octokit;
  repoId: string;
  owner?: string;
  repo?: string;
  prNumber?: number;
  verifiedFixedIds: string[];
}): Promise<{ resolvedThreadIds: string[]; repliedCommentsCount: number }> {
  const { db, octokit, repoId, owner, repo, prNumber, verifiedFixedIds } = options;
  const fixedSet = new Set(verifiedFixedIds);
  if (fixedSet.size === 0) return { resolvedThreadIds: [], repliedCommentsCount: 0 };

  const threads = db.listPrThreads(repoId, prNumber ?? 0);
  const resolvedThreadIds: string[] = [];
  let repliedCommentsCount = 0;

  for (const t of threads) {
    if (t.status === 'resolved' || !t.findingId || !fixedSet.has(t.findingId)) continue;
    db.upsertPrThread({
      ...t,
      status: 'resolved',
      roundNumber: t.roundNumber + 1
    });
    resolvedThreadIds.push(t.id);

    if (octokit && owner && repo && prNumber && t.githubCommentId && /^\d+$/.test(t.githubCommentId)) {
      try {
        await octokit.pulls.createReplyForReviewComment({
          owner,
          repo,
          pull_number: prNumber,
          comment_id: Number(t.githubCommentId),
          body: `✅ Auto-resolved by CodePulse \`revalidate\`: Finding \`${t.findingId}\` at \`${t.file}:${t.line}\` is confirmed \`verified_fixed\`.`
        });
        repliedCommentsCount += 1;
      } catch {
        // Best-effort GitHub thread reply
      }
    }
  }

  return { resolvedThreadIds, repliedCommentsCount };
}
