import type { AstEdgeRecord, AstNodeRecord, FindingReachability, ReviewFinding } from '../types/review.js';

const ENTRYPOINT_FILE_RE = /(?:^|\/)(?:routes?|controllers?|handlers?|api|pages\/api|app\/api|server|worker|cli|bin|index)\b/i;
const PUBLIC_SINK_CATEGORY_RE = /(?:security|auth|finance|migration-drift|env-config)/i;

/**
 * Compute exploit reachability (`external_reachable` | `internal_callable` | `isolated_unreachable`)
 * and shortest AST call-chain path from public/route/CLI entrypoints to each finding.
 */
export function annotateFindingsReachability(
  findings: ReviewFinding[],
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[]
): ReviewFinding[] {
  const nodesById = new Map<string, AstNodeRecord>();
  const nodesByFile = new Map<string, AstNodeRecord[]>();
  const nodesByName = new Map<string, AstNodeRecord[]>();

  for (const n of nodes) {
    nodesById.set(n.id, n);
    const byF = nodesByFile.get(n.file) ?? [];
    byF.push(n);
    nodesByFile.set(n.file, byF);

    const byN = nodesByName.get(n.name) ?? [];
    byN.push(n);
    nodesByName.set(n.name, byN);
  }

  // Reverse adjacency: callee name / node id -> incoming edges
  const incomingByTargetName = new Map<string, AstEdgeRecord[]>();
  for (const e of edges) {
    const arr = incomingByTargetName.get(e.targetName) ?? [];
    arr.push(e);
    incomingByTargetName.set(e.targetName, arr);
  }

  const isEntryNode = (n: AstNodeRecord): boolean =>
    n.kind === 'route' ||
    ENTRYPOINT_FILE_RE.test(n.file) ||
    /^(?:main|handler|serve|run|cli|GET|POST|PUT|DELETE|PATCH)/i.test(n.name);

  return findings.map((finding) => {
    // 1. Direct route/API entrypoint file hit
    const fileNodes = nodesByFile.get(finding.file) ?? [];
    const containingNode =
      fileNodes.find((n) => finding.line_start >= n.lineStart && finding.line_start <= n.lineEnd) ??
      (finding.symbol ? fileNodes.find((n) => n.name === finding.symbol) : undefined) ??
      fileNodes[0];

    if (containingNode?.kind === 'route' || ENTRYPOINT_FILE_RE.test(finding.file)) {
      const entryLabel = containingNode
        ? `${containingNode.name} (${finding.file}:${finding.line_start})`
        : `${finding.file}:${finding.line_start}`;
      return {
        ...finding,
        reachability: 'external_reachable',
        call_path: [entryLabel]
      };
    }

    // 2. BFS backwards up AST call edges (up to 4 hops) looking for an external entrypoint
    const startNames = new Set<string>();
    if (containingNode?.name) startNames.add(containingNode.name);
    if (finding.symbol) startNames.add(finding.symbol);
    for (const c of finding.blast_radius.direct_callers) {
      const openIdx = c.lastIndexOf('(');
      const closeIdx = c.lastIndexOf(')');
      if (openIdx >= 0 && closeIdx > openIdx + 1) {
        startNames.add(c.slice(openIdx + 1, closeIdx));
      }
    }

    let reachability: FindingReachability = 'isolated_unreachable';
    let callPath: string[] = [`${containingNode?.name ?? finding.symbol ?? 'symbol'} (${finding.file}:${finding.line_start})`];

    if (startNames.size > 0) {
      const visited = new Set<string>();
      const queue: Array<{ name: string; chain: string[] }> = Array.from(startNames).map((name) => ({
        name,
        chain: [
          containingNode
            ? `${containingNode.name} (${finding.file}:${finding.line_start})`
            : `${name} (${finding.file}:${finding.line_start})`
        ]
      }));

      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.chain.length > 4 || visited.has(cur.name)) continue;
        visited.add(cur.name);

        const callers = incomingByTargetName.get(cur.name) ?? [];
        if (callers.length > 0 && reachability === 'isolated_unreachable') {
          reachability = 'internal_callable';
        }

        for (const edge of callers.slice(0, 8)) {
          const srcNode = nodesById.get(edge.sourceNodeId);
          if (!srcNode) continue;
          const label = `${srcNode.name} (${srcNode.file}:${edge.line})`;
          const nextChain = [label, ...cur.chain];

          if (isEntryNode(srcNode)) {
            reachability = 'external_reachable';
            callPath = nextChain;
            queue.length = 0;
            break;
          }

          if (reachability === 'internal_callable' && nextChain.length > callPath.length) {
            callPath = nextChain;
          }

          queue.push({ name: srcNode.name, chain: nextChain });
        }
      }
    }

    // Check impacted dependents when AST edge calls weren't explicit (e.g. default exports/imports)
    if (reachability === 'isolated_unreachable' && finding.blast_radius.direct_callers.length > 0) {
      reachability = finding.blast_radius.direct_callers.some((c) => ENTRYPOINT_FILE_RE.test(c))
        ? 'external_reachable'
        : 'internal_callable';
      callPath = [finding.blast_radius.direct_callers[0]!, ...callPath];
    } else if (
      reachability === 'isolated_unreachable' &&
      finding.blast_radius.impacted_files.some((f) => ENTRYPOINT_FILE_RE.test(f))
    ) {
      reachability = 'external_reachable';
      const entryFile = finding.blast_radius.impacted_files.find((f) => ENTRYPOINT_FILE_RE.test(f))!;
      callPath = [`${entryFile}`, ...callPath];
    } else if (reachability === 'isolated_unreachable' && PUBLIC_SINK_CATEGORY_RE.test(finding.category) && /export\b/i.test(finding.evidence ?? '')) {
      reachability = 'internal_callable';
    }

    return {
      ...finding,
      reachability,
      call_path: callPath
    };
  });
}
