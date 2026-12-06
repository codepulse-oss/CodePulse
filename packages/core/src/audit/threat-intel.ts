import type { CodePulseDatabase } from '../db/database.js';
import type { SbomComponent } from '../sast/sbom-generator.js';

const CACHE_TTL_24H_MS = 86_400_000;
const API_TIMEOUT_MS = 4000;

export interface CveExploitIntel {
  cve: string;
  epssScore: number;
  epssPercentile: number;
  cisaKev: boolean;
  kevDueDate?: string;
  kevRansomwareUse?: string;
  exploitPriorityScore: number;
}

export interface OfficialCveRecord {
  cveId: string;
  state: string;
  description: string;
  cwes: string[];
  cvssScore?: number;
  cvssVector?: string;
  references: string[];
  cached?: boolean;
}

export interface SupplyChainPackageInsight {
  ecosystem: string;
  name: string;
  version: string;
  license?: string;
  deprecated?: boolean;
  githubRepo?: string;
  scorecardScore?: number;
}

export interface OpenSsfScorecardSummary {
  repoSlug: string;
  score: number;
  date?: string;
  checks: Record<string, number>;
}

async function fetchJsonWithCache<T>(options: {
  cacheKey: string;
  url: string;
  db?: CodePulseDatabase;
  fetchImpl?: typeof fetch;
  airGapMode?: boolean;
  ttlMs?: number;
}): Promise<T | null> {
  if (options.airGapMode || options.db?.getSetting<boolean>('network.airGapMode', false) === true) {
    return options.db?.getApiCache<T>(options.cacheKey) ?? null;
  }
  const cached = options.db?.getApiCache<T>(options.cacheKey);
  if (cached) return cached;

  const fn = options.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fn(options.url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'CodePulse-ThreatIntel/3.2.0' },
      signal: AbortSignal.timeout(API_TIMEOUT_MS)
    });
    if (!res.ok) return null;
    const json = (await res.json()) as T;
    options.db?.setApiCache(options.cacheKey, json, options.ttlMs ?? CACHE_TTL_24H_MS);
    return json;
  } catch {
    return null;
  }
}

/**
 * Prioritize CVEs using FIRST.org EPSS probability + CISA Known Exploited Vulnerabilities (KEV).
 */
export async function enrichCvesWithExploitRisk(options: {
  cves: string[];
  db?: CodePulseDatabase;
  fetchImpl?: typeof fetch;
  airGapMode?: boolean;
}): Promise<Map<string, CveExploitIntel>> {
  const uniqueCves = Array.from(
    new Set(
      options.cves
        .map((c) => c.trim().toUpperCase())
        .filter((c) => /^CVE-\d{4}-\d{4,}$/.test(c))
    )
  );

  const out = new Map<string, CveExploitIntel>();
  if (uniqueCves.length === 0) return out;

  // 1. Fetch/cache CISA KEV catalog (single small JSON cached 24h)
  const kevFeed = await fetchJsonWithCache<{
    vulnerabilities?: Array<{ cveID?: string; dueDate?: string; knownRansomwareCampaignUse?: string }>;
  }>({
    cacheKey: 'cisa:kev:v1',
    url: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
    db: options.db,
    fetchImpl: options.fetchImpl,
    airGapMode: options.airGapMode
  });
  const kevMap = new Map<string, { dueDate?: string; ransomware?: string }>();
  for (const item of kevFeed?.vulnerabilities ?? []) {
    if (item.cveID) {
      kevMap.set(item.cveID.toUpperCase(), {
        dueDate: item.dueDate,
        ransomware: item.knownRansomwareCampaignUse
      });
    }
  }

  // 2. Query FIRST.org EPSS in chunks of 60 CVEs per request (no silent CVE cap)
  const epssMap = new Map<string, { epss: number; percentile: number }>();
  for (let idx = 0; idx < uniqueCves.length; idx += 60) {
    const wave = uniqueCves.slice(idx, idx + 60);
    const batchKey = `epss:v1:${wave.join(',')}`;
    const epssRes = await fetchJsonWithCache<{
      data?: Array<{ cve?: string; epss?: string; percentile?: string }>;
    }>({
      cacheKey: batchKey,
      url: `https://api.first.org/data/v1/epss?cve=${encodeURIComponent(wave.join(','))}`,
      db: options.db,
      fetchImpl: options.fetchImpl,
      airGapMode: options.airGapMode
    });
    for (const row of epssRes?.data ?? []) {
      if (row.cve) {
        epssMap.set(row.cve.toUpperCase(), {
          epss: Number(row.epss ?? 0) || 0,
          percentile: Number(row.percentile ?? 0) || 0
        });
      }
    }
  }

  for (const cve of uniqueCves) {
    const kevHit = kevMap.get(cve);
    const epssHit = epssMap.get(cve);
    const epssScore = epssHit?.epss ?? 0;
    const epssPercentile = epssHit?.percentile ?? 0;
    const cisaKev = Boolean(kevHit);
    const exploitPriorityScore = Math.min(
      100,
      Math.round((cisaKev ? 60 : 0) + epssScore * 40)
    );
    out.set(cve, {
      cve,
      epssScore,
      epssPercentile,
      cisaKev,
      kevDueDate: kevHit?.dueDate,
      kevRansomwareUse: kevHit?.ransomware,
      exploitPriorityScore
    });
  }

  return out;
}

/**
 * Authoritative CVE.org MITRE Record lookup (24h cached).
 */
export async function fetchOfficialCveRecord(
  cveId: string,
  options: { db?: CodePulseDatabase; fetchImpl?: typeof fetch; airGapMode?: boolean } = {}
): Promise<OfficialCveRecord | null> {
  const clean = cveId.trim().toUpperCase();
  if (!/^CVE-\d{4}-\d{4,}$/.test(clean)) return null;

  const raw = await fetchJsonWithCache<{
    cveMetadata?: { cveId?: string; state?: string };
    containers?: {
      cna?: {
        descriptions?: Array<{ lang?: string; value?: string }>;
        problemTypes?: Array<{ descriptions?: Array<{ cweId?: string; description?: string }> }>;
        metrics?: Array<{ cvssV3_1?: { baseScore?: number; vectorString?: string }; cvssV3_0?: { baseScore?: number; vectorString?: string } }>;
        references?: Array<{ url?: string }>;
      };
    };
  }>({
    cacheKey: `cveorg:v1:${clean}`,
    url: `https://cveawg.mitre.org/api/cve/${encodeURIComponent(clean)}`,
    db: options.db,
    fetchImpl: options.fetchImpl,
    airGapMode: options.airGapMode
  });
  if (!raw?.cveMetadata) return null;

  const cna = raw.containers?.cna;
  const desc =
    cna?.descriptions?.find((d) => (d.lang || '').startsWith('en'))?.value ||
    cna?.descriptions?.[0]?.value ||
    'No description available in CVE.org record.';
  const cwes: string[] = [];
  for (const pt of cna?.problemTypes ?? []) {
    for (const d of pt.descriptions ?? []) {
      if (d.cweId) cwes.push(d.cweId);
    }
  }
  const cvssMetric = cna?.metrics?.[0]?.cvssV3_1 || cna?.metrics?.[0]?.cvssV3_0;
  return {
    cveId: raw.cveMetadata.cveId || clean,
    state: raw.cveMetadata.state || 'PUBLISHED',
    description: desc,
    cwes: Array.from(new Set(cwes)),
    cvssScore: cvssMetric?.baseScore,
    cvssVector: cvssMetric?.vectorString,
    references: (cna?.references ?? []).map((r) => String(r.url || '')).filter(Boolean).slice(0, 8)
  };
}

/**
 * Query OpenSSF Scorecard for a GitHub `owner/repo` slug (0–10 security health score).
 */
export async function fetchOpenSsfScorecard(
  repoSlug: string,
  options: { db?: CodePulseDatabase; fetchImpl?: typeof fetch; airGapMode?: boolean } = {}
): Promise<OpenSsfScorecardSummary | null> {
  const cleanSlug = repoSlug.trim().replace(/^github\.com\//i, '');
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleanSlug)) return null;

  const data = await fetchJsonWithCache<{
    date?: string;
    score?: number;
    checks?: Array<{ name?: string; score?: number }>;
  }>({
    cacheKey: `openssf:v1:${cleanSlug.toLowerCase()}`,
    url: `https://api.securityscorecards.dev/projects/github.com/${cleanSlug}`,
    db: options.db,
    fetchImpl: options.fetchImpl,
    airGapMode: options.airGapMode
  });
  if (!data || typeof data.score !== 'number') return null;

  const checks: Record<string, number> = {};
  const wanted = new Set(['Vulnerabilities', 'Maintained', 'Branch-Protection', 'Signed-Releases', 'Code-Review']);
  for (const ch of data.checks ?? []) {
    if (ch.name && wanted.has(ch.name) && typeof ch.score === 'number') {
      checks[ch.name] = ch.score;
    }
  }
  return {
    repoSlug: cleanSlug,
    score: Math.round(data.score * 10) / 10,
    date: data.date,
    checks
  };
}

/**
 * Query Google deps.dev + OpenSSF Scorecard for top SBOM dependencies.
 */
export async function auditSupplyChainTrust(options: {
  components: SbomComponent[];
  repoSlug?: string;
  db?: CodePulseDatabase;
  fetchImpl?: typeof fetch;
  airGapMode?: boolean;
}): Promise<{
  packageInsights: SupplyChainPackageInsight[];
  repoScorecard: OpenSsfScorecardSummary | null;
}> {
  const repoScorecard = options.repoSlug
    ? await fetchOpenSsfScorecard(options.repoSlug, options)
    : null;

  const systemMap: Record<SbomComponent['ecosystem'], string> = {
    npm: 'npm',
    pypi: 'pypi',
    cargo: 'cargo',
    golang: 'go'
  };

  const sample = options.components.slice(0, 12);
  const insights = await Promise.all(
    sample.map(async (c): Promise<SupplyChainPackageInsight> => {
      const sys = systemMap[c.ecosystem] || 'npm';
      const meta = await fetchJsonWithCache<{
        versions?: Array<{
          versionKey?: { version?: string };
          isDefault?: boolean;
          isDeprecated?: boolean;
          licenses?: string[];
          relatedProjects?: Array<{ projectKey?: { id?: string } }>;
        }>;
      }>({
        cacheKey: `depsdev:v1:${sys}:${c.name}`,
        url: `https://api.deps.dev/v3alpha/systems/${sys}/packages/${encodeURIComponent(c.name)}`,
        db: options.db,
        fetchImpl: options.fetchImpl,
        airGapMode: options.airGapMode
      });
      const verMatch =
        meta?.versions?.find((v) => v.versionKey?.version === c.version) ||
        meta?.versions?.find((v) => v.isDefault) ||
        meta?.versions?.[meta.versions.length - 1];
      const ghId = verMatch?.relatedProjects
        ?.map((p) => p.projectKey?.id || '')
        .find((id) => /^github\.com\//i.test(id));
      const ghSlug = ghId ? ghId.replace(/^github\.com\//i, '') : undefined;
      const sc = ghSlug ? await fetchOpenSsfScorecard(ghSlug, options) : null;
      return {
        ecosystem: c.ecosystem,
        name: c.name,
        version: c.version,
        license: c.license || verMatch?.licenses?.[0],
        deprecated: Boolean(verMatch?.isDeprecated),
        githubRepo: ghSlug,
        scorecardScore: sc?.score
      };
    })
  );

  return {
    packageInsights: insights,
    repoScorecard
  };
}
