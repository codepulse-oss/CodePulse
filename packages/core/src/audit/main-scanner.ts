import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter } from '../git/git-adapter.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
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
    const osvRes = await scanDependenciesWithOsv({ repoPath });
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

  const total = Math.max(1, slices.length);
  for (let i = 0; i < slices.length; i++) {
    if (signal?.aborted) throw new DOMException('Main scan aborted', 'AbortError');
    const slice = slices[i]!;
    if (!effectiveForceRescan && slice.status === 'completed') {
      slicesCached++;
      continue;
    }

    onProgress?.(35 + Math.round(((i + 1) / total) * 50), `Auditing slice: ${slice.name}...`);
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

    // Optional AI deep audit per slice
    if (aiClient?.isConfigured() && slice.files.length > 0 && slice.domain !== 'tests') {
      try {
        const snippets: string[] = [];
        for (const f of slice.files.slice(0, 8)) {
          const text = await fs.readFile(path.join(repoPath, f), 'utf8').catch(() => '');
          if (text) snippets.push(`### ${f}\n${maskSecrets(text.slice(0, 5000))}`);
        }
        if (snippets.length > 0) {
          const aiRes = await aiClient.complete({
            systemPrompt: `You are auditing the "${slice.domain}" semantic slice of the main branch.
Hunt for cross-module bugs: missing auth/RBAC checks, currency/unit drift, race conditions, fail-open crons, and SQL/TS mismatches.
Return ONLY valid JSON: { "findings": [ { "severity": "critical|high|medium|low", "confidence": 0.0-1.0, "category": "security|auth|logic|finance|concurrency|migration-drift", "title": "...", "body": "...", "file": "exact/path", "line_start": 1, "line_end": 1, "recommendation": "..." } ] }`,
            userPrompt: snippets.join('\n\n'),
            jsonMode: true,
            temperature: 0.1
          });
          const parsed = JSON.parse(aiRes.text.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '')) as {
            findings?: Array<Partial<ReviewFinding>>;
          };
          for (const f of parsed.findings ?? []) {
            if (!f.file || !f.title) continue;
            const file = toPosixPath(f.file);
            const blast = indexer.queryBlastRadius(repoId, [file]);
            findings.push({
              id: `main-ai-${crypto.createHash('sha1').update(`${file}:${f.line_start}:${f.title}`).digest('hex').slice(0, 10)}`,
              severity: f.severity ?? 'medium',
              tier: mapSeverityToTier(f.severity ?? 'medium'),
              confidence: Number(f.confidence ?? 0.78),
              category: f.category ?? 'logic',
              title: f.title,
              body: f.body ?? f.title,
              file,
              line_start: Number(f.line_start ?? 1),
              line_end: Number(f.line_end ?? f.line_start ?? 1),
              source: 'ai',
              blast_radius: {
                risk_score: blast.riskScore,
                direct_callers: blast.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`),
                affected_tests: blast.affectedTests,
                impacted_files: blast.dependents
              },
              recommendation: f.recommendation ?? 'Review and fix.',
              status: 'open'
            });
          }
        }
      } catch {
        // Keep deterministic findings if AI call fails or budget exhausted
      }
    }

    db.upsertSlice({
      ...slice,
      status: 'completed',
      summary: `Audited ${slice.files.length} file(s)`
    });
    slicesAudited++;
  }

  onProgress?.(92, 'Validating coordinates and finalizing Main Audit report...');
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
  const reachAnnotated = annotateFindingsReachability(baselineFiltered.findings, nodes, db.getAstEdgesForRepo(repoId));
  const validated = isGit ? await enrichFindingsArcheology(repoPath, reachAnnotated) : reachAnnotated;

  if (isGit) {
    const sha = await git.getHeadSha();
    db.updateRepoIndexedSha(repoId, sha);
  }

  const summary = `Main-branch deep audit across ${slices.length} semantic slices (${slicesAudited} audited, ${slicesCached} cached unchanged). Found ${validated.length} verified issue(s).`;
  const output = buildValidatedReviewOutput(summary, validated, [], {
    ...(seoScore !== undefined ? { seoScore } : {}),
    ...(geoScore !== undefined ? { geoScore } : {})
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
