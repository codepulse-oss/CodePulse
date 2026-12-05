import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ReviewOutputSchema,
  mapSeverityToTier,
  type AstNodeRecord,
  type FindingSeverity,
  type PatchCoverageSummary,
  type PipelineMetrics,
  type ReviewFinding,
  type ReviewOutput
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface PositionValidationStats {
  inputCount: number;
  droppedDrift: number;
  clampedLines: number;
  deduplicated: number;
  filteredNoise: number;
}

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

/**
 * Deterministic Position-Drift Validator & Reflection Filter (`open-code-review` pattern):
 * 1. Verifies every finding's `file` exists in the workspace (never fabricate files).
 * 2. Verifies `line_start` / `line_end` exist inside the real file line bounds.
 * 3. Verifies optional `symbol` exists in the file or AST nodes near that range.
 * 4. Deduplicates overlapping findings and filters noisy low-confidence nitpicks.
 */
export async function validateAndFilterFindings(
  repoPath: string,
  candidates: ReviewFinding[],
  options: {
    astNodes?: AstNodeRecord[];
    minSeverity?: FindingSeverity;
    minConfidence?: number;
    validFiles?: Set<string>;
  } = {}
): Promise<{ findings: ReviewFinding[]; stats: PositionValidationStats }> {
  const {
    astNodes = [],
    minSeverity = 'low',
    minConfidence = 0.55,
    validFiles
  } = options;

  const stats: PositionValidationStats = {
    inputCount: candidates.length,
    droppedDrift: 0,
    clampedLines: 0,
    deduplicated: 0,
    filteredNoise: 0
  };

  const fileLineCache = new Map<string, string[]>();
  const astByFile = new Map<string, AstNodeRecord[]>();
  for (const node of astNodes) {
    const arr = astByFile.get(node.file) ?? [];
    arr.push(node);
    astByFile.set(node.file, arr);
  }

  const verified: ReviewFinding[] = [];
  const safeRoot = resolveSafeDirectory(repoPath);

  for (const raw of candidates) {
    const file = toPosixPath(raw.file);
    if (validFiles && !validFiles.has(file)) {
      stats.droppedDrift++;
      continue;
    }

    let lines = fileLineCache.get(file);
    if (!lines) {
      try {
        const absFile = safeResolveInside(safeRoot, file);
        const text = await fs.readFile(absFile, 'utf8');
        lines = text.split(/\r?\n/);
        fileLineCache.set(file, lines);
      } catch {
        stats.droppedDrift++;
        continue;
      }
    }

    const totalLines = Math.max(1, lines.length);
    if (raw.line_start > totalLines + 5) {
      // Unrecoverable coordinate drift
      stats.droppedDrift++;
      continue;
    }

    let lineStart = Math.max(1, Math.min(raw.line_start, totalLines));
    let lineEnd = Math.max(lineStart, Math.min(raw.line_end, totalLines));
    if (lineStart !== raw.line_start || lineEnd !== raw.line_end) {
      stats.clampedLines++;
    }

    // Verify symbol presence if AI cited a specific symbol name
    if (raw.symbol && raw.source === 'ai') {
      const windowText = lines.slice(Math.max(0, lineStart - 6), Math.min(totalLines, lineEnd + 6)).join('\n');
      const fileAst = astByFile.get(file) ?? [];
      const inAst = fileAst.some((n) => n.name === raw.symbol);
      if (!windowText.includes(raw.symbol) && !inAst && raw.confidence < 0.85) {
        stats.droppedDrift++;
        continue;
      }
    }

    // Drop refuted debate findings or low-confidence noise
    if (raw.debate?.status === 'refuted') {
      stats.filteredNoise++;
      continue;
    }
    if (raw.confidence < minConfidence && raw.source !== 'sast') {
      stats.filteredNoise++;
      continue;
    }
    if (SEVERITY_ORDER[raw.severity] < SEVERITY_ORDER[minSeverity]) {
      stats.filteredNoise++;
      continue;
    }

    verified.push({
      ...raw,
      file,
      line_start: lineStart,
      line_end: lineEnd,
      tier: raw.tier ?? mapSeverityToTier(raw.severity),
      title: maskSecrets(raw.title),
      body: maskSecrets(raw.body),
      recommendation: maskSecrets(raw.recommendation),
      patch_suggestion: raw.patch_suggestion ? maskSecrets(raw.patch_suggestion) : undefined,
      evidence: raw.evidence ? maskSecrets(raw.evidence) : undefined
    });
  }

  // Deduplicate findings targeting the same file + overlapping line window + similar category/rule
  const deduped: ReviewFinding[] = [];
  for (const item of verified.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || b.confidence - a.confidence)) {
    const duplicate = deduped.find(
      (existing) =>
        existing.file === item.file &&
        Math.abs(existing.line_start - item.line_start) <= 3 &&
        (existing.rule_id && existing.rule_id === item.rule_id || existing.category === item.category && existing.title.toLowerCase() === item.title.toLowerCase())
    );
    if (duplicate) {
      stats.deduplicated++;
      continue;
    }
    deduped.push(item);
  }

  return { findings: deduped, stats };
}

/**
 * Build and validate a strict `ReviewOutput` object matching `review-output.schema.json`.
 */
export function buildValidatedReviewOutput(
  summary: string,
  findings: ReviewFinding[],
  nextSteps: string[] = [],
  extras?: {
    seoScore?: number;
    geoScore?: number;
    coverageSummary?: PatchCoverageSummary;
    pipelineMetrics?: PipelineMetrics;
  }
): ReviewOutput {
  const active = findings.filter((f) => f.status !== 'verified_fixed' && f.status !== 'dismissed');
  const blockersCount = active.filter((f) => f.severity === 'critical').length;
  const highCount = active.filter((f) => f.severity === 'high').length;
  const gatePassed = blockersCount === 0 && highCount === 0;

  const output: ReviewOutput = {
    verdict: gatePassed ? 'approve' : 'needs-attention',
    summary: maskSecrets(summary),
    merge_gate: {
      passed: gatePassed,
      blockers_count: blockersCount,
      high_count: highCount,
      reason: gatePassed
        ? 'No open Critical or High severity blockers detected.'
        : `${blockersCount} Critical and ${highCount} High severity open finding(s) require resolution.`
    },
    findings,
    next_steps: nextSteps.length > 0
      ? nextSteps
      : gatePassed
        ? ['All merge gate checks passed. Ready to merge or continue.']
        : ['Resolve all Critical/High blockers and run `revalidate` to confirm fixes.'],
    ...(extras?.seoScore !== undefined ? { seoScore: extras.seoScore } : {}),
    ...(extras?.geoScore !== undefined ? { geoScore: extras.geoScore } : {}),
    ...(extras?.coverageSummary?.detected
      ? {
          patchCoveragePercent: extras.coverageSummary.patchCoveragePercent,
          coverageSummary: extras.coverageSummary
        }
      : {}),
    ...(extras?.pipelineMetrics ? { pipelineMetrics: extras.pipelineMetrics } : {})
  };

  return ReviewOutputSchema.parse(output);
}
