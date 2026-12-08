import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch as undiciFetch, type Dispatcher } from 'undici';

function expandIpv6Hextets(host: string): number[] | null {
  if (!host.includes(':')) return null;
  let work = host;
  // Convert trailing dotted-quad embedded IPv4 (e.g. ::ffff:127.0.0.1) to 2 hextets
  const dottedTail = /:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(work);
  if (dottedTail) {
    const a = Number(dottedTail[1]);
    const b = Number(dottedTail[2]);
    const c = Number(dottedTail[3]);
    const d = Number(dottedTail[4]);
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) return null;
    const h1 = ((a << 8) | b).toString(16);
    const h2 = ((c << 8) | d).toString(16);
    work = work.slice(0, dottedTail.index! + 1) + `${h1}:${h2}`;
  }
  const halves = work.split('::');
  if (halves.length > 2) return null;
  const parseGroup = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/i.test(t)) return null;
      out.push(parseInt(t, 16));
    }
    return out;
  };
  const left = parseGroup(halves[0] ?? '');
  const right = halves.length === 2 ? parseGroup(halves[1] ?? '') : [];
  if (!left || !right) return null;
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv4Tuple(a: number, b: number, c: number, d: number): boolean {
  if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 255 && b === 255 && c === 255 && d === 255) return true;
  return false;
}

export function isBlockedPrivateOrMetadataIp(host: string): boolean {
  const clean = host.toLowerCase().trim().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  if (!clean) return true;
  if (
    clean === '0.0.0.0' ||
    clean === '::' ||
    clean === '100.100.100.200' ||
    clean === 'instance-data' ||
    clean === 'metadata.google.internal' ||
    clean === 'metadata.azure.internal' ||
    clean.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4Match) {
    return isBlockedIpv4Tuple(
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4])
    );
  }
  const hextets = expandIpv6Hextets(clean);
  if (hextets) {
    // :: unspecified & ::1 loopback
    if (hextets.every((h) => h === 0)) return true;
    if (hextets.slice(0, 7).every((h) => h === 0) && hextets[7] === 1) return true;
    // IPv4-mapped (::ffff:a.b.c.d / ::ffff:7f00:1 / ::ffff:0:a.b.c.d) & IPv4-compatible (::a.b.c.d)
    const isV4Mapped =
      (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) ||
      (hextets.slice(0, 4).every((h) => h === 0) && hextets[4] === 0xffff && hextets[5] === 0);
    const isV4Compat = hextets.slice(0, 6).every((h) => h === 0);
    if (isV4Mapped || isV4Compat) {
      const a = (hextets[6]! >> 8) & 0xff;
      const b = hextets[6]! & 0xff;
      const c = (hextets[7]! >> 8) & 0xff;
      const d = hextets[7]! & 0xff;
      return isBlockedIpv4Tuple(a, b, c, d);
    }
    const first = hextets[0]!;
    // ULA fc00::/7, Link-local fe80::/10, deprecated site-local fec0::/10, multicast ff00::/8
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xffc0) === 0xfec0) return true;
    if ((first & 0xff00) === 0xff00) return true;
  }
  return false;
}

export function isExplicitLoopbackHostname(host: string): boolean {
  const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

export interface LookupAddressRecord {
  address: string;
  family: 4 | 6;
}

export type CustomDnsResolver = (hostname: string) => Promise<LookupAddressRecord[]>;

async function defaultDnsLookupAll(hostname: string): Promise<LookupAddressRecord[]> {
  const ipVer = net.isIP(hostname);
  if (ipVer === 4 || ipVer === 6) {
    return [{ address: hostname, family: ipVer }];
  }
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({
    address: r.address,
    family: r.family === 6 ? 6 : 4
  }));
}

/**
 * Create an Undici Dispatcher (`Agent`) with custom `connect.lookup` hook that resolves DNS once,
 * verifies EVERY returned IP against private/loopback/metadata ranges (anti-DNS-rebinding),
 * and pins the validated IP directly to the TCP socket.
 */
export function createSsrfPinningAgent(options: {
  allowExplicitLoopback?: boolean;
  dnsLookup?: CustomDnsResolver;
} = {}): Agent {
  const allowLoopback = options.allowExplicitLoopback ?? true;
  const resolveHost = options.dnsLookup ?? defaultDnsLookupAll;

  return new Agent({
    connect: {
      lookup: (hostname, opts, callback) => {
        const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
        const explicitLoopback = isExplicitLoopbackHostname(cleanHost);
        if (explicitLoopback && !allowLoopback) {
          callback(new Error(`Blocked loopback host "${cleanHost}" by SSRF policy.`), '');
          return;
        }
        resolveHost(cleanHost)
          .then((addrs) => {
            if (!addrs || addrs.length === 0) {
              callback(new Error(`DNS lookup returned no addresses for "${cleanHost}"`), '');
              return;
            }
            for (const rec of addrs) {
              const blocked = isBlockedPrivateOrMetadataIp(rec.address);
              const permittedLoopback = explicitLoopback && allowLoopback && isExplicitLoopbackHostname(rec.address);
              if (blocked && !permittedLoopback) {
                callback(
                  new Error(
                    `Blocked SSRF/DNS-rebinding attempt: "${cleanHost}" resolved to restricted IP ${rec.address}`
                  ),
                  ''
                );
                return;
              }
            }
            const wantAll = Boolean((opts as { all?: boolean } | undefined)?.all);
            if (wantAll) {
              (callback as (err: NodeJS.ErrnoException | null, addresses: LookupAddressRecord[]) => void)(null, addrs);
            } else {
              callback(null, addrs[0]!.address, addrs[0]!.family);
            }
          })
          .catch((err) => {
            callback(err as NodeJS.ErrnoException, '');
          });
      }
    }
  });
}

export interface SsrfFetchOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  timeoutMs?: number;
  allowExplicitLoopback?: boolean;
  dnsLookup?: CustomDnsResolver;
  maxRedirects?: number;
}

export interface SsrfFetchResult {
  status: number;
  headers: Headers;
  finalUrl: string;
  redirectChain: Array<{ url: string; status: number }>;
  text: (maxBytes?: number) => Promise<string>;
}

/**
 * Perform HTTP/HTTPS fetch protected against DNS-rebinding & multi-hop redirect SSRF
 * via Undici `Agent` `connect.lookup` IP pinning.
 */
export async function safeFetchWithSsrfPinning(
  rawUrl: string,
  options: SsrfFetchOptions = {}
): Promise<SsrfFetchResult> {
  const maxRedirects = options.maxRedirects ?? 5;
  const allowLoopback = options.allowExplicitLoopback ?? true;

  const assertStaticUrlSafe = (urlStr: string): URL => {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported live URL protocol "${parsed.protocol}". Only http: and https: are allowed.`);
    }
    if (parsed.username || parsed.password) {
      throw new Error('URL credentials (user:pass@) are blocked for security.');
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const explicitLoopback = isExplicitLoopbackHostname(host);
    if (isBlockedPrivateOrMetadataIp(host) && !(allowLoopback && explicitLoopback)) {
      throw new Error(`Blocked internal/private or cloud metadata host "${host}" for SSRF safety.`);
    }
    return parsed;
  };

  let current = assertStaticUrlSafe(rawUrl);
  const agent = createSsrfPinningAgent({
    allowExplicitLoopback: allowLoopback,
    dnsLookup: options.dnsLookup
  });
  const redirectChain: Array<{ url: string; status: number }> = [];

  try {
    let lastRes: Awaited<ReturnType<typeof undiciFetch>> | null = null;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      try {
        lastRes = await undiciFetch(current.href, {
          method: options.method ?? 'GET',
          headers: options.headers,
          redirect: 'manual',
          dispatcher: agent as unknown as Dispatcher,
          signal: AbortSignal.timeout(options.timeoutMs ?? 12_000)
        });
      } catch (err) {
        const cause = (err as { cause?: unknown })?.cause;
        if (cause instanceof Error && /SSRF|DNS-rebinding|Blocked/i.test(cause.message)) {
          throw cause;
        }
        throw err;
      }
      if (lastRes.status >= 300 && lastRes.status < 400) {
        const loc = lastRes.headers.get('location');
        if (!loc) break;
        if (hop === maxRedirects) {
          throw new Error(`Exceeded maximum redirect depth (${maxRedirects} hops).`);
        }
        const next = assertStaticUrlSafe(new URL(loc, current.href).href);
        redirectChain.push({ url: current.href, status: lastRes.status });
        current = next;
        continue;
      }
      if (redirectChain.length > 0) {
        redirectChain.push({ url: current.href, status: lastRes.status });
      }
      break;
    }
    if (!lastRes) {
      throw new Error('No HTTP response received');
    }
    const finalResponse = lastRes;
    return {
      status: finalResponse.status,
      headers: finalResponse.headers as unknown as Headers,
      finalUrl: current.href,
      redirectChain,
      text: async (maxBytes = 1_500_000) => {
        const raw = await finalResponse.text();
        return raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
      }
    };
  } finally {
    await agent.close().catch(() => undefined);
  }
}
