import { api, showToast, withButtonLoading } from './api';
import { logToRunnerTerminal } from './terminal-runner';
import { escapeHtml, state } from './types';

interface VitalsCardData {
  viewport: 'desktop' | 'mobile';
  lcpMs: number | null;
  lcpRating: string;
  lcpElement?: string;
  lcpUrl?: string;
  clsScore: number | null;
  clsRating: string;
  inpOrTbtMs: number | null;
  inpRating: string;
  fcpMs: number | null;
  fcpRating: string;
  ttfbMs: number | null;
  ttfbRating: string;
  vitalsScore: number;
  domNodeCount: number;
  maxDomDepth: number;
  renderBlockingCount: number;
  oversizedImagesCount: number;
  payload: { totalKb: number; jsKb: number; cssKb: number; imagesKb: number; fontsKb: number; htmlKb: number };
  compressionHeader: string;
  cacheControlHeader: string;
}

interface LiveSeoGeoResponse {
  runId?: string;
  url: string;
  reachable: boolean;
  httpStatus?: number;
  redirectChain?: Array<{ url: string; status: number }>;
  hydratedTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  canonicalStatus?: string;
  hreflangs?: Array<{ lang: string; href: string }>;
  headingTree?: Array<{ level: number; text: string }>;
  socialCard?: { ogTitle: string; ogDescription: string; ogImage: string; twitterCard: string };
  securityHeaders?: { hsts: string; csp: string; xContentTypeOptions: string; xRobotsTag: string };
  robotsTxt?: { present: boolean; url: string; aiBotMatrix: Array<{ bot: string; status: string }> };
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
  desktopVitals?: VitalsCardData;
  mobileVitals?: VitalsCardData;
  vitalsScore?: number;
  geoScore?: number;
  a11yScore: number;
  liveSeoScore: number;
  axeUsed?: boolean;
  brokenInternalLinks?: Array<{ url: string; status: number }>;
  domainIntel?: {
    skippedReason?: string;
    domain: string;
    dns?: { hasSpf: boolean; hasDmarc: boolean; hasCaa: boolean; hasIpv6: boolean; caaCount: number };
    rdap?: { registeredAt?: string; expiresAt?: string; ageDays?: number; daysUntilExpiry?: number; expiringSoon: boolean; registrar?: string };
    w3c?: { checked: boolean; errorCount: number; warningCount: number };
  };
  findings: Array<{ severity: string; category: string; rule_id?: string; title: string; body: string; recommendation: string }>;
  passiveDast?: {
    checked: boolean;
    securityHeadersMissing: string[];
    cookieIssues: string[];
    exposedEndpoints: string[];
    corsMisconfigured: boolean;
    vulnerableClientLibs: Array<{ library: string; detectedVersion: string; minSafeVersion: string; advisory: string }>;
    skippedReason?: string;
  };
  error?: string;
}

let activeSeoSubMode: 'live' | 'code' | 'history' = 'live';
let lastLiveRunId: string | null = null;
let lastGeneratedSnippets: Record<string, string> = {};

function ratingPill(rating: string): string {
  const cls = rating === 'good' ? 'pill-ok' : rating === 'needs-improvement' ? 'pill-warn' : 'pill-danger';
  const lbl = rating === 'good' ? 'Good' : rating === 'needs-improvement' ? 'Needs Work' : 'Poor';
  return `<span class="pill ${cls}">${lbl}</span>`;
}

function renderVitalsCard(v?: VitalsCardData): string {
  if (!v) return '';
  const title = v.viewport === 'desktop' ? 'Desktop Core Web Vitals (1440×900)' : 'Mobile Core Web Vitals (390×844)';
  return `
    <div class="card form-stack">
      <div class="card-header">
        <strong>${title}</strong>
        <span class="pill ${v.vitalsScore >= 85 ? 'pill-ok' : v.vitalsScore >= 60 ? 'pill-warn' : 'pill-danger'}">Vitals ${v.vitalsScore}/100</span>
      </div>
      <div class="vitals-grid">
        <div class="vital-chip"><span class="muted">LCP</span><strong>${v.lcpMs ?? '-'}ms</strong>${ratingPill(v.lcpRating)}</div>
        <div class="vital-chip"><span class="muted">CLS</span><strong>${v.clsScore ?? 0}</strong>${ratingPill(v.clsRating)}</div>
        <div class="vital-chip"><span class="muted">INP / TBT</span><strong>${v.inpOrTbtMs ?? 0}ms</strong>${ratingPill(v.inpRating)}</div>
        <div class="vital-chip"><span class="muted">FCP</span><strong>${v.fcpMs ?? '-'}ms</strong>${ratingPill(v.fcpRating)}</div>
        <div class="vital-chip"><span class="muted">TTFB</span><strong>${v.ttfbMs ?? '-'}ms</strong>${ratingPill(v.ttfbRating)}</div>
      </div>
      <div class="muted mono" style="font-size:11px">
        DOM: ${v.domNodeCount} nodes (depth ${v.maxDomDepth}) · Blocking: ${v.renderBlockingCount} · Oversized Imgs: ${v.oversizedImagesCount}<br/>
        Payload ${v.payload.totalKb}KB (JS ${v.payload.jsKb}KB · CSS ${v.payload.cssKb}KB · Img ${v.payload.imagesKb}KB · Font ${v.payload.fontsKb}KB · HTML ${v.payload.htmlKb}KB)<br/>
        Encoding: ${escapeHtml(v.compressionHeader)} · Cache: ${escapeHtml(v.cacheControlHeader)}
        ${v.lcpElement ? `<br/>LCP Element: <code>${escapeHtml(v.lcpElement)}</code>` : ''}
      </div>
    </div>`;
}

let seoShellInitialized = false;
export function renderSeoVitalsStudioShell(): void {
  const root = document.getElementById('seoVitalsStudioRoot');
  if (!root || (seoShellInitialized && root.innerHTML.trim().length > 0)) return;
  seoShellInitialized = true;
  root.innerHTML = `
    <div class="card form-stack">
      <div class="card-header">
        <strong>SEO, GEO AI Visibility &amp; Core Web Vitals Studio</strong>
        <div class="row-gap">
          <button type="button" class="btn btn-xs btn-primary seo-sub-btn" data-seomode="live" onclick="setSeoStudioSubMode('live')" data-tip="Inspect a live local or deployed URL for SEO, GEO AI signals, and Web Vitals">Live Website URL &amp; Vitals</button>
          <button type="button" class="btn btn-xs btn-ghost seo-sub-btn" data-seomode="code" onclick="setSeoStudioSubMode('code')" data-tip="Scan HTML/JSX/Next.js/Remix source files inside the active repository">Codebase SEO &amp; GEO</button>
          <button type="button" class="btn btn-xs btn-ghost seo-sub-btn" data-seomode="history" onclick="setSeoStudioSubMode('history')" data-tip="Browse previously saved website SEO and Web Vitals reports">Saved History</button>
        </div>
      </div>

      <div id="seoPaneLive" class="form-stack">
        <div class="row-gap">
          <input type="url" id="seoLiveUrlInput" placeholder="https://example.com or http://localhost:3000 (works with ZERO repo!)" style="flex:1;min-width:240px" />
          <label class="toggle-pill" data-tip="Also crawl up to 5 pages listed in sitemap.xml"><input type="checkbox" id="seoCrawlSitemapChk" /> <span>Crawl Sitemap (Top 5 Pages)</span></label>
          <label class="toggle-pill" data-tip="Validate rendered HTML against W3C markup rules"><input type="checkbox" id="seoW3cValidatorChk" /> <span>W3C HTML5 Check</span></label>
          <label class="toggle-pill" data-tip="Check HTTP security headers, cookies, CORS, and outdated client JS libraries"><input type="checkbox" id="seoPassiveDastChk" checked /> <span>Passive DAST &amp; JS Libs</span></label>
          <button type="button" id="runLiveSeoBtn" class="btn btn-sm btn-primary" onclick="runLiveSeoVitalsStudioUi(this)" data-tip="Launch headless browser to audit Desktop &amp; Mobile Web Vitals, SEO, and AI visibility">Scan URL &amp; Desktop/Mobile Vitals</button>
          <button type="button" id="exportSeoHtmlBtn" class="btn btn-sm btn-secondary hidden" onclick="exportLastSeoHtmlReport()" data-tip="Open or save an interactive HTML report of this live site audit">Export Interactive HTML</button>
        </div>
        <div id="seoLiveOutput" class="form-stack">
          <div class="muted">Enter any public website or localhost dev URL to inspect Desktop (1440×900) &amp; Mobile (390×844) Core Web Vitals (LCP, CLS, INP/TBT, FCP, TTFB), 8-bot AI crawler access, SSR vs Hydrated JS delta, and JSON-LD/GEO signals.</div>
        </div>
      </div>

      <div id="seoPaneCode" class="form-stack hidden">
        <div class="row-gap">
          <button type="button" id="runCodeSeoBtn" class="btn btn-sm btn-primary" onclick="runCodeSeoGeoStudioUi(this)" data-tip="Scan workspace templates, metadata, structured data, and semantic tags locally">Run Source Code SEO &amp; GEO Audit</button>
          <span class="muted">Audits active repository HTML/JSX/TSX, Next.js/Remix metadata, E-E-A-T, structured data &amp; generates tailored assets.</span>
        </div>
        <div id="seoCodeOutput" class="form-stack">
          <div class="muted">Click "Run Source Code SEO &amp; GEO Audit" to scan the selected repository.</div>
        </div>
      </div>

      <div id="seoPaneHistory" class="form-stack hidden">
        <div id="seoHistoryOutput" class="list"></div>
      </div>
    </div>`;
  setSeoStudioSubMode(activeSeoSubMode);
}

export function setSeoStudioSubMode(mode: 'live' | 'code' | 'history'): void {
  activeSeoSubMode = mode;
  document.querySelectorAll<HTMLElement>('.seo-sub-btn').forEach((b) => {
    b.classList.toggle('btn-primary', b.dataset.seomode === mode);
    b.classList.toggle('btn-ghost', b.dataset.seomode !== mode);
  });
  document.getElementById('seoPaneLive')?.classList.toggle('hidden', mode !== 'live');
  document.getElementById('seoPaneCode')?.classList.toggle('hidden', mode !== 'code');
  document.getElementById('seoPaneHistory')?.classList.toggle('hidden', mode !== 'history');
  if (mode === 'history') void loadSeoGeoHistoryUi();
}

export function copySeoGeneratedSnippet(key: string): void {
  const txt = lastGeneratedSnippets[key] || '';
  if (!txt) { showToast('err', 'Run an audit first to generate snippet.'); return; }
  void navigator.clipboard.writeText(txt);
  showToast('ok', `Copied ${key} to clipboard.`);
}

export function exportLastSeoHtmlReport(): void {
  if (!lastLiveRunId) { showToast('err', 'Run a Live Website URL audit first.'); return; }
  window.open(`/api/seo-geo/runs/${encodeURIComponent(lastLiveRunId)}/export-html`, '_blank');
}

function renderLiveAuditResult(res: LiveSeoGeoResponse): void {
  const outEl = document.getElementById('seoLiveOutput');
  if (!outEl) return;
  lastLiveRunId = res.runId || lastLiveRunId;
  lastGeneratedSnippets.liveLlms = res.llmsTxt?.generatedLlmsTxt || '';
  lastGeneratedSnippets.liveJsonLd = res.llmsTxt?.generatedJsonLd || '';
  const exportBtn = document.getElementById('exportSeoHtmlBtn');
  if (exportBtn) exportBtn.classList.toggle('hidden', !lastLiveRunId);

  const botRows = (res.robotsTxt?.aiBotMatrix || [])
    .map(
      (b) =>
        `<span class="pill ${b.status === 'Allowed' ? 'pill-ok' : b.status === 'Blocked' ? 'pill-danger' : 'pill-muted'}">${escapeHtml(b.bot)}: ${escapeHtml(b.status)}</span>`
    )
    .join('');

  const ssrPct = Math.max(0, 100 - (res.ssrVsHydratedDeltaPercent ?? 0));
  const headingRows = (res.headingTree || [])
    .slice(0, 14)
    .map((h) => `<div class="mono" style="padding-inline-start:${(h.level - 1) * 12}px">H${h.level}: ${escapeHtml(h.text)}</div>`)
    .join('');

  const sampledHtml = (res.sitemap?.sampledPages || []).length
    ? `<div class="card form-stack"><strong>Sampled Sitemap Pages (${res.sitemap!.sampledPages.length})</strong>${res
        .sitemap!.sampledPages.map(
          (p) => `<div class="list-item"><span class="mono">${escapeHtml(p.url)}</span> · HTTP ${p.status} · ${p.loadMs}ms · ${escapeHtml(p.title)}</div>`
        )
        .join('')}</div>`
    : '';

  const domainIntelHtml = res.domainIntel
    ? res.domainIntel.skippedReason
      ? `<div class="card muted mono">Domain Intel (${escapeHtml(res.domainIntel.domain)}): ${escapeHtml(res.domainIntel.skippedReason)}</div>`
      : `<div class="card form-stack">
          <div class="card-header">
            <strong>Domain DNS Security (Google DoH) &amp; RDAP Registration (${escapeHtml(res.domainIntel.domain)})</strong>
            ${
              res.domainIntel.rdap?.expiringSoon
                ? `<span class="pill pill-danger">EXPIRES IN ${res.domainIntel.rdap.daysUntilExpiry ?? '<30'}d!</span>`
                : `<span class="pill pill-ok">Domain Active</span>`
            }
          </div>
          <div class="row-gap">
            <span class="pill ${res.domainIntel.dns?.hasSpf ? 'pill-ok' : 'pill-warn'}">SPF: ${res.domainIntel.dns?.hasSpf ? 'Valid' : 'Missing'}</span>
            <span class="pill ${res.domainIntel.dns?.hasDmarc ? 'pill-ok' : 'pill-warn'}">DMARC: ${res.domainIntel.dns?.hasDmarc ? 'Valid' : 'Missing'}</span>
            <span class="pill ${res.domainIntel.dns?.hasCaa ? 'pill-ok' : 'pill-muted'}">CAA: ${res.domainIntel.dns?.hasCaa ? `${res.domainIntel.dns.caaCount} record(s)` : 'None'}</span>
            <span class="pill ${res.domainIntel.dns?.hasIpv6 ? 'pill-ok' : 'pill-muted'}">IPv6 AAAA: ${res.domainIntel.dns?.hasIpv6 ? 'Yes' : 'No'}</span>
            ${
              res.domainIntel.w3c?.checked
                ? `<span class="pill ${(res.domainIntel.w3c.errorCount ?? 0) === 0 ? 'pill-ok' : 'pill-warn'}">W3C HTML5: ${res.domainIntel.w3c.errorCount} err / ${res.domainIntel.w3c.warningCount} warn</span>`
                : ''
            }
          </div>
          ${
            res.domainIntel.rdap
              ? `<div class="muted mono" style="font-size:11px">Registrar: ${escapeHtml(res.domainIntel.rdap.registrar || 'unknown')} · Age: ${res.domainIntel.rdap.ageDays ?? '?'}d · Expires: ${escapeHtml(res.domainIntel.rdap.expiresAt || 'n/a')} (${res.domainIntel.rdap.daysUntilExpiry ?? '?'}d remaining)</div>`
              : ''
          }
        </div>`
    : '';

  const dastHtml = res.passiveDast
    ? res.passiveDast.skippedReason
      ? `<div class="card muted mono">Passive DAST: ${escapeHtml(res.passiveDast.skippedReason)}</div>`
      : `<div class="card form-stack">
          <div class="card-header">
            <strong>Passive DAST &amp; Client JS Library Hygiene (Read-Only GET/HEAD)</strong>
            <span class="pill ${res.passiveDast.exposedEndpoints.length || res.passiveDast.corsMisconfigured || res.passiveDast.vulnerableClientLibs.length ? 'pill-warn' : 'pill-ok'}">${res.passiveDast.securityHeadersMissing.length === 0 && !res.passiveDast.corsMisconfigured && res.passiveDast.vulnerableClientLibs.length === 0 ? 'Hardened' : 'Review Recommended'}</span>
          </div>
          <div class="row-gap">
            <span class="pill ${res.passiveDast.corsMisconfigured ? 'pill-danger' : 'pill-ok'}">CORS: ${res.passiveDast.corsMisconfigured ? 'Wildcard + Creds!' : 'Safe'}</span>
            <span class="pill ${res.passiveDast.cookieIssues.length ? 'pill-warn' : 'pill-ok'}">Cookies: ${res.passiveDast.cookieIssues.length ? `${res.passiveDast.cookieIssues.length} flag(s)` : 'Hardened'}</span>
            <span class="pill ${res.passiveDast.exposedEndpoints.length ? 'pill-danger' : 'pill-ok'}">Sensitive Files: ${res.passiveDast.exposedEndpoints.length ? escapeHtml(res.passiveDast.exposedEndpoints.join(', ')) : 'Protected'}</span>
            <span class="pill ${res.passiveDast.vulnerableClientLibs.length ? 'pill-warn' : 'pill-ok'}">Outdated JS Libs: ${res.passiveDast.vulnerableClientLibs.length}</span>
          </div>
          ${
            res.passiveDast.securityHeadersMissing.length > 0
              ? `<div class="muted mono" style="font-size:11px">Missing Headers: ${escapeHtml(res.passiveDast.securityHeadersMissing.join(', '))}</div>`
              : ''
          }
          ${
            res.passiveDast.vulnerableClientLibs.length > 0
              ? `<div class="muted mono" style="font-size:11px">${res.passiveDast.vulnerableClientLibs.map((l) => `${escapeHtml(l.library)} v${escapeHtml(l.detectedVersion)} (< ${escapeHtml(l.minSafeVersion)})`).join(' · ')}</div>`
              : ''
          }
        </div>`
    : '';

  outEl.innerHTML = `
    <div class="trends-kpis">
      <div class="card"><div class="muted">Technical SEO</div><div class="pulse-score-big">${res.liveSeoScore}/100</div><div class="muted mono">HTTP ${res.httpStatus ?? 200} · Canonical ${escapeHtml(res.canonicalStatus || 'n/a')}</div></div>
      <div class="card"><div class="muted">GEO AI Search</div><div class="pulse-score-big" style="color:var(--accent)">${res.geoScore ?? 100}/100</div><div class="muted mono">E-E-A-T ${res.eeatScore ?? '-'} · JSON-LD ${(res.jsonLdTypes || []).length || res.jsonLdCount}</div></div>
      <div class="card"><div class="muted">Page Vitals Avg</div><div class="pulse-score-big" style="color:var(--green)">${res.vitalsScore ?? 100}/100</div><div class="muted mono">Desktop + Mobile Emulated</div></div>
      <div class="card"><div class="muted">WCAG A11y</div><div class="pulse-score-big" style="color:var(--amber)">${res.a11yScore}/100</div><div class="muted mono">${res.axeUsed ? 'axe-core + DOM' : 'Built-in WCAG DOM'}</div></div>
    </div>

    <div class="graph-split">
      ${renderVitalsCard(res.desktopVitals)}
      ${renderVitalsCard(res.mobileVitals)}
    </div>

    ${domainIntelHtml}
    ${dastHtml}

    <div class="graph-split">
      <div class="card form-stack">
        <div class="card-header">
          <strong>Live AI Crawler Matrix (<code>/robots.txt</code>) &amp; SSR Visibility</strong>
          <span class="pill ${res.robotsTxt?.present ? 'pill-ok' : 'pill-warn'}">${res.robotsTxt?.present ? 'robots.txt Found' : 'robots.txt Missing'}</span>
        </div>
        <div class="row-gap">${botRows}</div>
        <div style="margin-top:6px">
          <div class="muted mono">SSR HTML Text: ${res.ssrTextLength} chars vs Hydrated DOM: ${res.hydratedTextLength ?? res.ssrTextLength} chars (${ssrPct}% visible without JS · ${res.ssrVsHydratedDeltaPercent ?? 0}% CSR delta)</div>
          <div class="progress-bar" style="margin-top:4px"><div class="progress-fill" style="width:${ssrPct}%"></div></div>
        </div>
        <div class="muted mono" style="font-size:11px">
          <code>/sitemap.xml</code>: ${res.sitemap?.present ? `${res.sitemap.urlCount} URL(s) (${res.sitemap.validXml ? 'Valid XML' : 'Invalid'})` : 'Missing'} ·
          <code>/llms.txt</code>: ${res.llmsTxt?.present ? `${res.llmsTxt.length} chars` : 'Missing'}
        </div>
      </div>

      <div class="card form-stack">
        <div class="card-header">
          <strong>Social OpenGraph Card &amp; Security Headers</strong>
          <span class="pill pill-muted">${escapeHtml(res.socialCard?.twitterCard || 'summary')}</span>
        </div>
        <div class="card" style="background:var(--surface-2);padding:10px">
          <strong>${escapeHtml(res.socialCard?.ogTitle || res.hydratedTitle || '(no og:title)')}</strong>
          <div class="muted" style="margin-top:3px">${escapeHtml(res.socialCard?.ogDescription || res.metaDescription || '(no description)')}</div>
        </div>
        <div class="muted mono" style="font-size:11px">
          HSTS: ${escapeHtml(res.securityHeaders?.hsts || 'not-set')} · X-Robots: ${escapeHtml(res.securityHeaders?.xRobotsTag || 'not-set')}
        </div>
        <div class="row-gap">
          <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('liveLlms')" data-tip="Copy a ready-to-publish llms.txt file tailored to this site">Copy Tailored llms.txt</button>
          <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('liveJsonLd')" data-tip="Copy generated JSON-LD structured schema snippet">Copy JSON-LD @graph</button>
        </div>
      </div>
    </div>

    ${sampledHtml}
    ${headingRows ? `<div class="card form-stack"><strong>Heading Structure Tree (H1–H4)</strong><div style="font-size:11.5px">${headingRows}</div></div>` : ''}

    <div class="card form-stack">
      <div class="card-header">
        <strong>Detected Issues &amp; Optimization Fixes (${res.findings.length})</strong>
      </div>
      ${
        res.findings.length === 0
          ? '<div class="muted" style="color:var(--green)">All inspected Live SEO, GEO AI &amp; Core Web Vitals checks passed cleanly!</div>'
          : res.findings
              .map(
                (f) => `<div class="list-item"><div class="finding-top"><strong>${escapeHtml(f.title)}</strong><span class="row-gap"><span class="pill pill-muted">${escapeHtml(f.category)}</span><span class="pill ${f.severity === 'critical' || f.severity === 'high' ? 'pill-danger' : 'pill-warn'}">${escapeHtml(f.severity)}</span></span></div><div class="muted">${escapeHtml(f.body)}</div><div class="mono" style="font-size:11px;margin-top:4px;color:var(--green)">Fix: ${escapeHtml(f.recommendation)}</div></div>`
              )
              .join('')
      }
    </div>`;
}

export async function runLiveSeoVitalsStudioUi(btnEl?: HTMLElement | null): Promise<void> {
  const url = (document.getElementById('seoLiveUrlInput') as HTMLInputElement | null)?.value.trim() || '';
  const crawlSitemap = Boolean((document.getElementById('seoCrawlSitemapChk') as HTMLInputElement | null)?.checked);
  const runW3cValidator = Boolean((document.getElementById('seoW3cValidatorChk') as HTMLInputElement | null)?.checked);
  const passiveDast = (document.getElementById('seoPassiveDastChk') as HTMLInputElement | null)?.checked !== false;
  if (!url) return void showToast('err', 'Enter a full http:// or https:// website URL first.');

  await withButtonLoading(btnEl, async () => {
    const res = await api<LiveSeoGeoResponse>('/api/seo-geo/live', {
      method: 'POST',
      body: JSON.stringify({ url, repoId: state.selectedRepoId || undefined, crawlSitemap, runW3cValidator, passiveDast, saveRun: true })
    });
    if (res.error) {
      const outEl = document.getElementById('seoLiveOutput');
      if (outEl) outEl.innerHTML = `<div class="card" style="color:var(--red)">${escapeHtml(res.error)}</div>`;
      return showToast('err', res.error);
    }
    renderLiveAuditResult(res);
    logToRunnerTerminal(
      `Live Website Audit (${res.url}) · SEO ${res.liveSeoScore} · GEO ${res.geoScore ?? '-'} · Vitals ${res.vitalsScore ?? '-'}`,
      res.findings.map((f) => `[${f.severity.toUpperCase()}] ${f.title}`).join('\n') || '0 violations.',
      false
    );
    showToast('ok', `Audited ${res.url}: SEO ${res.liveSeoScore}, GEO ${res.geoScore ?? '-'}, Vitals ${res.vitalsScore ?? '-'}`);
  });
}

export async function runCodeSeoGeoStudioUi(btnEl?: HTMLElement | null): Promise<void> {
  const outEl = document.getElementById('seoCodeOutput');
  if (!state.selectedRepoId) {
    if (outEl) outEl.innerHTML = '<div class="card muted">Connect/select a repository first (or switch to Live Website URL mode — works with no repo!).</div>';
    return;
  }
  await withButtonLoading(btnEl, async () => {
    const res = await api<{
      seoScore: number;
      geoScore: number;
      checkedFiles: number;
      findings: Array<{ severity: string; category: string; file: string; line_start: number; title: string; body: string; recommendation: string }>;
      assets?: { robotsTxt: string; sitemapXml: string; llmsTxt: string; jsonLdSnippet: string };
      error?: string;
    }>('/api/seo-geo/code', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId })
    });
    if (res.error) {
      if (outEl) outEl.innerHTML = `<div class="card" style="color:var(--red)">${escapeHtml(res.error)}</div>`;
      return;
    }
    if (res.assets) {
      lastGeneratedSnippets.robotsTxt = res.assets.robotsTxt;
      lastGeneratedSnippets.sitemapXml = res.assets.sitemapXml;
      lastGeneratedSnippets.codeLlms = res.assets.llmsTxt;
      lastGeneratedSnippets.codeJsonLd = res.assets.jsonLdSnippet;
    }
    if (outEl) {
      outEl.innerHTML = `
        <div class="trends-kpis">
          <div class="card"><div class="muted">Code SEO Score</div><div class="pulse-score-big">${res.seoScore}/100</div></div>
          <div class="card"><div class="muted">Code GEO AI Score</div><div class="pulse-score-big" style="color:var(--accent)">${res.geoScore}/100</div></div>
          <div class="card"><div class="muted">Inspected Files</div><div class="pulse-score-big" style="color:var(--green)">${res.checkedFiles}</div></div>
        </div>
        <div class="card form-stack">
          <strong>1-Click Framework-Ready Asset Generators</strong>
          <div class="row-gap">
            <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('robotsTxt')">Copy robots.txt</button>
            <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('sitemapXml')">Copy sitemap.xml</button>
            <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('codeLlms')">Copy llms.txt</button>
            <button type="button" class="btn btn-xs btn-secondary" onclick="copySeoGeneratedSnippet('codeJsonLd')">Copy JSON-LD @graph</button>
          </div>
        </div>
        <div class="card form-stack">
          <strong>Source-Level SEO &amp; GEO Findings (${res.findings.length})</strong>
          ${
            res.findings.length === 0
              ? '<div class="muted" style="color:var(--green)">Zero source-level SEO/GEO issues!</div>'
              : res.findings
                  .map(
                    (f) => `<div class="list-item"><div class="finding-top"><strong>${escapeHtml(f.title)}</strong><span class="pill ${f.severity === 'critical' || f.severity === 'high' ? 'pill-danger' : 'pill-warn'}">${escapeHtml(f.severity)}</span></div><div class="muted mono">${escapeHtml(f.file)}:${f.line_start}</div><div class="muted">${escapeHtml(f.recommendation)}</div></div>`
                  )
                  .join('')
          }
        </div>`;
    }
  });
}

export async function loadSeoGeoHistoryUi(): Promise<void> {
  const box = document.getElementById('seoHistoryOutput');
  if (!box) return;
  const res = await api<{
    runs: Array<{
      id: string;
      url: string;
      mode: string;
      seoScore: number;
      geoScore: number;
      vitalsScore: number;
      a11yScore: number;
      desktopLcpMs: number | null;
      mobileLcpMs: number | null;
      createdAt: string;
    }>;
  }>('/api/seo-geo/history?limit=30').catch(() => ({ runs: [] }));
  const runs = res.runs || [];
  box.innerHTML =
    runs.length === 0
      ? '<div class="card muted">No saved SEO/GEO/Vitals audits yet. Run a Live Website or Source Code audit first.</div>'
      : runs
          .map(
            (r) => `<div class="list-item clickable" onclick="inspectSavedSeoRun('${escapeHtml(r.id)}')">
              <div class="finding-top">
                <strong class="mono">${escapeHtml(r.url)}</strong>
                <span class="row-gap">
                  <span class="pill pill-muted">${escapeHtml(r.mode.toUpperCase())}</span>
                  <span class="pill pill-ok">SEO ${r.seoScore}</span>
                  <span class="pill pill-accent">Vitals ${r.vitalsScore}</span>
                </span>
              </div>
              <div class="muted mono">${escapeHtml(r.createdAt.slice(0, 19).replace('T', ' '))}${r.desktopLcpMs ? ` · Desktop LCP ${r.desktopLcpMs}ms` : ''}${r.mobileLcpMs ? ` · Mobile LCP ${r.mobileLcpMs}ms` : ''}</div>
            </div>`
          )
          .join('');
}

export async function inspectSavedSeoRun(runId: string): Promise<void> {
  const res = await api<{ run?: { mode: string; resultJson: LiveSeoGeoResponse } }>(`/api/seo-geo/runs/${encodeURIComponent(runId)}`);
  if (!res.run?.resultJson) return;
  setSeoStudioSubMode('live');
  renderLiveAuditResult({ ...res.run.resultJson, runId });
}

interface CodeSeoGeoSnapshot {
  seoScore: number;
  geoScore: number;
  checkedFiles: number;
  findings: Array<{ severity: string; category: string; file: string; line_start: number; title: string; body: string; recommendation: string }>;
}

let lastCodeSeoSnapshot: CodeSeoGeoSnapshot | null = null;
let codeSeoFilterCategory: 'all' | 'seo' | 'geo' = 'all';

export function filterCodeSeoGeoCategory(cat: 'all' | 'seo' | 'geo'): void {
  codeSeoFilterCategory = cat;
  if (lastCodeSeoSnapshot) renderCodeSeoSnapshot(lastCodeSeoSnapshot);
}

function renderCodeSeoSnapshot(snap: CodeSeoGeoSnapshot): void {
  lastCodeSeoSnapshot = snap;
  const outEl = document.getElementById('seoCodeOutput');
  if (!outEl) return;
  const visible = snap.findings.filter((f) => codeSeoFilterCategory === 'all' || f.category === codeSeoFilterCategory);
  outEl.innerHTML = `
    <div class="trends-kpis">
      <div class="card"><div class="muted">Code SEO Score</div><div class="pulse-score-big">${snap.seoScore}/100</div></div>
      <div class="card"><div class="muted">Code GEO AI Score</div><div class="pulse-score-big" style="color:var(--accent)">${snap.geoScore}/100</div></div>
      <div class="card"><div class="muted">SEO/GEO Issues</div><div class="pulse-score-big" style="color:var(--green)">${snap.findings.length}</div></div>
    </div>
    <div class="card form-stack">
      <div class="card-header">
        <strong>Source-Level SEO &amp; GEO Findings (${visible.length}/${snap.findings.length})</strong>
        <div class="row-gap">
          <button type="button" class="btn btn-xs ${codeSeoFilterCategory === 'all' ? 'btn-primary' : 'btn-ghost'}" onclick="filterCodeSeoGeoCategory('all')">All (${snap.findings.length})</button>
          <button type="button" class="btn btn-xs ${codeSeoFilterCategory === 'seo' ? 'btn-primary' : 'btn-ghost'}" onclick="filterCodeSeoGeoCategory('seo')">SEO (${snap.findings.filter((x) => x.category === 'seo').length})</button>
          <button type="button" class="btn btn-xs ${codeSeoFilterCategory === 'geo' ? 'btn-primary' : 'btn-ghost'}" onclick="filterCodeSeoGeoCategory('geo')">GEO AI (${snap.findings.filter((x) => x.category === 'geo').length})</button>
        </div>
      </div>
      ${
        visible.length === 0
          ? '<div class="muted" style="color:var(--green)">Zero source-level issues in this filter!</div>'
          : visible
              .map(
                (f) => `<div class="list-item"><div class="finding-top"><strong>${escapeHtml(f.title)}</strong><span class="pill ${f.severity === 'critical' || f.severity === 'high' ? 'pill-danger' : 'pill-warn'}">${escapeHtml(f.severity)}</span></div><div class="muted mono">${escapeHtml(f.file)}:${f.line_start}</div><div class="muted">${escapeHtml(f.recommendation)}</div></div>`
              )
              .join('')
      }
    </div>`;
}

export function hydrateSeoGeoFromJob(
  job?: {
    resultJson?: {
      seoScore?: number;
      geoScore?: number;
      pipelineMetrics?: { totalEligibleFiles?: number };
      findings?: Array<{ severity: string; category: string; file: string; line_start: number; title: string; body: string; recommendation: string }>;
    } | null;
  } | null,
  focusCategory?: 'seo' | 'geo'
): void {
  const out = job?.resultJson;
  if (!out) return;
  const seoGeoFindings = (out.findings || []).filter((f) => f.category === 'seo' || f.category === 'geo');
  if (out.seoScore === undefined && out.geoScore === undefined && seoGeoFindings.length === 0) return;
  codeSeoFilterCategory = focusCategory || 'all';
  renderCodeSeoSnapshot({
    seoScore: out.seoScore ?? 100,
    geoScore: out.geoScore ?? 100,
    checkedFiles: out.pipelineMetrics?.totalEligibleFiles ?? 0,
    findings: seoGeoFindings
  });
}
