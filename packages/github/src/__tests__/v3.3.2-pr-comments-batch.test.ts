import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Octokit } from '@octokit/rest';
import { CodePulseDatabase, type ReviewFinding, type ReviewOutput } from '@codepulse-oss/core';
import {
  babysitPrThreads,
  clearGitHubAuthCache,
  ensureManagedRepoClone,
  mapFindingsToGitHubPr,
  resolveGitHubAuth
} from '../index.js';

const SAMPLE_DIFF = `diff --git a/src/auth.ts b/src/auth.ts
index 1111111..2222222 100644
--- a/src/auth.ts
+++ b/src/auth.ts
@@ -1,4 +1,6 @@
 export function login(user: string, pass: string) {
+  const sql = \`SELECT * FROM users WHERE name = '\${user}'\`;
+  return eval(pass);
 }
`;

function makeFinding(idx: number, overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id: `f-${idx}`,
    severity: idx <= 12 ? 'critical' : idx <= 25 ? 'high' : 'medium',
    confidence: 0.92,
    category: 'security',
    title: `Security Issue #${idx}`,
    body: `Detailed body for issue #${idx}.`,
    file: idx <= 5 ? 'src/auth.ts' : `src/mod-${idx}.ts`,
    line_start: idx <= 5 ? 2 : 10,
    line_end: idx <= 5 ? 2 : 10,
    source: 'sast',
    rule_id: `CP-RULE-${idx}`,
    blast_radius: { risk_score: 80 - idx, direct_callers: ['apiHandler'], affected_tests: [], impacted_files: [] },
    recommendation: `Fix issue #${idx} safely.`,
    patch_suggestion: idx <= 2 ? '-  return eval(pass);\n+  return JSON.parse(pass);' : undefined,
    status: 'open',
    ...overrides
  };
}

test('v3.3.2 2-Tier PR mapper caps inline comments, builds collapsible ledger + AI prompts & chunks <= 59.5KB', () => {
  const findings = Array.from({ length: 120 }, (_, i) => makeFinding(i + 1));
  const reviewOutput: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'Found 120 security & code quality findings across 100 files.',
    merge_gate: { passed: false, blockers_count: 12, high_count: 13, reason: 'Critical blockers present' },
    findings,
    next_steps: ['Apply parameterized queries']
  };

  const mapped = mapFindingsToGitHubPr(reviewOutput, SAMPLE_DIFF, {
    owner: 'codepulse-oss',
    repo: 'CodePulse',
    commitSha: '1234567890abcdef',
    maxInlineComments: 25
  });

  assert.ok(mapped.inlineComments.length <= 25);
  assert.ok(mapped.inlineComments.some((c) => c.body.includes('```suggestion')));
  assert.ok(mapped.summaryBody.includes('<details>'));
  assert.ok(mapped.summaryBody.includes('flowchart'));
  assert.ok(mapped.summaryBody.length <= 59_500);
  for (const part of mapped.continuationBodies) {
    assert.ok(part.length <= 59_500);
  }
});

test('v3.3.2 babysitPrThreads refuses false resolution when scan audited 0 files', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-baby-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'auth.ts'), 'export function login() { return eval("x"); }\n', 'utf8');

    const repo = db.upsertRepo({ name: 'acme/app', localPath: tmpDir });
    const fEval = makeFinding(1, { id: 'f-eval', evidence: 'eval("x")' });
    const job = db.createJob({ repoId: repo.id, target: 'pr', mode: 'debate', prNumber: 3 });
    db.saveFindings(job.id, repo.id, [fEval]);
    db.upsertPrThread({
      id: 'thr-1',
      repoId: repo.id,
      prNumber: 3,
      findingId: 'f-eval',
      githubCommentId: '555',
      file: 'src/auth.ts',
      line: 1,
      status: 'open',
      lastCommitSha: '0000001',
      roundNumber: 1
    });

    const replyIds: number[] = [];
    const mockOctokit = {
      pulls: {
        createReplyForReviewComment: async ({ comment_id }: { comment_id: number }) => {
          replyIds.push(comment_id);
          return { data: {} };
        }
      }
    } as unknown as Octokit;

    // Incomplete scan (0 audited, 0 findings, 10 eligible) -> MUST NOT resolve!
    const incomplete = await babysitPrThreads({
      db,
      octokit: mockOctokit,
      repoId: repo.id,
      repoPath: tmpDir,
      owner: 'acme',
      repo: 'app',
      prNumber: 3,
      headSha: 'abcdef1234',
      latestReview: {
        verdict: 'approve',
        summary: 'Skipped',
        merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'clean' },
        findings: [],
        next_steps: [],
        pipelineMetrics: {
          stagesCompleted: 2,
          filesAuditedByAi: 0,
          totalEligibleFiles: 10,
          actualTokensUsed: 0,
          agent2VerifiedCount: 0,
          agent2RefutedCount: 0
        }
      },
      prDiffText: '',
      isIncrementalScope: true
    });
    assert.equal(incomplete.resolvedThreads.length, 0);
    assert.equal(replyIds.length, 0);
  } finally {
    db.close();
    clearGitHubAuthCache();
    assert.ok(typeof resolveGitHubAuth === 'function');
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});


test('v3.3.2 Wave-4: ensureManagedRepoClone clears stale .git locks and wipes corrupt .git directories cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-w4-cache-'));
  try {
    const cacheRoot = path.join(tmpDir, 'repos');
    const bareRemote = path.join(tmpDir, 'remote.git');
    await fs.mkdir(bareRemote, { recursive: true });
    execFileSync('git', ['init', '--bare'], { cwd: bareRemote });

    // Seed a working commit via temp seed dir into bareRemote
    const seedDir = path.join(tmpDir, 'seed');
    await fs.mkdir(seedDir, { recursive: true });
    await fs.writeFile(path.join(seedDir, 'README.md'), '# CodePulse Cache Test\n', 'utf8');
    execFileSync('git', ['init'], { cwd: seedDir });
    execFileSync('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: seedDir });
    execFileSync('git', ['config', 'user.name', 'CodePulse'], { cwd: seedDir });
    execFileSync('git', ['add', '.'], { cwd: seedDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: seedDir });
    execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: seedDir });
    execFileSync('git', ['push', 'origin', 'HEAD:refs/heads/main'], { cwd: seedDir });

    // 1. Pre-populate managed clone with stale .git/index.lock + nested refs lock -> must clear & fetch cleanly
    const cloneTarget = path.join(cacheRoot, 'acme', 'demo-app');
    execFileSync('git', ['clone', bareRemote, cloneTarget]);
    await fs.mkdir(path.join(cloneTarget, '.git', 'refs', 'heads'), { recursive: true });
    await fs.writeFile(path.join(cloneTarget, '.git', 'index.lock'), 'stale-pid', 'utf8');
    await fs.writeFile(path.join(cloneTarget, '.git', 'refs', 'heads', 'main.lock'), 'stale-ref', 'utf8');

    const syncedPath = await ensureManagedRepoClone({
      reposCacheRoot: cacheRoot,
      provider: 'github',
      owner: 'acme',
      repo: 'demo-app'
    });
    assert.equal(path.resolve(syncedPath), path.resolve(cloneTarget));
    await assert.rejects(fs.access(path.join(cloneTarget, '.git', 'index.lock')));
    await assert.rejects(fs.access(path.join(cloneTarget, '.git', 'refs', 'heads', 'main.lock')));

    // 2. Corrupt .git directory + aborted fresh clone leaves no broken target directory on disk
    const corruptTarget = path.join(cacheRoot, 'acme', 'corrupt-app');
    await fs.mkdir(path.join(corruptTarget, '.git'), { recursive: true });
    await fs.writeFile(path.join(corruptTarget, '.git', 'HEAD'), 'not-a-valid-head', 'utf8');
    const abortCtrl = new AbortController();
    setTimeout(() => abortCtrl.abort(), 30);
    await assert.rejects(
      ensureManagedRepoClone({
        reposCacheRoot: cacheRoot,
        provider: 'github',
        owner: 'acme',
        repo: 'corrupt-app',
        signal: abortCtrl.signal
      })
    );
    await assert.rejects(fs.access(corruptTarget));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});
