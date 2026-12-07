import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PrivacyFirewall,
  detectAiSlopAndHallucinations,
  evaluateConstitutionRules,
  filterFindingsByBaseline,
  installGitHooks,
  mapSeverityToTier,
  resolveSafeDirectory,
  runAstQueryRules,
  runBuiltinSastOnContent,
  runCommand,
  safeResolveInside,
  toPosixPath,
  uninstallGitHooks,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '@codepulse-oss/core';

export { installGitHooks, uninstallGitHooks };

export interface StagedHookResult {
  passed: boolean;
  scannedFiles: number;
  blockers: Array<{
    file: string;
    line: number;
    ruleId: string;
    severity: string;
    message: string;
  }>;
  firewallSecretsDetected: number;
}

/**
 * Fast <2s deterministic 0-token git staged diff check:
 * scans staged files using Tree-sitter AST queries, SAST secret/vulnerability rules,
 * AI slop detector, and Privacy Firewall without calling any external LLM.
 */
export async function runStagedGitHook(repoPath: string): Promise<StagedHookResult> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const diffNames = await runCommand(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    { cwd: safeRoot, timeoutMs: 5000 }
  );
  if (diffNames.exitCode !== 0) {
    return { passed: true, scannedFiles: 0, blockers: [], firewallSecretsDetected: 0 };
  }

  const stagedFiles = diffNames.stdout
    .split(/\r?\n/)
    .map((l) => toPosixPath(l.trim()))
    .filter(Boolean);

  if (stagedFiles.length === 0) {
    return { passed: true, scannedFiles: 0, blockers: [], firewallSecretsDetected: 0 };
  }

  const fw = new PrivacyFirewall();
  let firewallSecretsDetected = 0;
  const diags: NormalizedDiagnostic[] = [];

  const stagedContentMap = new Map<string, string>();
  for (const rel of stagedFiles) {
    const showRes = await runCommand('git', ['show', `:${rel}`], { cwd: safeRoot, timeoutMs: 4000 });
    let content = showRes.exitCode === 0 ? showRes.stdout : '';
    if (!content) {
      try {
        content = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8');
      } catch {
        continue;
      }
    }
    if (content.length > 500_000) continue;
    stagedContentMap.set(rel, content);

    // Check raw secrets in non-test staged files via Privacy Firewall
    if (!/(?:__tests__|tests?|\.test\.|\.spec\.|benchmarks\/)/i.test(rel)) {
      const fwRes = fw.redact(content);
      const secretHits = fwRes.entries.filter((e) => e.isSecret);
      if (secretHits.length > 0) {
        firewallSecretsDetected += secretHits.length;
        diags.push({
          ruleId: 'CP-HOOK-SECRET',
          tool: 'codepulse-firewall',
          severity: 'critical',
          category: 'security',
          file: rel,
          lineStart: 1,
          lineEnd: 1,
          message: `Privacy Firewall detected ${secretHits.length} exposed credential/secret/JWT/DB URI (${secretHits.map((s) => s.kind).join(', ')}) in staged file.`,
          suggestion: 'Remove hardcoded credentials from git stage and move them into .env / vault.'
        });
      }
    }

    const astDiags = await runAstQueryRules(rel, content);
    diags.push(...astDiags);
    const astLines = new Set(astDiags.map((d) => `${d.lineStart}:${d.category}`));
    for (const d of runBuiltinSastOnContent(rel, content)) {
      if (!astLines.has(`${d.lineStart}:${d.category}`)) {
        diags.push(d);
      }
    }
  }

  const slop = await detectAiSlopAndHallucinations({ repoPath: safeRoot, files: stagedFiles });
  diags.push(...slop);

  const syntheticFindings: ReviewFinding[] = diags.map((d, idx) => ({
    id: `hook-${idx}`,
    severity: d.severity,
    tier: mapSeverityToTier(d.severity),
    confidence: 0.92,
    category: d.category,
    title: d.message,
    body: d.message,
    file: d.file,
    line_start: d.lineStart,
    line_end: d.lineEnd,
    rule_id: d.ruleId,
    source: 'sast',
    blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: d.suggestion ?? 'Fix issue before committing.',
    status: 'open'
  }));

  const constRes = await evaluateConstitutionRules({
    repoPath: safeRoot,
    files: stagedFiles,
    contentByFile: stagedContentMap
  }).catch(() => ({ findings: [] as ReviewFinding[] }));

  const baselined = await filterFindingsByBaseline(safeRoot, [...syntheticFindings, ...constRes.findings]);
  const blockers = baselined.findings
    .filter((f) => f.severity === 'critical' || f.severity === 'high')
    .map((f) => ({
      file: f.file,
      line: f.line_start,
      ruleId: f.rule_id ?? f.category,
      severity: f.severity,
      message: f.title
    }));

  return {
    passed: blockers.length === 0,
    scannedFiles: stagedFiles.length,
    blockers,
    firewallSecretsDetected
  };
}
