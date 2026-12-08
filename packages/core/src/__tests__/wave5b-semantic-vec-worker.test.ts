import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ByokAiClient,
  CodePulseDatabase,
  ProjectBrain,
  TokenBudgeter,
  buildAndPersistSemanticSlices,
  compressFileToAstSkeleton,
  discoverEligibleProjectFiles,
  generateLocalEmbedding,
  getBundledPassiveRuleCounts,
  parseRepairedJson,
  resetProviderCircuitBreakers,
  runBugVariantHunter,
  runParallelDeterministicScanPool,
  runPassiveDastAndClientLibAudit,
  verifyLinksAndAnchors
} from '../index.js';

test('Wave 5B-1: Graphology Louvain semantic slices + sqlite-vec KNN + ProjectBrain hybrid search + Variant KNN', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-w5b-vec-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src', 'payments'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'payments', 'checkout.ts'),
      'import { tax } from "./tax";\nexport function checkout(n: number) { return tax(n); }\n',
      'utf8'
    );
    await fs.writeFile(path.join(tmpDir, 'src', 'payments', 'tax.ts'), 'export function tax(n: number) { return n * 1.1; }\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'auth', 'session.ts'),
      'import { verifyJwt } from "./jwt";\nexport function session() { return verifyJwt("tok"); }\n',
      'utf8'
    );
    await fs.writeFile(path.join(tmpDir, 'src', 'auth', 'jwt.ts'), 'export function verifyJwt(t: string) { return t.length > 0; }\n', 'utf8');

    const db = new CodePulseDatabase(':memory:');
    try {
      const repo = db.upsertRepo({ name: 'w5b-repo', localPath: tmpDir });
      const files = [
        'src/payments/checkout.ts',
        'src/payments/tax.ts',
        'src/auth/session.ts',
        'src/auth/jwt.ts'
      ];
      db.replaceFileAst(
        repo.id,
        'src/payments/checkout.ts',
        'sha-checkout',
        'typescript',
        [
          {
            id: 'n1',
            repoId: repo.id,
            file: 'src/payments/checkout.ts',
            kind: 'function',
            name: 'checkout',
            qualifiedName: 'checkout',
            lineStart: 2,
            lineEnd: 2,
            signature: 'checkout(n: number)',
            language: 'typescript'
          }
        ],
        [
          {
            id: 'e1',
            repoId: repo.id,
            sourceNodeId: 'n1',
            targetName: './tax',
            kind: 'imports',
            file: 'src/payments/checkout.ts',
            line: 1
          }
        ]
      );
      db.replaceFileAst(
        repo.id,
        'src/auth/session.ts',
        'sha-session',
        'typescript',
        [
          {
            id: 'n2',
            repoId: repo.id,
            file: 'src/auth/session.ts',
            kind: 'function',
            name: 'session',
            qualifiedName: 'session',
            lineStart: 2,
            lineEnd: 2,
            signature: 'session()',
            language: 'typescript'
          }
        ],
        [
          {
            id: 'e2',
            repoId: repo.id,
            sourceNodeId: 'n2',
            targetName: './jwt',
            kind: 'imports',
            file: 'src/auth/session.ts',
            line: 1
          }
        ]
      );

      const slices = await buildAndPersistSemanticSlices({
        db,
        repoId: repo.id,
        repoPath: tmpDir,
        jobId: null,
        files
      });
      assert.ok(slices.some((s) => s.domain.startsWith('payments')));
      assert.ok(slices.some((s) => s.domain.startsWith('auth')));
      assert.ok(slices.some((s) => s.name.includes('Q=')));

      const emb1 = await generateLocalEmbedding('Stripe payment webhook idempotency signature verification', {
        useNeural: false
      });
      assert.equal(emb1.backend, 'deterministic-384');
      assert.equal(emb1.vector.length, 384);

      const brain = new ProjectBrain(db);
      brain.recordEntry({
        repoId: repo.id,
        kind: 'decision',
        modulePath: 'src/payments/checkout.ts',
        title: 'Enforce Stripe webhook HMAC idempotency',
        body: 'Verify webhook signature header and deduplicate event IDs before crediting account balance.',
        tags: ['payments', 'security']
      });
      const hybrid = brain.queryModuleBrain({
        repoId: repo.id,
        query: 'webhook signature deduplicate balance'
      });
      assert.ok(hybrid.entries.length >= 1);
      assert.ok(hybrid.entries[0]?.title.includes('Stripe'));

      // sqlite-vec code chunk insertion + KNN retrieval + Variant KNN sweep
      db.upsertCodeChunkEmbedding({
        id: `${repo.id}:chunk-1`,
        repoId: repo.id,
        file: 'src/payments/tax.ts',
        symbol: 'chargeOrderUnsafe',
        lineStart: 1,
        lineEnd: 1,
        preview: 'execSync dynamic shell tax command interpolation',
        embedding: (await generateLocalEmbedding('execSync dynamic shell command interpolation unsafe', { useNeural: false })).vector
      });
      const qEmb = await generateLocalEmbedding('execSync dynamic shell command interpolation unsafe', { useNeural: false });
      const knn = db.searchSimilarCodeChunks(repo.id, qEmb.vector, 5);
      assert.ok(knn.length >= 1);
      assert.ok(knn[0]!.similarity > 0.9);
      assert.ok(db.vecExtensionLoaded ? knn[0]!.backend === 'sqlite-vec' : knn[0]!.backend === 'cosine-fallback');

      const variants = await runBugVariantHunter({
        repoPath: tmpDir,
        files,
        db,
        repoId: repo.id,
        confirmedFindings: [
          {
            id: 'f-shell',
            severity: 'critical',
            confidence: 0.95,
            category: 'security',
            title: 'execSync dynamic shell command interpolation unsafe',
            body: 'Shell command injection',
            file: 'src/auth/session.ts',
            line_start: 2,
            line_end: 2,
            source: 'sast',
            rule_id: 'CP-RCE-001',
            evidence: 'execSync dynamic shell command interpolation',
            blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: 'Use execFileSync without shell.',
            status: 'open'
          }
        ]
      });
      assert.ok(
        variants.variants.some((v) => v.rule_id === 'CP-VARIANT-VEC-CP-RCE-001' && v.file === 'src/payments/tax.ts')
      );
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 5B-2: gpt-tokenizer, AST skeleton compression, jsonrepair & cockatiel circuit-breaker failover', async () => {
  assert.ok(TokenBudgeter.estimateTokens('export function helloWorld(x: number) { return x + 1; }') >= 10);

  const manyLines = [
    'import { db } from "./db";',
    'export function processInvoice(id: string) {',
    ...Array.from({ length: 20 }, (_, i) => `  const step${i} = ${i};`),
    '  return step0;',
    '}',
    ...Array.from({ length: 45 }, (_, i) => `// trailer ${i}`)
  ].join('\n');
  const skeleton = compressFileToAstSkeleton('src/invoice.ts', manyLines, [
    {
      id: 'fn1',
      repoId: 'r1',
      file: 'src/invoice.ts',
      kind: 'function',
      name: 'processInvoice',
      qualifiedName: 'processInvoice',
      lineStart: 2,
      lineEnd: 24,
      signature: 'processInvoice(id: string)',
      language: 'typescript'
    }
  ]);
  assert.ok(skeleton.includes('lines collapsed in processInvoice()'));
  assert.ok(skeleton.includes('import { db }'));

  const repaired = parseRepairedJson<{ findings: Array<{ id: string }> }>('```json\n{ findings: [{ id: "f1", }], }\n```');
  assert.equal(repaired.findings[0]?.id, 'f1');

  resetProviderCircuitBreakers();
  let primaryCalls = 0;
  let fallbackCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('primary.example')) {
      primaryCalls++;
      return new Response('rate limit', { status: 503 });
    }
    fallbackCalls++;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ findings: [] }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  const client = new ByokAiClient({
    provider: 'openai-compatible',
    baseUrl: 'https://primary.example/v1',
    apiKey: 'sk-test-key',
    model: 'primary-model',
    maxRetries: 1,
    fetchImpl: mockFetch,
    fallbackProvider: {
      provider: 'openai-compatible',
      baseUrl: 'https://backup.example/v1',
      apiKey: 'sk-backup-key',
      model: 'backup-model',
      maxRetries: 0
    }
  });
  const res = await client.complete({
    systemPrompt: 'Return JSON',
    userPrompt: 'Check file'
  });
  assert.ok(primaryCalls >= 2, 'Primary should retry once via cockatiel before failing over');
  assert.equal(fallbackCalls, 1);
  assert.equal(res.usedFallback, true);
});

test('Wave 5B-3: Offline Nuclei/RetireJS packs (>=50/>=30), Passive DAST, lychee links & tinypool worker pool', async () => {
  const counts = getBundledPassiveRuleCounts();
  assert.ok(counts.retireLibraries >= 30, `Expected >=30 RetireJS libs, got ${counts.retireLibraries}`);
  assert.ok(counts.nucleiPassiveRules >= 50, `Expected >=50 passive Nuclei rules, got ${counts.nucleiPassiveRules}`);

  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'X-Powered-By': 'Express' });
      res.end('<html><body><h1 id="ok-anchor">Hello</h1><script src="https://cdn.jsdelivr.net/npm/jquery-3.4.1.min.js"></script></body></html>');
      return;
    }
    if (req.url === '/.env') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('DB_PASSWORD=demo\n');
      return;
    }
    if (req.url === '/broken') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-w5b-pool-'));
  try {
    const dast = await runPassiveDastAndClientLibAudit({
      url: new URL(baseUrl),
      headers: { 'x-powered-by': 'Express' },
      rawHtml: '<html><script src="https://cdn.jsdelivr.net/npm/jquery-3.4.1.min.js"></script></html>'
    });
    assert.ok(dast.vulnerableClientLibs.some((l) => l.library === 'jQuery'));
    assert.ok(dast.exposedEndpoints.includes('/.env'));
    assert.ok(dast.nucleiRulesMatched?.includes('CP-NUC-HDR-XPOWEREDBY'));
    assert.ok(dast.nucleiRulesMatched?.includes('CP-NUC-HTML-MISSING-SRI'));

    const links = await verifyLinksAndAnchors({
      baseUrl,
      rawLinks: ['/#ok-anchor', '/#missing-anchor', '/broken', 'http://169.254.169.254/latest/meta-data/']
    });
    const okAnchor = links.find((l) => l.url === '/#ok-anchor');
    const missingAnchor = links.find((l) => l.url === '/#missing-anchor');
    const broken = links.find((l) => l.url === '/broken');
    assert.equal(okAnchor?.ok, true);
    assert.equal(missingAnchor?.ok, false);
    assert.equal(missingAnchor?.anchorMissing, true);
    assert.equal(broken?.status, 404);
    assert.ok(!links.some((l) => l.url.includes('latest/meta-data')), 'SSRF metadata URL must be skipped');

    // Non-Git tinyglobby file discovery + tinypool bounded worker execution
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'ignored.ts\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src', 'ignored.ts'), 'export const x = 1;\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'vuln.ts'),
      `export const re = /(a+)+$/;\nexport const tok = "${['ghp_', 'AbCdEf1234567890GhIjKlMnOpQrStUvWxYz'].join('')}";\n`,
      'utf8'
    );

    const discovered = await discoverEligibleProjectFiles(tmpDir);
    assert.ok(discovered.includes('src/vuln.ts'));
    assert.ok(!discovered.includes('src/ignored.ts'));

    const poolRes = await runParallelDeterministicScanPool({
      repoPath: tmpDir,
      files: ['src/vuln.ts'],
      forceWorkers: true
    });
    assert.equal(poolRes.usedPool, true);
    assert.ok(poolRes.diagnostics.some((d) => d.ruleId === 'CP-SEC-GH-001'));
    assert.ok(poolRes.diagnostics.some((d) => d.ruleId === 'CP-SEC-REDOS-001'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
