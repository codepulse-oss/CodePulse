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
