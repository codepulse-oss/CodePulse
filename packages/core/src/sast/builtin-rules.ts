import type { FindingCategory, FindingSeverity, NormalizedDiagnostic } from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

interface BuiltinRule {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  extensions?: string[];
  pattern: RegExp;
  message: string;
  suggestion?: string;
  excludePattern?: RegExp;
}

const BUILTIN_SAST_RULES: BuiltinRule[] = [
  {
    id: 'CP-SEC-001',
    severity: 'critical',
    category: 'security',
    pattern: /(?:api[_-]?key|secret[_-]?key|private[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*['"`](?!<|\$\{|process\.env)[A-Za-z0-9_\-./+=]{16,}['"`]/i,
    excludePattern: /(?:example|placeholder|your[_-]|dummy|test[_-]?key|REDACTED)/i,
    message: 'Potential hardcoded secret or credential detected in source code.',
    suggestion: 'Move the credential to environment variables or a secret manager (e.g. process.env.*).'
  },
  {
    id: 'CP-SEC-002',
    severity: 'critical',
    category: 'security',
    pattern: /\b(AIza[0-9A-Za-z\-_]{30,}|sk-(?:proj-|ant-|or-v1-)?[0-9A-Za-z\-_]{20,}|gh[pousr]_[0-9A-Za-z]{20,}|AKIA[0-9A-Z]{16})\b/,
    excludePattern: /(?:example|placeholder|your[_-]|dummy|fake|sample|test|mock|REDACTED|000000|111111|xxxxxx|aaaaaa)/i,
    message: 'Exposed live API key or cloud token literal detected.',
    suggestion: 'Revoke this credential immediately and load it via environment variables.'
  },
  {
    id: 'CP-SQL-001',
    severity: 'critical',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.py', '.go'],
    pattern: /\.(?:query|execute|raw|unsafe)\s*\(\s*`[^`]*\$\{[^}]+\}[^`]*`/,
    message: 'Interpolated template literal passed directly to SQL query/execute method (SQL injection risk).',
    suggestion: 'Use parameterized placeholders ($1, ?, :param) instead of string interpolation.'
  },
  {
    id: 'CP-SQL-002',
    severity: 'critical',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
    pattern: /\.or\s*\(\s*`[^`]*\$\{[^}]+\}[^`]*`\s*\)/,
    message: 'Interpolated template literal inside PostgREST/Supabase .or() filter (filter injection risk).',
    suggestion: 'Sanitize/whitelist filter inputs or use structured query builder filters (.eq, .in) / parameterized RPC.'
  },
  {
    id: 'CP-XSS-001',
    severity: 'high',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.html'],
    pattern: /(dangerouslySetInnerHTML\s*=\s*\{\s*\{\s*__html\s*:|\.innerHTML\s*=|(?<![.$\w])\beval\s*\(|new\s+Function\s*\()/,
    excludePattern: /(?:\.innerHTML\s*=\s*(?:['"`]\s*['"`]|['"][^$]*['"]|[^;\n]*(?:escapeHtml|DOMPurify\.sanitize|iconSvg)\s*\()|pattern\s*:\s*['"][^'"]*\.innerHTML|m\.eval\()/,
    message: 'Dangerous DOM/code sink (dangerouslySetInnerHTML / innerHTML / eval / new Function) may allow XSS or RCE.',
    suggestion: 'Render via safe text nodes/JSX or sanitize HTML strictly with DOMPurify before injection.'
  },
  {
    id: 'CP-AUTH-001',
    severity: 'critical',
    category: 'auth',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.py', '.go'],
    pattern: /(?:verifySignature|verifyJwt|isAuthorized|checkPermission|authenticate)\s*[^{]*\{[^}]*return\s+true\b|rejectUnauthorized\s*:\s*false|jwt\.decode\(/,
    message: 'Weak or fail-open authentication/TLS check (hardcoded true, disabled TLS verification, or unverified jwt.decode).',
    suggestion: 'Always verify cryptographic signatures/certificates and fail closed on missing or invalid credentials.'
  },
  {
    id: 'CP-FIN-001',
    severity: 'high',
    category: 'finance',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.py'],
    pattern: /(?:amount|price|total|balance|subtotal|fee|tax|discount|payout|charge|invoice|salary|refund)\s*[\+\-\*\/]?=\s*[^;\n]*\b(?:parseFloat|Number)\s*\(|(?:parseFloat|Number)\s*\([^)]*(?:amount|price|total|balance|fee|tax|payout|invoice)[^)]*\)\s*[\*\/+\-]|\b(?:amount|price|balance|subtotal|fee|payout|refund)\s*\*\s*0\.\d+/i,
    excludePattern: /(?:Math\.round|Decimal|BigNumber|cents|Cents|toFixed|Intl\.NumberFormat|ratio|opacity|ms\b|px\b)/i,
    message: 'Floating-point arithmetic on financial/currency values can cause precision drift and penny mismatches.',
    suggestion: 'Store and compute monetary values in integer minor units (cents) or use an arbitrary-precision Decimal library.'
  },
  {
    id: 'CP-CONC-001',
    severity: 'high',
    category: 'concurrency',
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
    pattern: /\b(?:balance|credits|quota|inventory|stock)\s*=\s*(?:balance|credits|quota|inventory|stock)\s*[\+\-]|(?:global|shared|module)[A-Za-z0-9_]*\s*(?:\+\+|--|[\+\-]=)/,
    excludePattern: /(?:for\s*\(|while\s*\(|^\s*(?:const|let)\s+count\b)/,
    message: 'Potential non-atomic read-modify-write or shared mutable state across async operations.',
    suggestion: 'Use atomic DB transactions/locks (`SELECT ... FOR UPDATE`, atomic increment) or request-scoped state.'
  },
  {
    id: 'CP-NPE-001',
    severity: 'medium',
    category: 'null-safety',
    extensions: ['.ts', '.tsx'],
    pattern: /(?:req\.body|req\.params|req\.query|JSON\.parse\([^)]+\))[A-Za-z0-9_.\[\]]*!\./,
    message: 'Non-null assertion (!) applied directly to untrusted request/JSON data risks runtime TypeError.',
    suggestion: 'Validate external payloads with Zod or explicit null/undefined guards before property access.'
  },
  {
    id: 'CP-CMD-001',
    severity: 'high',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.py'],
    pattern: /(?:execSync|exec)\s*\(\s*`[^`]*\$\{[^}]+\}[^`]*`|subprocess\.(?:run|Popen)\s*\([^)]*shell\s*=\s*True/,
    message: 'Shell command constructed with string interpolation or shell=True (command injection risk).',
    suggestion: 'Pass command and arguments as an array via execFile/spawn/cross-spawn with shell disabled.'
  },
  {
    id: 'CP-SSRF-001',
    severity: 'high',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
    pattern: /\b(?:fetch|axios\.(?:get|post|put|request))\s*\(\s*(?:req\.(?:query|body|params)\.[A-Za-z0-9_.]+|`\$\{req\.(?:query|body|params)\.[^}]+\}[^`]*`)/,
    excludePattern: /(?:new\s+URL|allowlist|whitelist|safeResolveUrl|assertAllowedHost)/i,
    message: 'User-controlled request parameter passed directly to outbound HTTP request (SSRF risk).',
    suggestion: 'Validate target hostname/protocol against an explicit allowlist and block private/loopback IP ranges.'
  },
  {
    id: 'CP-PATH-001',
    severity: 'high',
    category: 'security',
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
    pattern: /\bfs\.(?:readFile|readFileSync|writeFile|writeFileSync|rm|unlink)\s*\(\s*path\.join\([^)]*(?:req\.(?:query|body|params)|request\.(?:query|body|params))/,
    excludePattern: /safeResolveInside|resolveContainedPath/,
    message: 'Unsanitized request parameter joined directly into filesystem path (path traversal risk).',
    suggestion: 'Resolve and enforce root containment with `safeResolveInside(rootDir, userPath)` before file I/O.'
  }
];

/**
 * Scan source text with CodePulse's built-in deterministic multi-language SAST & secret rules.
 */
export function runBuiltinSastOnContent(
  filePath: string,
  content: string
): NormalizedDiagnostic[] {
  const posixPath = toPosixPath(filePath);
  if (/(?:^|\/)(?:sast\/(?:builtin-rules|secret-registry|ast-queries)|audit\/(?:extended-detectors|variant-hunter))\.ts$/i.test(posixPath)) {
    return [];
  }
  const dotIdx = posixPath.lastIndexOf('.');
  const ext = dotIdx >= 0 ? posixPath.slice(dotIdx).toLowerCase() : '';
  const isTestFile = /(?:^|\/)(?:__tests__|tests?|spec|benchmarks?|fixtures?|e2e)\/|(?:\.test\.|\.spec\.|_test\.)/i.test(posixPath);
  const lines = content.split(/\r?\n/);
  const diagnostics: NormalizedDiagnostic[] = [];
  let inBlockComment = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx] ?? '';
    const trimmed = line.trim();
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    // Skip quoted code snippet strings (e.g. demo generators or fixture writers like `'return db.query(...)'`)
    if (/^(?:['"])/.test(trimmed) && !/=\s*['"]/.test(trimmed)) {
      continue;
    }

    for (const rule of BUILTIN_SAST_RULES) {
      if (rule.extensions && !rule.extensions.includes(ext)) continue;
      // Avoid flagging deliberate mock secrets or fixtures inside tests/benchmarks
      if (isTestFile) continue;
      if (!rule.pattern.test(line)) continue;
      if (rule.excludePattern && rule.excludePattern.test(line)) continue;

      diagnostics.push({
        ruleId: rule.id,
        tool: 'codepulse-sast',
        severity: rule.severity,
        category: rule.category,
        file: posixPath,
        lineStart: idx + 1,
        lineEnd: idx + 1,
        message: rule.message,
        suggestion: rule.suggestion,
        snippet: maskSecrets(trimmed.slice(0, 200))
      });
    }
  }

  return diagnostics;
}
