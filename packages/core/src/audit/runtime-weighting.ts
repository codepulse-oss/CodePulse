import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { ReviewFinding } from '../types/review.js';
import { resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface ProductionHotspotEntry {
  file: string;
  errorCount24h?: number;
  requestsPerMin?: number;
  p95Ms?: number;
}

export interface TelemetryWeightingResult {
  coverageFilesParsed: number;
  hotspotsLoaded: number;
  weightedFindings: ReviewFinding[];
  fileCoverageMap: Record<string, number>;
}

/**
 * Parse local LCOV coverage (`coverage/lcov.info`) mapping relative file -> line coverage % (`0..100`).
 */
export async function parseLocalLcovCoverage(safeRoot: string): Promise<Map<string, number>> {
  const covMap = new Map<string, number>();
  for (const rel of ['coverage/lcov.info', 'lcov.info', '.nyc_output/lcov.info']) {
    const raw = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8').catch(() => '');
    if (!raw) continue;
    let curFile = '';
    let lf = 0;
    let lh = 0;
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('SF:')) {
        curFile = toPosixPath(line.slice(3).trim());
        lf = 0;
        lh = 0;
      } else if (line.startsWith('LF:')) {
        lf = Number(line.slice(3)) || 0;
      } else if (line.startsWith('LH:')) {
        lh = Number(line.slice(3)) || 0;
      } else if (line.startsWith('end_of_record') && curFile) {
        const pct = lf > 0 ? Math.round((lh / lf) * 100) : 100;
        covMap.set(curFile, pct);
        curFile = '';
      }
    }
    if (covMap.size > 0) break;
  }
  return covMap;
}

/**
 * Pillar 7: Local LCOV Coverage + Production OpenTelemetry/Sentry Hotspot Risk Weighting.
 * Promotes findings that are externally reachable + zero test coverage + high prod error/traffic to Priority #1.
 */
export async function applyCoverageAndTelemetryWeighting(options: {
  repoPath: string;
  findings: ReviewFinding[];
  hotspots?: ProductionHotspotEntry[];
}): Promise<TelemetryWeightingResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const covMap = await parseLocalLcovCoverage(safeRoot);

  // Also load optional local `.codepulse/runtime-hotspots.json`
  let hotspots: ProductionHotspotEntry[] = options.hotspots ?? [];
  if (hotspots.length === 0) {
    const rawHotspots = await fs
      .readFile(safeResolveInside(safeRoot, '.codepulse/runtime-hotspots.json'), 'utf8')
      .catch(() => '');
    if (rawHotspots) {
      try {
        const parsed = JSON.parse(rawHotspots) as { hotspots?: ProductionHotspotEntry[] };
        if (Array.isArray(parsed.hotspots)) hotspots = parsed.hotspots;
      } catch {
        // Ignore malformed optional hotspot file
      }
    }
  }

  const hotspotByFile = new Map<string, ProductionHotspotEntry>();
  for (const h of hotspots) {
    hotspotByFile.set(toPosixPath(h.file), h);
  }

  const findCoverage = (file: string): number | undefined => {
    const clean = toPosixPath(file);
    if (covMap.has(clean)) return covMap.get(clean);
    for (const [k, v] of covMap.entries()) {
      if (k.endsWith(`/${clean}`) || clean.endsWith(`/${k}`)) return v;
    }
    return undefined;
  };

  const sevWeight: Record<string, number> = { critical: 400, high: 300, medium: 200, low: 100, info: 50 };

  const weighted = options.findings.map((f) => {
    const cleanFile = toPosixPath(f.file);
    const cov = findCoverage(cleanFile);
    const hs = hotspotByFile.get(cleanFile);
    let boost = 0;
    const reasons: string[] = [];

    if (f.reachability === 'external_reachable') {
      boost += 40;
      reasons.push('externally reachable');
    }
    if (cov !== undefined && cov < 25) {
      boost += cov === 0 ? 35 : 20;
      reasons.push(`${cov}% test coverage`);
    }
    if (hs && ((hs.errorCount24h ?? 0) >= 10 || (hs.requestsPerMin ?? 0) >= 50)) {
      boost += 45;
      reasons.push(
        `prod hotspot (${hs.errorCount24h ?? 0} err/24h, ${hs.requestsPerMin ?? 0} rpm)`
      );
    }

    const baseRisk = f.blast_radius?.risk_score ?? 50;
    const nextRisk = Math.min(100, Math.round(baseRisk + boost * 0.4));
    const priorityTag =
      boost >= 70
        ? `[Priority #1 Runtime Risk: ${reasons.join(' + ')}]`
        : '';

    const tags = new Set(f.compliance_tags ?? []);
    if (cov !== undefined && cov === 0) tags.add('0% Test Coverage');
    if (hs && (hs.errorCount24h ?? 0) >= 10) tags.add('Prod Error Hotspot');

    return {
      score: (sevWeight[f.severity] ?? 100) + boost + nextRisk,
      finding: {
        ...f,
        ...(tags.size > 0 ? { compliance_tags: Array.from(tags) } : {}),
        ...(priorityTag && !f.body.includes('Runtime Risk:') ? { body: `${priorityTag}\n${f.body}` } : {}),
        blast_radius: {
          ...f.blast_radius,
          risk_score: nextRisk
        }
      }
    };
  });

  weighted.sort((a, b) => b.score - a.score);

  const fileCoverageMap: Record<string, number> = {};
  for (const [k, v] of covMap.entries()) fileCoverageMap[k] = v;

  void crypto;
  return {
    coverageFilesParsed: covMap.size,
    hotspotsLoaded: hotspotByFile.size,
    weightedFindings: weighted.map((w) => w.finding),
    fileCoverageMap
  };
}
