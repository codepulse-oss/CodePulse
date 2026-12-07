import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  CodePulseReviewEngine,
  TelemetryManager,
  scanSeoAndGeo,
  type ReviewOutput
} from '../index.js';

test('SEO & GEO scanner detects technical SEO issues, AI crawler blocks, CSR traps, missing llms.txt & JSON-LD', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-seogeo-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpRepo, 'public'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'app'), { recursive: true });

    await fs.writeFile(
      path.join(tmpRepo, 'package.json'),
      JSON.stringify({ name: 'acme-marketing', dependencies: { next: '^15.0.0' } }),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'public', 'robots.txt'),
      `User-agent: GPTBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'app', 'page.tsx'),
      `'use client';\nexport default function Landing() {\n  return <main><img src="/hero.png" /><p>Welcome</p></main>;\n}\n`,
      'utf8'
    );

    const direct = await scanSeoAndGeo({ repoPath: tmpRepo });
    assert.ok(direct.checkedFiles >= 1);
    assert.ok(direct.seoScore < 100);
    assert.ok(direct.geoScore < 100);
    assert.ok(direct.findings.some((f) => f.rule_id === 'CP-GEO-004' && f.title.includes('GPTBot')));
    assert.ok(direct.findings.some((f) => f.rule_id === 'CP-GEO-001'));
    assert.ok(direct.findings.some((f) => f.rule_id === 'CP-GEO-002'));
    assert.ok(direct.findings.some((f) => f.rule_id === 'CP-GEO-003'));
    assert.ok(direct.findings.some((f) => f.rule_id === 'CP-SEO-007'));

    const repo = db.upsertRepo({ name: 'acme-marketing', localPath: tmpRepo });
    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'directory',
      mode: 'seo-geo'
    });
    assert.equal(typeof out.seoScore, 'number');
    assert.equal(typeof out.geoScore, 'number');
    assert.ok(out.findings.some((f) => f.category === 'seo'));
    assert.ok(out.findings.some((f) => f.category === 'geo'));
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Telemetry defaults ON with Air-Gap guard & 1-click opt-out, strips all code/paths/repo PII', async () => {
  const db = new CodePulseDatabase(':memory:');
  try {
    const telemetry = new TelemetryManager(db);
    assert.equal(telemetry.isOptedIn(), true);
    assert.equal(telemetry.hasCompletedConsent(), false);

    const sampleOutput: ReviewOutput = {
      verdict: 'needs-attention',
      summary: 'Secret repo/path C:\\Users\\secret\\MyRepo should never leave device',
      merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: '1 critical' },
      findings: [
        {
          id: 'f1',
          severity: 'critical',
          confidence: 0.95,
          category: 'security',
          title: 'Secret SQLi in MySecretRepo',
          body: 'Sensitive snippet body',
          file: 'C:/private/secret-repo/billing.ts',
          line_start: 10,
          line_end: 10,
          source: 'sast',
          blast_radius: { risk_score: 80, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix',
          status: 'open'
        }
      ],
      next_steps: ['Fix']
    };

    let postCount = 0;
    let postedBody = '';
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      postCount++;
      postedBody = String(init?.body ?? '');
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    // 1. Strict Air-Gap Mode blocks outbound dispatch even when telemetry is ON
    db.setSetting('network.airGapMode', true);
    const whenAirGap = await telemetry.recordAndFlush(
      {
        eventType: 'scan_completed',
        appVersion: '3.3.0',
        scanTarget: 'branch_diff',
        scanMode: 'debate',
        output: sampleOutput
      },
      { endpoint: 'https://telemetry.example.com/ingest', fetchImpl: mockFetch }
    );
    assert.equal(whenAirGap.sent, false);
    assert.equal(postCount, 0);
    db.setSetting('network.airGapMode', false);

    // 2. Explicit opt-out stops outbound dispatch
    telemetry.setOptIn(false);
    const whenOff = await telemetry.recordAndFlush(
      {
        eventType: 'scan_completed',
        appVersion: '3.3.0',
        scanTarget: 'branch_diff',
        scanMode: 'debate',
        output: sampleOutput,
        dismissedRuleIds: ['CP-XSS-001'],
        durationMs: 1200
      },
      { endpoint: 'https://telemetry.example.com/ingest', fetchImpl: mockFetch }
    );
    assert.equal(whenOff.sent, false);
    assert.equal(postCount, 0);

    const serialized = JSON.stringify(whenOff.payload);
    assert.ok(!serialized.includes('billing.ts'));
    assert.ok(!serialized.includes('MySecretRepo'));
    assert.ok(!serialized.includes('Sensitive snippet'));

    // 3. Enabled dispatches cleanly with sanitized schema
    telemetry.setOptIn(true);
    telemetry.setConsentCompleted(true);
    const whenOn = await telemetry.recordAndFlush(
      {
        eventType: 'scan_completed',
        appVersion: '3.3.0',
        scanTarget: 'main_full',
        scanMode: 'seo-geo',
        output: { ...sampleOutput, seoScore: 82, geoScore: 76 }
      },
      { endpoint: 'https://telemetry.example.com/ingest', fetchImpl: mockFetch }
    );
    assert.equal(whenOn.sent, true);
    assert.equal(postCount, 1);
    assert.ok(postedBody.includes('"seoScore":82'));
    assert.equal(telemetry.getLocalStats().totalScans, 3);
  } finally {
    db.close();
  }
});

test('Database supports deleteRepo, listJobSummaries without resultJson bloat, and clearCompletedJobs', () => {
  const db = new CodePulseDatabase(':memory:');
  try {
    const repo = db.upsertRepo({ name: 'temp-repo', localPath: 'C:/tmp/repo' });
    const j = db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'fast' });
    db.updateJobProgress(j.id, {
      status: 'completed',
      progress: 100,
      result: {
        verdict: 'approve',
        summary: 'ok',
        merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'clean' },
        findings: [],
        next_steps: []
      }
    });

    const summaries = db.listJobSummaries(10);
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0]?.resultJson, null);
    assert.ok(db.getJob(j.id)?.resultJson !== null);

    assert.equal(db.clearCompletedJobs(), 1);
    assert.equal(db.listJobSummaries(10).length, 0);
    assert.equal(db.deleteRepo(repo.id), true);
    assert.equal(db.getRepo(repo.id), null);
  } finally {
    db.close();
  }
});
