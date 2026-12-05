import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Octokit } from '@octokit/rest';
import { runCommand } from '@codepulse-oss/core';
import { createCodePulseServer } from '../server.js';

test('v3.1.1 Public URL import, Pre-Flight estimate, PR Feedback Draft/Submit & Contribute PR routes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-web-v311-'));
  const bareForkDir = path.join(tmpDir, 'fork.git');
  const localCloneDir = path.join(tmpDir, 'external-demo');
  await fs.mkdir(bareForkDir, { recursive: true });
  await fs.mkdir(path.join(localCloneDir, 'src'), { recursive: true });

  await runCommand('git', ['init', '--bare'], { cwd: bareForkDir });
  await runCommand('git', ['init'], { cwd: localCloneDir });
  await runCommand('git', ['config', 'user.email', 'tester@codepulse.dev'], { cwd: localCloneDir });
  await runCommand('git', ['config', 'user.name', 'Tester'], { cwd: localCloneDir });
  await fs.writeFile(path.join(localCloneDir, 'src', 'index.ts'), 'export const v = 1;\n', 'utf8');
  await runCommand('git', ['add', '-A'], { cwd: localCloneDir });
  await runCommand('git', ['commit', '-m', 'init'], { cwd: localCloneDir });
  await fs.writeFile(path.join(localCloneDir, 'src', 'index.ts'), 'export const v = 2;\n', 'utf8');
  const bareUrl = `file://${bareForkDir.replace(/\\/g, '/')}`;
  await runCommand('git', ['config', `url.${bareUrl}.insteadOf`, 'https://github.com/fork-acct/ext-repo.git'], {
    cwd: localCloneDir
  });

  const mockOctokit = {
    pulls: {
      get: async () => ({ data: 'diff --git a/src/index.ts b/src/index.ts' }),
      createReview: async () => ({ data: { id: 505, html_url: 'https://github.com/org/ext-repo/pull/9#pullrequestreview-505' } }),
      create: async () => ({ data: { number: 88, html_url: 'https://github.com/org/ext-repo/pull/88' } })
    },
    repos: {
      createFork: async () => ({ data: { owner: { login: 'fork-acct' }, name: 'ext-repo' } }),
      get: async () => ({ data: { full_name: 'fork-acct/ext-repo' } })
    }
  } as unknown as Octokit;

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true,
    octokitOverride: mockOctokit
  });

  try {
    // 1. Unsafe URL rejected with HTTP 400
    const badImport = await srv.app.inject({
      method: 'POST',
      url: '/api/repos/import-url',
      payload: { url: '--upload-pack=calc' }
    });
    assert.equal(badImport.statusCode, 400);

    // 2. Valid public GitHub PR URL imported cleanly in external_public non-owned mode
    const goodImport = await srv.app.inject({
      method: 'POST',
      url: '/api/repos/import-url',
      payload: { url: 'https://github.com/org/ext-repo/pull/9' }
    });
    assert.equal(goodImport.statusCode, 200);
    const impBody = goodImport.json() as { repo: { id: string; sourceType: string; isOwnedByUser: boolean }; parsed: { prNumber: number } };
    assert.equal(impBody.repo.sourceType, 'external_public');
    assert.equal(impBody.repo.isOwnedByUser, false);
    assert.equal(impBody.parsed.prNumber, 9);

    // 3. Pre-flight estimate by URL works pre-clone
    const estRes = await srv.app.inject({
      method: 'POST',
      url: '/api/jobs/estimate',
      payload: { url: 'https://github.com/org/ext-repo', mode: 'fast' }
    });
    assert.equal(estRes.statusCode, 200);
    assert.equal((estRes.json() as { budget: { isLocalFree: boolean } }).budget.isLocalFree, true);

    // Connect localCloneDir under external_public metadata for Contributor routes
    const repoRec = srv.db.upsertRepo({
      id: impBody.repo.id,
      name: 'org/ext-repo',
      localPath: localCloneDir,
      githubOwner: 'org',
      githubRepo: 'ext-repo',
      sourceType: 'external_public',
      isOwnedByUser: false,
      providerUrl: 'https://github.com/org/ext-repo'
    });

    // Seed a finding so draft PR feedback produces structured output
    const job = srv.db.createJob({ repoId: repoRec.id, target: 'pr', mode: 'debate', prNumber: 9 });
    srv.db.saveFindings(job.id, repoRec.id, [
      {
        id: 'ext-f1',
        severity: 'high',
        confidence: 0.9,
        category: 'logic',
        title: 'Boundary validation missing',
        body: 'Needs explicit validation.',
        file: 'src/index.ts',
        line_start: 1,
        line_end: 1,
        source: 'sast',
        blast_radius: { risk_score: 55, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Add input validation.',
        status: 'open'
      }
    ]);

    const draftRes = await srv.app.inject({
      method: 'POST',
      url: '/api/github/draft-pr-feedback',
      payload: { repoId: repoRec.id, jobId: job.id, findingIds: ['ext-f1'], prNumber: 9 }
    });
    assert.equal(draftRes.statusCode, 200);
    const draftJson = draftRes.json() as { markdown: string; inlineComments: Array<{ path: string; line: number; body: string }> };
    assert.ok(draftJson.markdown.includes('Boundary validation missing'));

    // Reject submit without explicit humanConfirmed
    const unconfirmedSubmit = await srv.app.inject({
      method: 'POST',
      url: '/api/github/submit-pr-feedback',
      payload: { repoId: repoRec.id, prNumber: 9, summaryMarkdown: draftJson.markdown, humanConfirmed: false }
    });
    assert.equal(unconfirmedSubmit.statusCode, 400);

    const confirmedSubmit = await srv.app.inject({
      method: 'POST',
      url: '/api/github/submit-pr-feedback',
      payload: {
        repoId: repoRec.id,
        prNumber: 9,
        summaryMarkdown: draftJson.markdown,
        inlineComments: draftJson.inlineComments,
        humanConfirmed: true
      }
    });
    assert.equal(confirmedSubmit.statusCode, 200);
    assert.equal((confirmedSubmit.json() as { reviewId: number }).reviewId, 505);

    // Check working-changes listing & Contribute PR endpoint
    const wcRes = await srv.app.inject({ method: 'GET', url: `/api/repos/${repoRec.id}/working-changes` });
    assert.equal(wcRes.statusCode, 200);
    const wcJson = wcRes.json() as { changes: Array<{ file: string }> };
    assert.ok(wcJson.changes.some((c) => c.file === 'src/index.ts'));

    const contribRes = await srv.app.inject({
      method: 'POST',
      url: '/api/github/contribute-pr',
      payload: {
        repoId: repoRec.id,
        selectedFiles: ['src/index.ts'],
        branchName: 'codepulse/fix-ext-demo',
        prTitle: 'fix: update v export cleanly',
        prBody: 'Verified clean.',
        humanConfirmed: true
      }
    });
    assert.equal(contribRes.statusCode, 200);
    const contribJson = contribRes.json() as { contributed: boolean; prNumber: number; forkOwner: string };
    assert.equal(contribJson.contributed, true);
    assert.equal(contribJson.prNumber, 88);
    assert.equal(contribJson.forkOwner, 'fork-acct');
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
