import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRepoOctokitClient, formatGitHubAuthErrorGuidance, clearGitHubAppInstallationCache } from '@codepulse-oss/github';
import { createCodePulseServer } from '../index.js';

test('GitHub App 1-Click Manifest flow, .env persistence, and timing-safe webhook signature verification', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-ghapp-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const envPath = path.join(tmpDir, '.env');

  const prevAppId = process.env.GITHUB_APP_ID;
  const prevSecret = process.env.GITHUB_WEBHOOK_SECRET;
  const prevKey = process.env.GITHUB_APP_PRIVATE_KEY;

  const mockFetch: typeof fetch = async (url) => {
    assert.ok(String(url).includes('/app-manifests/mock-code-123/conversions'));
    return new Response(
      JSON.stringify({
        id: 987654,
        slug: 'codepulse-bot',
        webhook_secret: 'whsec_test_secret_xyz',
        pem: '-----BEGIN RSA PRIVATE KEY-----\nMOCKKEYDATA\n-----END RSA PRIVATE KEY-----\n',
        html_url: 'https://github.com/apps/codepulse-bot'
      }),
      { status: 201 }
    );
  };

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    envPath,
    fetchImpl: mockFetch,
    skipRemoteSync: true
  });

  try {
    // 1. GET /api/github/app-manifest JSON & HTML
    const manifestJsonRes = await fetch(`${srv.url}/api/github/app-manifest?format=json&baseUrl=https://cp.example.com`);
    assert.equal(manifestJsonRes.status, 200);
    const manifest = (await manifestJsonRes.json()) as {
      default_permissions: Record<string, string>;
      default_events: string[];
      redirect_url: string;
    };
    assert.equal(manifest.default_permissions.pull_requests, 'write');
    assert.equal(manifest.default_permissions.checks, 'write');
    assert.ok(manifest.default_events.includes('pull_request'));
    assert.equal(manifest.redirect_url, 'https://cp.example.com/api/github/app-callback');

    const manifestHtmlRes = await fetch(`${srv.url}/api/github/app-manifest`);
    assert.equal(manifestHtmlRes.status, 200);
    const html = await manifestHtmlRes.text();
    assert.ok(html.includes('action="https://github.com/settings/apps/new"'));

    // 2. GET /api/github/app-callback persists credentials into .env ONLY, hydrates memory, & shows 1-click Install button
    const cbRes = await fetch(`${srv.url}/api/github/app-callback?code=mock-code-123`);
    assert.equal(cbRes.status, 200);
    const cbHtml = await cbRes.text();
    assert.ok(cbHtml.includes('https://github.com/apps/codepulse-bot/installations/new'));
    assert.equal(process.env.GITHUB_APP_ID, '987654');
    assert.equal(process.env.GITHUB_APP_SLUG, 'codepulse-bot');
    const savedEnv = await fs.readFile(envPath, 'utf8');
    assert.ok(savedEnv.includes('GITHUB_APP_ID=987654'));
    assert.ok(savedEnv.includes('GITHUB_WEBHOOK_SECRET=whsec_test_secret_xyz'));
    assert.ok(savedEnv.includes('GITHUB_APP_PRIVATE_KEY='));

    // 2b. When GitHub App is configured without an installationId (e.g. non-installed repo), cleanly falls back to PAT + formats 403 guidance
    const prevPat = process.env.GITHUB_TOKEN;
    try {
      clearGitHubAppInstallationCache();
      process.env.GITHUB_TOKEN = 'ghp_fallback_token_test';
      const fallbackClient = await createRepoOctokitClient({ preferUserAuth: true });
      assert.equal(fallbackClient?.authMode, 'pat');
      assert.equal(fallbackClient?.token, 'ghp_fallback_token_test');

      // Manual credentials without installationId fallback gracefully to PAT instead of throwing
      const appFallback = await createRepoOctokitClient({
        overrides: { mode: 'github_app', appId: '987654', privateKey: 'invalid-or-uninstalled' }
      });
      assert.equal(appFallback?.authMode, 'pat');
    } finally {
      process.env.GITHUB_TOKEN = prevPat;
    }
    const guidance = formatGitHubAuthErrorGuidance(new Error('Resource not accessible by integration'), {
      owner: 'codepulse-oss',
      repo: 'CodePulse',
      appSlug: 'codepulse-bot'
    });
    assert.ok(guidance.includes('403'));
    assert.ok(guidance.includes('https://github.com/apps/codepulse-bot/installations/new'));

    // 3. POST /api/webhooks/github rejects invalid signature (401) and accepts valid HMAC-SHA256
    const payload = JSON.stringify({
      action: 'opened',
      pull_request: { number: 12, head: { sha: 'abc123', ref: 'feat/test' }, base: { ref: 'main' } },
      repository: { name: 'CodePulse', owner: { login: 'codepulse-oss' }, default_branch: 'main' }
    });

    const badSigRes = await fetch(`${srv.url}/api/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'pull_request',
        'x-github-delivery': 'deliv-1',
        'x-hub-signature-256': 'sha256=0000000000000000000000000000000000000000000000000000000000000000'
      },
      body: payload
    });
    assert.equal(badSigRes.status, 401);

    const validSig =
      'sha256=' + crypto.createHmac('sha256', 'whsec_test_secret_xyz').update(payload).digest('hex');
    const goodSigRes = await fetch(`${srv.url}/api/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'pull_request',
        'x-github-delivery': 'deliv-2',
        'x-hub-signature-256': validSig
      },
      body: payload
    });
    assert.equal(goodSigRes.status, 200);
  } finally {
    process.env.GITHUB_APP_ID = prevAppId;
    process.env.GITHUB_WEBHOOK_SECRET = prevSecret;
    process.env.GITHUB_APP_PRIVATE_KEY = prevKey;
    delete process.env.GITHUB_APP_SLUG;
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
