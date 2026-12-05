import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  CodePulseDatabase,
  type ReviewOutput
} from '@codepulse-oss/core';
import {
  GitHubRepoPoller,
  babysitPrThreads,
  createWebhookRouter,
  mapFindingsToGitHubPr,
  parsePrCommentCommand
} from '../index.js';

test('Slash command and Arabic/English natural-language parser handles PR mentions', () => {
  assert.equal(parsePrCommentCommand('/codepulse review')?.command, 'review');
  assert.equal(parsePrCommentCommand('/adversarial focus on billing')?.command, 'adversarial');
  assert.equal(parsePrCommentCommand('/autofix CP-SQL-001')?.command, 'autofix');
  assert.equal(parsePrCommentCommand('/revalidate')?.command, 'revalidate');
  assert.equal(parsePrCommentCommand('/describe')?.command, 'describe');
  assert.equal(parsePrCommentCommand('/add_docs')?.command, 'add_docs');
  assert.equal(parsePrCommentCommand('/codepulse add-docs')?.command, 'add_docs');

  const ar = parsePrCommentCommand('@codepulse هل دالة الدفع آمنة من التكرار؟');
  assert.equal(ar?.command, 'question');
  assert.ok(ar?.args.includes('الدفع'));

  // Ignore CodePulse's own summary/comments
  assert.equal(parsePrCommentCommand('<!-- codepulse-summary -->\n## Summary'), null);
});

test('PR hunk mapper places inline suggestions inside diff hunks and overflows others to summary', () => {
  const diff = `diff --git a/src/pay.ts b/src/pay.ts
--- a/src/pay.ts
+++ b/src/pay.ts
@@ -10,2 +10,3 @@ export function charge() {
   const a = 1;
+  const fee = parseFloat(input) * 0.03;
   return a;
 }`;

  const output: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'Found 2 issues.',
    merge_gate: { passed: false, blockers_count: 0, high_count: 2, reason: '2 high issues' },
    findings: [
      {
        id: 'f-inline',
        severity: 'high',
        confidence: 0.92,
        category: 'finance',
        title: 'Float currency multiplication',
        body: 'Causes penny drift.',
        file: 'src/pay.ts',
        line_start: 11,
        line_end: 11,
        source: 'sast',
        blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Use integer cents.',
        patch_suggestion: 'const feeCents = Math.round(amountCents * 3 / 100);',
        status: 'open'
      },
      {
        id: 'f-outside',
        severity: 'high',
        confidence: 0.85,
        category: 'auth',
        title: 'Missing guard in unrelated line',
        body: 'Outside PR hunk.',
        file: 'src/pay.ts',
        line_start: 80,
        line_end: 82,
        source: 'ai',
        blast_radius: { risk_score: 60, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Add guard.',
        status: 'open'
      }
    ],
    next_steps: ['Fix float math']
  };

  const mapped = mapFindingsToGitHubPr(output, diff);
  assert.equal(mapped.inlineComments.length, 1);
  assert.equal(mapped.inlineComments[0]?.line, 11);
  assert.ok(mapped.inlineComments[0]?.body.includes('```suggestion'));
  assert.equal(mapped.summaryFindings.length, 1);
  assert.equal(mapped.summaryFindings[0]?.id, 'f-outside');
  assert.ok(mapped.reviewEffortScore >= 1 && mapped.reviewEffortScore <= 5);
  assert.ok(mapped.summaryBody.includes('Review Effort:'));
  assert.ok(mapped.summaryBody.includes('Files Walkthrough'));
  assert.ok(mapped.summaryBody.includes('src/pay.ts'));
});

test('PR Thread Babysitter resolves fixed threads across commit rounds', async () => {
  const db = new CodePulseDatabase(':memory:');
  try {
    const repo = db.upsertRepo({ name: 'api', githubOwner: 'acme', githubRepo: 'api' });
    const job1 = db.createJob({ repoId: repo.id, target: 'pr', mode: 'debate', prNumber: 42 });
    db.saveFindings(job1.id, repo.id, [
      {
        id: 'f-sqli',
        severity: 'critical',
        confidence: 0.95,
        category: 'security',
        title: 'SQL injection',
        body: 'Interpolated query',
        file: 'src/db.ts',
        line_start: 15,
        line_end: 15,
        source: 'sast',
        rule_id: 'CP-SQL-001',
        blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Parameterize query',
        status: 'open'
      }
    ]);

    db.upsertPrThread({
      id: `${repo.id}:pr42:f-sqli`,
      repoId: repo.id,
      prNumber: 42,
      githubCommentId: null,
      file: 'src/db.ts',
      line: 15,
      findingId: 'f-sqli',
      status: 'open',
      lastCommitSha: 'sha111',
      roundNumber: 1
    });

    const cleanDiff = `diff --git a/src/db.ts b/src/db.ts
--- a/src/db.ts
+++ b/src/db.ts
@@ -14,2 +14,2 @@
-  return db.query(\`SELECT * FROM users WHERE id = \${id}\`);
+  return db.query('SELECT * FROM users WHERE id = $1', [id]);`;

    const cleanOutput: ReviewOutput = {
      verdict: 'approve',
      summary: 'Clean',
      merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'Clean' },
      findings: [],
      next_steps: []
    };

    const res = await babysitPrThreads({
      db,
      repoId: repo.id,
      owner: 'acme',
      repo: 'api',
      prNumber: 42,
      headSha: 'sha222',
      latestReview: cleanOutput,
      prDiffText: cleanDiff
    });

    assert.deepEqual(res.resolvedThreads, [`${repo.id}:pr42:f-sqli`]);
    assert.equal(db.getFinding('f-sqli')?.status, 'verified_fixed');
  } finally {
    db.close();
  }
});

test('Zero-port Poller & Webhook router detect new PR commits and slash commands without duplicates', async () => {
  const db = new CodePulseDatabase(':memory:');
  try {
    const fakeOctokit = {
      pulls: {
        list: async () => ({
          data: [
            {
              number: 7,
              head: { sha: 'abc123', ref: 'feat/auth' },
              base: { ref: 'main' }
            }
          ]
        })
      },
      issues: {
        listComments: async () => ({
          data: [
            { id: 1001, body: '/debate check auth' },
            { id: 1002, body: 'Looks good to me' }
          ]
        })
      }
    } as unknown as import('@octokit/rest').Octokit;

    const triggered: Array<{ type: string; cmd?: string }> = [];
    const poller = new GitHubRepoPoller(fakeOctokit, db, (t) => {
      triggered.push({ type: t.type, cmd: t.command?.command });
    });

    const first = await poller.pollRepoOnce('acme', 'app');
    assert.equal(first.length, 2);
    assert.equal(triggered[0]?.type, 'pull_request');
    assert.equal(triggered[1]?.cmd, 'debate');

    // Second poll with same SHA and comments triggers nothing
    const second = await poller.pollRepoOnce('acme', 'app');
    assert.equal(second.length, 0);

    // Webhook HMAC verification
    const secret = 'test-webhook-secret';
    let webhookFired = false;
    const webhooks = createWebhookRouter(secret, () => {
      webhookFired = true;
    });
    const payloadStr = JSON.stringify({
      action: 'opened',
      pull_request: { number: 9, head: { sha: 'def456', ref: 'feat/x' }, base: { ref: 'main' } },
      repository: { name: 'app', owner: { login: 'acme' } }
    });
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');
    await webhooks.verifyAndReceive({
      id: 'evt-1',
      name: 'pull_request',
      signature: sig,
      payload: payloadStr
    });
    assert.equal(webhookFired, true);
  } finally {
    db.close();
  }
});
