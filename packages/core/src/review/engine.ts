import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter, type DiffFile } from '../git/git-adapter.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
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
import { analyzeDiffCoverage } from '../testing/coverage-analyzer.js';
import { filterFindingsByMemory } from './memory.js';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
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
  baseRef?: string;
  headRef?: string;
  directoryPath?: string;
  enableExternalSast?: boolean;
  enableOsv?: boolean;
  minSeverity?: FindingSeverity;
  aiClient?: ByokAiClient;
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

    // 1. Incremental Tree-sitter AST Graph Update & Blast Radius
    this.emit(req, 'ast', 'index_graph', 25, `Updating Tree-sitter AST graph for ${changedPaths.length} file(s)...`);
    await this.indexer.indexRepository(req.repoId, req.repoPath, undefined, req.signal);
    if (req.signal?.aborted) throw new DOMException('Review aborted', 'AbortError');
    const nodes = this.db.getAstNodesForRepo(req.repoId);
    const edges = this.db.getAstEdgesForRepo(req.repoId);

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
      req.mode !== 'comprehensive' &&
      (req.target === 'local_uncommitted' || req.target === 'branch_diff' || req.target === 'pr')
        ? filterDiagnosticsToDiff(sastRes.diagnostics, diffFiles, 'diff_context')
        : sastRes.diagnostics;

    const candidates: ReviewFinding[] = filteredDiags.map((d) =>
      this.diagnosticToFinding(d, blastByFile.get(d.file))
    );

    // 2b. Extended 7-Family Detectors (A11y, Dead Code, Perf/N+1, Env, Reliability, i18n, Docker/CI)
    if (req.mode !== 'fast') {
      this.emit(req, 'audit', 'extended_detectors', 48, 'Running extended detectors (A11y, Perf/N+1, Reliability, Env, CI)...');
      const allTrackedOrChanged =
        req.mode === 'comprehensive' && isGit
          ? Array.from(new Set([...changedPaths, ...(await git.listTrackedFiles()).slice(0, 200)]))
          : changedPaths;
      const extDiags = await runExtendedDetectors({
        repoPath: req.repoPath,
        files: allTrackedOrChanged,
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
      const osv = await scanDependenciesWithOsv({ repoPath: req.repoPath });
      for (const d of osv.diagnostics) {
        candidates.push(this.diagnosticToFinding(d, blastByFile.get(d.file)));
      }
    }
    if (req.mode === 'deep' || req.mode === 'security' || req.mode === 'comprehensive' || req.target === 'directory') {
      const radarFindings = await runCrossLayerDriftRadar(req.repoPath, nodes);
      candidates.push(...radarFindings);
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
    if (req.mode === 'comprehensive') {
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

    // 3. Smart File Bundling & Concurrent Multi-Lane AI Review (if AI key configured)
    const bundles = buildReviewBundles(diffFiles, nodes, edges);
    if (req.signal?.aborted) throw new DOMException('Review aborted', 'AbortError');
    if (req.aiClient?.isConfigured() && (req.mode === 'ultrareview' || req.mode === 'comprehensive')) {
      this.emit(
        req,
        'ai',
        'ultrareview_agent',
        60,
        `Running agentic multi-turn Ultrareview across ${bundles.length} cohesive bundle(s)...`
      );
      const ultraFindings = await this.runBundlesConcurrently(req, bundles, filteredDiags, blastByFile, nodes, edges);
      candidates.push(...ultraFindings);
    } else if (req.aiClient?.isConfigured() && req.mode !== 'fast') {
      this.emit(
        req,
        'ai',
        'bundle_review',
        62,
        `Running ${req.mode} AI review across ${bundles.length} cohesive bundle(s)...`
      );
      const aiFindings = await this.runBundlesConcurrently(req, bundles, filteredDiags, blastByFile, nodes, edges);
      candidates.push(...aiFindings);
    } else if (req.aiClient?.isConfigured() && req.mode === 'fast') {
      this.emit(req, 'ai', 'fast_review', 62, `Running fast AI pass across ${bundles.length} bundle(s)...`);
      const aiFindings = await this.runBundlesConcurrently(req, bundles.slice(0, 4), filteredDiags, blastByFile, nodes, edges);
      candidates.push(...aiFindings);
    } else {
      this.emit(req, 'ai', 'deterministic_only', 72, 'No AI key configured — using deterministic AST + SAST results.');
    }

    // 4. Deterministic Position-Drift Validation, Memory Suppression, Reachability & Reflection Filter
    this.emit(req, 'validator', 'position_validation', 86, 'Validating file coordinates, exploit reachability, and reflection filter...');
    const restrictToChangedFiles =
      req.mode !== 'comprehensive' &&
      req.mode !== 'ultrareview' &&
      req.target !== 'directory' &&
      req.target !== 'main_full';
    const { findings: validatedFindings, stats } = await validateAndFilterFindings(req.repoPath, candidates, {
      astNodes: nodes,
      minSeverity: req.minSeverity ?? 'low',
      ...(restrictToChangedFiles ? { validFiles: new Set(changedPaths) } : {})
    });
    const memFiltered = await filterFindingsByMemory(req.repoPath, validatedFindings);
    const baselineFiltered = await filterFindingsByBaseline(req.repoPath, memFiltered.findings);
    const activePacks = this.db.getSetting<CompliancePackId[]>('audit.compliancePacks', []) ?? [];
    if (activePacks.length > 0) {
      const compFindings = await runCompliancePackChecks(req.repoPath, changedPaths, activePacks);
      baselineFiltered.findings.push(...compFindings);
    }
    const reachabilityAnnotated = annotateFindingsReachability(baselineFiltered.findings, nodes, edges);
    const taggedFindings = applyCompliancePackTags(reachabilityAnnotated, activePacks);
    const findings = isGit ? await enrichFindingsArcheology(req.repoPath, taggedFindings) : taggedFindings;

    const totalSuppressed = memFiltered.suppressedCount + baselineFiltered.suppressedCount;
    const summary = [
      `Scanned ${changedPaths.length} file(s) across ${bundles.length} cohesive bundle(s) in \`${req.mode}\` mode.`,
      coverageRes.summary.detected
        ? `Patch Coverage: ${coverageRes.summary.patchCoveragePercent}% (${coverageRes.summary.changedLinesCovered}/${coverageRes.summary.changedLinesTotal} lines).`
        : '',
      seoScore !== undefined ? `SEO ${seoScore}/100 · GEO ${geoScore}/100.` : '',
      `Tools: ${sastRes.toolsExecuted.join(', ')}.`,
      `Findings: ${findings.length} verified (${stats.droppedDrift} coordinate-drift dropped, ${stats.deduplicated} deduplicated, ${totalSuppressed} muted by memory/baseline).`
    ]
      .filter(Boolean)
      .join(' ');

    this.emit(req, 'core', 'completed', 100, 'Review complete.');
    return buildValidatedReviewOutput(summary, findings, [], {
      ...(seoScore !== undefined ? { seoScore } : {}),
      ...(geoScore !== undefined ? { geoScore } : {}),
      ...(coverageRes.summary.detected ? { coverageSummary: coverageRes.summary } : {})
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

    // directory / main_full fallback: treat files in target directory as synthetic DiffFiles
    const root = req.directoryPath ? path.resolve(req.repoPath, req.directoryPath) : req.repoPath;
    const files: DiffFile[] = [];
    const tracked = isGit && !req.directoryPath ? await git.listTrackedFiles() : await this.walkFiles(root, req.repoPath);

    for (const rel of tracked.slice(0, 200)) {
      try {
        const abs = path.join(req.repoPath, rel);
        const stat = await fs.stat(abs);
        if (!stat.isFile() || stat.size > 300_000) continue;
        const content = await fs.readFile(abs, 'utf8');
        if (content.includes('\0')) continue;
        const lines = content.split(/\r?\n/);
        const added = lines.map((_, i) => i + 1);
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
              content: lines.map((l, idx) => `${idx + 1}: ${l}`).join('\n')
            }
          ],
          addedLineSet: new Set(added),
          rawDiff: content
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
  ): Promise<ReviewFinding[]> {
    const concurrency = Math.max(1, Math.min(req.concurrency ?? 3, 5));
    const results: ReviewFinding[] = [];
    let cursor = 0;

    const worker = async () => {
      while (cursor < bundles.length) {
        if (req.signal?.aborted) {
          throw new DOMException('AI bundle review aborted', 'AbortError');
        }
        const bundle = bundles[cursor++]!;
        try {
          const bundleFindings = await this.reviewSingleBundle(req, bundle, sastDiags, blastByFile, nodes, edges);
          results.push(...bundleFindings);
        } catch (err) {
          if (req.signal?.aborted) throw err;
          this.emit(req, 'ai', 'bundle_warning', 70, `Bundle ${bundle.name} AI pass skipped: ${(err as Error).message}`);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, bundles.length) }, () => worker()));
    return results;
  }

  private async executeAgentToolCall(
    repoPath: string,
    nodes: AstNodeRecord[],
    edges: AstEdgeRecord[],
    toolCall: { tool: string; file?: string; line_start?: number; line_end?: number; symbol?: string; query?: string }
  ): Promise<string> {
    const safeRoot = resolveSafeDirectory(repoPath);
    try {
      if (toolCall.tool === 'read_file_lines' && toolCall.file) {
        const abs = safeResolveInside(safeRoot, toolCall.file);
        const raw = await fs.readFile(abs, 'utf8');
        const lines = raw.split(/\r?\n/);
        const start = Math.max(1, Number(toolCall.line_start ?? 1));
        const end = Math.min(lines.length, Math.max(start, Number(toolCall.line_end ?? start + 60)));
        return lines
          .slice(start - 1, end)
          .map((l, idx) => `${start + idx}: ${maskSecrets(l)}`)
          .join('\n');
      }
      if (toolCall.tool === 'get_symbol_definition' && toolCall.symbol) {
        const matches = nodes.filter((n) => n.name === toolCall.symbol || n.qualifiedName.includes(toolCall.symbol!)).slice(0, 6);
        return JSON.stringify(matches.map((m) => ({ file: m.file, kind: m.kind, name: m.name, lineStart: m.lineStart, lineEnd: m.lineEnd, signature: m.signature })));
      }
      if (toolCall.tool === 'find_callers' && toolCall.symbol) {
        const callers = edges.filter((e) => e.targetName === toolCall.symbol).slice(0, 12);
        return JSON.stringify(callers.map((c) => ({ file: c.file, line: c.line, kind: c.kind })));
      }
      if (toolCall.tool === 'inspect_db_schema') {
        const tables = nodes.filter((n) => n.kind === 'sql_table');
        return JSON.stringify(tables.slice(0, 20).map((t) => ({ table: t.name, file: t.file, lineStart: t.lineStart })));
      }
    } catch (err) {
      return `Tool error: ${(err as Error).message}`;
    }
    return 'Unsupported or incomplete tool call.';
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

    const diffContext = maskSecrets(
      bundle.files
        .map((f) => `### FILE: ${f.newPath} (${f.status})\n${f.rawDiff.slice(0, 12_000)}`)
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

    // Persona A: Deep Reviewer / Bug Hunter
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
      // Multi-turn agentic read-only investigation loop (up to 5 turns)
      const transcript: string[] = [];
      for (let turn = 0; turn < 5; turn++) {
        const agentPrompt = `${personaAPrompt}
AGENTIC ULTRAREVIEW TURN ${turn + 1}/5:
You may inspect cross-file callers/callees via read-only tools BEFORE finishing:
- To run tools first, reply with: { "tool_calls": [ { "tool": "read_file_lines"|"get_symbol_definition"|"find_callers"|"inspect_db_schema", "file": "...", "line_start": 1, "line_end": 60, "symbol": "..." } ], "findings": [] }
- When ready to finalize, reply with { "findings": [...] }.`;
        const turnRes = await ai.complete({
          systemPrompt: agentPrompt,
          userPrompt: transcript.length > 0 ? `${userContext}\n\nPREVIOUS_TOOL_RESULTS:\n${transcript.join('\n')}` : userContext,
          temperature: 0.15,
          jsonMode: true
        });
        const turnObj = extractJsonObject<{
          tool_calls?: Array<{ tool: string; file?: string; line_start?: number; line_end?: number; symbol?: string; query?: string }>;
          findings?: AiRawFinding[];
        }>(turnRes.text);
        if (turnObj?.tool_calls && turnObj.tool_calls.length > 0 && turn < 4) {
          for (const tc of turnObj.tool_calls.slice(0, 3)) {
            const out = await this.executeAgentToolCall(req.repoPath, nodes, edges, tc);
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

      const parsedA = extractJsonObject<{ findings?: AiRawFinding[] }>(passA.text);
      rawFindings = Array.isArray(parsedA?.findings) ? parsedA.findings : [];
    }

    // Single-Key Two-Persona Debate (`debate`, `adversarial`, `ultrareview`, or `comprehensive` mode)
    if ((req.mode === 'debate' || req.mode === 'adversarial' || req.mode === 'ultrareview' || req.mode === 'comprehensive') && rawFindings.length > 0) {
      const personaBPrompt = `You are Persona B (Skeptic / Verifier).
Critically test every candidate finding against the diff and AST blast radius.
Refute false positives, confirm real bugs, and surface any missed high-severity risk.
Return ONLY valid JSON: { "agreed": [...], "contested": [...], "refuted_count": 0 }
Each item must keep the finding fields plus "reviewer_argument", "skeptic_argument", and "resolution_note".`;

      const passB = await ai.complete({
        systemPrompt: personaBPrompt,
        userPrompt: `CANDIDATE FINDINGS:\n${JSON.stringify(rawFindings, null, 2)}\n\nCONTEXT:\n${userContext}`,
        temperature: 0.1,
        jsonMode: true
      });

      const debateParsed = extractJsonObject<DebateReviewOutput>(passB.text);
      if (debateParsed) {
        const out: ReviewFinding[] = [];
        for (const item of debateParsed.agreed ?? []) {
          out.push(this.toAiFinding(item, req.mode, blastByFile.get(toPosixPath(item.file)), {
            status: 'agreed',
            reviewer_argument: item.reviewer_argument,
            skeptic_argument: item.skeptic_argument,
            resolution_note: item.resolution_note
          }));
        }
        for (const item of debateParsed.contested ?? []) {
          out.push(this.toAiFinding(item, req.mode, blastByFile.get(toPosixPath(item.file)), {
            status: 'contested',
            reviewer_argument: item.reviewer_argument,
            skeptic_argument: item.skeptic_argument,
            resolution_note: item.resolution_note
          }));
        }
        return out;
      }
    }

    return rawFindings.map((item) =>
      this.toAiFinding(item, req.mode, blastByFile.get(toPosixPath(item.file)), { status: 'single_pass' })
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
