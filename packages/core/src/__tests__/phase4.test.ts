import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  CodePulseReviewEngine,
  generateProjectDocs,
  revalidateFindings,
  runCommand,
  runControlledAutoFix,
  scanMainBranch
} from '../index.js';

test('Main-branch deep scan partitions semantic slices, detects SQL/TS drift + unguarded routes, and caches unchanged slices', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-p4-main-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });

    await fs.mkdir(path.join(tmpRepo, 'src', 'db'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'payments'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'src', 'db', '001_orders.sql'),
      `CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  total_cents INTEGER NOT NULL
);`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'db', 'types.ts'),
      `export interface Order {
  id: string;
  user_id: string;
}`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'routes', 'orders.ts'),
      `export function registerRoutes(app: any) {
  app.post('/api/orders/refund', async (req: any, res: any) => {
    return res.json({ refunded: true });
  });
}`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'payments', 'calc.ts'),
      `export function calcFee(amount: string) {
  return parseFloat(amount) * 0.025;
}`,
      'utf8'
    );

    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'seed main'], { cwd: tmpRepo });

    const repo = db.upsertRepo({ name: 'core-api', localPath: tmpRepo });
    const first = await scanMainBranch(db, { repoId: repo.id, repoPath: tmpRepo });

    assert.ok(first.slicesTotal >= 3);
    assert.equal(first.slicesAudited, first.slicesTotal);
    assert.ok(first.output.findings.some((f) => f.category === 'migration-drift'));
    assert.ok(first.output.findings.some((f) => f.category === 'auth'));
    assert.ok(first.output.findings.some((f) => f.rule_id === 'CP-FIN-001'));

    // Second scan without edits must hit slice SHA cache
    const second = await scanMainBranch(db, { repoId: repo.id, repoPath: tmpRepo });
    assert.equal(second.slicesCached, second.slicesTotal);
    assert.equal(second.slicesAudited, 0);

    // Docs generator
    const docsDir = path.join(tmpRepo, 'docs_out');
    const docs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath: tmpRepo,
      repoName: 'core-api',
      outputDir: docsDir
    });
    assert.equal(docs.writtenFiles.length, 5);
    assert.ok(docs.sequenceDiagramMd.includes('sequenceDiagram'));
    assert.ok(docs.architectureMd.includes('mermaid'));
    assert.ok(docs.apiCatalogMd.includes('POST /api/orders/refund'));
    assert.ok(docs.databaseErdMd.includes('orders'));
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('Controlled worktree auto-fix is opt-in, marks uncertain, and requires revalidate to promote to verified_fixed', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-p4-fix-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });

    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpRepo, 'src', 'db.ts'), 'export const ok = 1;\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: tmpRepo });

    // Introduce SQL injection uncommitted change
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'query.ts'),
      `export async function getUser(db: any, id: string) {
  return db.query(\`SELECT * FROM users WHERE id = \${id}\`);
}
`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'fix-demo', localPath: tmpRepo, autofixEnabled: false });
    const job = db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'fast' });

    const engine = new CodePulseReviewEngine(db);
    const initial = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'local_uncommitted',
      mode: 'fast',
      enableExternalSast: false
    });
    assert.ok(initial.findings.length >= 1);
    const sqliFinding = initial.findings.find((f) => f.rule_id === 'CP-SQL-001')!;
    assert.ok(sqliFinding);

    // Add deterministic replacement patch suggestion for test
    sqliFinding.patch_suggestion = "  return db.query('SELECT * FROM users WHERE id = $1', [id]);";
    db.saveFindings(job.id, repo.id, [sqliFinding]);

    // Must reject when autofix is off by default
    await assert.rejects(
      () =>
        runControlledAutoFix(db, {
          repoId: repo.id,
          repoPath: tmpRepo,
          findingId: sqliFinding.id
        }),
      /disabled by default/
    );

    // Run with explicit optIn: true in isolated worktree
    const attempt = await runControlledAutoFix(db, {
      repoId: repo.id,
      repoPath: tmpRepo,
      findingId: sqliFinding.id,
      optIn: true,
      validationCommand: ['node', '-e', 'process.exit(0)']
    });
    assert.equal(attempt.checksPassed, true);
    assert.equal(attempt.status, 'uncertain');
    assert.equal(db.getFinding(sqliFinding.id)?.status, 'uncertain');

    // Before workspace file is actually fixed, revalidate must keep it still_open
    const revalStillOpen = await revalidateFindings(db, {
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'local_uncommitted',
      baseScanId: job.id
    });
    assert.ok(revalStillOpen.stillOpenIds.includes(sqliFinding.id));
    assert.equal(db.getFinding(sqliFinding.id)?.status, 'still_open');

    // Now apply the fix to the workspace and revalidate -> promoted to verified_fixed!
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'query.ts'),
      `export async function getUser(db: any, id: string) {
  return db.query('SELECT * FROM users WHERE id = $1', [id]);
}
`,
      'utf8'
    );

    const revalFixed = await revalidateFindings(db, {
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'local_uncommitted',
      baseScanId: job.id
    });
    assert.ok(revalFixed.verifiedFixedIds.includes(sqliFinding.id));
    assert.equal(db.getFinding(sqliFinding.id)?.status, 'verified_fixed');
    assert.equal(revalFixed.output.merge_gate.passed, true);
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
