import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CodePulseDatabase,
  buildStandaloneHtmlReport,
  explainFindingLikeImNew,
  generateSeoGeoAssetsForRepo,
  readCodePulseIgnore,
  runLiveRuntimeAccessibilityAndSeoAudit,
  scanSeoAndGeo,
  validateSafeLiveAuditUrl,
  writeCodePulseIgnore
} from '../index.js';
import type { ReviewFinding } from '../types/review.js';

test('v3.1.5 SEO/GEO Code Audit & Asset Generators detect issues and generate valid robots/sitemap/llms/json-ld', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v315-seo-'));
  try {
    await fs.writeFile(
      path.join(tmpDir, 'index.html'),
      '<!doctype html><html><head><title>Hi</title></head><body><div>Landing without meta description or canonical</div></body></html>',
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'robots.txt'),
      'User-agent: GPTBot\nDisallow: /\nUser-agent: *\nAllow: /\n',
      'utf8'
    );

    const res = await scanSeoAndGeo({ repoPath: tmpDir });
    assert.ok(res.findings.length >= 3);
    assert.ok(res.seoScore < 100);
    assert.ok(res.geoScore < 100);

    const assets = await generateSeoGeoAssetsForRepo(tmpDir, 'https://demo.codepulse.dev');
    assert.match(assets.robotsTxt, /GPTBot/i);
    assert.match(assets.sitemapXml, /https:\/\/demo\.codepulse\.dev/);
    assert.match(assets.llmsTxt, /demo\.codepulse\.dev/);
    assert.match(assets.jsonLdSnippet, /@context/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v3.1.5 Live URL SSRF Guard rejects cloud metadata while Live Audit measures Desktop & Mobile Vitals, AI Bot Matrix & Sitemap', async () => {
  assert.throws(() => validateSafeLiveAuditUrl('http://169.254.169.254/latest/meta-data/'), /blocked/i);
  assert.throws(() => validateSafeLiveAuditUrl('http://metadata.google.internal/'), /blocked/i);
  assert.throws(() => validateSafeLiveAuditUrl('ftp://example.com'), /http/i);
  assert.doesNotThrow(() => validateSafeLiveAuditUrl('http://127.0.0.1:4310'));

  const server = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    if (u === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('User-agent: GPTBot\nAllow: /\nUser-agent: ClaudeBot\nDisallow: /\nSitemap: /sitemap.xml\n');
      return;
    }
    if (u === '/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(
        `<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>http://127.0.0.1:${(server.address() as { port: number }).port}/</loc></url><url><loc>http://127.0.0.1:${(server.address() as { port: number }).port}/pricing</loc></url></urlset>`
      );
      return;
    }
    if (u === '/llms.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('# Demo AI Guide\n> Summary\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(`<!doctype html><html lang="en"><head>
      <title>CodePulse Vitals Demo Application</title>
      <meta name="description" content="Complete demo page verifying Core Web Vitals on desktop and mobile plus GEO AI crawler readiness." />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <link rel="canonical" href="http://127.0.0.1/" />
      <meta property="og:title" content="CodePulse Demo" />
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"CodePulse"}</script>
    </head><body><main><h1>CodePulse Studio</h1><p>High-signal local-first code security and SEO telemetry.</p></main></body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const port = (server.address() as { port: number }).port;
    const live = await runLiveRuntimeAccessibilityAndSeoAudit({
      url: `http://127.0.0.1:${port}/`,
      crawlSitemap: true
    });
    assert.equal(live.reachable, true);
    assert.ok(live.desktopVitals && live.desktopVitals.viewport === 'desktop');
    assert.ok(live.mobileVitals && live.mobileVitals.viewport === 'mobile');
    assert.ok((live.vitalsScore ?? 0) >= 0 && (live.vitalsScore ?? 0) <= 100);
    assert.equal(live.robotsTxt?.present, true);
    const gpt = live.robotsTxt?.aiBotMatrix.find((b) => b.bot === 'GPTBot');
    const claude = live.robotsTxt?.aiBotMatrix.find((b) => b.bot === 'ClaudeBot');
    assert.equal(gpt?.status, 'Allowed');
    assert.equal(claude?.status, 'Blocked');
    assert.equal(live.sitemap?.present, true);
    assert.ok((live.sitemap?.sampledPages.length ?? 0) >= 1);
    assert.equal(live.llmsTxt?.present, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('v3.1.5 Power Features: SQLite Backup/Restore (no secrets), seo_geo_runs, repo_schedules, Standalone HTML, .codepulseignore & Explain Simply (en/es/ar/fr)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v315-pwr-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'app.ts'), 'export const x = 1;', 'utf8');
    await fs.mkdir(path.join(tmpDir, 'generated'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'generated', 'dump.ts'), 'export const g = 1;', 'utf8');

    const written = await writeCodePulseIgnore(tmpDir, ['generated/', '*.snap', '../escape']);
    assert.equal(written.patterns.includes('../escape'), false);
    assert.equal(written.excludedFilesCount, 1);
    assert.ok(written.scannedFilesCount >= 1);
    const readBack = await readCodePulseIgnore(tmpDir);
    assert.deepEqual(readBack.patterns, ['generated/', '*.snap']);

    const db = new CodePulseDatabase(':memory:');
    const repo = db.upsertRepo({ name: 'demo', localPath: tmpDir });
    db.setSetting('ui.theme', 'pink');
    const sch = db.upsertRepoSchedule({ repoId: repo.id, watchEnabled: true, intervalMinutes: 60 });
    assert.equal(sch.watchEnabled, true);
    assert.equal(sch.intervalMinutes, 60);

    const seoRun = db.saveSeoGeoRun({
      repoId: repo.id,
      url: 'https://example.com',
      mode: 'live',
      seoScore: 92,
      geoScore: 88,
      vitalsScore: 95,
      a11yScore: 96,
      desktopLcpMs: 850,
      mobileLcpMs: 1450,
      desktopCls: 0.01,
      mobileCls: 0.02,
      resultJson: { ok: true }
    });
    assert.equal(db.listSeoGeoRuns(10).length, 1);
    assert.equal(db.getSeoGeoRun(seoRun.id)?.seoScore, 92);

    const backup = db.exportSanitizedBackup();
    assert.equal(JSON.stringify(backup).includes('sk-secret'), false);
    assert.ok(backup.settings.some((s) => s.key === 'ui.theme' && s.value === 'pink'));

    const db2 = new CodePulseDatabase(':memory:');
    const restored = db2.importSanitizedBackup(backup);
    assert.ok(restored.restoredRepos >= 1);
    assert.equal(db2.getSetting('ui.theme'), 'pink');
    db.close();
    db2.close();

    const finding: ReviewFinding = {
      id: 'f-sql-1',
      severity: 'critical',
      confidence: 0.95,
      category: 'security',
      source: 'sast',
      rule_id: 'CP-SQL-001',
      file: 'src/app.ts',
      line_start: 10,
      line_end: 12,
      title: 'SQL Injection via String Interpolation',
      body: 'Unsanitized query interpolation',
      evidence: 'Verified by Agent-2',
      blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Use $1 parameterized bindings.',
      status: 'open'
    };

    const html = buildStandaloneHtmlReport({
      kind: 'review',
      title: 'Offline Audit Report',
      repoName: 'demo',
      verdict: 'needs-attention',
      summary: '1 critical finding',
      pulseScore: 75,
      findings: [finding]
    });
    assert.match(html, /<!DOCTYPE html>/i);
    assert.match(html, /SQL Injection via String Interpolation/);
    assert.doesNotMatch(html, /https:\/\/fonts\.googleapis\.com/);

    for (const lang of ['en', 'ar', 'es', 'fr'] as const) {
      const exp = await explainFindingLikeImNew({ finding, lang });
      assert.equal(exp.lang, lang);
      assert.ok(exp.whatHappens.length > 5);
      assert.ok(exp.whyFixWorks.length > 5);
      assert.ok(exp.goldenRule.length > 5);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
