import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(__dirname, '../..');

function createSqliteD1Adapter(sqliteDb) {
  return {
    prepare(sql) {
      const stmt = sqliteDb.prepare(sql);
      let boundArgs = [];
      return {
        bind(...values) {
          boundArgs = values;
          return this;
        },
        async first(colName) {
          const row = stmt.get(...boundArgs);
          if (!row) return null;
          return colName ? row[colName] : row;
        },
        async all() {
          return { results: stmt.all(...boundArgs) };
        },
        async run() {
          stmt.run(...boundArgs);
          return { success: true };
        }
      };
    }
  };
}

test('Cloudflare Telemetry Worker handles v3.1.6 events, rejects PII, and renders protected /stats + /dashboard', async () => {
  const [src, schema, migration, wrangler] = await Promise.all([
    fs.readFile(path.join(workerRoot, 'src', 'index.ts'), 'utf8'),
    fs.readFile(path.join(workerRoot, 'schema.sql'), 'utf8'),
    fs.readFile(path.join(workerRoot, 'migrations', '0002_v316_metrics.sql'), 'utf8'),
    fs.readFile(path.join(workerRoot, 'wrangler.toml'), 'utf8')
  ]);

  assert.ok(schema.includes('error_fingerprint TEXT'));
  assert.ok(migration.includes('ADD COLUMN error_fingerprint TEXT'));
  assert.ok(wrangler.includes('[[d1_databases]]'));
  assert.ok(src.includes('$ip: null'));

  const mod = await import(new URL('../index.ts', import.meta.url).href);
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  const env = {
    DB: createSqliteD1Adapter(sqlite),
    ADMIN_STATS_TOKEN: 'secret-admin-tok-123',
    POSTHOG_API_KEY: 'phc_test_key',
    POSTHOG_HOST: 'https://us.i.posthog.com'
  };

  let forwardedPosthog = 0;
  const mockFetch = async () => {
    forwardedPosthog++;
    return new Response(JSON.stringify({ status: 1 }), { status: 200 });
  };

  // 1. Health endpoint
  const healthRes = await mod.handleWorkerRequest(new Request('https://w.example/health'), env, mockFetch);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);

  // 2. Unknown field blocked (HTTP 400)
  const leakRes = await mod.handleWorkerRequest(
    new Request('https://w.example/', {
      method: 'POST',
      body: JSON.stringify({
        eventType: 'scan_completed',
        installUuid: '11111111-1111-4111-8111-111111111111',
        sourceCode: 'const secret = 1;'
      })
    }),
    env,
    mockFetch
  );
  assert.equal(leakRes.status, 400);

  // 3. Raw path inside crash_report blocked (HTTP 400)
  const rawPathCrash = await mod.handleWorkerRequest(
    new Request('https://w.example/', {
      method: 'POST',
      body: JSON.stringify({
        eventType: 'crash_report',
        installUuid: '11111111-1111-4111-8111-111111111111',
        errorComponent: 'desktop-main',
        errorCode: 'C:\\Users\\alice\\secret.txt',
        errorFingerprint: 'abcd1234abcd1234'
      })
    }),
    env,
    mockFetch
  );
  assert.equal(rawPathCrash.status, 400);

  // 4. Valid events (scan_completed, finding_dismissed, app_heartbeat, crash_report, report_exported)
  const validPayloads = [
    {
      eventType: 'app_heartbeat',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.1.6',
      osPlatform: 'win32',
      uiLanguage: 'ar',
      uiTheme: 'pink',
      localAiRuntime: 'ollama'
    },
    {
      eventType: 'scan_completed',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.1.6',
      osPlatform: 'win32',
      uiLanguage: 'ar',
      uiTheme: 'pink',
      localAiRuntime: 'ollama',
      totalFindings: 3,
      severityCounts: { critical: 1, high: 1, medium: 1, low: 0 },
      categoryCounts: { security: 2, seo: 1 },
      seoScore: 92,
      geoScore: 88,
      a11yScore: 95,
      vitalsGrade: 'good'
    },
    {
      eventType: 'finding_dismissed',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.1.6',
      osPlatform: 'win32',
      dismissedRuleIds: ['CP-SAST-001']
    },
    {
      eventType: 'crash_report',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.1.6',
      osPlatform: 'win32',
      errorComponent: '<script>xss</script>',
      errorCode: 'ERR_RENDERER',
      errorFingerprint: '1234567890abcdef'
    },
    {
      eventType: 'report_exported',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.3.0',
      osPlatform: 'win32',
      reportFormat: 'html'
    },
    {
      eventType: 'scan_failed',
      installUuid: '11111111-1111-4111-8111-111111111111',
      appVersion: '3.3.0',
      osPlatform: 'win32',
      scanTarget: 'directory',
      scanMode: 'comprehensive',
      errorCode: 'SCAN_FAILED',
      durationMs: 250
    }
  ];

  for (const p of validPayloads) {
    const res = await mod.handleWorkerRequest(
      new Request('https://w.example/', { method: 'POST', body: JSON.stringify(p) }),
      env,
      mockFetch
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.posthogForwarded, true);
  }
  assert.equal(forwardedPosthog, validPayloads.length);

  // 5. Unauthenticated /stats and /dashboard blocked (HTTP 401)
  const unauthStats = await mod.handleWorkerRequest(new Request('https://w.example/stats'), env, mockFetch);
  assert.equal(unauthStats.status, 401);
  const unauthDash = await mod.handleWorkerRequest(new Request('https://w.example/dashboard'), env, mockFetch);
  assert.equal(unauthDash.status, 401);

  // 6. Authenticated /stats + XSS-safe /dashboard
  const authStats = await mod.handleWorkerRequest(
    new Request('https://w.example/stats', { headers: { Authorization: 'Bearer secret-admin-tok-123' } }),
    env,
    mockFetch
  );
  assert.equal(authStats.status, 200);
  const stats = await authStats.json();
  assert.equal(stats.totalUniqueUsers, 1);
  assert.equal(stats.totalScans, 1);
  assert.equal(stats.topDismissedFalsePositiveRules[0].ruleId, 'CP-SAST-001');
  assert.equal(stats.themeUsageBreakdown[0].theme, 'pink');
  assert.equal(stats.exportsByFormat[0].format, 'html');
  assert.equal(stats.localAiRuntimeBreakdown[0].runtime, 'ollama');
  assert.equal(stats.topCrashFingerprints[0].fingerprint, '1234567890abcdef');

  const authDash = await mod.handleWorkerRequest(
    new Request('https://w.example/dashboard', { headers: { Authorization: 'Bearer secret-admin-tok-123' } }),
    env,
    mockFetch
  );
  assert.equal(authDash.status, 200);
  const dashHtml = await authDash.text();
  assert.ok(dashHtml.includes('CodePulse Opt-In Telemetry Dashboard'));
  assert.ok(!dashHtml.includes('<script>xss</script>'));
  assert.ok(dashHtml.includes('&lt;script&gt;xss&lt;/script&gt;'));
  sqlite.close();
});
