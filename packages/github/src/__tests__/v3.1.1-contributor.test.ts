import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Octokit } from '@octokit/rest';
import { runCommand, type ReviewFinding } from '@codepulse-oss/core';
import {
  buildEditablePrFeedbackDraft,
  forkFixAndOpenContributionPr,
  parsePublicRepoInput,
  submitHumanReviewedPrFeedback
} from '../index.js';

test('parsePublicRepoInput parses GitHub/GitLab/Bitbucket repo & PR URLs and blocks SSRF/flag-injection', () => {
  const ghRepo = parsePublicRepoInput('https://github.com/codepulse-oss/CodePulse');
  assert.equal(ghRepo.provider, 'github');
  assert.equal(ghRepo.kind, 'repo');
  assert.equal(ghRepo.cloneUrl, 'https://github.com/codepulse-oss/CodePulse.git');
  assert.equal(ghRepo.sourceType, 'external_public');

  const short = parsePublicRepoInput('expressjs/express');
  assert.equal(short.provider, 'github');
  assert.equal(short.fullName, 'expressjs/express');

  const ghPr = parsePublicRepoInput('https://github.com/owner/repo/pull/123');
  assert.equal(ghPr.kind, 'pr');
  assert.equal(ghPr.prNumber, 123);

  const glMr = parsePublicRepoInput('https://gitlab.com/org/platform/api/-/merge_requests/45');
  assert.equal(glMr.provider, 'gitlab');
  assert.equal(glMr.kind, 'pr');
  assert.equal(glMr.owner, 'org/platform');
  assert.equal(glMr.repo, 'api');
  assert.equal(glMr.prNumber, 45);

  const bbPr = parsePublicRepoInput('https://bitbucket.org/acme/web/pull-requests/12');
  assert.equal(bbPr.provider, 'bitbucket');
  assert.equal(bbPr.kind, 'pr');
  assert.equal(bbPr.prNumber, 12);

  // Explicit self-hosted http GitLab allowed ONLY when configured
  const localGl = parsePublicRepoInput('http://gitlab.internal.local/team/app', {
    gitLabBaseUrl: 'http://gitlab.internal.local'
  });
  assert.equal(localGl.provider, 'gitlab');

  // Strict security blocklist (CodeQL clean)
  const maliciousInputs = [
    '--upload-pack=calc',
    'file:///etc/passwd',
    'ext::sh -c id',
    'ssh://git@github.com/a/b.git',
    'git://github.com/a/b.git',
    'http://evil.example.com/a/b',
    'https://user:pass@github.com/a/b',
    'https://github.com/a/b;rm -rf /',
    'https://github.com/a/../secret',
    'https://github.com/a/b?foo=bar',
    'https://169.254.169.254/latest/meta-data/'
  ];
  for (const bad of maliciousInputs) {
    assert.throws(() => parsePublicRepoInput(bad), `Expected rejection for unsafe input: ${bad}`);
  }
});

test('Responsible Contributor Mode: draft & submit human-reviewed PR feedback (mocked Octokit)', async () => {
  const findings: ReviewFinding[] = [
    {
      id: 'f-1',
      severity: 'high',
      confidence: 0.92,
      category: 'security',
      title: 'Missing SQL parameterization in search()',
      body: 'Query interpolates `q` directly into SQL template.',
      file: 'src/search.ts',
      line_start: 14,
      line_end: 14,
      source: 'sast',
      blast_radius: { risk_score: 78, direct_callers: [], affected_tests: [], impacted_files: ['src/search.ts'] },
      recommendation: 'Use bound SQL parameters ($1).',
      patch_suggestion: '- return db.query(`SELECT * FROM t WHERE name = ${q}`);\n+ return db.query("SELECT * FROM t WHERE name = $1", [q]);',
      status: 'open'
    }
  ];

  const draft = buildEditablePrFeedbackDraft({
    owner: 'upstream-org',
    repo: 'sample-lib',
    prNumber: 77,
    findings
  });
  assert.ok(draft.markdown.includes('upstream-org/sample-lib#77'));
  assert.equal(draft.inlineComments.length, 1);
  assert.ok(draft.inlineComments[0]!.body.includes('```suggestion'));

  // Requires explicit humanConfirmed
  let reviewPostedPayload: Record<string, unknown> | null = null;
  const fakeOctokit = {
    pulls: {
      get: async () => ({ data: 'diff --git a/src/search.ts b/src/search.ts\n+ const a = 1;' }),
      createReview: async (payload: Record<string, unknown>) => {
        reviewPostedPayload = payload;
        return { data: { id: 901, html_url: 'https://github.com/upstream-org/sample-lib/pull/77#pullrequestreview-901' } };
      }
    }
  } as unknown as Octokit;

  await assert.rejects(() =>
    submitHumanReviewedPrFeedback({
      octokit: fakeOctokit,
      owner: 'upstream-org',
      repo: 'sample-lib',
      prNumber: 77,
      summaryMarkdown: draft.markdown,
      inlineComments: draft.inlineComments,
      humanConfirmed: false
    })
  );

  const posted = await submitHumanReviewedPrFeedback({
    octokit: fakeOctokit,
    owner: 'upstream-org',
    repo: 'sample-lib',
    prNumber: 77,
    summaryMarkdown: draft.markdown,
    inlineComments: draft.inlineComments,
    humanConfirmed: true
  });
  assert.equal(posted.reviewId, 901);
  assert.equal(posted.inlineCount, 1);
  assert.equal((reviewPostedPayload as { event?: string } | null)?.event, 'COMMENT');
});

test('Responsible Contributor Mode: fork, commit ONLY selected verified files, push transiently & open upstream PR', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-contrib-'));
  const workDir = path.join(tmpDir, 'work');
  const bareForkDir = path.join(tmpDir, 'fork.git');
  try {
    await fs.mkdir(path.join(workDir, 'src'), { recursive: true });
    await fs.mkdir(bareForkDir, { recursive: true });

    await runCommand('git', ['init', '--bare'], { cwd: bareForkDir });
    await runCommand('git', ['init'], { cwd: workDir });
    await runCommand('git', ['config', 'user.email', 'contrib@codepulse.dev'], { cwd: workDir });
    await runCommand('git', ['config', 'user.name', 'Contributor'], { cwd: workDir });

    await fs.writeFile(path.join(workDir, 'src', 'auth.ts'), 'export const bad = eval("1");\n', 'utf8');
    await fs.writeFile(path.join(workDir, 'src', 'unrelated.ts'), 'export const keep = 1;\n', 'utf8');
    await runCommand('git', ['add', '-A'], { cwd: workDir });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: workDir });

    // Edit both files locally; user ONLY selects src/auth.ts for the PR
    await fs.writeFile(path.join(workDir, 'src', 'auth.ts'), 'export const good = 1;\n', 'utf8');
    await fs.writeFile(path.join(workDir, 'src', 'unrelated.ts'), 'export const noise = 2;\n', 'utf8');

    // Redirect push URL cleanly inside isolated temp repo config to local bare fork repo
    const bareUrl = `file://${bareForkDir.replace(/\\/g, '/')}`;
    await runCommand('git', ['config', `url.${bareUrl}.insteadOf`, 'https://github.com/helper-user/upstream-app.git'], {
      cwd: workDir
    });

    let prCreatedPayload: Record<string, unknown> | null = null;
    const mockOctokit = {
      repos: {
        createFork: async () => ({ data: { owner: { login: 'helper-user' }, name: 'upstream-app' } }),
        get: async () => ({ data: { full_name: 'helper-user/upstream-app' } })
      },
      pulls: {
        create: async (payload: Record<string, unknown>) => {
          prCreatedPayload = payload;
          return { data: { number: 42, html_url: 'https://github.com/orig-owner/upstream-app/pull/42' } };
        }
      }
    } as unknown as Octokit;

    const result = await forkFixAndOpenContributionPr({
      octokit: mockOctokit,
      repoPath: workDir,
      upstreamOwner: 'orig-owner',
      upstreamRepo: 'upstream-app',
      defaultBranch: 'main',
      branchName: 'codepulse/fix-eval-auth',
      selectedFiles: ['src/auth.ts'],
      prTitle: 'fix(auth): remove eval() call',
      prBody: 'Verified clean locally.',
      humanConfirmed: true,
      waitForkReadyMs: 0
    });

    assert.equal(result.forkOwner, 'helper-user');
    assert.equal(result.branchName, 'codepulse/fix-eval-auth');
    assert.equal(result.prNumber, 42);
    assert.deepEqual(result.committedFiles, ['src/auth.ts']);
    assert.equal((prCreatedPayload as { head?: string } | null)?.head, 'helper-user:codepulse/fix-eval-auth');

    // Verify commit touched ONLY src/auth.ts and NOT src/unrelated.ts
    const showFiles = await runCommand('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'], { cwd: workDir });
    assert.equal(showFiles.stdout.trim(), 'src/auth.ts');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
