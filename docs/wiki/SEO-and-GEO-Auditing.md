# SEO & GEO Auditing (Search Engines & AI Search Visibility)

CodePulse `v1.1.0` audits web repositories (`HTML`, `Next.js`, `React`, `Astro`, `Svelte`, `Vue`) for **Traditional Technical SEO (`seoScore` 0–100)** AND **Generative Engine Optimization (`geoScore` 0–100)** so sites rank cleanly on Google/Bing AND get cited by ChatGPT Search, Perplexity, Claude, and Google AI Overviews.

## How to Run
- **Desktop / Web Cockpit:** Select Scan Mode `SEO & GEO (Search & AI Visibility)` or click Quick Action **SEO & GEO**. Also runs automatically inside Comprehensive Main Audits (`Settings → GitHub & Scan Policies → Include SEO & GEO`).
- **CLI:** `codepulse scan --seo-geo` or `codepulse review --mode seo-geo`
- **MCP:** `start_scan({ mode: "seo-geo", target: "directory" })`

## Checks Performed
### Technical SEO (`CP-SEO-*`)
- `CP-SEO-001`: Missing or generic boilerplate `<title>` / `metadata.title`
- `CP-SEO-002`: Missing or suboptimal-length (`< 50` / `> 165` chars) `<meta name="description">`
- `CP-SEO-003`: Missing canonical URL (`rel="canonical"`) and missing `hreflang` on localized sites
- `CP-SEO-004`: Incomplete OpenGraph (`og:*`) or `twitter:card` tags
- `CP-SEO-005`: Accidental `noindex` directive blocking indexing
- `CP-SEO-006`: Missing or root-blocking `robots.txt`/`robots.ts` and missing `sitemap.xml`/`sitemap.ts`
- `CP-SEO-007`: Images `<img>` missing `alt` attributes or static pages missing `<h1>` headings

### GEO — Generative Engine Optimization (`CP-GEO-*`)
- `CP-GEO-001`: Missing or incomplete `public/llms.txt` and `public/llms-full.txt`
- `CP-GEO-002`: Missing or malformed Schema.org JSON-LD (`application/ld+json` `Organization`, `SoftwareApplication`, `Product`, `FAQPage`)
- `CP-GEO-003`: CSR Empty-HTML AI Trap (`"use client"` marketing/home pages without server metadata)
- `CP-GEO-004`: `robots.txt` blocking AI search bots (`GPTBot`, `OAI-SearchBot`, `PerplexityBot`, `ClaudeBot`, `Google-Extended`)
- `CP-GEO-005`: Low AI citation readiness (missing structured comparison/FAQ blocks)
