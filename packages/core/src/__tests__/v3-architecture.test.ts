import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  PrivacyFirewall,
  TreeSitterGraphIndexer,
  buildGuidedWalkthrough,
  buildValidatedReviewOutput,
  detectAiSlopAndHallucinations,
  estimateScanBudget,
  filterFindingsByBaseline,
  renderSarifReport,
  upsertBaselineSuppression,
  verifyTeamBaseline
} from '../index.js';

test('PrivacyFirewall deterministically tokenizes secrets/JWTs/DB URIs/emails/IPs before any external AI call', async () => {
  const fw = new PrivacyFirewall();
  const sampleSecret = ['ghp_', 'AbCdEf1234567890GhIjKlMnOpQrStUv'].join('');
  const sampleJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.signaturePayloadXYZ123';
  const prompt = `Inspect key=${sampleSecret} token=${sampleJwt} db=postgres://admin:pass@db.internal:5432/prod ip=10.24.18.9 contact=sec@acme.io`;

  const res = fw.redact(prompt);
  assert.equal(res.redacted.includes(sampleSecret), false);
  assert.equal(res.redacted.includes(sampleJwt), false);
  assert.equal(res.redacted.includes('postgres://admin:pass'), false);
  assert.equal(res.redacted.includes('10.24.18.9'), false);
  assert.equal(res.redacted.includes('sec@acme.io'), false);
  assert.match(res.redacted, /\[REDACTED_SECRET_\d+\]/);
  assert.match(res.redacted, /\[REDACTED_JWT_\d+\]/);
  assert.match(res.redacted, /\[REDACTED_DB_URI_\d+\]/);

  // Wire into ByokAiClient with fallbackProvider on HTTP 429
  let calls = 0;
  let capturedPrompt = '';
  const client = new ByokAiClient({
    provider: 'openai',
    apiKey: ['sk-', 'test12345678901234567890'].join(''),
    model: 'gpt-4.1',
    maxRetries: 0,
    privacyFirewall: true,
    fallbackProvider: {
      provider: 'ollama',
      model: 'qwen2.5-coder:14b'
    },
    fetchImpl: (async (_url, init) => {
      calls++;
      capturedPrompt = String(init?.body ?? '');
      if (calls === 1) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'fallback ok' } }], usage: { total_tokens: 42 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch
  });

  const out = await client.complete({ systemPrompt: 'Audit cleanly', userPrompt: prompt });
  assert.equal(out.usedFallback, true);
  assert.equal(out.provider, 'ollama');
  assert.ok(out.redactedItemsCount && out.redactedItemsCount >= 4);
  assert.equal(capturedPrompt.includes(sampleSecret), false);
});

test('estimateScanBudget computes deterministic tokens, USD cost, and local free zero-cost estimate', () => {
  const proEst = estimateScanBudget({
    filesCount: 24,
    totalBytes: 180_000,
    mode: 'debate',
    provider: 'gemini',
    model: 'gemini-2.5-pro'
  });
  assert.ok(proEst.estimatedTotalTokens > 0);
  assert.ok(proEst.estimatedCostUsd > 0);
  assert.equal(proEst.isLocalFree, false);

  const localEst = estimateScanBudget({
    filesCount: 24,
    totalBytes: 180_000,
    mode: 'fast',
    provider: 'ollama',
    model: 'qwen2.5-coder:14b'
  });
  assert.equal(localEst.isLocalFree, true);
  assert.equal(localEst.estimatedCostUsd, 0);
});

test('detectAiSlopAndHallucinations flags phantom imports, missing npm pkgs, and placeholder stubs', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-slop-'));
  try {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { zod: '^4.0.0' } }), 'utf8');
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'src', 'service.ts'),
      [
        "import { missingFn } from './helpers';",
        "import { ghost } from './does-not-exist';",
        "import imaginary from 'nonexistent-hallucinated-pkg';",
        'export function processOrder() {',
        '  // TODO: implement refund',
        "  throw new Error('Not implemented');",
        '}'
      ].join('\n'),
      'utf8'
    );
    await fs.writeFile(path.join(dir, 'src', 'helpers.ts'), 'export function realHelper() { return 1; }\n', 'utf8');

    const db = new CodePulseDatabase(path.join(dir, 'cp.db'));
    const repo = db.upsertRepo({ name: 'slop-test', localPath: dir });
    const indexer = new TreeSitterGraphIndexer(db);
    await indexer.indexRepository(repo.id, dir, ['src/service.ts', 'src/helpers.ts']);

    const diags = await detectAiSlopAndHallucinations({
      repoPath: dir,
      files: ['src/service.ts', 'src/helpers.ts'],
      astNodes: db.getAstNodesForRepo(repo.id)
    });
    const ids = new Set(diags.map((d) => d.ruleId));
    assert.ok(ids.has('CP-SLOP-PHANTOM-IMPORT'));
    assert.ok(ids.has('CP-SLOP-PHANTOM-SYMBOL'));
    assert.ok(ids.has('CP-SLOP-PHANTOM-PKG'));
    assert.ok(ids.has('CP-SLOP-PLACEHOLDER-TODO'));
    assert.ok(ids.has('CP-SLOP-NOT-IMPLEMENTED'));
    db.close();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('SARIF v2.1.0 writer, signed team baseline, Security Trends DB, and Guided Walkthrough work end-to-end', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-sarif-base-'));
  try {
    const db = new CodePulseDatabase(path.join(dir, 'cp.db'));
    const repo = db.upsertRepo({ name: 'demo', localPath: dir });
    const finding = {
      id: 'f-1',
      severity: 'high' as const,
      confidence: 0.92,
      category: 'security' as const,
      title: '[CWE-89] Dynamic SQL query',
      body: 'Interpolated template query inside handler.',
      file: 'src/routes/users.ts',
      line_start: 14,
      line_end: 16,
      rule_id: 'CP-AST-SQLI-TEMPLATE',
      source: 'sast' as const,
      reachability: 'external_reachable' as const,
      call_path: ['POST /users', 'usersHandler', 'db.query'],
      compliance_tags: ['OWASP-ASVS-5.3'],
      blast_radius: { risk_score: 72, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Use parameterized bindings.',
      patch_suggestion: 'db.query("SELECT * FROM users WHERE id = $1", [id])',
      status: 'open' as const
    };

    const output = buildValidatedReviewOutput('Audit summary', [finding], []);
    const sarif = renderSarifReport(output, { toolVersion: '3.0.0' }) as { version: string; runs: Array<{ results: unknown[]; tool: { driver: { rules: unknown[] } } }> };
    assert.equal(sarif.version, '2.1.0');
    assert.equal(sarif.runs[0]!.results.length, 1);
    assert.equal(sarif.runs[0]!.tool.driver.rules.length, 1);

    // Baseline suppression + integrity verification
    await upsertBaselineSuppression(dir, {
      finding,
      reason: 'False positive verified',
      reviewer: 'sec-lead'
    });
    const verified = await verifyTeamBaseline(dir);
    assert.equal(verified.validIntegrity, true);
    assert.equal(verified.activeCount, 1);

    const filtered = await filterFindingsByBaseline(dir, [finding]);
    assert.equal(filtered.suppressedCount, 1);
    assert.equal(filtered.findings.length, 0);

    // Security Trends DB metrics
    const job = db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'debate' });
    db.saveFindings(job.id, repo.id, [finding]);
    db.updateFindingStatus(finding.id, 'verified_fixed');
    db.recordPulseScore({ repoId: repo.id, jobId: job.id, findings: [] });
    const trends = db.getSecurityTrends(repo.id, 90);
    assert.equal(trends.fixedCount, 1);
    assert.equal(trends.latestPulseScore, 100);
    assert.equal(trends.series.length, 1);

    // Guided Walkthrough Ordering
    const groups = buildGuidedWalkthrough(['src/ui/Card.tsx', 'migrations/001.sql', 'src/routes/pay.ts', 'src/core/calc.ts', 'src/__tests__/calc.test.ts']);
    assert.equal(groups.length, 5);
    assert.equal(groups[0]!.layer, 'schema');
    assert.equal(groups[4]!.layer, 'tests-config');

    db.close();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
