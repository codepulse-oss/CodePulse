# Hybrid Privacy Telemetry Setup (Cloudflare Worker + D1 + PostHog)

CodePulse sends **zero** telemetry unless a user explicitly opts in during Onboarding Step 4 or under **Settings → Privacy & Telemetry**. Even when opted in, **zero source code, file paths, repository names, API keys, or PII** ever leave the user's machine.

The ready-to-deploy open-source receiver lives in [`infra/telemetry-worker/`](../infra/telemetry-worker/) and combines:
1. **Cloudflare Worker (`POST /`)**: Enforces a strict 8KB JSON allowlist, rejects unknown fields, strips IP geolocation (`$ip: null`), writes into free **Cloudflare D1**, and secretly forwards to **PostHog** server-side (`POSTHOG_API_KEY` stays strictly hidden in Cloudflare Secrets — never exposed in the app!).
2. **Protected Maintainer Stats (`GET /stats`)**: Query total unique opt-in users, 7d/30d active users, scans by OS/language, findings by severity/category, and top dismissed false-positive rules.

---

## Step-by-Step Deployment (Takes ~3 Minutes, Free Tier)

1. **Create your free PostHog project (optional, for charts & funnels):**
   Sign up at [posthog.com](https://posthog.com) (1M free events/month) and copy your **Project API Key** (`phc_...`).

2. **Create Cloudflare D1 database & apply schema:**
   ```bash
   cd infra/telemetry-worker
   npx wrangler login
   npx wrangler d1 create codepulse_telemetry
   # Copy the printed database_id into infra/telemetry-worker/wrangler.toml
   npx wrangler d1 execute codepulse_telemetry --remote --file=schema.sql
   ```

3. **Set encrypted Cloudflare Secrets (zero secrets in git):**
   ```bash
   npx wrangler secret put ADMIN_STATS_TOKEN    # Choose a strong random bearer token
   npx wrangler secret put POSTHOG_API_KEY      # Optional: paste your PostHog phc_... key
   ```

4. **Deploy the Worker:**
   ```bash
   npx wrangler deploy
   # Prints your live endpoint, e.g. https://codepulse-telemetry.<your-subdomain>.workers.dev
   ```

5. **Wire Endpoint into Releases & Verify Stats:**
   - In GitHub Repository Settings → **Secrets and variables → Actions → Variables**, add:
     `CODEPULSE_TELEMETRY_ENDPOINT` = `https://codepulse-telemetry.<your-subdomain>.workers.dev`
   - Query live maintainer stats anytime:
     ```bash
     curl -H "Authorization: Bearer YOUR_ADMIN_STATS_TOKEN" https://codepulse-telemetry.<your-subdomain>.workers.dev/stats
     ```
