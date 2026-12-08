import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../index.js';

test('Onboarding APIs: curated models, AI connection test, Device Flow auth + masking, Repo & PR pickers, and update status', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-onboard-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const envPath = path.join(tmpDir, '.env');

  const prevAiKey = process.env.CODEPULSE_AI_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevGhToken = process.env.GITHUB_TOKEN;

  const mockFetch: typeof fetch = async (url) => {
    const u = String(url);
    let parsedHost = '';
    let parsedPath = '';
    try {
      const parsed = new URL(u);
      parsedHost = parsed.hostname;
      parsedPath = parsed.pathname;
    } catch {
      // ignore non-URL strings
    }
    if (parsedHost === 'generativelanguage.googleapis.com') {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'OK' }] } }],
          usageMetadata: { totalTokenCount: 8 }
        }),
        { status: 200 }
      );
    }
    if (u.includes('/login/device/code')) {
      return new Response(
        JSON.stringify({
          device_code: 'dev-999',
          user_code: 'WXYZ-5678',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5
        }),
        { status: 200 }
      );
    }
    if (u.includes('/login/oauth/access_token')) {
      return new Response(
        JSON.stringify({ access_token: 'ghu_onboard_secret_token_4321' }),
        { status: 200 }
      );
    }
    return new Response('not found', { status: 404 });
  };

  const mockOctokit = {
    repos: {
      listForAuthenticatedUser: async () => ({
        data: [
          {
            id: 1,
            full_name: 'codepulse-oss/CodePulse',
            owner: { login: 'codepulse-oss' },
            name: 'CodePulse',
            private: false,
            default_branch: 'main',
            description: 'CodePulse',
            updated_at: '2026-12-05T00:00:00Z',
            html_url: 'https://github.com/codepulse-oss/CodePulse'
          }
        ]
      })
    },
    pulls: {
      list: async () => ({
        data: [
          {
            number: 44,
            title: 'Add OAuth Device Flow',
            user: { login: 'ymorningstar' },
            head: { ref: 'feat/device-flow', sha: 'sha44' },
            base: { ref: 'main' },
            updated_at: '2026-12-05T01:00:00Z',
            html_url: 'https://github.com/codepulse-oss/CodePulse/pull/44'
          }
        ]
      })
    },
    issues: {
      listComments: async () => ({ data: [] })
    }
  } as unknown as import('@octokit/rest').Octokit;

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    envPath,
    fetchImpl: mockFetch,
    octokitOverride: mockOctokit,
    skipRemoteSync: true,
    pollIntervalSeconds: 0,
    appVersion: '3.2.0'
  });

  try {
    // 1. Models catalog & AI test connection
    const modelsRes = await fetch(`${srv.url}/api/settings/models`);
    const modelsJson = (await modelsRes.json()) as { models: Record<string, string[]> };
    assert.ok(modelsJson.models.gemini?.includes('gemini-2.5-flash'));

    await fetch(`${srv.url}/api/settings/secrets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        apiKey: 'AIzaSyMockOnboardingKey1234567890'
      })
    });
    const testAiRes = await fetch(`${srv.url}/api/settings/test-ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', model: 'gemini-3.8-flash' })
    });
    const testAiJson = (await testAiRes.json()) as { ok: boolean; model: string };
    assert.equal(testAiJson.ok, true);
    assert.equal(testAiJson.model, 'gemini-3.8-flash');

    // 2. GitHub Device Flow OAuth -> saves ghu_ token locally & masks on GET /api/settings
    const startRes = await fetch(`${srv.url}/api/github/device/start`, { method: 'POST', body: '{}' });
    const startJson = (await startRes.json()) as { sessionId: string; userCode: string };
    assert.equal(startJson.userCode, 'WXYZ-5678');

    const pollRes = await fetch(`${srv.url}/api/github/device/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: startJson.sessionId })
    });
    const pollJson = (await pollRes.json()) as { status: string; hasGithubToken: boolean; maskedGithubToken: string };
    assert.equal(pollJson.status, 'authorized');
    assert.equal(pollJson.hasGithubToken, true);
    assert.equal(pollJson.maskedGithubToken, '****4321');

    const savedEnv = await fs.readFile(envPath, 'utf8');
    assert.ok(savedEnv.includes('GITHUB_TOKEN=ghu_onboard_secret_token_4321'));

    // 3. Repo Picker & Open PRs API
    const reposRes = await fetch(`${srv.url}/api/github/repos`);
    const reposJson = (await reposRes.json()) as { repos: Array<{ fullName: string }> };
    assert.equal(reposJson.repos[0]?.fullName, 'codepulse-oss/CodePulse');

    const pullsRes = await fetch(`${srv.url}/api/github/repos/codepulse-oss/CodePulse/pulls`);
    const pullsJson = (await pullsRes.json()) as { pulls: Array<{ number: number; title: string }> };
    assert.equal(pullsJson.pulls[0]?.number, 44);

    // 4. Update status endpoint
    const updRes = await fetch(`${srv.url}/api/app/update-status`);
    const updJson = (await updRes.json()) as { currentVersion: string; status: string };
    assert.equal(updJson.currentVersion, '3.2.0');
    assert.equal(updJson.status, 'up-to-date');
  } finally {
    process.env.CODEPULSE_AI_API_KEY = prevAiKey;
    process.env.GEMINI_API_KEY = prevGeminiKey;
    process.env.GITHUB_TOKEN = prevGhToken;
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
