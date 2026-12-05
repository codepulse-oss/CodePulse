import fs from 'node:fs/promises';
import path from 'node:path';
import type { CodePulseDatabase } from '../db/database.js';
import type { NormalizedDiagnostic } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';
import { enrichCvesWithExploitRisk } from '../audit/threat-intel.js';

export interface DependencyQuery {
  ecosystem: 'npm' | 'PyPI' | 'Go' | 'crates.io';
  name: string;
  version: string;
  manifestFile: string;
  line: number;
}

interface OsvVulnerability {
  id: string;
  summary?: string;
  aliases?: string[];
  severity?: Array<{ type: string; score: string }>;
  affected?: Array<{
    package?: { name?: string };
    ranges?: Array<{ events?: Array<{ fixed?: string }> }>;
  }>;
}

async function findLineOf(content: string, needle: string): Promise<number> {
  const idx = content.indexOf(needle);
  if (idx < 0) return 1;
  return content.slice(0, idx).split(/\r?\n/).length;
}

/**
 * Parse dependency manifests (`package-lock.json`, `package.json`, `requirements.txt`,
 * `go.mod`, `Cargo.lock`) into OSV batch query items.
 */
export async function collectDependenciesForOsv(repoPath: string): Promise<DependencyQuery[]> {
  const deps: DependencyQuery[] = [];
  const seen = new Set<string>();

  const pushDep = (item: DependencyQuery) => {
    const key = `${item.ecosystem}:${item.name}:${item.version}`;
    if (!seen.has(key) && item.version && !/[*^~<>x]/.test(item.version)) {
      seen.add(key);
      deps.push(item);
    }
  };

  // 1. package-lock.json
  try {
    const raw = await fs.readFile(path.join(repoPath, 'package-lock.json'), 'utf8');
    const lock = JSON.parse(raw) as {
      packages?: Record<string, { version?: string }>;
      dependencies?: Record<string, { version?: string }>;
    };
    if (lock.packages) {
      for (const [pkgPath, meta] of Object.entries(lock.packages)) {
        if (!pkgPath || !meta.version) continue;
        const idx = pkgPath.lastIndexOf('node_modules/');
        const name = idx >= 0 ? pkgPath.slice(idx + 'node_modules/'.length) : pkgPath;
        if (!name) continue;
        pushDep({
          ecosystem: 'npm',
          name,
          version: meta.version,
          manifestFile: 'package-lock.json',
          line: await findLineOf(raw, `"${pkgPath}"`)
        });
      }
    } else if (lock.dependencies) {
      for (const [name, meta] of Object.entries(lock.dependencies)) {
        if (!meta.version) continue;
        pushDep({
          ecosystem: 'npm',
          name,
          version: meta.version,
          manifestFile: 'package-lock.json',
          line: await findLineOf(raw, `"${name}"`)
        });
      }
    }
  } catch {
    // Fallback to pinned package.json entries
    try {
      const raw = await fs.readFile(path.join(repoPath, 'package.json'), 'utf8');
      const pkg = JSON.parse(raw) as { dependencies?: Record<string, string> };
      for (const [name, ver] of Object.entries(pkg.dependencies ?? {})) {
        const clean = ver.replace(/^[~^=v]+/, '');
        if (/^\d+\.\d+\.\d+/.test(clean)) {
          pushDep({
            ecosystem: 'npm',
            name,
            version: clean,
            manifestFile: 'package.json',
            line: await findLineOf(raw, `"${name}"`)
          });
        }
      }
    } catch {
      // No npm manifest
    }
  }

  // 2. requirements.txt
  try {
    const raw = await fs.readFile(path.join(repoPath, 'requirements.txt'), 'utf8');
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^([A-Za-z0-9_.-]+)==([A-Za-z0-9_.-]+)/.exec((lines[i] ?? '').trim());
      if (m?.[1] && m?.[2]) {
        pushDep({
          ecosystem: 'PyPI',
          name: m[1],
          version: m[2],
          manifestFile: 'requirements.txt',
          line: i + 1
        });
      }
    }
  } catch {
    // No requirements.txt
  }

  // 3. go.mod
  try {
    const raw = await fs.readFile(path.join(repoPath, 'go.mod'), 'utf8');
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(?:require\s+)?([^\s]+)\s+v(\d+\.\d+\.\d+[^\s]*)/.exec((lines[i] ?? '').trim());
      if (m?.[1] && m?.[2]) {
        pushDep({
          ecosystem: 'Go',
          name: m[1],
          version: m[2],
          manifestFile: 'go.mod',
          line: i + 1
        });
      }
    }
  } catch {
    // No go.mod
  }

  // 4. Cargo.lock
  try {
    const raw = await fs.readFile(path.join(repoPath, 'Cargo.lock'), 'utf8');
    const re = /\[\[package\]\]\s+name\s*=\s*"([^"]+)"\s+version\s*=\s*"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      const line = raw.slice(0, m.index).split(/\r?\n/).length;
      pushDep({
        ecosystem: 'crates.io',
        name: m[1]!,
        version: m[2]!,
        manifestFile: 'Cargo.lock',
        line
      });
    }
  } catch {
    // No Cargo.lock
  }

  return deps;
}

/**
 * Zero-Token OSV Dependency CVE Scanner:
 * Queries `https://api.osv.dev/v1/querybatch` (with graceful offline fallback)
 * and maps known dependency CVEs + fixed versions to exact manifest lines.
 */
export async function scanDependenciesWithOsv(options: {
  repoPath: string;
  db?: CodePulseDatabase;
  airGapMode?: boolean;
  fetchImpl?: typeof fetch;
  maxBatch?: number;
}): Promise<{ diagnostics: NormalizedDiagnostic[]; checkedCount: number; offlineFallback: boolean }> {
  const { repoPath, db, airGapMode, fetchImpl = globalThis.fetch, maxBatch = 200 } = options;
  const deps = (await collectDependenciesForOsv(repoPath)).slice(0, maxBatch);
  if (deps.length === 0) {
    return { diagnostics: [], checkedCount: 0, offlineFallback: false };
  }
  if (airGapMode || db?.getSetting<boolean>('network.airGapMode', false) === true) {
    return { diagnostics: [], checkedCount: deps.length, offlineFallback: true };
  }

  try {
    const res = await fetchImpl('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        queries: deps.map((d) => ({
          package: { ecosystem: d.ecosystem, name: d.name },
          version: d.version
        }))
      })
    });
    if (!res.ok) {
      return { diagnostics: [], checkedCount: deps.length, offlineFallback: true };
    }

    const data = (await res.json()) as { results?: Array<{ vulns?: OsvVulnerability[] }> };
    const diagnostics: NormalizedDiagnostic[] = [];

    (data.results ?? []).forEach((item, idx) => {
      const dep = deps[idx];
      if (!dep || !item.vulns || item.vulns.length === 0) return;

      for (const vuln of item.vulns.slice(0, 3)) {
        const cve = vuln.aliases?.find((a) => a.startsWith('CVE-')) ?? vuln.id;
        let fixedVer: string | undefined;
        for (const aff of vuln.affected ?? []) {
          for (const range of aff.ranges ?? []) {
            for (const ev of range.events ?? []) {
              if (ev.fixed) fixedVer = ev.fixed;
            }
          }
        }

        const upgradeCmd = fixedVer
          ? dep.ecosystem === 'npm'
            ? `npm install ${dep.name}@${fixedVer}`
            : dep.ecosystem === 'PyPI'
              ? `pip install "${dep.name}>=${fixedVer}"`
              : dep.ecosystem === 'Go'
                ? `go get ${dep.name}@v${fixedVer}`
                : `cargo update -p ${dep.name}`
          : undefined;

        diagnostics.push({
          ruleId: cve,
          cveId: cve.startsWith('CVE-') ? cve : undefined,
          tool: 'osv-cve',
          severity: 'high',
          category: 'security',
          file: toPosixPath(dep.manifestFile),
          lineStart: dep.line,
          lineEnd: dep.line,
          message: `Vulnerable dependency "${dep.name}@${dep.version}" (${dep.ecosystem}): ${vuln.summary ?? cve}`,
          suggestion: fixedVer
            ? `Upgrade "${dep.name}" to >= ${fixedVer} to remediate ${cve}. Run: \`${upgradeCmd}\``
            : `Review ${cve} and upgrade "${dep.name}" to a patched release.`
        });
      }
    });

    // Enrich CVE diagnostics with FIRST.org EPSS probability + CISA KEV active exploitation status
    const cveIds = diagnostics.map((d) => d.cveId).filter((c): c is string => Boolean(c));
    if (cveIds.length > 0) {
      const riskMap = await enrichCvesWithExploitRisk({
        cves: cveIds,
        db,
        fetchImpl,
        airGapMode
      }).catch(() => new Map());
      for (const d of diagnostics) {
        if (!d.cveId) continue;
        const intel = riskMap.get(d.cveId);
        if (!intel) continue;
        d.epssScore = intel.epssScore;
        d.epssPercentile = intel.epssPercentile;
        d.cisaKev = intel.cisaKev;
        const epssPct = `${(intel.epssScore * 100).toFixed(1)}%`;
        if (intel.cisaKev) {
          d.severity = 'critical';
          d.message = `[🔥 CISA KEV: Actively Exploited | EPSS ${epssPct}] ${d.message}`;
        } else if (intel.epssScore >= 0.1) {
          d.message = `[EPSS ${epssPct}] ${d.message}`;
        }
      }
    }

    const licenseConflicts = await detectDependencyLicenseConflicts(repoPath);
    for (const conflict of licenseConflicts) {
      diagnostics.push({
        ruleId: 'CP-LIC-CONFLICT',
        tool: 'osv-license-audit',
        severity: 'medium',
        category: 'security',
        file: conflict.manifestFile,
        lineStart: 1,
        lineEnd: 1,
        cwe: 'CWE-1104',
        message: `Copyleft dependency license conflict: "${conflict.packageName}@${conflict.version}" uses ${conflict.license} inside permissive project (${conflict.projectLicense}).`,
        suggestion: `Replace "${conflict.packageName}" with a permissive alternative (MIT/Apache-2.0/ISC/BSD) or obtain commercial licensing.`
      });
    }

    return { diagnostics, checkedCount: deps.length, offlineFallback: false };
  } catch {
    return { diagnostics: [], checkedCount: deps.length, offlineFallback: true };
  }
}

export interface LicenseConflictInfo {
  packageName: string;
  version: string;
  license: string;
  projectLicense: string;
  manifestFile: string;
}

/**
 * Audit lockfile dependencies for copyleft license conflicts inside permissive repositories.
 */
export async function detectDependencyLicenseConflicts(repoPath: string): Promise<LicenseConflictInfo[]> {
  const conflicts: LicenseConflictInfo[] = [];
  let projectLicense = 'UNKNOWN';
  try {
    const rawPkg = await fs.readFile(path.join(repoPath, 'package.json'), 'utf8');
    const pkg = JSON.parse(rawPkg) as { license?: string };
    projectLicense = String(pkg.license || 'UNKNOWN').trim();
  } catch {
    return conflicts;
  }

  const isPermissiveProject = /^(?:MIT|Apache-2\.0|ISC|BSD-2-Clause|BSD-3-Clause|Unlicense|0BSD)$/i.test(projectLicense);
  if (!isPermissiveProject) return conflicts;

  try {
    const lockRaw = await fs.readFile(path.join(repoPath, 'package-lock.json'), 'utf8');
    const lock = JSON.parse(lockRaw) as { packages?: Record<string, { version?: string; license?: string }> };
    for (const [pkgKey, meta] of Object.entries(lock.packages ?? {})) {
      if (!pkgKey || !pkgKey.includes('node_modules/')) continue;
      const lic = String(meta?.license || '').trim();
      if (!lic) continue;
      if (/\b(?:AGPL|GPL|SSPL|EUPL|BSL|Elastic-2\.0|Commons-Clause)/i.test(lic) && !/\bLGPL/i.test(lic)) {
        const name = pkgKey.split('node_modules/').pop() || pkgKey;
        conflicts.push({
          packageName: name,
          version: String(meta?.version || '0.0.0'),
          license: lic,
          projectLicense,
          manifestFile: 'package-lock.json'
        });
      }
      if (conflicts.length >= 25) break;
    }
  } catch {
    // No package-lock.json available
  }
  return conflicts;
}
