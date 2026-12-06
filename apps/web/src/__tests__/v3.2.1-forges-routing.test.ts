import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCodePulseServer } from '../index.js';

test('v3.2.1 routes: 6 Git Forges registry, webhook HMAC verification, stageRouting, fallbackChain & soundFx settings', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-v321-web-'));
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('gitlab.example.com/api/v4/user')) {
      return new Response(JSON.stringify({ username: 'gl-reviewer', name: 'GL Reviewer' }), { status: 200 });
    }
    if (url.includes('codeberg.org/api/v1/user')) {
      return new Response(JSON.stringify({ login: 'codeberg-bot', full_name: 'Codeberg Bot' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    envPath: path.join(tmpDir, '.env'),
    skipRemoteSync: true,
    pollIntervalSeconds: 0,
    fetchImpl: mockFetch
  });

  const prevGitlabSecret = process.env.GITLAB_WEBHOOK_SECRET;
  const prevGiteaSecret = process.env.GITEA_WEBHOOK_SECRET;
  try {
    // 1. Forge registry lists all 6 providers + setup guides
    const forgesRes = await fetch(`${srv.url}/api/forges`);
    assert.equal(forgesRes.status, 200);
    const forgesJson = (await forgesRes.json()) as { forges: Array<{ id: string }>; guides: Record<string, unknown> };
    assert.deepEqual(
      forgesJson.forges.map((f) => f.id).sort(),
      ['azure-devops', 'bitbucket', 'generic-git', 'gitea', 'github', 'gitlab']
    );
    assert.ok(forgesJson.guides['azure-devops']);
    assert.ok(forgesJson.guides.gitea);

    // 2. Test Forge Auth Verification (/api/forges/test)
    const testGl = await fetch(`${srv.url}/api/forges/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forge: 'gitlab', baseUrl: 'https://gitlab.example.com', token: 'glpat-test-123' })
    });
    assert.equal(testGl.status, 200);
    const testGlJson = (await testGl.json()) as { ok: boolean; identity?: { handle: string } };
    assert.equal(testGlJson.ok, true);
    assert.equal(testGlJson.identity?.handle, 'gl-reviewer');

    // 3. Universal Webhook HMAC & Token verification (/api/webhooks/forge/:provider)
    process.env.GITLAB_WEBHOOK_SECRET = 'gl-secret-xyz';
    const badGlHook = await fetch(`${srv.url}/api/webhooks/forge/gitlab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gitlab-token': 'wrong-token' },
      body: JSON.stringify({ object_kind: 'merge_request' })
    });
    assert.equal(badGlHook.status, 401);

    process.env.GITEA_WEBHOOK_SECRET = 'gitea-hmac-key';
    const payloadStr = JSON.stringify({
      action: 'opened',
      pull_request: { number: 7, head: { sha: 'abc123', ref: 'feat/fix' }, base: { ref: 'main' } },
      repository: { full_name: 'org/app', name: 'app', owner: { login: 'org' } }
    });
    const sig = crypto.createHmac('sha256', 'gitea-hmac-key').update(payloadStr).digest('hex');
    const okGiteaHook = await fetch(`${srv.url}/api/webhooks/forge/gitea`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forgejo-signature': sig },
      body: payloadStr
    });
    assert.equal(okGiteaHook.status, 200);
    const giteaHookJson = (await okGiteaHook.json()) as { ok: boolean; parsed: boolean };
    assert.equal(giteaHookJson.ok, true);
    assert.equal(giteaHookJson.parsed, true);

    // 4. Settings round-trip for stageRouting, fallbackChain, soundFx & multi-forge URLs
    const putSet = await fetch(`${srv.url}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stageRouting: { discoveryProfileId: 'prof-fast', verifierProfileId: 'prof-deep', autofixProfileId: 'prof-deep' },
        fallbackChain: ['prof-gemini', 'prof-pollinations'],
        soundFx: { enabled: true, preset: 'sonar', volume: 80, focusGuard: true, events: { started: true, done: true, issue: true, error: true, tour: false } },
        azureDevOpsBaseUrl: 'https://dev.azure.com/contoso',
        giteaBaseUrl: 'https://codeberg.org'
      })
    });
    assert.equal(putSet.status, 200);

    const getSet = await (await fetch(`${srv.url}/api/settings`)).json() as {
      stageRouting: { discoveryProfileId: string; verifierProfileId: string };
      fallbackChain: string[];
      soundFx: { preset: string; volume: number; focusGuard: boolean };
      azureDevOpsBaseUrl: string;
    };
    assert.equal(getSet.stageRouting.discoveryProfileId, 'prof-fast');
    assert.equal(getSet.stageRouting.verifierProfileId, 'prof-deep');
    assert.deepEqual(getSet.fallbackChain, ['prof-gemini', 'prof-pollinations']);
    assert.equal(getSet.soundFx.preset, 'sonar');
    assert.equal(getSet.soundFx.volume, 80);
    assert.equal(getSet.azureDevOpsBaseUrl, 'https://dev.azure.com/contoso');
  } finally {
    if (prevGitlabSecret === undefined) delete process.env.GITLAB_WEBHOOK_SECRET;
    else process.env.GITLAB_WEBHOOK_SECRET = prevGitlabSecret;
    if (prevGiteaSecret === undefined) delete process.env.GITEA_WEBHOOK_SECRET;
    else process.env.GITEA_WEBHOOK_SECRET = prevGiteaSecret;
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
