import fs from 'node:fs/promises';
import path from 'node:path';
import type { CodePulseDatabase } from '../db/database.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import {
  evaluateConstitutionRules,
  loadRepoConstitution,
  syncRepoConstitution,
  type ConstitutionRule
} from '../constitution/constitution-compiler.js';
import { runBuiltinSastOnContent } from '../sast/builtin-rules.js';
import { runAstQueryRules } from '../sast/ast-queries.js';
import { scanSecretsWithRegistry } from '../sast/secret-registry.js';
import { mapSeverityToTier, type AstNodeRecord, type ReviewFinding } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface AntiDuplicationMatch {
  symbol: string;
  file: string;
  lineStart: number;
  lineEnd: number;
  similarityScore: number;
  signature?: string;
  reason: string;
}

export interface CoupledContractHint {
  kind: 'route' | 'sql_table' | 'test';
  name: string;
  file: string;
  line: number;
}

export interface PreflightEditGuardResult {
  targetFile: string;
  symbolName?: string;
  verdict: 'proceed' | 'caution' | 'reuse_existing' | 'blocked';
  elapsedMs: number;
  summary: string;
  blastRadius: {
    riskScore: number;
    directCallers: Array<{ file: string; line: number; name: string }>;
    affectedTests: string[];
    dependents: string[];
  };
  coupledContracts: CoupledContractHint[];
  antiDuplicationMatches: AntiDuplicationMatch[];
  applicableConstitutionRules: Array<Pick<ConstitutionRule, 'id' | 'title' | 'severity' | 'message' | 'replacement' | 'sourceFile'>>;
}

export interface VerifyAgentPatchResult {
  ok: boolean;
  elapsedMs: number;
  changedFiles: string[];
  blockingCount: number;
  constitutionViolationsCount: number;
  brokenCallers: string[];
  findings: ReviewFinding[];
  summary: string;
}

function tokenizeIdentifier(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'new', 'add', 'create', 'helper', 'function', 'method'].includes(w));
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : inter / union;
}

function findAntiDuplicationMatches(
  nodes: AstNodeRecord[],
  targetFile: string,
  intentSummary: string,
  symbolName?: string
): AntiDuplicationMatch[] {
  const queryTokens = tokenizeIdentifier(`${symbolName ?? ''} ${intentSummary}`);
  if (queryTokens.length === 0) return [];

  const targetStem = path.posix.basename(toPosixPath(targetFile)).replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  const candidates: AntiDuplicationMatch[] = [];

  for (const node of nodes) {
    if (node.kind !== 'function' && node.kind !== 'class') continue;
    if (/(?:^|\/)(?:__tests__|tests?|e2e)\//i.test(node.file)) continue;
    const nodeTokens = tokenizeIdentifier(`${node.name} ${node.signature ?? ''} ${path.posix.basename(node.file, path.posix.extname(node.file))}`);
    if (nodeTokens.length === 0) continue;

    let sim = jaccardSimilarity(queryTokens, nodeTokens);
    // Boost exact verb/noun overlaps between symbolName and candidate function
    if (symbolName) {
      const symToks = tokenizeIdentifier(symbolName);
      const nameToks = tokenizeIdentifier(node.name);
      const nameSim = jaccardSimilarity(symToks, nameToks);
      if (nameSim > sim) sim = (sim + nameSim) / 2;
      if (node.name.toLowerCase() === symbolName.toLowerCase() && toPosixPath(node.file) !== toPosixPath(targetFile)) {
        sim = Math.max(sim, 0.88);
      }
    }
    if (sim >= 0.34) {
      const pct = Math.min(99, Math.round(sim * 100));
      candidates.push({
        symbol: node.name,
        file: node.file,
        lineStart: node.lineStart,
        lineEnd: node.lineEnd,
        similarityScore: Number(sim.toFixed(2)),
        signature: node.signature,
        reason:
          node.file.toLowerCase().includes(targetStem)
            ? `Existing symbol \`${node.name}()\` in same domain matches ~${pct}% — reuse or extend cleanly.`
            : `STOP / REUSE: \`${node.name}()\` in \`${node.file}:${node.lineStart}\` already overlaps (~${pct}%). Reuse instead of duplicating.`
      });
    }
  }

  candidates.sort((a, b) => b.similarityScore - a.similarityScore);
  return candidates.slice(0, 5);
}

/**
 * Pillar 1: Pre-Edit AI Guardrail (`< 50ms` warm target).
 * Runs BEFORE an AI coding agent writes edits, returning callers, tests, coupled contracts,
 * duplicate/wheel-reinvention warnings, and scoped Constitution constraints.
 */
export async function preflightEditGuard(options: {
  db: CodePulseDatabase;
  repoId?: string;
  repoPath: string;
  targetFile: string;
  symbolName?: string;
  intentSummary?: string;
}): Promise<PreflightEditGuardResult> {
  const t0 = Date.now();
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const relTarget = toPosixPath(path.isAbsolute(options.targetFile) ? path.relative(safeRoot, options.targetFile) : options.targetFile);
  const existingRepo = options.repoId ? options.db.getRepo(options.repoId) : options.db.getRepoByLocalPath(safeRoot);
  const repoId = existingRepo?.id ?? options.db.upsertRepo({ name: path.basename(safeRoot), localPath: safeRoot }).id;

  const indexer = new TreeSitterGraphIndexer(options.db);
  let nodes = options.db.getAstNodesForRepo(repoId);
  if (nodes.length === 0) {
    await indexer.indexRepository(repoId, safeRoot);
    nodes = options.db.getAstNodesForRepo(repoId);
  }

  const blast = indexer.queryBlastRadius(repoId, [relTarget]);

  // Extract coupled API routes, SQL tables, and test suites touching target or referenced tokens
  const stemTokens = tokenizeIdentifier(`${path.posix.basename(relTarget, path.posix.extname(relTarget))} ${options.symbolName ?? ''} ${options.intentSummary ?? ''}`);
  const coupledContracts: CoupledContractHint[] = [];
  for (const n of nodes) {
    if (n.kind !== 'route' && n.kind !== 'sql_table') continue;
    const hay = `${n.name} ${n.file}`.toLowerCase();
    if (toPosixPath(n.file) === relTarget || stemTokens.some((tok) => tok.length >= 3 && hay.includes(tok))) {
      coupledContracts.push({
        kind: n.kind,
        name: n.name,
        file: n.file,
        line: n.lineStart
      });
    }
  }
  for (const t of blast.affectedTests) {
    coupledContracts.push({ kind: 'test', name: path.posix.basename(t), file: t, line: 1 });
  }

  const antiDuplicationMatches = findAntiDuplicationMatches(
    nodes,
    relTarget,
    options.intentSummary ?? '',
    options.symbolName
  );

  // Load compiled Repo Constitution (compile once automatically if AGENTS.md/CLAUDE.md present and empty)
  let constitution = await loadRepoConstitution(safeRoot);
  if (constitution.rules.length === 0 && constitution.sources.length === 0) {
    const synced = await syncRepoConstitution({ repoPath: safeRoot }).catch(() => null);
    if (synced) constitution = synced.constitution;
  }

  const intentText = `${relTarget} ${options.symbolName ?? ''} ${options.intentSummary ?? ''}`.toLowerCase();
  const applicableConstitutionRules = constitution.rules
    .filter((r) => r.enabled)
    .filter((r) => {
      if (!r.pathGlob && !r.replacement) return true;
      const tokens = tokenizeIdentifier(`${r.title} ${r.message} ${r.replacement ?? ''} ${r.pathGlob ?? ''}`);
      return tokens.some((tok) => intentText.includes(tok)) || /api|route|auth|admin|db|schema/i.test(intentText);
    })
    .slice(0, 12)
    .map((r) => ({
      id: r.id,
      title: r.title,
      severity: r.severity,
      message: r.message,
      replacement: r.replacement,
      sourceFile: r.sourceFile
    }));

  const hasHighReuse = antiDuplicationMatches.some((m) => m.similarityScore >= 0.72);
  let verdict: PreflightEditGuardResult['verdict'] = 'proceed';
  if (hasHighReuse) verdict = 'reuse_existing';
  else if (blast.directCallers.length >= 3 || applicableConstitutionRules.length > 0 || coupledContracts.length > 0) {
    verdict = 'caution';
  }

  const summaryParts = [
    `Pre-Edit Guard (${relTarget}):`,
    `${blast.directCallers.length} caller(s), ${blast.affectedTests.length} test(s), ${coupledContracts.length} coupled contract(s).`,
    antiDuplicationMatches.length > 0
      ? `Reuse candidate: ${antiDuplicationMatches[0]!.symbol}() in ${antiDuplicationMatches[0]!.file}:${antiDuplicationMatches[0]!.lineStart}.`
      : 'No duplicate helper detected.',
    `${applicableConstitutionRules.length} Constitution rule(s) in scope.`
  ];

  return {
    targetFile: relTarget,
    symbolName: options.symbolName,
    verdict,
    elapsedMs: Math.max(1, Date.now() - t0),
    summary: summaryParts.join(' '),
    blastRadius: {
      riskScore: blast.riskScore,
      directCallers: blast.directCallers,
      affectedTests: blast.affectedTests,
      dependents: blast.dependents
    },
    coupledContracts: coupledContracts.slice(0, 15),
    antiDuplicationMatches,
    applicableConstitutionRules
  };
}

/**
 * Pillar 1: Post-Write Fast Agent Patch Verifier (`< 150ms` incremental verification).
 * Incrementally re-indexes changed files, evaluates Constitution rules, built-in/AST security,
 * secret leaks, and flags any broken outgoing/incoming callers immediately so AI self-heals in context.
 */
export async function verifyAgentPatch(options: {
  db: CodePulseDatabase;
  repoId?: string;
  repoPath: string;
  changedFiles: string[];
}): Promise<VerifyAgentPatchResult> {
  const t0 = Date.now();
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const relFiles = Array.from(
    new Set(
      options.changedFiles
        .map((f) => toPosixPath(path.isAbsolute(f) ? path.relative(safeRoot, f) : f))
        .filter((f) => f && !f.startsWith('..'))
    )
  );
  const existingRepo = options.repoId ? options.db.getRepo(options.repoId) : options.db.getRepoByLocalPath(safeRoot);
  const repoId = existingRepo?.id ?? options.db.upsertRepo({ name: path.basename(safeRoot), localPath: safeRoot }).id;

  const indexer = new TreeSitterGraphIndexer(options.db);
  const prevNodes = options.db.getAstNodesForRepo(repoId);
  const prevSymbolsByFile = new Map<string, Set<string>>();
  for (const n of prevNodes) {
    if (n.kind === 'function' || n.kind === 'class' || n.kind === 'interface') {
      const s = prevSymbolsByFile.get(n.file) ?? new Set<string>();
      s.add(n.name);
      prevSymbolsByFile.set(n.file, s);
    }
  }

  // Incrementally re-index ONLY changed files
  if (relFiles.length > 0) {
    await indexer.indexRepository(repoId, safeRoot, relFiles);
  }

  const nextNodes = options.db.getAstNodesForRepo(repoId);
  const edges = options.db.getAstEdgesForRepo(repoId);
  const contentByFile = new Map<string, string>();
  const findings: ReviewFinding[] = [];

  for (const rel of relFiles) {
    let content = '';
    try {
      content = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8');
    } catch {
      continue;
    }
    contentByFile.set(rel, content);

    const astDiags = await runAstQueryRules(rel, content);
    const builtinDiags = runBuiltinSastOnContent(rel, content);
    const secretDiags = scanSecretsWithRegistry(rel, content);
    for (const d of [...astDiags, ...builtinDiags, ...secretDiags]) {
      findings.push({
        id: `verify-${Buffer.from(`${d.ruleId}:${rel}:${d.lineStart}`).toString('hex').slice(0, 10)}`,
        severity: d.severity,
        tier: mapSeverityToTier(d.severity),
        confidence: 0.92,
        category: d.category,
        title: `[Agent Guard] ${d.ruleId}: ${d.message}`,
        body: d.message,
        file: rel,
        line_start: d.lineStart,
        line_end: d.lineEnd,
        source: 'ast',
        rule_id: d.ruleId,
        cwe: d.cwe,
        blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: d.suggestion ?? 'Resolve issue detected immediately after edit.',
        evidence: d.snippet ? maskSecrets(d.snippet) : undefined,
        status: 'open'
      });
    }
  }

  const constRes = await evaluateConstitutionRules({
    repoPath: safeRoot,
    files: relFiles,
    contentByFile
  });
  findings.push(...constRes.findings);

  // Detect any symbols removed from changedFiles that still have active external callers!
  const brokenCallers: string[] = [];
  for (const rel of relFiles) {
    const oldSet = prevSymbolsByFile.get(rel);
    if (!oldSet || oldSet.size === 0) continue;
    const newSet = new Set(nextNodes.filter((n) => n.file === rel).map((n) => n.name));
    for (const removedSym of oldSet) {
      if (newSet.has(removedSym)) continue;
      const callers = edges.filter((e) => e.targetName === removedSym && e.file !== rel);
      for (const c of callers) {
        brokenCallers.push(`${c.file}:${c.line} calls removed/renamed \`${removedSym}\` from \`${rel}\``);
      }
    }
  }

  for (const b of brokenCallers.slice(0, 10)) {
    const [loc] = b.split(' ');
    const [bFile, bLineStr] = (loc ?? '').split(':');
    findings.push({
      id: `broken-${Buffer.from(b).toString('hex').slice(0, 10)}`,
      severity: 'high',
      tier: mapSeverityToTier('high'),
      confidence: 0.9,
      category: 'logic',
      title: `[Graph Delta] Broken external caller after edit`,
      body: b,
      file: bFile || (relFiles[0] ?? 'unknown'),
      line_start: Number(bLineStr) || 1,
      line_end: Number(bLineStr) || 1,
      source: 'ast',
      blast_radius: { risk_score: 80, direct_callers: [b], affected_tests: [], impacted_files: relFiles },
      recommendation: 'Update or restore the removed symbol signature across all external callers.',
      status: 'open'
    });
  }

  const blockingCount = findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
  return {
    ok: blockingCount === 0,
    elapsedMs: Math.max(1, Date.now() - t0),
    changedFiles: relFiles,
    blockingCount,
    constitutionViolationsCount: constRes.findings.length,
    brokenCallers,
    findings,
    summary:
      blockingCount === 0
        ? `Verified ${relFiles.length} file(s) cleanly in ${Math.max(1, Date.now() - t0)}ms (0 blockers, ${constRes.findings.length} Constitution violations).`
        : `BLOCKED: ${blockingCount} blocking issue(s) across ${relFiles.length} file(s) (${constRes.findings.length} Constitution violations, ${brokenCallers.length} broken callers).`
  };
}
