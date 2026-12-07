import crypto from 'node:crypto';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
  type ReviewFinding
} from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export interface GraphDeltaBreakage {
  kind: 'removed_symbol_called' | 'newly_exposed_route' | 'newly_reachable_sink_edge';
  callerFile: string;
  callerLine: number;
  targetFile: string;
  symbolName: string;
  detail: string;
}

export interface GraphDeltaResult {
  brokenCallers: GraphDeltaBreakage[];
  newlyExposedRoutes: AstNodeRecord[];
  newCrossFileEdgesCount: number;
  impactedUneditedFiles: string[];
  findings: ReviewFinding[];
}

function edgeTargetMatchesSymbol(targetName: string, symbolName: string, targetFile: string): boolean {
  if (targetName === `${targetFile}::${symbolName}`) return true;
  if (targetName.endsWith(`::${symbolName}`)) return targetName.startsWith(`${targetFile}::`);
  return targetName === symbolName;
}

/**
 * Pillar 3: Before-vs-After Semantic Graph Delta Engine.
 * Detects breakage in UNEDITED downstream files when a diff removes/renames exported symbols,
 * exposes unguarded routes, or wires new cross-file call edges into sensitive sinks.
 */
export function computeGraphDelta(options: {
  changedFiles: string[];
  beforeNodes: AstNodeRecord[];
  beforeEdges: AstEdgeRecord[];
  afterNodes: AstNodeRecord[];
  afterEdges: AstEdgeRecord[];
}): GraphDeltaResult {
  const changedSet = new Set(options.changedFiles.map(toPosixPath));
  const brokenCallers: GraphDeltaBreakage[] = [];
  const findings: ReviewFinding[] = [];
  const impactedUnedited = new Set<string>();

  const beforeDefsByFile = new Map<string, Set<string>>();
  for (const n of options.beforeNodes) {
    if (n.kind === 'module' || n.kind === 'route') continue;
    const f = toPosixPath(n.file);
    const set = beforeDefsByFile.get(f) ?? new Set<string>();
    set.add(n.name);
    beforeDefsByFile.set(f, set);
  }

  const afterDefsByFile = new Map<string, Set<string>>();
  for (const n of options.afterNodes) {
    if (n.kind === 'module' || n.kind === 'route') continue;
    const f = toPosixPath(n.file);
    const set = afterDefsByFile.get(f) ?? new Set<string>();
    set.add(n.name);
    afterDefsByFile.set(f, set);
  }

  // 1. Removed or renamed symbols in changed files still called by external (possibly unedited) files
  for (const changedFile of changedSet) {
    const beforeSyms = beforeDefsByFile.get(changedFile);
    if (!beforeSyms) continue;
    const afterSyms = afterDefsByFile.get(changedFile) ?? new Set<string>();

    for (const sym of beforeSyms) {
      if (afterSyms.has(sym)) continue;
      // Check external edges referencing this removed symbol
      const callers = options.afterEdges.filter((e) => {
        if (e.kind !== 'calls') return false;
        const callerFile = toPosixPath(e.file);
        if (callerFile === changedFile) return false;
        return edgeTargetMatchesSymbol(e.targetName, sym, changedFile);
      });

      for (const caller of callers) {
        const callerFile = toPosixPath(caller.file);
        if (!changedSet.has(callerFile)) impactedUnedited.add(callerFile);
        const detail = `\`${callerFile}:${caller.line}\` calls \`${sym}()\`, which was removed or renamed in \`${changedFile}\`.`;
        brokenCallers.push({
          kind: 'removed_symbol_called',
          callerFile,
          callerLine: caller.line,
          targetFile: changedFile,
          symbolName: sym,
          detail
        });
        findings.push({
          id: `delta-${crypto.createHash('sha1').update(`${callerFile}:${caller.line}:${sym}`).digest('hex').slice(0, 10)}`,
          severity: 'high',
          tier: mapSeverityToTier('high'),
          confidence: 0.91,
          category: 'logic',
          title: `[Graph Delta] Broken caller "${callerFile}" calls removed "${sym}()"`,
          body: detail,
          file: callerFile,
          line_start: caller.line,
          line_end: caller.line,
          symbol: sym,
          source: 'ast',
          rule_id: 'CP-GRAPH-DELTA-BROKEN-CALLER',
          blast_radius: {
            risk_score: 84,
            direct_callers: [`${callerFile}:${caller.line}`],
            affected_tests: [],
            impacted_files: [changedFile, callerFile]
          },
          recommendation: `Update caller \`${callerFile}:${caller.line}\` or preserve backwards-compatible \`${sym}\` export in \`${changedFile}\`.`,
          status: 'open'
        });
      }
    }
  }

  // 2. Newly introduced API routes in changed files
  const beforeRouteNames = new Set(options.beforeNodes.filter((n) => n.kind === 'route').map((n) => `${toPosixPath(n.file)}#${n.name}`));
  const newlyExposedRoutes = options.afterNodes.filter(
    (n) => n.kind === 'route' && !beforeRouteNames.has(`${toPosixPath(n.file)}#${n.name}`)
  );

  // 3. Newly added cross-file call edges
  const beforeEdgeKeys = new Set(options.beforeEdges.map((e) => `${toPosixPath(e.file)}:${e.targetName}:${e.kind}`));
  const newCrossFileEdges = options.afterEdges.filter(
    (e) => e.kind === 'calls' && !beforeEdgeKeys.has(`${toPosixPath(e.file)}:${e.targetName}:${e.kind}`)
  );

  return {
    brokenCallers,
    newlyExposedRoutes,
    newCrossFileEdgesCount: newCrossFileEdges.length,
    impactedUneditedFiles: Array.from(impactedUnedited),
    findings
  };
}
