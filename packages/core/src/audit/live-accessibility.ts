import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { CodePulseDatabase } from '../db/database.js';
import {
  mapSeverityToTier,
  type FindingSeverity,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '../types/review.js';
import { isUnsafeHrefScheme, maskSecrets, stripHtmlTagsLinear } from '../utils/platform.js';
import { auditLiveDomainIntel, type LiveDomainIntelResult } from './web-intel.js';
import { runPassiveDastAndClientLibAudit, type PassiveDastResult } from './passive-dast.js';

export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export interface PageVitalsMetrics {
  viewport: 'desktop' | 'mobile';
  lcpMs: number | null;
  lcpRating: VitalRating;
  lcpElement: string;
  lcpUrl: string;
  clsScore: number | null;
  clsRating: VitalRating;
  inpOrTbtMs: number | null;
  inpRating: VitalRating;
  fcpMs: number | null;
  fcpRating: VitalRating;
  ttfbMs: number | null;
  ttfbRating: VitalRating;
  vitalsScore: number;
  domNodeCount: number;
  maxDomDepth: number;
  renderBlockingCount: number;
  oversizedImagesCount: number;
  payload: {
    totalKb: number;
    jsKb: number;
    cssKb: number;
    imagesKb: number;
    fontsKb: number;
    htmlKb: number;
  };
  compressionHeader: string;
  cacheControlHeader: string;
}

export interface LiveAiBotStatus {
  bot: string;
  status: 'Allowed' | 'Blocked' | 'Default';
}

export interface LiveAccessibilityResult {
  url: string;
  reachable: boolean;
  httpStatus?: number;
  redirectChain?: Array<{ url: string; status: number }>;
  hydratedTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  canonicalStatus?: 'valid' | 'missing' | 'mismatch';
  hreflangs?: Array<{ lang: string; href: string }>;
  headingTree?: Array<{ level: number; text: string }>;
  socialCard?: {
    ogTitle: string;
    ogDescription: string;
    ogImage: string;
    twitterCard: string;
  };
  securityHeaders?: {
    hsts: string;
    csp: string;
    xContentTypeOptions: string;
    xRobotsTag: string;
  };
  robotsTxt?: {
    present: boolean;
    url: string;
    aiBotMatrix: LiveAiBotStatus[];
  };
  sitemap?: {
    present: boolean;
    url: string;
    validXml: boolean;
    urlCount: number;
    sampledPages: Array<{ url: string; status: number; title: string; loadMs: number }>;
  };
  llmsTxt?: {
    present: boolean;
    length: number;
    fullPresent: boolean;
    generatedLlmsTxt: string;
    generatedJsonLd: string;
  };
  jsonLdCount: number;
  jsonLdTypes?: string[];
  ssrTextLength: number;
  hydratedTextLength?: number;
  ssrVsHydratedDeltaPercent?: number;
  eeatScore?: number;
  domNodeCount?: number;
  lcpMs?: number | null;
  clsScore?: number | null;
  desktopVitals?: PageVitalsMetrics;
  mobileVitals?: PageVitalsMetrics;
  vitalsScore?: number;
  geoScore?: number;
  brokenInternalLinks?: Array<{ url: string; status: number }>;
  consoleErrors: string[];
  networkErrors: string[];
  axeUsed: boolean;
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
  a11yScore: number;
  liveSeoScore: number;
  domainIntel?: LiveDomainIntelResult;
  passiveDast?: PassiveDastResult;
}

interface PlaywrightPageMinimal {
  on: (ev: string, fn: (arg: unknown) => void) => void;
  setViewportSize?: (size: { width: number; height: number }) => Promise<void>;
  goto: (url: string, opts?: Record<string, unknown>) => Promise<{ status?: () => number; headers?: () => Record<string, string> } | null>;
  waitForLoadState?: (state?: string, opts?: { timeout?: number }) => Promise<void>;
  evaluate: <T>(fn: () => T | Promise<T>) => Promise<T>;
  addScriptTag?: (opts: { content: string }) => Promise<void>;
  close: () => Promise<void>;
}

interface PlaywrightBrowserMinimal {
  newContext?: (opts?: Record<string, unknown>) => Promise<{
    newPage: () => Promise<PlaywrightPageMinimal>;
    close: () => Promise<void>;
  }>;
  newPage: () => Promise<PlaywrightPageMinimal>;
  close: () => Promise<void>;
}

interface PlaywrightMinimal {
  chromium?: {
    launch?: (opts?: Record<string, unknown>) => Promise<PlaywrightBrowserMinimal>;
  };
}

const LIVE_AI_BOTS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'PerplexityBot',
  'Google-Extended',
  'CCBot',
  'Applebot-Extended'
];

/**
 * Strictly validates URLs for Live Audit + Page Vitals (`http`/`https` only; blocks cloud metadata SSRF IPs).
 * Explicitly permits `localhost` / `127.0.0.1` for local dev server verification.
 */
export function validateSafeLiveAuditUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid website URL. Provide a full http:// or https:// URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported live URL protocol "${parsed.protocol}". Only http: and https: are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL credentials (user:pass@) are blocked for security.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.azure.internal' ||
    host === '100.100.100.200' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host.startsWith('fe80:')
  ) {
    throw new Error(`Blocked internal/cloud metadata host "${host}" for SSRF safety.`);
  }
  return parsed;
}

function rateMetric(val: number | null, goodMax: number, needsMax: number): VitalRating {
  if (val === null || !Number.isFinite(val)) return 'good';
  if (val <= goodMax) return 'good';
  if (val <= needsMax) return 'needs-improvement';
  return 'poor';
}

function computeVitalsScore(m: {
  lcpMs: number | null;
  clsScore: number | null;
  inpOrTbtMs: number | null;
  fcpMs: number | null;
  ttfbMs: number | null;
}): number {
  let score = 100;
  if (m.lcpMs !== null) {
    if (m.lcpMs > 4000) score -= 30;
    else if (m.lcpMs > 2500) score -= 14;
  }
  if (m.clsScore !== null) {
    if (m.clsScore > 0.25) score -= 24;
    else if (m.clsScore > 0.1) score -= 10;
  }
  if (m.inpOrTbtMs !== null) {
    if (m.inpOrTbtMs > 500) score -= 22;
    else if (m.inpOrTbtMs > 200) score -= 10;
  }
  if (m.fcpMs !== null && m.fcpMs > 3000) score -= 12;
  else if (m.fcpMs !== null && m.fcpMs > 1800) score -= 5;
  if (m.ttfbMs !== null && m.ttfbMs > 1800) score -= 12;
  else if (m.ttfbMs !== null && m.ttfbMs > 800) score -= 5;
  return Math.max(0, Math.min(100, score));
}

function parseAiBotMatrix(robotsText: string): LiveAiBotStatus[] {
  const blocks: Array<{ agent: string; disallowAll: boolean; allowRoot: boolean }> = [];
  let activeAgent = '';
  let disallowAll = false;
  let allowRoot = false;
  const flush = () => {
    if (activeAgent) blocks.push({ agent: activeAgent, disallowAll, allowRoot });
    disallowAll = false;
    allowRoot = false;
  };
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split('#')[0]?.trim() || '';
    if (!line) continue;
    const ua = /^User-agent:\s*(.+)$/i.exec(line);
    if (ua?.[1]) {
      flush();
      activeAgent = ua[1].trim();
      continue;
    }
    if (/^Disallow:\s*\/\s*$/i.test(line)) disallowAll = true;
    if (/^Allow:\s*\/\s*$/i.test(line)) allowRoot = true;
  }
  flush();

  const wildcard = blocks.find((b) => b.agent === '*');
  return LIVE_AI_BOTS.map((bot) => {
    const specific = blocks.find((b) => b.agent.toLowerCase() === bot.toLowerCase());
    if (specific) {
      return { bot, status: specific.disallowAll && !specific.allowRoot ? 'Blocked' : 'Allowed' };
    }
    if (wildcard?.disallowAll && !wildcard.allowRoot) {
      return { bot, status: 'Blocked' };
    }
    return { bot, status: robotsText ? 'Default' : 'Default' };
  });
}

function stripHtmlToPlainText(html: string): string {
  return stripHtmlTagsLinear(html);
}

function parseRawHtmlFallback(rawHtml: string, pageUrl: string) {
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml)?.[1] || '').replace(/\s+/g, ' ').trim();
  const getMeta = (attr: 'name' | 'property', val: string): string => {
    const re = new RegExp(`<meta[^>]+${attr}=["']${val}["'][^>]*content=["']([^"']*)["']`, 'i');
    const reRev = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*${attr}=["']${val}["']`, 'i');
    return (re.exec(rawHtml)?.[1] || reRev.exec(rawHtml)?.[1] || '').trim();
  };
  const metaDesc = getMeta('name', 'description');
  const canonical =
    (/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']*)["']/i.exec(rawHtml)?.[1] || '').trim();
  const lang = (/<html[^>]+lang=["']([^"']+)["']/i.exec(rawHtml)?.[1] || '').trim();
  const h1Count = (rawHtml.match(/<h1\b/gi) || []).length;
  const headingTree = Array.from(rawHtml.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi))
    .slice(0, 20)
    .map((m) => ({
      level: Number(m[1] || 1),
      text: stripHtmlToPlainText(m[2] || '').slice(0, 80)
    }));
  const hreflangs = Array.from(
    rawHtml.matchAll(/<link[^>]+rel=["']alternate["'][^>]*hreflang=["']([^"']+)["'][^>]*href=["']([^"']+)["']/gi)
  ).map((m) => ({ lang: m[1] || '', href: m[2] || '' }));

  const ldScripts = Array.from(
    rawHtml.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  );
  const jsonLdTypes: string[] = [];
  for (const s of ldScripts) {
    try {
      const parsed = JSON.parse((s[1] || '').trim()) as { '@type'?: string; '@graph'?: Array<{ '@type'?: string }> };
      if (parsed['@type']) jsonLdTypes.push(parsed['@type']);
      if (Array.isArray(parsed['@graph'])) {
        for (const item of parsed['@graph']) {
          if (item['@type']) jsonLdTypes.push(item['@type']);
        }
      }
    } catch {
      // ignore invalid ld+json
    }
  }
  const internalLinks = Array.from(rawHtml.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi))
    .map((m) => m[1] || '')
    .filter((h) => Boolean(h) && !h.startsWith('mailto:') && !isUnsafeHrefScheme(h))
    .slice(0, 15);
  const imgsWithoutAlt = Array.from(rawHtml.matchAll(/<img\b([^>]*)>/gi)).filter(
    (m) => !/\balt\s*=/i.test(m[1] || '') && !/aria-hidden=["']true["']/i.test(m[1] || '')
  ).length;
  const unnamedButtons = Array.from(rawHtml.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)).filter((m) => {
    const attrs = m[1] || '';
    const inner = stripHtmlToPlainText(m[2] || '');
    const hasAria = /\b(?:aria-label|title)\s*=\s*["'][^"']+["']/i.test(attrs);
    return !inner && !hasAria;
  }).length;
  const bodyTextLen = stripHtmlToPlainText(rawHtml).length;
  return {
    title,
    metaDesc,
    canonical,
    lang,
    h1Count,
    headingTree,
    hreflangs,
    jsonLdCount: ldScripts.length,
    jsonLdTypes,
    bodyTextLen,
    domNodeCount: (rawHtml.match(/<[a-zA-Z][a-zA-Z0-9-]*/g) || []).length,
    imgsWithoutAlt,
    unnamedButtons,
    unlabeledInputs: 0,
    hasMainLandmark: /<main\b|role=["']main["']/i.test(rawHtml),
    socialCard: {
      ogTitle: getMeta('property', 'og:title') || title,
      ogDescription: getMeta('property', 'og:description') || metaDesc,
      ogImage: getMeta('property', 'og:image'),
      twitterCard: getMeta('name', 'twitter:card')
    },
    internalLinks,
    url: pageUrl
  };
}

async function resolvePlaywright(): Promise<PlaywrightMinimal | null> {
  const dynamicImport = (name: string) => import(/* @vite-ignore */ name);
  try {
    const mod = (await dynamicImport('playwright')) as unknown as PlaywrightMinimal;
    if (typeof mod?.chromium?.launch === 'function') return mod;
  } catch {
    // fallback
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
 * Dual-Engine Live Website URL, Technical SEO, GEO AI Visibility & Core Web Vitals (Desktop + Mobile) Auditor.
 */
export async function runLiveRuntimeAccessibilityAndSeoAudit(options: {
  url: string;
  timeoutMs?: number;
  crawlSitemap?: boolean;
  runW3cValidator?: boolean;
  passiveDast?: boolean;
  db?: CodePulseDatabase;
  airGapMode?: boolean;
}): Promise<LiveAccessibilityResult> {
  const parsedUrl = validateSafeLiveAuditUrl(options.url);
  const timeoutMs = options.timeoutMs ?? 20_000;

  const consoleErrors: string[] = [];
  const networkErrors: string[] = [];
  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];
  let axeUsed = false;

  const pushCheck = (cond: boolean, item: Parameters<typeof makeLiveHit>[0]) => {
    if (!cond) return;
    const hit = makeLiveHit(item);
    findings.push(hit.finding);
    diagnostics.push(hit.diag);
  };

  // 1. Raw HTTP SSR + Headers + Redirects probe
  const redirectChain: Array<{ url: string; status: number }> = [];
  let httpStatus = 200;
  let rawHtml = '';
  let headerMap: Record<string, string> = {};
  let setCookies: string[] = [];
  let rawTtfbMs: number | null = null;
  let reachable = false;
  try {
    const t0 = Date.now();
    const res = await fetch(parsedUrl.href, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(Math.min(12_000, timeoutMs))
    });
    rawTtfbMs = Date.now() - t0;
    httpStatus = res.status;
    reachable = res.status > 0 && res.status < 600;
    if (res.url && res.url !== parsedUrl.href) {
      validateSafeLiveAuditUrl(res.url);
      redirectChain.push({ url: parsedUrl.href, status: 301 }, { url: res.url, status: res.status });
    }
    res.headers.forEach((v, k) => {
      headerMap[k.toLowerCase()] = v;
    });
    setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    rawHtml = await res.text();
  } catch (err) {
    networkErrors.push((err as Error).message);
  }

  const ssrParsed = parseRawHtmlFallback(rawHtml, parsedUrl.href);
  const ssrHtmlTextLength = ssrParsed.bodyTextLen;

  // 2. Parallel /robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt live probes
  const origin = parsedUrl.origin;
  const fetchOptionalText = async (rel: string): Promise<{ ok: boolean; text: string }> => {
    try {
      const r = await fetch(`${origin}${rel}`, { signal: AbortSignal.timeout(4500) });
      if (!r.ok) return { ok: false, text: '' };
      return { ok: true, text: await r.text() };
    } catch {
      return { ok: false, text: '' };
    }
  };
  const [robotsRes, sitemapRes, llmsRes, llmsFullRes] = await Promise.all([
    fetchOptionalText('/robots.txt'),
    fetchOptionalText('/sitemap.xml'),
    fetchOptionalText('/llms.txt'),
    fetchOptionalText('/llms-full.txt')
  ]);

  const aiBotMatrix = parseAiBotMatrix(robotsRes.text);
  const sitemapLocMatches = Array.from(sitemapRes.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1] || '');
  const validSitemapXml =
    sitemapRes.ok && (/<urlset\b/i.test(sitemapRes.text) || /<sitemapindex\b/i.test(sitemapRes.text));

  const sampledPages: Array<{ url: string; status: number; title: string; loadMs: number }> = [];
  if (options.crawlSitemap && sitemapLocMatches.length > 0) {
    for (const loc of sitemapLocMatches.slice(0, 5)) {
      try {
        const subUrl = validateSafeLiveAuditUrl(loc);
        if (subUrl.origin !== origin) continue;
        const tStart = Date.now();
        const r = await fetch(subUrl.href, { signal: AbortSignal.timeout(4500) });
        const html = r.ok ? await r.text() : '';
        const t = (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] || '').trim();
        sampledPages.push({ url: subUrl.pathname || '/', status: r.status, title: t || '(no title)', loadMs: Date.now() - tStart });
      } catch {
        sampledPages.push({ url: loc, status: 0, title: 'Timeout / Error', loadMs: 0 });
      }
    }
  }

  // 3. Headless Playwright Dual Emulation (Desktop 1440x900 + Mobile 390x844) + Core Web Vitals
  let desktopVitals: PageVitalsMetrics | undefined;
  let mobileVitals: PageVitalsMetrics | undefined;
  let domAudit = ssrParsed;

  const collectViewportMetrics = async (
    page: PlaywrightPageMinimal,
    viewport: 'desktop' | 'mobile',
    compHdr: string,
    ccHdr: string
  ) => {
    const t0 = Date.now();
    await page.goto(parsedUrl.href, { waitUntil: 'load', timeout: timeoutMs });
    await page.waitForLoadState?.('networkidle', { timeout: 1500 }).catch(() => undefined);
    const navElapsed = Date.now() - t0;

    return page.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          title?: string;
          documentElement: { getAttribute: (n: string) => string | null };
          body?: { innerText?: string };
          querySelector: (s: string) => { getAttribute: (n: string) => string | null } | null;
          querySelectorAll: (s: string) => ArrayLike<{
            tagName?: string;
            getAttribute: (n: string) => string | null;
            textContent?: string | null;
            closest: (s: string) => unknown;
            naturalWidth?: number;
            clientWidth?: number;
            parentElement?: unknown;
          }>;
        };
        CSS?: { escape?: (v: string) => string };
        performance?: {
          getEntriesByType?: (t: string) => Array<{
            name?: string;
            startTime?: number;
            duration?: number;
            responseStart?: number;
            requestStart?: number;
            value?: number;
            hadRecentInput?: boolean;
            initiatorType?: string;
            transferSize?: number;
            element?: { tagName?: string; id?: string; src?: string };
            url?: string;
          }>;
        };
      };
      const doc = g.document;
      const esc = (v: string) => (g.CSS?.escape ? g.CSS.escape(v) : v.replace(/\\/g, '\\\\').replace(/"/g, '\\"'));

      const title = doc.title?.trim() ?? '';
      const metaDesc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ?? '';
      const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() ?? '';
      const lang = doc.documentElement.getAttribute('lang')?.trim() ?? '';
      const h1Count = doc.querySelectorAll('h1').length;
      const jsonLdEls = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
      const jsonLdTypes: string[] = [];
      for (const el of jsonLdEls) {
        try {
          const obj = JSON.parse((el.textContent || '').trim()) as { '@type'?: string; '@graph'?: Array<{ '@type'?: string }> };
          if (obj['@type']) jsonLdTypes.push(obj['@type']);
          if (Array.isArray(obj['@graph'])) {
            for (const x of obj['@graph']) if (x['@type']) jsonLdTypes.push(x['@type']);
          }
        } catch {
          // ignore
        }
      }
      const headingTree = Array.from(doc.querySelectorAll('h1,h2,h3,h4'))
        .slice(0, 20)
        .map((h) => ({
          level: Number(String(h.tagName || 'H1').replace(/\D/g, '') || 1),
          text: String(h.textContent || '').trim().slice(0, 80)
        }));
      const hreflangs = Array.from(doc.querySelectorAll('link[rel="alternate"][hreflang]')).map((el) => ({
        lang: String(el.getAttribute('hreflang') || ''),
        href: String(el.getAttribute('href') || '')
      }));
      const bodyTextLen = (doc.body?.innerText ?? '').trim().length;
      const imgs = Array.from(doc.querySelectorAll('img'));
      const imgsWithoutAlt = imgs.filter(
        (img) => img.getAttribute('alt') === null && img.getAttribute('aria-hidden') !== 'true'
      ).length;
      const oversizedImagesCount = imgs.filter(
        (img) => (img.naturalWidth || 0) > 0 && (img.clientWidth || 0) > 0 && (img.naturalWidth || 0) > (img.clientWidth || 1) * 2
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
      const renderBlockingCount =
        doc.querySelectorAll('head script:not([async]):not([defer]):not([type="module"]):not([type="application/ld+json"])').length +
        doc.querySelectorAll('head link[rel="stylesheet"]:not([media="print"])').length;
      const internalLinks = Array.from(doc.querySelectorAll('a[href]'))
        .map((a) => String(a.getAttribute('href') || '').trim())
        .filter((h) => {
          if (!h || h.startsWith('#') || h.startsWith('mailto:')) return false;
          const lower = h.toLowerCase();
          return !lower.startsWith('javascript:') && !lower.startsWith('data:') && !lower.startsWith('vbscript:');
        })
        .slice(0, 20);

      let maxDomDepth = 0;
      const allEls = Array.from(doc.querySelectorAll('*')).slice(0, 400);
      for (const el of allEls) {
        let d = 0;
        let cur: { parentElement?: unknown } | undefined = el;
        while (cur?.parentElement && d < 40) {
          d++;
          cur = cur.parentElement as { parentElement?: unknown };
        }
        if (d > maxDomDepth) maxDomDepth = d;
      }

      let lcpMs: number | null = null;
      let lcpElement = '';
      let lcpUrl = '';
      let clsScore: number | null = 0;
      let fcpMs: number | null = null;
      let ttfbMs: number | null = null;
      let inpOrTbtMs: number | null = 0;
      let jsBytes = 0;
      let cssBytes = 0;
      let imgBytes = 0;
      let fontBytes = 0;
      let htmlBytes = 0;

      const perf = g.performance;
      if (perf?.getEntriesByType) {
        const lcpEntries = perf.getEntriesByType('largest-contentful-paint');
        if (lcpEntries.length > 0) {
          const lastLcp = lcpEntries[lcpEntries.length - 1]!;
          lcpMs = Math.round(Number(lastLcp.startTime ?? 0));
          lcpElement = lastLcp.element?.tagName ? `${lastLcp.element.tagName}${lastLcp.element.id ? `#${lastLcp.element.id}` : ''}` : '';
          lcpUrl = String(lastLcp.url || lastLcp.element?.src || '');
        }
        const shiftEntries = perf.getEntriesByType('layout-shift');
        clsScore = Number(
          shiftEntries
            .filter((e) => !e.hadRecentInput)
            .reduce((acc, e) => acc + Number(e.value ?? 0), 0)
            .toFixed(3)
        );
        const paints = perf.getEntriesByType('paint');
        const fcp = paints.find((p) => p.name === 'first-contentful-paint');
        if (fcp) fcpMs = Math.round(Number(fcp.startTime ?? 0));
        const navs = perf.getEntriesByType('navigation');
        if (navs[0]) {
          const n = navs[0];
          ttfbMs = Math.max(0, Math.round(Number((n.responseStart ?? 0) - (n.requestStart ?? 0))));
          htmlBytes = Number(n.transferSize ?? 0);
        }
        const longTasks = perf.getEntriesByType('longtask');
        inpOrTbtMs = Math.round(
          longTasks.reduce((sum, lt) => sum + Math.max(0, Number(lt.duration ?? 0) - 50), 0)
        );
        for (const r of perf.getEntriesByType('resource')) {
          const sz = Number(r.transferSize ?? 0);
          const nm = String(r.name || '').toLowerCase();
          if (r.initiatorType === 'script' || /\.m?js(\?|$)/.test(nm)) jsBytes += sz;
          else if (r.initiatorType === 'css' || r.initiatorType === 'link' || /\.css(\?|$)/.test(nm)) cssBytes += sz;
          else if (r.initiatorType === 'img' || /\.(png|jpe?g|webp|avif|gif|svg)(\?|$)/.test(nm)) imgBytes += sz;
          else if (/\.woff2?|ttf|otf(\?|$)/.test(nm)) fontBytes += sz;
        }
      }

      const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || title;
      const ogDesc = doc.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || metaDesc;
      const ogImg = doc.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim() || '';
      const twCard = doc.querySelector('meta[name="twitter:card"]')?.getAttribute('content')?.trim() || '';

      return {
        title,
        metaDesc,
        canonical,
        lang,
        h1Count,
        headingTree,
        hreflangs,
        jsonLdCount: jsonLdEls.length,
        jsonLdTypes,
        bodyTextLen,
        domNodeCount,
        maxDomDepth,
        renderBlockingCount,
        oversizedImagesCount,
        lcpMs,
        lcpElement,
        lcpUrl,
        clsScore,
        inpOrTbtMs,
        fcpMs,
        ttfbMs,
        payload: {
          totalKb: Math.round((htmlBytes + jsBytes + cssBytes + imgBytes + fontBytes) / 1024),
          jsKb: Math.round(jsBytes / 1024),
          cssKb: Math.round(cssBytes / 1024),
          imagesKb: Math.round(imgBytes / 1024),
          fontsKb: Math.round(fontBytes / 1024),
          htmlKb: Math.round(htmlBytes / 1024)
        },
        socialCard: { ogTitle, ogDescription: ogDesc, ogImage: ogImg, twitterCard: twCard },
        internalLinks,
        imgsWithoutAlt,
        unnamedButtons,
        unlabeledInputs,
        hasMainLandmark
      };
    }).then((d) => ({
      dom: d,
      vitals: {
        viewport,
        lcpMs: d.lcpMs ?? navElapsed,
        lcpRating: rateMetric(d.lcpMs ?? navElapsed, 2500, 4000),
        lcpElement: d.lcpElement,
        lcpUrl: d.lcpUrl,
        clsScore: d.clsScore ?? 0,
        clsRating: rateMetric(d.clsScore ?? 0, 0.1, 0.25),
        inpOrTbtMs: d.inpOrTbtMs ?? 0,
        inpRating: rateMetric(d.inpOrTbtMs ?? 0, 200, 500),
        fcpMs: d.fcpMs ?? Math.round(navElapsed * 0.6),
        fcpRating: rateMetric(d.fcpMs ?? Math.round(navElapsed * 0.6), 1800, 3000),
        ttfbMs: d.ttfbMs ?? rawTtfbMs,
        ttfbRating: rateMetric(d.ttfbMs ?? rawTtfbMs, 800, 1800),
        vitalsScore: computeVitalsScore({
          lcpMs: d.lcpMs ?? navElapsed,
          clsScore: d.clsScore ?? 0,
          inpOrTbtMs: d.inpOrTbtMs ?? 0,
          fcpMs: d.fcpMs ?? Math.round(navElapsed * 0.6),
          ttfbMs: d.ttfbMs ?? rawTtfbMs
        }),
        domNodeCount: d.domNodeCount,
        maxDomDepth: d.maxDomDepth,
        renderBlockingCount: d.renderBlockingCount,
        oversizedImagesCount: d.oversizedImagesCount,
        payload: d.payload,
        compressionHeader: compHdr || 'none',
        cacheControlHeader: ccHdr || 'not-set'
      } satisfies PageVitalsMetrics
    }));
  };

  const pw = await resolvePlaywright();
  const compHdr = headerMap['content-encoding'] || '';
  const ccHdr = headerMap['cache-control'] || '';
  const htmlKb = Math.round(Buffer.byteLength(rawHtml, 'utf8') / 1024);

  const makeHttpVitals = (vp: 'desktop' | 'mobile'): PageVitalsMetrics => {
    const estTtfb = rawTtfbMs ?? 120;
    const mult = vp === 'mobile' ? 1.35 : 1;
    const estLcp = Math.round(estTtfb * 1.8 * mult);
    return {
      viewport: vp,
      lcpMs: estLcp,
      lcpRating: rateMetric(estLcp, 2500, 4000),
      lcpElement: '',
      lcpUrl: '',
      clsScore: 0,
      clsRating: 'good',
      inpOrTbtMs: 0,
      inpRating: 'good',
      fcpMs: Math.round(estTtfb * 1.2 * mult),
      fcpRating: rateMetric(Math.round(estTtfb * 1.2 * mult), 1800, 3000),
      ttfbMs: estTtfb,
      ttfbRating: rateMetric(estTtfb, 800, 1800),
      vitalsScore: computeVitalsScore({ lcpMs: estLcp, clsScore: 0, inpOrTbtMs: 0, fcpMs: estTtfb, ttfbMs: estTtfb }),
      domNodeCount: domAudit.domNodeCount,
      maxDomDepth: 8,
      renderBlockingCount: 0,
      oversizedImagesCount: 0,
      payload: { totalKb: htmlKb, jsKb: 0, cssKb: 0, imagesKb: 0, fontsKb: 0, htmlKb },
      compressionHeader: compHdr || 'none',
      cacheControlHeader: ccHdr || 'not-set'
    };
  };

  if (pw?.chromium?.launch) {
    let browser: PlaywrightBrowserMinimal | null = null;
    try {
      browser = await pw.chromium.launch({ headless: true });
      const desktopPage = await browser.newPage();
      const mobilePage = await browser.newPage();
      desktopPage.on('console', (msg: unknown) => {
        const m = msg as { type?: () => string; text?: () => string };
        if (m.type?.() === 'error' && m.text) consoleErrors.push(maskSecrets(m.text().slice(0, 240)));
      });
      desktopPage.on('requestfailed', (req: unknown) => {
        const r = req as { url?: () => string; failure?: () => { errorText?: string } | null };
        networkErrors.push(`${r.url?.() ?? 'asset'}: ${r.failure?.()?.errorText ?? 'failed'}`);
      });
      await Promise.all([
        desktopPage.setViewportSize?.({ width: 1440, height: 900 }),
        mobilePage.setViewportSize?.({ width: 390, height: 844 })
      ]);
      const [dRes, mRes] = await Promise.all([
        collectViewportMetrics(desktopPage, 'desktop', compHdr, ccHdr),
        collectViewportMetrics(mobilePage, 'mobile', compHdr, ccHdr)
      ]);
      desktopVitals = dRes.vitals;
      mobileVitals = mRes.vitals;
      domAudit = { ...dRes.dom, url: parsedUrl.href };
      reachable = true;
      await mobilePage.close();

      // Optional user-installed axe-core enhancement
      const userAxePath = resolveOptionalUserAxeScript();
      if (userAxePath && typeof desktopPage.addScriptTag === 'function') {
        try {
          const axeSource = await fs.readFile(userAxePath, 'utf8');
          await desktopPage.addScriptTag({ content: axeSource });
          const axeViolations = await desktopPage.evaluate(async () => {
            const win = globalThis as unknown as {
              axe?: {
                run: () => Promise<{ violations: Array<{ id: string; impact?: string; help: string; description: string; nodes: unknown[] }> }>;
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
        } catch {
          // Graceful fallback
        }
      }
      await desktopPage.close();
    } catch (err) {
      networkErrors.push((err as Error).message);
    } finally {
      await browser?.close().catch(() => undefined);
    }
  }
  if (!desktopVitals) desktopVitals = makeHttpVitals('desktop');
  if (!mobileVitals) mobileVitals = makeHttpVitals('mobile');

  // 4. Probe up to 15 same-origin internal links cleanly
  const brokenInternalLinks: Array<{ url: string; status: number }> = [];
  const checkedHrefSet = new Set<string>();
  for (const rawHref of domAudit.internalLinks || []) {
    try {
      const resolved = validateSafeLiveAuditUrl(new URL(rawHref, parsedUrl.href).href);
      if (resolved.origin !== origin || checkedHrefSet.has(resolved.href)) continue;
      checkedHrefSet.add(resolved.href);
      const linkRes = await fetch(resolved.href, { method: 'HEAD', signal: AbortSignal.timeout(2500) });
      if (linkRes.status >= 400) {
        brokenInternalLinks.push({ url: resolved.pathname, status: linkRes.status });
      }
      if (checkedHrefSet.size >= 15) break;
    } catch {
      // Ignore link timeout
    }
  }

  // 5. Evaluate runtime checks
  const hydratedTextLength = domAudit.bodyTextLen;
  const ssrVsHydratedDeltaPercent =
    hydratedTextLength > 0 ? Math.max(0, Math.round(((hydratedTextLength - ssrHtmlTextLength) / hydratedTextLength) * 100)) : 0;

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
    body: 'Images without `alt` attributes are inaccessible to screen readers and image crawlers.',
    rec: 'Provide descriptive `alt="..."` attributes on every non-decorative `<img>`.'
  });
  pushCheck(domAudit.unnamedButtons > 0, {
    ruleId: 'CP-A11Y-BUTTON-NAME',
    category: 'accessibility',
    severity: 'high',
    url: options.url,
    title: `${domAudit.unnamedButtons} interactive button(s) lack accessible label`,
    body: 'Icon-only buttons without text or `aria-label` fail WCAG 2.1 A/AA.',
    rec: 'Add concise `aria-label="..."` or text content.'
  });
  pushCheck(domAudit.unlabeledInputs > 0, {
    ruleId: 'CP-A11Y-FORM-LABEL',
    category: 'accessibility',
    severity: 'medium',
    url: options.url,
    title: `${domAudit.unlabeledInputs} form input(s) lack label or aria-label`,
    body: 'Unlabeled form controls reduce screen-reader usability.',
    rec: 'Associate `<label for="...">` or `aria-label` with each form field.'
  });
  pushCheck(!domAudit.hasMainLandmark, {
    ruleId: 'CP-A11Y-MAIN-LANDMARK',
    category: 'accessibility',
    severity: 'low',
    url: options.url,
    title: 'Rendered document lacks a `<main>` landmark region',
    body: 'Landmark regions allow keyboard and screen-reader skip navigation.',
    rec: 'Wrap primary content inside `<main>`.'
  });
  pushCheck(!domAudit.title || !domAudit.metaDesc, {
    ruleId: 'CP-SEO-LIVE-META',
    category: 'seo',
    severity: 'medium',
    url: options.url,
    title: 'Page missing <title> or <meta name="description">',
    body: `Title="${domAudit.title || 'missing'}", description=${domAudit.metaDesc ? 'present' : 'missing'}.`,
    rec: 'Render unique descriptive `<title>` (50-60 chars) and `<meta name="description">` (120-158 chars).'
  });
  pushCheck(domAudit.h1Count !== 1, {
    ruleId: 'CP-SEO-LIVE-H1',
    category: 'seo',
    severity: 'low',
    url: options.url,
    title: `Rendered page has ${domAudit.h1Count} <h1> heading(s) (recommended: 1)`,
    body: 'Crawlers expect a single primary `<h1>` identifying the page topic.',
    rec: 'Render exactly one primary `<h1>` per route.'
  });
  pushCheck(!robotsRes.ok, {
    ruleId: 'CP-SEO-LIVE-ROBOTS',
    category: 'seo',
    severity: 'medium',
    url: options.url,
    title: 'Missing live `/robots.txt` on website origin',
    body: `GET ${origin}/robots.txt did not return HTTP 200.`,
    rec: 'Serve `/robots.txt` with explicit Allow/Disallow & Sitemap directives.'
  });
  pushCheck(!validSitemapXml, {
    ruleId: 'CP-SEO-LIVE-SITEMAP',
    category: 'seo',
    severity: 'medium',
    url: options.url,
    title: 'Missing or invalid XML `/sitemap.xml`',
    body: `GET ${origin}/sitemap.xml was not valid sitemap XML.`,
    rec: 'Serve a valid XML sitemap listing canonical URLs.'
  });
  pushCheck(!llmsRes.ok, {
    ruleId: 'CP-GEO-LIVE-LLMS',
    category: 'geo',
    severity: 'medium',
    url: options.url,
    title: 'Missing `/llms.txt` AI discovery file on live site',
    body: `GET ${origin}/llms.txt was not found; AI answer engines rely on \`/llms.txt\` for authoritative product facts.`,
    rec: 'Serve `/llms.txt` at site root.'
  });
  pushCheck(domAudit.jsonLdCount === 0, {
    ruleId: 'CP-GEO-LIVE-JSONLD',
    category: 'geo',
    severity: 'medium',
    url: options.url,
    title: 'No Schema.org JSON-LD structured data detected on live URL',
    body: 'Structured entity markup improves AI search citation fidelity and rich snippets.',
    rec: 'Embed a valid `<script type="application/ld+json">` graph.'
  });
  pushCheck(ssrVsHydratedDeltaPercent >= 65 && hydratedTextLength > 200, {
    ruleId: 'CP-GEO-LIVE-CSR-DELTA',
    category: 'geo',
    severity: 'high',
    url: options.url,
    title: `High CSR-only content delta (${ssrVsHydratedDeltaPercent}% invisible without JS)`,
    body: `Raw SSR HTML contained ${ssrHtmlTextLength} chars vs ${hydratedTextLength} chars post-JS hydration. Non-JS AI bots miss ${ssrVsHydratedDeltaPercent}% of content.`,
    rec: 'Pre-render core headings, copy, and JSON-LD in SSR HTML.'
  });
  pushCheck(brokenInternalLinks.length > 0, {
    ruleId: 'CP-SEO-BROKEN-LINK',
    category: 'seo',
    severity: 'high',
    url: options.url,
    title: `${brokenInternalLinks.length} broken internal link(s) returned HTTP >= 400`,
    body: brokenInternalLinks.map((b) => `${b.url} (${b.status})`).join(', '),
    rec: 'Repair or redirect broken `<a href>` destinations.'
  });
  pushCheck(Boolean(desktopVitals?.lcpMs && desktopVitals.lcpMs > 2500), {
    ruleId: 'CP-PERF-LIVE-LCP',
    category: 'performance',
    severity: 'medium',
    url: options.url,
    title: `Slow Largest Contentful Paint (LCP ${desktopVitals?.lcpMs}ms > 2500ms)`,
    body: `Desktop LCP=${desktopVitals?.lcpMs}ms, Mobile LCP=${mobileVitals?.lcpMs ?? 'n/a'}ms, DOM nodes=${domAudit.domNodeCount}.`,
    rec: 'Preload hero/LCP assets, inline critical CSS, and trim render-blocking scripts.'
  });
  pushCheck(consoleErrors.length > 0 || networkErrors.length > 0, {
    ruleId: 'CP-LIVE-RUNTIME-ERRORS',
    category: 'reliability',
    severity: 'high',
    url: options.url,
    title: `Live runtime emitted ${consoleErrors.length} console/network error(s)`,
    body: [...consoleErrors.slice(0, 3), ...networkErrors.slice(0, 3)].join(' | ') || 'Runtime errors recorded.',
    rec: 'Fix broken asset requests and console exceptions.'
  });

  const domainIntel = await auditLiveDomainIntel({
    url: options.url,
    runW3cValidator: options.runW3cValidator,
    db: options.db,
    airGapMode: options.airGapMode
  }).catch(() => undefined);

  const passiveDast =
    options.passiveDast !== false && reachable
      ? await runPassiveDastAndClientLibAudit({
          url: parsedUrl,
          headers: headerMap,
          setCookies,
          rawHtml,
          airGapMode: options.airGapMode
        }).catch(() => undefined)
      : undefined;
  if (passiveDast?.checked) {
    findings.push(...passiveDast.findings);
    diagnostics.push(...passiveDast.diagnostics);
  }

  if (domainIntel && !domainIntel.skippedReason) {
    pushCheck(Boolean(domainIntel.rdap?.expiringSoon), {
      ruleId: 'CP-DOMAIN-EXPIRY',
      category: 'reliability',
      severity: 'high',
      url: options.url,
      title: `Domain ${domainIntel.domain} expires in ${domainIntel.rdap?.daysUntilExpiry ?? '<30'} days`,
      body: `RDAP registration expires on ${domainIntel.rdap?.expiresAt ?? 'soon'} (registrar: ${domainIntel.rdap?.registrar ?? 'unknown'}).`,
      rec: 'Renew the domain registration immediately and enable registrar auto-renew + transfer lock.'
    });
    const missingDnsControls: string[] = [];
    if (domainIntel.dns && !domainIntel.dns.hasSpf) missingDnsControls.push('SPF TXT');
    if (domainIntel.dns && !domainIntel.dns.hasDmarc) missingDnsControls.push('DMARC (_dmarc TXT)');
    if (domainIntel.dns && !domainIntel.dns.hasCaa) missingDnsControls.push('CAA');
    pushCheck(missingDnsControls.length > 0, {
      ruleId: 'CP-DNS-SECURITY',
      category: 'reliability',
      severity: !domainIntel.dns?.hasDmarc ? 'medium' : 'low',
      url: options.url,
      title: `Missing DNS security record(s): ${missingDnsControls.join(', ')}`,
      body: `Google DoH lookup for ${domainIntel.domain} detected missing ${missingDnsControls.join(', ')} DNS record(s) (IPv6 AAAA: ${domainIntel.dns?.hasIpv6 ? 'present' : 'absent'}).`,
      rec: 'Publish DMARC (`p=quarantine` or `p=reject`), SPF (`-all`), and CAA records to prevent email spoofing and unauthorized certificate issuance.'
    });
    pushCheck(Boolean(domainIntel.w3c?.checked && (domainIntel.w3c?.errorCount ?? 0) > 0), {
      ruleId: 'CP-W3C-HTML5',
      category: 'seo',
      severity: 'medium',
      url: options.url,
      title: `W3C Nu HTML5 validator reported ${domainIntel.w3c?.errorCount ?? 0} error(s)`,
      body: (domainIntel.w3c?.messages ?? [])
        .slice(0, 3)
        .map((m) => `L${m.lastLine ?? '?'}: ${m.message}`)
        .join(' | ') || 'HTML5 validation errors detected.',
      rec: 'Resolve malformed HTML elements, duplicate IDs, and invalid attributes flagged by W3C Nu.'
    });
  }

  const a11yPenalty = findings.filter((f) => f.category === 'accessibility').length * 14;
  const seoPenalty = findings.filter((f) => f.category === 'seo').length * 11;
  const geoPenalty = findings.filter((f) => f.category === 'geo').length * 15;
  const combinedVitalsScore =
    desktopVitals && mobileVitals
      ? Math.round((desktopVitals.vitalsScore + mobileVitals.vitalsScore) / 2)
      : (desktopVitals?.vitalsScore ?? 100);
  const eeatScore = Math.max(
    20,
    Math.min(
      100,
      40 +
        (domAudit.jsonLdCount > 0 ? 25 : 0) +
        (llmsRes.ok ? 20 : 0) +
        (domAudit.title && domAudit.metaDesc ? 15 : 0)
    )
  );

  const canonicalStatus: 'valid' | 'missing' | 'mismatch' = !domAudit.canonical
    ? 'missing'
    : domAudit.canonical.replace(/\/+$/, '') === parsedUrl.href.replace(/\/+$/, '') || domAudit.canonical.startsWith('/')
      ? 'valid'
      : 'mismatch';

  const generatedLlmsTxt = [
    `# ${domAudit.title || parsedUrl.hostname}`,
    `> ${domAudit.metaDesc || `Official web documentation and product resources at ${origin}.`}`,
    '',
    '## Key Pages',
    `- [Home](${parsedUrl.href}): Primary landing page`,
    ...(sitemapLocMatches.slice(0, 5).map((u) => `- [${u}](${u})`)),
    ''
  ].join('\n');

  const generatedJsonLd = `<script type="application/ld+json">\n${JSON.stringify(
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: domAudit.title || parsedUrl.hostname,
      url: parsedUrl.href,
      description: domAudit.metaDesc || undefined
    },
    null,
    2
  )}\n</script>`;

  return {
    url: options.url,
    reachable,
    httpStatus,
    redirectChain,
    hydratedTitle: domAudit.title,
    metaDescription: domAudit.metaDesc,
    canonicalUrl: domAudit.canonical,
    canonicalStatus,
    hreflangs: domAudit.hreflangs,
    headingTree: domAudit.headingTree,
    socialCard: domAudit.socialCard,
    securityHeaders: {
      hsts: headerMap['strict-transport-security'] || 'not-set',
      csp: headerMap['content-security-policy'] || 'not-set',
      xContentTypeOptions: headerMap['x-content-type-options'] || 'not-set',
      xRobotsTag: headerMap['x-robots-tag'] || 'not-set'
    },
    robotsTxt: {
      present: robotsRes.ok,
      url: `${origin}/robots.txt`,
      aiBotMatrix
    },
    sitemap: {
      present: sitemapRes.ok,
      url: `${origin}/sitemap.xml`,
      validXml: validSitemapXml,
      urlCount: sitemapLocMatches.length,
      sampledPages
    },
    llmsTxt: {
      present: llmsRes.ok,
      length: llmsRes.text.length,
      fullPresent: llmsFullRes.ok,
      generatedLlmsTxt,
      generatedJsonLd
    },
    jsonLdCount: domAudit.jsonLdCount,
    jsonLdTypes: domAudit.jsonLdTypes,
    ssrTextLength: ssrHtmlTextLength,
    hydratedTextLength,
    ssrVsHydratedDeltaPercent,
    eeatScore,
    domNodeCount: domAudit.domNodeCount,
    lcpMs: desktopVitals?.lcpMs ?? null,
    clsScore: desktopVitals?.clsScore ?? null,
    desktopVitals,
    mobileVitals,
    vitalsScore: combinedVitalsScore,
    geoScore: reachable ? Math.max(0, 100 - geoPenalty) : 0,
    brokenInternalLinks,
    consoleErrors,
    networkErrors,
    axeUsed,
    findings,
    diagnostics,
    a11yScore: reachable ? Math.max(0, 100 - a11yPenalty) : 0,
    liveSeoScore: reachable ? Math.max(0, 100 - seoPenalty) : 0,
    domainIntel,
    ...(passiveDast ? { passiveDast } : {})
  };
}
