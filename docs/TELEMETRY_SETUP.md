# Telemetry Receiver Setup Guide (Maintainer Guide)

CodePulse includes **strictly opt-in, zero-code telemetry** (`optIn = false` by default). When a user explicitly enables telemetry in Onboarding Step 4 or **Settings → Privacy & Telemetry**, CodePulse sends an HTTP `POST` JSON payload to `CODEPULSE_TELEMETRY_ENDPOINT`.

## Option A: Free Supabase Table + Edge Function (Recommended)

1. Run this SQL in your Supabase project:
```sql
CREATE TABLE IF NOT EXISTS codepulse_telemetry (
  id BIGSERIAL PRIMARY KEY,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_type TEXT NOT NULL,
  install_uuid UUID NOT NULL,
  app_version TEXT NOT NULL,
  os_platform TEXT NOT NULL,
  ui_language TEXT,
  ai_provider TEXT,
  scan_target TEXT,
  scan_mode TEXT,
  total_findings INTEGER NOT NULL DEFAULT 0,
  critical_count INTEGER NOT NULL DEFAULT 0,
  high_count INTEGER NOT NULL DEFAULT 0,
  medium_count INTEGER NOT NULL DEFAULT 0,
  low_count INTEGER NOT NULL DEFAULT 0,
  category_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  dismissed_rule_ids TEXT[] NOT NULL DEFAULT '{}',
  token_savings_percent INTEGER,
  seo_score INTEGER,
  geo_score INTEGER,
  duration_ms INTEGER,
  error_code TEXT
);

CREATE INDEX IF NOT EXISTS idx_cp_tel_install ON codepulse_telemetry(install_uuid);
CREATE INDEX IF NOT EXISTS idx_cp_tel_created ON codepulse_telemetry(received_at DESC);
```

2. Deploy a lightweight Edge Function (`ingest-telemetry`):
```ts
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const p = await req.json();
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  await supabase.from('codepulse_telemetry').insert({
    event_type: String(p.eventType || 'scan_completed'),
    install_uuid: p.installUuid,
    app_version: String(p.appVersion || '1.1.0'),
    os_platform: String(p.osPlatform || 'unknown'),
    ui_language: p.uiLanguage ?? null,
    ai_provider: p.aiProvider ?? null,
    scan_target: p.scanTarget ?? null,
    scan_mode: p.scanMode ?? null,
    total_findings: Number(p.totalFindings ?? 0),
    critical_count: Number(p.severityCounts?.critical ?? 0),
    high_count: Number(p.severityCounts?.high ?? 0),
    medium_count: Number(p.severityCounts?.medium ?? 0),
    low_count: Number(p.severityCounts?.low ?? 0),
    category_counts: p.categoryCounts ?? {},
    dismissed_rule_ids: Array.isArray(p.dismissedRuleIds) ? p.dismissedRuleIds : [],
    token_savings_percent: p.tokenSavingsPercent ?? null,
    seo_score: p.seoScore ?? null,
    geo_score: p.geoScore ?? null,
    duration_ms: p.durationMs ?? null,
    error_code: p.errorCode ?? null
  });
  return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
});
```

3. Set `CODEPULSE_TELEMETRY_ENDPOINT=https://<your-ref>.supabase.co/functions/v1/ingest-telemetry` (or bundle as build-time default env).

## Useful Analytics SQL Queries
- **Unique Active Opt-In Users & Total Findings Caught:**
  ```sql
  SELECT COUNT(DISTINCT install_uuid) AS unique_users,
         COUNT(*) FILTER (WHERE event_type = 'scan_completed') AS total_scans,
         SUM(total_findings) AS total_bugs_caught,
         SUM(critical_count) AS critical_bugs,
         AVG(token_savings_percent)::INT AS avg_token_savings_pct
  FROM codepulse_telemetry;
  ```
- **Top Dismissed Rules (False-Positive Tuning):**
  ```sql
  SELECT rule_id, COUNT(*) AS dismissals
  FROM codepulse_telemetry, UNNEST(dismissed_rule_ids) AS rule_id
  GROUP BY rule_id ORDER BY dismissals DESC LIMIT 20;
  ```
