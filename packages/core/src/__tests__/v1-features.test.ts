import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  TreeSitterGraphIndexer,
  addIgnoredPattern,
  computePulseScore,
  estimateScanPreFlight,
  filterFindingsByMemory,
  generateSmartContextPack,
  loadFeedbackMemory,
  removeIgnoredPattern,
  runCrossLayerDriftRadar,
  scanDependenciesWithOsv,
  type ReviewFinding
} from '../index.js';

test('Cross-Layer Drift Radar detects DB/TS column drift, unguarded admin routes, and API path mismatch', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-radar-'));
  const dbPath = path.join(tmpRepo, 'test.sqlite');
  const db = new CodePulseDatabase(dbPath);
  try {
    await fs.mkdir(path.join(tmpRepo, 'db'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'models'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'ui'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'db', '001.sql'),
      `CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL
);\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'models', 'invoice.ts'),
      `export interface Invoices {
  id: string;
  amount_dollars: number;
  currency: string;
  ghost_field?: string;
}\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'routes', 'admin.ts'),
      `export function register(app: any) {
  app.delete('/api/admin/users/:id', async (req: any, res: any) => {
    await db.query('DELETE FROM users WHERE id = ' + req.params.id);
    res.json({ ok: true });
  });
}\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'ui', 'panel.ts'),
      `export async function removeUser(id: string) {
  return fetch('/api/admin/userz/' + id, { method: 'DELETE' });
}\n`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'radar-repo', localPath: tmpRepo });
    const indexer = new TreeSitterGraphIndexer(db);
    await indexer.indexRepository(repo.id, tmpRepo);
    const nodes = db.getAstNodesForRepo(repo.id);

    const findings = await runCrossLayerDriftRadar(tmpRepo, nodes);
    assert.ok(findings.length >= 2, `Expected >= 2 cross-layer findings, got ${findings.length}`);
    assert.ok(
      findings.some((f) => f.id.startsWith('radar-')),
      'Expected radar-* findings from Cross-Layer Drift Radar'
    );
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('OSV scanner parses dependencies, maps CVEs, and falls back cleanly offline', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-osv-'));
  try {
    await fs.writeFile(
      path.join(tmpRepo, 'package.json'),
      JSON.stringify({
        name: 'sample',
        dependencies: {
          lodash: '^4.17.20'
        }
      }),
      'utf8'
    );

    const mockFetch = (async () => ({
      ok: true,
      json: async () => ({
        results: [
          {
            vulns: [
              {
                id: 'GHSA-35jh-r3h4-6jhm',
                summary: 'Command Injection in lodash',
                severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H' }]
              }
            ]
          }
        ]
      })
    })) as unknown as typeof fetch;

    const online = await scanDependenciesWithOsv({ repoPath: tmpRepo, fetchImpl: mockFetch });
    assert.equal(online.offlineFallback, false);
    assert.equal(online.checkedCount, 1);
    assert.equal(online.diagnostics.length, 1);
    assert.equal(online.diagnostics[0]?.ruleId, 'GHSA-35jh-r3h4-6jhm');
    assert.equal(online.diagnostics[0]?.severity, 'high');

    const offlineFetch = (async () => {
      throw new Error('ENOTFOUND api.osv.dev');
    }) as unknown as typeof fetch;
    const offline = await scanDependenciesWithOsv({ repoPath: tmpRepo, fetchImpl: offlineFetch });
    assert.equal(offline.offlineFallback, true);
    assert.equal(offline.diagnostics.length, 0);
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Team Feedback Memory persists ignored patterns in .codepulse/memory.json and suppresses matches', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-mem-'));
  try {
    const sampleFinding: ReviewFinding = {
      id: 'f-mem-1',
      severity: 'medium',
      tier: 'Minor',
      confidence: 0.7,
      category: 'security',
      title: 'Potential XSS in template',
      body: 'Body',
      file: 'src/render.ts',
      line_start: 10,
      line_end: 10,
      source: 'sast',
      rule_id: 'custom-xss-1',
      blast_radius: { risk_score: 10, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Escape HTML',
      status: 'open'
    };

    const rule = await addIgnoredPattern(tmpRepo, {
      finding: sampleFinding,
      reason: 'Sanitized upstream via DOMPurify'
    });
    const store = await loadFeedbackMemory(tmpRepo);
    assert.equal(store.rules.length, 1);

    const filtered = await filterFindingsByMemory(tmpRepo, [sampleFinding]);
    assert.equal(filtered.findings.length, 0);
    assert.equal(filtered.suppressedCount, 1);

    const removed = await removeIgnoredPattern(tmpRepo, rule.id);
    assert.equal(removed, true);
    const afterRemove = await filterFindingsByMemory(tmpRepo, [sampleFinding]);
    assert.equal(afterRemove.findings.length, 1);
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Pre-Flight estimator, Smart Context Pack, and Pulse History scoring work end-to-end', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-pulse-'));
  const dbPath = path.join(tmpRepo, 'pulse.sqlite');
  const db = new CodePulseDatabase(dbPath);
  try {
    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'billing.ts'),
      `export function chargeCustomer(amountCents: number): number {\n  return amountCents;\n}\n`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'pulse-repo', localPath: tmpRepo });
    const indexer = new TreeSitterGraphIndexer(db);
    await indexer.indexRepository(repo.id, tmpRepo);

    const estimate = await estimateScanPreFlight({
      db,
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'directory'
    });
    assert.ok(estimate.fileCount >= 1);
    assert.ok(estimate.rawTokens > 0);
    assert.ok(estimate.tokenSavingsPercent >= 0);

    const pack = await generateSmartContextPack({
      db,
      repoId: repo.id,
      repoPath: tmpRepo,
      repoName: 'pulse-repo',
      format: 'markdown'
    });
    assert.ok(pack.content.includes('Smart Context Pack — pulse-repo'));
    assert.ok(pack.content.includes('src/billing.ts'));

    assert.equal(computePulseScore({ critical: 0, high: 0, medium: 0, low: 0 }), 100);
    const rec = db.recordPulseScore({
      repoId: repo.id,
      findings: [
        {
          id: 'f1',
          severity: 'critical',
          confidence: 0.9,
          category: 'security',
          title: 'Crit',
          body: 'Crit',
          file: 'src/billing.ts',
          line_start: 1,
          line_end: 1,
          source: 'sast',
          blast_radius: { risk_score: 20, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix',
          status: 'open'
        }
      ]
    });
    assert.equal(rec.pulseScore, 78);
    assert.equal(db.listPulseHistory(repo.id).length, 1);
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5 });
  }
});
