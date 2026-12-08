import { createTwoFilesPatch, diffLines } from 'diff';
import microdiff from 'microdiff';
import type { ReviewFinding, ReviewOutput } from '../types/review.js';

export interface ScanMetricDelta {
  path: string;
  type: 'CREATE' | 'REMOVE' | 'CHANGE';
  oldValue?: unknown;
  value?: unknown;
}

export interface ScanDiffResult {
  addedFindings: ReviewFinding[];
  resolvedFindings: ReviewFinding[];
  unchangedCount: number;
  severityDelta: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  metricDeltas: ScanMetricDelta[];
  summaryMarkdown: string;
}

function findingFingerprint(f: ReviewFinding): string {
  return `${f.rule_id || f.category}:${f.file}:${f.symbol || ''}:${Math.round(f.line_start / 5)}`;
}

/**
 * Compare two CodePulse scan outputs (`baseline` -> `target`) using structural finding fingerprinting
 * plus `microdiff` metric comparison to highlight regressions, fixes, and model-vs-model deltas.
 */
export function computeScanDiff(baseline: ReviewOutput, target: ReviewOutput): ScanDiffResult {
  const baseOpen = baseline.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'suppressed');
  const targetOpen = target.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'suppressed');

  const baseMap = new Map<string, ReviewFinding>();
  for (const f of baseOpen) {
    const key = findingFingerprint(f);
    if (!baseMap.has(key)) baseMap.set(key, f);
  }
  const targetMap = new Map<string, ReviewFinding>();
  for (const f of targetOpen) {
    const key = findingFingerprint(f);
    if (!targetMap.has(key)) targetMap.set(key, f);
  }

  const addedFindings: ReviewFinding[] = [];
  const resolvedFindings: ReviewFinding[] = [];
  let unchangedCount = 0;

  for (const [k, f] of targetMap.entries()) {
    if (baseMap.has(k)) unchangedCount++;
    else addedFindings.push(f);
  }
  for (const [k, f] of baseMap.entries()) {
    if (!targetMap.has(k)) resolvedFindings.push(f);
  }

  const countBySev = (arr: ReviewFinding[]) => ({
    critical: arr.filter((f) => f.severity === 'critical').length,
    high: arr.filter((f) => f.severity === 'high').length,
    medium: arr.filter((f) => f.severity === 'medium').length,
    low: arr.filter((f) => f.severity === 'low').length
  });
  const bCounts = countBySev(baseOpen);
  const tCounts = countBySev(targetOpen);

  const severityDelta = {
    critical: tCounts.critical - bCounts.critical,
    high: tCounts.high - bCounts.high,
    medium: tCounts.medium - bCounts.medium,
    low: tCounts.low - bCounts.low
  };

  const baseSummaryObj = {
    verdict: baseline.verdict,
    blockers: baseline.merge_gate.blockers_count,
    highs: baseline.merge_gate.high_count,
    totalOpen: baseOpen.length,
    seoScore: baseline.seoScore ?? null,
    geoScore: baseline.geoScore ?? null
  };
  const targetSummaryObj = {
    verdict: target.verdict,
    blockers: target.merge_gate.blockers_count,
    highs: target.merge_gate.high_count,
    totalOpen: targetOpen.length,
    seoScore: target.seoScore ?? null,
    geoScore: target.geoScore ?? null
  };

  const rawDeltas = microdiff(baseSummaryObj, targetSummaryObj);
  const metricDeltas: ScanMetricDelta[] = rawDeltas.map((d) => ({
    path: d.path.join('.'),
    type: d.type,
    ...('oldValue' in d ? { oldValue: d.oldValue } : {}),
    ...('value' in d ? { value: d.value } : {})
  }));

  const summaryMarkdown = [
    `### Scan Diff Summary`,
    `- **New / Regressed Findings:** ${addedFindings.length}`,
    `- **Resolved Findings:** ${resolvedFindings.length}`,
    `- **Unchanged Findings:** ${unchangedCount}`,
    `- **Severity Delta:** Critical ${severityDelta.critical >= 0 ? `+${severityDelta.critical}` : severityDelta.critical}, High ${severityDelta.high >= 0 ? `+${severityDelta.high}` : severityDelta.high}`
  ].join('\n');

  return {
    addedFindings,
    resolvedFindings,
    unchangedCount,
    severityDelta,
    metricDeltas,
    summaryMarkdown
  };
}

/**
 * Generate a standard unified diff + line change stats between two file versions using `diff`.
 */
export function computeTextUnifiedDiff(
  filePath: string,
  beforeText: string,
  afterText: string
): { patch: string; addedLines: number; removedLines: number } {
  const patch = createTwoFilesPatch(filePath, filePath, beforeText, afterText, 'before', 'after', { context: 3 });
  const parts = diffLines(beforeText, afterText);
  let addedLines = 0;
  let removedLines = 0;
  for (const part of parts) {
    const count = part.count ?? 0;
    if (part.added) addedLines += count;
    else if (part.removed) removedLines += count;
  }
  return { patch, addedLines, removedLines };
}
