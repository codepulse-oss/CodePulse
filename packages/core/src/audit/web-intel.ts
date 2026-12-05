import type { CodePulseDatabase } from '../db/database.js';

const CACHE_TTL_24H_MS = 86_400_000;
const API_TIMEOUT_MS = 4000;

export interface LiveDomainIntelResult {
  skippedReason?: string;
  domain: string;
  dns?: {
    hasSpf: boolean;
    hasDmarc: boolean;
    hasCaa: boolean;
    hasIpv6: boolean;
    spfRecord?: string;
    dmarcRecord?: string;
    caaCount: number;
  };
  rdap?: {
    registeredAt?: string;
    expiresAt?: string;
    ageDays?: number;
    daysUntilExpiry?: number;
    expiringSoon: boolean;
    registrar?: string;
  };
  w3c?: {
    checked: boolean;
    errorCount: number;
    warningCount: number;
    messages: Array<{ type: string; message: string; lastLine?: number }>;
  };
}

function extractRegistrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

async function resolveDohTxt(
  name: string,
  type: 'TXT' | 'CAA' | 'AAAA',
  options: { db?: CodePulseDatabase; fetchImpl?: typeof fetch }
): Promise<string[]> {
  const cacheKey = `doh:v1:${type}:${name}`;
  const cached = options.db?.getApiCache<string[]>(cacheKey);
  if (cached) return cached;

  const fn = options.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fn(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(API_TIMEOUT_MS)
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { Answer?: Array<{ data?: string }> };
    const answers = (json.Answer ?? []).map((a) => String(a.data || '').replace(/^"|"$/g, ''));
    options.db?.setApiCache(cacheKey, answers, CACHE_TTL_24H_MS);
    return answers;
  } catch {
    return [];
  }
}

/**
 * Audit public domain DNS hygiene (Google DoH SPF/DMARC/CAA/IPv6), RDAP age/expiry,
 * and optional W3C Nu HTML5 conformance. Skips localhost / IP literals / Air-Gap mode safely.
 */
export async function auditLiveDomainIntel(options: {
  url: string;
  runW3cValidator?: boolean;
  db?: CodePulseDatabase;
  fetchImpl?: typeof fetch;
  airGapMode?: boolean;
}): Promise<LiveDomainIntelResult> {
  const parsed = new URL(options.url);
  const host = parsed.hostname.toLowerCase();

  if (options.airGapMode || options.db?.getSetting<boolean>('network.airGapMode', false) === true) {
    return { domain: host, skippedReason: 'Strict Air-Gap Mode is enabled.' };
  }
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host)
  ) {
    return { domain: host, skippedReason: 'Localhost / IP targets skip public DNS/RDAP lookups.' };
  }

  const domain = extractRegistrableDomain(host);
  const fn = options.fetchImpl ?? globalThis.fetch;

  // 1. Google DoH DNS hygiene (SPF, DMARC, CAA, IPv6)
  const [txtRecords, dmarcRecords, caaRecords, aaaaRecords] = await Promise.all([
    resolveDohTxt(domain, 'TXT', options),
    resolveDohTxt(`_dmarc.${domain}`, 'TXT', options),
    resolveDohTxt(domain, 'CAA', options),
    resolveDohTxt(host, 'AAAA', options)
  ]);
  const spfRecord = txtRecords.find((t) => /v=spf1/i.test(t));
  const dmarcRecord = dmarcRecords.find((t) => /v=dmarc1/i.test(t));

  // 2. RDAP Domain Age & Expiry (< 30 days expiry warning)
  let rdap: LiveDomainIntelResult['rdap'];
  const rdapCacheKey = `rdap:v1:${domain}`;
  let rdapData = options.db?.getApiCache<Record<string, unknown>>(rdapCacheKey);
  if (!rdapData) {
    try {
      const r = await fn(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
        headers: { Accept: 'application/rdap+json, application/json' },
        signal: AbortSignal.timeout(API_TIMEOUT_MS)
      });
      if (r.ok) {
        rdapData = (await r.json()) as Record<string, unknown>;
        options.db?.setApiCache(rdapCacheKey, rdapData, CACHE_TTL_24H_MS);
      }
    } catch {
      rdapData = null;
    }
  }
  if (rdapData) {
    const events = Array.isArray(rdapData.events) ? (rdapData.events as Array<{ eventAction?: string; eventDate?: string }>) : [];
    const regDate = events.find((e) => e.eventAction === 'registration')?.eventDate;
    const expDate = events.find((e) => e.eventAction === 'expiration')?.eventDate;
    const now = Date.now();
    const ageDays = regDate ? Math.max(0, Math.round((now - Date.parse(regDate)) / 86_400_000)) : undefined;
    const daysUntilExpiry = expDate ? Math.round((Date.parse(expDate) - now) / 86_400_000) : undefined;
    let registrar: string | undefined;
    const entities = Array.isArray(rdapData.entities) ? (rdapData.entities as Array<{ roles?: string[]; vcardArray?: unknown[] }>) : [];
    const regEnt = entities.find((e) => Array.isArray(e.roles) && e.roles.includes('registrar'));
    if (Array.isArray(regEnt?.vcardArray?.[1])) {
      const fnRow = (regEnt!.vcardArray![1] as Array<unknown[]>).find((r) => r[0] === 'fn');
      if (fnRow?.[3]) registrar = String(fnRow[3]);
    }
    rdap = {
      registeredAt: regDate,
      expiresAt: expDate,
      ageDays: Number.isFinite(ageDays) ? ageDays : undefined,
      daysUntilExpiry: Number.isFinite(daysUntilExpiry) ? daysUntilExpiry : undefined,
      expiringSoon: typeof daysUntilExpiry === 'number' && daysUntilExpiry < 30,
      registrar
    };
  }

  // 3. Optional W3C Nu HTML5 & ARIA Conformance Validation
  let w3c: LiveDomainIntelResult['w3c'];
  if (options.runW3cValidator) {
    try {
      const w3Res = await fn(`https://validator.w3.org/nu/?doc=${encodeURIComponent(parsed.href)}&out=json`, {
        headers: { 'User-Agent': 'CodePulse-LiveAudit/3.1.7', Accept: 'application/json' },
        signal: AbortSignal.timeout(API_TIMEOUT_MS + 2000)
      });
      if (w3Res.ok) {
        const wJson = (await w3Res.json()) as {
          messages?: Array<{ type?: string; message?: string; lastLine?: number }>;
        };
        const msgs = (wJson.messages ?? []).slice(0, 20);
        w3c = {
          checked: true,
          errorCount: msgs.filter((m) => m.type === 'error').length,
          warningCount: msgs.filter((m) => m.type === 'info' || m.type === 'warning').length,
          messages: msgs.slice(0, 10).map((m) => ({
            type: String(m.type || 'info'),
            message: String(m.message || ''),
            lastLine: m.lastLine
          }))
        };
      }
    } catch {
      w3c = { checked: false, errorCount: 0, warningCount: 0, messages: [] };
    }
  }

  return {
    domain,
    dns: {
      hasSpf: Boolean(spfRecord),
      hasDmarc: Boolean(dmarcRecord),
      hasCaa: caaRecords.length > 0,
      hasIpv6: aaaaRecords.length > 0,
      spfRecord,
      dmarcRecord,
      caaCount: caaRecords.length
    },
    rdap,
    w3c
  };
}
