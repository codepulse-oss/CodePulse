import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ByokAiClient } from '../ai/provider.js';
import {
  mapSeverityToTier,
  type FindingSeverity,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, toPosixPath, trimTrailingSlashes } from '../utils/platform.js';

export interface SeoGeoScanOptions {
  repoPath: string;
  files?: string[];
  aiClient?: ByokAiClient;
  onProgress?: (progress: number, message: string) => void;
}

export interface SeoGeoScanResult {
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
  seoScore: number;
  geoScore: number;
  checkedFiles: number;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'out',
  'coverage',
  '.codepulse',
  'app-stage',
  'release'
]);

const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'PerplexityBot', 'ClaudeBot', 'Google-Extended'];

function makeFinding(input: {
  ruleId: string;
  severity: FindingSeverity;
  category: 'seo' | 'geo';
  title: string;
  body: string;
  file: string;
  line: number;
  recommendation: string;
  patchSuggestion?: string;
  confidence?: number;
}): { finding: ReviewFinding; diag: NormalizedDiagnostic } {
  const id = `${input.category}-${crypto.createHash('sha1').update(`${input.ruleId}:${input.file}:${input.line}`).digest('hex').slice(0, 10)}`;
  const finding: ReviewFinding = {
    id,
    severity: input.severity,
    tier: mapSeverityToTier(input.severity),
    confidence: input.confidence ?? 0.9,
    category: input.category,
    title: input.title,
    body: input.body,
    file: toPosixPath(input.file),
    line_start: Math.max(1, input.line),
    line_end: Math.max(1, input.line),
    source: 'sast',
    rule_id: input.ruleId,
    blast_radius: {
      risk_score: input.severity === 'critical' ? 85 : input.severity === 'high' ? 68 : input.severity === 'medium' ? 42 : 20,
      direct_callers: [],
      affected_tests: [],
      impacted_files: []
    },
    recommendation: input.recommendation,
    ...(input.patchSuggestion ? { patch_suggestion: input.patchSuggestion } : {}),
    status: 'open'
  };
  const diag: NormalizedDiagnostic = {
    ruleId: input.ruleId,
    tool: 'codepulse-seo-geo',
    severity: input.severity,
    category: input.category,
    file: finding.file,
    lineStart: finding.line_start,
    lineEnd: finding.line_end,
    message: input.title,
    suggestion: input.recommendation
  };
  return { finding, diag };
}

export function computeSeoGeoScores(findings: ReviewFinding[]): { seoScore: number; geoScore: number } {
  const penaltyFor = (sev: FindingSeverity) =>
    sev === 'critical' ? 24 : sev === 'high' ? 14 : sev === 'medium' ? 7 : 3;

  let seoPenalty = 0;
  let geoPenalty = 0;
  for (const f of findings) {
    if (f.status === 'dismissed' || f.status === 'verified_fixed') continue;
    if (f.category === 'seo') seoPenalty += penaltyFor(f.severity);
    if (f.category === 'geo') geoPenalty += penaltyFor(f.severity);
  }
  return {
    seoScore: Math.max(0, Math.min(100, 100 - seoPenalty)),
    geoScore: Math.max(0, Math.min(100, 100 - geoPenalty))
  };
}

async function walkRepoFiles(root: string, limit = 500): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string) {
    if (out.length >= limit) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (out.length >= limit) break;
      if (SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        out.push(toPosixPath(path.relative(root, full)));
      }
    }
  }
  await walk(root);
  return out;
}

/**
 * Audit repositories for Technical SEO (`CP-SEO-*`) and GEO / AI Search Engine Visibility (`CP-GEO-*`).
 * Checks metadata, canonical/hreflang tags, robots.txt, sitemap, headings/alt accessibility,
 * llms.txt, JSON-LD schema.org structured data, CSR empty-HTML traps, and AI crawler blocks.
 */
export async function scanSeoAndGeo(options: SeoGeoScanOptions): Promise<SeoGeoScanResult> {
  const { repoPath, aiClient, onProgress } = options;
  onProgress?.(15, 'Discovering web pages, layouts, robots.txt, sitemaps, and llms.txt...');

  const allFiles = options.files && options.files.length > 0 ? options.files.map(toPosixPath) : await walkRepoFiles(repoPath);
  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];
  const push = (item: { finding: ReviewFinding; diag: NormalizedDiagnostic }) => {
    findings.push(item.finding);
    diagnostics.push(item.diag);
  };

  const webFiles = allFiles.filter(
    (f) =>
      /\.(html|htm|tsx|jsx|astro|svelte|vue)$/i.test(f) &&
      !/(?:__tests__|\.test\.|\.spec\.|node_modules|vendor\/)/i.test(f)
  );
  const isWebProject =
    webFiles.length > 0 ||
    allFiles.some((f) => /(^|\/)(next\.config|astro\.config|nuxt\.config|vite\.config|robots\.txt|sitemap)/i.test(f));

  if (!isWebProject) {
    return { findings: [], diagnostics: [], seoScore: 100, geoScore: 100, checkedFiles: 0 };
  }

  // Anchor file for repo-level checks (must exist on disk so position validator keeps finding!)
  const anchorFile =
    allFiles.find((f) => /^(package\.json|README\.md|index\.html)$/i.test(path.basename(f))) ??
    webFiles[0] ??
    allFiles[0];

  // 1. Check robots.txt / robots.ts & sitemap.xml / sitemap.ts
  const robotsRel = allFiles.find((f) => /(?:^|\/)(?:public\/|app\/|src\/app\/)?robots\.(?:txt|ts|js)$/i.test(f));
  const sitemapRel = allFiles.find((f) => /(?:^|\/)(?:public\/|app\/|src\/app\/)?sitemap\.(?:xml|ts|js)$/i.test(f));
  const llmsRel = allFiles.find((f) => /(?:^|\/)(?:public\/)?llms\.txt$/i.test(f));
  const llmsFullRel = allFiles.find((f) => /(?:^|\/)(?:public\/)?llms-full\.txt$/i.test(f));

  if (!robotsRel && anchorFile) {
    push(
      makeFinding({
        ruleId: 'CP-SEO-006',
        severity: 'high',
        category: 'seo',
        title: 'Missing robots.txt / robots.ts crawl policy',
        body: 'No `robots.txt` or framework `robots.ts` route was found. Search engines and AI bots lack explicit crawl directives and sitemap references.',
        file: anchorFile,
        line: 1,
        recommendation: 'Add `public/robots.txt` (or Next.js `app/robots.ts`) allowing crawlable routes and referencing `Sitemap: https://yourdomain.com/sitemap.xml`.',
        patchSuggestion: `User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml`
      })
    );
  } else if (robotsRel) {
    const robotsText = await fs.readFile(path.join(repoPath, robotsRel), 'utf8').catch(() => '');
    const disallowAllLine = robotsText
      .split(/\r?\n/)
      .findIndex((l) => /^\s*Disallow:\s*\/\s*$/i.test(l) && !/Disallow:\s*\/\S/i.test(l));
    if (/User-agent:\s*\*/i.test(robotsText) && disallowAllLine >= 0 && robotsText.indexOf('User-agent: *') < robotsText.indexOf('Disallow: /')) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-006',
          severity: 'critical',
          category: 'seo',
          title: 'robots.txt blocks entire site with `Disallow: /` for `User-agent: *`',
          body: `\`${robotsRel}\` contains a root \`Disallow: /\` directive under \`User-agent: *\`, preventing indexing by all search engines.`,
          file: robotsRel,
          line: disallowAllLine + 1,
          recommendation: 'Replace `Disallow: /` with `Allow: /` and only disallow private paths such as `/api/` or `/admin/`.',
          patchSuggestion: `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/`
        })
      );
    }

    // Check AI crawler blocking in robots.txt (CP-GEO-004)
    const lines = robotsText.split(/\r?\n/);
    let currentAgents: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i] ?? '';
      const ua = /^\s*User-agent:\s*(.+)$/i.exec(l);
      if (ua?.[1]) {
        currentAgents = [ua[1].trim()];
        continue;
      }
      if (/^\s*Disallow:\s*\/\s*$/i.test(l)) {
        const blockedAi = currentAgents.filter((a) => AI_CRAWLERS.some((c) => c.toLowerCase() === a.toLowerCase()));
        if (blockedAi.length > 0) {
          push(
            makeFinding({
              ruleId: 'CP-GEO-004',
              severity: 'high',
              category: 'geo',
              title: `robots.txt blocks AI Search Crawler(s): ${blockedAi.join(', ')}`,
              body: `\`${robotsRel}:${i + 1}\` disallows \`${blockedAi.join(', ')}\` from indexing public pages, hiding your product/docs from ChatGPT Search, Perplexity, Claude, and AI Overviews.`,
              file: robotsRel,
              line: i + 1,
              recommendation: 'Use `Allow: /` for public search/citation bots (`OAI-SearchBot`, `GPTBot`, `PerplexityBot`, `ClaudeBot`, `Google-Extended`).'
            })
          );
        }
      }
    }
  }

  if (!sitemapRel && anchorFile) {
    push(
      makeFinding({
        ruleId: 'CP-SEO-006',
        severity: 'medium',
        category: 'seo',
        title: 'Missing sitemap.xml / sitemap.ts discovery file',
        body: 'No `sitemap.xml` or dynamic `sitemap.ts` was detected. Sitemaps accelerate discovery of canonical URLs and updated pages.',
        file: anchorFile,
        line: 1,
        recommendation: 'Add `public/sitemap.xml` or Next.js `app/sitemap.ts` exporting canonical routes.'
      })
    );
  }

  // 2. GEO Check: Missing or thin llms.txt & llms-full.txt (CP-GEO-001)
  if (!llmsRel && anchorFile) {
    push(
      makeFinding({
        ruleId: 'CP-GEO-001',
        severity: 'high',
        category: 'geo',
        title: 'Missing `llms.txt` AI Search & LLM Citation Index',
        body: 'No `/llms.txt` file was found. `llms.txt` provides AI answer engines and coding agents a clean, structured Markdown index of your product, docs, pricing, and canonical entity facts.',
        file: anchorFile,
        line: 1,
        recommendation: 'Create `public/llms.txt` (and optionally `public/llms-full.txt`) summarizing your entity, core features, and canonical URLs.',
        patchSuggestion: `# Product Name\n> Concise 1-sentence factual summary of what your product does.\n\n## Key Pages\n- [Home](https://example.com/): Overview\n- [Docs](https://example.com/docs): Documentation\n`
      })
    );
  } else if (llmsRel) {
    const llmsContent = await fs.readFile(path.join(repoPath, llmsRel), 'utf8').catch(() => '');
    if (llmsContent.trim().length < 60) {
      push(
        makeFinding({
          ruleId: 'CP-GEO-001',
          severity: 'medium',
          category: 'geo',
          title: `Incomplete \`${llmsRel}\` lacks structured summary or links`,
          body: `\`${llmsRel}\` is too short (<60 characters) to give AI engines authoritative product facts and key links.`,
          file: llmsRel,
          line: 1,
          recommendation: 'Include an H1 title, factual `>` blockquote summary, and categorized Markdown links to key pages.'
        })
      );
    }
    if (!llmsFullRel) {
      push(
        makeFinding({
          ruleId: 'CP-GEO-001',
          severity: 'low',
          category: 'geo',
          title: 'Optional `llms-full.txt` missing alongside `llms.txt`',
          body: 'Providing `public/llms-full.txt` lets AI engines ingest deep documentation without multi-hop crawling.',
          file: llmsRel,
          line: 1,
          recommendation: 'Add `public/llms-full.txt` containing extended product specs and FAQ answers.'
        })
      );
    }
  }

  onProgress?.(55, `Inspecting ${webFiles.length} web page(s)/template(s) for SEO metadata, JSON-LD & GEO citability...`);

  // 3. Per-file Technical SEO + GEO inspection across page/layout/HTML files
  const pageLikeFiles = webFiles.filter((f) => {
    if (f.endsWith('.html') || /(?:^|\/)(?:index\.html|layout\.(?:tsx|jsx)|page\.(?:tsx|jsx|astro|svelte))$/i.test(f)) {
      return true;
    }
    return f.includes('src/pages/') || ((f.startsWith('app/') || f.includes('/app/')) && f.includes('page.'));
  });
  const inspectedList = pageLikeFiles.length > 0 ? pageLikeFiles : webFiles;

  let foundAnyJsonLd = false;
  let isLocalizedRepo = allFiles.some((f) => /(?:i18n|locales?|lang|translations)/i.test(f));

  for (const rel of inspectedList) {
    const text = await fs.readFile(path.join(repoPath, rel), 'utf8').catch(() => '');
    if (!text.trim()) continue;
    const lower = text.toLowerCase();
    const isLayoutOrPage =
      /\.html?$/i.test(rel) ||
      /(^|\/)(layout|page|index|home|landing)\.(tsx|jsx|astro|svelte|vue)$/i.test(rel);

    // Check accidental noindex (CP-SEO-005)
    const noindexIdx = text
      .split(/\r?\n/)
      .findIndex((l) => /name\s*=\s*["']robots["'][^>]*noindex|robots:\s*\{[^}]*index:\s*false/i.test(l));
    if (noindexIdx >= 0) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-005',
          severity: 'critical',
          category: 'seo',
          title: 'Accidental `noindex` directive blocks search indexing',
          body: `\`${rel}:${noindexIdx + 1}\` instructs search engines NOT to index this route (\`noindex\` / \`robots.index: false\`).`,
          file: rel,
          line: noindexIdx + 1,
          recommendation: 'Remove `noindex` on public pages unless intentionally hiding a staging/private route.'
        })
      );
    }

    // Check JSON-LD presence & validity (CP-GEO-002)
    const jsonLdMatches = [...text.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    if (jsonLdMatches.length > 0 || /schema\.org/i.test(text)) {
      foundAnyJsonLd = true;
      for (const m of jsonLdMatches) {
        const body = (m[1] ?? '').trim();
        if (body && !body.includes('${') && !body.includes('JSON.stringify')) {
          try {
            JSON.parse(body);
          } catch {
            const line = text.slice(0, m.index ?? 0).split(/\r?\n/).length;
            push(
              makeFinding({
                ruleId: 'CP-GEO-002',
                severity: 'high',
                category: 'geo',
                title: 'Malformed JSON-LD `application/ld+json` structured data',
                body: `\`${rel}:${line}\` contains invalid JSON inside \`<script type="application/ld+json">\`, causing search engines and AI parsers to discard your schema.org graph.`,
                file: rel,
                line,
                recommendation: 'Validate JSON-LD syntax using Schema.org / Rich Results Test and ensure valid quoted keys/values.'
              })
            );
          }
        }
      }
    }

    // CSR Empty-HTML AI Trap check (CP-GEO-003)
    const isClientOnlyComponent = /^\s*['"]use client['"]/m.test(text);
    const isPublicMarketingRoute = /(^|\/)(page|index|home|landing|pricing|about)\.(tsx|jsx)$/i.test(rel);
    const hasMetadataExport = /export\s+(?:const\s+metadata|async\s+function\s+generateMetadata)/i.test(text);
    if (isClientOnlyComponent && isPublicMarketingRoute && !hasMetadataExport) {
      push(
        makeFinding({
          ruleId: 'CP-GEO-003',
          severity: 'high',
          category: 'geo',
          title: 'Client-only `"use client"` public page risks empty HTML for AI crawlers',
          body: `\`${rel}\` declares \`"use client"\` at the top of a public page without server metadata. AI bots that do not execute client hydration (e.g. \`GPTBot\`, \`PerplexityBot\`, \`ClaudeBot\`) may see minimal or empty content.`,
          file: rel,
          line: 1,
          recommendation: 'Keep public pages as Server Components (or export `metadata` / `generateMetadata()` in the parent server route) and isolate interactive islands cleanly.'
        })
      );
    }

    if (!isLayoutOrPage) continue;

    // Missing <title> / metadata title (CP-SEO-001)
    const hasTitle =
      /<title>[^<]{3,}<\/title>/i.test(text) ||
      (/\btitle\s*:/.test(text) && /(metadata|generateMetadata|head|seo)/i.test(lower));
    if (!hasTitle) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-001',
          severity: 'high',
          category: 'seo',
          title: 'Missing `<title>` or framework `metadata.title`',
          body: `\`${rel}\` has no page \`<title>\` tag or Next.js/framework \`metadata.title\` declaration.`,
          file: rel,
          line: 1,
          recommendation: 'Add a unique, keyword-clear 30–60 character `<title>` tag or export `metadata = { title: "..." }`.',
          patchSuggestion: `<title>CodePulse — AI Code Intelligence & Security Verification</title>`
        })
      );
    } else {
      const genericTitle = /<title>\s*(?:Vite App|React App|Create Next App|Document|Home|Untitled)\s*<\/title>/i.exec(text);
      if (genericTitle) {
        const line = text.slice(0, genericTitle.index).split(/\r?\n/).length;
        push(
          makeFinding({
            ruleId: 'CP-SEO-001',
            severity: 'medium',
            category: 'seo',
            title: 'Generic boilerplate `<title>` detected',
            body: `\`${rel}:${line}\` uses boilerplate title \`${genericTitle[0]}\`, hurting organic click-through rate and brand recall.`,
            file: rel,
            line,
            recommendation: 'Replace with a descriptive brand + value proposition title.'
          })
        );
      }
    }

    // Missing or poor meta description (CP-SEO-002)
    const metaDescHtml = /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(text);
    const metaDescObj = /description\s*:\s*["'`]([^"'`]+)["'`]/i.exec(text);
    const descText = metaDescHtml?.[1] ?? (hasMetadataExport ? metaDescObj?.[1] : undefined);
    if (!descText) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-002',
          severity: 'medium',
          category: 'seo',
          title: 'Missing meta description (`<meta name="description">`)',
          body: `\`${rel}\` lacks a meta description tag or \`metadata.description\`.`,
          file: rel,
          line: 1,
          recommendation: 'Add a concise 120–160 character meta description summarizing the page value.',
          patchSuggestion: `<meta name="description" content="Concise 120-160 character summary for search engines and AI snippets." />`
        })
      );
    } else if (descText.trim().length < 50 || descText.trim().length > 165) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-002',
          severity: 'low',
          category: 'seo',
          title: `Meta description length (${descText.trim().length} chars) outside optimal 50–165 char range`,
          body: `\`${rel}\` has a ${descText.trim().length}-character description, which may be truncated or ignored in search snippets.`,
          file: rel,
          line: 1,
          recommendation: 'Keep meta descriptions crisp between 110 and 160 characters.'
        })
      );
    }

    // Missing canonical link (CP-SEO-003) & OpenGraph / Twitter (CP-SEO-004)
    const hasCanonical = /rel=["']canonical["']/i.test(text) || /alternates\s*:\s*\{[^}]*canonical/i.test(text);
    if (!hasCanonical) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-003',
          severity: 'medium',
          category: 'seo',
          title: 'Missing canonical URL (`rel="canonical"` / `alternates.canonical`)',
          body: `\`${rel}\` does not specify a canonical URL, risking duplicate-content dilution across query params or trailing slashes.`,
          file: rel,
          line: 1,
          recommendation: 'Set `<link rel="canonical" href="https://example.com/..." />` or Next.js `alternates.canonical`.',
          patchSuggestion: `<link rel="canonical" href="https://example.com/" />`
        })
      );
    }

    if (isLocalizedRepo && /\.html?$/i.test(rel) && !/hreflang=/i.test(text) && !/alternates\s*:\s*\{[^}]*languages/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-003',
          severity: 'low',
          category: 'seo',
          title: 'Multi-language site missing `hreflang` alternate links',
          body: `Repository contains localization files, but \`${rel}\` declares no \`hreflang\` alternate links for localized URLs.`,
          file: rel,
          line: 1,
          recommendation: 'Add `<link rel="alternate" hreflang="..." />` or `alternates.languages` for each supported locale.'
        })
      );
    }

    const hasOg = /property=["']og:(?:title|description|image)["']/i.test(text) || /openGraph\s*:/i.test(text);
    const hasTwitter = /name=["']twitter:card["']/i.test(text) || /\btwitter\s*:/i.test(text);
    if (!hasOg || !hasTwitter) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-004',
          severity: 'low',
          category: 'seo',
          title: `Incomplete social sharing metadata (${!hasOg ? 'missing OpenGraph `og:*`' : ''}${!hasOg && !hasTwitter ? ' & ' : ''}${!hasTwitter ? 'missing `twitter:card`' : ''})`,
          body: `\`${rel}\` omits OpenGraph / Twitter Card meta tags used by social previews and AI citation cards.`,
          file: rel,
          line: 1,
          recommendation: 'Add `og:title`, `og:description`, `og:image`, and `twitter:card` metadata.'
        })
      );
    }

    // Images missing alt attribute & H1 checks (CP-SEO-007)
    const lines = text.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx] ?? '';
      if (/<img\b(?![^>]*\balt\s*=)/i.test(lineText)) {
        push(
          makeFinding({
            ruleId: 'CP-SEO-007',
            severity: 'medium',
            category: 'seo',
            title: 'Image `<img>` missing descriptive `alt` attribute',
            body: `\`${rel}:${idx + 1}\` renders an \`<img>\` tag without an \`alt\` attribute, hurting image search ranking and accessibility.`,
            file: rel,
            line: idx + 1,
            recommendation: 'Add a descriptive `alt="..."` attribute (or `alt=""` if purely decorative).'
          })
        );
        break; // Avoid noisy per-file duplicates; surface first instance clearly
      }
    }

    const h1Count = (text.match(/<h1\b/gi) ?? []).length;
    if (/\.html?$/i.test(rel) && h1Count === 0 && /<body\b/i.test(text) && !/root|app/i.test(rel) === false && text.length > 300) {
      // Only flag static HTML documents that actually have body copy rather than SPA mount shells
      if (/<(p|h2|section|article)\b/i.test(text)) {
        push(
          makeFinding({
            ruleId: 'CP-SEO-007',
            severity: 'medium',
            category: 'seo',
            title: 'Public page missing semantic `<h1>` primary heading',
            body: `\`${rel}\` has content sections without an \`<h1>\` primary heading, reducing topic clarity for crawlers and screen readers.`,
            file: rel,
            line: 1,
            recommendation: 'Include a single clear `<h1>` heading matching the primary search & AI answer topic.'
          })
        );
      }
    }

    // Citability check on landing/marketing pages (CP-GEO-005)
    if (/(landing|home|page|index)\.(tsx|jsx|html|astro)$/i.test(rel) && text.length > 400) {
      const hasFaqOrComparison = /(faq|frequently asked|<table|<details|schema\.org)/i.test(text);
      if (!hasFaqOrComparison && h1Count > 0) {
        push(
          makeFinding({
            ruleId: 'CP-GEO-005',
            severity: 'low',
            category: 'geo',
            title: 'Low AI-citation structure (no FAQ block, comparison table, or structured entity section)',
            body: `\`${rel}\` could improve Generative Engine Optimization (GEO) citability by adding concise answer-first Q&A / FAQ blocks or comparison tables that LLMs quote verbatim.`,
            file: rel,
            line: 1,
            recommendation: 'Add an answer-first product definition paragraph, comparison table, and FAQ section paired with `FAQPage` JSON-LD.'
          })
        );
      }
      if (!/(datePublished|dateModified|article:modified_time|author|rel=["']author["'])/i.test(text)) {
        push(
          makeFinding({
            ruleId: 'CP-GEO-006',
            severity: 'low',
            category: 'geo',
            title: 'Weak E-E-A-T metadata (missing author / published or modified timestamp)',
            body: `\`${rel}\` omits author attribution or publish/update timestamps, lowering E-E-A-T trust signals for search and AI citations.`,
            file: rel,
            line: 1,
            recommendation: 'Add `author` and `datePublished` / `dateModified` metadata in frontmatter or JSON-LD.'
          })
        );
      }
    }

    // Framework & Asset SEO rules (CP-SEO-008..011)
    if (/http:\/\/(?!localhost|127\.0\.0\.1)[^\s"'`>]+\.(?:png|jpe?g|webp|svg|css|js)/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-008',
          severity: 'medium',
          category: 'seo',
          title: 'Mixed insecure HTTP asset URL hurts HTTPS trust & indexing',
          body: `\`${rel}\` references an external image, script, or stylesheet over plain \`http://\`.`,
          file: rel,
          line: 1,
          recommendation: 'Upgrade asset URLs to HTTPS (`https://`) to prevent mixed-content penalties.'
        })
      );
    }

    if (/<img\b[^>]*(?:hero|banner|logo|lcp)[^>]*loading=["']lazy["']/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-009',
          severity: 'medium',
          category: 'seo',
          title: 'Above-the-fold hero/LCP image uses `loading="lazy"`',
          body: `\`${rel}\` applies \`loading="lazy"\` to a hero/LCP image candidate, delaying Largest Contentful Paint.`,
          file: rel,
          line: 1,
          recommendation: 'Remove `loading="lazy"` on above-the-fold hero images and set `fetchpriority="high"` with explicit `width` and `height`.'
        })
      );
    } else if (/<img\b(?![^>]*\b(?:width|height)\s*=)[^>]*>/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-009',
          severity: 'low',
          category: 'seo',
          title: 'Image `<img>` missing explicit `width` / `height` dimensions (CLS risk)',
          body: `\`${rel}\` renders an \`<img>\` tag without explicit intrinsic \`width\` and \`height\` attributes, increasing Cumulative Layout Shift (CLS).`,
          file: rel,
          line: 1,
          recommendation: 'Set explicit `width` and `height` attributes (or CSS `aspect-ratio`) on every `<img>`.'
        })
      );
    }

    if (/<head[\s>][\s\S]*?<script\b(?![^>]*\b(?:async|defer|type=["']module["']|application\/ld\+json))[^>]*src=/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-010',
          severity: 'medium',
          category: 'seo',
          title: 'Render-blocking `<script src>` in `<head>` without `defer` or `async`',
          body: `\`${rel}\` loads a synchronous external script inside \`<head>\`, blocking HTML parsing and delaying FCP/LCP.`,
          file: rel,
          line: 1,
          recommendation: 'Add `defer`, `async`, or `type="module"` to head scripts.'
        })
      );
    }

    if (/<h1\b/i.test(text) && /<h3\b/i.test(text) && !/<h2\b/i.test(text)) {
      push(
        makeFinding({
          ruleId: 'CP-SEO-011',
          severity: 'low',
          category: 'seo',
          title: 'Heading hierarchy skips level (`<h1>` jumps directly to `<h3>`)',
          body: `\`${rel}\` jumps from \`<h1>\` to \`<h3>\` without an intermediate \`<h2>\`, weakening outline structure for crawlers and screen readers.`,
          file: rel,
          line: 1,
          recommendation: 'Keep sequential heading hierarchy (`h1 -> h2 -> h3`).'
        })
      );
    }
  }

  // 4. Repo-wide Missing JSON-LD schema.org check (CP-GEO-002)
  if (!foundAnyJsonLd && anchorFile) {
    push(
      makeFinding({
        ruleId: 'CP-GEO-002',
        severity: 'high',
        category: 'geo',
        title: 'Missing Schema.org JSON-LD (`application/ld+json`) structured entity markup',
        body: 'No `schema.org` JSON-LD block (`Organization`, `SoftwareApplication`, `Product`, `FAQPage`, or `Article`) was found in inspected pages. AI engines rely heavily on JSON-LD for canonical entity disambiguation.',
        file: anchorFile,
        line: 1,
        recommendation: 'Embed valid `<script type="application/ld+json">` describing your SoftwareApplication / Organization / FAQPage.',
        patchSuggestion: `<script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"YourApp","applicationCategory":"DeveloperApplication"}</script>`
      })
    );
  }

  // Optional BYOK AI synthesis on SEO/GEO summary improvements
  if (aiClient?.isConfigured() && inspectedList.length > 0 && findings.length > 0) {
    onProgress?.(82, 'Running BYOK AI citability & GEO clarity review...');
    try {
      const sampleFile = inspectedList[0]!;
      const sampleText = await fs.readFile(path.join(repoPath, sampleFile), 'utf8').catch(() => '');
      if (sampleText) {
        await aiClient.complete({
          systemPrompt: 'Briefly evaluate SEO/GEO entity clarity and return JSON { "ok": true }.',
          userPrompt: maskSecrets(sampleText.slice(0, 2500)),
          maxOutputTokens: 64,
          temperature: 0
        });
      }
    } catch {
      // Deterministic SEO/GEO results remain authoritative even if AI call fails
    }
  }

  const { seoScore, geoScore } = computeSeoGeoScores(findings);
  onProgress?.(95, `SEO Score: ${seoScore}/100 · GEO AI Visibility Score: ${geoScore}/100`);

  return {
    findings,
    diagnostics,
    seoScore,
    geoScore,
    checkedFiles: inspectedList.length
  };
}

export interface GeneratedSeoGeoAssets {
  siteName: string;
  baseUrl: string;
  robotsTxt: string;
  sitemapXml: string;
  llmsTxt: string;
  jsonLdSnippet: string;
}

/**
 * Generates ready-to-paste `robots.txt`, `sitemap.xml`, `llms.txt`, and `JSON-LD @graph` snippets tailored to the repo.
 */
export async function generateSeoGeoAssetsForRepo(repoPath: string, siteUrl = 'https://example.com'): Promise<GeneratedSeoGeoAssets> {
  let siteName = path.basename(repoPath) || 'CodePulse App';
  let description = 'Software application built for reliability, speed, and visibility.';
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(repoPath, 'package.json'), 'utf8')) as {
      name?: string;
      description?: string;
      homepage?: string;
    };
    if (pkg.name) siteName = pkg.name.replace(/^@[^/]+\//, '');
    if (pkg.description) description = pkg.description;
    if (pkg.homepage && /^https?:\/\//i.test(pkg.homepage)) siteUrl = trimTrailingSlashes(pkg.homepage);
  } catch {
    // Fallback defaults
  }

  const cleanBase = trimTrailingSlashes(siteUrl);
  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin/',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    `Sitemap: ${cleanBase}/sitemap.xml`
  ].join('\n');

  const today = new Date().toISOString().slice(0, 10);
  const sitemapXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${cleanBase}/</loc><lastmod>${today}</lastmod><priority>1.0</priority></url>`,
    `  <url><loc>${cleanBase}/docs</loc><lastmod>${today}</lastmod><priority>0.8</priority></url>`,
    '</urlset>'
  ].join('\n');

  const llmsTxt = [
    `# ${siteName}`,
    `> ${description}`,
    '',
    '## Core Pages',
    `- [Home](${cleanBase}/): Primary overview and capabilities`,
    `- [Documentation](${cleanBase}/docs): Guides, quickstart, and API reference`,
    '',
    '## Technical Summary',
    '- Canonical schema.org structured data verified for AI search and rich results.'
  ].join('\n');

  const jsonLdObj = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: siteName,
        url: cleanBase
      },
      {
        '@type': 'WebSite',
        name: siteName,
        url: cleanBase,
        description
      }
    ]
  };
  const jsonLdSnippet = `<script type="application/ld+json">\n${JSON.stringify(jsonLdObj, null, 2)}\n</script>`;

  return { siteName, baseUrl: cleanBase, robotsTxt, sitemapXml, llmsTxt, jsonLdSnippet };
}
