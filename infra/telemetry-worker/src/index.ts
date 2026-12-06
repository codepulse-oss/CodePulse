export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface TelemetryEnv {
  DB: D1Database;
  POSTHOG_API_KEY?: string;
  POSTHOG_HOST?: string;
  ADMIN_STATS_TOKEN?: string;
}

const ALLOWED_KEYS = new Set([
  'eventType',
  'installUuid',
  'appVersion',
  'osPlatform',
  'uiLanguage',
  'aiProvider',
  'scanTarget',
  'scanMode',
  'totalFindings',
  'severityCounts',
  'categoryCounts',
  'dismissedRuleIds',
  'tokenSavingsPercent',
  'seoScore',
  'geoScore',
  'a11yScore',
  'vitalsGrade',
  'uiTheme',
  'zenModeUsed',
  'reportFormat',
  'localAiRuntime',
  'errorComponent',
  'errorFingerprint',
  'durationMs',
  'errorCode',
  'sentAt'
]);

const ALLOWED_EVENTS = new Set([
  'scan_completed',
  'scan_failed',
  'finding_dismissed',
  'app_heartbeat',
  'crash_report',
  'report_exported'
]);
const ALLOWED_VITALS_GRADES = new Set(['good', 'needs_improvement', 'poor']);
const ALLOWED_REPORT_FORMATS = new Set(['html', 'pdf', 'sarif', 'cyclonedx', 'spdx', 'md']);
const ALLOWED_LOCAL_RUNTIMES = new Set(['ollama', 'lmstudio', 'cloud-byok', 'none']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAW_PII_OR_PATH_RE = /(?:[a-z]:\\|\/(?:Users|home|var|tmp|opt|etc)\/|https?:\/\/|file:\/\/)/i;

function containsEmailLike(str: string): boolean {
  const atIdx = str.indexOf('@');
  if (atIdx <= 0 || atIdx >= str.length - 3) return false;
  const dotIdx = str.indexOf('.', atIdx + 2);
  return dotIdx > atIdx + 1 && dotIdx < str.length - 1;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i]! ^ bb[i]!;
  return diff === 0;
}

function clampInt(n: unknown, min = 0, max = 10_000_000): number {
  const parsed = Math.round(Number(n));
  if (!Number.isFinite(parsed)) return min;
  return Math.max(min, Math.min(max, parsed));
}

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validateTelemetryPayload(raw: unknown): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `Rejected disallowed field "${key}" by strict privacy allowlist.` };
    }
  }

  const eventType = String(obj.eventType || '');
  const installUuid = String(obj.installUuid || '');
  if (!ALLOWED_EVENTS.has(eventType)) {
    return { ok: false, error: 'Invalid eventType.' };
  }
  if (!UUID_RE.test(installUuid)) {
    return { ok: false, error: 'installUuid must be a valid RFC-4122 UUID.' };
  }

  for (const field of ['errorCode', 'errorComponent', 'errorFingerprint', 'uiTheme', 'scanTarget', 'scanMode'] as const) {
    const val = obj[field];
    if (val !== undefined && val !== null) {
      const strVal = String(val);
      if (strVal.length > 512 || RAW_PII_OR_PATH_RE.test(strVal) || containsEmailLike(strVal)) {
        return { ok: false, error: `Rejected unsafe path/URL/PII pattern in "${field}".` };
      }
    }
  }

  const vitalsGradeRaw = obj.vitalsGrade ? String(obj.vitalsGrade) : null;
  if (vitalsGradeRaw && !ALLOWED_VITALS_GRADES.has(vitalsGradeRaw)) {
    return { ok: false, error: 'Invalid vitalsGrade.' };
  }
  const reportFormatRaw = obj.reportFormat ? String(obj.reportFormat) : null;
  if (reportFormatRaw && !ALLOWED_REPORT_FORMATS.has(reportFormatRaw)) {
    return { ok: false, error: 'Invalid reportFormat.' };
  }
  const localAiRuntimeRaw = obj.localAiRuntime ? String(obj.localAiRuntime) : null;
  if (localAiRuntimeRaw && !ALLOWED_LOCAL_RUNTIMES.has(localAiRuntimeRaw)) {
    return { ok: false, error: 'Invalid localAiRuntime.' };
  }

  const sev = (obj.severityCounts && typeof obj.severityCounts === 'object' ? obj.severityCounts : {}) as Record<string, unknown>;
  const rawCats =
    obj.categoryCounts && typeof obj.categoryCounts === 'object' && !Array.isArray(obj.categoryCounts)
      ? (obj.categoryCounts as Record<string, unknown>)
      : {};
  const categoryCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawCats).slice(0, 24)) {
    if (/^[a-z0-9_-]{1,32}$/i.test(k)) {
      categoryCounts[k] = clampInt(v, 0, 100_000);
    }
  }

  const dismissedRuleIds = Array.isArray(obj.dismissedRuleIds)
    ? obj.dismissedRuleIds
        .slice(0, 50)
        .map((r) => String(r).slice(0, 64))
        .filter((r) => !RAW_PII_OR_PATH_RE.test(r))
    : [];

  return {
    ok: true,
    data: {
      eventType,
      installUuid,
      appVersion: String(obj.appVersion || '3.2.0').slice(0, 32),
      osPlatform: String(obj.osPlatform || 'unknown').slice(0, 24),
      uiLanguage: obj.uiLanguage ? String(obj.uiLanguage).slice(0, 12) : null,
      aiProvider: obj.aiProvider ? String(obj.aiProvider).slice(0, 32) : null,
      scanTarget: obj.scanTarget ? String(obj.scanTarget).slice(0, 32) : null,
      scanMode: obj.scanMode ? String(obj.scanMode).slice(0, 32) : null,
      totalFindings: clampInt(obj.totalFindings, 0, 100_000),
      criticalCount: clampInt(sev.critical, 0, 100_000),
      highCount: clampInt(sev.high, 0, 100_000),
      mediumCount: clampInt(sev.medium, 0, 100_000),
      lowCount: clampInt(sev.low, 0, 100_000),
      categoryCounts,
      dismissedRuleIds,
      tokenSavingsPercent: obj.tokenSavingsPercent !== undefined ? clampInt(obj.tokenSavingsPercent, 0, 100) : null,
      seoScore: obj.seoScore !== undefined ? clampInt(obj.seoScore, 0, 100) : null,
      geoScore: obj.geoScore !== undefined ? clampInt(obj.geoScore, 0, 100) : null,
      a11yScore: obj.a11yScore !== undefined ? clampInt(obj.a11yScore, 0, 100) : null,
      vitalsGrade: vitalsGradeRaw,
      uiTheme: obj.uiTheme ? String(obj.uiTheme).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) : null,
      zenModeUsed: obj.zenModeUsed !== undefined ? (obj.zenModeUsed ? 1 : 0) : null,
      reportFormat: reportFormatRaw,
      localAiRuntime: localAiRuntimeRaw,
      errorComponent: obj.errorComponent ? String(obj.errorComponent).slice(0, 32) : null,
      errorFingerprint: obj.errorFingerprint ? String(obj.errorFingerprint).slice(0, 32) : null,
      durationMs: obj.durationMs !== undefined ? clampInt(obj.durationMs, 0, 86_400_000) : null,
      errorCode: obj.errorCode ? String(obj.errorCode).slice(0, 64) : null
    }
  };
}

interface TelemetryStatsSummary {
  totalUniqueUsers: number;
  activeUsers7d: number;
  activeUsers30d: number;
  totalScans: number;
  totalFindingsCaught: number;
  findingsBySeverity: { critical: number; high: number; medium: number; low: number };
  findingsByCategory: Record<string, number>;
  topDismissedFalsePositiveRules: Array<{ ruleId: string; count: number }>;
  scansByOs: Array<{ os: string; count: number }>;
  scansByLanguage: Array<{ lang: string; count: number }>;
  themeUsageBreakdown: Array<{ theme: string; count: number }>;
  seoGeoA11yAverages: {
    avgSeo: number | null;
    avgGeo: number | null;
    avgA11y: number | null;
    vitalsGrades: Record<string, number>;
  };
  exportsByFormat: Array<{ format: string; count: number }>;
  localAiRuntimeBreakdown: Array<{ runtime: string; count: number }>;
  topCrashFingerprints: Array<{ component: string; errorCode: string; fingerprint: string; count: number }>;
}

async function queryStatsSummary(db: D1Database): Promise<TelemetryStatsSummary> {
  const totals = await db.prepare(
    `SELECT
       COUNT(DISTINCT install_uuid) AS totalUniqueUsers,
       COUNT(DISTINCT CASE WHEN received_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days') THEN install_uuid END) AS activeUsers7d,
       COUNT(DISTINCT CASE WHEN received_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days') THEN install_uuid END) AS activeUsers30d,
       SUM(CASE WHEN event_type = 'scan_completed' THEN 1 ELSE 0 END) AS totalScans,
       COALESCE(SUM(total_findings), 0) AS totalFindingsCaught,
       COALESCE(SUM(critical_count), 0) AS criticalCount,
       COALESCE(SUM(high_count), 0) AS highCount,
       COALESCE(SUM(medium_count), 0) AS mediumCount,
       COALESCE(SUM(low_count), 0) AS lowCount,
       AVG(seo_score) AS avgSeo,
       AVG(geo_score) AS avgGeo,
       AVG(a11y_score) AS avgA11y
     FROM telemetry_events`
  ).first<Record<string, number | null>>();

  const byOs = await db.prepare(
    `SELECT os_platform AS os, COUNT(*) AS count FROM telemetry_events GROUP BY os_platform ORDER BY count DESC`
  ).all<{ os: string; count: number }>();

  const byLang = await db.prepare(
    `SELECT COALESCE(ui_language, 'en') AS lang, COUNT(*) AS count FROM telemetry_events GROUP BY ui_language ORDER BY count DESC`
  ).all<{ lang: string; count: number }>();

  const byTheme = await db.prepare(
    `SELECT COALESCE(ui_theme, 'obsidian') AS theme, COUNT(*) AS count FROM telemetry_events WHERE ui_theme IS NOT NULL GROUP BY ui_theme ORDER BY count DESC LIMIT 20`
  ).all<{ theme: string; count: number }>();

  const byExport = await db.prepare(
    `SELECT report_format AS format, COUNT(*) AS count FROM telemetry_events WHERE report_format IS NOT NULL GROUP BY report_format ORDER BY count DESC`
  ).all<{ format: string; count: number }>();

  const byRuntime = await db.prepare(
    `SELECT COALESCE(local_ai_runtime, 'unknown') AS runtime, COUNT(*) AS count FROM telemetry_events WHERE local_ai_runtime IS NOT NULL GROUP BY local_ai_runtime ORDER BY count DESC`
  ).all<{ runtime: string; count: number }>();

  const byVitals = await db.prepare(
    `SELECT vitals_grade AS grade, COUNT(*) AS count FROM telemetry_events WHERE vitals_grade IS NOT NULL GROUP BY vitals_grade ORDER BY count DESC`
  ).all<{ grade: string; count: number }>();

  const topCrashes = await db.prepare(
    `SELECT COALESCE(error_component, 'unknown') AS component, COALESCE(error_code, 'ERR') AS errorCode, error_fingerprint AS fingerprint, COUNT(*) AS count
     FROM telemetry_events
     WHERE event_type = 'crash_report' AND error_fingerprint IS NOT NULL
     GROUP BY error_component, error_code, error_fingerprint
     ORDER BY count DESC
     LIMIT 15`
  ).all<{ component: string; errorCode: string; fingerprint: string; count: number }>();

  const recentDetails = await db.prepare(
    `SELECT category_counts_json, dismissed_rules_json FROM telemetry_events ORDER BY id DESC LIMIT 1000`
  ).all<{ category_counts_json: string; dismissed_rules_json: string }>();

  const findingsByCategory: Record<string, number> = {};
  const dismissedCounts: Record<string, number> = {};
  for (const row of recentDetails.results) {
    try {
      const cats = JSON.parse(row.category_counts_json || '{}') as Record<string, number>;
      for (const [k, v] of Object.entries(cats)) {
        findingsByCategory[k] = (findingsByCategory[k] ?? 0) + Number(v || 0);
      }
      const rules = JSON.parse(row.dismissed_rules_json || '[]') as string[];
      for (const r of rules) {
        dismissedCounts[r] = (dismissedCounts[r] ?? 0) + 1;
      }
    } catch {
      // skip corrupt JSON row
    }
  }

  const topDismissedFalsePositiveRules = Object.entries(dismissedCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([ruleId, count]) => ({ ruleId, count }));

  const vitalsGrades: Record<string, number> = {};
  for (const row of byVitals.results) {
    vitalsGrades[row.grade] = row.count;
  }

  const roundNullable = (n: number | null | undefined) => (n !== null && n !== undefined ? Math.round(n * 10) / 10 : null);

  return {
    totalUniqueUsers: totals?.totalUniqueUsers ?? 0,
    activeUsers7d: totals?.activeUsers7d ?? 0,
    activeUsers30d: totals?.activeUsers30d ?? 0,
    totalScans: totals?.totalScans ?? 0,
    totalFindingsCaught: totals?.totalFindingsCaught ?? 0,
    findingsBySeverity: {
      critical: totals?.criticalCount ?? 0,
      high: totals?.highCount ?? 0,
      medium: totals?.mediumCount ?? 0,
      low: totals?.lowCount ?? 0
    },
    findingsByCategory,
    topDismissedFalsePositiveRules,
    scansByOs: byOs.results,
    scansByLanguage: byLang.results,
    themeUsageBreakdown: byTheme.results,
    seoGeoA11yAverages: {
      avgSeo: roundNullable(totals?.avgSeo),
      avgGeo: roundNullable(totals?.avgGeo),
      avgA11y: roundNullable(totals?.avgA11y),
      vitalsGrades
    },
    exportsByFormat: byExport.results,
    localAiRuntimeBreakdown: byRuntime.results,
    topCrashFingerprints: topCrashes.results
  };
}

function renderMaintainerDashboardHtml(stats: TelemetryStatsSummary): string {
  const renderRows = (items: Array<[string, number]>, emptyText = 'No events yet') => {
    if (items.length === 0) return `<tr><td colspan="2" class="muted">${escapeHtml(emptyText)}</td></tr>`;
    const max = Math.max(1, ...items.map((x) => x[1]));
    return items
      .map(
        ([label, count]) =>
          `<tr><td><strong>${escapeHtml(label)}</strong></td><td><div class="bar-wrap"><div class="bar-fill" style="width:${Math.round((count / max) * 100)}%"></div><span>${count}</span></div></td></tr>`
      )
      .join('');
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>CodePulse Maintainer Telemetry Dashboard</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0b0e14;color:#e6edf3;margin:0;padding:28px}
    .wrap{max-width:1200px;margin:0 auto;display:grid;gap:20px}
    .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
    .card{background:#121722;border:1px solid #263042;border-radius:12px;padding:16px}
    .kpi-v{font-size:28px;font-weight:700;color:#7aa2f7}
    .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #1e2636}
    .bar-wrap{display:flex;align-items:center;gap:8px}
    .bar-fill{height:8px;border-radius:99px;background:linear-gradient(90deg,#5e6ad2,#34d399);min-width:6px}
    .muted{color:#8b949e}
    code{background:#1b2232;padding:2px 6px;border-radius:6px;font-size:12px}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1 style="margin:0 0 6px">CodePulse Opt-In Telemetry Dashboard</h1>
      <div class="muted">Zero code, zero paths, zero PII — aggregated solely from opt-in D1 events.</div>
    </div>
    <div class="kpis">
      <div class="card"><div class="muted">Unique Users</div><div class="kpi-v">${stats.totalUniqueUsers}</div></div>
      <div class="card"><div class="muted">Active (7d / 30d)</div><div class="kpi-v">${stats.activeUsers7d} / ${stats.activeUsers30d}</div></div>
      <div class="card"><div class="muted">Completed Scans</div><div class="kpi-v">${stats.totalScans}</div></div>
      <div class="card"><div class="muted">Findings Caught</div><div class="kpi-v">${stats.totalFindingsCaught}</div></div>
      <div class="card"><div class="muted">Avg SEO / GEO / A11y</div><div class="kpi-v" style="font-size:20px">${stats.seoGeoA11yAverages.avgSeo ?? '-'} / ${stats.seoGeoA11yAverages.avgGeo ?? '-'} / ${stats.seoGeoA11yAverages.avgA11y ?? '-'}</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h3>OS &amp; Language</h3><table>${renderRows(stats.scansByOs.map((x) => [x.os, x.count]))}${renderRows(stats.scansByLanguage.map((x) => [`lang:${x.lang}`, x.count]), '')}</table></div>
      <div class="card"><h3>AI Runtime &amp; Exports</h3><table>${renderRows(stats.localAiRuntimeBreakdown.map((x) => [x.runtime, x.count]))}${renderRows(stats.exportsByFormat.map((x) => [`export:${x.format}`, x.count]), '')}</table></div>
      <div class="card"><h3>Top UI Themes</h3><table>${renderRows(stats.themeUsageBreakdown.map((x) => [x.theme, x.count]))}</table></div>
      <div class="card"><h3>Top Dismissed Rules</h3><table>${renderRows(stats.topDismissedFalsePositiveRules.map((x) => [x.ruleId, x.count]))}</table></div>
    </div>
    <div class="card">
      <h3>Sanitized Crash Fingerprints (Sentry-Free Diagnostics)</h3>
      <table>
        <thead><tr><th>Component</th><th>Code</th><th>Fingerprint</th><th>Count</th></tr></thead>
        <tbody>${stats.topCrashFingerprints.length === 0 ? '<tr><td colspan="4" class="muted">No crashes recorded</td></tr>' : stats.topCrashFingerprints.map((c) => `<tr><td>${escapeHtml(c.component)}</td><td><code>${escapeHtml(c.errorCode)}</code></td><td><code>${escapeHtml(c.fingerprint)}</code></td><td>${c.count}</td></tr>`).join('')}</tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}

function renderDashboardAuthPromptHtml(): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>CodePulse Maintainer Login</title>
  <style>body{font-family:system-ui,sans-serif;background:#0b0e14;color:#e6edf3;display:grid;place-items:center;min-height:100vh;margin:0}
  .box{background:#121722;border:1px solid #263042;border-radius:12px;padding:24px;width:360px;display:grid;gap:12px}
  input,button{padding:10px;border-radius:8px;border:1px solid #303b52;background:#0b0e14;color:#fff}
  button{background:#5e6ad2;border:none;cursor:pointer;font-weight:600}</style></head>
  <body><form class="box" onsubmit="event.preventDefault();fetch('/dashboard',{headers:{Authorization:'Bearer '+document.getElementById('tok').value}}).then(async r=>{if(!r.ok){document.getElementById('err').textContent='Unauthorized';return;}const h=await r.text();document.open();document.write(h);document.close();});">
  <h3 style="margin:0">CodePulse Maintainer Dashboard</h3>
  <input id="tok" type="password" placeholder="ADMIN_STATS_TOKEN" required />
  <button type="submit">Unlock Dashboard</button>
  <div id="err" style="color:#f87171;font-size:13px"></div></form></body></html>`;
}

export async function handleWorkerRequest(
  request: Request,
  env: TelemetryEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const url = new URL(request.url);
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method === 'GET' && url.pathname === '/health') {
    return Response.json({ ok: true, service: 'codepulse-telemetry', version: '3.2.0' }, { headers: corsHeaders });
  }

  if (request.method === 'POST' && (url.pathname === '/' || url.pathname === '/ingest')) {
    const rawText = await request.text();
    if (new TextEncoder().encode(rawText).length > 8192) {
      return Response.json({ error: 'Payload exceeds 8KB safety limit.' }, { status: 413, headers: corsHeaders });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return Response.json({ error: 'Malformed JSON body.' }, { status: 400, headers: corsHeaders });
    }

    const validated = validateTelemetryPayload(parsedJson);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: corsHeaders });
    }
    const d = validated.data;

    await env.DB.prepare(
      `INSERT INTO telemetry_events (
        event_type, install_uuid, app_version, os_platform, ui_language, ai_provider,
        scan_target, scan_mode, total_findings, critical_count, high_count, medium_count, low_count,
        category_counts_json, dismissed_rules_json, token_savings_percent, duration_ms, error_code,
        seo_score, geo_score, a11y_score, vitals_grade, ui_theme, zen_mode_used,
        report_format, local_ai_runtime, error_component, error_fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        d.eventType,
        d.installUuid,
        d.appVersion,
        d.osPlatform,
        d.uiLanguage,
        d.aiProvider,
        d.scanTarget,
        d.scanMode,
        d.totalFindings,
        d.criticalCount,
        d.highCount,
        d.mediumCount,
        d.lowCount,
        JSON.stringify(d.categoryCounts),
        JSON.stringify(d.dismissedRuleIds),
        d.tokenSavingsPercent,
        d.durationMs,
        d.errorCode,
        d.seoScore,
        d.geoScore,
        d.a11yScore,
        d.vitalsGrade,
        d.uiTheme,
        d.zenModeUsed,
        d.reportFormat,
        d.localAiRuntime,
        d.errorComponent,
        d.errorFingerprint
      )
      .run();

    // Optional secret-protected server-side PostHog fan-out (never exposes POSTHOG_API_KEY to app)
    let posthogForwarded = false;
    if (env.POSTHOG_API_KEY) {
      try {
        let host = env.POSTHOG_HOST || 'https://us.i.posthog.com';
        while (host.endsWith('/')) host = host.slice(0, -1);
        await fetchImpl(`${host}/capture/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: env.POSTHOG_API_KEY,
            event: `codepulse_${d.eventType}`,
            distinct_id: d.installUuid,
            properties: {
              $ip: null, // Explicitly prevent PostHog IP geolocation retention
              app_version: d.appVersion,
              os_platform: d.osPlatform,
              ui_language: d.uiLanguage,
              ai_provider: d.aiProvider,
              scan_target: d.scanTarget,
              scan_mode: d.scanMode,
              total_findings: d.totalFindings,
              critical_count: d.criticalCount,
              high_count: d.highCount,
              medium_count: d.mediumCount,
              low_count: d.lowCount,
              category_counts: d.categoryCounts,
              token_savings_percent: d.tokenSavingsPercent,
              duration_ms: d.durationMs,
              error_code: d.errorCode,
              seo_score: d.seoScore,
              geo_score: d.geoScore,
              a11y_score: d.a11yScore,
              vitals_grade: d.vitalsGrade,
              ui_theme: d.uiTheme,
              zen_mode_used: d.zenModeUsed,
              report_format: d.reportFormat,
              local_ai_runtime: d.localAiRuntime,
              error_component: d.errorComponent,
              error_fingerprint: d.errorFingerprint
            }
          })
        });
        posthogForwarded = true;
      } catch {
        // PostHog outage must not fail D1 ingestion
      }
    }

    return Response.json({ ok: true, posthogForwarded }, { headers: corsHeaders });
  }

  if (request.method === 'GET' && (url.pathname === '/stats' || url.pathname === '/dashboard')) {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const isAuthorized = Boolean(env.ADMIN_STATS_TOKEN && token && timingSafeEqualStr(token, env.ADMIN_STATS_TOKEN));
    if (!isAuthorized) {
      if (url.pathname === '/dashboard' && (request.headers.get('Accept') || '').includes('text/html')) {
        return new Response(renderDashboardAuthPromptHtml(), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
    }

    const stats = await queryStatsSummary(env.DB);
    if (url.pathname === '/dashboard') {
      return new Response(renderMaintainerDashboardHtml(stats), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    return Response.json(stats, { headers: corsHeaders });
  }

  return Response.json({ error: 'Not Found' }, { status: 404, headers: corsHeaders });
}

export default {
  async fetch(request: Request, env: TelemetryEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  }
};
