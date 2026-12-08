import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { FindingCategory, FindingSeverity, NormalizedDiagnostic } from '../types/review.js';
import { stripJsonComments } from '../graph/semantic-resolver.js';
import { buildChildSafeEnv, runCommand } from '../utils/process.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

export interface RepoFormatProfile {
  tool: 'biome' | 'prettier' | 'default';
  singleQuote: boolean;
  semi: boolean;
  tabWidth: number;
  trailingComma: boolean;
}

function mapOxlintSeverity(sev: string | undefined): FindingSeverity {
  if (sev === 'error' || sev === 'deny') return 'high';
  if (sev === 'warning' || sev === 'warn') return 'medium';
  return 'low';
}

function inferOxlintCategory(code: string | undefined): FindingCategory {
  const c = (code ?? '').toLowerCase();
  if (/(security|eval|script|xss|injection|secret)/.test(c)) return 'security';
  if (/(async|await|promise)/.test(c)) return 'concurrency';
  if (/(perf|loop|spread|regex)/.test(c)) return 'performance';
  if (/(unused|dead)/.test(c)) return 'dead-code';
  if (/(a11y|aria|alt|jsx-a11y)/.test(c)) return 'accessibility';
  return 'logic';
}

function resolveOxlintScript(repoPath: string): string | null {
  const req = createRequire(import.meta.url);
  for (const candidate of [
    path.join(repoPath, 'node_modules', 'oxlint', 'bin', 'oxlint'),
    path.join(process.cwd(), 'node_modules', 'oxlint', 'bin', 'oxlint')
  ]) {
    try {
      req.resolve(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  try {
    const pkgPath = req.resolve('oxlint/package.json');
    return path.join(path.dirname(pkgPath), 'bin', 'oxlint');
  } catch {
    return null;
  }
}

/**
 * Ultra-fast zero-token Rust-powered `oxlint` (MIT) pass over JS/TS target files.
 */
export async function runOxlintOnFiles(options: {
  repoPath: string;
  files: string[];
}): Promise<{ diagnostics: NormalizedDiagnostic[]; executed: boolean; durationMs: number; scannedFiles: number; warning?: string }> {
  const startedAt = Date.now();
  const jsTsFiles = options.files.filter((f) => /\.(?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$/i.test(f));
  if (jsTsFiles.length === 0) return { diagnostics: [], executed: false, durationMs: 0, scannedFiles: 0 };

  const binScript = resolveOxlintScript(options.repoPath);
  if (!binScript) {
    return {
      diagnostics: [],
      executed: false,
      durationMs: Date.now() - startedAt,
      scannedFiles: 0,
      warning: 'oxlint binary script not resolved in workspace.'
    };
  }

  try {
    const diagnostics: NormalizedDiagnostic[] = [];
    for (let idx = 0; idx < jsTsFiles.length; idx += 100) {
      const wave = jsTsFiles.slice(idx, idx + 100);
      const res = await runCommand(
        process.execPath,
        [binScript, '--format', 'json', '--quiet', ...wave],
        {
          cwd: options.repoPath,
          timeoutMs: 25_000,
          env: buildChildSafeEnv(process.env, process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : undefined)
        }
      );
      const jsonText = res.stdout.trim();
      const firstBrace = jsonText.indexOf('{');
      const firstBracket = jsonText.indexOf('[');
      const startIdx =
        firstBrace >= 0 && firstBracket >= 0
          ? Math.min(firstBrace, firstBracket)
          : Math.max(firstBrace, firstBracket);
      if (startIdx < 0) continue;

      type OxlintItem = {
        message?: string;
        code?: string;
        severity?: string;
        help?: string;
        filename?: string;
        labels?: Array<{ span?: { line?: number; column?: number } }>;
      };
      const rawParsed = JSON.parse(jsonText.slice(startIdx)) as { diagnostics?: OxlintItem[] } | OxlintItem[];
      const diagList = Array.isArray(rawParsed) ? rawParsed : (rawParsed.diagnostics ?? []);

      for (const d of diagList) {
        if (!d.filename || !d.message) continue;
        const rel = path.isAbsolute(d.filename)
          ? toPosixPath(path.relative(options.repoPath, d.filename))
          : toPosixPath(d.filename);
        if (rel.startsWith('..')) continue;
        const lineStart = Math.max(1, d.labels?.[0]?.span?.line ?? 1);
        diagnostics.push({
          ruleId: d.code ? `CP-OXLINT:${d.code}` : 'CP-OXLINT',
          tool: 'oxlint',
          severity: mapOxlintSeverity(d.severity),
          category: inferOxlintCategory(d.code),
          file: rel,
          lineStart,
          lineEnd: lineStart,
          message: maskSecrets(d.message),
          ...(d.help ? { suggestion: maskSecrets(d.help) } : {})
        });
      }
    }

    return {
      diagnostics,
      executed: true,
      durationMs: Date.now() - startedAt,
      scannedFiles: jsTsFiles.length
    };
  } catch (err) {
    return {
      diagnostics: [],
      executed: false,
      durationMs: Date.now() - startedAt,
      scannedFiles: 0,
      warning: `oxlint skipped: ${(err as Error).message}`
    };
  }
}

/**
 * Auto-detect Biome or Prettier configuration so Auto-Fix patches match repository formatting rules cleanly.
 */
export async function detectRepoFormattingStyle(repoPath: string): Promise<RepoFormatProfile> {
  const profile: RepoFormatProfile = {
    tool: 'default',
    singleQuote: true,
    semi: true,
    tabWidth: 2,
    trailingComma: false
  };

  for (const name of ['biome.json', 'biome.jsonc']) {
    try {
      const raw = await fs.readFile(path.join(repoPath, name), 'utf8');
      const parsed = JSON.parse(stripJsonComments(raw)) as {
        formatter?: { indentWidth?: number };
        javascript?: { formatter?: { quoteStyle?: string; semicolons?: string; trailingCommas?: string } };
      };
      profile.tool = 'biome';
      if (parsed.formatter?.indentWidth) profile.tabWidth = parsed.formatter.indentWidth;
      if (parsed.javascript?.formatter?.quoteStyle === 'double') profile.singleQuote = false;
      if (parsed.javascript?.formatter?.semicolons === 'asNeeded') profile.semi = false;
      if (parsed.javascript?.formatter?.trailingCommas === 'all') profile.trailingComma = true;
      return profile;
    } catch {
      // continue
    }
  }

  for (const name of ['.prettierrc', '.prettierrc.json']) {
    try {
      const raw = await fs.readFile(path.join(repoPath, name), 'utf8');
      const parsed = JSON.parse(stripJsonComments(raw)) as {
        singleQuote?: boolean;
        semi?: boolean;
        tabWidth?: number;
        trailingComma?: string;
      };
      profile.tool = 'prettier';
      if (typeof parsed.singleQuote === 'boolean') profile.singleQuote = parsed.singleQuote;
      if (typeof parsed.semi === 'boolean') profile.semi = parsed.semi;
      if (typeof parsed.tabWidth === 'number') profile.tabWidth = parsed.tabWidth;
      if (parsed.trailingComma && parsed.trailingComma !== 'none') profile.trailingComma = true;
      return profile;
    } catch {
      // continue
    }
  }

  return profile;
}
