import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { computeDeterministicEmbedding } from '../ai/local-embeddings.js';
import type { CodePulseDatabase } from '../db/database.js';
import {
  mapSeverityToTier,
  type BlastRadiusQueryResult,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface VariantHunterOptions {
  repoPath: string;
  files: string[];
  confirmedFindings: ReviewFinding[];
  db?: CodePulseDatabase;
  repoId?: string;
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
  maxVariants?: number;
}

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

interface ExtractedSignature {
  sourceFinding: ReviewFinding;
  tokenPattern: RegExp;
  label: string;
  guardCheck?: (matchText: string, surroundWindow: string) => boolean;
}

function buildVariantSignatures(confirmedFindings: ReviewFinding[]): ExtractedSignature[] {
  const sigs: ExtractedSignature[] = [];
  const highImpact = confirmedFindings.filter((f) => f.severity === 'critical' || f.severity === 'high');

  for (const f of highImpact) {
    const text = `${f.rule_id || ''} ${f.title} ${f.evidence || ''}`;
    if (/SECURITY DEFINER/i.test(text) && !sigs.some((s) => s.label === 'security_definer')) {
      sigs.push({
        sourceFinding: f,
        tokenPattern: /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+[A-Za-z0-9_."`]+[\s\S]{0,400}?SECURITY\s+DEFINER/gi,
        label: 'security_definer',
        guardCheck: (_m, win) => {
          const missingSearchPath = !/SET\s+search_path\s*=/i.test(win);
          const trustsParam = /\b(?:p_user_id|p_org_id|p_tenant_id|p_role|p_payload|payload)\b/i.test(win) && !/\bauth\.uid\(\)/i.test(win);
          return missingSearchPath || trustsParam;
        }
      });
    } else if (/(?:execSync|child_process\.exec)\s*\(/i.test(text) && !sigs.some((s) => s.label === 'shell_exec')) {
      sigs.push({
        sourceFinding: f,
        tokenPattern: /\bexec(?:Sync)?\s*\([^)]*(?:\$\{|\+\s*[A-Za-z_])/g,
        label: 'shell_exec'
      });
    } else if (/\.\$queryRawUnsafe|SELECT[\s\S]{0,60}\$\{/i.test(text) && !sigs.some((s) => s.label === 'raw_sql_interp')) {
      sigs.push({
        sourceFinding: f,
        tokenPattern: /(?:\$queryRawUnsafe|\.query)\s*\(\s*`[^`]*\$\{[^}]+\}[^`]*`/g,
        label: 'raw_sql_interp'
      });
    } else if (/catch\s{0,10}\([^)\n]{0,80}\)\s{0,10}\{\s{0,20}\}/i.test(text) && !sigs.some((s) => s.label === 'empty_catch')) {
      sigs.push({
        sourceFinding: f,
        tokenPattern: /\bcatch\s{0,10}(?:\([^)\n]{0,80}\))?\s{0,10}\{\s{0,20}\}/g,
        label: 'empty_catch'
      });
    } else if (f.evidence && f.evidence.length >= 16 && f.symbol && /^[A-Za-z_][A-Za-z0-9_]{2,}$/.test(f.symbol)) {
      const escaped = f.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      sigs.push({
        sourceFinding: f,
        tokenPattern: new RegExp(`\\b${escaped}\\s*\\(`, 'g'),
        label: `symbol:${f.symbol}`
      });
    }
    if (sigs.length >= 12) break;
  }
  return sigs;
}

/**
 * Stage-5 Bug Variant Hunter (`Variant Clone Detected`):
 * extracts structural signatures from confirmed Critical/High defects and sweeps all
 * remaining repository files to catch sibling bug clones in related modules.
 */
export async function runBugVariantHunter(options: VariantHunterOptions): Promise<{
  variants: ReviewFinding[];
  scannedFiles: number;
}> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const sigs = buildVariantSignatures(options.confirmedFindings);
  const hasVectorIndex = Boolean(options.db && options.repoId);
  if (sigs.length === 0 && !hasVectorIndex) {
    return { variants: [], scannedFiles: 0 };
  }

  const existingCoords = new Set(
    options.confirmedFindings.map((f) => `${toPosixPath(f.file)}:${f.line_start}`)
  );
  const maxVariants = options.maxVariants ?? 40;
  const variants: ReviewFinding[] = [];
  let scannedFiles = 0;

  for (const rel of options.files) {
    if (variants.length >= maxVariants) break;
    const posix = toPosixPath(rel);
    if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
    const ext = path.posix.extname(posix).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.sql', '.py', '.go'].includes(ext)) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 350_000) continue;
      content = await fs.readFile(abs, 'utf8');
      scannedFiles++;
    } catch {
      continue;
    }

    for (const sig of sigs) {
      if (variants.length >= maxVariants) break;
      sig.tokenPattern.lastIndex = 0;
      for (const m of content.matchAll(sig.tokenPattern)) {
        const idx = m.index ?? 0;
        if (sig.guardCheck) {
          const win = content.slice(idx, Math.min(content.length, idx + 1200));
          if (!sig.guardCheck(m[0] ?? '', win)) continue;
        }
        const line = lineNumberAt(content, idx);
        const coord = `${posix}:${line}`;
        if (existingCoords.has(coord)) continue;
        existingCoords.add(coord);

        const blast = options.blastLookup?.(posix);
        const src = sig.sourceFinding;
        variants.push({
          id: `var-${crypto.createHash('sha1').update(`${sig.label}:${coord}`).digest('hex').slice(0, 10)}`,
          severity: src.severity,
          tier: mapSeverityToTier(src.severity),
          confidence: 0.83,
          category: src.category,
          title: `Variant Clone Detected — matches ${src.rule_id || src.id} (${src.file}:${src.line_start})`,
          body: `Structural pattern \`${sig.label}\` matches confirmed ${src.severity} issue \`${src.title}\` in \`${src.file}:${src.line_start}\`. Fix both sibling occurrences consistently.`,
          file: posix,
          line_start: line,
          line_end: line,
          source: 'ast',
          rule_id: `CP-VARIANT-${src.rule_id || 'CLONE'}`,
          cwe: src.cwe,
          blast_radius: {
            risk_score: Math.max(60, blast?.riskScore ?? 60),
            direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
            affected_tests: blast?.affectedTests ?? [],
            impacted_files: Array.from(new Set([src.file, ...(blast?.dependents ?? [])]))
          },
          recommendation: `Apply the same remediation used for ${src.file}:${src.line_start}: ${src.recommendation}`,
          evidence: maskSecrets((m[0] ?? '').trim().slice(0, 200)),
          status: 'open'
        });
        break;
      }
    }
  }

  // Semantic Vector Clone sweep across indexed AST/function chunks (`sqlite-vec` KNN)
  if (options.db && options.repoId && variants.length < maxVariants) {
    const highImpact = options.confirmedFindings
      .filter((f) => f.severity === 'critical' || f.severity === 'high')
      .slice(0, 6);
    for (const src of highImpact) {
      if (variants.length >= maxVariants) break;
      const queryText = [src.title, src.symbol || '', src.evidence || '', src.category].filter(Boolean).join('\n');
      if (!queryText.trim()) continue;
      try {
        const hits = options.db.searchSimilarCodeChunks(
          options.repoId,
          computeDeterministicEmbedding(queryText),
          8
        );
        for (const hit of hits) {
          if (variants.length >= maxVariants) break;
          if (hit.similarity < 0.86) continue;
          const posix = toPosixPath(hit.file);
          if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
          const coord = `${posix}:${hit.lineStart}`;
          if (existingCoords.has(coord) || posix === toPosixPath(src.file)) continue;
          existingCoords.add(coord);
          const blast = options.blastLookup?.(posix);
          variants.push({
            id: `var-vec-${crypto.createHash('sha1').update(`${src.id}:${coord}`).digest('hex').slice(0, 10)}`,
            severity: src.severity,
            tier: mapSeverityToTier(src.severity),
            confidence: Number(Math.min(0.89, Math.max(0.72, hit.similarity)).toFixed(2)),
            category: src.category,
            title: `Variant Clone Detected (Semantic KNN) — matches ${src.rule_id || src.id} (${src.file}:${src.line_start})`,
            body: `Semantic vector similarity (${Math.round(hit.similarity * 100)}% via ${hit.backend}) matched \`${hit.symbol || posix}\` to confirmed ${src.severity} issue \`${src.title}\` in \`${src.file}:${src.line_start}\`.`,
            file: posix,
            line_start: hit.lineStart,
            line_end: hit.lineEnd,
            symbol: hit.symbol || undefined,
            source: 'ast',
            rule_id: `CP-VARIANT-VEC-${src.rule_id || 'CLONE'}`,
            cwe: src.cwe,
            blast_radius: {
              risk_score: Math.max(58, blast?.riskScore ?? 58),
              direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
              affected_tests: blast?.affectedTests ?? [],
              impacted_files: Array.from(new Set([src.file, ...(blast?.dependents ?? [])]))
            },
            recommendation: `Verify and apply the same remediation used for ${src.file}:${src.line_start}: ${src.recommendation}`,
            evidence: maskSecrets(hit.preview.slice(0, 200)),
            status: 'open'
          });
        }
      } catch {
        // Non-fatal if chunk table has no entries
      }
    }
  }

  return { variants, scannedFiles };
}
