import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  CodePulseReviewEngine,
  TreeSitterGraphIndexer,
  runExtendedDetectors
} from '../index.js';

test('v1.3 extended detectors catch a11y, dead-code, performance, env-config, reliability, i18n, and iac-docker issues', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-v13-ext-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.github', 'workflows'), { recursive: true });

    await fs.writeFile(path.join(tmpDir, 'src', 'real.ts'), 'export const x = 1;\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'page.tsx'),
      [
        "import { foo } from './missing-module';",
        'export function Card({ onTap }: { onTap: () => void }) {',
        '  return <div onClick={onTap}><img src="/a.png" /><input type="text" /></div>;',
        '}',
        'export async function loadAll(ids: string[], api: any) {',
        '  return Promise.all(ids.map(async (id) => await api.query(`SELECT * FROM users`)));',
        '}',
        'export function early(n: number) {',
        '  debugger;',
        '  return n + 1;',
        '  return n + 2;',
        '}',
        'export const pub = process.env.NEXT_PUBLIC_SECRET_KEY;',
        'export function checkAuth(sig: string, expected: string) {',
        '  try { if (sig === expected) return true; } catch {}',
        '  return isAdminUser || true;',
        '}',
        'export const corsCfg = { origin: "*", credentials: true };'
      ].join('\n'),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'styles.css'),
      '[dir="rtl"] body { direction: rtl; }\n.box { margin-left: 12px; }\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'Dockerfile'),
      'FROM node:latest\nRUN curl -fsSL https://example.com/install.sh | bash\nCMD ["node", "app.js"]\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, '.github', 'workflows', 'ci.yml'),
      'permissions: write-all\njobs:\n  b:\n    steps:\n      - run: echo "${{ github.event.issue.title }}"\n',
      'utf8'
    );

    const diags = await runExtendedDetectors({
      repoPath: tmpDir,
      files: ['src/real.ts', 'src/page.tsx', 'src/styles.css', 'Dockerfile', '.github/workflows/ci.yml']
    });

    const cats = new Set(diags.map((d) => d.category));
    assert.ok(cats.has('accessibility'), 'Expected accessibility findings');
    assert.ok(cats.has('dead-code'), 'Expected dead-code / broken import findings');
    assert.ok(cats.has('performance'), 'Expected performance / N+1 findings');
    assert.ok(cats.has('env-config'), 'Expected env-config findings');
    assert.ok(cats.has('reliability'), 'Expected reliability findings');
    assert.ok(cats.has('i18n'), 'Expected i18n RTL CSS finding');
    assert.ok(cats.has('iac-docker'), 'Expected Docker & GitHub Actions findings');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('v1.3 Full Spectrum Audit (comprehensive) + DB zombie reconciliation + AST concurrency lock', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-v13-full-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'index.html'), '<html><head><title>App</title></head><body><h1>Hi</h1></body></html>', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'app.ts'),
      'export async function run(db: any, id: string) {\n  try { return await db.query(`SELECT * FROM t WHERE id = ${id}`); } catch {}\n}\n',
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'test/comprehensive-repo', localPath: tmpDir });

    // Zombie reconciliation test
    const z1 = db.createJob({ repoId: repo.id, target: 'branch_diff', mode: 'debate', prNumber: 21 });
    db.updateJobProgress(z1.id, { status: 'running', progress: 25, currentStep: 'Updating Tree-sitter AST graph...' });
    const reconciled = db.reconcileZombieJobs();
    assert.equal(reconciled, 1);
    const cleaned = db.getJob(z1.id)!;
    assert.equal(cleaned.status, 'cancelled');
    assert.equal(cleaned.repoName, 'test/comprehensive-repo');
    assert.equal(cleaned.prNumber, 21);

    // Concurrent Tree-sitter AST indexing serialization + AbortSignal
    const indexer = new TreeSitterGraphIndexer(db);
    const [s1, s2] = await Promise.all([
      indexer.indexRepository(repo.id, tmpDir),
      indexer.indexRepository(repo.id, tmpDir)
    ]);
    assert.ok(s1.totalFilesScanned >= 1 && s2.totalFilesScanned >= 1);

    const ac = new AbortController();
    ac.abort();
    await assert.rejects(() => indexer.indexRepository(repo.id, tmpDir, undefined, ac.signal), /aborted/i);

    // Comprehensive mode runs all engines + SEO/GEO cleanly
    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpDir,
      target: 'directory',
      mode: 'comprehensive',
      enableExternalSast: false
    });
    assert.ok(out.findings.length >= 2);
    assert.ok(typeof out.seoScore === 'number' && typeof out.geoScore === 'number');
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
