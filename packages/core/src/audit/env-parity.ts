import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { mapSeverityToTier, type ReviewFinding } from '../types/review.js';
import { resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface EnvParityResult {
  usedVarsCount: number;
  documentedVarsCount: number;
  undocumentedVars: string[];
  publicSecretExposures: Array<{ envName: string; file: string; line: number }>;
  findings: ReviewFinding[];
}

const IGNORED_RUNTIME_ENVS = new Set([
  'NODE_ENV',
  'PORT',
  'HOST',
  'HOME',
  'PATH',
  'PWD',
  'CI',
  'TZ',
  'DEBUG',
  'NODE_TEST_CONTEXT',
  'npm_package_version'
]);

const SENSITIVE_PUBLIC_NAME_RE = /(?:SECRET|PRIVATE_KEY|SERVICE_ROLE|DATABASE_URL|ADMIN_KEY|PASSWORD|API_SECRET|WEBHOOK_SECRET)/i;

function makeEnvId(seed: string): string {
  return `envp-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 10)}`;
}

/**
 * Pillar 4: Environment & Deploy Config Parity Scanner.
 * Cross-checks all `process.env.*`, `import.meta.env.*`, and `os.environ` references in code
 * against `.env.example`, `vercel.json`, `Dockerfile`, `docker-compose.yml`, & `.github/workflows/*.yml`.
 */
export async function runEnvConfigParityAudit(options: {
  repoPath: string;
  files: string[];
}): Promise<EnvParityResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const normalizedFiles = options.files.map(toPosixPath);
  const documentedVars = new Set<string>();
  const usedVars = new Map<string, { file: string; line: number }>();
  const publicSecretExposures: Array<{ envName: string; file: string; line: number }> = [];
  const findings: ReviewFinding[] = [];

  // 1. Collect declared env vars across `.env.example`, deploy configs, CI workflows, Dockerfiles
  const configCandidates = normalizedFiles.filter((f) =>
    /(?:^|\/)(?:\.env(?:\.[A-Za-z0-9_-]+)?|vercel\.json|Dockerfile[^/]*|docker-compose\.ya?ml)$/i.test(f) ||
    /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(f)
  );

  for (const rel of configCandidates) {
    const text = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8').catch(() => '');
    if (!text) continue;
    for (const m of text.matchAll(/(?:^|\s|["'])([A-Z][A-Z0-9_]{2,})\s*[:=]/gm)) {
      if (m[1]) documentedVars.add(m[1]);
    }
    for (const m of text.matchAll(/secrets\.([A-Z][A-Z0-9_]{2,})/g)) {
      if (m[1]) documentedVars.add(m[1]);
    }
  }

  // Also allow checking `.env.example` directly even if gitignored/unlisted in `files`
  for (const fallbackCfg of ['.env.example', '.env.local.example', 'vercel.json', 'Dockerfile', 'docker-compose.yml']) {
    if (configCandidates.includes(fallbackCfg)) continue;
    const text = await fs.readFile(safeResolveInside(safeRoot, fallbackCfg), 'utf8').catch(() => '');
    if (!text) continue;
    for (const m of text.matchAll(/(?:^|\s|["'])([A-Z][A-Z0-9_]{2,})\s*[:=]/gm)) {
      if (m[1]) documentedVars.add(m[1]);
    }
  }

  // 2. Collect all env usages in non-test source files
  const srcFiles = normalizedFiles.filter(
    (f) => /\.(ts|tsx|js|jsx|mjs|cjs|py|go)$/i.test(f) && !/(?:__tests__|tests?|e2e|benchmarks?|\.test\.|\.spec\.)/i.test(f)
  );

  for (const rel of srcFiles) {
    const text = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8').catch(() => '');
    if (!text) continue;
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;

      const refs = [
        ...line.matchAll(/process\.env\.([A-Z][A-Z0-9_]{2,})/g),
        ...line.matchAll(/import\.meta\.env\.([A-Z][A-Z0-9_]{2,})/g),
        ...line.matchAll(/os\.(?:getenv|environ\.get)\s*\(\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g)
      ];
      for (const m of refs) {
        const name = m[1];
        if (!name || IGNORED_RUNTIME_ENVS.has(name)) continue;

        if (!usedVars.has(name)) {
          usedVars.set(name, { file: rel, line: i + 1 });
        }

        // Catch server secret leaked into client bundle prefix (NEXT_PUBLIC_ / VITE_ / EXPO_PUBLIC_)
        if (/^(?:NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|PUBLIC_)/.test(name) && SENSITIVE_PUBLIC_NAME_RE.test(name)) {
          publicSecretExposures.push({ envName: name, file: rel, line: i + 1 });
          findings.push({
            id: makeEnvId(`public-secret:${rel}:${i + 1}:${name}`),
            severity: 'critical',
            tier: mapSeverityToTier('critical'),
            confidence: 0.95,
            category: 'security',
            title: `[Env Parity] Private secret identifier exposed via public prefix "${name}"`,
            body: `Client-bundled prefix variable \`${name}\` at \`${rel}:${i + 1}\` embeds sensitive server credentials directly into browser JavaScript.`,
            file: rel,
            line_start: i + 1,
            line_end: i + 1,
            source: 'sast',
            rule_id: 'CP-ENV-PUBLIC-SECRET',
            cwe: 'CWE-200',
            blast_radius: { risk_score: 94, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: `Rename \`${name}\` without \`NEXT_PUBLIC_\`/\`VITE_\` prefix and read it strictly inside server routes.`,
            status: 'open'
          });
        }
      }
    }
  }

  const undocumentedVars: string[] = [];
  if (documentedVars.size > 0) {
    for (const [envName, loc] of usedVars.entries()) {
      if (!documentedVars.has(envName)) {
        undocumentedVars.push(envName);
        if (findings.length < 25) {
          findings.push({
            id: makeEnvId(`undoc-env:${envName}`),
            severity: 'low',
            tier: mapSeverityToTier('low'),
            confidence: 0.8,
            category: 'env-config',
            title: `[Env Parity] Variable "${envName}" missing from .env.example / deploy configs`,
            body: `Code in \`${loc.file}:${loc.line}\` reads \`${envName}\`, but no \`.env.example\`, workflow, or deploy config declares it.`,
            file: loc.file,
            line_start: loc.line,
            line_end: loc.line,
            source: 'ast',
            rule_id: 'CP-ENV-UNDOCUMENTED',
            blast_radius: { risk_score: 35, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: `Document \`${envName}=\` in \`.env.example\` and deployment environment settings.`,
            status: 'open'
          });
        }
      }
    }
  }

  return {
    usedVarsCount: usedVars.size,
    documentedVarsCount: documentedVars.size,
    undocumentedVars,
    publicSecretExposures,
    findings
  };
}
