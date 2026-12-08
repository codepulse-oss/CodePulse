import path from 'node:path';
import { TokenBudgeter } from '../ai/provider.js';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';
import { buildSharedModuleGraph, type UnifiedModuleResolver } from './module-resolver.js';

export interface RankedFileEntry {
  file: string;
  rank: number;
  normalizedScore: number; // 0..100
  inDegree: number;
  outDegree: number;
  instability?: number;
  isEntrypoint: boolean;
  topSymbols: Array<{ name: string; kind: string; lineStart: number; signature?: string }>;
}

export interface CallHierarchyNode {
  name: string;
  file: string;
  kind: string;
  lineStart: number;
  lineEnd: number;
  signature?: string;
}

export interface SymbolCallHierarchy {
  symbol: string;
  definitions: CallHierarchyNode[];
  callers: Array<{ edgeKind: string; callerFile: string; callerName: string; line: number; depth: number }>;
  callees: Array<{ edgeKind: string; targetName: string; targetFile?: string; line: number; depth: number }>;
}

const ENTRYPOINT_RE = /(?:^|\/)(?:index|main|server|app|cli|bin|router|routes?|handler|controller|api)\b/i;
const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?|spec|e2e|benchmarks?)\/|\.(?:test|spec)\./i;

/**
 * Aider-style weighted PageRank centrality over the shared `graphology` + `oxc-resolver`
 * Tree-sitter AST call & import graph.
 */
export function computeWeightedPageRank(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  options?: { damping?: number; iterations?: number; repoPath?: string; resolver?: UnifiedModuleResolver }
): RankedFileEntry[] {
  const damping = options?.damping ?? 0.85;
  const iterations = options?.iterations ?? 24;

  const nodesByFile = new Map<string, AstNodeRecord[]>();
  for (const n of nodes) {
    const f = toPosixPath(n.file);
    const list = nodesByFile.get(f) ?? [];
    list.push(n);
    nodesByFile.set(f, list);
  }

  const { graph } = buildSharedModuleGraph(nodes, edges, {
    repoPath: options?.repoPath,
    resolver: options?.resolver
  });
  const files = graph.nodes().sort();
  if (files.length === 0) return [];

  const outWeights = new Map<string, Map<string, number>>();
  const outSum = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  const instabilityMap = new Map<string, number>();

  for (const f of files) {
    const attrs = graph.getNodeAttributes(f);
    inDegree.set(f, attrs.inDegree);
    outDegree.set(f, attrs.outDegree);
    instabilityMap.set(f, attrs.instability);
    const m = new Map<string, number>();
    let totalW = 0;
    graph.forEachOutEdge(f, (_edgeKey, edgeAttrs, _src, target) => {
      const w = edgeAttrs.weight;
      m.set(target, (m.get(target) ?? 0) + w);
      totalW += w;
    });
    outWeights.set(f, m);
    outSum.set(f, totalW);
  }

  // Personalization prior boosts entrypoints/routes/schemas and dampens tests
  const personalization = new Map<string, number>();
  let pTotal = 0;
  for (const f of files) {
    const fileNodes = nodesByFile.get(f) ?? [];
    const hasRouteOrTable = fileNodes.some((n) => n.kind === 'route' || n.kind === 'sql_table');
    let p = 1.0;
    if (ENTRYPOINT_RE.test(f) || hasRouteOrTable) p = 2.2;
    else if (TEST_FILE_RE.test(f)) p = 0.35;
    personalization.set(f, p);
    pTotal += p;
  }

  let ranks = new Map<string, number>();
  for (const f of files) {
    ranks.set(f, (personalization.get(f) ?? 1) / pTotal);
  }

  for (let iter = 0; iter < iterations; iter++) {
    const next = new Map<string, number>();
    let danglingRank = 0;
    for (const f of files) {
      if ((outSum.get(f) ?? 0) === 0) danglingRank += ranks.get(f) ?? 0;
    }

    for (const f of files) {
      const pNorm = (personalization.get(f) ?? 1) / pTotal;
      next.set(f, (1 - damping) * pNorm + damping * danglingRank * pNorm);
    }

    for (const src of files) {
      const totalW = outSum.get(src) ?? 0;
      if (totalW === 0) continue;
      const srcRank = ranks.get(src) ?? 0;
      for (const [dst, w] of outWeights.get(src)!) {
        next.set(dst, (next.get(dst) ?? 0) + damping * srcRank * (w / totalW));
      }
    }
    ranks = next;
  }

  const maxRank = Math.max(...ranks.values(), 1e-9);
  const results: RankedFileEntry[] = files.map((f) => {
    const raw = ranks.get(f) ?? 0;
    const fileNodes = (nodesByFile.get(f) ?? []).filter((n) => n.kind !== 'module');
    const isEntrypoint = ENTRYPOINT_RE.test(f) || fileNodes.some((n) => n.kind === 'route');
    return {
      file: f,
      rank: Number(raw.toFixed(6)),
      normalizedScore: Math.min(100, Math.round((raw / maxRank) * 100)),
      inDegree: inDegree.get(f) ?? 0,
      outDegree: outDegree.get(f) ?? 0,
      instability: instabilityMap.get(f) ?? 0,
      isEntrypoint,
      topSymbols: fileNodes.slice(0, 12).map((n) => ({
        name: n.name,
        kind: n.kind,
        lineStart: n.lineStart,
        ...(n.signature ? { signature: n.signature } : {})
      }))
    };
  });

  return results.sort((a, b) => b.rank - a.rank || b.inDegree - a.inDegree || a.file.localeCompare(b.file));
}

/**
 * Render an Aider-style token-budgeted Repository PageRank Map highlighting
 * the most central modules and their key signatures.
 */
export function renderRepoPageRankMap(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  options?: { maxFiles?: number; maxSymbolsPerFile?: number; maxTokens?: number }
): { mapText: string; rankedFiles: RankedFileEntry[]; estimatedTokens: number } {
  const maxFiles = options?.maxFiles ?? 35;
  const maxSymbols = options?.maxSymbolsPerFile ?? 8;
  const maxChars = (options?.maxTokens ?? 4000) * 4;

  const ranked = computeWeightedPageRank(nodes, edges);
  const lines: string[] = ['# CodePulse Weighted PageRank RepoMap', ''];

  let usedChars = lines.join('\n').length;
  const included: RankedFileEntry[] = [];

  for (const entry of ranked.slice(0, maxFiles)) {
    const block: string[] = [
      `## ${entry.file} (centrality=${entry.normalizedScore}/100, in=${entry.inDegree}, out=${entry.outDegree}${entry.isEntrypoint ? ', entrypoint' : ''})`
    ];
    for (const sym of entry.topSymbols.slice(0, maxSymbols)) {
      const sig = sym.signature ? `: ${sym.signature.slice(0, 110)}` : '';
      block.push(`  - [${sym.kind}] ${sym.name} (L${sym.lineStart})${sig}`);
    }
    block.push('');
    const blockStr = block.join('\n');
    if (usedChars + blockStr.length > maxChars && included.length >= 3) break;
    lines.push(...block);
    usedChars += blockStr.length;
    included.push(entry);
  }

  const mapText = lines.join('\n');
  return {
    mapText,
    rankedFiles: ranked,
    estimatedTokens: TokenBudgeter.estimateTokens(mapText)
  };
}

/**
 * Inspect callers and callees for any symbol across the Tree-sitter AST graph.
 */
export function getSymbolCallHierarchy(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  symbolName: string,
  maxDepth = 3
): SymbolCallHierarchy {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const defs = nodes
    .filter((n) => n.name === symbolName || n.name.endsWith(`.${symbolName}`))
    .slice(0, 20)
    .map((n) => ({
      name: n.name,
      file: toPosixPath(n.file),
      kind: n.kind,
      lineStart: n.lineStart,
      lineEnd: n.lineEnd,
      ...(n.signature ? { signature: n.signature } : {})
    }));

  const callers: SymbolCallHierarchy['callers'] = [];
  const callees: SymbolCallHierarchy['callees'] = [];
  const seenCallers = new Set<string>();
  const seenCallees = new Set<string>();

  // Multi-hop callers BFS
  let frontier = [symbolName];
  const visitedUp = new Set<string>([symbolName]);
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const nextFrontier: string[] = [];
    for (const sym of frontier) {
      for (const e of edges) {
        const bareTarget = e.targetName.includes('::') ? e.targetName.split('::').pop()! : e.targetName;
        if (
          e.targetName === sym ||
          bareTarget === sym ||
          e.targetName.endsWith(`/${sym}`) ||
          e.targetName.endsWith(`.${sym}`) ||
          e.targetName.endsWith(`::${sym}`)
        ) {
          const srcNode = nodeById.get(e.sourceNodeId);
          const callerName = srcNode?.name ?? path.posix.basename(e.file);
          const key = `${callerName}:${e.file}:${e.line}`;
          if (!seenCallers.has(key)) {
            seenCallers.add(key);
            callers.push({
              edgeKind: e.kind,
              callerFile: toPosixPath(e.file),
              callerName,
              line: e.line,
              depth
            });
            if (srcNode && !visitedUp.has(srcNode.name)) {
              visitedUp.add(srcNode.name);
              nextFrontier.push(srcNode.name);
            }
          }
        }
      }
    }
    frontier = nextFrontier.slice(0, 25);
  }

  // Direct callees from matching definition nodes / file
  const defNodeIds = new Set(
    nodes.filter((n) => n.name === symbolName || n.name.endsWith(`.${symbolName}`)).map((n) => n.id)
  );
  let outFrontier = Array.from(defNodeIds);
  const visitedDown = new Set<string>(outFrontier);
  for (let depth = 1; depth <= maxDepth && outFrontier.length > 0; depth++) {
    const nextOut: string[] = [];
    for (const id of outFrontier) {
      for (const e of edges) {
        if (e.sourceNodeId !== id) continue;
        const bareTarget = e.targetName.includes('::') ? e.targetName.split('::').pop()! : e.targetName;
        const targetFileHint = e.targetName.includes('::') ? toPosixPath(e.targetName.slice(0, e.targetName.indexOf('::'))) : '';
        const targets = nodes.filter(
          (n) => (n.name === e.targetName || n.name === bareTarget) && (!targetFileHint || toPosixPath(n.file) === targetFileHint)
        );
        const key = `${e.targetName}:${e.line}`;
        if (!seenCallees.has(key)) {
          seenCallees.add(key);
          callees.push({
            edgeKind: e.kind,
            targetName: bareTarget,
            ...(targets[0] ? { targetFile: toPosixPath(targets[0].file) } : targetFileHint ? { targetFile: targetFileHint } : {}),
            line: e.line,
            depth
          });
          for (const t of targets) {
            if (!visitedDown.has(t.id)) {
              visitedDown.add(t.id);
              nextOut.push(t.id);
            }
          }
        }
      }
    }
    outFrontier = nextOut.slice(0, 25);
  }

  return {
    symbol: symbolName,
    definitions: defs,
    callers: callers.slice(0, 60),
    callees: callees.slice(0, 60)
  };
}
