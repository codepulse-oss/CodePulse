import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import satisfies from 'spdx-satisfies';
import { toPosixPath } from '../utils/platform.js';

const PERMISSIVE_SPDX_ALLOWLIST = [
  'MIT',
  'Apache-2.0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Unlicense',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0'
];

export type SbomFormat = 'cyclonedx' | 'spdx';

export interface SbomComponent {
  ecosystem: 'npm' | 'pypi' | 'cargo' | 'golang';
  name: string;
  version: string;
  purl: string;
  license?: string;
  sourceFile: string;
}

export interface SbomLicenseConflict {
  packageName: string;
  version: string;
  license: string;
  reason: string;
}

export interface GeneratedSbomResult {
  format: SbomFormat;
  componentCount: number;
  manifestsScanned: string[];
  components: SbomComponent[];
  licenseBreakdown: Record<string, number>;
  licenseConflicts: SbomLicenseConflict[];
  document: Record<string, unknown>;
  serializedJson: string;
}

function makePurl(ecosystem: SbomComponent['ecosystem'], name: string, version: string): string {
  const cleanVer = version.replace(/^[^0-9A-Za-z]+/, '') || 'unknown';
  if (ecosystem === 'npm') {
    const encoded = name.startsWith('@') ? `%40${name.slice(1).replaceAll('@', '%40')}` : name;
    return `pkg:npm/${encoded}@${cleanVer}`;
  }
  return `pkg:${ecosystem}/${name}@${cleanVer}`;
}

async function collectLockComponents(repoPath: string): Promise<{ components: SbomComponent[]; manifests: string[] }> {
  const components: SbomComponent[] = [];
  const manifests: string[] = [];
  const seenPurls = new Set<string>();

  const pushComp = (comp: Omit<SbomComponent, 'purl'>) => {
    const purl = makePurl(comp.ecosystem, comp.name, comp.version);
    if (seenPurls.has(purl)) return;
    seenPurls.add(purl);
    components.push({ ...comp, purl });
  };

  // 1. npm package-lock.json (v2/v3 & v1)
  try {
    const lockRaw = await fs.readFile(path.join(repoPath, 'package-lock.json'), 'utf8');
    const lock = JSON.parse(lockRaw) as {
      packages?: Record<string, { version?: string; license?: string }>;
      dependencies?: Record<string, { version?: string }>;
    };
    manifests.push('package-lock.json');
    if (lock.packages) {
      for (const [pkgPath, meta] of Object.entries(lock.packages)) {
        if (!pkgPath || !meta?.version) continue;
        const idx = pkgPath.lastIndexOf('node_modules/');
        const name = idx >= 0 ? pkgPath.slice(idx + 'node_modules/'.length) : pkgPath;
        if (!name) continue;
        pushComp({
          ecosystem: 'npm',
          name,
          version: meta.version,
          ...(meta.license ? { license: meta.license } : {}),
          sourceFile: 'package-lock.json'
        });
      }
    } else if (lock.dependencies) {
      for (const [name, meta] of Object.entries(lock.dependencies)) {
        if (meta?.version) {
          pushComp({ ecosystem: 'npm', name, version: meta.version, sourceFile: 'package-lock.json' });
        }
      }
    }
  } catch {
    // Fallback to root package.json if no lockfile
    try {
      const pkgRaw = await fs.readFile(path.join(repoPath, 'package.json'), 'utf8');
      const pkg = JSON.parse(pkgRaw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      manifests.push('package.json');
      for (const [name, ver] of Object.entries({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) })) {
        pushComp({ ecosystem: 'npm', name, version: ver, sourceFile: 'package.json' });
      }
    } catch {
      // ignore
    }
  }

  // 2. Python requirements.txt & poetry.lock
  for (const pyFile of ['requirements.txt', 'requirements-dev.txt']) {
    try {
      const raw = await fs.readFile(path.join(repoPath, pyFile), 'utf8');
      manifests.push(pyFile);
      for (const line of raw.split(/\r?\n/)) {
        const clean = line.split('#')[0]?.trim() ?? '';
        const m = /^([A-Za-z0-9_.-]+)\s*(?:==|>=|~=)\s*([A-Za-z0-9_.*+-]+)/.exec(clean);
        if (m?.[1] && m[2]) {
          pushComp({ ecosystem: 'pypi', name: m[1], version: m[2], sourceFile: pyFile });
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Go go.sum / go.mod
  try {
    const raw = await fs.readFile(path.join(repoPath, 'go.sum'), 'utf8');
    manifests.push('go.sum');
    for (const line of raw.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) {
        const mod = parts[0]!;
        const ver = parts[1]!.replace(/\/go\.mod$/, '');
        pushComp({ ecosystem: 'golang', name: mod, version: ver, sourceFile: 'go.sum' });
      }
    }
  } catch {
    // ignore
  }

  // 4. Rust Cargo.lock
  try {
    const raw = await fs.readFile(path.join(repoPath, 'Cargo.lock'), 'utf8');
    manifests.push('Cargo.lock');
    const blockRe = /\[\[package\]\]\s*\r?\nname\s*=\s*"([^"]+)"\s*\r?\nversion\s*=\s*"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(raw)) !== null) {
      pushComp({ ecosystem: 'cargo', name: m[1]!, version: m[2]!, sourceFile: 'Cargo.lock' });
    }
  } catch {
    // ignore
  }

  return {
    components: components.slice(0, 1500),
    manifests: manifests.map(toPosixPath)
  };
}

/**
 * Syft-inspired native Software Bill of Materials (CycloneDX v1.5 or SPDX v2.3) generator
 * directly from repository lockfiles and package manifests.
 */
export async function generateProjectSbom(options: {
  repoPath: string;
  repoName?: string;
  format?: SbomFormat;
}): Promise<GeneratedSbomResult> {
  const { repoPath, repoName = path.basename(repoPath) || 'workspace', format = 'cyclonedx' } = options;
  const { components, manifests } = await collectLockComponents(repoPath);
  const timestamp = new Date().toISOString();

  let document: Record<string, unknown>;
  if (format === 'spdx') {
    document = {
      spdxVersion: 'SPDX-2.3',
      dataLicense: 'CC0-1.0',
      SPDXID: 'SPDXRef-DOCUMENT',
      name: `${repoName}-sbom`,
      documentNamespace: `https://github.com/codepulse-oss/CodePulse/spdx/${crypto.randomUUID()}`,
      creationInfo: {
        created: timestamp,
        creators: ['Tool: CodePulse-SBOM-Generator-3.2.0']
      },
      packages: components.map((c, idx) => ({
        name: c.name,
        SPDXID: `SPDXRef-Package-${idx + 1}`,
        versionInfo: c.version,
        downloadLocation: 'NOASSERTION',
        licenseConcluded: c.license || 'NOASSERTION',
        externalRefs: [
          {
            referenceCategory: 'PACKAGE-MANAGER',
            referenceType: 'purl',
            referenceLocator: c.purl
          }
        ]
      }))
    };
  } else {
    document = {
      bomFormat: 'CycloneDX',
      specVersion: '1.5',
      serialNumber: `urn:uuid:${crypto.randomUUID()}`,
      version: 1,
      metadata: {
        timestamp,
        tools: [{ vendor: 'CodePulse', name: 'codepulse-sbom', version: '3.2.0' }],
        component: {
          type: 'application',
          name: repoName
        }
      },
      components: components.map((c) => ({
        type: 'library',
        name: c.name,
        version: c.version,
        purl: c.purl,
        ...(c.license ? { licenses: [{ license: { id: c.license } }] } : {}),
        properties: [
          { name: 'codepulse:ecosystem', value: c.ecosystem },
          { name: 'codepulse:manifest', value: c.sourceFile }
        ]
      }))
    };
  }

  const licenseBreakdown: Record<string, number> = {};
  const licenseConflicts: SbomLicenseConflict[] = [];
  let rootLic = '';
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(repoPath, 'package.json'), 'utf8')) as { license?: string };
    rootLic = String(pkg.license || '').trim();
  } catch {
    // optional package.json
  }
  let rootPermissive = false;
  if (rootLic) {
    try {
      rootPermissive = satisfies(rootLic, PERMISSIVE_SPDX_ALLOWLIST);
    } catch {
      rootPermissive = /^(?:MIT|Apache-2\.0|ISC|BSD-2-Clause|BSD-3-Clause|Unlicense|0BSD)$/i.test(rootLic);
    }
  }

  for (const c of components) {
    const rawLic = (c.license || '').trim();
    const bucket = !rawLic
      ? 'Unknown'
      : /\bMIT\b/i.test(rawLic)
        ? 'MIT'
        : /\bApache-2\.0\b/i.test(rawLic)
          ? 'Apache-2.0'
          : /\bISC\b/i.test(rawLic)
            ? 'ISC'
            : /\bBSD/i.test(rawLic)
              ? 'BSD'
              : /\bAGPL/i.test(rawLic)
                ? 'AGPL'
                : /\bGPL/i.test(rawLic)
                  ? 'GPL'
                  : rawLic.slice(0, 32);
    licenseBreakdown[bucket] = (licenseBreakdown[bucket] ?? 0) + 1;
    if (rootPermissive && rawLic) {
      let spdxCompatible = false;
      try {
        spdxCompatible = satisfies(rawLic, PERMISSIVE_SPDX_ALLOWLIST);
      } catch {
        spdxCompatible = !(/\b(?:AGPL|GPL|SSPL|BSL|Elastic-2\.0)\b/i.test(rawLic));
      }
      if (!spdxCompatible && /\b(?:AGPL|GPL|LGPL|SSPL|BSL|Elastic-2\.0|MPL-2\.0|EPL|CDDL)\b/i.test(rawLic)) {
        licenseConflicts.push({
          packageName: c.name,
          version: c.version,
          license: rawLic,
          reason: `SPDX expression "${rawLic}" does not satisfy permissive license policy of "${rootLic}" repository`
        });
      }
    }
  }

  return {
    format,
    componentCount: components.length,
    manifestsScanned: manifests,
    components,
    licenseBreakdown,
    licenseConflicts,
    document,
    serializedJson: JSON.stringify(document, null, 2)
  };
}
