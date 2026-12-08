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
import { verifyNumericBoundGuard } from './smt-proof-verifier.js';

export interface LogicRaceIdorOptions {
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

function makeFinding(
  ruleId: string,
  severity: FindingSeverity,
  category: FindingCategory,
  file: string,
  line: number,
  title: string,
  body: string,
  recommendation: string,
  cwe: string,
  evidence?: string,
  blast?: BlastRadiusQueryResult
): ReviewFinding {
  const posix = toPosixPath(file);
  return {
    id: `biz-${crypto.createHash('sha1').update(`${ruleId}:${posix}:${line}:${title}`).digest('hex').slice(0, 10)}`,
    severity,
    tier: mapSeverityToTier(severity),
    confidence: 0.87,
    category,
    title: `[${ruleId}] ${title}`,
    body,
    file: posix,
    line_start: Math.max(1, line),
    line_end: Math.max(1, line),
    source: 'sast',
    rule_id: ruleId,
    cwe,
    compliance_tags: ['OWASP-API1', 'OWASP-A04'],
    blast_radius: {
      risk_score: blast?.riskScore ?? (severity === 'critical' ? 84 : 66),
      direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
      affected_tests: blast?.affectedTests ?? [],
      impacted_files: blast?.dependents ?? []
    },
    recommendation,
    ...(evidence ? { evidence: maskSecrets(evidence.trim().slice(0, 220)) } : {}),
    status: 'open'
  };
}

/**
 * Deterministic Business Logic, Concurrency/TOCTOU, IDOR/BOLA & Financial Precision Scanner.
 */
export async function runLogicRaceIdorScanner(options: LogicRaceIdorOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const findings: ReviewFinding[] = [];
  const seen = new Set<string>();

  const pushUnique = (f: ReviewFinding) => {
    const k = `${f.rule_id}:${f.file}:${f.line_start}`;
    if (!seen.has(k)) {
      seen.add(k);
      findings.push(f);
    }
  };

  for (const rel of options.files) {
    const posix = toPosixPath(rel);
    if (
      /(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.|\.d\.ts$)/i.test(posix) ||
      /(?:audit\/(?:logic-race-idor-scanner|extended-detectors|universal-domain-scanners|taint-tracker|llm-security-scanner|sql-rls-auditor)|sast\/(?:ast-queries|builtin-rules))\.ts$/i.test(posix)
    ) {
      continue;
    }
    const ext = path.posix.extname(posix).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.py', '.go'].includes(ext)) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 350_000) continue;
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const blast = options.blastLookup?.(posix);

    // 1. CP-RACE-TOCTOU: Check-then-act on balance/stock/quota/credits without DB atomic lock or compare-and-set
    const toctouRe = /\b(?:await\s+[^\n;]*(?:select|findUnique|findFirst|findOne|getBalance|getStock)[\s\S]{0,280}?if\s*\([^)]*(?:balance|stock|credits|quota|remaining|limit)[^)]*\)[\s\S]{0,360}?\.(?:update|save|write)\s*\()/gi;
    for (const m of content.matchAll(toctouRe)) {
      const snippet = m[0] ?? '';
      if (!/FOR\s+UPDATE|\$transaction|atomic|increment|decrement|CAS|version/i.test(snippet)) {
        pushUnique(
          makeFinding(
            'CP-RACE-TOCTOU',
            'critical',
            'concurrency',
            posix,
            lineNumberAt(content, m.index ?? 0),
            'Check-then-act balance/quota update vulnerable to TOCTOU race condition',
            'Code reads current balance/quota/inventory, checks a threshold in memory, and executes a non-atomic `.update()` afterwards. Concurrent requests can double-spend or overdraft.',
            'Use an atomic conditional SQL update (`WHERE balance >= amount`) inside a transaction or `SELECT ... FOR UPDATE`.',
            'CWE-362',
            snippet.slice(0, 200),
            blast
          )
        );
      }
    }

    // 2. CP-AUTH-IDOR: Route handler reads `params.id` / `query.id` into DB `.eq('id', ...)` / `findById` without owner scope
    const idorRe = /(?:(?:req\.params\.id|params\.id|req\.query\.id|searchParams\.get\(['"]id['"]\))[\s\S]{0,260}?(?:findById|findUnique|findFirst|\.eq\s*\(\s*['"]id['"])|(?:findById|findUnique|findFirst|\.eq\s*\(\s*['"]id['"]\s*,)\s*[^;]{0,60}(?:req\.params\.id|params\.id|req\.query\.id|searchParams\.get\(['"]id['"]\)))[\s\S]{0,220}?(?:res\.(?:json|send)|Response\.json|return\b|\.(?:update|delete)\s*\()/gi;
    for (const m of content.matchAll(idorRe)) {
      const block = m[0] ?? '';
      const surround = content.slice(Math.max(0, (m.index ?? 0) - 180), (m.index ?? 0) + block.length + 180);
      if (!/(?:userId|user_id|ownerId|owner_id|tenantId|tenant_id|orgId|org_id|auth\.uid|req\.user)/i.test(surround)) {
        pushUnique(
          makeFinding(
            'CP-AUTH-IDOR',
            'high',
            'auth',
            posix,
            lineNumberAt(content, m.index ?? 0),
            'Direct object reference (`id`) queried without caller ownership or tenant scope (IDOR/BOLA)',
            'Record ID from request params/query is passed directly into a DB lookup/mutation without constraining `owner_id`, `user_id`, or `tenant_id`.',
            'Include `.eq("user_id", currentUserId)` / tenant ownership check or verify `record.ownerId === currentUser.id` before returning or mutating.',
            'CWE-639',
            block.slice(0, 200),
            blast
          )
        );
      }
    }

    // 3. CP-FIN-NEGATIVE: Unbounded quantity/amount/price parsed from request body without positive finite validation
    // Uses Tree-sitter/source guard extraction + Z3 SMT formal proof to eliminate false positives on guarded flows.
    const finInputRe = /(?:const\s*\{\s*[^}]*\b(amount|quantity|qty|price|discount)\b[^}]*\}\s*=\s*(?:req\.body|body|await\s+req(?:uest)?\.json\(\))|(?:Number|parseFloat|parseInt)\s*\([^)]*(?:amount|quantity|qty|price)[^)]*\))/gi;
    for (const m of content.matchAll(finInputRe)) {
      const idx = m.index ?? 0;
      const tail = content.slice(idx, idx + 420);
      const codeWindow = content.slice(Math.max(0, idx - 180), Math.min(content.length, idx + 520));
      const varName = m[1] || 'amount';
      const hasBound = new RegExp(`(?:<=\\s*0|<\\s*1|Math\\.max\\s*\\(|isFinite\\(|positive\\(|\\.min\\(\\s*1|Number\\.isInteger)`).test(tail);
      if (!hasBound && /\b(?:charge|pay|checkout|order|refund|transfer|invoice|credit|debit)\b/i.test(content)) {
        const smt = await verifyNumericBoundGuard({
          variable: varName,
          codeWindow,
          hazard: 'non_positive'
        });
        if (smt.status === 'safe_unsat') {
          continue;
        }
        const cxText =
          smt.status === 'vulnerable_sat' && smt.counterexample
            ? ` | Z3 SMT Proof: ${Object.entries(smt.counterexample).map(([k, v]) => `${k}=${v}`).join(', ')} reaches sink (${smt.goal})`
            : '';
        const finding = makeFinding(
          'CP-FIN-NEGATIVE',
          'high',
          'finance',
          posix,
          lineNumberAt(content, idx),
          `Financial parameter "${varName}" lacks positive finite bounds validation`,
          `Monetary or quantity input \`${varName}\` is accepted in a payment/billing module without verifying \`Number.isFinite(...) && ${varName} > 0\`. Negative or fractional values can trigger inverse credits.`,
          `Validate \`Number.isFinite(val) && val > 0\` (and use integer minor units / cents or fixed-decimal math).`,
          'CWE-840',
          `${m[0]}${cxText}`,
          blast
        );
        if (smt.status === 'vulnerable_sat') {
          finding.confidence = Math.max(finding.confidence, 0.95);
          finding.corroborated_by = ['z3-smt', 'logic-scanner'];
        }
        pushUnique(finding);
      }
    }

    // 4. CP-FIN-FLOAT: IEEE-754 float math on currency fields
    const floatMoneyRe = /\b(?:price|amount|total|subtotal|tax|fee)\s*(?:\*|\+|-)[^;\n]*\b(?:0\.\d+|\.\d{2})\b/gi;
    for (const m of content.matchAll(floatMoneyRe)) {
      const idx = m.index ?? 0;
      const lineStr = content.slice(Math.max(0, idx - 60), idx + 120);
      if (!/Math\.round|toFixed|Decimal|BigInt|cents/i.test(lineStr) && /\b(?:stripe|invoice|payment|currency|checkout)\b/i.test(content)) {
        pushUnique(
          makeFinding(
            'CP-FIN-FLOAT',
            'medium',
            'finance',
            posix,
            lineNumberAt(content, idx),
            'Floating-point decimal arithmetic used on monetary calculation',
            'Using binary floating-point decimals in currency multiplication/addition introduces rounding drift (`0.1 + 0.2 !== 0.3`).',
            'Represent currency in integer minor units (cents) or use a fixed-decimal library (`Decimal.js`) before rounding.',
            'CWE-682',
            m[0],
            blast
          )
        );
        break;
      }
    }
  }

  return findings;
}
