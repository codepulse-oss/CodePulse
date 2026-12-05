import path from 'node:path';
import { TokenBudgeter } from '../ai/provider.js';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export interface RankedFileEntry {
  file: string;
  rank: number;
  normalizedScore: number; // 0..100
  inDegree: number;
  outDegree: number;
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

function resolveTargetFile(edge: AstEdgeRecord, knownFiles: string[], knownSet: Set<string>): string | null {
  const raw = toPosixPath(edge.targetName).replace(/^(?:\.\/)+/, '').replace(/\.(js|mjs|cjs)$/, '');
  if (knownSet.has(edge.targetName)) return edge.targetName;
  for (const cand of knownFiles) {
    const noExt = cand.replace(/\.[^.]+$/, '');
    if (noExt === raw || noExt.endsWith(`/${raw}`)) return cand;
    const base = path.posix.basename(noExt);
    if (base === path.posix.basename(raw) && raw.length >= 3) return cand;
  }
  return null;
}

/**
 * Aider-style weighted PageRank centrality over the Tree-sitter AST call & import graph.
 * Prioritizes high-centrality architectural modules, API routes, and heavily-called services.
 */
export function computeWeightedPageRank(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  options?: { damping?: number; iterations?: number }
): RankedFileEntry[] {
  const damping = options?.damping ?? 0.85;
  const iterations = options?.iterations ?? 24;

  const fileSet = new Set<string>();
  const nodesByFile = new Map<string, AstNodeRecord[]>();
  const nodeById = new Map<string, AstNodeRecord>();
  const nodesBySymbolName = new Map<string, AstNodeRecord[]>();

  for (const n of nodes) {
    const f = toPosixPath(n.file);
    fileSet.add(f);
    nodeById.set(n.id, n);
    const list = nodesByFile.get(f) ?? [];
    list.push(n);
    nodesByFile.set(f, list);
    const symList = nodesBySymbolName.get(n.name) ?? [];
    symList.push(n);
    nodesBySymbolName.set(n.name, symList);
  }
  for (const e of edges) {
    fileSet.add(toPosixPath(e.file));
  }

  const files = Array.from(fileSet).sort();
  const nFiles = files.length;
  if (nFiles === 0) return [];

  // Build weighted directed adjacency: srcFile -> Map<dstFile, weight>
  const outWeights = new Map<string, Map<string, number>>();
  const outSum = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const f of files) {
    outWeights.set(f, new Map());
    outSum.set(f, 0);
    inDegree.set(f, 0);
    outDegree.set(f, 0);
  }

  for (const edge of edges) {
    const srcFile = toPosixPath(nodeById.get(edge.sourceNodeId)?.file ?? edge.file);
    if (!fileSet.has(srcFile)) continue;

    let targets: string[] = [];
    if (edge.kind === 'imports') {
      const resolved = resolveTargetFile(edge, files, fileSet);
      if (resolved) targets = [resolved];
    } else {
      const matches = nodesBySymbolName.get(edge.targetName);
      if (matches && matches.length > 0) {
        targets = Array.from(new Set(matches.map((m) => toPosixPath(m.file))));
      }
    }

    const weight = edge.kind === 'calls' ? 1.8 : edge.kind === 'imports' ? 1.4 : 1.1;
    for (const tgtFile of targets) {
      if (tgtFile === srcFile || !fileSet.has(tgtFile)) continue;
      const map = outWeights.get(srcFile)!;
      map.set(tgtFile, (map.get(tgtFile) ?? 0) + weight);
      outSum.set(srcFile, (outSum.get(srcFile) ?? 0) + weight);
      outDegree.set(srcFile, (outDegree.get(srcFile) ?? 0) + 1);
      inDegree.set(tgtFile, (inDegree.get(tgtFile) ?? 0) + 1);
    }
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
        if (e.targetName === sym || e.targetName.endsWith(`/${sym}`) || e.targetName.endsWith(`.${sym}`)) {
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
        const targets = nodes.filter((n) => n.name === e.targetName);
        const key = `${e.targetName}:${e.line}`;
        if (!seenCallees.has(key)) {
          seenCallees.add(key);
          callees.push({
            edgeKind: e.kind,
            targetName: e.targetName,
            ...(targets[0] ? { targetFile: toPosixPath(targets[0].file) } : {}),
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
