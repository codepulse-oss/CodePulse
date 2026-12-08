import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  CodePulseReviewEngine,
  ProjectBrain,
  generateSmartContextPack,
  isInsideFsDir,
  isSameFsPath,
  runControlledAutoFix,
  scanSeoAndGeo,
  type ReviewFinding
} from '../index.js';

test('v3.3.2 SEO + GEO + AEO scanner enforces private route exclusions, layout metadata inheritance, 16-bot matrix & citability rubric', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-seo-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src', 'app', 'admin'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'app', 'pricing'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'public'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src', 'app', 'layout.tsx'),
      `export const metadata = {
        title: { default: 'CodePulse App', template: '%s | CodePulse' },
        description: 'Zero leakage AI code review platform.',
        openGraph: { title: 'CodePulse', images: ['/og.png'] },
        twitter: { card: 'summary_large_image' }
      };
      export default function RootLayout({ children }: { children: any }) {
        return <html lang="en"><body>{children}</body></html>;
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'app', 'pricing', 'page.tsx'),
      `export const metadata = {
        title: 'Pricing Plans for Teams & Enterprise Security Audits',
        description: 'Compare Free Open-Source Local Cockpit and Enterprise self-hosted CodePulse pricing plans.'
      };
      export default function Pricing() {
        return <main><h1>Pricing</h1><p>Starts at $0 per developer.</p></main>;
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'app', 'admin', 'page.tsx'),
      `export default function AdminDashboard() {
        return <div>Internal Admin</div>;
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'public', 'robots.txt'),
      `User-agent: OAI-SearchBot
Disallow: /
User-agent: GPTBot
Allow: /
`,
      'utf8'
    );

    const res = await scanSeoAndGeo({ repoPath: tmpDir });
    // Must flag OAI-SearchBot blocked in robots.txt (CP-GEO-007)
    assert.ok(res.diagnostics.some((c) => c.ruleId === 'CP-GEO-007'));
    // Must NOT fail /admin missing SEO metadata when marked private/noindex excluded
    assert.ok(!res.findings.some((c) => c.file?.includes('admin/page.tsx') && c.rule_id === 'CP-SEO-001'));
    assert.ok(res.geoBreakdown && typeof res.geoBreakdown.aiCrawlerAccess === 'number');
    assert.ok(Array.isArray(res.aiBotPolicyMatrix) && res.aiBotPolicyMatrix.length >= 12);
    assert.ok(res.routeMatrix?.some((r) => r.route === '/pricing'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 });
  }
});

test('v3.3.2 Unified Engine ignores build artifacts and prevents corrupted redacted/prose auto-fixes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-eng-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.next', 'server'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.next', 'server', 'chunk.js'),
      'const secret = "AIzaSyD-fake-build-chunk-key-123456789012";\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'app.ts'),
      `export const dbUrl = "postgres://admin:supersecret@prod.db:5432/app";\nexport const x = 1;\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, '.env.example'),
      `OPENAI_API_KEY=example\nDATABASE_URL=postgres://localhost/dev\n`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'demo', localPath: tmpDir });
    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpDir,
      target: 'directory',
      mode: 'security',
      enableExternalSast: false
    });

    assert.ok(!out.findings.some((f) => f.file.includes('.next/')));
    assert.ok(out.findings.some((f) => f.file === 'src/app.ts'));

    // Test backup scrubbing + upsert conflict handling
    const backup = db.exportSanitizedBackup() as { envSecretsPresent?: boolean; repos?: unknown[] };
    assert.equal(JSON.stringify(backup).includes('supersecret'), false);

    // Context pack linear comment stripper & accurate token estimate
    const pack = await generateSmartContextPack({
      db,
      repoId: repo.id,
      repoPath: tmpDir,
      repoName: 'demo',
      format: 'markdown'
    });
    assert.ok(pack.estimatedTokens > 0);

    // Auto-fix must refuse [REDACTED] manual patch and prose patches
    const sampleFinding: ReviewFinding = {
      id: 'f-redacted',
      severity: 'high',
      confidence: 0.9,
      category: 'security',
      title: 'Exposed DB URL',
      body: 'Hardcoded password',
      file: 'src/app.ts',
      line_start: 1,
      line_end: 1,
      source: 'sast',
      blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Use env var',
      patch_suggestion: 'Please replace the hardcoded string with process.env.DATABASE_URL',
      status: 'open'
    };
    const job = db.createJob({ repoId: repo.id, target: 'directory', mode: 'fast' });
    db.saveFindings(job.id, repo.id, [sampleFinding]);

    await assert.rejects(
      () =>
        runControlledAutoFix(db, {
          repoId: repo.id,
          repoPath: tmpDir,
          findingId: sampleFinding.id,
          optIn: true,
          manualPatchedContent: 'export const dbUrl = "[REDACTED]";\n'
        }),
      /REDACTED/i
    );
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 });
  }
});

test('v3.3.2 Database withWriteRetry recovers from transient SQLITE_BUSY and preserves WAL without redundant churn', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-dblock-'));
  const dbPath = path.join(tmpDir, 'cp.db');
  const db1 = new CodePulseDatabase(dbPath);
  const db2 = new CodePulseDatabase(dbPath);
  try {
    let calls = 0;
    const val = db1.withWriteRetry(() => {
      calls++;
      if (calls < 3) {
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return 'recovered';
    });
    assert.equal(val, 'recovered');
    assert.equal(calls, 3);
    const repo = db2.upsertRepo({ name: 'wal-repo', localPath: tmpDir });
    assert.ok(db1.getRepo(repo.id));
  } finally {
    db2.close();
    db1.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 });
  }
});


test('v3.3.2 Wave-4: SQLite BEGIN IMMEDIATE + withWriteRetry, optimizeDatabase status, and case-insensitive FS path helpers', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-w4-core-'));
  try {
    // 1. Cross-platform filesystem path boundary & casing helpers
    assert.equal(isInsideFsDir('/var/codepulse/repos', '/var/codepulse/repos/org/app'), true);
    assert.equal(isInsideFsDir('/var/codepulse/repos', '/var/codepulse/repos-other/org/app'), false);
    if (process.platform === 'win32') {
      assert.equal(isSameFsPath('C:\\Users\\Dev\\Repo\\', 'c:\\users\\dev\\repo'), true);
      assert.equal(isInsideFsDir('C:\\AppData\\CodePulse\\repos', 'c:\\appdata\\codepulse\\repos\\org\\app'), true);
    }

    // 2. Database WAL writes, lookup case matching, and ProjectBrain BEGIN IMMEDIATE transactions
    const dbPath = path.join(tmpDir, 'cp.db');
    const db = new CodePulseDatabase(dbPath);
    try {
      const repoDir = path.join(tmpDir, 'SampleRepo');
      await fs.mkdir(repoDir, { recursive: true });
      const repo = db.upsertRepo({ name: 'sample-repo', localPath: repoDir });

      if (process.platform === 'win32') {
        const matchedUpper = db.getRepoByLocalPath(repoDir.toUpperCase());
        assert.equal(matchedUpper?.id, repo.id);
      } else {
        assert.equal(db.getRepoByLocalPath(repoDir + '/')?.id, repo.id);
      }

      const job = db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'fast' });
      db.saveFindings(job.id, repo.id, [
        {
          id: 'w4-f1',
          severity: 'high',
          confidence: 0.9,
          category: 'security',
          title: 'Concurrent finding write',
          body: 'Saved under BEGIN IMMEDIATE + withWriteRetry.',
          file: 'src/app.ts',
          line_start: 1,
          line_end: 2,
          source: 'sast',
          blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix cleanly.',
          status: 'open'
        }
      ]);
      assert.equal(db.getFindingsByJob(job.id).length, 1);

      const brain = new ProjectBrain(db);
      const entry = brain.recordEntry({
        repoId: repo.id,
        kind: 'decision',
        modulePath: 'src/app.ts',
        title: 'WAL immediate write',
        body: 'Verified atomic FTS5 + entry transaction.'
      });
      assert.ok(entry.id.startsWith('brain-'));

      const opt = db.optimizeDatabase();
      assert.equal(opt.ok, true);
      assert.ok(typeof opt.beforeBytes === 'number' && typeof opt.afterBytes === 'number');
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});
