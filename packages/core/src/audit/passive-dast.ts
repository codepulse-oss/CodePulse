import crypto from 'node:crypto';
import type { FindingSeverity, NormalizedDiagnostic, ReviewFinding } from '../types/review.js';
import { mapSeverityToTier } from '../types/review.js';
import { maskSecrets } from '../utils/platform.js';

export interface PassiveDastLibEntry {
  library: string;
  detectedVersion: string;
  minSafeVersion: string;
  advisory: string;
  sourceUrl: string;
}

export interface PassiveDastResult {
  checked: boolean;
  securityHeadersMissing: string[];
  cookieIssues: string[];
  exposedEndpoints: string[];
  vulnerableClientLibs: PassiveDastLibEntry[];
  corsMisconfigured: boolean;
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
  skippedReason?: string;
}

interface KnownVulnerableLibRule {
  name: string;
  regex: RegExp;
  minSafe: [number, number, number];
  advisory: string;
}

const CLIENT_LIB_RULES: KnownVulnerableLibRule[] = [
  {
    name: 'jQuery',
    regex: /jquery[-./@]v?(\d+)\.(\d+)\.(\d+)/i,
    minSafe: [3, 5, 0],
    advisory: 'CVE-2020-11022 / CVE-2020-11023 (DOM XSS in jQuery < 3.5.0)'
  },
  {
    name: 'Lodash',
    regex: /lodash[-./@]v?(\d+)\.(\d+)\.(\d+)/i,
    minSafe: [4, 17, 21],
    advisory: 'CVE-2021-23337 (Command injection / prototype pollution in Lodash < 4.17.21)'
  },
  {
    name: 'Bootstrap',
    regex: /bootstrap[-./@]v?(\d+)\.(\d+)\.(\d+)/i,
    minSafe: [4, 3, 1],
    advisory: 'CVE-2019-8331 (XSS in tooltip/popover in Bootstrap < 4.3.1)'
  },
  {
    name: 'Axios',
    regex: /axios[-./@]v?(\d+)\.(\d+)\.(\d+)/i,
    minSafe: [1, 6, 0],
    advisory: 'CVE-2023-45857 (XSRF token exposure in Axios < 1.6.0)'
  },
  {
    name: 'DOMPurify',
    regex: /dompurify[-./@]v?(\d+)\.(\d+)\.(\d+)/i,
    minSafe: [2, 5, 0],
    advisory: 'mXSS sanitizer bypasses reported in older DOMPurify < 2.5.0'
  }
];

function isSemverOlder(v: [number, number, number], minSafe: [number, number, number]): boolean {
  if (v[0] !== minSafe[0]) return v[0] < minSafe[0];
  if (v[1] !== minSafe[1]) return v[1] < minSafe[1];
  return v[2] < minSafe[2];
}

function makeDastHit(
  ruleId: string,
  severity: FindingSeverity,
  url: string,
  title: string,
  body: string,
  rec: string,
  cwe: string
): { finding: ReviewFinding; diag: NormalizedDiagnostic } {
  const id = `dast-${crypto.createHash('sha1').update(`${ruleId}:${url}:${title}`).digest('hex').slice(0, 10)}`;
  const finding: ReviewFinding = {
    id,
    severity,
    tier: mapSeverityToTier(severity),
    confidence: 0.9,
    category: 'security',
    title: `[${ruleId}] ${maskSecrets(title)}`,
    body: maskSecrets(body),
    file: url,
    line_start: 1,
    line_end: 1,
    source: 'sast',
    rule_id: ruleId,
    cwe,
    compliance_tags: ['OWASP-A05', 'PASSIVE-DAST'],
    blast_radius: {
      risk_score: severity === 'critical' ? 90 : severity === 'high' ? 74 : 46,
      direct_callers: [],
      affected_tests: [],
      impacted_files: [url]
    },
    recommendation: rec,
    status: 'open'
  };
  const diag: NormalizedDiagnostic = {
    ruleId,
    tool: 'codepulse-passive-dast',
    severity,
    category: 'security',
    file: url,
    lineStart: 1,
    lineEnd: 1,
    message: maskSecrets(title),
    cwe,
    suggestion: rec
  };
  return { finding, diag };
}

/**
 * Run strictly passive, read-only (`GET`/`HEAD`, 4s timeout) DAST & Client JS library audit:
 * inspects HTTP headers, cookies, CORS, exposed `.git/HEAD`/`.env` paths, and outdated JS libs.
 */
export async function runPassiveDastAndClientLibAudit(options: {
  url: URL;
  headers: Record<string, string>;
  setCookies?: string[];
  rawHtml: string;
  airGapMode?: boolean;
}): Promise<PassiveDastResult> {
  const host = options.url.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (options.airGapMode && !isLoopback) {
    return {
      checked: false,
      securityHeadersMissing: [],
      cookieIssues: [],
      exposedEndpoints: [],
      vulnerableClientLibs: [],
      corsMisconfigured: false,
      findings: [],
      diagnostics: [],
      skippedReason: 'Skipped outbound Passive DAST probe in Strict Air-Gap Mode.'
    };
  }

  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];
  const add = (hit: { finding: ReviewFinding; diag: NormalizedDiagnostic }) => {
    findings.push(hit.finding);
    diagnostics.push(hit.diag);
  };

  const securityHeadersMissing: string[] = [];
  const h = options.headers;
  const requiredHeaders: Array<[string, string]> = [
    ['x-frame-options', 'X-Frame-Options'],
    ['x-content-type-options', 'X-Content-Type-Options'],
    ['referrer-policy', 'Referrer-Policy'],
    ['permissions-policy', 'Permissions-Policy'],
    ['content-security-policy', 'Content-Security-Policy']
  ];
  if (options.url.protocol === 'https:') {
    requiredHeaders.push(['strict-transport-security', 'Strict-Transport-Security']);
  }
  for (const [key, label] of requiredHeaders) {
    if (!h[key]) securityHeadersMissing.push(label);
  }
  if (securityHeadersMissing.length > 0) {
    add(
      makeDastHit(
        'CP-DAST-HEADERS',
        securityHeadersMissing.includes('Content-Security-Policy') ? 'medium' : 'low',
        options.url.href,
        `Missing HTTP security response headers (${securityHeadersMissing.join(', ')})`,
        `Passive header inspection identified missing browser hardening headers: ${securityHeadersMissing.join(', ')}.`,
        'Configure hardened CSP, HSTS, X-Content-Type-Options: nosniff, X-Frame-Options, Referrer-Policy, and Permissions-Policy headers.',
        'CWE-693'
      )
    );
  }

  const corsMisconfigured =
    h['access-control-allow-origin'] === '*' &&
    String(h['access-control-allow-credentials'] || '').toLowerCase() === 'true';
  if (corsMisconfigured) {
    add(
      makeDastHit(
        'CP-DAST-CORS',
        'high',
        options.url.href,
        'Unsafe CORS header combination (`Access-Control-Allow-Origin: *` + `Credentials: true`)',
        'Server advertises wildcard CORS origin paired with credentials support.',
        'Restrict `Access-Control-Allow-Origin` to explicit trusted origin domains.',
        'CWE-942'
      )
    );
  }

  const cookieIssues: string[] = [];
  for (const rawCookie of options.setCookies ?? []) {
    const cname = rawCookie.split('=')[0]?.trim() || 'cookie';
    const low = rawCookie.toLowerCase();
    const missing: string[] = [];
    if (!low.includes('httponly')) missing.push('HttpOnly');
    if (options.url.protocol === 'https:' && !low.includes('secure')) missing.push('Secure');
    if (!low.includes('samesite=')) missing.push('SameSite');
    if (missing.length > 0) {
      cookieIssues.push(`${cname} missing [${missing.join(', ')}]`);
    }
  }
  if (cookieIssues.length > 0) {
    add(
      makeDastHit(
        'CP-DAST-COOKIE',
        'medium',
        options.url.href,
        `Session cookie missing hardening attributes (${cookieIssues[0]})`,
        `Observed Set-Cookie attribute gaps: ${cookieIssues.join('; ')}.`,
        'Set `HttpOnly; Secure; SameSite=Lax` (or `Strict`) on authentication/session cookies.',
        'CWE-614'
      )
    );
  }

  // Passive read-only HEAD probes for exposed sensitive files
  const exposedEndpoints: string[] = [];
  for (const probePath of ['/.git/HEAD', '/.env']) {
    try {
      const target = `${options.url.origin}${probePath}`;
      const r = await fetch(target, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
      if (r.status === 200) {
        const ctype = (r.headers.get('content-type') || '').toLowerCase();
        if (!ctype.includes('text/html')) {
          exposedEndpoints.push(probePath);
        }
      }
    } catch {
      // ignore timeout/network
    }
  }
  if (exposedEndpoints.length > 0) {
    add(
      makeDastHit(
        'CP-DAST-EXPOSED-FILE',
        'critical',
        options.url.href,
        `Sensitive repository/config artifact publicly reachable (${exposedEndpoints.join(', ')})`,
        `Read-only HEAD probe received HTTP 200 (non-HTML) for ${exposedEndpoints.join(', ')}.`,
        'Block public web access to dotfiles and `.git` directories at reverse-proxy/CDN edge immediately.',
        'CWE-538'
      )
    );
  }

  // Client JS library version fingerprinting from HTML <script src="..."> tags
  const vulnerableClientLibs: PassiveDastLibEntry[] = [];
  for (const scMatch of options.rawHtml.matchAll(/<script\b[^>]{0,400}\bsrc\s*=\s*['"]([^'"]+)['"]/gi)) {
    const srcUrl = scMatch[1] ?? '';
    for (const rule of CLIENT_LIB_RULES) {
      const vm = rule.regex.exec(srcUrl);
      if (!vm) continue;
      const detected: [number, number, number] = [Number(vm[1]), Number(vm[2]), Number(vm[3])];
      if (isSemverOlder(detected, rule.minSafe)) {
        const verStr = detected.join('.');
        const minStr = rule.minSafe.join('.');
        vulnerableClientLibs.push({
          library: rule.name,
          detectedVersion: verStr,
          minSafeVersion: minStr,
          advisory: rule.advisory,
          sourceUrl: srcUrl
        });
        add(
          makeDastHit(
            'CP-DAST-CLIENT-LIB',
            'high',
            options.url.href,
            `Outdated client JS dependency: ${rule.name} v${verStr} (< ${minStr})`,
            `Script tag \`${srcUrl}\` loads ${rule.name} v${verStr}. Known advisory: ${rule.advisory}.`,
            `Upgrade ${rule.name} to >= ${minStr} with Subresource Integrity (\`integrity="sha384-..."\`).`,
            'CWE-1104'
          )
        );
      }
    }
  }

  return {
    checked: true,
    securityHeadersMissing,
    cookieIssues,
    exposedEndpoints,
    vulnerableClientLibs,
    corsMisconfigured,
    findings,
    diagnostics
  };
}
