# Hybrid Privacy Telemetry Setup (Cloudflare Worker + D1 + PostHog)

CodePulse sends **zero** telemetry unless a user explicitly opts in during Onboarding Step 4 or under **Settings → Privacy & Telemetry**. Even when opted in, **zero source code, file paths, repository names, API keys, or PII** ever leave the user's machine.

The ready-to-deploy open-source receiver lives in [`infra/telemetry-worker/`](../infra/telemetry-worker/) and combines:
1. **Cloudflare Worker (`POST /`)**: Enforces a strict 8KB JSON allowlist, rejects unknown fields AND raw filesystem paths/URLs/PII in `crash_report` payloads (HTTP `400`), strips IP geolocation (`$ip: null`), writes into free **Cloudflare D1**, and secretly forwards to **PostHog** server-side (`POSTHOG_API_KEY` stays strictly hidden in Cloudflare Secrets — never exposed in the app!).
2. **Protected Maintainer Stats (`GET /stats`) & Live HTML Dashboard (`GET /dashboard`)**: Protected by `ADMIN_STATS_TOKEN`, exposing unique opt-in users, 7d/30d active users, scans by OS/language, theme usage breakdown, local AI runtime breakdown, export format breakdown, SEO/GEO/A11y averages, top dismissed false-positive rules, and sanitized crash fingerprints.

---

## Step-by-Step Deployment & `v3.1.6` Migration

1. **Create your free PostHog project (optional, for charts & funnels):**
   Sign up at [posthog.com](https://posthog.com) (1M free events/month) and copy your **Project API Key** (`phc_...`).

2. **Create or Migrate Cloudflare D1 database:**
   ```bash
   cd infra/telemetry-worker
   npx wrangler login
   # For brand-new deployments:
   npx wrangler d1 create codepulse_telemetry
   # Copy database_id into infra/telemetry-worker/wrangler.toml
   npx wrangler d1 execute codepulse_telemetry --remote --file=schema.sql

   # For upgrading existing v3.1.5 deployments cleanly to v3.1.6:
   npx wrangler d1 execute codepulse_telemetry --remote --file=migrations/0002_v316_metrics.sql
   ```

3. **Verify & set encrypted Cloudflare Secrets (zero secrets in git):**
   ```bash
   npx wrangler secret list                     # Verify BOTH ADMIN_STATS_TOKEN and POSTHOG_API_KEY exist
   npx wrangler secret put ADMIN_STATS_TOKEN    # Choose a strong random bearer token if missing
   npx wrangler secret put POSTHOG_API_KEY      # Paste your PostHog phc_... key if missing
   ```

4. **Deploy & Verify Live Endpoints:**
   ```bash
   npx wrangler deploy
   # Health check:
   curl https://codepulse-telemetry.codepulse-telemetry-ops.workers.dev/health
   # Protected JSON stats:
   curl -H "Authorization: Bearer YOUR_ADMIN_STATS_TOKEN" https://codepulse-telemetry.codepulse-telemetry-ops.workers.dev/stats
   # Maintainer HTML Dashboard: open https://codepulse-telemetry.codepulse-telemetry-ops.workers.dev/dashboard in browser!
   # CLI / Cockpit check:
   npx @codepulse-oss/cli doctor
   ```


---

## Identifying & Purging Historical Synthetic CI / Test Rows

Starting in `v3.3.2`, CodePulse automatically blocks outbound telemetry whenever `CI=true`, `GITHUB_ACTIONS=true`, `NODE_ENV=test`, `NODE_TEST_CONTEXT`, `PLAYWRIGHT_TEST`, `--smoke-test`, or `CODEPULSE_DISABLE_TELEMETRY=1` is present.

If older CI or integration runs (`<= v3.3.1`) recorded synthetic test events (for example, `v1.1-settings-telemetry.test.ts` running `scan_mode = 'seo-geo' AND scan_target = 'directory'`), maintainers can inspect and purge those rows from D1 safely:

```bash
cd infra/telemetry-worker

# 1. Preview historical synthetic test rows before deleting:
npx wrangler d1 execute codepulse_telemetry --remote --command "
  SELECT id, install_uuid, app_version, scan_mode, scan_target, sent_at
  FROM telemetry_events
  WHERE scan_mode = 'seo-geo' AND scan_target = 'directory'
  ORDER BY sent_at DESC
  LIMIT 50;
"

# 2. Purge synthetic test rows cleanly:
npx wrangler d1 execute codepulse_telemetry --remote --command "
  DELETE FROM telemetry_events
  WHERE scan_mode = 'seo-geo' AND scan_target = 'directory'
    AND app_version IN ('3.1.6', '3.2.0', '3.2.5', '3.2.6', '3.2.7', '3.3.0', '3.3.1');
"
```
