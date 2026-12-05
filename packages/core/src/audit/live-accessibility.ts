import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  mapSeverityToTier,
  type FindingSeverity,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets } from '../utils/platform.js';

export interface LiveAccessibilityResult {
  url: string;
  reachable: boolean;
  hydratedTitle: string;
  metaDescription: string;
  jsonLdCount: number;
  ssrTextLength: number;
  domNodeCount?: number;
  lcpMs?: number | null;
  clsScore?: number | null;
  brokenInternalLinks?: Array<{ url: string; status: number }>;
  consoleErrors: string[];
  networkErrors: string[];
  axeUsed: boolean;
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
  a11yScore: number;
  liveSeoScore: number;
}

interface PlaywrightMinimal {
  chromium?: {
    launch?: (opts?: Record<string, unknown>) => Promise<{
      newPage: () => Promise<{
        on: (ev: string, fn: (arg: unknown) => void) => void;
        goto: (url: string, opts?: Record<string, unknown>) => Promise<void>;
        evaluate: <T>(fn: () => T | Promise<T>) => Promise<T>;
        close: () => Promise<void>;
      }>;
      close: () => Promise<void>;
    }>;
  };
}

async function resolvePlaywright(): Promise<PlaywrightMinimal | null> {
  const dynamicImport = (name: string) => import(/* @vite-ignore */ name);
  try {
    const mod = (await dynamicImport('playwright')) as unknown as PlaywrightMinimal;
    if (typeof mod?.chromium?.launch === 'function') return mod;
  } catch {
    // try @playwright/test or cwd require fallback
  }
  try {
    const mod = (await dynamicImport('@playwright/test')) as unknown as PlaywrightMinimal;
    if (typeof mod?.chromium?.launch === 'function') return mod;
  } catch {
    // not installed
  }
  try {
    const req = createRequire(path.join(process.cwd(), 'package.json'));
    const pw = req('playwright') as unknown as PlaywrightMinimal;
    if (typeof pw?.chromium?.launch === 'function') return pw;
  } catch {
    // ignore
  }
  return null;
}

function resolveOptionalUserAxeScript(): string | null {
  try {
    const req = createRequire(path.join(process.cwd(), 'package.json'));
    return req.resolve('axe-core');
  } catch {
    return null;
  }
}

function makeLiveHit(input: {
  ruleId: string;
  category: 'accessibility' | 'seo' | 'geo' | 'reliability' | 'performance';
  severity: FindingSeverity;
  url: string;
  title: string;
  body: string;
  rec: string;
  cwe?: string;
}): { finding: ReviewFinding; diag: NormalizedDiagnostic } {
  const id = `live-${crypto.createHash('sha1').update(`${input.ruleId}:${input.url}:${input.title}`).digest('hex').slice(0, 10)}`;
  const finding: ReviewFinding = {
    id,
    severity: input.severity,
    tier: mapSeverityToTier(input.severity),
    confidence: 0.94,
    category: input.category,
    title: maskSecrets(input.title),
    body: maskSecrets(input.body),
    file: input.url,
    line_start: 1,
    line_end: 1,
    source: 'sast',
    rule_id: input.ruleId,
    ...(input.cwe ? { cwe: input.cwe } : {}),
    blast_radius: {
      risk_score: input.severity === 'high' ? 70 : input.severity === 'medium' ? 45 : 22,
      direct_callers: [],
      affected_tests: [],
      impacted_files: [input.url]
    },
    recommendation: input.rec,
    status: 'open'
  };
  const diag: NormalizedDiagnostic = {
    ruleId: input.ruleId,
    tool: 'codepulse-live-audit',
    severity: input.severity,
    category: input.category,
    file: input.url,
    lineStart: 1,
    lineEnd: 1,
    message: maskSecrets(input.title),
    ...(input.cwe ? { cwe: input.cwe } : {}),
    suggestion: input.rec
  };
  return { finding, diag };
}

/**
 * Live headless browser runtime auditor for WCAG 2.1 AA accessibility + hydrated DOM SEO/GEO checks.
 * Uses Playwright when installed (`MIT`/`Apache-2.0`), runs pure-TypeScript WCAG DOM checks cleanly,
 * and optionally leverages user-installed `axe-core` when present in the target workspace without bundling MPL deps.
 */
export async function runLiveRuntimeAccessibilityAndSeoAudit(options: {
  url: string;
  timeoutMs?: number;
}): Promise<LiveAccessibilityResult> {
  const parsedUrl = new URL(options.url);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported live URL protocol "${parsedUrl.protocol}". Only http: and https: are allowed.`);
  }

  const pw = await resolvePlaywright();
  if (!pw?.chromium?.launch) {
    const missing = makeLiveHit({
      ruleId: 'CP-LIVE-PLAYWRIGHT',
      category: 'reliability',
      severity: 'low',
      url: options.url,
      title: 'Playwright browser runtime is not available in this environment',
      body: 'Install Playwright (`npm i -D playwright` and `npx playwright install chromium`) to run live hydrated WCAG 2.1 AA & SEO/GEO browser audits.',
      rec: 'Install Playwright Chromium in devDependencies or run from a Playwright-enabled CI runner.'
    });
    return {
      url: options.url,
      reachable: false,
      hydratedTitle: '',
      metaDescription: '',
      jsonLdCount: 0,
      ssrTextLength: 0,
      consoleErrors: [],
      networkErrors: [],
      axeUsed: false,
      findings: [missing.finding],
      diagnostics: [missing.diag],
      a11yScore: 0,
      liveSeoScore: 0
    };
  }

  const consoleErrors: string[] = [];
  const networkErrors: string[] = [];
  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];
  let axeUsed = false;

  let browser: {
    newPage: () => Promise<{
      on: (ev: string, fn: (arg: unknown) => void) => void;
      goto: (url: string, opts?: Record<string, unknown>) => Promise<void>;
      evaluate: <T>(fn: () => T | Promise<T>) => Promise<T>;
      close: () => Promise<void>;
    }>;
    close: () => Promise<void>;
  } | null = null;
  try {
    browser = await pw.chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.on('console', (msg: unknown) => {
      const m = msg as { type?: () => string; text?: () => string };
      if (m.type?.() === 'error' && m.text) consoleErrors.push(maskSecrets(m.text().slice(0, 240)));
    });
    page.on('requestfailed', (req: unknown) => {
      const r = req as { url?: () => string; failure?: () => { errorText?: string } | null };
      networkErrors.push(`${r.url?.() ?? 'asset'}: ${r.failure?.()?.errorText ?? 'failed'}`);
    });

    await page.goto(options.url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 20_000 });

    const domAudit = await page.evaluate(() => {
      // Runs inside Chromium browser context
      const g = globalThis as unknown as {
        document: {
          title?: string;
          documentElement: { getAttribute: (n: string) => string | null };
          body?: { innerText?: string };
          querySelector: (s: string) => { getAttribute: (n: string) => string | null } | null;
          querySelectorAll: (s: string) => ArrayLike<{
            getAttribute: (n: string) => string | null;
            textContent?: string | null;
            closest: (s: string) => unknown;
          }>;
        };
        CSS?: { escape?: (v: string) => string };
      };
      const doc = g.document;
      const esc = (v: string) => (g.CSS?.escape ? g.CSS.escape(v) : v.replace(/"/g, '\\"'));

      const title = doc.title?.trim() ?? '';
      const metaDesc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ?? '';
      const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() ?? '';
      const lang = doc.documentElement.getAttribute('lang')?.trim() ?? '';
      const h1Count = doc.querySelectorAll('h1').length;
      const jsonLdCount = doc.querySelectorAll('script[type="application/ld+json"]').length;
      const bodyTextLen = (doc.body?.innerText ?? '').trim().length;

      const imgsWithoutAlt = Array.from(doc.querySelectorAll('img')).filter(
        (img) => img.getAttribute('alt') === null && img.getAttribute('aria-hidden') !== 'true'
      ).length;

      const unnamedButtons = Array.from(doc.querySelectorAll('button, [role="button"]')).filter((btn) => {
        const text = (btn.textContent ?? '').trim();
        const aria = (btn.getAttribute('aria-label') ?? btn.getAttribute('title') ?? '').trim();
        return !text && !aria;
      }).length;

      const unlabeledInputs = Array.from(doc.querySelectorAll('input:not([type="hidden"]), select, textarea')).filter((el) => {
        const id = el.getAttribute('id');
        const hasForLabel = id ? Boolean(doc.querySelector(`label[for="${esc(id)}"]`)) : false;
        const wrappedByLabel = Boolean(el.closest('label'));
        const hasAria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
        return !hasForLabel && !wrappedByLabel && !hasAria;
      }).length;

      const hasMainLandmark = Boolean(doc.querySelector('main, [role="main"]'));
      const domNodeCount = doc.querySelectorAll('*').length;
      const internalLinks = Array.from(doc.querySelectorAll('a[href]'))
        .map((a) => String(a.getAttribute('href') || '').trim())
        .filter((h) => h && !h.startsWith('#') && !h.startsWith('mailto:') && !h.startsWith('javascript:'))
        .slice(0, 20);

      let lcpMs: number | null = null;
      let clsScore: number | null = null;
      try {
        const perf = (g as unknown as { performance?: { getEntriesByType?: (t: string) => Array<{ startTime?: number; value?: number; hadRecentInput?: boolean }> } }).performance;
        if (perf?.getEntriesByType) {
          const lcpEntries = perf.getEntriesByType('largest-contentful-paint');
          if (lcpEntries.length > 0) {
            lcpMs = Math.round(Number(lcpEntries[lcpEntries.length - 1]?.startTime ?? 0));
          }
          const shiftEntries = perf.getEntriesByType('layout-shift');
          if (shiftEntries.length > 0) {
            clsScore = Number(
              shiftEntries
                .filter((e) => !e.hadRecentInput)
                .reduce((acc, e) => acc + Number(e.value ?? 0), 0)
                .toFixed(3)
            );
          }
        }
      } catch {
        // Optional PerformanceTimeline
      }

      return {
        title,
        metaDesc,
        canonical,
        lang,
        h1Count,
        jsonLdCount,
        bodyTextLen,
        domNodeCount,
        lcpMs,
        clsScore,
        internalLinks,
        imgsWithoutAlt,
        unnamedButtons,
        unlabeledInputs,
        hasMainLandmark
      };
    });

    // Probe up to 15 same-origin internal links for broken 4xx/5xx targets
    const brokenInternalLinks: Array<{ url: string; status: number }> = [];
    const checkedHrefSet = new Set<string>();
    for (const rawHref of domAudit.internalLinks || []) {
      try {
        const resolved = new URL(rawHref, options.url);
        if (resolved.origin !== parsedUrl.origin || checkedHrefSet.has(resolved.href)) continue;
        checkedHrefSet.add(resolved.href);
        const linkRes = await fetch(resolved.href, { method: 'HEAD', signal: AbortSignal.timeout(2500) });
        if (linkRes.status >= 400) {
          brokenInternalLinks.push({ url: resolved.pathname, status: linkRes.status });
        }
        if (checkedHrefSet.size >= 15) break;
      } catch {
        // Ignore transient timeout during link check
      }
    }

    // Optional user-installed axe-core enhancement (never bundled in CodePulse)
    const userAxePath = resolveOptionalUserAxeScript();
    if (userAxePath) {
      try {
        const axeSource = await fs.readFile(userAxePath, 'utf8');
        const pageAny = page as unknown as { addScriptTag?: (opts: { content: string }) => Promise<void> };
        if (typeof pageAny.addScriptTag === 'function') {
          await pageAny.addScriptTag({ content: axeSource });
          const axeViolations = await page.evaluate(async () => {
            const win = globalThis as unknown as {
              axe?: {
                run: () => Promise<{
                  violations: Array<{ id: string; impact?: string; help: string; description: string; nodes: Array<unknown> }>;
                }>;
              };
            };
            if (!win.axe) return [];
            const res = await win.axe.run();
            return res.violations.slice(0, 12).map((v) => ({
              id: v.id,
              impact: v.impact ?? 'moderate',
              help: v.help,
              description: v.description,
              nodeCount: v.nodes.length
            }));
          });
          axeUsed = true;
          for (const v of axeViolations) {
            const sev: FindingSeverity = v.impact === 'critical' || v.impact === 'serious' ? 'high' : 'medium';
            const hit = makeLiveHit({
              ruleId: `CP-AXE-${v.id}`,
              category: 'accessibility',
              severity: sev,
              url: options.url,
              title: `[WCAG axe] ${v.help} (${v.nodeCount} element${v.nodeCount === 1 ? '' : 's'})`,
              body: v.description,
              rec: 'Fix ARIA roles/labels/contrast to satisfy WCAG 2.1 AA.',
              cwe: 'CWE-252'
            });
            findings.push(hit.finding);
            diagnostics.push(hit.diag);
          }
        }
      } catch {
        // Fallback smoothly to built-in WCAG checks
      }
    }

    const pushCheck = (cond: boolean, item: Parameters<typeof makeLiveHit>[0]) => {
      if (!cond) return;
      const hit = makeLiveHit(item);
      findings.push(hit.finding);
      diagnostics.push(hit.diag);
    };

    pushCheck(!domAudit.lang, {
      ruleId: 'CP-A11Y-LANG',
      category: 'accessibility',
      severity: 'medium',
      url: options.url,
      title: 'Rendered HTML root missing `lang` attribute',
      body: 'Screen readers rely on `<html lang="...">` to select accurate pronunciation rules.',
      rec: 'Set `lang` dynamically (e.g., `<html lang="en">` or `<html lang="ar" dir="rtl">`).'
    });
    pushCheck(domAudit.imgsWithoutAlt > 0, {
      ruleId: 'CP-A11Y-IMG-ALT',
      category: 'accessibility',
      severity: 'high',
      url: options.url,
      title: `${domAudit.imgsWithoutAlt} rendered <img> element(s) missing alt text`,
      body: 'Images without `alt` attributes are inaccessible to screen readers and blind/low-vision users.',
      rec: 'Provide descriptive `alt="..."` attributes or `alt=""` + `aria-hidden="true"` for decorative icons.'
    });
    pushCheck(domAudit.unnamedButtons > 0, {
      ruleId: 'CP-A11Y-BUTTON-NAME',
      category: 'accessibility',
      severity: 'high',
      url: options.url,
      title: `${domAudit.unnamedButtons} interactive button(s) have no accessible label`,
      body: 'Icon-only buttons without text or `aria-label` announce as empty "button" to assistive tech.',
      rec: 'Add concise `aria-label="..."` or visible text content to every button.'
    });
    pushCheck(domAudit.unlabeledInputs > 0, {
      ruleId: 'CP-A11Y-FORM-LABEL',
      category: 'accessibility',
      severity: 'medium',
      url: options.url,
      title: `${domAudit.unlabeledInputs} form input(s) lack associated label or aria-label`,
      body: 'Form fields without programmatic labels hurt WCAG 2.1 A/AA compliance and keyboard navigation.',
      rec: 'Associate `<label for="...">` or `aria-label` with each form field.'
    });
    pushCheck(!domAudit.hasMainLandmark, {
      ruleId: 'CP-A11Y-MAIN-LANDMARK',
      category: 'accessibility',
      severity: 'low',
      url: options.url,
      title: 'Rendered document lacks a `<main>` landmark region',
      body: 'WCAG landmark regions let keyboard/screen-reader users skip directly to primary content.',
      rec: 'Wrap primary view content in a semantic `<main>` element.'
    });
    pushCheck(!domAudit.title || !domAudit.metaDesc, {
      ruleId: 'CP-SEO-LIVE-META',
      category: 'seo',
      severity: 'medium',
      url: options.url,
      title: 'Hydrated page missing <title> or <meta name="description">',
      body: `Post-JS DOM title="${domAudit.title || 'missing'}", description=${domAudit.metaDesc ? 'present' : 'missing'}.`,
      rec: 'Ensure SSR/hydrated HTML outputs unique descriptive <title> and <meta name="description"> tags.'
    });
    pushCheck(domAudit.h1Count !== 1, {
      ruleId: 'CP-SEO-LIVE-H1',
      category: 'seo',
      severity: 'low',
      url: options.url,
      title: `Rendered page has ${domAudit.h1Count} <h1> heading(s) (recommended: 1)`,
      body: 'Search crawlers and AI extractors rely on a single primary <h1> to identify page topic.',
      rec: 'Render exactly one primary `<h1>` per route.'
    });
    pushCheck(domAudit.jsonLdCount === 0, {
      ruleId: 'CP-GEO-LIVE-JSONLD',
      category: 'geo',
      severity: 'medium',
      url: options.url,
      title: 'No rendered JSON-LD structured data detected on live URL',
      body: 'AI answer engines (ChatGPT Search, Perplexity, Gemini) extract entity facts reliably from schema.org JSON-LD.',
      rec: 'Include a valid `<script type="application/ld+json">` schema block.'
    });
    pushCheck(consoleErrors.length > 0 || networkErrors.length > 0, {
      ruleId: 'CP-LIVE-RUNTIME-ERRORS',
      category: 'reliability',
      severity: 'high',
      url: options.url,
      title: `Live runtime emitted ${consoleErrors.length} console error(s) and ${networkErrors.length} failed request(s)`,
      body: [...consoleErrors.slice(0, 3), ...networkErrors.slice(0, 3)].join(' | ') || 'Runtime errors recorded.',
      rec: 'Inspect browser console/network logs and fix broken assets or unhandled frontend exceptions.'
    });

    pushCheck(brokenInternalLinks.length > 0, {
      ruleId: 'CP-SEO-BROKEN-LINK',
      category: 'seo',
      severity: 'high',
      url: options.url,
      title: `${brokenInternalLinks.length} broken internal link(s) returned HTTP >= 400`,
      body: brokenInternalLinks.map((b) => `${b.url} (${b.status})`).join(', '),
      rec: 'Repair or redirect broken internal `<a href>` targets.'
    });
    pushCheck(Boolean(domAudit.lcpMs && domAudit.lcpMs > 2500), {
      ruleId: 'CP-PERF-LIVE-LCP',
      category: 'performance',
      severity: 'medium',
      url: options.url,
      title: `Slow Largest Contentful Paint (LCP ${domAudit.lcpMs}ms > 2500ms)`,
      body: `Measured LCP=${domAudit.lcpMs}ms, DOM nodes=${domAudit.domNodeCount ?? 'n/a'}.`,
      rec: 'Preload hero assets and eliminate render-blocking bundles.'
    });

    const a11yPenalty = findings.filter((f) => f.category === 'accessibility').length * 14;
    const seoPenalty = findings.filter((f) => f.category === 'seo' || f.category === 'geo').length * 16;

    return {
      url: options.url,
      reachable: true,
      hydratedTitle: domAudit.title,
      metaDescription: domAudit.metaDesc,
      jsonLdCount: domAudit.jsonLdCount,
      ssrTextLength: domAudit.bodyTextLen,
      domNodeCount: domAudit.domNodeCount,
      lcpMs: domAudit.lcpMs,
      clsScore: domAudit.clsScore,
      brokenInternalLinks,
      consoleErrors,
      networkErrors,
      axeUsed,
      findings,
      diagnostics,
      a11yScore: Math.max(0, 100 - a11yPenalty),
      liveSeoScore: Math.max(0, 100 - seoPenalty)
    };
  } catch (err) {
    const unavailable = makeLiveHit({
      ruleId: 'CP-LIVE-PLAYWRIGHT',
      category: 'reliability',
      severity: 'low',
      url: options.url,
      title: 'Live browser runtime unavailable or target unreachable',
      body: maskSecrets((err as Error).message || 'Failed to launch Chromium or load target URL.'),
      rec: 'Ensure Playwright Chromium is installed (`npx playwright install chromium`) and the target URL is reachable.'
    });
    return {
      url: options.url,
      reachable: false,
      hydratedTitle: '',
      metaDescription: '',
      jsonLdCount: 0,
      ssrTextLength: 0,
      consoleErrors,
      networkErrors,
      axeUsed: false,
      findings: [unavailable.finding],
      diagnostics: [unavailable.diag],
      a11yScore: 0,
      liveSeoScore: 0
    };
  } finally {
    if (browser) await browser.close();
  }
}
