# SEO, GEO, Page Vitals & Passive DAST Studio (`v3.2.5`)

CodePulse `v3.2.5` upgrades **Dual-Engine `SEO, GEO & Page Vitals Studio` (`Ctrl+5`)** with **Read-Only Passive DAST & Client JS Library Hygiene** alongside **Source Code Static Auditing** (`HTML`, `Next.js`, `React`, `Astro`, `Svelte`, `Vue`), **Standalone Live Website URL & Top-5 Sitemap Auditing**, and **Mandatory Desktop (`1440×900`) & Mobile (`390×844`) Core Web Vitals**.

## Passive DAST & Client JS Libraries (`passive-dast.ts`)
- Strictly read-only `GET`/`HEAD` checks respecting **SSRF guards** & **Strict Air-Gap Mode**.
- Verifies security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`), `CORS` wildcard+credentials reflection, Cookie security flags (`HttpOnly`, `Secure`, `SameSite`), exposed config/backup artifacts (`.env`, `.git/HEAD`, sourcemaps), and outdated vulnerable client JS bundles (`jQuery`, `Lodash`, `Bootstrap`, `React` `minSafeVersion` checks).

## How to Run
- **Desktop / Web Cockpit (`Ctrl+5` or `Ctrl+Shift+L`):** Open **SEO, GEO & Page Vitals Studio** (works in **Live URL**, **Codebase**, and **Saved History** sub-modes), or click **`+ Connect ▾ → Scan Any Live Website URL...`**.
- **CLI:** `codepulse scan --seo-geo`, `codepulse review --mode seo-geo`, or `codepulse seo-geo --live-url https://example.com`
- **MCP:** `start_scan({ mode: "seo-geo", target: "directory" })`

## Live Website URL & Core Web Vitals Checks (`POST /api/seo-geo/live`)
- **Mandatory Desktop (`1440×900`) & Mobile (`390×844`) Core Web Vitals:** `LCP` (with LCP element tag/URL), `CLS`, `INP / TBT`, `FCP`, `TTFB`, DOM node count & max nesting depth, render-blocking scripts/stylesheets, oversized unoptimized images, transfer KB breakdown (`JS`/`CSS`/`Images`/`Fonts`/`HTML`), compression encoding (`gzip`/`br`), and `Cache-Control`.
- **8-Bot AI Crawler Matrix:** Parses `/robots.txt` for `GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `Claude-Web`, `PerplexityBot`, `Google-Extended`, `CCBot`, and `Applebot-Extended`.
- **Sitemap Crawl & SSR vs Hydrated Delta:** Validates `/sitemap.xml` (plus optional Top-5 sampled page audit), inspects `/llms.txt` & `/llms-full.txt`, compares SSR raw HTML text length vs Playwright hydrated DOM text length, previews OpenGraph/Twitter social cards, checks HSTS/`X-Robots-Tag`, and exports offline Interactive `.html` reports (`seo_geo_runs`).
- **SSRF Protection (`validateSafeLiveAuditUrl`):** Rejects `169.254.169.254`, `169.254.*`, `metadata.google.internal`, `metadata.azure.internal`, `100.100.100.200`, `0.0.0.0`, `::`, and `fe80:*`, while allowing `http://localhost` / `127.0.0.1` for local dev servers.

## Checks Performed
### Technical SEO (`CP-SEO-*`)
- `CP-SEO-001`..`CP-SEO-007`: `<title>`, `<meta name="description">`, `rel="canonical"` + `hreflang`, OpenGraph & Twitter cards, accidental `noindex`, `robots.txt` / `sitemap.xml`, `<img>` `alt` & `<h1>` hierarchy.
- `CP-SEO-008`..`CP-SEO-011`: Trailing-slash/canonical consistency, JSON-LD Article/Product/FAQ properties, font `display=swap`, viewport meta responsiveness.

### GEO — Generative Engine Optimization (`CP-GEO-*`) & Generators
- `CP-GEO-001`..`CP-GEO-006`: `llms.txt`/`llms-full.txt`, Schema.org `@graph` JSON-LD, CSR empty-HTML trap, AI crawler allowance in `robots.txt`, AI citation readiness / E-E-A-T trust signals, and 1-click generated `robots.txt`, `sitemap.xml`, `llms.txt`, and `JSON-LD` snippets.
