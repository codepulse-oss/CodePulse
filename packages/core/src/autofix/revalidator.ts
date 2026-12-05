import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { CodePulseReviewEngine } from '../review/engine.js';
import { buildValidatedReviewOutput } from '../review/validator.js';
import type { ReviewFinding, ReviewOutput, ReviewTarget } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export interface RevalidateRequest {
  repoId: string;
  repoPath: string;
  target: ReviewTarget;
  baseScanId?: string;
  findingIds?: string[];
  baseRef?: string;
  headRef?: string;
  aiClient?: ByokAiClient;
}

export interface RevalidateResult {
  verifiedFixedIds: string[];
  stillOpenIds: string[];
  newRegressions: ReviewFinding[];
  output: ReviewOutput;
}

/**
 * Mandatory Revalidation Engine (`fix -> revalidate` lifecycle):
 * Re-runs deterministic SAST + AST blast radius + targeted verification on the updated workspace,
 * comparing open/uncertain findings from `baseScanId` (or specified `findingIds`) against fresh findings.
 * Only findings that no longer reproduce are promoted to `verified_fixed`.
 */
export async function revalidateFindings(
  db: CodePulseDatabase,
  req: RevalidateRequest
): Promise<RevalidateResult> {
  const baselineFindings: ReviewFinding[] = [];
  if (req.findingIds && req.findingIds.length > 0) {
    for (const id of req.findingIds) {
      const f = db.getFinding(id);
      if (f) baselineFindings.push(f);
    }
  } else if (req.baseScanId) {
    baselineFindings.push(...db.getFindingsByJob(req.baseScanId));
  }

  const engine = new CodePulseReviewEngine(db);
  const freshReview = await engine.runReview({
    repoId: req.repoId,
    repoPath: req.repoPath,
    target: req.target,
    mode: req.aiClient?.isConfigured() ? 'deep' : 'fast',
    baseRef: req.baseRef,
    headRef: req.headRef,
    enableExternalSast: false,
    aiClient: req.aiClient
  });

  const freshSignatures = new Set(
    freshReview.findings.map((f) => `${toPosixPath(f.file)}:${f.rule_id ?? f.category}:${f.title.toLowerCase()}`)
  );

  const verifiedFixedIds: string[] = [];
  const stillOpenIds: string[] = [];
  const updatedFindings: ReviewFinding[] = [];

  for (const prev of baselineFindings) {
    if (prev.status === 'dismissed') continue;

    const sig = `${toPosixPath(prev.file)}:${prev.rule_id ?? prev.category}:${prev.title.toLowerCase()}`;
    const stillReproduces =
      freshSignatures.has(sig) ||
      freshReview.findings.some(
        (f) =>
          toPosixPath(f.file) === toPosixPath(prev.file) &&
          f.category === prev.category &&
          Math.abs(f.line_start - prev.line_start) <= 5
      );

    if (stillReproduces) {
      db.updateFindingStatus(prev.id, 'still_open');
      stillOpenIds.push(prev.id);
      updatedFindings.push({ ...prev, status: 'still_open' });
    } else {
      db.updateFindingStatus(prev.id, 'verified_fixed');
      verifiedFixedIds.push(prev.id);
      updatedFindings.push({ ...prev, status: 'verified_fixed' });
    }
  }

  // Update any pending `uncertain` patch attempts linked to these findings
  for (const attempt of db.listPatchAttempts(req.repoId)) {
    if (attempt.status !== 'uncertain') continue;
    if (verifiedFixedIds.includes(attempt.findingId)) {
      db.updatePatchAttemptStatus(attempt.id, 'verified_fixed');
    } else if (stillOpenIds.includes(attempt.findingId)) {
      db.updatePatchAttemptStatus(attempt.id, 'still_open');
    }
  }

  // Identify newly introduced regressions not in baseline
  const baselineKeys = new Set(
    baselineFindings.map((f) => `${toPosixPath(f.file)}:${f.rule_id ?? f.category}:${f.line_start}`)
  );
  const newRegressions = freshReview.findings.filter(
    (f) => !baselineKeys.has(`${toPosixPath(f.file)}:${f.rule_id ?? f.category}:${f.line_start}`)
  );

  const combinedFindings = [...updatedFindings, ...newRegressions];
  const summary = `Revalidation complete: ${verifiedFixedIds.length} verified fixed, ${stillOpenIds.length} still open, ${newRegressions.length} new regression(s).`;
  const output = buildValidatedReviewOutput(summary, combinedFindings);

  return {
    verifiedFixedIds,
    stillOpenIds,
    newRegressions,
    output
  };
}
