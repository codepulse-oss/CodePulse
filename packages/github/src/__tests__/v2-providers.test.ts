import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectStackedPrChains,
  listAccessibleBitbucketRepos,
  listAccessibleGitLabProjects,
  pushGuardedCommitFixToPrBranch
} from '../index.js';

test('v2.0 GitLab and Bitbucket adapters list projects and stacked PR chains link correctly', async () => {
  const gl = await listAccessibleGitLabProjects({
    baseUrl: 'https://gitlab.example.com/',
    token: 'glpat-test',
    fetchImpl: async () =>
      new Response(
        JSON.stringify([
          { id: 7, name_with_namespace: 'org/core', path_with_namespace: 'org/core', web_url: 'https://gitlab.example.com/org/core', default_branch: 'main' }
        ]),
        { status: 200 }
      )
  });
  assert.equal(gl[0]?.pathWithNamespace, 'org/core');

  const bb = await listAccessibleBitbucketRepos({
    token: 'bb-tok',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          values: [{ full_name: 'team/api', slug: 'api', workspace: { slug: 'team' }, mainbranch: { name: 'main' } }]
        }),
        { status: 200 }
      )
  });
  assert.equal(bb[0]?.fullName, 'team/api');

  const stacked = detectStackedPrChains([
    { number: 101, title: 'Base auth', headRef: 'feat/auth', baseRef: 'main' },
    { number: 102, title: 'Stacked billing', headRef: 'feat/billing', baseRef: 'feat/auth' }
  ]);
  assert.equal(stacked[0]?.isStacked, false);
  assert.equal(stacked[1]?.isStacked, true);
  assert.equal(stacked[1]?.parentPrNumber, 101);
});

test('v2.0 Guarded /commit-fix refuses protected main/master branches cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-cfit-'));
  try {
    const blockedMain = await pushGuardedCommitFixToPrBranch({
      repoPath: dir,
      headRef: 'main',
      findingId: 'f1',
      optInPush: true
    });
    assert.equal(blockedMain.allowed, false);
    assert.equal(blockedMain.pushed, false);

    const blockedNoOptIn = await pushGuardedCommitFixToPrBranch({
      repoPath: dir,
      headRef: 'feat/fix-1',
      findingId: 'f1',
      optInPush: false
    });
    assert.equal(blockedNoOptIn.allowed, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
