import test from 'node:test';
import assert from 'node:assert/strict';
import { buildValidatedReviewOutput } from '@codepulse-oss/core';
import { postGitHubCheckRun } from '../index.js';

test('postGitHubCheckRun posts line-level annotations and enforces configurable merge policy gate', async () => {
  const output = buildValidatedReviewOutput('Security audit', [
    {
      id: 'crit-1',
      severity: 'critical',
      confidence: 0.95,
      category: 'security',
      title: 'Reachable SQL Injection',
      body: 'Query uses string interpolation.',
      file: 'src/routes/orders.ts',
      line_start: 22,
      line_end: 24,
      rule_id: 'CP-AST-SQLI-TEMPLATE',
      source: 'sast',
      reachability: 'external_reachable',
      blast_radius: { risk_score: 88, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Use parameterized query.',
      status: 'open'
    }
  ], []);

  let capturedPayload: Record<string, unknown> = {};
  const result = await postGitHubCheckRun({
    owner: 'acme',
    repo: 'web',
    headSha: 'abc1234',
    token: 'tok',
    output,
    policy: { failOnReachableCritical: true, minPatchCoverage: 80 },
    fetchImpl: (async (_url, init) => {
      capturedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ id: 9001, html_url: 'https://github.com/acme/web/runs/9001' }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch
  });

  assert.equal(result.conclusion, 'failure');
  assert.equal(result.annotationsPosted, 1);
  assert.equal(result.checkRunId, 9001);
  assert.equal(capturedPayload.conclusion, 'failure');
});
