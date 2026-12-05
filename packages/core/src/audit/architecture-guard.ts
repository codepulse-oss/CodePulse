import crypto from 'node:crypto';
import path from 'node:path';
import {
  loadCodePulseRepoConfig,
  type ArchitectureConfig,
  type CodePulseRepoConfig
} from '../config/codepulse-config.js';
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
  kind: 'circular_dependency' | 'layer_boundary';
  ruleName: string;
  sourceFile: string;
  targetFile: string;
  line: number;
  message: string;
  cycle?: string[];
}

function resolveImportToRepoFile(fromFile: string, specifier: string, knownFiles: string[], knownSet: Set<string>): string | null {
  const cleanSpec = toPosixPath(specifier).replace(/\.(?:js|mjs|cjs|ts|tsx|jsx)$/, '');
  if (knownSet.has(specifier)) return toPosixPath(specifier);

  // Resolve relative imports accurately from importing file's directory
  if (specifier.startsWith('.')) {
    const dir = path.posix.dirname(toPosixPath(fromFile));
    const joined = path.posix.normalize(path.posix.join(dir, cleanSpec));
    for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js', '.py', '.go']) {
      const cand = `${joined}${ext}`;
      if (knownSet.has(cand)) return cand;
    }
  }

  // Fallback suffix match for path aliases / non-relative imports
  for (const cand of knownFiles) {
    const noExt = cand.replace(/\.[^.]+$/, '');
    if (noExt === cleanSpec || noExt.endsWith(`/${cleanSpec.replace(/^@\//, '')}`)) return cand;
  }
  return null;
}

/**
 * Build deterministic file-level import adjacency map from AST import edges.
 */
function buildImportGraph(nodes: AstNodeRecord[], edges: AstEdgeRecord[]): Map<string, Array<{ target: string; line: number }>> {
  const knownSet = new Set<string>();
  for (const n of nodes) knownSet.add(toPosixPath(n.file));
  for (const e of edges) knownSet.add(toPosixPath(e.file));
  const knownFiles = Array.from(knownSet).sort();

  const adj = new Map<string, Array<{ target: string; line: number }>>();
  for (const f of knownFiles) adj.set(f, []);

  for (const edge of edges) {
    if (edge.kind !== 'imports') continue;
    const from = toPosixPath(edge.file);
    const target = resolveImportToRepoFile(from, edge.targetName, knownFiles, knownSet);
    if (!target || target === from) continue;
    const list = adj.get(from) ?? [];
    if (!list.some((x) => x.target === target)) {
      list.push({ target, line: edge.line });
    }
    adj.set(from, list);
  }
  return adj;
}

/**
 * Dependency-Cruiser-inspired exact circular dependency finder across the AST import graph.
 */
export function detectCircularDependencies(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[]
): CircularDependencyCycle[] {
  const adj = buildImportGraph(nodes, edges);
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

  const adj = buildImportGraph(nodes, edges);
  const cycles = archCfg.forbidCircular ? detectCircularDependencies(nodes, edges) : [];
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
    try {
      fromRe = new RegExp(rule.from);
      toRe = new RegExp(rule.to);
    } catch {
      continue;
    }

    for (const [src, outgoing] of adj.entries()) {
      if (!fromRe.test(src)) continue;
      for (const { target, line } of outgoing) {
        if (!toRe.test(target)) continue;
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
