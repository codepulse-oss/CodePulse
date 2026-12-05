import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { TokenBudgetExceededError, type ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter } from '../git/git-adapter.js';
import { computeWeightedPageRank } from '../graph/pagerank-map.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import {
  alignBudgetForScanMode,
  executeAgentReadOnlyTool,
  extractJsonObjectSafe,
  isEligibleAiSourceFile,
  partitionFilesIntoTokenBatches,
  runGlobalCrossModuleSynthesisPass,
  runIndependentVerifierStage,
  type AgentToolCall
} from '../review/pipeline-stages.js';
import { buildValidatedReviewOutput, validateAndFilterFindings } from '../review/validator.js';
import { filterFindingsByMemory } from '../review/memory.js';
import { scanDependenciesWithOsv } from '../sast/osv-scanner.js';
import { runSastSuite } from '../sast/runner.js';
import { runCrossLayerDriftRadar } from './cross-layer-radar.js';
import { runExtendedDetectors } from './extended-detectors.js';
import { annotateFindingsReachability } from './reachability.js';
import { detectAiSlopAndHallucinations } from './slop-detector.js';
import { analyzeDeadCodeAndUnusedDeps } from './dead-code-analyzer.js';
import { detectArchitectureLayerViolations } from './architecture-guard.js';
import { runDeepIacScanner } from './iac-scanner.js';
import { filterFindingsByBaseline } from './baseline.js';
import { enrichFindingsArcheology } from './archeology.js';
import { scanSeoAndGeo } from './seo-geo-scanner.js';
import {
  mapSeverityToTier,
  type AstNodeRecord,
  type ReviewFinding,
  type ReviewMode,
  type ReviewOutput
} from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';
import { buildAndPersistSemanticSlices } from './semantic-slices.js';

export interface MainScanOptions {
  repoId: string;
  repoPath: string;
  jobId?: string;
  mode?: ReviewMode;
  forceFullRescan?: boolean;
  enableExternalSast?: boolean;
  enableOsv?: boolean;
  enableRadar?: boolean;
  includeSeoGeo?: boolean;
  explicitUserCap?: number;
  aiClient?: ByokAiClient;
  signal?: AbortSignal;
  onProgress?: (progress: number, message: string) => void;
}

export interface MainScanResult {
  output: ReviewOutput;
  slicesTotal: number;
  slicesAudited: number;
  slicesCached: number;
}

/**
 * Scan the entire default branch (`main`/`master`) slice-by-slice with incremental
 * SHA caching, hunting cross-module bugs:
 * - SQL migration vs TypeScript type drift
 * - Unauthenticated API routes / fail-open cron handlers
 * - Financial precision / race conditions / SAST defects
 */
export async function scanMainBranch(
  db: CodePulseDatabase,
  options: MainScanOptions
): Promise<MainScanResult> {
  const { repoId, repoPath, jobId = null, forceFullRescan = false, aiClient, signal, onProgress } = options;
  const effectiveForceRescan = forceFullRescan || options.mode === 'comprehensive';
  const git = new GitAdapter(repoPath);
  const indexer = new TreeSitterGraphIndexer(db);

  onProgress?.(10, 'Indexing repository AST graph...');
  await indexer.indexRepository(repoId, repoPath, undefined, signal);
  if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
  const nodes = db.getAstNodesForRepo(repoId);

  const isGit = await git.isGitRepo();
  const files = isGit
    ? await git.listTrackedFiles()
    : Array.from(new Set(nodes.map((n) => n.file)));

  onProgress?.(25, `Partitioning ${files.length} files into semantic feature slices...`);
  const slices = await buildAndPersistSemanticSlices({
    db,
    repoId,
    repoPath,
    jobId,
    files,
    astNodes: nodes
  });

  const findings: ReviewFinding[] = [];
  let slicesAudited = 0;
  let slicesCached = 0;

  // Cross-module deterministic detector 1: SQL table vs TypeScript model drift
  findings.push(...(await detectSqlToTypeScriptDrift(repoPath, nodes)));

  // Cross-module deterministic detector 2: Unauthenticated route handlers
  findings.push(...(await detectUnguardedRoutes(repoPath, nodes)));

  // Cross-layer Contract & Drift Radar (DB <-> TS <-> API Routes <-> Frontend Fetch)
  if (options.enableRadar !== false) {
    findings.push(...(await runCrossLayerDriftRadar(repoPath, nodes)));
  }

  // Zero-token OSV Dependency CVE scan (gracefully offline-safe)
  if (options.enableOsv !== false) {
    const osvRes = await scanDependenciesWithOsv({ repoPath, db });
    for (const d of osvRes.diagnostics) {
      const blast = indexer.queryBlastRadius(repoId, [d.file]);
      findings.push({
        id: `osv-${crypto.createHash('sha1').update(`${d.ruleId}:${d.file}:${d.lineStart}`).digest('hex').slice(0, 10)}`,
        severity: d.severity,
        tier: mapSeverityToTier(d.severity),
        confidence: 0.96,
        category: d.category,
        title: `[OSV CVE] ${d.ruleId}: ${d.message.slice(0, 90)}`,
        body: d.message,
        file: d.file,
        line_start: d.lineStart,
        line_end: d.lineEnd,
        source: 'sast',
        rule_id: d.ruleId,
        cwe: d.cwe,
        cveId: d.cveId,
        epssScore: d.epssScore,
        epssPercentile: d.epssPercentile,
        cisaKev: d.cisaKev,
        blast_radius: {
          risk_score: blast.riskScore,
          direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
          affected_tests: blast.affectedTests,
          impacted_files: blast.dependents
        },
        recommendation: d.suggestion ?? 'Upgrade dependency to a patched version.',
        status: 'open'
      });
    }
  }

  // Extended 7-Family Detectors (A11y, Dead Code, Perf/N+1, Env/Config, Reliability, i18n, Docker/CI)
  onProgress?.(30, 'Running extended deterministic & semantic suite...');
  const extDiagnostics = await runExtendedDetectors({ repoPath, files, signal });
  for (const d of extDiagnostics) {
    const blast = indexer.queryBlastRadius(repoId, [d.file]);
    findings.push({
      id: `ext-${crypto.createHash('sha1').update(`${d.ruleId}:${d.file}:${d.lineStart}`).digest('hex').slice(0, 10)}`,
      severity: d.severity,
      tier: mapSeverityToTier(d.severity),
      confidence: 0.9,
      category: d.category,
      title: `[Extended] ${d.ruleId}: ${d.message.slice(0, 90)}`,
      body: d.message + (d.snippet ? `\n\n\`\`\`\n${d.snippet}\n\`\`\`` : ''),
      file: d.file,
      line_start: d.lineStart,
      line_end: d.lineEnd,
      source: 'sast',
      rule_id: d.ruleId,
      blast_radius: {
        risk_score: blast.riskScore,
        direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
        affected_tests: blast.affectedTests,
        impacted_files: blast.dependents
      },
      recommendation: d.suggestion ?? 'Resolve extended audit diagnostic.',
      evidence: d.snippet,
      status: 'open'
    });
  }

  // Deep Cloud, Container, Kubernetes, Terraform & GitHub Actions IaC scanner + Architecture boundaries
  const iacRes = await runDeepIacScanner(repoPath, files);
  findings.push(...iacRes.findings);

  const astEdgesForRepo = db.getAstEdgesForRepo(repoId);
  const rankedFiles = computeWeightedPageRank(nodes, astEdgesForRepo);
  alignBudgetForScanMode(aiClient, {
    mode: options.mode ?? 'deep',
    filesCount: files.filter(isEligibleAiSourceFile).length,
    explicitUserCap: options.explicitUserCap
  });

  const archRes = await detectArchitectureLayerViolations({
    repoPath,
    nodes,
    edges: astEdgesForRepo
  });
  findings.push(...archRes.findings);

  if (options.mode === 'comprehensive') {
    const knipRes = await analyzeDeadCodeAndUnusedDeps(repoPath, nodes, astEdgesForRepo);
    findings.push(...knipRes.findings);
  }

  let seoScore: number | undefined;
  let geoScore: number | undefined;
  if (options.includeSeoGeo !== false || options.mode === 'comprehensive') {
    const seoGeoRes = await scanSeoAndGeo({ repoPath, files, aiClient });
    if (seoGeoRes.checkedFiles > 0) {
      findings.push(...seoGeoRes.findings);
      seoScore = seoGeoRes.seoScore;
      geoScore = seoGeoRes.geoScore;
    }
  }

  const eligibleAllFiles = files.filter(isEligibleAiSourceFile);
  const auditedAiFiles = new Set<string>();
  let budgetStoppedEarly = false;
  let budgetWarning: string | undefined;

  const total = Math.max(1, slices.length);
  for (let i = 0; i < slices.length; i++) {
    if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
    const slice = slices[i]!;
    const sliceWasAiAudited = Boolean(slice.summary?.includes('AI-audited'));
    const canReuseSlice =
      !effectiveForceRescan &&
      slice.status === 'completed' &&
      (!aiClient?.isConfigured() || slice.domain === 'tests' || sliceWasAiAudited);
    if (canReuseSlice) {
      slicesCached++;
      continue;
    }

    onProgress?.(35 + Math.round(((i + 1) / total) * 42), `Stage 2 auditing slice: ${slice.name}...`);
    db.upsertSlice({ ...slice, status: 'running' });

    const sast = await runSastSuite({
      repoPath,
      files: slice.files,
      enableExternalTools: options.enableExternalSast ?? false
    });

    for (const d of sast.diagnostics) {
      const blast = indexer.queryBlastRadius(repoId, [d.file]);
      findings.push({
        id: `main-${crypto.createHash('sha1').update(`${d.ruleId}:${d.file}:${d.lineStart}`).digest('hex').slice(0, 10)}`,
        severity: d.severity,
        tier: mapSeverityToTier(d.severity),
        confidence: 0.92,
        category: d.category,
        title: `[Main Audit/${slice.domain}] ${d.ruleId}: ${d.message.slice(0, 80)}`,
        body: d.message + (d.snippet ? `\n\n\`\`\`\n${d.snippet}\n\`\`\`` : ''),
        file: d.file,
        line_start: d.lineStart,
        line_end: d.lineEnd,
        source: 'sast',
        rule_id: d.ruleId,
        blast_radius: {
          risk_score: blast.riskScore,
          direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
          affected_tests: blast.affectedTests,
          impacted_files: blast.dependents
        },
        recommendation: d.suggestion ?? 'Resolve diagnostic in main branch slice.',
        evidence: d.snippet,
        status: 'open'
      });
    }

    // Stage 2: Sub-batched AI deep audit covering EVERY eligible file in the semantic slice (no 8-file truncation)
    if (aiClient?.isConfigured() && slice.files.length > 0 && slice.domain !== 'tests' && !budgetStoppedEarly) {
      const { batches } = await partitionFilesIntoTokenBatches(repoPath, slice.files, rankedFiles, {
        targetBatchTokens: 11_500,
        maxFilesPerBatch: 9
      });
      for (const batch of batches) {
        if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
        try {
          const batchBody = batch.files.map((x) => x.snippet).join('\n\n');
          const transcript: string[] = [];
          const useAgentTools = options.mode === 'comprehensive' || options.mode === 'ultrareview';
          const maxTurns = useAgentTools ? 3 : 1;

          for (let turn = 0; turn < maxTurns; turn++) {
            const sysPrompt = `You are Stage 2 Discovery Agent (Persona A) auditing the "${slice.domain}" semantic slice (batch ${batch.batchIndex}/${batches.length}).
Hunt for cross-module bugs: missing auth/RBAC checks, currency/unit drift, race conditions, injection, fail-open paths, and SQL/TS mismatches.
${useAgentTools ? `For medium/high-risk files, inspect cross-file callers/schemas/git history first via {"tool_calls":[{"tool":"find_callers"|"get_symbol_definition"|"read_file_lines"|"inspect_db_schema"|"get_git_history",...}],"findings":[]} before returning final JSON.` : ''}
Return ONLY valid JSON: { "findings": [ { "severity": "critical|high|medium|low", "confidence": 0.0-1.0, "category": "security|auth|logic|finance|concurrency|migration-drift|architecture|reliability", "title": "...", "body": "...", "file": "exact/path", "line_start": 1, "line_end": 1, "symbol": "optionalSymbol", "recommendation": "...", "evidence": "exact code snippet" } ] }`;

            const aiRes = await aiClient.complete({
              systemPrompt: sysPrompt,
              userPrompt: transcript.length > 0 ? `${batchBody}\n\nTOOL_RESULTS:\n${transcript.join('\n')}` : batchBody,
              jsonMode: true,
              temperature: 0.12
            });

            const parsedTurn = extractJsonObjectSafe<{
              tool_calls?: AgentToolCall[];
              findings?: Array<Partial<ReviewFinding>>;
            }>(aiRes.text);

            if (useAgentTools && parsedTurn?.tool_calls && parsedTurn.tool_calls.length > 0 && turn < maxTurns - 1) {
              for (const tc of parsedTurn.tool_calls.slice(0, 3)) {
                const out = await executeAgentReadOnlyTool(repoPath, nodes, astEdgesForRepo, tc);
                transcript.push(`TOOL(${tc.tool} ${tc.file || tc.symbol || ''}):\n${out.slice(0, 3200)}`);
              }
              continue;
            }

            for (const f of parsedTurn?.findings ?? []) {
              if (!f.file || !f.title) continue;
              const file = toPosixPath(f.file);
              const blast = indexer.queryBlastRadius(repoId, [file]);
              findings.push({
                id: `main-ai-${crypto.createHash('sha1').update(`${file}:${f.line_start}:${f.title}`).digest('hex').slice(0, 10)}`,
                severity: f.severity ?? 'medium',
                tier: mapSeverityToTier(f.severity ?? 'medium'),
                confidence: Number(f.confidence ?? 0.8),
                category: f.category ?? 'logic',
                title: f.title,
                body: f.body ?? f.title,
                file,
                line_start: Number(f.line_start ?? 1),
                line_end: Number(f.line_end ?? f.line_start ?? 1),
                symbol: f.symbol,
                source: 'ai',
                blast_radius: {
                  risk_score: blast.riskScore,
                  direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
                  affected_tests: blast.affectedTests,
                  impacted_files: blast.dependents
                },
                recommendation: f.recommendation ?? 'Review and fix.',
                evidence: f.evidence,
                status: 'open'
              });
            }
            for (const fEntry of batch.files) auditedAiFiles.add(fEntry.file);
            break;
          }
        } catch (err) {
          if (err instanceof TokenBudgetExceededError) {
            budgetStoppedEarly = true;
            budgetWarning = err.message;
            onProgress?.(78, `Token cap reached cleanly: ${err.message}`);
            break;
          }
          onProgress?.(76, `Slice ${slice.name} batch ${batch.batchIndex} warning: ${(err as Error).message}`);
        }
      }
    }

    db.upsertSlice({
      ...slice,
      status: 'completed',
      summary: `Audited ${slice.files.length} file(s)${aiClient?.isConfigured() && slice.domain !== 'tests' ? ' (AI-audited)' : ''}`
    });
    slicesAudited++;
  }

  // Stage 3: Global Cross-Module & Temporal Synthesis Pass (PageRank + Schema + git log --stat + slices)
  let stagesCompleted = aiClient?.isConfigured() ? 2 : 1;
  if (aiClient?.isConfigured() && !budgetStoppedEarly) {
    stagesCompleted = 3;
    onProgress?.(82, 'Stage 3 Global Cross-Module & Temporal Synthesis...');
    const synthRes = await runGlobalCrossModuleSynthesisPass({
      aiClient,
      repoId,
      repoPath,
      repoName: db.getRepo(repoId)?.name ?? path.basename(repoPath),
      nodes,
      edges: astEdgesForRepo,
      sliceSummaries: slices.map((s) => ({
        name: s.name,
        domain: s.domain,
        fileCount: s.files.length,
        files: s.files,
        riskScore: s.riskScore
      })),
      candidates: findings,
      blastLookup: (file) => indexer.queryBlastRadius(repoId, [file])
    });
    findings.push(...synthRes.findings);
    if (synthRes.stoppedEarly && synthRes.budgetWarning) {
      budgetStoppedEarly = true;
      budgetWarning = synthRes.budgetWarning;
    }
  }

  onProgress?.(88, 'Validating coordinates and running AI-Slop / Baseline filters...');
  const { findings: validatedRaw } = await validateAndFilterFindings(repoPath, findings, {
    astNodes: nodes
  });
  const memFiltered = await filterFindingsByMemory(repoPath, validatedRaw);
  const baselineFiltered = await filterFindingsByBaseline(repoPath, memFiltered.findings);
  const slopDiags = await detectAiSlopAndHallucinations({ repoPath, files, astNodes: nodes });
  for (const d of slopDiags) {
    const blast = indexer.queryBlastRadius(repoId, [d.file]);
    baselineFiltered.findings.push({
      id: `slop-${crypto.createHash('sha1').update(`${d.ruleId}:${d.file}:${d.lineStart}`).digest('hex').slice(0, 10)}`,
      severity: d.severity,
      tier: mapSeverityToTier(d.severity),
      confidence: 0.9,
      category: d.category,
      title: `[AI Slop] ${d.ruleId}: ${d.message.slice(0, 80)}`,
      body: d.message,
      file: d.file,
      line_start: d.lineStart,
      line_end: d.lineEnd,
      source: 'ast',
      rule_id: d.ruleId,
      blast_radius: {
        risk_score: blast.riskScore,
        direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
        affected_tests: blast.affectedTests,
        impacted_files: blast.dependents
      },
      recommendation: d.suggestion ?? 'Resolve hallucinated import or stub.',
      evidence: d.snippet,
      status: 'open'
    });
  }

  // Stage 4: Independent Tool-Using Verifier Agent (Persona B Skeptic)
  let postVerifyFindings = baselineFiltered.findings;
  let agent2VerifiedCount = 0;
  let agent2ContestedCount = 0;
  let agent2RefutedCount = 0;
  if (aiClient?.isConfigured() && !budgetStoppedEarly && postVerifyFindings.length > 0) {
    stagesCompleted = 4;
    onProgress?.(94, 'Stage 4 Agent-2 independent tool-assisted verification...');
    const verifyRes = await runIndependentVerifierStage({
      aiClient,
      repoPath,
      nodes,
      edges: astEdgesForRepo,
      candidates: postVerifyFindings,
      contextSummary: `Main-branch audit (${slices.length} slices, ${auditedAiFiles.size}/${eligibleAllFiles.length} AI-audited files)`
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

  const reachAnnotated = annotateFindingsReachability(postVerifyFindings, nodes, astEdgesForRepo);
  const validated = isGit ? await enrichFindingsArcheology(repoPath, reachAnnotated) : reachAnnotated;

  if (isGit) {
    const sha = await git.getHeadSha();
    db.updateRepoIndexedSha(repoId, sha);
  }

  const actualTokensUsed = aiClient?.budgeter.getUsedTokens() ?? 0;
  const summary = [
    `Main-branch 4-stage audit across ${slices.length} slices (${slicesAudited} audited, ${slicesCached} cached; ${auditedAiFiles.size}/${eligibleAllFiles.length} AI-audited files, ${actualTokensUsed.toLocaleString()} tokens).`,
    `Stage 4 Verifier: ${agent2VerifiedCount} confirmed, ${agent2RefutedCount} refuted.`,
    `Found ${validated.length} verified issue(s).`,
    budgetWarning ? `Budget Notice: ${budgetWarning}` : ''
  ]
    .filter(Boolean)
    .join(' ');
  const output = buildValidatedReviewOutput(summary, validated, [], {
    ...(seoScore !== undefined ? { seoScore } : {}),
    ...(geoScore !== undefined ? { geoScore } : {}),
    pipelineMetrics: {
      stagesCompleted,
      filesAuditedByAi: auditedAiFiles.size,
      totalEligibleFiles: eligibleAllFiles.length,
      actualTokensUsed,
      agent2VerifiedCount,
      agent2RefutedCount,
      agent2ContestedCount,
      ...(budgetStoppedEarly ? { budgetStoppedEarly: true } : {}),
      ...(budgetWarning ? { budgetWarning } : {})
    }
  });
  onProgress?.(100, 'Main-branch audit complete.');

  return {
    output,
    slicesTotal: slices.length,
    slicesAudited,
    slicesCached
  };
}

async function detectSqlToTypeScriptDrift(
  repoPath: string,
  nodes: AstNodeRecord[]
): Promise<ReviewFinding[]> {
  const findings: ReviewFinding[] = [];
  const sqlTables = nodes.filter((n) => n.kind === 'sql_table');
  if (sqlTables.length === 0) return findings;

  const tsInterfaces = nodes.filter((n) => n.kind === 'interface' && n.language === 'typescript');
  for (const tbl of sqlTables) {
    const sqlText = await fs.readFile(path.join(repoPath, tbl.file), 'utf8').catch(() => '');
    const tableBlockMatch = new RegExp(
      `CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?["\`\\[]?${tbl.name.replace('.', '\\.')}["\`\\]]?\\s*\\(([\\s\\S]*?)\\);`,
      'i'
    ).exec(sqlText);
    if (!tableBlockMatch?.[1]) continue;

    const sqlColumns = tableBlockMatch[1]
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|CHECK|--)/i.test(l))
      .map((l) => l.split(/\s+/)[0]?.replace(/["`,]/g, ''))
      .filter((c): c is string => Boolean(c && /^[A-Za-z_][A-Za-z0-9_]*$/.test(c)));

    const matchingIface = tsInterfaces.find(
      (i) => i.name.toLowerCase() === tbl.name.toLowerCase().replace(/s$/, '') || i.name.toLowerCase() === tbl.name.toLowerCase()
    );
    if (!matchingIface) continue;

    const tsText = await fs.readFile(path.join(repoPath, matchingIface.file), 'utf8').catch(() => '');
    const tsLines = tsText.split(/\r?\n/).slice(matchingIface.lineStart - 1, matchingIface.lineEnd).join('\n');

    const missingInTs = sqlColumns.filter((col) => {
      const camel = col.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
      return !tsLines.includes(col) && !tsLines.includes(camel);
    });

    if (missingInTs.length > 0) {
      findings.push({
        id: `drift-${crypto.createHash('sha1').update(`${tbl.name}:${matchingIface.file}`).digest('hex').slice(0, 10)}`,
        severity: 'medium',
        tier: mapSeverityToTier('medium'),
        confidence: 0.84,
        category: 'migration-drift',
        title: `SQL table "${tbl.name}" vs TypeScript interface "${matchingIface.name}" schema drift`,
        body: `SQL columns [${missingInTs.join(', ')}] declared in \`${tbl.file}\` are missing from TypeScript interface \`${matchingIface.name}\` in \`${matchingIface.file}\`.`,
        file: matchingIface.file,
        line_start: matchingIface.lineStart,
        line_end: matchingIface.lineEnd,
        symbol: matchingIface.name,
        source: 'ast',
        blast_radius: {
          risk_score: 55,
          direct_callers: [],
          affected_tests: [],
          impacted_files: [tbl.file]
        },
        recommendation: `Align TypeScript interface \`${matchingIface.name}\` with SQL migration columns: ${missingInTs.join(', ')}.`,
        status: 'open'
      });
    }
  }
  return findings;
}

async function detectUnguardedRoutes(
  repoPath: string,
  nodes: AstNodeRecord[]
): Promise<ReviewFinding[]> {
  const findings: ReviewFinding[] = [];
  const routes = nodes.filter((n) => n.kind === 'route');

  for (const r of routes) {
    if (!/(POST|PUT|PATCH|DELETE)/i.test(r.name)) continue;
    if (/\/(health|login|signin|signup|register|webhook|public)/i.test(r.name)) continue;

    const content = await fs.readFile(path.join(repoPath, r.file), 'utf8').catch(() => '');
    const lines = content.split(/\r?\n/);
    const handlerWindow = lines.slice(Math.max(0, r.lineStart - 3), Math.min(lines.length, r.lineEnd + 15)).join('\n');

    const hasAuthCheck = /(auth|authenticate|requireAuth|verifyJwt|verifySession|req\.user|session|apiKey|token|bearer)/i.test(
      handlerWindow
    );
    if (!hasAuthCheck) {
      findings.push({
        id: `route-auth-${crypto.createHash('sha1').update(`${r.file}:${r.lineStart}:${r.name}`).digest('hex').slice(0, 10)}`,
        severity: 'high',
        tier: mapSeverityToTier('high'),
        confidence: 0.78,
        category: 'auth',
        title: `Mutating route "${r.name}" appears to lack an explicit auth/session guard`,
        body: `Route \`${r.name}\` in \`${r.file}:${r.lineStart}\` performs a state-changing HTTP method without a visible authentication middleware or session check in its handler scope.`,
        file: r.file,
        line_start: r.lineStart,
        line_end: r.lineEnd,
        symbol: r.name,
        source: 'ast',
        blast_radius: {
          risk_score: 75,
          direct_callers: [],
          affected_tests: [],
          impacted_files: []
        },
        recommendation: 'Attach authentication/RBAC middleware or verify the caller session before mutating state.',
        status: 'open'
      });
    }
  }
  return findings;
}
