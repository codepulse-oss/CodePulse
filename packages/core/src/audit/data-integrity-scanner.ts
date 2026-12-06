import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  mapSeverityToTier,
  type BlastRadiusQueryResult,
  type FindingCategory,
  type FindingSeverity,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface DataIntegrityScanOptions {
  repoPath: string;
  files: string[];
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
}

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function buildIntegrityFinding(
  ruleId: string,
  severity: FindingSeverity,
  category: FindingCategory,
  file: string,
  lineStart: number,
  title: string,
  body: string,
  recommendation: string,
  cwe: string,
  evidence?: string,
  blast?: BlastRadiusQueryResult
): ReviewFinding {
  const posix = toPosixPath(file);
  return {
    id: `di-${crypto.createHash('sha1').update(`${ruleId}:${posix}:${lineStart}:${title}`).digest('hex').slice(0, 10)}`,
    severity,
    tier: mapSeverityToTier(severity),
    confidence: 0.89,
    category,
    title: `[${ruleId}] ${title}`,
    body,
    file: posix,
    line_start: Math.max(1, lineStart),
    line_end: Math.max(1, lineStart),
    source: 'sast',
    rule_id: ruleId,
    cwe,
    blast_radius: {
      risk_score: blast?.riskScore ?? (severity === 'critical' ? 84 : 62),
      direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
      affected_tests: blast?.affectedTests ?? [],
      impacted_files: blast?.dependents ?? []
    },
    recommendation,
    ...(evidence ? { evidence: maskSecrets(evidence.trim().slice(0, 240)) } : {}),
    status: 'open'
  };
}

/**
 * Deterministic Data-Integrity, SDK Contract, Cache Poisoning & Payment Logic Scanner:
 * catches swallowed `{ error }` SDK returns, empty Zod `z.object({})` routes,
 * partial-list cache poisoning, `.limit(N)` aggregation truncation, and payment/owner logic bugs.
 */
export async function runDataIntegrityScanner(options: DataIntegrityScanOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const findings: ReviewFinding[] = [];
  const seen = new Set<string>();

  const add = (f: ReviewFinding) => {
    const k = `${f.rule_id}:${f.file}:${f.line_start}`;
    if (!seen.has(k)) {
      seen.add(k);
      findings.push(f);
    }
  };

  for (const rel of options.files) {
    const posix = toPosixPath(rel);
    if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
    const ext = path.posix.extname(posix).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts'].includes(ext)) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 400_000) continue;
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const blast = options.blastLookup?.(posix);

    // 1. Swallowed `{ error }` return values (e.g., Supabase / SDK responses)
    const swallowedErrRe = /const\s*\{\s*(?:data|result)\s*,\s*error(?:\s*:\s*([A-Za-z_][A-Za-z0-9_]*))?\s*\}\s*=\s*await\s+[^\n;]+;/g;
    for (const m of content.matchAll(swallowedErrRe)) {
      const errVar = m[1] || 'error';
      const idx = m.index ?? 0;
      const tail = content.slice(idx + m[0].length, idx + m[0].length + 420);
      const checksErr = new RegExp(`\\b(?:if\\s*\\([^)]*${errVar}|throw\\s+${errVar}|${errVar}\\s*&&|${errVar}\\?\\.|console\\.error\\(${errVar})`).test(tail);
      if (!checksErr) {
        add(
          buildIntegrityFinding(
            'CP-REL-SWALLOW-ERR',
            'high',
            'reliability',
            posix,
            lineNumberAt(content, idx),
            `Destructured SDK \`${errVar}\` value is never checked or propagated`,
            `\`${m[0].trim()}\` captures \`${errVar}\` from an async SDK/DB operation, yet subsequent code ignores it cleanly, hiding failed queries or silent null dereferences.`,
            `Check \`if (${errVar}) throw ${errVar};\` or return a typed error immediately after the awaited call.`,
            'CWE-252',
            m[0],
            blast
          )
        );
      }
    }

    // 2. CP-API-ZOD-EMPTY: Empty `z.object({})` on mutating endpoints
    const emptyZodRe = /\bz\.object\s*\(\s*\{\s*\}\s*\)/g;
    for (const m of content.matchAll(emptyZodRe)) {
      const idx = m.index ?? 0;
      const ctx = content.slice(Math.max(0, idx - 220), idx + 220);
      if (/\b(?:post|put|patch|delete|app\.|router\.|fastify\.|schema|body|payload)/i.test(ctx)) {
        add(
          buildIntegrityFinding(
            'CP-API-ZOD-EMPTY',
            'medium',
            'security',
            posix,
            lineNumberAt(content, idx),
            'Empty Zod `z.object({})` schema leaves mutating route payload unvalidated',
            'Using `z.object({})` on an API schema strips or ignores request fields instead of validating explicit allowed properties and constraints.',
            'Declare strict field types, bounds, and `.strict()` inside `z.object({ ... })`.',
            'CWE-20',
            m[0],
            blast
          )
        );
      }
    }

    // 3. CP-PERF-PARTIAL-CACHE: Cache poisoning by storing partial/truncated list inside global/shared cache
    const partialCacheRe = /(?:cache|redis|lru|kv|memoryCache)\.(?:set|put)\s*\([^\n;]*(?:\.slice\s*\(|\.limit\s*\(|pageSize|perPage|top\d+)/gi;
    for (const m of content.matchAll(partialCacheRe)) {
      const idx = m.index ?? 0;
      const snippet = m[0] ?? '';
      if (!/limit|page|offset|slice/i.test(snippet.split(',')[0] ?? '')) {
        add(
          buildIntegrityFinding(
            'CP-PERF-PARTIAL-CACHE',
            'high',
            'logic',
            posix,
            lineNumberAt(content, idx),
            'Partial or paginated result written into un-keyed shared cache (cache poisoning)',
            'A truncated/sliced or paginated subset is stored into cache under a generic key without encoding limit/page dimensions in the cache key, poisoning subsequent full-list readers.',
            'Include explicit limit/offset/filter hash dimensions in the cache key or cache only canonical un-sliced results.',
            'CWE-345',
            snippet,
            blast
          )
        );
      }
    }

    // 4. CP-DATA-AGG-LIMIT: `.limit(N)` combined with aggregation (`.reduce` / `total` / `sum` / `count`)
    const limitAggRe = /\.limit\s*\(\s*(\d+)\s*\)[\s\S]{0,420}?(?:\.reduce\s*\(|sum\s*\+=|\btotal[A-Z_a-z]*\s*\+?=)/gi;
    for (const m of content.matchAll(limitAggRe)) {
      add(
        buildIntegrityFinding(
          'CP-DATA-AGG-LIMIT',
          'high',
          'finance',
          posix,
          lineNumberAt(content, m.index ?? 0),
          `Client-side aggregation runs over query truncated by \`.limit(${m[1]})\``,
          `Rows are fetched with \`.limit(${m[1]})\` and then summed/aggregated in application code. Whenever row count exceeds ${m[1]}, financial or analytics totals silently undercount.`,
          'Compute totals/sums using database SQL aggregate queries (`SUM(...)`, `COUNT(*)`) or keyset pagination across all pages.',
          'CWE-682',
          m[0].slice(0, 200),
          blast
        )
      );
    }

    // 5. CP-LOGIC-INTEGRITY-001: Cross-table payment/order ref reuse without entity/type scope
    const payRefRe = /(?:\.eq\s*\(\s*['"](?:payment_reference|tx_ref|transaction_ref|checkout_id)['"]|\{\s*(?:payment_reference|tx_ref|transaction_ref)\s*\})/g;
    const payRefMatches = Array.from(content.matchAll(payRefRe));
    if (payRefMatches.length >= 2) {
      const snippetWindow = content.slice(
        payRefMatches[0]!.index ?? 0,
        Math.min(content.length, (payRefMatches[payRefMatches.length - 1]!.index ?? 0) + 180)
      );
      const distinctTables = Array.from(snippetWindow.matchAll(/\.from\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)/g)).map((x) => x[1]);
      if (new Set(distinctTables).size >= 2 && !/\b(?:entity_type|resource_type|order_type|table_scope)\b/i.test(snippetWindow)) {
        add(
          buildIntegrityFinding(
            'CP-LOGIC-INTEGRITY-001',
            'high',
            'finance',
            posix,
            lineNumberAt(content, payRefMatches[0]!.index ?? 0),
            'Payment reference reused across multiple tables without entity-type discriminator',
            `The same \`payment_reference\` lookup spans distinct tables (${Array.from(new Set(distinctTables)).join(', ')}) without validating resource/order type or uniqueness across domains, risking cross-entity payment replay.`,
            'Scope payment verification by `(payment_reference, order_type, entity_id)` and enforce one-time atomic consumption.',
            'CWE-841',
            payRefMatches[0]![0],
            blast
          )
        );
      }
    }

    // 6. CP-LOGIC-INTEGRITY-002: Stale read after conditional `skipped` RPC / mutation status
    const skippedRe = /(?:status|outcome|result)\s*={2,3}\s*['"]skipped['"][\s\S]{0,360}?\.(?:select|findUnique|findFirst|get)\s*\(/gi;
    for (const m of content.matchAll(skippedRe)) {
      add(
        buildIntegrityFinding(
          'CP-LOGIC-INTEGRITY-002',
          'medium',
          'logic',
          posix,
          lineNumberAt(content, m.index ?? 0),
          'Potential stale read after RPC/idempotency path returned `skipped`',
          'Subsequent code queries state after a `skipped` branch without guaranteeing the earlier writer committed inside the same snapshot/isolation boundary.',
          'Return canonical committed row state directly from the idempotent RPC instead of issuing a follow-up read after `skipped`.',
          'CWE-362',
          m[0].slice(0, 180),
          blast
        )
      );
    }

    // 7. CP-LOGIC-INTEGRITY-003: Misplaced buyer/owner authorization check AFTER state mutation
    const mutateThenOwnerRe = /\.(?:update|delete|insert|save|decrement|increment)\s*\([\s\S]{0,380}?\bif\s*\([^)]*(?:userId|buyerId|ownerId|tenantId)\s*!==/g;
    for (const m of content.matchAll(mutateThenOwnerRe)) {
      add(
        buildIntegrityFinding(
          'CP-LOGIC-INTEGRITY-003',
          'critical',
          'auth',
          posix,
          lineNumberAt(content, m.index ?? 0),
          'Ownership/buyer authorization check appears AFTER a persistent state mutation',
          'Database write executes before comparing `ownerId`/`buyerId`/`userId` against the authenticated actor, leaving persisted state already altered even if a 403 error is thrown afterward.',
          'Verify caller ownership/authorization BEFORE executing any database write or include `.eq("owner_id", actorId)` atomically in the write predicate.',
          'CWE-862',
          m[0].slice(0, 200),
          blast
        )
      );
    }
  }

  return findings;
}
