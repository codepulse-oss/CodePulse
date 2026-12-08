import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleBotBrokerRequest } from '../../dist/index.js';

const { privateKey: pkcs8Pem } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});

const { privateKey: pkcs1Pem } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});

test('Bot Broker /health responds without leaking credentials', async () => {
  const res = await handleBotBrokerRequest(
    new Request('https://broker.codepulse.dev/health', { method: 'GET' }),
    { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: pkcs8Pem, GITHUB_APP_SLUG: 'codepulsebot' }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.appSlug, 'codepulsebot');
});

test('Bot Broker enforces caller push permission and mints isolated token with PKCS#1 + 422 fallback + stale ledger cleanup', async () => {
  const apiCalls = [];
  let reviewAttempts = 0;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    apiCalls.push({ u, method, body: init.body ? JSON.parse(String(init.body)) : null });

    if (u.endsWith('/repos/acme/app') && method === 'GET') {
      return new Response(JSON.stringify({ permissions: { push: true, maintain: false, admin: false } }), { status: 200 });
    }
    if (u.endsWith('/repos/acme/app/installation') && method === 'GET') {
      return new Response(JSON.stringify({ id: 9988 }), { status: 200 });
    }
    if (u.endsWith('/app/installations/9988/access_tokens') && method === 'POST') {
      return new Response(JSON.stringify({ token: 'ghs_secret_install_token_never_leak' }), { status: 201 });
    }
    if (u.includes('/issues/7/comments') && method === 'GET') {
      return new Response(
        JSON.stringify([
          { id: 101, body: '<!-- codepulse-review-summary -->\nOld summary' },
          { id: 102, body: '<!-- codepulse-ledger-part-2 -->\nOld part 2' }
        ]),
        { status: 200 }
      );
    }
    if (u.includes('/issues/comments/') && method === 'PATCH') {
      return new Response(JSON.stringify({ id: 101 }), { status: 200 });
    }
    if (u.endsWith('/pulls/7/reviews') && method === 'POST') {
      reviewAttempts += 1;
      return new Response(JSON.stringify({ message: 'Unprocessable Entity' }), { status: 422 });
    }
    if (u.endsWith('/pulls/7/comments') && method === 'POST') {
      return new Response(JSON.stringify({ id: 500 + reviewAttempts }), { status: 201 });
    }
    if (u.endsWith('/check-runs') && method === 'POST') {
      return new Response(JSON.stringify({ id: 777 }), { status: 201 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  };

  // Deny without push rights
  const forbiddenRes = await handleBotBrokerRequest(
    new Request('https://broker.codepulse.dev/publish', {
      method: 'POST',
      headers: { Authorization: 'Bearer ghu_caller', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'publish_review', owner: 'acme', repo: 'readonly', prNumber: 1, summaryBody: 'Hi' })
    }),
    { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: pkcs1Pem },
    async () => new Response(JSON.stringify({ permissions: { push: false } }), { status: 200 })
  );
  assert.equal(forbiddenRes.status, 403);

  // Full flow using PKCS#1 key
  const okRes = await handleBotBrokerRequest(
    new Request('https://broker.codepulse.dev/publish', {
      method: 'POST',
      headers: { Authorization: 'Bearer ghu_caller', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'publish_review',
        owner: 'acme',
        repo: 'app',
        prNumber: 7,
        commitSha: 'abcdef1234567',
        mergeGatePassed: false,
        summaryBody: '<!-- codepulse-review-summary -->\nUpdated summary',
        continuationBodies: [],
        inlineComments: [{ path: 'src/app.ts', line: 12, start_line: 10, side: 'RIGHT', body: 'SQLi here' }],
        checkRun: { name: 'CodePulse Review Gate', conclusion: 'action_required', title: '1 Blocker', summary: 'Fix it' }
      })
    }),
    { GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY: pkcs1Pem, GITHUB_APP_SLUG: 'codepulsebot' },
    mockFetch
  );
  assert.equal(okRes.status, 200);
  const rawOk = await okRes.text();
  assert.equal(rawOk.includes('ghs_secret_install_token_never_leak'), false);
  const parsed = JSON.parse(rawOk);
  assert.equal(parsed.postedAs, 'codepulsebot[bot]');
  assert.equal(parsed.postedInline, 1);

  // Stale ledger part-2 should be patched as superseded
  const patchedStale = apiCalls.find((c) => c.u.endsWith('/issues/comments/102') && c.method === 'PATCH');
  assert.ok(patchedStale, 'Expected stale continuation comment 102 to be collapsed');
  assert.ok(patchedStale.body.body.includes('Superseded'));

  // 422 retry stripped start_line then fell back to /pulls/7/comments
  assert.equal(reviewAttempts, 3);
  assert.ok(apiCalls.some((c) => c.u.endsWith('/pulls/7/comments') && c.method === 'POST'));
});
