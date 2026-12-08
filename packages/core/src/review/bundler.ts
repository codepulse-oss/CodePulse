import path from 'node:path';
import type { DiffFile } from '../git/git-adapter.js';
import { computeWeightedPageRank } from '../graph/pagerank-map.js';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export interface ReviewBundle {
  id: string;
  name: string;
  domain: string;
  files: DiffFile[];
  priorityScore: number;
  estimatedTokens: number;
}

function inferDomain(filePath: string): string {
  const p = filePath.toLowerCase();
  if (/(auth|rbac|session|jwt|oauth|permission|login)/.test(p)) return 'auth';
  if (/(billing|payment|stripe|wallet|invoice|checkout|ledger|price|tax)/.test(p)) return 'finance';
  if (/(migration|schema|prisma|\.sql$|db\/|database)/.test(p)) return 'database';
  if (/(route|controller|api\/|endpoint|handler|webhook)/.test(p)) return 'api';
  if (/(component|page|app\/|ui\/|\.tsx$|\.jsx$)/.test(p)) return 'ui';
  if (/(test|spec|__tests__)/.test(p)) return 'tests';
  return 'core';
}

function fileStem(filePath: string): string {
  const base = path.basename(filePath, path.extname(filePath));
  return base.replace(/\.(test|spec|schema|route|controller|service|types)$/i, '').toLowerCase();
}

/**
 * Group modified diff files into dependency-ordered, cohesive bundles
 * (e.g., API route + schema + caller + test pair) so large PRs preserve
 * cross-file architectural context without overflowing LLM context windows.
 */
export function buildReviewBundles(
  diffFiles: DiffFile[],
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  maxTokensPerBundle = 18_000
): ReviewBundle[] {
  if (diffFiles.length === 0) return [];

  const fileIndex = new Map(diffFiles.map((f, idx) => [toPosixPath(f.newPath), idx]));
  const parent = diffFiles.map((_, i) => i);

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // 1. Link files connected via AST edges (imports / calls / tests)
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const fileByStem = new Map<string, number[]>();
  diffFiles.forEach((df, idx) => {
    const stem = fileStem(df.newPath);
    const list = fileByStem.get(stem) ?? [];
    list.push(idx);
    fileByStem.set(stem, list);
  });

  for (const [, indices] of fileByStem) {
    if (indices.length > 1 && indices.length <= 6) {
      for (let i = 1; i < indices.length; i++) {
        union(indices[0]!, indices[i]!);
      }
    }
  }

  for (const edge of edges) {
    const srcNode = nodeById.get(edge.sourceNodeId);
    if (!srcNode) continue;
    const srcIdx = fileIndex.get(toPosixPath(srcNode.file));
    if (srcIdx === undefined) continue;

    if (edge.targetName.includes('::')) {
      const sep = edge.targetName.indexOf('::');
      const targetFile = toPosixPath(edge.targetName.slice(0, sep));
      const directIdx = fileIndex.get(targetFile);
      if (directIdx !== undefined && directIdx !== srcIdx) {
        union(srcIdx, directIdx);
        continue;
      }
    }
    const bareTarget = edge.targetName.includes('::') ? edge.targetName.split('::').pop()! : edge.targetName;

    for (const [candidatePath, candIdx] of fileIndex) {
      if (candIdx === srcIdx) continue;
      const base = path.basename(candidatePath, path.extname(candidatePath));
      if (bareTarget === base || bareTarget.endsWith(`/${base}`)) {
        union(srcIdx, candIdx);
      }
    }
  }

  // Collect union-find groups
  const groups = new Map<number, DiffFile[]>();
  diffFiles.forEach((df, idx) => {
    const root = find(idx);
    const arr = groups.get(root) ?? [];
    arr.push(df);
    groups.set(root, arr);
  });

  // Pack groups into token-bounded bundles
  const bundles: ReviewBundle[] = [];
  let bundleCounter = 1;

  for (const groupFiles of groups.values()) {
    // Also merge small singletons of the same domain if below token limit
    let chunk: DiffFile[] = [];
    let chunkTokens = 0;

    for (const file of groupFiles) {
      const est = Math.max(200, Math.ceil(file.rawDiff.length / 3.8));
      if (chunk.length > 0 && chunkTokens + est > maxTokensPerBundle) {
        bundles.push(makeBundle(bundleCounter++, chunk, chunkTokens));
        chunk = [];
        chunkTokens = 0;
      }
      chunk.push(file);
      chunkTokens += est;
    }
    if (chunk.length > 0) {
      bundles.push(makeBundle(bundleCounter++, chunk, chunkTokens));
    }
  }

  const pageRankScores = new Map(
    computeWeightedPageRank(nodes, edges).map((entry) => [entry.file, entry.normalizedScore])
  );

  // Sort high-risk & PageRank-central bundles first
  return bundles.sort((a, b) => {
    const rankA = Math.max(0, ...a.files.map((f) => pageRankScores.get(toPosixPath(f.newPath)) ?? 0));
    const rankB = Math.max(0, ...b.files.map((f) => pageRankScores.get(toPosixPath(f.newPath)) ?? 0));
    return b.priorityScore + Math.round(rankB * 0.25) - (a.priorityScore + Math.round(rankA * 0.25));
  });
}

function makeBundle(index: number, files: DiffFile[], estimatedTokens: number): ReviewBundle {
  const domains = files.map((f) => inferDomain(f.newPath));
  const domainPriority: Record<string, number> = {
    database: 100,
    auth: 95,
    finance: 90,
    api: 80,
    core: 65,
    ui: 45,
    tests: 30
  };
  const primaryDomain =
    domains.sort((a, b) => (domainPriority[b] ?? 50) - (domainPriority[a] ?? 50))[0] ?? 'core';
  const priorityScore = (domainPriority[primaryDomain] ?? 50) + Math.min(20, files.length * 3);

  const label =
    files.length === 1
      ? files[0]!.newPath
      : `${primaryDomain}: ${files.slice(0, 2).map((f) => path.basename(f.newPath)).join(', ')}${files.length > 2 ? ` (+${files.length - 2})` : ''}`;

  return {
    id: `bundle-${index}`,
    name: label,
    domain: primaryDomain,
    files,
    priorityScore,
    estimatedTokens
  };
}
