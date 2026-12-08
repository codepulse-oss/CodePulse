import crypto from 'node:crypto';
import {
  loadCodePulseRepoConfig,
  type ArchitectureConfig,
  type CodePulseRepoConfig
} from '../config/codepulse-config.js';
import { buildSharedModuleGraph, UnifiedModuleResolver } from '../graph/module-resolver.js';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export interface CircularDependencyCycle {
  cycle: string[];
  length: number;
}

export interface ArchitectureViolation {
  kind: 'circular_dependency' | 'layer_boundary' | 'orphan_module' | 'reachability_violation' | 'instability_violation' | 'via_only_violation';
  ruleName: string;
  sourceFile: string;
  targetFile: string;
  line: number;
  message: string;
  cycle?: string[];
}

/**
 * Build deterministic file-level import adjacency map using unified `oxc-resolver` + `graphology`.
 */
function buildImportGraph(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  repoPath?: string
): {
  adj: Map<string, Array<{ target: string; line: number }>>;
  instabilityByFile: Map<string, number>;
  inDegreeByFile: Map<string, number>;
  outDegreeByFile: Map<string, number>;
} {
  const knownFiles = new Set<string>();
  for (const n of nodes) knownFiles.add(toPosixPath(n.file));
  for (const e of edges) knownFiles.add(toPosixPath(e.file));
  const resolver = new UnifiedModuleResolver({ repoPath, knownFiles });

  const importOnlyEdges = edges.filter((e) => e.kind === 'imports');
  const { graph } = buildSharedModuleGraph(nodes, importOnlyEdges, {
    repoPath,
    resolver,
    extraFiles: Array.from(knownFiles)
  });

  const adj = new Map<string, Array<{ target: string; line: number }>>();
  const instabilityByFile = new Map<string, number>();
  const inDegreeByFile = new Map<string, number>();
  const outDegreeByFile = new Map<string, number>();

  for (const f of graph.nodes().sort()) {
    const attrs = graph.getNodeAttributes(f);
    instabilityByFile.set(f, attrs.instability);
    inDegreeByFile.set(f, attrs.inDegree);
    outDegreeByFile.set(f, attrs.outDegree);
    const list: Array<{ target: string; line: number }> = [];
    graph.forEachOutEdge(f, (_k, edgeAttrs, _s, target) => {
      list.push({ target, line: edgeAttrs.line });
    });
    adj.set(f, list);
  }

  return { adj, instabilityByFile, inDegreeByFile, outDegreeByFile };
}

/**
 * Dependency-Cruiser-inspired exact circular dependency finder across the AST import graph.
 */
export function detectCircularDependencies(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  repoPath?: string
): CircularDependencyCycle[] {
  const { adj } = buildImportGraph(nodes, edges, repoPath);
  const visited = new Set<string>();
  const stack = new Set<string>();
  const pathList: string[] = [];
  const cycles: CircularDependencyCycle[] = [];
  const seenCanon = new Set<string>();

  const dfs = (u: string): void => {
    visited.add(u);
    stack.add(u);
    pathList.push(u);

    for (const { target: v } of adj.get(u) ?? []) {
      if (!visited.has(v)) {
        dfs(v);
      } else if (stack.has(v)) {
        const startIdx = pathList.indexOf(v);
        if (startIdx >= 0) {
          const ring = pathList.slice(startIdx);
          // Canonicalize starting from lexicographically smallest node
          let minIdx = 0;
          for (let i = 1; i < ring.length; i++) {
            if (ring[i]!.localeCompare(ring[minIdx]!) < 0) minIdx = i;
          }
          const rotated = [...ring.slice(minIdx), ...ring.slice(0, minIdx)];
          const key = rotated.join(' -> ');
          if (!seenCanon.has(key)) {
            seenCanon.add(key);
            cycles.push({ cycle: [...rotated, rotated[0]!], length: rotated.length });
          }
        }
      }
    }

    pathList.pop();
    stack.delete(u);
  };

  for (const file of adj.keys()) {
    if (!visited.has(file)) dfs(file);
  }

  return cycles.sort((a, b) => a.length - b.length || a.cycle[0]!.localeCompare(b.cycle[0]!));
}

/**
 * Enforce `.codepulse.yml` `architecture.rules` (layer boundaries + forbidCircular)
 * cleanly against AST import edges.
 */
export async function detectArchitectureLayerViolations(options: {
  repoPath?: string;
  nodes: AstNodeRecord[];
  edges: AstEdgeRecord[];
  config?: CodePulseRepoConfig | ArchitectureConfig;
}): Promise<{
  cycles: CircularDependencyCycle[];
  violations: ArchitectureViolation[];
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
}> {
  const { repoPath, nodes, edges } = options;
  let archCfg: ArchitectureConfig;
  if (options.config && 'forbidCircular' in options.config) {
    archCfg = options.config;
  } else if (options.config && 'architecture' in options.config) {
    archCfg = options.config.architecture;
  } else if (repoPath) {
    archCfg = (await loadCodePulseRepoConfig(repoPath)).architecture;
  } else {
    archCfg = { forbidCircular: true, rules: [] };
  }

  const { adj, instabilityByFile, inDegreeByFile, outDegreeByFile } = buildImportGraph(nodes, edges, repoPath);
  const cycles = archCfg.forbidCircular ? detectCircularDependencies(nodes, edges, repoPath) : [];
  const violations: ArchitectureViolation[] = [];

  for (const c of cycles) {
    const src = c.cycle[0]!;
    const tgt = c.cycle[1] ?? src;
    const edgeLine = (adj.get(src) ?? []).find((x) => x.target === tgt)?.line ?? 1;
    violations.push({
      kind: 'circular_dependency',
      ruleName: 'forbid-circular',
      sourceFile: src,
      targetFile: tgt,
      line: edgeLine,
      message: `Circular module import detected: ${c.cycle.join(' -> ')}`,
      cycle: c.cycle
    });
  }

  for (const rule of archCfg.rules) {
    let fromRe: RegExp;
    let toRe: RegExp;
    let viaRe: RegExp | null = null;
    try {
      fromRe = new RegExp(rule.from);
      toRe = new RegExp(rule.to);
      if (rule.via) viaRe = new RegExp(rule.via);
    } catch {
      continue;
    }
    const ruleType = rule.type ?? 'forbidden';

    if (ruleType === 'circular') {
      for (const c of cycles) {
        if (c.cycle.some((node) => fromRe.test(node))) {
          const src = c.cycle[0]!;
          const tgt = c.cycle[1] ?? src;
          violations.push({
            kind: 'circular_dependency',
            ruleName: rule.name,
            sourceFile: src,
            targetFile: tgt,
            line: (adj.get(src) ?? []).find((x) => x.target === tgt)?.line ?? 1,
            message: rule.message ?? `Circular dependency matched "${rule.name}": ${c.cycle.join(' -> ')}`,
            cycle: c.cycle
          });
        }
      }
      continue;
    }

    if (ruleType === 'orphan') {
      for (const file of adj.keys()) {
        if (!fromRe.test(file)) continue;
        if ((inDegreeByFile.get(file) ?? 0) === 0 && (outDegreeByFile.get(file) ?? 0) === 0) {
          violations.push({
            kind: 'orphan_module',
            ruleName: rule.name,
            sourceFile: file,
            targetFile: file,
            line: 1,
            message: rule.message ?? `Orphan module "${file}" violates "${rule.name}" (in=0, out=0).`
          });
        }
      }
      continue;
    }

    if (ruleType === 'reachable') {
      for (const start of adj.keys()) {
        if (!fromRe.test(start)) continue;
        const bfsQueue: Array<{ node: string; path: string[]; viaSeen: boolean }> = [
          { node: start, path: [start], viaSeen: viaRe ? viaRe.test(start) : true }
        ];
        const visited = new Set<string>();
        while (bfsQueue.length > 0) {
          const cur = bfsQueue.shift()!;
          for (const { target, line } of adj.get(cur.node) ?? []) {
            const nextVia = cur.viaSeen || (viaRe ? viaRe.test(target) : true);
            if (toRe.test(target) && target !== start && nextVia) {
              violations.push({
                kind: 'reachability_violation',
                ruleName: rule.name,
                sourceFile: start,
                targetFile: target,
                line,
                message:
                  rule.message ??
                  `Forbidden transitive path "${rule.name}": ${[...cur.path, target].join(' -> ')}.`
              });
              bfsQueue.length = 0;
              break;
            }
            const vKey = `${target}::${nextVia ? 1 : 0}`;
            if (!visited.has(vKey) && cur.path.length < 10) {
              visited.add(vKey);
              bfsQueue.push({ node: target, path: [...cur.path, target], viaSeen: nextVia });
            }
          }
        }
      }
      continue;
    }

    if (ruleType === 'viaOnly') {
      for (const [src, outgoing] of adj.entries()) {
        for (const { target, line } of outgoing) {
          if (!toRe.test(target)) continue;
          const allowedOrigin = viaRe ? viaRe.test(src) : fromRe.test(src);
          if (!allowedOrigin) {
            violations.push({
              kind: 'via_only_violation',
              ruleName: rule.name,
              sourceFile: src,
              targetFile: target,
              line,
              message:
                rule.message ??
                `Module "${target}" may only be imported via "${rule.via || rule.from}" (forbidden importer: "${src}").`
            });
          }
        }
      }
      continue;
    }

    for (const [src, outgoing] of adj.entries()) {
      if (!fromRe.test(src)) continue;
      for (const { target, line } of outgoing) {
        if (!toRe.test(target)) continue;
        if (ruleType === 'moreUnstable') {
          const srcInstability = instabilityByFile.get(src) ?? 0;
          const dstInstability = instabilityByFile.get(target) ?? 0;
          if (dstInstability - srcInstability > 0.2 && dstInstability > 0.7) {
            violations.push({
              kind: 'instability_violation',
              ruleName: rule.name,
              sourceFile: src,
              targetFile: target,
              line,
              message:
                rule.message ??
                `Stable-Dependencies violation "${rule.name}": stable "${src}" (I=${srcInstability.toFixed(2)}) imports more unstable "${target}" (I=${dstInstability.toFixed(2)}).`
            });
          }
          continue;
        }
        violations.push({
          kind: 'layer_boundary',
          ruleName: rule.name,
          sourceFile: src,
          targetFile: target,
          line,
          message:
            rule.message ??
            `Architecture boundary "${rule.name}" violated: "${src}" must not import "${target}".`
        });
      }
    }
  }

  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];

  for (const v of violations) {
    const ruleId = v.kind === 'circular_dependency' ? 'CP-ARCH-CYCLE' : `CP-ARCH-LAYER:${v.ruleName}`;
    const severity = v.kind === 'layer_boundary' ? 'high' : 'medium';
    const id = `arch-${crypto.createHash('sha1').update(`${ruleId}:${v.sourceFile}:${v.targetFile}`).digest('hex').slice(0, 10)}`;
    const recommendation =
      v.kind === 'circular_dependency'
        ? 'Break the import cycle by extracting shared interfaces/types into a lower-level leaf module.'
        : 'Route communication through the sanctioned service/API layer or dependency-injection interface.';

    findings.push({
      id,
      severity,
      tier: mapSeverityToTier(severity),
      confidence: 0.96,
      category: 'architecture',
      title: v.kind === 'circular_dependency' ? `Circular dependency cycle (${v.cycle?.length ? v.cycle.length - 1 : 2} modules)` : `Architecture boundary violation: ${v.ruleName}`,
      body: v.message,
      file: v.sourceFile,
      line_start: Math.max(1, v.line),
      line_end: Math.max(1, v.line),
      source: 'sast',
      rule_id: ruleId,
      cwe: 'CWE-1047',
      blast_radius: {
        risk_score: severity === 'high' ? 74 : 52,
        direct_callers: [],
        affected_tests: [],
        impacted_files: [v.sourceFile, v.targetFile]
      },
      recommendation,
      status: 'open'
    });

    diagnostics.push({
      ruleId,
      tool: 'codepulse-arch-guard',
      severity,
      category: 'architecture',
      file: v.sourceFile,
      lineStart: Math.max(1, v.line),
      lineEnd: Math.max(1, v.line),
      message: v.message,
      cwe: 'CWE-1047',
      suggestion: recommendation
    });
  }

  return { cycles, violations, findings, diagnostics };
}
