# Live Accessibility & Hydrated Web Audit (`v3.1.4`)

## Playwright Live Runtime WCAG 2.1 AA + Hydrated SEO/GEO Check
In addition to static HTML/React source scanning (`CP-SEO-*`, `CP-GEO-*`, `CP-A11Y-*`), CodePulse can launch headless Chromium via Playwright against any running local/staging URL:

### Via CLI
```bash
npx -y @codepulse-oss/cli seo-geo --live-url http://localhost:3000
npx -y @codepulse-oss/cli seo-geo --live-url http://localhost:3000 --json
```

### Via Cockpit UI
1. Enter your dev/staging URL (e.g., `http://localhost:3000`) in the Launcher bar (`#liveAuditUrlInput`).
2. Click **Live Browser Audit** — results stream directly into the **Live Runner Console (`@xterm/xterm`)**.

### What Gets Checked on the Hydrated DOM
- **Accessibility (`CP-A11Y-*`):** Missing `<html lang="...">`, `<img>` missing `alt`, icon buttons without accessible text or `aria-label`, unlabeled form inputs, missing `<main>` landmark, plus automatic `axe-core` rule enrichment when `axe-core` is installed in the target repository.
- **Hydrated SEO & GEO (`CP-SEO-LIVE-*`, `CP-GEO-LIVE-*`):** Post-JavaScript `<title>`, `<meta name="description">`, single primary `<h1>`, and rendered `<script type="application/ld+json">` structured data.
- **Runtime Reliability (`CP-LIVE-RUNTIME-ERRORS`):** Browser console exceptions and failed asset/network requests.
