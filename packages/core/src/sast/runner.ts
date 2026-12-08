import fs from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedDiagnostic } from '../types/review.js';
import { commandExists, runCommand } from '../utils/process.js';
import {
  extractSfcScriptPreservingLines,
  isIgnoredAssetFile,
  toPosixPath,
  yieldEventLoop
} from '../utils/platform.js';
import { runBuiltinSastOnContent } from './builtin-rules.js';
import { runAstQueryRules } from './ast-queries.js';
import { loadAstGrepRules, runAstGrepRulesOnFile } from './ast-grep-runner.js';
import { runOxlintOnFiles } from './oxlint-runner.js';
import { scanSecretsWithRegistry } from './secret-registry.js';
import { parseErrorFormat, parseSarif } from './normalizer.js';
import { loadRulePacks, runRulePacksOnContent } from './rule-packs.js';

export interface SastRunOptions {
  repoPath: string;
  files: string[];
  enableExternalTools?: boolean;
  semgrepBin?: string;
  gitleaksBin?: string;
  signal?: AbortSignal;
}

export interface SastRunResult {
  diagnostics: NormalizedDiagnostic[];
  toolsExecuted: string[];
  warnings: string[];
  oxlintSummary?: string;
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
  const toolsExecuted: string[] = ['codepulse-sast', 'codepulse-ast', 'codepulse-secret-registry'];
  const warnings: string[] = [];

  // 1. Always run structural Tree-sitter AST queries, @ast-grep/napi, built-in SAST, 155+ secrets & pluggable rule packs
  const rulePacks = await loadRulePacks(repoPath);
  if (rulePacks.length > 0) {
    toolsExecuted.push(...rulePacks.map((p) => `pack:${p.name}`));
  }
  const astGrepRules = await loadAstGrepRules(repoPath);
  let astGrepRan = false;

  for (let i = 0; i < files.length; i++) {
    if (options.signal?.aborted) {
      throw new DOMException('SAST scan aborted', 'AbortError');
    }
    const relFile = files[i]!;
    if (isIgnoredAssetFile(relFile)) continue;
    const absFile = path.join(repoPath, relFile);
    try {
      const stat = await fs.stat(absFile);
      if (!stat.isFile() || stat.size > 1_000_000) continue;
      const content = await fs.readFile(absFile, 'utf8');
      const posix = toPosixPath(relFile);
      const sfc = extractSfcScriptPreservingLines(posix, content);

      if (sfc?.hasScript) {
        const virtualPath = `${posix}${sfc.virtualExt}`;
        const remap = (items: NormalizedDiagnostic[]) =>
          items.map((d) => ({ ...d, file: posix }));
        diagnostics.push(...remap(await runAstQueryRules(virtualPath, sfc.projectedContent)));
        const sgDiags = remap(await runAstGrepRulesOnFile(virtualPath, sfc.projectedContent, astGrepRules));
        if (sgDiags.length > 0 || astGrepRules.length > 0) astGrepRan = true;
        diagnostics.push(...sgDiags);
        diagnostics.push(...remap(runBuiltinSastOnContent(virtualPath, sfc.projectedContent)));
      } else {
        const astDiags = await runAstQueryRules(posix, content);
        diagnostics.push(...astDiags);
        const sgDiags = await runAstGrepRulesOnFile(posix, content, astGrepRules);
        if (sgDiags.length > 0 || astGrepRules.length > 0) astGrepRan = true;
        diagnostics.push(...sgDiags);
        diagnostics.push(...runBuiltinSastOnContent(posix, content));
      }
      diagnostics.push(...scanSecretsWithRegistry(posix, content));
      diagnostics.push(...runRulePacksOnContent(posix, content, rulePacks));
    } catch {
      // File may have been deleted
    }
    if ((i + 1) % 6 === 0) {
      await yieldEventLoop();
    }
  }
  if (astGrepRan) toolsExecuted.push('ast-grep');

  // 1b. Zero-token Rust-powered oxlint turbo static pass on JS/TS targets
  const oxlintRes = await runOxlintOnFiles({ repoPath, files });
  let oxlintSummary: string | undefined;
  if (oxlintRes.executed) {
    toolsExecuted.push('oxlint');
    diagnostics.push(...oxlintRes.diagnostics);
    oxlintSummary = `oxlint scanned ${oxlintRes.scannedFiles} file(s) in ${oxlintRes.durationMs}ms`;
  } else if (oxlintRes.warning && process.env.CODEPULSE_VERBOSE_SAST === '1') {
    warnings.push(oxlintRes.warning);
  }

  if (!enableExternalTools || files.length === 0) {
    // 5. Optional external SARIF scanners (strictly user-installed locally: trivy, checkov, opengrep)
  const optionalSarifScanners: Array<{ name: string; bin: string; args: string[] }> = [
    { name: 'trivy', bin: process.env.CODEPULSE_TRIVY_BIN ?? 'trivy', args: ['fs', '--format', 'sarif', '--quiet', '.'] },
    { name: 'checkov', bin: process.env.CODEPULSE_CHECKOV_BIN ?? 'checkov', args: ['-d', '.', '-o', 'sarif', '--quiet'] },
    { name: 'opengrep', bin: process.env.CODEPULSE_OPENGREP_BIN ?? 'opengrep', args: ['scan', '--sarif', '--quiet', '.'] }
  ];
  for (const scanner of optionalSarifScanners) {
    if (await commandExists(scanner.bin)) {
      try {
        const res = await runCommand(scanner.bin, scanner.args, { cwd: repoPath, timeoutMs: 60_000 });
        if (res.stdout.trim().startsWith('{')) {
          diagnostics.push(...parseSarif(res.stdout));
          toolsExecuted.push(scanner.name);
        }
      } catch (err) {
        warnings.push(`${scanner.name} skipped: ${(err as Error).message}`);
      }
    }
  }

  return { diagnostics, toolsExecuted, warnings, ...(oxlintSummary ? { oxlintSummary } : {}) };
  }

  // 2. Optional Semgrep (SARIF in bounded 80-file waves so zero files are silently skipped)
  if (await commandExists(semgrepBin)) {
    try {
      let ranSemgrep = false;
      for (let i = 0; i < files.length; i += 80) {
        const wave = files.slice(i, i + 80);
        const res = await runCommand(
          semgrepBin,
          ['scan', '--sarif', '--quiet', '--config', 'auto', ...wave],
          { cwd: repoPath, timeoutMs: 90_000 }
        );
        if (res.stdout.trim().startsWith('{')) {
          diagnostics.push(...parseSarif(res.stdout));
          ranSemgrep = true;
        }
      }
      if (ranSemgrep) toolsExecuted.push('semgrep');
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

  // 5. Optional external SARIF scanners (strictly user-installed locally: trivy, checkov, opengrep)
  const optionalSarifScanners: Array<{ name: string; bin: string; args: string[] }> = [
    { name: 'trivy', bin: process.env.CODEPULSE_TRIVY_BIN ?? 'trivy', args: ['fs', '--format', 'sarif', '--quiet', '.'] },
    { name: 'checkov', bin: process.env.CODEPULSE_CHECKOV_BIN ?? 'checkov', args: ['-d', '.', '-o', 'sarif', '--quiet'] },
    { name: 'opengrep', bin: process.env.CODEPULSE_OPENGREP_BIN ?? 'opengrep', args: ['scan', '--sarif', '--quiet', '.'] }
  ];
  for (const scanner of optionalSarifScanners) {
    if (await commandExists(scanner.bin)) {
      try {
        const res = await runCommand(scanner.bin, scanner.args, { cwd: repoPath, timeoutMs: 60_000 });
        if (res.stdout.trim().startsWith('{')) {
          diagnostics.push(...parseSarif(res.stdout));
          toolsExecuted.push(scanner.name);
        }
      } catch (err) {
        warnings.push(`${scanner.name} skipped: ${(err as Error).message}`);
      }
    }
  }

  return { diagnostics, toolsExecuted, warnings, ...(oxlintSummary ? { oxlintSummary } : {}) };
}
