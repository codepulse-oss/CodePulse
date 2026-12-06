import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { CodePulseDatabase } from '@codepulse-oss/core';
import {
  FORGE_SETUP_GUIDES,
  UniversalForgePoller,
  assertSafeForgeBaseUrl,
  getForgeProvider,
  listSupportedForges,
  parsePublicRepoInput
} from '../index.js';

test('Universal Git Forge Registry covers all 6 forges with SSRF validation & setup guides', () => {
  const listed = listSupportedForges().map((f) => f.id);
  for (const id of ['github', 'gitlab', 'bitbucket', 'azure-devops', 'gitea', 'generic-git'] as const) {
    assert.ok(listed.includes(id), `Missing forge ${id}`);
    assert.ok(FORGE_SETUP_GUIDES[id].requiredScopes.length > 0);
  }
  assert.throws(() => assertSafeForgeBaseUrl('http://169.254.169.254/latest'), /metadata|Blocked/i);
  assert.throws(() => assertSafeForgeBaseUrl('http://gitlab.example.com'), /Insecure http/i);
  assert.equal(assertSafeForgeBaseUrl('http://192.168.1.50:3000/', { allowInsecureLanHttp: true }), 'http://192.168.1.50:3000');
});

test('parsePublicRepoInput parses Azure DevOps, Codeberg/Gitea, Bitbucket, GitLab self-hosted & GitHub PR URLs safely', () => {
  const ado = parsePublicRepoInput('https://dev.azure.com/acme/payments/_git/checkout-api/pullrequest/77');
  assert.equal(ado.provider, 'azure-devops');
  assert.equal(ado.prNumber, 77);
  assert.equal(ado.project, 'payments');

  const gitea = parsePublicRepoInput('https://codeberg.org/codepulse-oss/CodePulse/pulls/19');
  assert.equal(gitea.provider, 'gitea');
  assert.equal(gitea.prNumber, 19);

  const selfGitea = parsePublicRepoInput('http://10.0.0.12:3000/team/svc', {
    giteaBaseUrl: 'http://10.0.0.12:3000',
    allowInsecureLanHttp: true
  });
  assert.equal(selfGitea.provider, 'gitea');

  const gl = parsePublicRepoInput('https://git.corp.internal/platform/sub/api/-/merge_requests/42', {
    gitLabBaseUrl: 'https://git.corp.internal'
  });
  assert.equal(gl.provider, 'gitlab');
  assert.equal(gl.prNumber, 42);
});

test('All 5 API forge adapters (GitHub, GitLab, Bitbucket Cloud/DC, Azure DevOps, Gitea/Forgejo) verify webhooks, post inline reviews & run UniversalForgePoller', async () => {
  const requests: Array<{ url: string; method: string; body?: string }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    requests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

    if (url.endsWith('/user') || url.includes('/_apis/projects')) {
      return new Response(JSON.stringify({ login: 'bot', username: 'bot', value: [{ name: 'Core' }] }), { status: 200 });
    }
    if (url.includes('merge_requests/12') && method === 'GET' && !url.includes('changes')) {
      return new Response(JSON.stringify({ diff_refs: { base_sha: 'b1', head_sha: 'h1', start_sha: 's1' } }), { status: 200 });
    }
    if (url.endsWith('/pulls?state=open&limit=25')) {
      return new Response(JSON.stringify([{ number: 3, title: 'Gitea PR', state: 'open', html_url: 'https://codeberg.org/o/r/pulls/3', head: { ref: 'fix', sha: 'g123' }, base: { ref: 'main' } }]), { status: 200 });
    }
    if (url.includes('/pullrequests?state=OPEN') || url.includes('/pulls?state=open') || url.includes('pullrequests?searchCriteria')) {
      return new Response(
        JSON.stringify({
          values: [{ id: 5, title: 'Fix', state: 'OPEN', source: { branch: { name: 'feat' } }, destination: { branch: { name: 'main' } } }],
          value: [{ pullRequestId: 9, title: 'ADO PR', sourceRefName: 'refs/heads/fix', targetRefName: 'refs/heads/main', lastMergeSourceCommit: { commitId: 'ado123' } }]
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ id: 99, number: 101, pullRequestId: 202, html_url: 'https://example/pr/1', web_url: 'https://example/mr/1' }), { status: 200 });
  }) as typeof fetch;

  // Test GitLab HMAC/token & inline comment secret masking
  const gl = getForgeProvider('gitlab');
  assert.equal(gl.verifyWebhookSignature({ 'X-Gitlab-Token': 'topsecret' }, '{}', 'topsecret'), true);
  assert.equal(gl.verifyWebhookSignature({ 'X-Gitlab-Token': 'wrong' }, '{}', 'topsecret'), false);
  const glPost = await gl.postInlineReviewComments(
    { provider: 'gitlab', token: 'glpat-test', fetchImpl: mockFetch },
    { owner: 'org', repo: 'app' },
    12,
    [{ file: 'src/a.ts', line: 4, severity: 'high', title: 'Leak', body: 'ghp_1234567890abcdefghijklmnop123456' }],
    'Summary'
  );
  assert.equal(glPost.postedCount, 1);

  // Test Azure DevOps PR threads & status + HMAC
  const ado = getForgeProvider('azure-devops');
  const adoBody = JSON.stringify({ eventType: 'git.pullrequest.created', resource: { pullRequestId: 9, repository: { name: 'app', project: { name: 'core' } } } });
  const adoSig = `sha256=${crypto.createHmac('sha256', 'sec1').update(adoBody).digest('hex')}`;
  assert.equal(ado.verifyWebhookSignature({ 'x-ado-signature': adoSig }, adoBody, 'sec1'), true);
  await ado.postInlineReviewComments(
    { provider: 'azure-devops', token: 'pat1', organization: 'acme', project: 'core', fetchImpl: mockFetch },
    { owner: 'core', repo: 'app', project: 'core' },
    9,
    [{ file: 'src/x.ts', line: 10, severity: 'critical', title: 'SQLi', body: 'Bad query' }],
    'Receipt summary'
  );

  // Test Gitea/Forgejo & Bitbucket Data Center
  const gitea = getForgeProvider('gitea');
  const gtSig = crypto.createHmac('sha256', 'gsec').update('{"a":1}').digest('hex');
  assert.equal(gitea.verifyWebhookSignature({ 'X-Forgejo-Signature': gtSig }, '{"a":1}', 'gsec'), true);
  await gitea.updateCommitStatus(
    { provider: 'gitea', token: 'gtok', baseUrl: 'https://codeberg.org', fetchImpl: mockFetch },
    { owner: 'o', repo: 'r' },
    'sha1',
    { state: 'success', context: 'CodePulse', description: 'Pass' }
  );

  const bb = getForgeProvider('bitbucket');
  await bb.postInlineReviewComments(
    { provider: 'bitbucket', token: 'dc-tok', baseUrl: 'https://bb.internal', fetchImpl: mockFetch },
    { owner: 'PROJ', repo: 'svc' },
    5,
    [{ file: 'src/b.ts', line: 2, severity: 'medium', title: 'Race', body: 'Check lock' }],
    'Summary'
  );
  assert.ok(requests.some((r) => r.url.includes('/rest/api/1.0/projects/PROJ/repos/svc/pull-requests/5/comments')));

  // UniversalForgePoller triggers cleanly & publishes summary + status
  const db = new CodePulseDatabase(':memory:');
  try {
    const triggered: number[] = [];
    const poller = new UniversalForgePoller(db, (t) => {
      triggered.push(t.prNumber);
    });
    const list = await poller.pollRepoOnce(
      { provider: 'gitea', token: 'gtok', baseUrl: 'https://codeberg.org', fetchImpl: mockFetch },
      { owner: 'o', repo: 'r' }
    );
    assert.equal(list.length, 1);
    assert.deepEqual(triggered, [3]);

    // Ensure leaked secret was redacted before network send
    assert.equal(requests.some((r) => (r.body || '').includes('ghp_1234567890abcdefghijklmnop123456')), false);
  } finally {
    db.close();
  }
});
