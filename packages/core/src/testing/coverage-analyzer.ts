import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DiffFile } from '../git/git-adapter.js';
import {
  mapSeverityToTier,
  type PatchCoverageSummary,
  type ReviewFinding
} from '../types/review.js';
import { resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface FileCoverageLines {
  covered: Set<number>;
  uncovered: Set<number>;
}

export interface DiffCoverageResult {
  summary: PatchCoverageSummary;
  uncoveredByFile: Array<{ file: string; lines: number[]; patchCoveragePercent: number }>;
  findings: ReviewFinding[];
}

const CANDIDATE_COVERAGE_FILES = [
  'coverage/lcov.info',
  'lcov.info',
  'coverage/coverage-final.json',
  'coverage/coverage-summary.json',
  'coverage/cobertura-coverage.xml',
  'cobertura.xml',
  'coverage.xml',
  'cover.out'
] as const;

const CODE_FILE_RE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php)$/i;
const TEST_OR_CONFIG_RE = /(?:^|\/)(?:__tests__|tests?|spec|benchmarks)\/|(?:\.test\.|\.spec\.|_test\.|\.config\.|\.d\.ts$)/i;

function normalizeCovPath(repoRoot: string, rawPath: string): string {
  const posixRaw = toPosixPath(rawPath.trim());
  const posixRoot = toPosixPath(repoRoot);
  if (posixRaw.toLowerCase().startsWith(posixRoot.toLowerCase() + '/')) {
    return posixRaw.slice(posixRoot.length + 1);
  }
  return posixRaw.replace(/^\.\//, '');
}

function parseLcov(repoRoot: string, raw: string): Map<string, FileCoverageLines> {
  const map = new Map<string, FileCoverageLines>();
  let currentFile = '';
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      currentFile = normalizeCovPath(repoRoot, line.slice(3));
      if (!map.has(currentFile)) {
        map.set(currentFile, { covered: new Set(), uncovered: new Set() });
      }
    } else if (line.startsWith('DA:') && currentFile) {
      const [lineStr, hitStr] = line.slice(3).split(',');
      const lineNum = Number.parseInt(lineStr ?? '', 10);
      const hits = Number.parseInt(hitStr ?? '0', 10);
      if (Number.isFinite(lineNum) && lineNum > 0) {
        const entry = map.get(currentFile)!;
        if (hits > 0) {
          entry.covered.add(lineNum);
          entry.uncovered.delete(lineNum);
        } else if (!entry.covered.has(lineNum)) {
          entry.uncovered.add(lineNum);
        }
      }
    } else if (line === 'end_of_record') {
      currentFile = '';
    }
  }
  return map;
}

function parseIstanbulFinal(repoRoot: string, raw: string): Map<string, FileCoverageLines> {
  const map = new Map<string, FileCoverageLines>();
  const parsed = JSON.parse(raw) as Record<
    string,
    {
      path?: string;
      statementMap?: Record<string, { start?: { line?: number } }>;
      s?: Record<string, number>;
    }
  >;
  for (const [k, v] of Object.entries(parsed)) {
    const file = normalizeCovPath(repoRoot, v.path || k);
    const entry: FileCoverageLines = { covered: new Set(), uncovered: new Set() };
    const stmtMap = v.statementMap ?? {};
    const counts = v.s ?? {};
    for (const [sid, loc] of Object.entries(stmtMap)) {
      const ln = loc.start?.line;
      if (!ln || ln <= 0) continue;
      if ((counts[sid] ?? 0) > 0) {
        entry.covered.add(ln);
        entry.uncovered.delete(ln);
      } else if (!entry.covered.has(ln)) {
        entry.uncovered.add(ln);
      }
    }
    map.set(file, entry);
  }
  return map;
}

function parseIstanbulSummary(
  repoRoot: string,
  raw: string
): { repoPercent?: number; filePercents: Map<string, number> } {
  const parsed = JSON.parse(raw) as Record<string, { lines?: { pct?: number } }>;
  const filePercents = new Map<string, number>();
  let repoPercent: number | undefined;
  for (const [k, v] of Object.entries(parsed)) {
    const pct = v.lines?.pct;
    if (typeof pct !== 'number') continue;
    if (k === 'total') {
      repoPercent = pct;
    } else {
      filePercents.set(normalizeCovPath(repoRoot, k), pct);
    }
  }
  return { repoPercent, filePercents };
}

function parseCoberturaXml(repoRoot: string, raw: string): Map<string, FileCoverageLines> {
  const map = new Map<string, FileCoverageLines>();
  const classRe = /<class\b[^>]*filename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/gi;
  let cm: RegExpExecArray | null;
  while ((cm = classRe.exec(raw)) !== null) {
    const file = normalizeCovPath(repoRoot, cm[1]!);
    const entry = map.get(file) ?? { covered: new Set<number>(), uncovered: new Set<number>() };
    const lineRe = /<line\b[^>]*number="(\d+)"[^>]*hits="(\d+)"[^>]*\/?>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(cm[2]!)) !== null) {
      const ln = Number.parseInt(lm[1]!, 10);
      const hits = Number.parseInt(lm[2]!, 10);
      if (hits > 0) {
        entry.covered.add(ln);
        entry.uncovered.delete(ln);
      } else if (!entry.covered.has(ln)) {
        entry.uncovered.add(ln);
      }
    }
    map.set(file, entry);
  }
  return map;
}

function parseGoCoverOut(raw: string): Map<string, FileCoverageLines> {
  const map = new Map<string, FileCoverageLines>();
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('mode:')) continue;
    const m = /^([^:\s]+):(\d+)\.\d+,(\d+)\.\d+\s+\d+\s+(\d+)$/.exec(line.trim());
    if (!m) continue;
    const file = m[1]!;
    const start = Number.parseInt(m[2]!, 10);
    const end = Number.parseInt(m[3]!, 10);
    const count = Number.parseInt(m[4]!, 10);
    const entry = map.get(file) ?? { covered: new Set<number>(), uncovered: new Set<number>() };
    for (let ln = start; ln <= end; ln++) {
      if (count > 0) {
        entry.covered.add(ln);
        entry.uncovered.delete(ln);
      } else if (!entry.covered.has(ln)) {
        entry.uncovered.add(ln);
      }
    }
    map.set(file, entry);
  }
  return map;
}

/**
 * Inspect diff/patch line coverage from LCOV, Istanbul/c8, Cobertura XML, or Go cover.out.
 * Gracefully returns `{ detected: false }` when no coverage report exists yet.
 */
export async function analyzeDiffCoverage(
  repoPath: string,
  diffFiles: DiffFile[],
  minPatchThreshold = 60
): Promise<DiffCoverageResult> {
  const safeRoot = resolveSafeDirectory(repoPath);
  let detectedFile: string | undefined;
  let format: string | undefined;
  let raw = '';

  for (const cand of CANDIDATE_COVERAGE_FILES) {
    try {
      const abs = safeResolveInside(safeRoot, cand);
      raw = await fs.readFile(abs, 'utf8');
      if (raw.trim()) {
        detectedFile = cand;
        if (cand.endsWith('lcov.info')) format = 'lcov';
        else if (cand.endsWith('coverage-final.json')) format = 'istanbul-final';
        else if (cand.endsWith('coverage-summary.json')) format = 'istanbul-summary';
        else if (cand.endsWith('.xml')) format = 'cobertura';
        else if (cand.endsWith('.out')) format = 'go-cover';
        break;
      }
    } catch {
      // Optional coverage file
    }
  }

  if (!detectedFile || !format) {
    return {
      summary: {
        detected: false,
        changedLinesTotal: 0,
        changedLinesCovered: 0,
        patchCoveragePercent: 0
      },
      uncoveredByFile: [],
      findings: []
    };
  }

  let lineCov = new Map<string, FileCoverageLines>();
  let summaryPercents: { repoPercent?: number; filePercents: Map<string, number> } = { filePercents: new Map() };

  try {
    if (format === 'lcov') lineCov = parseLcov(safeRoot, raw);
    else if (format === 'istanbul-final') lineCov = parseIstanbulFinal(safeRoot, raw);
    else if (format === 'cobertura') lineCov = parseCoberturaXml(safeRoot, raw);
    else if (format === 'go-cover') lineCov = parseGoCoverOut(raw);
    else if (format === 'istanbul-summary') summaryPercents = parseIstanbulSummary(safeRoot, raw);
  } catch {
    return {
      summary: {
        detected: false,
        detectedFile,
        format,
        changedLinesTotal: 0,
        changedLinesCovered: 0,
        patchCoveragePercent: 0
      },
      uncoveredByFile: [],
      findings: []
    };
  }

  let totalMeasuredLines = 0;
  let totalCoveredLines = 0;
  const uncoveredByFile: Array<{ file: string; lines: number[]; patchCoveragePercent: number }> = [];
  const findings: ReviewFinding[] = [];

  for (const df of diffFiles) {
    const rel = toPosixPath(df.newPath);
    if (!CODE_FILE_RE.test(rel) || TEST_OR_CONFIG_RE.test(rel) || df.status === 'deleted') continue;

    const addedLines = Array.from(df.addedLineSet).sort((a, b) => a - b);
    if (addedLines.length === 0) continue;

    if (format === 'istanbul-summary') {
      const pct = summaryPercents.filePercents.get(rel);
      if (pct !== undefined && pct < minPatchThreshold && addedLines.length >= 5) {
        uncoveredByFile.push({ file: rel, lines: addedLines.slice(0, 15), patchCoveragePercent: Math.round(pct) });
        findings.push({
          id: `cov-${crypto.createHash('sha1').update(rel).digest('hex').slice(0, 10)}`,
          severity: 'medium',
          tier: mapSeverityToTier('medium'),
          confidence: 0.9,
          category: 'testing',
          title: `Low test coverage (${Math.round(pct)}%) on modified module \`${rel}\``,
          body: `Coverage report (\`${detectedFile}\`) reports ${pct.toFixed(1)}% line coverage on \`${rel}\`, below the ${minPatchThreshold}% threshold.`,
          file: rel,
          line_start: addedLines[0] ?? 1,
          line_end: addedLines[addedLines.length - 1] ?? 1,
          source: 'hybrid',
          rule_id: 'CP-COV-001',
          blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Add unit tests covering the modified branches and edge cases before merging.',
          status: 'open'
        });
      }
      continue;
    }

    const cov =
      lineCov.get(rel) ??
      Array.from(lineCov.entries()).find(([k]) => k.endsWith(`/${rel}`) || rel.endsWith(`/${k}`))?.[1];
    if (!cov) continue;

    const executableAdded = addedLines.filter((ln) => cov.covered.has(ln) || cov.uncovered.has(ln));
    if (executableAdded.length === 0) continue;

    const coveredCount = executableAdded.filter((ln) => cov.covered.has(ln)).length;
    const uncoveredLines = executableAdded.filter((ln) => cov.uncovered.has(ln));
    totalMeasuredLines += executableAdded.length;
    totalCoveredLines += coveredCount;

    const filePct = Math.round((coveredCount / executableAdded.length) * 100);
    if (uncoveredLines.length > 0) {
      uncoveredByFile.push({ file: rel, lines: uncoveredLines, patchCoveragePercent: filePct });
    }

    if (executableAdded.length >= 3 && filePct < minPatchThreshold) {
      findings.push({
        id: `cov-${crypto.createHash('sha1').update(`${rel}:${uncoveredLines.slice(0, 5).join(',')}`).digest('hex').slice(0, 10)}`,
        severity: filePct === 0 ? 'high' : 'medium',
        tier: mapSeverityToTier(filePct === 0 ? 'high' : 'medium'),
        confidence: 0.95,
        category: 'testing',
        title: `Uncovered diff hunk (${filePct}% patch coverage) in \`${rel}\``,
        body: `Only ${coveredCount}/${executableAdded.length} executable changed lines in \`${rel}\` are exercised by tests (${detectedFile}). Uncovered lines: ${uncoveredLines.slice(0, 12).join(', ')}.`,
        file: rel,
        line_start: uncoveredLines[0] ?? 1,
        line_end: uncoveredLines[uncoveredLines.length - 1] ?? 1,
        source: 'hybrid',
        rule_id: 'CP-COV-001',
        blast_radius: { risk_score: filePct === 0 ? 70 : 52, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Generate and verify targeted unit tests for the uncovered diff lines.',
        status: 'open'
      });
    }
  }

  let repoCovered = 0;
  let repoTotal = 0;
  for (const entry of lineCov.values()) {
    repoCovered += entry.covered.size;
    repoTotal += entry.covered.size + entry.uncovered.size;
  }

  const patchCoveragePercent =
    totalMeasuredLines > 0
      ? Math.round((totalCoveredLines / totalMeasuredLines) * 100)
      : summaryPercents.repoPercent !== undefined
        ? Math.round(summaryPercents.repoPercent)
        : repoTotal > 0
          ? Math.round((repoCovered / repoTotal) * 100)
          : 100;

  const repoLineCoveragePercent =
    summaryPercents.repoPercent !== undefined
      ? Math.round(summaryPercents.repoPercent)
      : repoTotal > 0
        ? Math.round((repoCovered / repoTotal) * 100)
        : undefined;

  return {
    summary: {
      detected: true,
      format,
      detectedFile,
      changedLinesTotal: totalMeasuredLines,
      changedLinesCovered: totalCoveredLines,
      patchCoveragePercent,
      ...(repoLineCoveragePercent !== undefined ? { repoLineCoveragePercent } : {})
    },
    uncoveredByFile,
    findings
  };
}
