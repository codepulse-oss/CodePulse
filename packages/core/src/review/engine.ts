import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { readTextLinesStreaming } from '../utils/platform.js';
import { TokenBudgetExceededError, type ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter, type DiffFile } from '../git/git-adapter.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import { resolveSemanticCallEdges } from '../graph/semantic-resolver.js';
import { computeGraphDelta } from '../graph/graph-delta.js';
import { evaluateConstitutionRules } from '../constitution/constitution-compiler.js';
import { filterDiagnosticsToDiff } from '../sast/normalizer.js';
import { scanDependenciesWithOsv } from '../sast/osv-scanner.js';
import { runSastSuite } from '../sast/runner.js';
import { runCrossLayerDriftRadar } from '../audit/cross-layer-radar.js';
import { applyCompliancePackTags, runCompliancePackChecks, type CompliancePackId } from '../audit/compliance.js';
import { runExtendedDetectors } from '../audit/extended-detectors.js';
import { annotateFindingsReachability } from '../audit/reachability.js';
import { detectAiSlopAndHallucinations } from '../audit/slop-detector.js';
import { filterFindingsByBaseline } from '../audit/baseline.js';
import { enrichFindingsArcheology } from '../audit/archeology.js';
import { scanSeoAndGeo } from '../audit/seo-geo-scanner.js';
import { runSqlAndRlsAudit } from '../audit/sql-rls-auditor.js';
import { runDataIntegrityScanner } from '../audit/data-integrity-scanner.js';
import { runCrossFileTaintTracker } from '../audit/taint-tracker.js';
import { runLlmSecurityScanner } from '../audit/llm-security-scanner.js';
import { runLogicRaceIdorScanner } from '../audit/logic-race-idor-scanner.js';
import { runBugVariantHunter } from '../audit/variant-hunter.js';
import { runArchitectureAndI18nAudit } from '../audit/architecture-i18n-auditor.js';
import { runMigrationReplayAudit } from '../audit/migration-replay.js';
import { runEnvConfigParityAudit } from '../audit/env-parity.js';
import { analyzeDiffCoverage } from '../testing/coverage-analyzer.js';
import { runTestSuiteAudit } from '../testing/test-suite-runner.js';
import { filterFindingsByMemory } from './memory.js';
import {
  alignBudgetForScanMode,
  executeAgentReadOnlyTool,
  extractJsonObjectSafe,
  isEligibleAiSourceFile,
  runGlobalCrossModuleSynthesisPass,
  runIndependentVerifierStage,
  type AgentToolCall
} from './pipeline-stages.js';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
  type AuditDepth,
  type BlastRadiusQueryResult,
  type FindingCategory,
  type FindingSeverity,
  type NormalizedDiagnostic,
  type ReviewFinding,
  type ReviewMode,
  type ReviewOutput,
  type ReviewTarget
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';
import { buildReviewBundles, type ReviewBundle } from './bundler.js';
import { buildValidatedReviewOutput, validateAndFilterFindings } from './validator.js';

export interface ReviewProgressEvent {
  timestamp: string;
  jobId?: string;
  lane: string;
  stage: string;
  progress: number;
  message: string;
}

export interface ReviewRunRequest {
  repoId: string;
  repoPath: string;
  target: ReviewTarget;
  mode: ReviewMode;
  auditDepth?: AuditDepth;
  executeTests?: boolean;
  baseRef?: string;
  headRef?: string;
  directoryPath?: string;
  enableExternalSast?: boolean;
  enableOsv?: boolean;
  minSeverity?: FindingSeverity;
  explicitUserCap?: number;
  aiClient?: ByokAiClient;
  aiClientsByStage?: {
    discovery?: ByokAiClient;
    verifier?: ByokAiClient;
    autofix?: ByokAiClient;
  };
  concurrency?: number;
  signal?: AbortSignal;
  onEvent?: (event: ReviewProgressEvent) => void;
}

interface AiRawFinding {
  severity: FindingSeverity;
  confidence: number;
  category: FindingCategory;
  title: string;
  body: string;
  file: string;
  line_start: number;
  line_end: number;
  symbol?: string;
  recommendation: string;
  patch_suggestion?: string;
  evidence?: string;
}

interface DebateReviewOutput {
  agreed: Array<AiRawFinding & { reviewer_argument: string; skeptic_argument: string; resolution_note: string }>;
  contested: Array<AiRawFinding & { reviewer_argument: string; skeptic_argument: string; resolution_note: string }>;
  refuted_count?: number;
}

function extractJsonObject<T>(text: string): T | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export class CodePulseReviewEngine {
  private readonly indexer: TreeSitterGraphIndexer;

  constructor(private readonly db: CodePulseDatabase) {
    this.indexer = new TreeSitterGraphIndexer(db);
  }

  private emit(req: ReviewRunRequest, lane: string, stage: string, progress: number, message: string): void {
    req.onEvent?.({
      timestamp: new Date().toISOString(),
      lane,
      stage,
      progress,
      message
    });
  }

  /**
   * Execute the full Hybrid Deterministic + AST Blast-Radius + Multi-Pass AI + Position-Drift Review pipeline.
   */
  async runReview(req: ReviewRunRequest): Promise<ReviewOutput> {
    if (req.mode === 'test-suite') {
      const git = new GitAdapter(req.repoPath);
      const isGit = await git.isGitRepo();
      this.emit(req, 'testing', 'index_graph', 10, 'Indexing AST graph for Test Suite risk analysis...');
      await this.indexer.indexRepository(req.repoId, req.repoPath, undefined, req.signal);
      const nodes = this.db.getAstNodesForRepo(req.repoId);
      const edges = this.db.getAstEdgesForRepo(req.repoId);
      const files = isGit ? await git.listTrackedFiles() : Array.from(new Set(nodes.map((n) => n.file)));
      const res = await runTestSuiteAudit({
        repoPath: req.repoPath,
        files,
        nodes,
        edges,
        executeTests: req.executeTests ?? true,
        generateTopScaffolds: true,
        aiClient: req.aiClient,
        onProgress: (p, msg) => this.emit(req, 'testing', 'test_suite', p, msg)
      });
      return res.outputSummary;
    }

    if (req.mode === 'seo-geo') {
      this.emit(req, 'seo-geo', 'seo_geo_scan', 15, 'Running Technical SEO & GEO AI Search Visibility audit...');
      const seoRes = await scanSeoAndGeo({
        repoPath: req.repoPath,
        aiClient: req.aiClient,
        onProgress: (p, msg) => this.emit(req, 'seo-geo', 'seo_geo_scan', p, msg)
      });
      const memFiltered = await filterFindingsByMemory(req.repoPath, seoRes.findings);
      const summary = [
        `Audited ${seoRes.checkedFiles} web file(s) for Technical SEO & GEO AI Search Visibility.`,
        `SEO Score: ${seoRes.seoScore}/100 · GEO Visibility Score: ${seoRes.geoScore}/100.`,
        `Findings: ${memFiltered.findings.length} open (${memFiltered.suppressedCount} muted by team memory).`
      ].join(' ');
      this.emit(req, 'core', 'completed', 100, 'SEO & GEO audit complete.');
      return buildValidatedReviewOutput(summary, memFiltered.findings, [], {
        seoScore: seoRes.seoScore,
        geoScore: seoRes.geoScore
      });
    }

    const git = new GitAdapter(req.repoPath);
    const isGit = await git.isGitRepo();

    this.emit(req, 'core', 'collect_diff', 10, `Collecting changes for target "${req.target}"...`);
    const diffFiles = await this.collectTargetDiff(req, git, isGit);

    if (diffFiles.length === 0) {
      return buildValidatedReviewOutput(
        'No modified or target files found to review.',
        [],
        ['Make changes or specify a valid branch/directory target to scan.']
      );
    }

    const changedPaths = diffFiles.map((f) => toPosixPath(f.newPath));

    // 1. Incremental Tree-sitter AST Graph Update & Semantic Resolution + Graph Delta
    const isWholeRepoScope = req.target === 'directory' || req.target === 'main_full';
    const beforeNodes = this.db.getAstNodesForRepo(req.repoId);
    const beforeEdges = this.db.getAstEdgesForRepo(req.repoId);
    this.emit(req, 'ast', 'index_graph', 25, `Updating Tree-sitter AST graph for ${changedPaths.length} file(s)...`);
    await this.indexer.indexRepository(req.repoId, req.repoPath, undefined, req.signal);
    if (req.signal?.aborted) throw new DOMException('Review aborted', 'AbortError');
    const nodes = this.db.getAstNodesForRepo(req.repoId);
    const rawEdges = this.db.getAstEdgesForRepo(req.repoId);
    const semRes = await resolveSemanticCallEdges({ repoId: req.repoId, repoPath: req.repoPath, nodes, edges: rawEdges }).catch(() => ({
      edges: rawEdges,
      resolvedTargetCount: 0
    }));
    const edges = semRes.edges;

    const graphDelta =
      beforeNodes.length > 0 && !isWholeRepoScope
        ? computeGraphDelta({
            changedFiles: changedPaths,
            beforeNodes,
            beforeEdges,
            afterNodes: nodes,
            afterEdges: edges
          })
        : {
            brokenCallers: [],
            newlyExposedRoutes: [],
            newCrossFileEdgesCount: 0,
            impactedUneditedFiles: [] as string[],
            findings: []
          };

    const blastByFile = new Map<string, BlastRadiusQueryResult>();
    for (const file of changedPaths) {
      blastByFile.set(file, this.indexer.queryBlastRadius(req.repoId, [file]));
    }

    // 2. Deterministic SAST + Secret + Linter Suite
    this.emit(req, 'security', 'sast_scan', 40, 'Running deterministic SAST & secret checks...');
    const sastRes = await runSastSuite({
      repoPath: req.repoPath,
      files: changedPaths,
      enableExternalTools: req.enableExternalSast ?? true
    });

    const filteredDiags =
      !isWholeRepoScope &&
      (req.target === 'local_uncommitted' || req.target === 'branch_diff' || req.target === 'pr')
        ? filterDiagnosticsToDiff(sastRes.diagnostics, diffFiles, 'diff_context')
        : sastRes.diagnostics;

    const candidates: ReviewFinding[] = [
      ...filteredDiags.map((d) => this.diagnosticToFinding(d, blastByFile.get(d.file))),
      ...graphDelta.findings
    ];

    // 2a. Deterministic Repo Constitution Enforcement (0ms / 0 tokens)
    const constRes = await evaluateConstitutionRules({ repoPath: req.repoPath, files: changedPaths });
    candidates.push(...constRes.findings);

    // 2b. Extended 7-Family Detectors (A11y, Dead Code, Perf/N+1, Env, Reliability, i18n, Docker/CI)
    if (req.mode !== 'fast') {
      this.emit(req, 'audit', 'extended_detectors', 48, 'Running extended detectors (A11y, Perf/N+1, Reliability, Env, CI)...');
      const allTrackedOrChanged =
        req.mode === 'comprehensive' && isWholeRepoScope && isGit
          ? Array.from(new Set([...changedPaths, ...(await git.listTrackedFiles()).filter(isEligibleAiSourceFile)]))
          : changedPaths;
      const extDiags = await runExtendedDetectors({
        repoPath: req.repoPath,
        files: allTrackedOrChanged,
        unlimited: req.mode === 'comprehensive' || req.auditDepth === 'exhaustive_fortress',
        signal: req.signal
      });
      for (const d of extDiags) {
        candidates.push(this.diagnosticToFinding(d, blastByFile.get(d.file)));
      }
    }

    // 2c. Zero-Token OSV Dependency CVE Scan & Cross-Layer Contract Radar
    const manifestChanged = changedPaths.some((f) =>
      /(package\.json|requirements\.txt|Cargo\.toml|go\.mod)$/i.test(f)
    );
    if (req.enableOsv !== false && (manifestChanged || req.mode === 'security' || req.mode === 'deep' || req.mode === 'comprehensive')) {
      const osv = await scanDependenciesWithOsv({ repoPath: req.repoPath, db: this.db });
      for (const d of osv.diagnostics) {
        candidates.push(this.diagnosticToFinding(d, blastByFile.get(d.file)));
      }
    }
    if (req.mode === 'deep' || req.mode === 'security' || req.mode === 'comprehensive' || req.target === 'directory') {
      const radarFindings = await runCrossLayerDriftRadar(req.repoPath, nodes);
      candidates.push(...radarFindings);
      const blastFn = (f: string) => blastByFile.get(toPosixPath(f)) ?? this.indexer.queryBlastRadius(req.repoId, [toPosixPath(f)]);
      const [sqlFindings, diFindings, taintFindings, llmFindings, raceFindings, archI18n, migRes, envRes] = await Promise.all([
        runSqlAndRlsAudit({ repoPath: req.repoPath, files: changedPaths, astNodes: nodes, blastLookup: blastFn }),
        runDataIntegrityScanner({ repoPath: req.repoPath, files: changedPaths, blastLookup: blastFn }),
        runCrossFileTaintTracker({ repoPath: req.repoPath, files: changedPaths, nodes, edges, blastLookup: blastFn }),
        runLlmSecurityScanner({ repoPath: req.repoPath, files: changedPaths, blastLookup: blastFn }),
        runLogicRaceIdorScanner({ repoPath: req.repoPath, files: changedPaths, blastLookup: blastFn }),
        runArchitectureAndI18nAudit({ repoPath: req.repoPath, files: changedPaths, nodes, edges }),
        runMigrationReplayAudit({ repoPath: req.repoPath, files: Array.from(new Set([...changedPaths, ...nodes.map((n) => n.file)])) }),
        runEnvConfigParityAudit({ repoPath: req.repoPath, files: changedPaths })
      ]);
      candidates.push(...sqlFindings, ...diFindings, ...taintFindings, ...llmFindings, ...raceFindings, ...archI18n.findings, ...migRes.findings, ...envRes.findings);
    }

    // 2d. AI Hallucination & Slop Detector (`CP-SLOP-*`)
    const slopDiags = await detectAiSlopAndHallucinations({
      repoPath: req.repoPath,
      files: changedPaths,
      astNodes: nodes
    });
    for (const d of slopDiags) {
      candidates.push(this.diagnosticToFinding(d, blastByFile.get(d.file)));
    }

    // 2e. Technical SEO & GEO AI Search Visibility Audit (in comprehensive mode for web repos)
    let seoScore: number | undefined;
    let geoScore: number | undefined;
    if (req.mode === 'comprehensive' && isWholeRepoScope) {
      const seoFiles = isGit ? await git.listTrackedFiles() : changedPaths;
      const seoRes = await scanSeoAndGeo({
        repoPath: req.repoPath,
        files: seoFiles,
        aiClient: req.aiClient
      });
      if (seoRes.checkedFiles > 0) {
        candidates.push(...seoRes.findings);
        seoScore = seoRes.seoScore;
        geoScore = seoRes.geoScore;
      }
    }

    // 2e. Diff / Patch Test Coverage Analysis (LCOV / Istanbul / Cobertura / Go cover.out)
    const coverageRes = await analyzeDiffCoverage(req.repoPath, diffFiles);
    if (coverageRes.findings.length > 0) {
      candidates.push(...coverageRes.findings);
    }

    // 3. Smart File Bundling & Concurrent Multi-Stage AI Pipeline
    const bundles = buildReviewBundles(diffFiles, nodes, edges);
    const eligibleDiffFiles = changedPaths.filter(isEligibleAiSourceFile);
    alignBudgetForScanMode(req.aiClient, {
      mode: req.mode,
      auditDepth: req.auditDepth,
      filesCount: Math.max(1, eligibleDiffFiles.length),
      explicitUserCap: req.explicitUserCap
    });

    if (req.signal?.aborted) throw new DOMException('Review aborted', 'AbortError');
    let stagesCompleted = 1;
    let filesAuditedByAi = 0;
    let budgetStoppedEarly = false;
    let budgetWarning: string | undefined;
    let agent2VerifiedCount = 0;
    let agent2ContestedCount = 0;
    let agent2RefutedCount = 0;

    const discoveryClient = req.aiClientsByStage?.discovery ?? req.aiClient;
    const verifierClient = req.aiClientsByStage?.verifier ?? discoveryClient ?? req.aiClient;
    const discoveryReq = discoveryClient && discoveryClient !== req.aiClient ? { ...req, aiClient: discoveryClient } : req;

    if (discoveryClient?.isConfigured()) {
      stagesCompleted = 2;
      const stageMsg =
        req.mode === 'ultrareview' || req.mode === 'comprehensive'
          ? `Stage 2 Agentic Ultrareview across ${bundles.length} cohesive bundle(s)...`
          : `Stage 2 ${req.mode} AI review across ${bundles.length} cohesive bundle(s)...`;
      this.emit(req, 'ai', 'bundle_review', 60, stageMsg);
      const activeBundles = req.mode === 'fast' ? bundles.slice(0, 4) : bundles;
      const runRes = await this.runBundlesConcurrently(discoveryReq, activeBundles, filteredDiags, blastByFile, nodes, edges);
      candidates.push(...runRes.findings);
      filesAuditedByAi = runRes.filesAuditedCount;
      budgetStoppedEarly = runRes.budgetStoppedEarly;
      budgetWarning = runRes.budgetWarning;

      // Stage 3: Global Cross-Module & Temporal Synthesis Pass (comprehensive / ultrareview / deep across multi-file scope)
      if (
        !budgetStoppedEarly &&
        (req.mode === 'comprehensive' || req.mode === 'ultrareview' || req.mode === 'deep') &&
        bundles.length > 0
      ) {
        stagesCompleted = 3;
        this.emit(req, 'ai', 'cross_module_synthesis', 76, 'Stage 3 Global Cross-Module & Temporal Synthesis...');
        const synth = await runGlobalCrossModuleSynthesisPass({
          aiClient: verifierClient ?? discoveryClient,
          repoId: req.repoId,
          repoPath: req.repoPath,
          repoName: path.basename(req.repoPath),
          nodes,
          edges,
          sliceSummaries: bundles.map((b) => ({
            name: b.name,
            domain: b.domain,
            fileCount: b.files.length,
            files: b.files.map((f) => f.newPath),
            riskScore: 60
          })),
          candidates,
          blastLookup: (file) => blastByFile.get(file) ?? this.indexer.queryBlastRadius(req.repoId, [file])
        });
        candidates.push(...synth.findings);
        if (synth.stoppedEarly && synth.budgetWarning) {
          budgetStoppedEarly = true;
          budgetWarning = synth.budgetWarning;
        }
      }
    } else {
      this.emit(req, 'ai', 'deterministic_only', 72, 'No AI key configured — using deterministic AST + SAST results.');
    }

    // 4. Deterministic Position-Drift Validation, Memory Suppression & Stage 4 Agent-2 Tool-Using Verification
    this.emit(req, 'validator', 'position_validation', 84, 'Validating file coordinates, exploit reachability, and baseline filters...');
    const restrictToChangedFiles = !isWholeRepoScope;
    const allowedDeltaFiles = new Set([...changedPaths, ...graphDelta.impactedUneditedFiles]);
    const { findings: validatedFindings, stats } = await validateAndFilterFindings(req.repoPath, candidates, {
      astNodes: nodes,
      minSeverity: req.minSeverity ?? 'low',
      ...(restrictToChangedFiles ? { validFiles: allowedDeltaFiles } : {})
    });
    const memFiltered = await filterFindingsByMemory(req.repoPath, validatedFindings);
    const baselineFiltered = await filterFindingsByBaseline(req.repoPath, memFiltered.findings);

    let postVerifyFindings = baselineFiltered.findings;
    if (
      verifierClient?.isConfigured() &&
      !budgetStoppedEarly &&
      postVerifyFindings.length > 0 &&
      (req.mode === 'debate' || req.mode === 'adversarial' || req.mode === 'ultrareview' || req.mode === 'comprehensive')
    ) {
      stagesCompleted = Math.max(stagesCompleted, req.mode === 'comprehensive' || req.mode === 'ultrareview' ? 4 : 3);
      this.emit(req, 'validator', 'agent2_verifier', 91, 'Stage 4 Independent Agent-2 verifying findings with AST & git tools...');
      const verifyRes = await runIndependentVerifierStage({
        aiClient: verifierClient,
        repoPath: req.repoPath,
        nodes,
        edges,
        candidates: postVerifyFindings,
        contextSummary: `Mode: ${req.mode}, Files: ${changedPaths.slice(0, 15).join(', ')}`
      });
      postVerifyFindings = verifyRes.verifiedFindings;
      agent2VerifiedCount = verifyRes.verifiedCount;
      agent2ContestedCount = verifyRes.contestedCount;
      agent2RefutedCount = verifyRes.refutedCount;
      if (verifyRes.stoppedEarly && verifyRes.budgetWarning) {
        budgetStoppedEarly = true;
        budgetWarning = verifyRes.budgetWarning;
      }
    }

    const activePacks = this.db.getSetting<CompliancePackId[]>('audit.compliancePacks', []) ?? [];
    if (activePacks.length > 0) {
      const compFindings = await runCompliancePackChecks(req.repoPath, changedPaths, activePacks);
      postVerifyFindings.push(...compFindings);
    }
    const reachabilityAnnotated = annotateFindingsReachability(postVerifyFindings, nodes, edges);
    const taggedFindings = applyCompliancePackTags(reachabilityAnnotated, activePacks);
    const findings = isGit ? await enrichFindingsArcheology(req.repoPath, taggedFindings) : taggedFindings;

    const actualTokensUsed =
      (discoveryClient?.budgeter.getUsedTokens() ?? 0) +
      (verifierClient && verifierClient.budgeter !== discoveryClient?.budgeter ? verifierClient.budgeter.getUsedTokens() : 0);
    const totalSuppressed = memFiltered.suppressedCount + baselineFiltered.suppressedCount;
    const summary = [
      `Scanned ${changedPaths.length} file(s) across ${bundles.length} cohesive bundle(s) in \`${req.mode}\` mode.`,
      discoveryClient?.isConfigured() ? `AI audited ${filesAuditedByAi}/${Math.max(filesAuditedByAi, eligibleDiffFiles.length)} eligible file(s) (${actualTokensUsed.toLocaleString()} tokens, Agent-2 verified: ${agent2VerifiedCount}, refuted: ${agent2RefutedCount}).` : '',
      coverageRes.summary.detected
        ? `Patch Coverage: ${coverageRes.summary.patchCoveragePercent}% (${coverageRes.summary.changedLinesCovered}/${coverageRes.summary.changedLinesTotal} lines).`
        : '',
      seoScore !== undefined ? `SEO ${seoScore}/100 · GEO ${geoScore}/100.` : '',
      `Tools: ${sastRes.toolsExecuted.join(', ')}.`,
      `Findings: ${findings.length} verified (${stats.droppedDrift} coordinate-drift dropped, ${stats.deduplicated} deduplicated, ${totalSuppressed} muted by memory/baseline).`,
      budgetWarning ? `Budget Notice: ${budgetWarning}` : ''
    ]
      .filter(Boolean)
      .join(' ');

    this.emit(req, 'core', 'completed', 100, 'Review complete.');
    return buildValidatedReviewOutput(summary, findings, [], {
      ...(seoScore !== undefined ? { seoScore } : {}),
      ...(geoScore !== undefined ? { geoScore } : {}),
      ...(coverageRes.summary.detected ? { coverageSummary: coverageRes.summary } : {}),
      pipelineMetrics: {
        stagesCompleted,
        filesAuditedByAi,
        totalEligibleFiles: Math.max(filesAuditedByAi, eligibleDiffFiles.length),
        actualTokensUsed,
        agent2VerifiedCount,
        agent2RefutedCount,
        agent2ContestedCount,
        ...(discoveryClient?.isConfigured() ? { discoveryModel: `${discoveryClient.config.provider}/${discoveryClient.config.model}` } : {}),
        ...(verifierClient?.isConfigured() ? { verifierModel: `${verifierClient.config.provider}/${verifierClient.config.model}` } : {}),
        ...(budgetStoppedEarly ? { budgetStoppedEarly: true } : {}),
        ...(budgetWarning ? { budgetWarning } : {})
      }
    });
  }

  private async collectTargetDiff(
    req: ReviewRunRequest,
    git: GitAdapter,
    isGit: boolean
  ): Promise<DiffFile[]> {
    if (req.target === 'local_uncommitted' && isGit) {
      return git.getLocalUncommittedDiff();
    }
    if ((req.target === 'branch_diff' || req.target === 'pr') && isGit) {
      return git.getBranchDiff(req.baseRef, req.headRef ?? 'HEAD');
    }

    // directory / main_full fallback: collect ALL eligible files in comprehensive mode without silent truncation
    const root = req.directoryPath ? path.resolve(req.repoPath, req.directoryPath) : req.repoPath;
    const files: DiffFile[] = [];
    const tracked = isGit && !req.directoryPath ? await git.listTrackedFiles() : await this.walkFiles(root, req.repoPath);
    const eligiblePaths = tracked.filter((rel) => req.mode !== 'comprehensive' || isEligibleAiSourceFile(rel));
    const isUnlimited = req.mode === 'comprehensive' || req.auditDepth === 'exhaustive_fortress';
    const pathsToLoad = isUnlimited ? eligiblePaths : eligiblePaths.slice(0, 800);

    for (const rel of pathsToLoad) {
      try {
        const abs = path.join(req.repoPath, rel);
        const stat = await fs.stat(abs);
        if (!stat.isFile()) continue;
        if (!isUnlimited && stat.size > 2_000_000) continue;
        const lines = await readTextLinesStreaming(abs, stat.size);
        if (!lines) continue;
        const added = lines.map((_, i) => i + 1);
        const rawDiff = lines.join('\n');
        files.push({
          oldPath: rel,
          newPath: rel,
          status: 'modified',
          hunks: [
            {
              oldStart: 1,
              oldCount: lines.length,
              newStart: 1,
              newCount: lines.length,
              header: `@@ -1,${lines.length} +1,${lines.length} @@`,
              addedLines: added,
              deletedLines: [],
              content: lines.map((l, idx) => `[L${idx + 1}] ${l}`).join('\n')
            }
          ],
          addedLineSet: new Set(added),
          rawDiff
        });
      } catch {
        // skip unreadable
      }
    }
    return files;
  }

  private async walkFiles(dir: string, base: string): Promise<string[]> {
    const out: string[] = [];
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules' || e.name === 'dist' || e.name === '.codepulse') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        out.push(...(await this.walkFiles(full, base)));
      } else if (e.isFile()) {
        out.push(toPosixPath(path.relative(base, full)));
      }
    }
    return out;
  }

  private diagnosticToFinding(
    diag: NormalizedDiagnostic,
    blast?: BlastRadiusQueryResult
  ): ReviewFinding {
    return {
      id: `sast-${crypto.createHash('sha1').update(`${diag.ruleId}:${diag.file}:${diag.lineStart}:${diag.message}`).digest('hex').slice(0, 10)}`,
      severity: diag.severity,
      tier: mapSeverityToTier(diag.severity),
      confidence: 0.92,
      category: diag.category,
      title: `[${diag.tool}] ${diag.ruleId}: ${diag.message.slice(0, 90)}`,
      body: diag.message + (diag.snippet ? `\n\nEvidence:\n\`\`\`\n${diag.snippet}\n\`\`\`` : ''),
      file: diag.file,
      line_start: diag.lineStart,
      line_end: diag.lineEnd,
      source: 'sast',
      rule_id: diag.ruleId,
      cwe: diag.cwe,
      cveId: diag.cveId,
      epssScore: diag.epssScore,
      epssPercentile: diag.epssPercentile,
      cisaKev: diag.cisaKev,
      blast_radius: {
        risk_score: blast?.riskScore ?? 20,
        direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
        affected_tests: blast?.affectedTests ?? [],
        impacted_files: blast?.dependents ?? []
      },
      recommendation: diag.suggestion ?? 'Address the static analysis diagnostic.',
      evidence: diag.snippet,
      status: 'open'
    };
  }

  private async runBundlesConcurrently(
    req: ReviewRunRequest,
    bundles: ReviewBundle[],
    sastDiags: NormalizedDiagnostic[],
    blastByFile: Map<string, BlastRadiusQueryResult>,
    nodes: AstNodeRecord[],
    edges: AstEdgeRecord[]
  ): Promise<{
    findings: ReviewFinding[];
    filesAuditedCount: number;
    budgetStoppedEarly: boolean;
    budgetWarning?: string;
  }> {
    const concurrency = Math.max(1, Math.min(req.concurrency ?? 3, 5));
    const results: ReviewFinding[] = [];
    const auditedFiles = new Set<string>();
    let budgetStoppedEarly = false;
    let budgetWarning: string | undefined;
    let cursor = 0;

    const worker = async () => {
      while (cursor < bundles.length && !budgetStoppedEarly) {
        if (req.signal?.aborted) {
          throw new DOMException('AI bundle review aborted', 'AbortError');
        }
        const bundle = bundles[cursor++]!;
        try {
          const bundleFindings = await this.reviewSingleBundle(req, bundle, sastDiags, blastByFile, nodes, edges);
          results.push(...bundleFindings);
          for (const bf of bundle.files) auditedFiles.add(toPosixPath(bf.newPath));
        } catch (err) {
          if (req.signal?.aborted) throw err;
          if (err instanceof TokenBudgetExceededError) {
            budgetStoppedEarly = true;
            budgetWarning = err.message;
            this.emit(req, 'ai', 'budget_limit', 74, `Budget limit reached at bundle ${bundle.name}: ${err.message}`);
            break;
          }
          this.emit(req, 'ai', 'bundle_warning', 70, `Bundle ${bundle.name} AI pass skipped: ${(err as Error).message}`);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, bundles.length) }, () => worker()));
    return { findings: results, filesAuditedCount: auditedFiles.size, budgetStoppedEarly, budgetWarning };
  }

  private async reviewSingleBundle(
    req: ReviewRunRequest,
    bundle: ReviewBundle,
    sastDiags: NormalizedDiagnostic[],
    blastByFile: Map<string, BlastRadiusQueryResult>,
    nodes: AstNodeRecord[],
    edges: AstEdgeRecord[]
  ): Promise<ReviewFinding[]> {
    const ai = req.aiClient!;
    const bundleFiles = new Set(bundle.files.map((f) => toPosixPath(f.newPath)));
    const bundleSast = sastDiags.filter((d) => bundleFiles.has(d.file));

    const blastSummary = bundle.files.map((f) => {
      const b = blastByFile.get(toPosixPath(f.newPath));
      return {
        file: f.newPath,
        risk_score: b?.riskScore ?? 0,
        callers: b?.directCallers.slice(0, 6) ?? [],
        affected_tests: b?.affectedTests ?? []
      };
    });

    const unlimited = req.mode === 'comprehensive' || req.auditDepth === 'exhaustive_fortress';
    const diffContext = maskSecrets(
      bundle.files
        .map((f) => {
          const text = unlimited
            ? f.rawDiff
            : f.rawDiff.slice(0, 12_000);
          return `### FILE: ${f.newPath} (${f.status})\n${text}`;
        })
        .join('\n\n')
    );

    const adversarialInstruction =
      req.mode === 'comprehensive'
        ? 'FULL SPECTRUM AUDIT MODE: Run both rigorous bug/security discovery and adversarial pressure-testing across architecture boundaries, auth/RBAC, concurrency, performance/N+1, reliability, environment config, accessibility, and data consistency.'
        : req.mode === 'adversarial'
          ? 'ADVERSARIAL PRESSURE-TEST MODE: Actively challenge architecture assumptions, auth/RBAC boundaries, concurrency/race conditions, financial/currency math precision, fail-open paths, and rollback safety.'
          : req.mode === 'security'
            ? 'SECURITY AUDIT MODE: Prioritize injection, auth bypass, SSRF, XSS, privilege escalation, secrets, and unsafe deserialization.'
            : 'Focus on real bugs, security, race conditions, null-safety, financial precision, and architectural regressions. Avoid style nitpicks.';

    // Persona A: Stage 2 Discovery Agent (with AST/history tool support in ultrareview & comprehensive)
    const personaAPrompt = `You are Persona A (Principal Code Reviewer & Bug Hunter).
${adversarialInstruction}
Verify every claim strictly against the provided diff and AST blast radius. Never invent files or line numbers.
Return ONLY valid JSON: { "findings": [ { "severity": "critical|high|medium|low", "confidence": 0.0-1.0, "category": "security|auth|logic|finance|concurrency|null-safety|performance|architecture|migration-drift|testing|accessibility|dead-code|env-config|reliability|i18n|iac-docker", "title": "...", "body": "...", "file": "exact/path", "line_start": 1, "line_end": 1, "symbol": "optionalSymbol", "recommendation": "...", "patch_suggestion": "optional diff", "evidence": "exact code snippet" } ] }`;

    const userContext = JSON.stringify({
      bundle: bundle.name,
      domain: bundle.domain,
      blast_radius: blastSummary,
      verified_sast_facts: bundleSast
    }) + `\n\nDIFFS:\n${diffContext}`;

    let rawFindings: AiRawFinding[] = [];
    if (req.mode === 'ultrareview' || req.mode === 'comprehensive') {
      const hasElevatedRisk = blastSummary.some((b) => b.risk_score >= 30 || b.callers.length > 0);
      const transcript: string[] = [];
      for (let turn = 0; turn < 5; turn++) {
        const nudge =
          hasElevatedRisk && turn === 0
            ? 'For medium/high-risk symbols or callers above, first invoke read-only AST/history tools to inspect actual definitions, callers, SQL schemas, or recent commits before finalizing.'
            : '';
        const agentPrompt = `${personaAPrompt}
AGENTIC ULTRAREVIEW TURN ${turn + 1}/5:
${nudge}
- To run tools first, reply with: { "tool_calls": [ { "tool": "read_file_lines"|"get_symbol_definition"|"find_callers"|"inspect_db_schema"|"get_git_history", "file": "...", "line_start": 1, "line_end": 65, "symbol": "..." } ], "findings": [] }
- When ready to finalize, reply with { "findings": [...] }.`;
        const turnRes = await ai.complete({
          systemPrompt: agentPrompt,
          userPrompt: transcript.length > 0 ? `${userContext}\n\nPREVIOUS_TOOL_RESULTS:\n${transcript.join('\n')}` : userContext,
          temperature: 0.15,
          jsonMode: true
        });
        const turnObj = extractJsonObjectSafe<{
          tool_calls?: AgentToolCall[];
          findings?: AiRawFinding[];
        }>(turnRes.text);
        if (turnObj?.tool_calls && turnObj.tool_calls.length > 0 && turn < 4) {
          for (const tc of turnObj.tool_calls.slice(0, 3)) {
            const out = await executeAgentReadOnlyTool(req.repoPath, nodes, edges, tc);
            transcript.push(`TOOL(${tc.tool} ${tc.file || tc.symbol || ''}):\n${out.slice(0, 3500)}`);
          }
          continue;
        }
        rawFindings = Array.isArray(turnObj?.findings) ? turnObj.findings : [];
        break;
      }
    } else {
      const passA = await ai.complete({
        systemPrompt: personaAPrompt,
        userPrompt: userContext,
        temperature: 0.15,
        jsonMode: true,
        useFastModel: req.mode === 'fast'
      });

      const parsedA = extractJsonObjectSafe<{ findings?: AiRawFinding[] }>(passA.text);
      rawFindings = Array.isArray(parsedA?.findings) ? parsedA.findings : [];
    }

    return rawFindings.map((item) =>
      this.toAiFinding(
        item,
        req.mode,
        blastByFile.get(toPosixPath(item.file)),
        req.mode === 'fast' ? { status: 'single_pass' } : undefined
      )
    );
  }

  private toAiFinding(
    item: AiRawFinding,
    mode: ReviewMode,
    blast: BlastRadiusQueryResult | undefined,
    debate: ReviewFinding['debate']
  ): ReviewFinding {
    const file = toPosixPath(item.file);
    return {
      id: `ai-${crypto.createHash('sha1').update(`${file}:${item.line_start}:${item.title}`).digest('hex').slice(0, 10)}`,
      severity: item.severity ?? 'medium',
      tier: mapSeverityToTier(item.severity ?? 'medium'),
      confidence: Math.max(0, Math.min(1, Number(item.confidence ?? 0.75))),
      category: item.category ?? 'logic',
      title: item.title,
      body: item.body,
      file,
      line_start: Math.max(1, Number(item.line_start ?? 1)),
      line_end: Math.max(1, Number(item.line_end ?? item.line_start ?? 1)),
      symbol: item.symbol,
      source:
        mode === 'debate'
          ? 'debate'
          : mode === 'adversarial'
            ? 'adversarial'
            : mode === 'ultrareview'
              ? 'ultrareview'
              : 'ai',
      blast_radius: {
        risk_score: blast?.riskScore ?? 25,
        direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
        affected_tests: blast?.affectedTests ?? [],
        impacted_files: blast?.dependents ?? []
      },
      recommendation: item.recommendation,
      patch_suggestion: item.patch_suggestion,
      evidence: item.evidence,
      debate,
      status: 'open'
    };
  }
}
