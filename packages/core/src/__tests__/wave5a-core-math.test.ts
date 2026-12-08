import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  CodePulseDatabase,
  UnifiedModuleResolver,
  analyzeDeadCodeAndUnusedDeps,
  buildSharedModuleGraph,
  calibrateBayesianConfidence,
  characterUniformityChiSquare,
  computeBootstrapConfidenceInterval,
  computeGiniCoefficient,
  computeLinearForecastAndAnomalies,
  computeLouvainModularity,
  computeRobertMartinInstability,
  computeWelchSignificance,
  detectArchitectureLayerViolations,
  evaluateSafeRiskFormula,
  getBundledIacRulesCount,
  normalizedShannonEntropy,
  parseCodePulseYamlConfig,
  proveFindingAndFix,
  runDeepIacScanner,
  runExtendedDetectors,
  runSqlAndRlsAudit,
  scanSecretsWithRegistry,
  verifyRegexRedos
} from '../index.js';

test('Wave 5A-1: UnifiedModuleResolver (oxc-resolver), graphology architecture rules & dead-code entrypoint tracing', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-w5a-res-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src', 'ui'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'db'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'legacy'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@db/*': ['src/db/*'] }
        }
      }),
      'utf8'
    );
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ main: './src/index.ts' }), 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src', 'index.ts'), "import './ui/page.js';\nexport const ok = true;\n", 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src', 'ui', 'page.ts'), "import { q } from '@db/client';\nexport const p = q;\n", 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src', 'db', 'client.ts'), 'export const q = 1;\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src', 'legacy', 'unused.ts'), 'export const staleDeadFn = 1;\n', 'utf8');

    const resolver = new UnifiedModuleResolver({
      repoPath: tmpDir,
      knownFiles: ['src/index.ts', 'src/ui/page.ts', 'src/db/client.ts', 'src/legacy/unused.ts']
    });
    assert.equal(resolver.resolve('src/ui/page.ts', '@db/client'), 'src/db/client.ts');
    assert.equal(resolver.resolve('src/index.ts', './ui/page.js'), 'src/ui/page.ts');

    const nodes = [
      { id: 'n1', repoId: 'r1', file: 'src/index.ts', kind: 'module' as const, name: 'index', qualifiedName: 'src/index.ts', lineStart: 1, lineEnd: 1, language: 'typescript' },
      { id: 'n2', repoId: 'r1', file: 'src/ui/page.ts', kind: 'module' as const, name: 'page', qualifiedName: 'src/ui/page.ts', lineStart: 1, lineEnd: 1, language: 'typescript' },
      { id: 'n3', repoId: 'r1', file: 'src/db/client.ts', kind: 'module' as const, name: 'client', qualifiedName: 'src/db/client.ts', lineStart: 1, lineEnd: 1, language: 'typescript' },
      { id: 'n4', repoId: 'r1', file: 'src/legacy/unused.ts', kind: 'module' as const, name: 'unused', qualifiedName: 'src/legacy/unused.ts', lineStart: 1, lineEnd: 1, language: 'typescript' }
    ];
    const edges = [
      { id: 'e1', repoId: 'r1', sourceNodeId: 'n1', targetName: './ui/page.js', kind: 'imports' as const, file: 'src/index.ts', line: 1 },
      { id: 'e2', repoId: 'r1', sourceNodeId: 'n2', targetName: '@db/client', kind: 'imports' as const, file: 'src/ui/page.ts', line: 1 }
    ];

    const { graph } = buildSharedModuleGraph(nodes, edges, { repoPath: tmpDir, resolver });
    assert.equal(graph.hasEdge('src/ui/page.ts', 'src/db/client.ts'), true);

    const cfg = parseCodePulseYamlConfig(`
risk_formula: "critical * 20 + high * 10"
architecture:
  forbidCircular: true
  rules:
    - name: ui-no-db
      type: reachable
      from: "^src/index\\\\.ts$"
      via: "^src/ui/"
      to: "^src/db/"
    - name: db-via-only-service
      type: viaOnly
      from: "^src/service/"
      to: "^src/db/"
    - name: no-orphans
      type: orphan
      from: "^src/legacy/"
`);
    assert.equal(cfg.riskFormula, 'critical * 20 + high * 10');

    const arch = await detectArchitectureLayerViolations({ repoPath: tmpDir, nodes, edges, config: cfg });
    assert.ok(arch.violations.some((v) => v.ruleName === 'ui-no-db' && v.kind === 'reachability_violation'));
    assert.ok(arch.violations.some((v) => v.ruleName === 'db-via-only-service' && v.kind === 'via_only_violation'));
    assert.ok(arch.violations.some((v) => v.ruleName === 'no-orphans' && v.kind === 'orphan_module'));

    const dead = await analyzeDeadCodeAndUnusedDeps(tmpDir, nodes, edges);
    assert.ok(dead.orphanedFiles.includes('src/legacy/unused.ts'));
    assert.equal(dead.orphanedFiles.includes('src/db/client.ts'), false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 5A-2: @libpg-query/parser SQL AST + PL/pgSQL audit & worker-safe recheck ReDoS verifier', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-w5a-sql-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'migrations'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'migrations', '001.sql'),
      `
      CREATE TABLE orders (id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE logs (id uuid PRIMARY KEY);
      ALTER TABLE logs ENABLE ROW LEVEL SECURITY;
      CREATE POLICY open_logs ON logs FOR SELECT TO PUBLIC USING (true);
      CREATE FUNCTION unsafe_rpc(p_user_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
        EXECUTE 'SELECT * FROM orders WHERE user_id = ' || p_user_id;
      END;
      $$;
      `,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'regexes.ts'),
      `export const badRe = /(a+)+$/;\nexport const safeRe = /^[a-z0-9_-]+$/;\n`,
      'utf8'
    );

    const sqlFindings = await runSqlAndRlsAudit({
      repoPath: tmpDir,
      files: ['migrations/001.sql']
    });
    const ruleIds = new Set(sqlFindings.map((f) => f.rule_id));
    assert.ok(ruleIds.has('CP-SQL-RLS-001'), 'Must detect permissive PUBLIC USING (true) policy via PG AST');
    assert.ok(ruleIds.has('CP-SQL-RLS-002'), 'Must detect CREATE TABLE orders missing ENABLE ROW LEVEL SECURITY');
    assert.ok(ruleIds.has('CP-SQL-RPC-001'), 'Must detect SECURITY DEFINER missing SET search_path via PG AST');
    assert.ok(ruleIds.has('CP-SQL-DYN-001'), 'Must detect PL/pgSQL EXECUTE concatenation SQL injection');

    const badVerdict = await verifyRegexRedos('(a+)+$', '');
    assert.equal(badVerdict.vulnerable, true);
    assert.ok(badVerdict.witness && badVerdict.witness.length > 0);
    const safeVerdict = await verifyRegexRedos('^[a-z0-9_-]+$', '');
    assert.equal(safeVerdict.vulnerable, false);

    const extDiags = await runExtendedDetectors({ repoPath: tmpDir, files: ['src/regexes.ts'] });
    const redos = extDiags.find((d) => d.ruleId === 'CP-SEC-REDOS-001');
    assert.ok(redos, 'Extended detector must confirm ReDoS via recheck');
    assert.ok(redos?.message.includes('witness:'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 5A-3: Pure-TS Math Engine (regression, Z-score, Gini, modularity, Bayesian, bootstrap, Welch & safe AST formula eval)', () => {
  const ts = computeLinearForecastAndAnomalies([95, 92, 90, 88, 86, 40], 3);
  assert.ok(ts.slope < 0);
  assert.equal(ts.forecast.length, 3);
  assert.ok(ts.anomalyIndices.includes(5), 'Sharp score drop to 40 should trigger Z-score anomaly');

  assert.equal(computeRobertMartinInstability(2, 8), 0.8);
  assert.ok(computeGiniCoefficient([0, 0, 0, 10]) > 0.7);
  assert.equal(computeGiniCoefficient([5, 5, 5, 5]), 0);

  const modQ = computeLouvainModularity(
    [
      { source: 'a', target: 'b', weight: 2 },
      { source: 'c', target: 'd', weight: 2 }
    ],
    new Map([
      ['a', 0],
      ['b', 0],
      ['c', 1],
      ['d', 1]
    ])
  );
  assert.ok(modQ > 0.3);

  const cal = calibrateBayesianConfidence({
    baseConfidence: 0.75,
    corroboratedCount: 3,
    reachability: 'external_reachable',
    cisaKev: true
  });
  assert.ok(cal > 0.95 && cal <= 0.99);

  const ci = computeBootstrapConfidenceInterval([0.85, 0.88, 0.9, 0.87, 0.91]);
  assert.ok(ci.lower <= ci.mean && ci.mean <= ci.upper);

  const welch = computeWelchSignificance([0.91, 0.92, 0.9, 0.93], [0.51, 0.5, 0.52, 0.49]);
  assert.equal(welch.significantAt95, true);

  assert.ok(normalizedShannonEntropy('xK9$mP2@qL7#vN4&') > 0.85);
  assert.ok(characterUniformityChiSquare('xK9mP2qL7vN4zR8w').uniformityScore > 0.5);

  const okEval = evaluateSafeRiskFormula('clamp(100 - (critical * 20 + high * 10), 0, 100)', {
    critical: 2,
    high: 1
  });
  assert.equal(okEval.ok, true);
  assert.equal(okEval.value, 50);

  for (const evil of [
    'constructor.constructor("return process")()',
    '__proto__',
    'process.exit(1)',
    'a["b"]',
    'min(1, 2); 3',
    'x = 5'
  ]) {
    const blocked = evaluateSafeRiskFormula(evil, { a: 1 });
    assert.equal(blocked.ok, false, `Must reject unsafe formula "${evil}"`);
  }
});

test('Wave 5A-4: Bundled IaC rules (>= 60), Gitleaks secret allowlists & Red->Green AST Mutation Proof', async () => {
  assert.ok(getBundledIacRulesCount() >= 60, `Expected >=60 IaC rules, got ${getBundledIacRulesCount()}`);

  // Secret allowlists ignore SRI hashes & fixtures while catching real tokens
  assert.equal(
    scanSecretsWithRegistry('src/index.html', '<script integrity="sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC"></script>').length,
    0
  );
  assert.equal(
    scanSecretsWithRegistry('src/config.ts', `export const gh = "${['ghp_', 'AbCdEf1234567890GhIjKlMnOpQrStUvWxYz'].join('')}";`).length,
    1
  );

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-w5a-iac-'));
  try {
    await fs.writeFile(path.join(tmpDir, 'values.yaml'), 'privileged: true\nrunAsNonRoot: false\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'template.yaml'), 'AWSTemplateFormatVersion: "2010-09-09"\nResources:\n  B:\n    Properties:\n      AccessControl: PublicRead\n', 'utf8');
    const iacRes = await runDeepIacScanner(tmpDir, ['values.yaml', 'template.yaml']);
    assert.ok(iacRes.findings.some((f) => f.rule_id === 'CP-IAC-HELM-001'));
    assert.ok(iacRes.findings.some((f) => f.rule_id === 'CP-IAC-CFN-001'));

    // Targeted AST Mutation Proof on Red -> Green worktree fix
    const repoDir = path.join(tmpDir, 'mut-repo');
    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(repoDir, 'src', 'auth.mjs'), 'export function isAdmin(role) {\n  return role === "guest" ? false : false;\n}\n', 'utf8');
    await fs.writeFile(
      path.join(repoDir, 'src', 'auth.test.mjs'),
      `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { isAdmin } from './auth.mjs';\ntest('admin check', () => {\n  assert.equal(isAdmin('admin'), true);\n  assert.equal(isAdmin('guest'), false);\n});\n`,
      'utf8'
    );
    execFileSync('git', ['init'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'CodePulse'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    const db = new CodePulseDatabase(':memory:');
    try {
      const repo = db.upsertRepo({ name: 'mut-repo', localPath: repoDir, autofixEnabled: true });
      const job = db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'fast' });
      db.saveFindings(job.id, repo.id, [
        {
          id: 'mut-f1',
          severity: 'high',
          confidence: 0.9,
          category: 'auth',
          title: 'Broken admin check',
          body: 'isAdmin always returns false',
          file: 'src/auth.mjs',
          line_start: 2,
          line_end: 2,
          source: 'sast',
          blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Compare role === "admin".',
          status: 'open'
        }
      ]);

      const proof = await proveFindingAndFix(db, {
        repoId: repo.id,
        repoPath: repoDir,
        findingId: 'mut-f1',
        reproTestPath: 'src/auth.test.mjs',
        customPatchByFile: {
          'src/auth.mjs': 'export function isAdmin(role) {\n  return role === "admin" ? true : false;\n}\n'
        },
        runMutationVerification: true
      });
      assert.equal(proof.provenFixed, true);
      assert.ok((proof.mutantsTotal ?? 0) >= 1);
      assert.equal(proof.mutantsKilled, proof.mutantsTotal);
      assert.equal(proof.mutationScore, 100);
      assert.ok(proof.receiptSectionMarkdown.includes('Mutation Proof:'));
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
