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
  isEligibleAiSourceFile,
  partitionFilesIntoTokenBatches,
  runGlobalCrossModuleSynthesisPass,
  runIndependentVerifierStage,
  runPersonaDiscoveryBatch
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
import { runSqlAndRlsAudit } from './sql-rls-auditor.js';
import { runDataIntegrityScanner } from './data-integrity-scanner.js';
import { runCrossFileTaintTracker } from './taint-tracker.js';
import { runLlmSecurityScanner } from './llm-security-scanner.js';
import { runLogicRaceIdorScanner } from './logic-race-idor-scanner.js';
import { runBugVariantHunter } from './variant-hunter.js';
import { runArchitectureAndI18nAudit } from './architecture-i18n-auditor.js';
import { runTestSuiteAudit } from '../testing/test-suite-runner.js';
import {
  mapSeverityToTier,
  type AstNodeRecord,
  type AuditDepth,
  type ReviewFinding,
  type ReviewMode,
  type ReviewOutput
} from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';
import { buildAndPersistSemanticSlices } from './semantic-slices.js';

export interface MainScanOptions {
  repoId: string;
  repoPath: string;
  jobId?: string;
  mode?: ReviewMode;
  auditDepth?: AuditDepth;
  resumeCheckpoint?: boolean;
  executeTests?: boolean;
  forceFullRescan?: boolean;
  enableExternalSast?: boolean;
  enableOsv?: boolean;
  enableRadar?: boolean;
  includeSeoGeo?: boolean;
  explicitUserCap?: number;
  aiClient?: ByokAiClient;
  aiClientsByStage?: {
    discovery?: ByokAiClient;
    verifier?: ByokAiClient;
    autofix?: ByokAiClient;
  };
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
  const {
    repoId,
    repoPath,
    jobId = null,
    forceFullRescan = false,
    auditDepth = 'standard',
    resumeCheckpoint = true,
    aiClient,
    signal,
    onProgress
  } = options;
  const effectiveMode: ReviewMode = options.mode ?? 'deep';
  const effectiveForceRescan = forceFullRescan || (effectiveMode === 'comprehensive' && auditDepth !== 'exhaustive_fortress');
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
  const blastCache = new Map<string, ReturnType<TreeSitterGraphIndexer['queryBlastRadius']>>();
  const blastLookup = (f: string) => {
    const key = toPosixPath(f);
    let cached = blastCache.get(key);
    if (!cached) {
      cached = indexer.queryBlastRadius(repoId, [key]);
      blastCache.set(key, cached);
    }
    return cached;
  };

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
      const blast = blastLookup(d.file);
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
    const blast = blastLookup(d.file);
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
    mode: effectiveMode,
    auditDepth,
    filesCount: files.filter(isEligibleAiSourceFile).length,
    explicitUserCap: options.explicitUserCap
  });

  onProgress?.(32, 'Running architecture coupling, Auto-Split Plans & i18n parity...');
  const archRes = await detectArchitectureLayerViolations({
    repoPath,
    nodes,
    edges: astEdgesForRepo
  });
  findings.push(...archRes.findings);
  const couplingRes = await runArchitectureAndI18nAudit({
    repoPath,
    files,
    nodes,
    edges: astEdgesForRepo
  });
  findings.push(...couplingRes.findings);

  onProgress?.(34, 'Running SQL/RLS, Data-Integrity, Cross-File Taint, OWASP LLM & Race/IDOR engines...');
  const [sqlFindings, dataIntegrityFindings, taintFindings, llmFindings, logicRaceFindings] = await Promise.all([
    runSqlAndRlsAudit({ repoPath, files, astNodes: nodes, blastLookup }),
    runDataIntegrityScanner({ repoPath, files, blastLookup }),
    runCrossFileTaintTracker({ repoPath, files, nodes, edges: astEdgesForRepo, blastLookup }),
    runLlmSecurityScanner({ repoPath, files, blastLookup }),
    runLogicRaceIdorScanner({ repoPath, files, blastLookup })
  ]);
  findings.push(
    ...sqlFindings,
    ...dataIntegrityFindings,
    ...taintFindings,
    ...llmFindings,
    ...logicRaceFindings
  );

  let phasesExecuted = 11;
  if (effectiveMode === 'comprehensive' || auditDepth === 'exhaustive_fortress') {
    const knipRes = await analyzeDeadCodeAndUnusedDeps(repoPath, nodes, astEdgesForRepo);
    findings.push(...knipRes.findings);
    phasesExecuted++;
  }

  let seoScore: number | undefined;
  let geoScore: number | undefined;
  if (options.includeSeoGeo !== false || effectiveMode === 'comprehensive') {
    const seoGeoRes = await scanSeoAndGeo({ repoPath, files, aiClient });
    if (seoGeoRes.checkedFiles > 0) {
      findings.push(...seoGeoRes.findings);
      seoScore = seoGeoRes.seoScore;
      geoScore = seoGeoRes.geoScore;
    }
    phasesExecuted++;
  }

  const eligibleAllFiles = files.filter(isEligibleAiSourceFile);
  const auditedAiFiles = new Set<string>();
  let budgetStoppedEarly = false;
  let budgetWarning: string | undefined;
  let chunksProcessed = 0;
  let totalChunks = 0;
  let resumedFromCheckpoint = false;

  const existingCheckpoints = new Map<string, ReviewFinding[]>();
  if (resumeCheckpoint) {
    for (const cp of db.getCompletedCheckpoints(repoId, effectiveMode, auditDepth)) {
      existingCheckpoints.set(cp.chunkKey, cp.findings);
    }
    if (existingCheckpoints.size > 0) resumedFromCheckpoint = true;
  }

  const total = Math.max(1, slices.length);
  for (let i = 0; i < slices.length; i++) {
    if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
    const slice = slices[i]!;
    const sliceWasAiAudited = Boolean(slice.summary?.includes('AI-audited'));
    const canReuseSlice =
      !effectiveForceRescan &&
      auditDepth !== 'exhaustive_fortress' &&
      slice.status === 'completed' &&
      (!aiClient?.isConfigured() || slice.domain === 'tests' || sliceWasAiAudited);
    if (canReuseSlice) {
      slicesCached++;
      continue;
    }

    onProgress?.(36 + Math.round(((i + 1) / total) * 38), `Stage 2 auditing slice: ${slice.name}...`);
    db.upsertSlice({ ...slice, status: 'running' });

    const sast = await runSastSuite({
      repoPath,
      files: slice.files,
      enableExternalTools: options.enableExternalSast ?? false
    });

    for (const d of sast.diagnostics) {
      const blast = blastLookup(d.file);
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

    // Stage 2: Overlapping line-window chunked Dual-Persona AI discovery with SQLite Checkpoint/Resume
    const discoveryClient = options.aiClientsByStage?.discovery ?? aiClient;
    if (discoveryClient?.isConfigured() && slice.files.length > 0 && slice.domain !== 'tests' && !budgetStoppedEarly) {
      const { batches, totalChunks: sliceChunks } = await partitionFilesIntoTokenBatches(repoPath, slice.files, rankedFiles, {
        auditDepth,
        provider: discoveryClient.config.provider,
        model: discoveryClient.config.model
      });
      totalChunks += sliceChunks;
      const isFortress = auditDepth === 'exhaustive_fortress';
      const useAgentTools = isFortress || effectiveMode === 'comprehensive' || effectiveMode === 'ultrareview';
      const personas: Array<'2A_security_concurrency' | '2B_integrity_contracts'> = isFortress
        ? ['2A_security_concurrency', '2B_integrity_contracts']
        : ['2A_security_concurrency'];

      for (const batch of batches) {
        if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
        for (const persona of personas) {
          const cpKey = `${slice.domain}:${persona}:b${batch.batchIndex}:${batch.files.map((x) => x.chunkKey || x.file).join(',')}`;
          const cached = existingCheckpoints.get(cpKey);
          if (cached) {
            findings.push(...cached);
            for (const fEntry of batch.files) auditedAiFiles.add(fEntry.file);
            chunksProcessed += batch.files.length;
            continue;
          }

          try {
            const pRes = await runPersonaDiscoveryBatch({
              aiClient: discoveryClient,
              persona,
              sliceDomain: slice.domain,
              batch,
              totalBatches: batches.length,
              repoPath,
              nodes,
              edges: astEdgesForRepo,
              useAgentTools,
              maxToolTurns: isFortress ? 4 : 3,
              blastLookup
            });
            findings.push(...pRes.findings);
            for (const fPath of pRes.auditedFiles) auditedAiFiles.add(fPath);
            chunksProcessed += batch.files.length;

            db.upsertScanCheckpoint({
              repoId,
              jobId,
              mode: effectiveMode,
              auditDepth,
              chunkKey: cpKey,
              filePath: batch.files[0]?.file || slice.domain,
              startLine: batch.files[0]?.startLine ?? 1,
              endLine: batch.files[batch.files.length - 1]?.endLine ?? 1,
              findings: pRes.findings,
              tokensUsed: batch.totalTokens
            });
          } catch (err) {
            if (err instanceof TokenBudgetExceededError) {
              budgetStoppedEarly = true;
              budgetWarning = err.message;
              onProgress?.(78, `Token cap reached cleanly (checkpoint saved): ${err.message}`);
              break;
            }
            onProgress?.(76, `Slice ${slice.name} (${persona}) warning: ${(err as Error).message}`);
          }
        }
        if (budgetStoppedEarly) break;
      }
    }

    db.upsertSlice({
      ...slice,
      status: 'completed',
      summary: `Audited ${slice.files.length} file(s)${aiClient?.isConfigured() && slice.domain !== 'tests' ? ' (AI-audited)' : ''}`
    });
    slicesAudited++;
  }
  phasesExecuted += 2;

  // Stage 3: Global Cross-Module & Temporal Synthesis Pass (PageRank + Schema + git log --stat + slices)
  const verifierClient = options.aiClientsByStage?.verifier ?? aiClient;
  let stagesCompleted = (options.aiClientsByStage?.discovery ?? aiClient)?.isConfigured() ? 2 : 1;
  if (verifierClient?.isConfigured() && !budgetStoppedEarly) {
    stagesCompleted = 3;
    onProgress?.(82, 'Stage 3 Global Cross-Module & Temporal Synthesis...');
    const synthRes = await runGlobalCrossModuleSynthesisPass({
      aiClient: verifierClient,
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
      blastLookup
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
    const blast = blastLookup(d.file);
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

  // Stage 4: Chunked Independent Tool-Using Verifier Agent (Persona B Skeptic, batches of 25 — no 30-item truncation cap)
  let postVerifyFindings = baselineFiltered.findings;
  let agent2VerifiedCount = 0;
  let agent2ContestedCount = 0;
  let agent2RefutedCount = 0;
  if (verifierClient?.isConfigured() && !budgetStoppedEarly && postVerifyFindings.length > 0) {
    stagesCompleted = 4;
    onProgress?.(90, 'Stage 4 Agent-2 independent tool-assisted verification across all priority candidates...');
    const verifyRes = await runIndependentVerifierStage({
      aiClient: verifierClient,
      repoPath,
      nodes,
      edges: astEdgesForRepo,
      candidates: postVerifyFindings,
      batchSize: 25,
      contextSummary: `Main-branch ${auditDepth} audit (${slices.length} slices, ${auditedAiFiles.size}/${eligibleAllFiles.length} AI-audited files)`
    });
    postVerifyFindings = verifyRes.verifiedFindings;
    agent2VerifiedCount = verifyRes.verifiedCount;
    agent2ContestedCount = verifyRes.contestedCount;
    agent2RefutedCount = verifyRes.refutedCount;
    if (verifyRes.stoppedEarly && verifyRes.budgetWarning) {
      budgetStoppedEarly = true;
      budgetWarning = verifyRes.budgetWarning;
    }
    phasesExecuted++;
  }

  // Stage 5: Bug Variant Hunter (`Variant Clone Detected`) + Test Suite Risk Audit Phase
  let variantsFound = 0;
  if (postVerifyFindings.length > 0) {
    stagesCompleted = 5;
    onProgress?.(94, 'Stage 5 hunting sibling Bug Variant clones across repository...');
    const variantRes = await runBugVariantHunter({
      repoPath,
      files,
      confirmedFindings: postVerifyFindings,
      blastLookup
    });
    if (variantRes.variants.length > 0) {
      variantsFound = variantRes.variants.length;
      postVerifyFindings = [...postVerifyFindings, ...variantRes.variants];
    }
    phasesExecuted++;
  }

  if (effectiveMode === 'comprehensive' || auditDepth === 'exhaustive_fortress') {
    onProgress?.(96, 'Running unified Test Suite & untested risk map audit...');
    const tsRes = await runTestSuiteAudit({
      repoPath,
      files,
      nodes,
      edges: astEdgesForRepo,
      executeTests: options.executeTests ?? false,
      aiClient
    });
    postVerifyFindings = [...postVerifyFindings, ...tsRes.findings];
    phasesExecuted++;
  }

  const reachAnnotated = annotateFindingsReachability(postVerifyFindings, nodes, astEdgesForRepo);
  const validated = isGit ? await enrichFindingsArcheology(repoPath, reachAnnotated) : reachAnnotated;
  phasesExecuted++;

  if (isGit) {
    const sha = await git.getHeadSha();
    db.updateRepoIndexedSha(repoId, sha);
  }

  const actualTokensUsed = aiClient?.budgeter.getUsedTokens() ?? 0;
  const summary = [
    `Main-branch 18-phase ${auditDepth} audit across ${slices.length} slices (${slicesAudited} audited, ${slicesCached} cached; ${auditedAiFiles.size}/${eligibleAllFiles.length} AI-audited files, ${actualTokensUsed.toLocaleString()} tokens).`,
    `Stage 4 Verifier: ${agent2VerifiedCount} confirmed, ${agent2RefutedCount} refuted. Stage 5 Variants: ${variantsFound}.`,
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
      auditDepth,
      chunksProcessed,
      totalChunks,
      variantsFound,
      resumedFromCheckpoint,
      phasesExecuted,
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
