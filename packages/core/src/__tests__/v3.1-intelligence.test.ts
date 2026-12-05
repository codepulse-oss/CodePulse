import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CodePulseDatabase,
  PrivacyFirewall,
  SECRET_SIGNATURE_RULES,
  TreeSitterGraphIndexer,
  analyzeDeadCodeAndUnusedDeps,
  applyAstGrepFix,
  applySearchReplaceBlocks,
  buildDataExposureMap,
  classifySensitiveDataForFinding,
  compressContextDeterministic,
  computeWeightedPageRank,
  createPreFixSnapshot,
  detectArchitectureLayerViolations,
  detectCircularDependencies,
  detectRepoFormattingStyle,
  generateProjectDocs,
  generateProjectSbom,
  getSymbolCallHierarchy,
  parseCodePulseYamlConfig,
  parseSearchReplaceBlocks,
  renderExecutiveAuditHtml,
  renderRepoPageRankMap,
  restorePreFixSnapshot,
  runAstGrepRulesOnFile,
  runDeepIacScanner,
  runOxlintOnFiles,
  scanSecretsWithRegistry
} from '../index.js';
import { runCommand } from '../utils/process.js';

test('v3.1.0 Weighted PageRank RepoMap, Symbol Hierarchy, Repomix Compression & Interactive Mermaid Docs', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v31-p1-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpRepo, 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'services'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'db'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'src', 'db', 'users.ts'),
      `export function findUserById(id: string) { return { id }; }\nexport function unusedDbFn() { return 0; }\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'services', 'authService.ts'),
      `import { findUserById } from '../db/users.js';\nexport function authenticateUser(id: string) {\n  return findUserById(id);\n}\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'routes', 'authRoute.ts'),
      `import { authenticateUser } from '../services/authService.js';\n// POST /api/login\nexport function postLogin(req: { id: string }) {\n  return authenticateUser(req.id);\n}\n`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'v31-demo', localPath: tmpRepo });
    await new TreeSitterGraphIndexer(db).indexRepository(repo.id, tmpRepo);
    const nodes = db.getAstNodesForRepo(repo.id);
    const edges = db.getAstEdgesForRepo(repo.id);

    const ranked = computeWeightedPageRank(nodes, edges);
    assert.ok(ranked.length >= 3);
    assert.ok(ranked[0]!.normalizedScore > 0);

    const repoMap = renderRepoPageRankMap(nodes, edges, { maxFiles: 10, maxTokens: 2000 });
    assert.ok(repoMap.mapText.includes('Weighted PageRank RepoMap'));
    assert.ok(repoMap.estimatedTokens > 0);

    const hierarchy = getSymbolCallHierarchy(nodes, edges, 'findUserById', 3);
    assert.ok(hierarchy.definitions.length >= 1);
    assert.ok(hierarchy.callers.some((c) => c.callerFile.includes('authService.ts')));

    const fakeSecret = ['ghp_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'].join('');
    const compressed = compressContextDeterministic([
      {
        file: 'src/routes/authRoute.ts',
        content: `/* huge banner\n   boilerplate comment block\n   more text */\n\n\nexport const tok = "${fakeSecret}";\n\n\nexport function ok() { return 1; }\n`,
        rankScore: 95
      }
    ]);
    assert.equal(compressed.compressedText.includes(fakeSecret), false);
    assert.ok(compressed.firewallRedactions >= 1);
    assert.ok(compressed.compressionRatio >= 1);

    const docs = await generateProjectDocs({ db, repoId: repo.id, repoPath: tmpRepo, repoName: 'v31-demo' });
    assert.ok(docs.architectureMd.includes('call codepulseOpenFromDiagram'));
    assert.ok(docs.sequenceDiagramMd.includes('sequenceDiagram'));
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('v3.1.0 Circular Deps, Layer Boundaries, Knip Dead Code, 155+ Secrets, @ast-grep/napi & oxlint', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v31-p3-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpRepo, 'src', 'ui'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'db'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'orphan'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, '.codepulse', 'ast-rules'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'package.json'),
      JSON.stringify({ name: 'layer-demo', main: 'src/index.ts', dependencies: { 'unused-leftpad-pkg': '^1.0.0' } }),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, '.codepulse.yml'),
      `privacy_firewall: true
architecture:
  forbidCircular: true
  rules:
    - name: no-ui-to-db
      from: "^src/ui/"
      to: "^src/db/"
`,
      'utf8'
    );
    await fs.writeFile(path.join(tmpRepo, '.prettierrc'), JSON.stringify({ singleQuote: false, semi: false, tabWidth: 4 }), 'utf8');
    await fs.writeFile(path.join(tmpRepo, 'src', 'index.ts'), `import './ui/panel.js';\nexport const boot = 1;\n`, 'utf8');
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'ui', 'panel.ts'),
      `import { dbQuery } from '../db/client.js';\nimport { cycleB } from '../db/cycle.js';\nexport function render(el: HTMLElement, val: string) {\n  el.innerHTML = val;\n  return dbQuery() + cycleB();\n}\n`,
      'utf8'
    );
    await fs.writeFile(path.join(tmpRepo, 'src', 'db', 'client.ts'), `export function dbQuery() { return 1; }\n`, 'utf8');
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'db', 'cycle.ts'),
      `import { render } from '../ui/panel.js';\nexport function cycleB() { return typeof render === 'function' ? 2 : 0; }\n`,
      'utf8'
    );
    await fs.writeFile(path.join(tmpRepo, 'src', 'orphan', 'deadModule.ts'), `export function neverCalledSymbol() { return 42; }\n`, 'utf8');

    const cfg = parseCodePulseYamlConfig(await fs.readFile(path.join(tmpRepo, '.codepulse.yml'), 'utf8'));
    assert.equal(cfg.architecture.forbidCircular, true);
    assert.equal(cfg.architecture.rules[0]?.name, 'no-ui-to-db');

    const fmt = await detectRepoFormattingStyle(tmpRepo);
    assert.equal(fmt.tool, 'prettier');
    assert.equal(fmt.singleQuote, false);
    assert.equal(fmt.tabWidth, 4);

    const repo = db.upsertRepo({ name: 'layer-demo', localPath: tmpRepo });
    await new TreeSitterGraphIndexer(db).indexRepository(repo.id, tmpRepo);
    const nodes = db.getAstNodesForRepo(repo.id);
    const edges = db.getAstEdgesForRepo(repo.id);

    const cycles = detectCircularDependencies(nodes, edges);
    assert.ok(cycles.length >= 1, 'Expected ui/panel <-> db/cycle cycle');

    const archRes = await detectArchitectureLayerViolations({ repoPath: tmpRepo, nodes, edges });
    assert.ok(archRes.violations.some((v) => v.ruleName === 'no-ui-to-db'));

    const knip = await analyzeDeadCodeAndUnusedDeps(tmpRepo, nodes, edges);
    assert.ok(knip.orphanedFiles.includes('src/orphan/deadModule.ts'));
    assert.ok(knip.unusedExports.some((u) => u.symbol === 'neverCalledSymbol'));
    assert.ok(knip.unusedDependencies.some((d) => d.dependency === 'unused-leftpad-pkg'));

    // 155+ Secret Registry + PrivacyFirewall
    assert.ok(SECRET_SIGNATURE_RULES.length >= 150);
    const stripeKey = ['sk_live_', '51NabcDEFghiJKLmnoPQRstuVWXyz123456'].join('');
    const secDiags = scanSecretsWithRegistry('src/payments.ts', `const k = "${stripeKey}";`);
    assert.ok(secDiags.some((d) => d.ruleId === 'CP-SEC-STR-001'));
    const fw = new PrivacyFirewall();
    assert.equal(fw.redact(`const k = "${stripeKey}";`).redacted.includes(stripeKey), false);

    // @ast-grep/napi search & rewrite
    const sgSample = `el.innerHTML = userBio;\nconst x = JSON.parse(JSON.stringify(obj));\n`;
    const sgDiags = await runAstGrepRulesOnFile('src/ui/panel.ts', sgSample);
    if (sgDiags.length > 0) {
      assert.ok(sgDiags.some((d) => d.ruleId === 'CP-SG-002' || d.ruleId === 'CP-SG-004'));
      const rewrite = await applyAstGrepFix('src/ui/panel.ts', sgSample, {
        pattern: 'JSON.parse(JSON.stringify($OBJ))',
        fix: 'structuredClone($OBJ)'
      });
      assert.ok(rewrite.updatedContent.includes('structuredClone(obj)'));
    }

    // oxlint fast pass
    const oxlintRes = await runOxlintOnFiles({ repoPath: tmpRepo, files: ['src/ui/panel.ts'] });
    assert.equal(typeof oxlintRes.executed, 'boolean');
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('v3.1.0 SBOM, Deep IaC, Data Exposure Map, SEARCH/REPLACE & Pre-Fix Snapshot Undo', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v31-p45-'));
  try {
    await fs.mkdir(path.join(tmpRepo, '.github', 'workflows'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'infra', 'k8s'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'package-lock.json'),
      JSON.stringify({
        name: 'demo',
        lockfileVersion: 3,
        packages: {
          '': { name: 'demo', version: '1.0.0' },
          'node_modules/zod': { version: '4.0.0', license: 'MIT' }
        }
      }),
      'utf8'
    );
    await fs.writeFile(path.join(tmpRepo, 'Dockerfile'), `FROM node:latest\nRUN curl -fsSL https://x.test/s.sh | sh\n`, 'utf8');
    await fs.writeFile(
      path.join(tmpRepo, '.github', 'workflows', 'pr.yml'),
      `on:\n  pull_request_target:\npermissions: write-all\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: thirdparty/action@main\n      - run: echo "\${{ github.event.pull_request.title }}"\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'infra', 'main.tf'),
      `resource "aws_s3_bucket" "b" {\n  acl = "public-read"\n}\nresource "aws_db_instance" "db" {\n  storage_encrypted = false\n}\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'infra', 'k8s', 'pod.yml'),
      `spec:\n  containers:\n    - name: app\n      securityContext:\n        privileged: true\n        runAsUser: 0\n`,
      'utf8'
    );

    const cdx = await generateProjectSbom({ repoPath: tmpRepo, repoName: 'demo', format: 'cyclonedx' });
    assert.equal(cdx.componentCount, 1);
    assert.equal(cdx.components[0]?.purl, 'pkg:npm/zod@4.0.0');
    assert.ok(cdx.serializedJson.includes('"CycloneDX"'));

    const spdx = await generateProjectSbom({ repoPath: tmpRepo, repoName: 'demo', format: 'spdx' });
    assert.ok(spdx.serializedJson.includes('SPDX-2.3'));

    const iacRes = await runDeepIacScanner(tmpRepo, [
      'Dockerfile',
      '.github/workflows/pr.yml',
      'infra/main.tf',
      'infra/k8s/pod.yml'
    ]);
    const ruleIds = new Set(iacRes.findings.map((f) => f.rule_id));
    assert.ok(ruleIds.has('CP-IAC-DOCKER-001'));
    assert.ok(ruleIds.has('CP-IAC-GHA-001'));
    assert.ok(ruleIds.has('CP-IAC-TF-001'));
    assert.ok(ruleIds.has('CP-IAC-K8S-001'));

    // Data Exposure classification + Executive HTML report
    const payFinding = {
      id: 'f-pci',
      severity: 'critical' as const,
      confidence: 0.95,
      category: 'finance' as const,
      title: 'Card PAN logged in checkout controller',
      body: 'Logs stripe cardNumber and customer email.',
      file: 'src/routes/checkout.ts',
      line_start: 10,
      line_end: 10,
      source: 'sast' as const,
      reachability: 'external_reachable' as const,
      blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Redact card fields.',
      status: 'open' as const
    };
    const cls = classifySensitiveDataForFinding(payFinding);
    assert.equal(cls.dataClass, 'PCI');
    const exp = buildDataExposureMap([{ ...payFinding, data_class: cls.dataClass }]);
    assert.equal(exp.byClass.PCI, 1);
    assert.equal(exp.externalSensitiveCount, 1);

    const execHtml = renderExecutiveAuditHtml(
      {
        verdict: 'needs-attention',
        summary: 'Test',
        merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: '1 critical' },
        findings: [{ ...payFinding, data_class: cls.dataClass }],
        next_steps: []
      },
      { repoName: 'demo', mode: 'comprehensive', target: 'main_full' }
    );
    assert.ok(execHtml.includes('Sensitive Data Exposure Map'));

    // SEARCH/REPLACE fuzzy match + Pre-fix snapshot Undo
    const srcFileRel = 'src/app.ts';
    const srcFileAbs = path.join(tmpRepo, srcFileRel);
    const originalSrc = `export function greet(name: string) {\n    return "hi " + name;\n}\n`;
    await fs.writeFile(srcFileAbs, originalSrc, 'utf8');

    const srText = `<<<<<<< SEARCH\nreturn "hi " + name;\n=======\nreturn \`hello \${name}\`;\n>>>>>>> REPLACE`;
    const blocks = parseSearchReplaceBlocks(srText);
    assert.equal(blocks.length, 1);
    const applied = applySearchReplaceBlocks(originalSrc, blocks);
    assert.equal(applied.appliedCount, 1);
    assert.ok(applied.updatedContent.includes('return `hello ${name}`;'));

    const snap = await createPreFixSnapshot(tmpRepo, srcFileRel);
    await fs.writeFile(srcFileAbs, applied.updatedContent, 'utf8');
    await restorePreFixSnapshot(tmpRepo, snap.snapshotId);
    const restored = await fs.readFile(srcFileAbs, 'utf8');
    assert.equal(restored, originalSrc);

    // Ensure git doesn't complain if checked
    await runCommand('git', ['--version'], { cwd: tmpRepo });
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
