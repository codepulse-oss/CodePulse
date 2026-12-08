import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCommand } from '@codepulse-oss/core';
import { createCodePulseServer } from '../index.js';

test('In-App Key Vault persists secrets to .env only, masks GET /api/settings, and Zero-Port Poller auto-publishes PR review', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-vault-poll-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const envPath = path.join(tmpDir, '.env');
  const repoDir = path.join(tmpDir, 'demo-repo');

  const prevAiKey = process.env.CODEPULSE_AI_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevGhToken = process.env.GITHUB_TOKEN;

  const postedComments: string[] = [];
  const postedReviews: Array<{ event: string; count: number }> = [];

  const mockOctokit = {
    pulls: {
      list: async () => ({
        data: [
          {
            number: 18,
            head: { sha: 'headsha1234', ref: 'feat/checkout' },
            base: { ref: 'main' }
          }
        ]
      }),
      get: async ({ mediaType }: { mediaType?: { format?: string } }) => {
        if (mediaType?.format === 'diff') {
          return {
            data: `diff --git a/src/pay.ts b/src/pay.ts\n--- a/src/pay.ts\n+++ b/src/pay.ts\n@@ -1,1 +1,3 @@\n export const ok = true;\n+export const fee = (a: string) => parseFloat(a) * 0.03;\n`
          };
        }
        return { data: { head: { sha: 'headsha1234', ref: 'feat/checkout' }, base: { ref: 'main' } } };
      },
      createReview: async (args: { event: string; comments?: unknown[] }) => {
        postedReviews.push({ event: args.event, count: args.comments?.length ?? 0 });
        return { data: { id: 1 } };
      }
    },
    issues: {
      listComments: async () => ({ data: [] }),
      createComment: async (args: { body: string }) => {
        postedComments.push(args.body);
        return { data: { id: 99 } };
      },
      updateComment: async (args: { body: string }) => {
        postedComments.push(args.body);
        return { data: { id: 99 } };
      }
    },
    checks: {
      create: async () => ({ data: { id: 1 } })
    }
  } as unknown as import('@octokit/rest').Octokit;

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    envPath,
    octokitOverride: mockOctokit,
    pollIntervalSeconds: 60
  });

  try {
    // Prepare local git repo on main + feat/checkout branch diff
    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await runCommand('git', ['init', '-b', 'main'], { cwd: repoDir });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: repoDir });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: repoDir });
    await fs.writeFile(path.join(repoDir, 'src', 'pay.ts'), 'export const ok = true;\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: repoDir });
    await runCommand('git', ['commit', '-m', 'init main'], { cwd: repoDir });
    await runCommand('git', ['checkout', '-b', 'feat/checkout'], { cwd: repoDir });
    await fs.writeFile(
      path.join(repoDir, 'src', 'pay.ts'),
      'export const ok = true;\nexport const fee = (a: string) => parseFloat(a) * 0.03;\n',
      'utf8'
    );
    await runCommand('git', ['add', '.'], { cwd: repoDir });
    await runCommand('git', ['commit', '-m', 'add fee'], { cwd: repoDir });

    // 1. Save secrets via In-App Key Vault
    const vaultRes = await fetch(`${srv.url}/api/settings/secrets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'gemini',
        model: 'gemini-2.5-pro',
        apiKey: 'AIzaSyTestVaultKey9876543210987654321',
        githubToken: 'ghp_TestVaultToken1234567890abcdef1234'
      })
    });
    assert.equal(vaultRes.status, 200);
    const savedEnv = await fs.readFile(envPath, 'utf8');
    assert.ok(savedEnv.includes('GEMINI_API_KEY=AIzaSyTestVaultKey9876543210987654321'));
    assert.ok(savedEnv.includes('GITHUB_TOKEN=ghp_TestVaultToken1234567890abcdef1234'));

    // GET /api/settings must mask secrets strictly with ****
    const settingsRes = await fetch(`${srv.url}/api/settings`);
    const settingsJson = (await settingsRes.json()) as {
      hasApiKey: boolean;
      maskedKey: string;
      hasGithubToken: boolean;
      maskedGithubToken: string;
    };
    assert.equal(settingsJson.hasApiKey, true);
    assert.equal(settingsJson.hasGithubToken, true);
    assert.equal((settingsJson as unknown as { autoScanOpenPrsOnPoll?: boolean }).autoScanOpenPrsOnPoll, false);
    assert.ok(settingsJson.maskedKey.startsWith('****'));
    assert.ok(settingsJson.maskedGithubToken.startsWith('****'));
    assert.ok(!JSON.stringify(settingsJson).includes('AIzaSyTestVaultKey'));
    assert.ok(!JSON.stringify(settingsJson).includes('ghp_TestVaultToken'));

    // Explicitly turn Auto-Review PRs OFF -> poll notifies pending PRs without silent scan
    await fetch(`${srv.url}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoScanOpenPrsOnPoll: false })
    });

    // 2. Connect GitHub repo + trigger poll while autoScanOpenPrsOnPoll = false
    await fetch(`${srv.url}/api/repos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'codepulse-oss/CodePulse',
        localPath: repoDir,
        githubOwner: 'ymorningstar',
        githubRepo: 'CodePulse'
      })
    });

    const notifyPollRes = await fetch(`${srv.url}/api/github/poll-now`, { method: 'POST', body: '{}' });
    assert.equal(notifyPollRes.status, 200);
    const notifyJson = (await notifyPollRes.json()) as {
      ok: boolean;
      polledRepos: number;
      triggersCount: number;
      pendingPrs: Array<{ key: string; prNumber: number }>;
    };
    assert.equal(notifyJson.ok, true);
    assert.equal(notifyJson.polledRepos, 1);
    assert.equal(notifyJson.triggersCount, 1);
    assert.equal(notifyJson.pendingPrs.length, 1);
    assert.equal(notifyJson.pendingPrs[0]?.prNumber, 18);
    assert.equal(srv.db.listJobs(5).length, 0, 'Must NOT enqueue silent background jobs while autoScanOpenPrsOnPoll=false');

    // Click Review Now on the pending PR notice -> enqueues & auto-publishes
    const reviewRes = await fetch(`${srv.url}/api/github/pending-prs/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ all: true })
    });
    assert.equal(reviewRes.status, 200);
    const reviewJson = (await reviewRes.json()) as { ok: boolean; enqueued: number; pendingPrs: unknown[] };
    assert.equal(reviewJson.enqueued, 1);
    assert.equal(reviewJson.pendingPrs.length, 0);

    // Wait briefly for queued job + auto-publish callback
    const jobs = srv.db.listJobs(5);
    assert.ok(jobs[0]?.id);
    await srv.queue.waitForJob(jobs[0]!.id, 30_000);
    await new Promise((r) => setTimeout(r, 150));

    assert.ok(postedComments.length >= 1, 'Expected auto-published PR summary comment');
    assert.ok(postedComments[0]!.includes('CodePulse Review Summary'));
    assert.ok(postedReviews.length >= 1, 'Expected auto-published inline PR review');
  } finally {
    process.env.CODEPULSE_AI_API_KEY = prevAiKey;
    process.env.GEMINI_API_KEY = prevGeminiKey;
    process.env.GITHUB_TOKEN = prevGhToken;
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
