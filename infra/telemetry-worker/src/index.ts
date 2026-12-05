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
  'durationMs',
  'errorCode',
  'sentAt'
]);

const ALLOWED_EVENTS = new Set(['scan_completed', 'scan_failed', 'finding_dismissed', 'app_heartbeat']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const sev = (obj.severityCounts && typeof obj.severityCounts === 'object' ? obj.severityCounts : {}) as Record<string, unknown>;
  const rawCats = obj.categoryCounts && typeof obj.categoryCounts === 'object' && !Array.isArray(obj.categoryCounts)
    ? (obj.categoryCounts as Record<string, unknown>)
    : {};
  const categoryCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawCats).slice(0, 24)) {
    if (/^[a-z0-9_-]{1,32}$/i.test(k)) {
      categoryCounts[k] = clampInt(v, 0, 100_000);
    }
  }

  const dismissedRuleIds = Array.isArray(obj.dismissedRuleIds)
    ? obj.dismissedRuleIds.slice(0, 50).map((r) => String(r).slice(0, 64))
    : [];

  return {
    ok: true,
    data: {
      eventType,
      installUuid,
      appVersion: String(obj.appVersion || '3.1.3').slice(0, 32),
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
      durationMs: obj.durationMs !== undefined ? clampInt(obj.durationMs, 0, 86_400_000) : null,
      errorCode: obj.errorCode ? String(obj.errorCode).slice(0, 64) : null
    }
  };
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
    return Response.json({ ok: true, service: 'codepulse-telemetry' }, { headers: corsHeaders });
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
        category_counts_json, dismissed_rules_json, token_savings_percent, duration_ms, error_code
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        d.errorCode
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
              error_code: d.errorCode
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

  if (request.method === 'GET' && url.pathname === '/stats') {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!env.ADMIN_STATS_TOKEN || !token || !timingSafeEqualStr(token, env.ADMIN_STATS_TOKEN)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
    }

    const totals = await env.DB.prepare(
      `SELECT
         COUNT(DISTINCT install_uuid) AS totalUniqueUsers,
         COUNT(DISTINCT CASE WHEN received_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days') THEN install_uuid END) AS activeUsers7d,
         COUNT(DISTINCT CASE WHEN received_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days') THEN install_uuid END) AS activeUsers30d,
         SUM(CASE WHEN event_type = 'scan_completed' THEN 1 ELSE 0 END) AS totalScans,
         COALESCE(SUM(total_findings), 0) AS totalFindingsCaught,
         COALESCE(SUM(critical_count), 0) AS criticalCount,
         COALESCE(SUM(high_count), 0) AS highCount,
         COALESCE(SUM(medium_count), 0) AS mediumCount,
         COALESCE(SUM(low_count), 0) AS lowCount
       FROM telemetry_events`
    ).first<Record<string, number>>();

    const byOs = await env.DB.prepare(
      `SELECT os_platform AS os, COUNT(*) AS count FROM telemetry_events GROUP BY os_platform ORDER BY count DESC`
    ).all<{ os: string; count: number }>();

    const byLang = await env.DB.prepare(
      `SELECT COALESCE(ui_language, 'en') AS lang, COUNT(*) AS count FROM telemetry_events GROUP BY ui_language ORDER BY count DESC`
    ).all<{ lang: string; count: number }>();

    const recentDetails = await env.DB.prepare(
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

    return Response.json(
      {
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
        scansByLanguage: byLang.results
      },
      { headers: corsHeaders }
    );
  }

  return Response.json({ error: 'Not Found' }, { status: 404, headers: corsHeaders });
}

export default {
  async fetch(request: Request, env: TelemetryEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  }
};
