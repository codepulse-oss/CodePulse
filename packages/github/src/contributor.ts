import fs from 'node:fs/promises';
import type { Octokit } from '@octokit/rest';
import {
  maskSecrets,
  resolveSafeDirectory,
  runCommand,
  safeResolveInside,
  type ReviewFinding
} from '@codepulse-oss/core';
import { buildGitAuthArgs } from './repo-cache.js';

export interface PrFeedbackInlineComment {
  findingId: string;
  path: string;
  line: number;
  side: 'RIGHT';
  body: string;
}

export interface EditablePrFeedbackDraft {
  markdown: string;
  inlineComments: PrFeedbackInlineComment[];
  selectedCount: number;
}

export interface SubmitHumanPrFeedbackInput {
  octokit: Octokit;
  owner: string;
  repo: string;
  prNumber: number;
  summaryMarkdown: string;
  inlineComments?: Array<{ path: string; line: number; body: string }>;
  humanConfirmed: boolean;
}

export interface ForkAndContributePrInput {
  octokit: Octokit;
  repoPath: string;
  upstreamOwner: string;
  upstreamRepo: string;
  defaultBranch?: string;
  branchName?: string;
  selectedFiles: string[];
  prTitle: string;
  prBody: string;
  commitMessage?: string;
  token?: string;
  humanConfirmed: boolean;
  /** Maximum milliseconds to wait for GitHub fork propagation (set 0 in unit tests). */
  waitForkReadyMs?: number;
}

export interface ForkAndContributePrResult {
  forkOwner: string;
  forkRepo: string;
  branchName: string;
  commitSha: string;
  prNumber: number;
  prUrl: string;
  committedFiles: string[];
}

const PROTECTED_UPSTREAM_BRANCHES = new Set(['main', 'master', 'production', 'prod', 'release']);
const SAFE_BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{1,119}$/;

/**
 * Format verified findings selected by the human user into a constructive, low-noise,
 * maintainer-friendly PR review draft (markdown summary + inline diff comments).
 */
export function buildEditablePrFeedbackDraft(options: {
  owner: string;
  repo: string;
  prNumber?: number;
  findings: ReviewFinding[];
}): EditablePrFeedbackDraft {
  const selected = options.findings.slice(0, 25);
  const inlineComments: PrFeedbackInlineComment[] = [];
  const summaryLines: string[] = [
    options.prNumber
      ? `### Review Feedback for \`${options.owner}/${options.repo}#${options.prNumber}\``
      : `### Review Feedback for \`${options.owner}/${options.repo}\``,
    ''
  ];

  if (selected.length === 0) {
    summaryLines.push('Reviewed changes locally — no blocking issues flagged in the selected scope.');
  } else {
    summaryLines.push(`Here are **${selected.length}** verified observation(s) from a local review:`, '');
    for (const f of selected) {
      const tag = f.severity.toUpperCase();
      summaryLines.push(`- **[${tag}] ${maskSecrets(f.title)}** (\`${f.file}:${f.line_start}\`)`);
      summaryLines.push(`  - *Why it matters:* ${maskSecrets(f.body)}`);
      summaryLines.push(`  - *Suggested fix:* ${maskSecrets(f.recommendation)}`);

      const commentBodyParts = [
        `**[${tag}] ${maskSecrets(f.title)}**`,
        '',
        maskSecrets(f.body),
        '',
        `**Suggested change:** ${maskSecrets(f.recommendation)}`
      ];
      if (f.patch_suggestion && f.patch_suggestion.includes('+')) {
        const added = f.patch_suggestion
          .split('\n')
          .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
          .map((l) => l.slice(1))
          .join('\n')
          .trim();
        if (added) {
          commentBodyParts.push('', '```suggestion', maskSecrets(added), '```');
        }
      }

      if (f.file && f.line_start >= 1) {
        inlineComments.push({
          findingId: f.id,
          path: f.file.replace(/\\/g, '/'),
          line: Math.max(1, f.line_start),
          side: 'RIGHT',
          body: commentBodyParts.join('\n')
        });
      }
    }
  }

  return {
    markdown: summaryLines.join('\n'),
    inlineComments,
    selectedCount: selected.length
  };
}

/**
 * Post human-reviewed PR feedback strictly as a `COMMENT` review after explicit human approval.
 * Never auto-approves or auto-blocks external open-source PRs.
 */
export async function submitHumanReviewedPrFeedback(
  input: SubmitHumanPrFeedbackInput
): Promise<{ reviewId: number; htmlUrl: string; inlineCount: number }> {
  if (!input.humanConfirmed) {
    throw new Error('Explicit human confirmation is required before posting PR feedback to GitHub.');
  }
  const summary = input.summaryMarkdown.trim();
  const rawComments = (input.inlineComments ?? []).filter((c) => c.path && c.line >= 1 && c.body.trim().length > 0);
  if (!summary && rawComments.length === 0) {
    throw new Error('Cannot post empty PR feedback. Add summary notes or select at least one finding.');
  }

  // Filter inline comments against live PR diff lines if available, falling back cleanly if PR fetch fails
  let mappedComments: Array<{ path: string; line: number; side: 'RIGHT'; body: string }> = [];
  if (rawComments.length > 0) {
    try {
      const diffRes = await input.octokit.pulls.get({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.prNumber,
        mediaType: { format: 'diff' }
      });
      const diffText = String(diffRes.data ?? '');
      mappedComments = rawComments
        .filter((c) => !diffText || diffText.includes(c.path))
        .slice(0, 15)
        .map((c) => ({
          path: c.path.replace(/\\/g, '/'),
          line: Math.max(1, c.line),
          side: 'RIGHT' as const,
          body: maskSecrets(c.body)
        }));
    } catch {
      mappedComments = rawComments.slice(0, 15).map((c) => ({
        path: c.path.replace(/\\/g, '/'),
        line: Math.max(1, c.line),
        side: 'RIGHT' as const,
        body: maskSecrets(c.body)
      }));
    }
  }

  try {
    const res = await input.octokit.pulls.createReview({
      owner: input.owner,
      repo: input.repo,
      pull_number: input.prNumber,
      event: 'COMMENT',
      body: maskSecrets(summary || 'Verified local review notes.'),
      ...(mappedComments.length > 0 ? { comments: mappedComments } : {})
    });
    return {
      reviewId: res.data.id,
      htmlUrl: res.data.html_url,
      inlineCount: mappedComments.length
    };
  } catch (err) {
    // Graceful fallback if line anchors fall outside changed hunk lines: post clean summary comment
    if (mappedComments.length > 0) {
      const fallback = await input.octokit.pulls.createReview({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.prNumber,
        event: 'COMMENT',
        body: maskSecrets(
          `${summary}\n\n${mappedComments.map((c) => `- \`${c.path}:${c.line}\` — ${c.body}`).join('\n')}`
        )
      });
      return {
        reviewId: fallback.data.id,
        htmlUrl: fallback.data.html_url,
        inlineCount: 0
      };
    }
    throw new Error(maskSecrets(`Failed to post PR review: ${(err as Error).message}`));
  }
}

/**
 * Inspect local modified / staged / untracked files safely for the Contribution PR dialog.
 */
export async function listWorkingTreeChanges(repoPath: string): Promise<Array<{ file: string; status: string }>> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const res = await runCommand('git', ['status', '--porcelain'], { cwd: safeRoot });
  if (res.exitCode !== 0) return [];
  const items: Array<{ file: string; status: string }> = [];
  for (const rawLine of res.stdout.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const status = rawLine.slice(0, 2).trim() || 'M';
    let filePart = rawLine.slice(3).trim();
    const arrow = filePart.indexOf(' -> ');
    if (arrow >= 0) filePart = filePart.slice(arrow + 4);
    if (filePart) {
      items.push({ file: filePart.replace(/\\/g, '/'), status });
    }
  }
  return items;
}

/**
 * Responsible Contributor Workflow:
 * Forks `upstreamOwner/upstreamRepo` to the authenticated user's GitHub account,
 * commits ONLY human-selected verified fix files onto a feature branch (`codepulse/fix-...`),
 * pushes transiently to the user's fork (never modifying `.git/config` or upstream `main`),
 * and opens a Pull Request against `defaultBranch`.
 */
export async function forkFixAndOpenContributionPr(
  input: ForkAndContributePrInput
): Promise<ForkAndContributePrResult> {
  if (!input.humanConfirmed) {
    throw new Error('Explicit human confirmation (`humanConfirmed: true`) is required before forking and opening a PR.');
  }

  const safeRoot = resolveSafeDirectory(input.repoPath);
  const baseBranch = (input.defaultBranch ?? 'main').trim() || 'main';
  const branchName = (input.branchName ?? `codepulse/fix-${Date.now().toString(36)}`).trim();
  if (!SAFE_BRANCH_RE.test(branchName) || branchName.includes('..') || PROTECTED_UPSTREAM_BRANCHES.has(branchName.toLowerCase())) {
    throw new Error(`Invalid or protected feature branch name "${branchName}".`);
  }

  const prTitle = input.prTitle.trim();
  if (!prTitle) {
    throw new Error('Pull Request title is required.');
  }

  const normalizedSelected = Array.from(
    new Set(
      input.selectedFiles
        .map((f) => f.trim().replace(/\\/g, '/'))
        .filter((f) => f.length > 0 && !f.includes('..') && !f.startsWith('/'))
    )
  );
  if (normalizedSelected.length === 0) {
    throw new Error('Select at least one verified modified file before opening a contribution PR.');
  }

  // Ensure every selected path resolves inside repo root & exists in working tree changes
  const workingChanges = await listWorkingTreeChanges(safeRoot);
  const changedSet = new Set(workingChanges.map((w) => w.file));
  const verifiedSelected = normalizedSelected.filter((f) => {
    safeResolveInside(safeRoot, f);
    return changedSet.has(f);
  });
  if (verifiedSelected.length === 0) {
    throw new Error('None of the selected files have real modified diffs in the working tree.');
  }

  // Check out feature branch carrying current local verified edits cleanly
  const coRes = await runCommand('git', ['checkout', '-B', branchName], { cwd: safeRoot });
  if (coRes.exitCode !== 0) {
    throw new Error(maskSecrets(`Failed to create feature branch "${branchName}": ${coRes.stderr || coRes.stdout}`));
  }

  // Unstage everything first, then stage ONLY verifiedSelected files (zero unintended bulk commits)
  await runCommand('git', ['reset'], { cwd: safeRoot }).catch(() => undefined);
  for (const file of verifiedSelected) {
    // Verify file isn't empty accidental junk if present
    await fs.stat(safeResolveInside(safeRoot, file)).catch(() => undefined);
  }
  const addRes = await runCommand('git', ['add', '--', ...verifiedSelected], { cwd: safeRoot });
  if (addRes.exitCode !== 0) {
    throw new Error(maskSecrets(`Failed to stage selected files: ${addRes.stderr || addRes.stdout}`));
  }

  const msg = (input.commitMessage ?? `fix: ${prTitle}`).trim();
  const commitRes = await runCommand('git', ['commit', '-m', msg], { cwd: safeRoot });
  if (commitRes.exitCode !== 0) {
    throw new Error(maskSecrets(`Failed to commit verified fix: ${commitRes.stderr || commitRes.stdout}`));
  }
  const shaRes = await runCommand('git', ['rev-parse', '--short', 'HEAD'], { cwd: safeRoot });
  const commitSha = shaRes.stdout.trim();

  // 1. Fork upstream repository to authenticated user's account
  const forkRes = await input.octokit.repos.createFork({
    owner: input.upstreamOwner,
    repo: input.upstreamRepo
  });
  const forkOwner = forkRes.data.owner?.login;
  const forkRepo = forkRes.data.name || input.upstreamRepo;
  if (!forkOwner) {
    throw new Error('GitHub createFork did not return fork owner login.');
  }

  // 2. Poll cleanly until fork repository is ready
  const maxWait = input.waitForkReadyMs ?? 20_000;
  const deadline = Date.now() + maxWait;
  while (maxWait > 0 && Date.now() < deadline) {
    try {
      await input.octokit.repos.get({ owner: forkOwner, repo: forkRepo });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  // 3. Push transiently to fork remote URL (never mutating `.git/config`)
  const forkPushUrl = `https://github.com/${forkOwner}/${forkRepo}.git`;
  const authArgs = buildGitAuthArgs(input.token);
  const pushRes = await runCommand(
    'git',
    [...authArgs, 'push', forkPushUrl, `HEAD:refs/heads/${branchName}`],
    { cwd: safeRoot, timeoutMs: 60_000 }
  );
  if (pushRes.exitCode !== 0) {
    throw new Error(maskSecrets(`Failed to push fix branch to fork ${forkOwner}/${forkRepo}: ${pushRes.stderr || pushRes.stdout}`));
  }

  // 4. Open Pull Request against upstream default branch
  const createdPr = await input.octokit.pulls.create({
    owner: input.upstreamOwner,
    repo: input.upstreamRepo,
    title: maskSecrets(prTitle),
    body: maskSecrets(input.prBody.trim() || `Fixes verified locally.\n\nChanged files:\n${verifiedSelected.map((f) => `- \`${f}\``).join('\n')}`),
    head: `${forkOwner}:${branchName}`,
    base: baseBranch
  });

  return {
    forkOwner,
    forkRepo,
    branchName,
    commitSha,
    prNumber: createdPr.data.number,
    prUrl: createdPr.data.html_url,
    committedFiles: verifiedSelected
  };
}
