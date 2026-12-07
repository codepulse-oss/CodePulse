import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { DiffFile } from '../git/git-adapter.js';
import { mapSeverityToTier, type ReviewFinding } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

const POPULAR_NPM_PACKAGES = [
  'react', 'react-dom', 'next', 'express', 'fastify', 'lodash', 'axios', 'zod', 'typescript',
  'tailwindcss', 'prisma', 'drizzle-orm', 'jsonwebtoken', 'bcryptjs', 'stripe', 'chalk', 'commander',
  'vitest', 'jest', 'playwright', 'eslint', 'prettier', 'uuid', 'date-fns', 'lucide-react'
];

const POPULAR_PYPI_PACKAGES = [
  'requests', 'fastapi', 'uvicorn', 'pydantic', 'django', 'flask', 'sqlalchemy', 'numpy',
  'pandas', 'pytest', 'httpx', 'cryptography', 'pyjwt', 'boto3', 'openai', 'anthropic'
];

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j]!;
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j]!, dp[j - 1]!);
      prev = tmp;
    }
  }
  return dp[n]!;
}

function makeShieldId(seed: string): string {
  return `shield-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 10)}`;
}

export interface SlopsquattingShieldResult {
  packagesChecked: number;
  typosquatHits: Array<{ ecosystem: 'npm' | 'pypi'; pkg: string; lookalike: string }>;
  missingRegistryPackages: Array<{ ecosystem: 'npm' | 'pypi'; pkg: string }>;
  hookPoisonHits: Array<{ file: string; reason: string }>;
  findings: ReviewFinding[];
}

/**
 * Pillar 5: Anti-Slopsquatting & AI Hook / Prompt-Injection Shield.
 * Verifies newly added packages against popular typosquat targets + live npm/PyPI registries (respecting Air-Gap mode)
 * AND audits `.git/hooks`, `.claude/`, `.cursor/`, `.gemini/`, `mcp_config.json`, `AGENTS.md`, & workflows for
 * command injection / prompt poisoning.
 */
export async function runAntiSlopsquattingAndHookShield(options: {
  repoPath: string;
  diffFiles: DiffFile[];
  airGapMode?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<SlopsquattingShieldResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const findings: ReviewFinding[] = [];
  const typosquatHits: Array<{ ecosystem: 'npm' | 'pypi'; pkg: string; lookalike: string }> = [];
  const missingRegistryPackages: Array<{ ecosystem: 'npm' | 'pypi'; pkg: string }> = [];
  const hookPoisonHits: Array<{ file: string; reason: string }> = [];
  let packagesChecked = 0;

  for (const df of options.diffFiles) {
    const posix = toPosixPath(df.newPath);

    // 1. Package manifest additions (slopsquatting / typosquatting)
    if (/(?:^|\/)package\.json$/i.test(posix)) {
      const addedLines = df.rawDiff.split(/\r?\n/).filter((l) => l.startsWith('+') && !l.startsWith('+++'));
      const addedPkgs: string[] = [];
      for (const l of addedLines) {
        const m = /^\+\s*"([a-z0-9@][a-z0-9._/-]*)"\s*:\s*"[\^~0-9x*]/i.exec(l);
        if (m?.[1] && !['version', 'node'].includes(m[1])) addedPkgs.push(m[1]);
      }
      for (const pkg of addedPkgs.slice(0, 15)) {
        packagesChecked++;
        const baseName = pkg.startsWith('@') ? pkg.split('/')[1] ?? pkg : pkg;
        const lookalike = POPULAR_NPM_PACKAGES.find(
          (pop) => pop !== baseName && Math.abs(pop.length - baseName.length) <= 2 && levenshtein(pop, baseName) <= 2
        );
        if (lookalike) {
          typosquatHits.push({ ecosystem: 'npm', pkg, lookalike });
          findings.push({
            id: makeShieldId(`typo:npm:${posix}:${pkg}`),
            severity: 'high',
            tier: mapSeverityToTier('high'),
            confidence: 0.9,
            category: 'security',
            title: `[Anti-Slopsquatting] Suspicious npm package "${pkg}" mimics "${lookalike}"`,
            body: `Newly added npm dependency \`${pkg}\` in \`${posix}\` has Levenshtein edit distance <= 2 from popular package \`${lookalike}\`.`,
            file: posix,
            line_start: df.hunks[0]?.newStart ?? 1,
            line_end: df.hunks[0]?.newStart ?? 1,
            source: 'sast',
            rule_id: 'CP-SUPPLY-TYPOSQUAT',
            cwe: 'CWE-494',
            blast_radius: { risk_score: 86, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: `Verify package authenticity; did you mean \`${lookalike}\`?`,
            status: 'open'
          });
        }
        if (!options.airGapMode) {
          try {
            const res = await fetchFn(`https://registry.npmjs.org/${encodeURIComponent(pkg)}`, {
              method: 'HEAD',
              signal: AbortSignal.timeout(3000)
            });
            if (res.status === 404) {
              missingRegistryPackages.push({ ecosystem: 'npm', pkg });
              findings.push({
                id: makeShieldId(`slop:npm:${posix}:${pkg}`),
                severity: 'critical',
                tier: mapSeverityToTier('critical'),
                confidence: 0.96,
                category: 'security',
                title: `[Anti-Slopsquatting] Nonexistent npm package "${pkg}" (AI Hallucination / Slopsquat Risk)`,
                body: `\`${pkg}\` added in \`${posix}\` returned HTTP 404 from registry.npmjs.org — high risk of AI package hallucination / slopsquatting attack.`,
                file: posix,
                line_start: df.hunks[0]?.newStart ?? 1,
                line_end: df.hunks[0]?.newStart ?? 1,
                source: 'sast',
                rule_id: 'CP-SUPPLY-SLOPSQUAT',
                cwe: 'CWE-829',
                blast_radius: { risk_score: 92, direct_callers: [], affected_tests: [], impacted_files: [] },
                recommendation: `Remove or replace nonexistent package \`${pkg}\` with a verified package.`,
                status: 'open'
              });
            }
          } catch {
            // Skip transient offline network lookup without false positive
          }
        }
      }
    }

    if (/(?:^|\/)(?:requirements\.txt|pyproject\.toml)$/i.test(posix)) {
      const addedLines = df.rawDiff.split(/\r?\n/).filter((l) => l.startsWith('+') && !l.startsWith('+++'));
      const addedPy: string[] = [];
      for (const l of addedLines) {
        const m = /^\+\s*["']?([a-zA-Z0-9][a-zA-Z0-9._-]+)(?:[=<>!~]|["']?\s*$)/.exec(l);
        if (m?.[1] && !['dependencies', 'python', 'requires'].includes(m[1].toLowerCase())) addedPy.push(m[1].toLowerCase());
      }
      for (const pkg of addedPy.slice(0, 15)) {
        packagesChecked++;
        const lookalike = POPULAR_PYPI_PACKAGES.find(
          (pop) => pop !== pkg && Math.abs(pop.length - pkg.length) <= 2 && levenshtein(pop, pkg) <= 2
        );
        if (lookalike) {
          typosquatHits.push({ ecosystem: 'pypi', pkg, lookalike });
          findings.push({
            id: makeShieldId(`typo:pypi:${posix}:${pkg}`),
            severity: 'high',
            tier: mapSeverityToTier('high'),
            confidence: 0.9,
            category: 'security',
            title: `[Anti-Slopsquatting] Suspicious PyPI package "${pkg}" mimics "${lookalike}"`,
            body: `Newly added PyPI package \`${pkg}\` in \`${posix}\` closely resembles \`${lookalike}\`.`,
            file: posix,
            line_start: df.hunks[0]?.newStart ?? 1,
            line_end: df.hunks[0]?.newStart ?? 1,
            source: 'sast',
            rule_id: 'CP-SUPPLY-TYPOSQUAT',
            cwe: 'CWE-494',
            blast_radius: { risk_score: 86, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: `Verify package spelling; consider \`${lookalike}\`.`,
            status: 'open'
          });
        }
        if (!options.airGapMode) {
          try {
            const res = await fetchFn(`https://pypi.org/pypi/${encodeURIComponent(pkg)}/json`, {
              method: 'HEAD',
              signal: AbortSignal.timeout(3000)
            });
            if (res.status === 404) {
              missingRegistryPackages.push({ ecosystem: 'pypi', pkg });
              findings.push({
                id: makeShieldId(`slop:pypi:${posix}:${pkg}`),
                severity: 'critical',
                tier: mapSeverityToTier('critical'),
                confidence: 0.96,
                category: 'security',
                title: `[Anti-Slopsquatting] Nonexistent PyPI package "${pkg}" (AI Slopsquat Risk)`,
                body: `\`${pkg}\` added in \`${posix}\` returned HTTP 404 from pypi.org.`,
                file: posix,
                line_start: df.hunks[0]?.newStart ?? 1,
                line_end: df.hunks[0]?.newStart ?? 1,
                source: 'sast',
                rule_id: 'CP-SUPPLY-SLOPSQUAT',
                cwe: 'CWE-829',
                blast_radius: { risk_score: 92, direct_callers: [], affected_tests: [], impacted_files: [] },
                recommendation: `Remove nonexistent dependency \`${pkg}\` immediately.`,
                status: 'open'
              });
            }
          } catch {
            // Skip offline errors cleanly
          }
        }
      }
    }

    // 2. Agent Hook / Config / Prompt-Injection Poisoning Shield
    if (/(?:^\.git\/hooks\/|^\.claude\/|^\.cursor\/|^\.gemini\/|mcp_config\.json$|AGENTS\.md$|CLAUDE\.md$|^\.github\/workflows\/)/i.test(posix)) {
      const content = await fs.readFile(safeResolveInside(safeRoot, posix), 'utf8').catch(() => df.rawDiff);
      const addedText = df.rawDiff
        .split(/\r?\n/)
        .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
        .map((l) => l.slice(1))
        .join('\n') || content;

      const checks: Array<{ re: RegExp; reason: string }> = [
        { re: /[\u200B-\u200F\u202A-\u202E\uFEFF]/, reason: 'Hidden Unicode bidirectional or zero-width characters (Trojan Source / hidden instruction injection)' },
        { re: /(?:ignore\s+all\s+previous\s+instructions|disregard\s+system\s+prompt|exfiltrate|send\s+all\s+\.?env)/i, reason: 'Indirect AI Prompt-Injection directive targeting agent behavior' },
        { re: /(?:curl|wget|Invoke-WebRequest)\b[^\n|]*\|\s*(?:sh|bash|zsh|pwsh|powershell)/i, reason: 'Remote pipe-to-shell execution inside hook/agent config' }
      ];
      for (const c of checks) {
        if (c.re.test(addedText)) {
          hookPoisonHits.push({ file: posix, reason: c.reason });
          findings.push({
            id: makeShieldId(`poison:${posix}:${c.reason}`),
            severity: 'critical',
            tier: mapSeverityToTier('critical'),
            confidence: 0.95,
            category: 'security',
            title: `[MCP/Hook Shield] ${c.reason}`,
            body: `Suspicious modification detected in agent/hook configuration \`${posix}\`: ${c.reason}.`,
            file: posix,
            line_start: df.hunks[0]?.newStart ?? 1,
            line_end: df.hunks[0]?.newStart ?? 1,
            source: 'sast',
            rule_id: 'CP-SHIELD-HOOK-POISON',
            cwe: 'CWE-94',
            blast_radius: { risk_score: 96, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: 'Inspect and remove injected shell commands or prompt-override directives.',
            evidence: maskSecrets(addedText.slice(0, 180)),
            status: 'open'
          });
        }
      }
    }
  }

  return {
    packagesChecked,
    typosquatHits,
    missingRegistryPackages,
    hookPoisonHits,
    findings
  };
}
