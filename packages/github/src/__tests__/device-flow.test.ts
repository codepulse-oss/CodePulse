import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GITHUB_DEVICE_CLIENT_ID,
  listAccessibleGitHubRepos,
  listOpenPullRequests,
  pollGitHubDeviceFlow,
  startGitHubDeviceFlow
} from '../index.js';

test('GitHub Device Flow handles start, pending, slow_down, and authorized transitions', async () => {
  assert.equal(DEFAULT_GITHUB_DEVICE_CLIENT_ID, 'Iv23liO2ym8AEequZMcc');

  let pollStage = 0;
  const mockFetch: typeof fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/login/device/code')) {
      assert.ok(String(init?.body).includes('client_id=Iv23liO2ym8AEequZMcc'));
      return new Response(
        JSON.stringify({
          device_code: 'dev-code-abc',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5
        }),
        { status: 200 }
      );
    }

    pollStage++;
    if (pollStage === 1) {
      return new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 200 });
    }
    if (pollStage === 2) {
      return new Response(JSON.stringify({ error: 'slow_down', interval: 10 }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ access_token: 'ghu_mock_device_token_999', token_type: 'bearer' }),
      { status: 200 }
    );
  };

  const started = await startGitHubDeviceFlow({ fetchImpl: mockFetch });
  assert.equal(started.userCode, 'ABCD-1234');
  assert.equal(started.verificationUri, 'https://github.com/login/device');

  const p1 = await pollGitHubDeviceFlow({ deviceCode: started.deviceCode, fetchImpl: mockFetch });
  assert.equal(p1.status, 'pending');

  const p2 = await pollGitHubDeviceFlow({ deviceCode: started.deviceCode, fetchImpl: mockFetch });
  assert.equal(p2.status, 'slow_down');
  assert.equal(p2.interval, 10);

  const p3 = await pollGitHubDeviceFlow({ deviceCode: started.deviceCode, fetchImpl: mockFetch });
  assert.equal(p3.status, 'authorized');
  assert.equal(p3.accessToken, 'ghu_mock_device_token_999');
});

test('Repo Picker and Open PR Browser parse Octokit responses cleanly', async () => {
  const mockOctokit = {
    repos: {
      listForAuthenticatedUser: async () => ({
        data: [
          {
            id: 101,
            full_name: 'codepulse-oss/CodePulse',
            owner: { login: 'codepulse-oss' },
            name: 'CodePulse',
            private: false,
            default_branch: 'main',
            description: 'AI Review',
            updated_at: '2026-12-05T00:00:00Z',
            html_url: 'https://github.com/codepulse-oss/CodePulse'
          },
          {
            id: 102,
            full_name: 'ymorningstar/private-billing',
            owner: { login: 'codepulse-oss' },
            name: 'private-billing',
            private: true,
            default_branch: 'main',
            description: null,
            updated_at: '2026-12-05T00:00:00Z',
            html_url: 'https://github.com/ymorningstar/private-billing'
          }
        ]
      })
    },
    pulls: {
      list: async () => ({
        data: [
          {
            number: 21,
            title: 'Fix payment rounding',
            user: { login: 'ymorningstar' },
            head: { ref: 'fix/rounding', sha: 'sha21' },
            base: { ref: 'main' },
            updated_at: '2026-12-05T01:00:00Z',
            html_url: 'https://github.com/codepulse-oss/CodePulse/pull/21'
          }
        ]
      })
    }
  } as unknown as import('@octokit/rest').Octokit;

  const repos = await listAccessibleGitHubRepos(mockOctokit);
  assert.equal(repos.length, 2);
  assert.equal(repos[1]?.private, true);

  const pulls = await listOpenPullRequests(mockOctokit, 'ymorningstar', 'CodePulse');
  assert.equal(pulls.length, 1);
  assert.equal(pulls[0]?.number, 21);
  assert.equal(pulls[0]?.headRef, 'fix/rounding');
});
