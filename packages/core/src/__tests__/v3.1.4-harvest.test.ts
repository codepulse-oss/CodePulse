import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  CodePulseDatabase,
  TreeSitterGraphIndexer,
  analyzeDeadCodeAndUnusedDeps,
  computeSliceComplexityMetrics,
  detectDependencyLicenseConflicts,
  generateProjectDocs,
  generateProjectSbom,
  rankComplexityHotspots,
  runDeepIacScanner,
  scanGitHistoryForSecrets,
  testAstGrepPatternOnRepo
} from '../index.js';

const execFileAsync = promisify(execFile);

test('v3.1.4 harvest: AST cyclomatic/cognitive complexity & hotspot ranking', () => {
  const sample = `
export function complexRouter(req: any, flags: string[]) {
  if (!req || !req.user) return null;
  for (const flag of flags) {
    if (flag === 'admin' && req.role === 'super') {
      switch (req.mode) {
        case 'a':
          return req.id ? 1 : 2;
        case 'b':
          return 3;
        default:
          return 4;
      }
    }
  }
  return 0;
}`;
  const metrics = computeSliceComplexityMetrics(sample, 1, 16);
  assert.ok(metrics.cyclomaticComplexity >= 8);
  assert.ok(metrics.cognitiveComplexity >= 6);
  assert.equal(metrics.lineCount, 16);

  const ranked = rankComplexityHotspots([
    {
      id: 'n1',
      repoId: 'r1',
      file: 'src/router.ts',
      kind: 'function',
      name: 'complexRouter',
      qualifiedName: 'complexRouter',
      lineStart: 2,
      lineEnd: 16,
      language: 'typescript',
      cyclomaticComplexity: metrics.cyclomaticComplexity,
      cognitiveComplexity: metrics.cognitiveComplexity,
      lineCount: 16
    }
  ]);
  assert.equal(ranked.length, 1);
  assert.ok(ranked[0]!.cyclomaticComplexity >= 8);
});

test('v3.1.4 harvest: OSV copyleft license conflict audit & SBOM licenseBreakdown', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v314-lic-'));
  try {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'mit-app', license: 'MIT', dependencies: { chalk: '^5.0.0' } }), 'utf8');
    await fs.writeFile(
      path.join(dir, 'package-lock.json'),
      JSON.stringify({
        name: 'mit-app',
        lockfileVersion: 3,
        packages: {
          '': { name: 'mit-app', license: 'MIT' },
          'node_modules/chalk': { version: '5.3.0', license: 'MIT' },
          'node_modules/gpl-lib': { version: '1.0.0', license: 'GPL-3.0-only' }
        }
      }),
      'utf8'
    );
    const conflicts = await detectDependencyLicenseConflicts(dir);
    assert.ok(conflicts.some((c) => c.packageName === 'gpl-lib' && c.license.includes('GPL')));

    const sbom = await generateProjectSbom({ repoPath: dir, repoName: 'mit-app', format: 'cyclonedx' });
    assert.equal(sbom.licenseBreakdown.MIT, 1);
    assert.equal(sbom.licenseBreakdown.GPL, 1);
    assert.ok(sbom.licenseConflicts.some((c) => c.packageName === 'gpl-lib'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('v3.1.4 harvest: ast-grep live playground, IaC Docker hash checks, Knip groupedSummary & Sensitive Data RBAC matrix', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v314-core-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { unusedpkg: '^1.0.0' } }), 'utf8');
    await fs.writeFile(
      path.join(dir, 'src', 'index.ts'),
      `import express from 'express';\nconst app = express();\napp.get('/users', (req, res) => res.json([]));\nconsole.log('boot');\nexport function unusedHelper() { return 42; }\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'src', 'schema.sql'),
      `CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'Dockerfile'),
      `FROM node:22-alpine\nRUN npm install\nRUN pip install flask\n`,
      'utf8'
    );

    const astRes = await testAstGrepPatternOnRepo(dir, {
      language: 'typescript',
      pattern: 'console.log($$$ARGS)',
      fix: 'logger.debug($$$ARGS)',
      files: ['src/index.ts']
    });
    assert.ok(astRes.matches.length >= 1);
    assert.ok(astRes.matches[0]!.rewritePreview?.includes('logger.debug'));

    const iac = await runDeepIacScanner(dir, ['Dockerfile']);
    assert.ok(iac.findings.some((f) => f.rule_id === 'CP-IAC-DOCKER-004'));
    assert.ok(iac.findings.some((f) => f.rule_id === 'CP-IAC-DOCKER-005'));

    const repo = db.upsertRepo({ name: 'demo', localPath: dir });
    await new TreeSitterGraphIndexer(db).indexRepository(repo.id, dir);
    const nodes = db.getAstNodesForRepo(repo.id);
    const edges = db.getAstEdgesForRepo(repo.id);

    const dead = await analyzeDeadCodeAndUnusedDeps(dir, nodes, edges);
    assert.ok(dead.groupedSummary.unusedDepsCount >= 1);
    assert.ok(dead.groupedSummary.cleanupListMarkdown.includes('unusedpkg'));

    const docs = await generateProjectDocs({ db, repoId: repo.id, repoPath: dir, repoName: 'demo' });
    assert.ok(docs.rbacMatrixMd.includes('Sensitive Data Exposure Matrix'));
    assert.ok(docs.rbacMatrixMd.includes('users'));
  } finally {
    db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('v3.1.4 harvest: Secret Time-Machine detects leaked credentials in deleted git commit history', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v314-sec-'));
  try {
    await execFileAsync('git', ['init'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.email', 'test@codepulse.local'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.name', 'CodePulse Test'], { cwd: dir });

    const dummyStripe = ['sk', 'live', '51AbCdEfGhIjKlMnOpQrStUvWxYz123456'].join('_');
    await fs.writeFile(path.join(dir, 'config.ts'), `export const STRIPE = '${dummyStripe}';\n`, 'utf8');
    await execFileAsync('git', ['add', 'config.ts'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'add key'], { cwd: dir });

    // Even after overwriting/removing the secret in HEAD, commit history scan still detects it
    await fs.writeFile(path.join(dir, 'config.ts'), `export const STRIPE = process.env.STRIPE_KEY || '';\n`, 'utf8');
    await execFileAsync('git', ['add', 'config.ts'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'remove key'], { cwd: dir });

    const historyRes = await scanGitHistoryForSecrets(dir, 10);
    assert.ok(historyRes.commitsScanned >= 2);
    assert.ok(historyRes.findings.some((f) => f.ruleId.startsWith('CP-SEC-HISTORY')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
