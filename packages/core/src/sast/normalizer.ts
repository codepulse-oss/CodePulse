import type { DiffFile } from '../git/git-adapter.js';
import type { FindingCategory, FindingSeverity, NormalizedDiagnostic } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';

export type DiffFilterMode = 'added' | 'diff_context' | 'file' | 'none';

function mapSeverity(raw?: string): FindingSeverity {
  const v = (raw ?? '').toLowerCase();
  if (v === 'error' || v === 'critical' || v === 'fatal' || v === 'blocker') return 'critical';
  if (v === 'warning' || v === 'warn' || v === 'high' || v === 'major') return 'high';
  if (v === 'note' || v === 'medium' || v === 'minor') return 'medium';
  return 'low';
}

function inferCategory(ruleId: string, message: string): FindingCategory {
  const text = `${ruleId} ${message}`.toLowerCase();
  if (/(sql|xss|inject|secret|token|password|key|csrf|ssrf|exec|eval|cve|semgrep|gitleaks)/.test(text)) {
    return 'security';
  }
  if (/(auth|rbac|permission|jwt|session|privilege)/.test(text)) return 'auth';
  if (/(money|currency|float|decimal|price|amount|round|tax|balance)/.test(text)) return 'finance';
  if (/(race|lock|mutex|atomic|concurrent|thread|deadlock)/.test(text)) return 'concurrency';
  if (/(null|undefined|deref|npe|optional)/.test(text)) return 'null-safety';
  if (/(perf|complexity|n\+1|memory|leak)/.test(text)) return 'performance';
  return 'logic';
}

/**
 * Parse reviewdog RDFormat (`rdjson` or `rdjsonl`) into NormalizedDiagnostic[].
 */
export function parseRdFormat(rawOutput: string, defaultTool = 'rdformat'): NormalizedDiagnostic[] {
  const trimmed = rawOutput.trim();
  if (!trimmed) return [];
  const results: NormalizedDiagnostic[] = [];

  const processDiag = (diag: Record<string, unknown>, toolName: string) => {
    const loc = diag.location as Record<string, unknown> | undefined;
    const range = loc?.range as Record<string, unknown> | undefined;
    const start = range?.start as Record<string, unknown> | undefined;
    const end = range?.end as Record<string, unknown> | undefined;
    const pathStr = loc?.path ? toPosixPath(String(loc.path)) : '';
    if (!pathStr) return;

    const ruleCode = (diag.code as Record<string, unknown> | undefined)?.value;
    const ruleId = ruleCode ? String(ruleCode) : `${toolName}-diag`;
    const message = String(diag.message ?? '');
    const lineStart = Math.max(1, Number(start?.line ?? 1));
    const lineEnd = Math.max(lineStart, Number(end?.line ?? lineStart));

    const suggestions = Array.isArray(diag.suggestions) ? diag.suggestions : [];
    const firstSuggestion = suggestions[0] as Record<string, unknown> | undefined;

    results.push({
      ruleId,
      tool: toolName,
      severity: mapSeverity(String(diag.severity ?? 'warning')),
      category: inferCategory(ruleId, message),
      file: pathStr,
      lineStart,
      lineEnd,
      columnStart: start?.column ? Number(start.column) : undefined,
      columnEnd: end?.column ? Number(end.column) : undefined,
      message,
      suggestion: firstSuggestion?.text ? String(firstSuggestion.text) : undefined
    });
  };

  // Try rdjson object first
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (Array.isArray(parsed.diagnostics)) {
        const source = parsed.source as Record<string, unknown> | undefined;
        const toolName = source?.name ? String(source.name) : defaultTool;
        for (const d of parsed.diagnostics) {
          if (d && typeof d === 'object') processDiag(d as Record<string, unknown>, toolName);
        }
        return results;
      }
      if (parsed.location) {
        processDiag(parsed, defaultTool);
        return results;
      }
    } catch {
      // Fall through to rdjsonl
    }
  }

  // Try rdjsonl (newline-delimited JSON)
  for (const line of trimmed.split(/\r?\n/)) {
    const l = line.trim();
    if (!l.startsWith('{')) continue;
    try {
      const obj = JSON.parse(l) as Record<string, unknown>;
      const source = obj.source as Record<string, unknown> | undefined;
      processDiag(obj, source?.name ? String(source.name) : defaultTool);
    } catch {
      // Ignore malformed line
    }
  }
  return results;
}

/**
 * Parse SARIF 2.1.0 JSON (Semgrep, Gitleaks, CodeQL, ESLint SARIF, etc.).
 */
export function parseSarif(rawSarif: string): NormalizedDiagnostic[] {
  const trimmed = rawSarif.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as Record<string, unknown>;
  const runs = Array.isArray(parsed.runs) ? parsed.runs : [];
  const results: NormalizedDiagnostic[] = [];

  for (const run of runs) {
    if (!run || typeof run !== 'object') continue;
    const runObj = run as Record<string, unknown>;
    const toolObj = (runObj.tool as Record<string, unknown> | undefined)?.driver as Record<string, unknown> | undefined;
    const toolName = toolObj?.name ? String(toolObj.name) : 'sarif';
    const sarifResults = Array.isArray(runObj.results) ? runObj.results : [];

    for (const res of sarifResults) {
      if (!res || typeof res !== 'object') continue;
      const r = res as Record<string, unknown>;
      const ruleId = String(r.ruleId ?? `${toolName}-rule`);
      const msg = String((r.message as Record<string, unknown> | undefined)?.text ?? '');
      const level = String(r.level ?? 'warning');
      const locations = Array.isArray(r.locations) ? r.locations : [];
      const phys = (locations[0] as Record<string, unknown> | undefined)?.physicalLocation as Record<string, unknown> | undefined;
      const uri = (phys?.artifactLocation as Record<string, unknown> | undefined)?.uri;
      if (!uri) continue;

      const region = phys?.region as Record<string, unknown> | undefined;
      const lineStart = Math.max(1, Number(region?.startLine ?? 1));
      const lineEnd = Math.max(lineStart, Number(region?.endLine ?? lineStart));
      const snippet = (region?.snippet as Record<string, unknown> | undefined)?.text;

      let resolvedUriPath = String(uri);
      if (/^file:\/\//i.test(resolvedUriPath)) {
        try {
          resolvedUriPath = new URL(resolvedUriPath).pathname;
          if (/^\/[A-Za-z]:\//.test(resolvedUriPath)) {
            resolvedUriPath = resolvedUriPath.slice(1);
          }
          resolvedUriPath = decodeURIComponent(resolvedUriPath);
        } catch {
          resolvedUriPath = resolvedUriPath.replace(/^file:\/\/\/?/i, '');
        }
      }
      const cwdPosix = toPosixPath(process.cwd());
      let normFile = toPosixPath(resolvedUriPath);
      if (normFile.toLowerCase().startsWith(cwdPosix.toLowerCase() + '/')) {
        normFile = normFile.slice(cwdPosix.length + 1);
      }

      results.push({
        ruleId,
        tool: toolName,
        severity: mapSeverity(level),
        category: inferCategory(ruleId, msg),
        file: normFile,
        lineStart,
        lineEnd,
        columnStart: region?.startColumn ? Number(region.startColumn) : undefined,
        columnEnd: region?.endColumn ? Number(region.endColumn) : undefined,
        message: msg,
        snippet: snippet ? String(snippet) : undefined
      });
    }
  }
  return results;
}

export type ErrorFormatPreset = 'tsc' | 'eslint-compact' | 'ruff' | 'golangci' | 'clippy' | 'generic';

/**
 * Parse Vim-style errorformat / compiler outputs (`%f:%l:%c: %m`, `file(line,col): error TSxxxx: msg`, etc.).
 */
export function parseErrorFormat(
  rawText: string,
  preset: ErrorFormatPreset = 'generic',
  customRegex?: RegExp
): NormalizedDiagnostic[] {
  const results: NormalizedDiagnostic[] = [];
  const lines = rawText.split(/\r?\n/);

  const patterns: RegExp[] = customRegex
    ? [customRegex]
    : preset === 'tsc'
      ? [/^((?:[A-Za-z]:[\\/])?[^\s(][^(]*)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+([^\r\n]+)$/]
      : preset === 'eslint-compact'
        ? [/^((?:[A-Za-z]:[\\/])?[^\s:][^:]*):\s+line\s+(\d+),\s+col\s+(\d+),\s+(Error|Warning)\s+-\s+([^\r\n]+)$/]
        : [
            /^((?:[A-Za-z]:[\\/])?[^\s:][^:]*):(\d+):(\d+):\s*(error|warning|note|info)?[:\s]*([^\r\n]+)$/i,
            /^((?:[A-Za-z]:[\\/])?[^\s:][^:]*):(\d+):\s*(error|warning|note|info)?[:\s]*([^\r\n]+)$/i,
            /^((?:[A-Za-z]:[\\/])?[^\s(][^(]*)\((\d+),(\d+)\):\s+(error|warning)\s+([A-Za-z0-9_-]+):\s+([^\r\n]+)$/
          ];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 4096) continue;

    for (const pattern of patterns) {
      const m = pattern.exec(trimmed);
      if (!m) continue;

      if (preset === 'tsc' || (m.length === 7 && m[5]?.startsWith('TS'))) {
        const file = toPosixPath(m[1] ?? '');
        const lineNum = Math.max(1, Number(m[2] ?? 1));
        const colNum = Number(m[3] ?? 1);
        const sev = mapSeverity(m[4]);
        const ruleId = m[5] ?? 'TS';
        const message = m[6] ?? '';
        results.push({
          ruleId,
          tool: 'tsc',
          severity: sev,
          category: 'logic',
          file,
          lineStart: lineNum,
          lineEnd: lineNum,
          columnStart: colNum,
          message
        });
        break;
      }

      if (preset === 'eslint-compact') {
        const file = toPosixPath(m[1] ?? '');
        const lineNum = Math.max(1, Number(m[2] ?? 1));
        const colNum = Number(m[3] ?? 1);
        const sev = mapSeverity(m[4]);
        const message = m[5] ?? '';
        const ruleId = m[6] ?? 'eslint';
        results.push({
          ruleId,
          tool: 'eslint',
          severity: sev,
          category: inferCategory(ruleId, message),
          file,
          lineStart: lineNum,
          lineEnd: lineNum,
          columnStart: colNum,
          message
        });
        break;
      }

      const file = toPosixPath(m[1] ?? '');
      const lineNum = Math.max(1, Number(m[2] ?? 1));
      const hasCol = m.length >= 6 && /^\d+$/.test(m[3] ?? '');
      const colNum = hasCol ? Number(m[3]) : undefined;
      const sev = mapSeverity(hasCol ? m[4] : m[3]);
      const message = (hasCol ? m[5] : m[4]) ?? trimmed;
      results.push({
        ruleId: `${preset}-lint`,
        tool: preset,
        severity: sev,
        category: inferCategory(preset, message),
        file,
        lineStart: lineNum,
        lineEnd: lineNum,
        columnStart: colNum,
        message
      });
      break;
    }
  }

  return results;
}

/**
 * Filter diagnostics to exact PR diff lines (reviewdog-style diff filtering).
 */
export function filterDiagnosticsToDiff(
  diagnostics: NormalizedDiagnostic[],
  diffFiles: DiffFile[],
  mode: DiffFilterMode = 'added'
): NormalizedDiagnostic[] {
  if (mode === 'none') return diagnostics;
  const diffMap = new Map(diffFiles.map((f) => [toPosixPath(f.newPath), f]));

  return diagnostics.filter((diag) => {
    const fileDiff = diffMap.get(toPosixPath(diag.file));
    if (!fileDiff) return false;
    if (mode === 'file') return true;

    if (mode === 'added') {
      for (let l = diag.lineStart; l <= diag.lineEnd; l++) {
        if (fileDiff.addedLineSet.has(l)) return true;
      }
      return false;
    }

    // diff_context: anywhere inside a hunk span
    return fileDiff.hunks.some(
      (h) => diag.lineEnd >= h.newStart && diag.lineStart <= h.newStart + Math.max(1, h.newCount)
    );
  });
}
