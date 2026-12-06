import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
  type BlastRadiusQueryResult,
  type FindingCategory,
  type FindingSeverity,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface TaintTrackOptions {
  repoPath: string;
  files: string[];
  nodes: AstNodeRecord[];
  edges: AstEdgeRecord[];
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
}

interface SinkSpec {
  kind: string;
  severity: FindingSeverity;
  category: FindingCategory;
  cwe: string;
  regex: RegExp;
  recommendation: string;
}

const TAINT_SOURCE_RE = /\b(req\.body|req\.query|req\.params|request\.json\(\)|searchParams\.get|url\.searchParams|ctx\.request\.body|event\.body|process\.argv)\b/;

const SINKS: SinkSpec[] = [
  {
    kind: 'Command Execution Sink',
    severity: 'critical',
    category: 'security',
    cwe: 'CWE-78',
    regex: /(?:^|[^A-Za-z0-9_$.]|\b(?:child_process|cp)\.)(?:execSync|exec|execFile|spawnSync)\s*\(\s*([^)]+)\)/g,
    recommendation: 'Avoid shell execution on user-derived values; use `execFile(bin, argsArray, { shell: false })` and strict allowlists.'
  },
  {
    kind: 'SQL Query Sink',
    severity: 'critical',
    category: 'security',
    cwe: 'CWE-89',
    regex: /\.(?:query|execute|raw|\$queryRawUnsafe)\s*\(\s*(`[^`]*\$\{[^}]+\}[^`]*`|[^)]*\+[^)]+)\)/g,
    recommendation: 'Use parameterized prepared statements (`?` / `$1`) instead of string interpolation.'
  },
  {
    kind: 'Dynamic Eval / Code Sink',
    severity: 'critical',
    category: 'security',
    cwe: 'CWE-94',
    regex: /\b(?:eval|new\s+Function)\s*\(\s*([^)]+)\)/g,
    recommendation: 'Remove `eval`/`new Function` on untrusted data; parse structured JSON or allowlisted actions.'
  },
  {
    kind: 'SSRF Fetch Sink',
    severity: 'high',
    category: 'security',
    cwe: 'CWE-918',
    regex: /\b(?:fetch|axios\.(?:get|post|request))\s*\(\s*([A-Za-z_][A-Za-z0-9_.]*)\s*[,)]/g,
    recommendation: 'Validate external URLs against an explicit HTTPS hostname allowlist and reject private/loopback IP ranges.'
  },
  {
    kind: 'Filesystem Path Traversal Sink',
    severity: 'high',
    category: 'security',
    cwe: 'CWE-22',
    regex: /\b(?:fs\.(?:readFile|writeFile|createReadStream|rm|unlink)|path\.(?:join|resolve))\s*\([^)]*\)/g,
    recommendation: 'Canonicalize paths with `path.resolve` and verify containment inside the sanctioned root directory.'
  }
];

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Cross-File AST + Dataflow Taint Tracker (`Source -> Hop -> Sink`):
 * traces untrusted HTTP/CLI inputs across intra-file assignments AND AST `calls` edges
 * into downstream SQL/command/eval/SSRF/filesystem sinks, producing navigable `call_path` breadcrumbs.
 */
export async function runCrossFileTaintTracker(options: TaintTrackOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const fileContents = new Map<string, string>();

  for (const rel of options.files) {
    const posix = toPosixPath(rel);
    if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
    const ext = path.posix.extname(posix).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts'].includes(ext)) continue;
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 350_000) continue;
      fileContents.set(posix, await fs.readFile(abs, 'utf8'));
    } catch {
      continue;
    }
  }

  // Index callable functions across repo for hop propagation: functionName -> { file, lineStart, body }
  const fnByName = new Map<string, AstNodeRecord>();
  for (const n of options.nodes) {
    if ((n.kind === 'function' || n.kind === 'method') && n.name && !fnByName.has(n.name)) {
      fnByName.set(n.name, n);
    }
  }

  // Edges by source file for hop lookup
  const callsFromFile = new Map<string, AstEdgeRecord[]>();
  for (const e of options.edges) {
    if (e.kind !== 'calls') continue;
    const f = toPosixPath(e.file);
    const list = callsFromFile.get(f) ?? [];
    list.push(e);
    callsFromFile.set(f, list);
  }

  const findings: ReviewFinding[] = [];
  const seen = new Set<string>();

  for (const [srcFile, content] of fileContents.entries()) {
    if (!TAINT_SOURCE_RE.test(content)) continue;
    const lines = content.split(/\r?\n/);

    // Collect tainted variable names in source file
    const taintedVars = new Set<string>();
    let firstSourceStep = `${srcFile}:1 (Input Source)`;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const srcMatch = TAINT_SOURCE_RE.exec(line);
      if (srcMatch) {
        firstSourceStep = `${srcFile}:${i + 1} (${srcMatch[1]})`;
        const assign = /(?:const|let|var)\s+(?:\{\s*([^}]+)\s*\}|([A-Za-z_][A-Za-z0-9_]*))\s*=/.exec(line);
        if (assign?.[1]) {
          for (const part of assign[1].split(',')) {
            const name = part.split(':')[0]?.trim().split('=')[0]?.trim();
            if (name) taintedVars.add(name);
          }
        } else if (assign?.[2]) {
          taintedVars.add(assign[2]);
        }
      }
    }

    // Intra-file sink checks on tainted vars / direct req.body|query|params
    for (const sink of SINKS) {
      sink.regex.lastIndex = 0;
      for (const m of content.matchAll(sink.regex)) {
        const callExpr = m[0] ?? '';
        if (/shell\s*:\s*false/.test(callExpr)) continue;
        const usesDirectSource = TAINT_SOURCE_RE.test(callExpr);
        const matchedVar = Array.from(taintedVars).find((v) => new RegExp(`\\b${v}\\b`).test(callExpr));
        if (!usesDirectSource && !matchedVar) continue;

        const sinkLine = lineNumberAt(content, m.index ?? 0);
        const callPath = [
          firstSourceStep,
          ...(matchedVar ? [`${srcFile}:${sinkLine} (var ${matchedVar})`] : []),
          `${srcFile}:${sinkLine} (${sink.kind})`
        ];
        const key = `${srcFile}:${sinkLine}:${sink.cwe}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const blast = options.blastLookup?.(srcFile);
        findings.push({
          id: `taint-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 10)}`,
          severity: sink.severity,
          tier: mapSeverityToTier(sink.severity),
          confidence: 0.87,
          category: sink.category,
          title: `[CP-TAINT-${sink.cwe}] Tainted input reaches ${sink.kind}`,
          body: `Untrusted input flows through \`${callPath.join(' -> ')}\` without sanitization or parameterization.`,
          file: srcFile,
          line_start: sinkLine,
          line_end: sinkLine,
          source: 'ast',
          rule_id: `CP-TAINT-${sink.cwe}`,
          cwe: sink.cwe,
          reachability: 'external_reachable',
          call_path: callPath,
          blast_radius: {
            risk_score: Math.max(78, blast?.riskScore ?? 78),
            direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
            affected_tests: blast?.affectedTests ?? [],
            impacted_files: blast?.dependents ?? []
          },
          recommendation: sink.recommendation,
          evidence: maskSecrets(callExpr.slice(0, 220)),
          status: 'open'
        });
      }
    }

    // Cross-file 1-hop propagation along AST `calls` edges when caller passes tainted var
    for (const edge of callsFromFile.get(srcFile) ?? []) {
      const targetNode = fnByName.get(edge.targetName);
      if (!targetNode || toPosixPath(targetNode.file) === srcFile) continue;
      const callLineText = lines[Math.max(0, edge.line - 1)] ?? '';
      const passedTaint =
        TAINT_SOURCE_RE.test(callLineText) ||
        Array.from(taintedVars).some((v) => new RegExp(`\\b${v}\\b`).test(callLineText));
      if (!passedTaint) continue;

      const targetFile = toPosixPath(targetNode.file);
      const targetContent = fileContents.get(targetFile);
      if (!targetContent) continue;
      const fnSnippet = targetContent
        .split(/\r?\n/)
        .slice(Math.max(0, targetNode.lineStart - 1), Math.min(targetContent.split(/\r?\n/).length, targetNode.lineEnd))
        .join('\n');

      for (const sink of SINKS) {
        sink.regex.lastIndex = 0;
        const sm = sink.regex.exec(fnSnippet);
        if (!sm || /shell\s*:\s*false/.test(sm[0] ?? '')) continue;
        // Skip safe constant-literal arguments (e.g. `db.exec('PRAGMA ...')` inside `close()`)
        const argExpr = (sm[1] ?? '').trim();
        if (!argExpr || (/^['"][^$`]*['"]$/.test(argExpr))) continue;
        const sinkLine = targetNode.lineStart + lineNumberAt(fnSnippet, sm.index) - 1;
        const callPath = [
          firstSourceStep,
          `${srcFile}:${edge.line} -> calls ${edge.targetName}()`,
          `${targetFile}:${sinkLine} (${sink.kind})`
        ];
        const key = `${targetFile}:${sinkLine}:${sink.cwe}:hop`;
        if (seen.has(key)) continue;
        seen.add(key);

        const blast = options.blastLookup?.(targetFile);
        findings.push({
          id: `taint-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 10)}`,
          severity: sink.severity,
          tier: mapSeverityToTier(sink.severity),
          confidence: 0.84,
          category: sink.category,
          title: `[CP-TAINT-${sink.cwe}] Cross-file tainted flow into ${edge.targetName}()`,
          body: `Tainted data crosses from \`${srcFile}:${edge.line}\` into \`${targetFile}:${sinkLine}\` via \`${callPath.join(' -> ')}\`.`,
          file: targetFile,
          line_start: sinkLine,
          line_end: sinkLine,
          symbol: targetNode.name,
          source: 'ast',
          rule_id: `CP-TAINT-${sink.cwe}`,
          cwe: sink.cwe,
          reachability: 'external_reachable',
          call_path: callPath,
          blast_radius: {
            risk_score: Math.max(82, blast?.riskScore ?? 82),
            direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
            affected_tests: blast?.affectedTests ?? [],
            impacted_files: Array.from(new Set([srcFile, ...(blast?.dependents ?? [])]))
          },
          recommendation: sink.recommendation,
          evidence: maskSecrets(sm[0].slice(0, 220)),
          status: 'open'
        });
      }
    }
  }

  return findings;
}
