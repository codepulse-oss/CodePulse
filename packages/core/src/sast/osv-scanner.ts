import fs from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedDiagnostic } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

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
  fetchImpl?: typeof fetch;
  maxBatch?: number;
}): Promise<{ diagnostics: NormalizedDiagnostic[]; checkedCount: number; offlineFallback: boolean }> {
  const { repoPath, fetchImpl = globalThis.fetch, maxBatch = 200 } = options;
  const deps = (await collectDependenciesForOsv(repoPath)).slice(0, maxBatch);
  if (deps.length === 0) {
    return { diagnostics: [], checkedCount: 0, offlineFallback: false };
  }

  try {
    const res = await fetchImpl('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

        diagnostics.push({
          ruleId: cve,
          tool: 'osv-cve',
          severity: 'high',
          category: 'security',
          file: toPosixPath(dep.manifestFile),
          lineStart: dep.line,
          lineEnd: dep.line,
          message: `Vulnerable dependency "${dep.name}@${dep.version}" (${dep.ecosystem}): ${vuln.summary ?? cve}`,
          suggestion: fixedVer
            ? `Upgrade "${dep.name}" to >= ${fixedVer} to remediate ${cve}.`
            : `Review ${cve} and upgrade "${dep.name}" to a patched release.`
        });
      }
    });

    return { diagnostics, checkedCount: deps.length, offlineFallback: false };
  } catch {
    return { diagnostics: [], checkedCount: deps.length, offlineFallback: true };
  }
}
