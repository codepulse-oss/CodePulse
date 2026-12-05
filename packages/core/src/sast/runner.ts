import fs from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedDiagnostic } from '../types/review.js';
import { commandExists, runCommand } from '../utils/process.js';
import { toPosixPath } from '../utils/platform.js';
import { runBuiltinSastOnContent } from './builtin-rules.js';
import { runAstQueryRules } from './ast-queries.js';
import { parseErrorFormat, parseSarif } from './normalizer.js';
import { loadRulePacks, runRulePacksOnContent } from './rule-packs.js';

export interface SastRunOptions {
  repoPath: string;
  files: string[];
  enableExternalTools?: boolean;
  semgrepBin?: string;
  gitleaksBin?: string;
}

export interface SastRunResult {
  diagnostics: NormalizedDiagnostic[];
  toolsExecuted: string[];
  warnings: string[];
}

/**
 * Run built-in deterministic SAST + optional external tools (Semgrep, Gitleaks, tsc)
 * returning normalized, secret-masked diagnostics.
 */
export async function runSastSuite(options: SastRunOptions): Promise<SastRunResult> {
  const {
    repoPath,
    files,
    enableExternalTools = true,
    semgrepBin = process.env.CODEPULSE_SEMGREP_BIN ?? 'semgrep',
    gitleaksBin = process.env.CODEPULSE_GITLEAKS_BIN ?? 'gitleaks'
  } = options;

  const diagnostics: NormalizedDiagnostic[] = [];
  const toolsExecuted: string[] = ['codepulse-sast', 'codepulse-ast'];
  const warnings: string[] = [];

  // 1. Always run structural Tree-sitter AST queries, built-in multi-language SAST & loaded pluggable rule packs
  const rulePacks = await loadRulePacks(repoPath);
  if (rulePacks.length > 0) {
    toolsExecuted.push(...rulePacks.map((p) => `pack:${p.name}`));
  }

  for (const relFile of files) {
    const absFile = path.join(repoPath, relFile);
    try {
      const stat = await fs.stat(absFile);
      if (!stat.isFile() || stat.size > 1_000_000) continue;
      const content = await fs.readFile(absFile, 'utf8');
      const posix = toPosixPath(relFile);

      const astDiags = await runAstQueryRules(posix, content);
      diagnostics.push(...astDiags);
      diagnostics.push(...runBuiltinSastOnContent(posix, content));
      diagnostics.push(...runRulePacksOnContent(posix, content, rulePacks));
    } catch {
      // File may have been deleted
    }
  }

  if (!enableExternalTools || files.length === 0) {
    return { diagnostics, toolsExecuted, warnings };
  }

  // 2. Optional Semgrep (SARIF)
  if (await commandExists(semgrepBin)) {
    try {
      const targetFiles = files.slice(0, 60);
      const res = await runCommand(
        semgrepBin,
        ['scan', '--sarif', '--quiet', '--config', 'auto', ...targetFiles],
        { cwd: repoPath, timeoutMs: 90_000 }
      );
      if (res.stdout.trim().startsWith('{')) {
        diagnostics.push(...parseSarif(res.stdout));
        toolsExecuted.push('semgrep');
      }
    } catch (err) {
      warnings.push(`semgrep skipped: ${(err as Error).message}`);
    }
  }

  // 3. Optional Gitleaks (SARIF)
  if (await commandExists(gitleaksBin)) {
    try {
      const res = await runCommand(
        gitleaksBin,
        ['detect', '--no-git', '--report-format', 'sarif', '--report-path', '-'],
        { cwd: repoPath, timeoutMs: 45_000 }
      );
      if (res.stdout.trim().startsWith('{')) {
        diagnostics.push(...parseSarif(res.stdout));
        toolsExecuted.push('gitleaks');
      }
    } catch (err) {
      warnings.push(`gitleaks skipped: ${(err as Error).message}`);
    }
  }

  // 4. Optional TypeScript typecheck (`tsc --noEmit`) if tsconfig.json exists
  try {
    await fs.access(path.join(repoPath, 'tsconfig.json'));
    const hasTsc = await commandExists('tsc');
    if (hasTsc) {
      const res = await runCommand('tsc', ['--noEmit', '--pretty', 'false'], {
        cwd: repoPath,
        timeoutMs: 60_000
      });
      if (res.exitCode !== 0 && res.stdout.trim()) {
        diagnostics.push(...parseErrorFormat(res.stdout, 'tsc'));
      }
      toolsExecuted.push('tsc');
    }
  } catch {
    // No tsconfig.json
  }

  return { diagnostics, toolsExecuted, warnings };
}
