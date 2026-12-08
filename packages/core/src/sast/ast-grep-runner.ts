import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import type { FindingCategory, FindingSeverity, NormalizedDiagnostic } from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

export interface AstGrepRule {
  id: string;
  language: string;
  severity: FindingSeverity;
  category: FindingCategory;
  cwe?: string;
  pattern: string;
  fix?: string;
  message: string;
  suggestion?: string;
}

interface AstGrepModule {
  Lang: Record<string, unknown>;
  parse: (lang: unknown, src: string) => {
    root: () => {
      findAll: (pattern: string) => Array<{
        text: () => string;
        range: () => { start: { line: number; column: number }; end: { line: number; column: number } };
        getMatch: (name: string) => { text: () => string } | null;
        getMultipleMatches: (name: string) => Array<{ text: () => string }>;
        replace: (text: string) => { start: number; end: number; insertedText: string };
      }>;
    };
  };
}

let cachedAstGrep: AstGrepModule | null | undefined;

async function getAstGrep(): Promise<AstGrepModule | null> {
  if (cachedAstGrep !== undefined) return cachedAstGrep;
  try {
    const mod = (await import('@ast-grep/napi')) as unknown as AstGrepModule;
    cachedAstGrep = mod && typeof mod.parse === 'function' ? mod : null;
  } catch {
    cachedAstGrep = null;
  }
  return cachedAstGrep;
}

function mapExtToAstGrepLang(ext: string, mod: AstGrepModule): { key: string; lang: unknown } | null {
  const L = mod.Lang as Record<string, unknown>;
  switch (ext.toLowerCase()) {
    case '.ts':
    case '.mts':
    case '.cts':
      return L.TypeScript ? { key: 'typescript', lang: L.TypeScript } : null;
    case '.tsx':
      return L.Tsx ? { key: 'tsx', lang: L.Tsx } : null;
    case '.js':
    case '.mjs':
    case '.cjs':
    case '.jsx':
      return L.JavaScript ? { key: 'javascript', lang: L.JavaScript } : null;
    case '.html':
    case '.htm':
      return L.Html ? { key: 'html', lang: L.Html } : null;
    case '.css':
      return L.Css ? { key: 'css', lang: L.Css } : null;
    default:
      return null;
  }
}

const BUILTIN_AST_GREP_RULES: AstGrepRule[] = [
  {
    id: 'CP-SG-001',
    language: 'typescript',
    severity: 'high',
    category: 'security',
    cwe: 'CWE-95',
    pattern: 'eval($CODE)',
    message: 'Dynamic code execution via `eval(...)` detected by ast-grep structural match.',
    suggestion: 'Avoid `eval()`. Use structured JSON parsing or an explicit allowlisted dispatch map.'
  },
  {
    id: 'CP-SG-002',
    language: 'typescript',
    severity: 'high',
    category: 'security',
    cwe: 'CWE-79',
    pattern: '$EL.innerHTML = $HTML',
    fix: '$EL.textContent = $HTML',
    message: 'Unescaped `.innerHTML` assignment detected by ast-grep structural match.',
    suggestion: 'Use `.textContent` for plain text or sanitize strictly with DOMPurify before rendering HTML.'
  },
  {
    id: 'CP-SG-003',
    language: 'typescript',
    severity: 'medium',
    category: 'logic',
    cwe: 'CWE-117',
    pattern: 'new RegExp($PATTERN)',
    message: 'Dynamic `new RegExp(...)` construction can cause ReDoS or runtime SyntaxError if passed untrusted input.',
    suggestion: 'Escape metacharacters or pre-compile static RegExp literals outside request handlers.'
  },
  {
    id: 'CP-SG-004',
    language: 'typescript',
    severity: 'medium',
    category: 'logic',
    pattern: 'JSON.parse(JSON.stringify($OBJ))',
    fix: 'structuredClone($OBJ)',
    message: 'Deep-clone via `JSON.parse(JSON.stringify(...))` drops Dates, Maps, Sets, and undefined values.',
    suggestion: 'Replace with native `structuredClone(...)` (Node >= 17 / modern browsers).'
  }
];

function applyMetaVarFix(
  fixTemplate: string,
  node: { getMatch: (name: string) => { text: () => string } | null }
): string {
  return fixTemplate.replace(/\$([A-Z0-9_]+)/g, (_full, name: string) => {
    return node.getMatch(name)?.text() ?? `$${name}`;
  });
}

/**
 * Load user-defined structural search & autofix rules from `.codepulse/ast-rules/*.yml`.
 */
export async function loadAstGrepRules(repoPath: string): Promise<AstGrepRule[]> {
  const dir = path.join(repoPath, '.codepulse', 'ast-rules');
  const rules: AstGrepRule[] = [];
  let entries: string[] = [];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return rules;
  }

  for (const file of entries) {
    if (!/\.(ya?ml)$/i.test(file)) continue;
    try {
      const raw = await fs.readFile(path.join(dir, file), 'utf8');
      const parsed = YAML.parse(raw) as Partial<AstGrepRule> | Array<Partial<AstGrepRule>> | null;
      const items = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
      for (const item of items) {
        if (!item?.id || !item?.pattern) continue;
        rules.push({
          id: String(item.id),
          language: String(item.language || 'typescript').toLowerCase(),
          severity: (item.severity as FindingSeverity) || 'medium',
          category: (item.category as FindingCategory) || 'logic',
          ...(item.cwe ? { cwe: String(item.cwe) } : {}),
          pattern: String(item.pattern),
          ...(item.fix ? { fix: String(item.fix) } : {}),
          message: String(item.message || `ast-grep rule ${item.id} matched.`),
          ...(item.suggestion ? { suggestion: String(item.suggestion) } : {})
        });
      }
    } catch {
      // Skip malformed YAML rule
    }
  }
  return rules;
}

/**
 * Execute `@ast-grep/napi` structural pattern search & deterministic autofix rewrites.
 */
export async function runAstGrepRulesOnFile(
  filePath: string,
  content: string,
  customRules: AstGrepRule[] = []
): Promise<NormalizedDiagnostic[]> {
  const mod = await getAstGrep();
  if (!mod) return [];

  const posix = toPosixPath(filePath);
  if (
    /(?:^|\/)(?:__tests__|tests?|benchmarks?|fixtures?|e2e)\/|(?:\.test\.|\.spec\.)/i.test(posix) ||
    /(?:ast-grep-runner|builtin-rules|ast-queries|secret-registry|workspace-intelligence)\.ts$/i.test(posix)
  ) {
    return [];
  }
  const ext = path.posix.extname(posix).toLowerCase();
  const mapped = mapExtToAstGrepLang(ext, mod);
  if (!mapped) return [];

  const allRules = [...BUILTIN_AST_GREP_RULES, ...customRules].filter((r) => {
    const l = r.language.toLowerCase();
    if (l === mapped.key) return true;
    if (l === 'ts' || l === 'typescript') return mapped.key === 'typescript' || mapped.key === 'tsx';
    if (l === 'js' || l === 'javascript') return mapped.key === 'javascript';
    return false;
  });

  if (allRules.length === 0) return [];
  const diagnostics: NormalizedDiagnostic[] = [];

  try {
    const root = mod.parse(mapped.lang, content).root();
    for (const rule of allRules) {
      let matches: ReturnType<typeof root.findAll> = [];
      try {
        matches = root.findAll(rule.pattern);
      } catch {
        continue;
      }
      for (const match of matches) {
        const matchText = match.text();
        if (rule.id === 'CP-SG-002') {
          if (/=\s*(?:['"`]\s*['"`]|['"][^$]*['"]|\s*(?:escapeHtml|DOMPurify\.sanitize|iconSvg)\s*\()/.test(matchText)) {
            continue;
          }
          if (/\$\{/.test(matchText) && /(?:escapeHtml|iconSvg)\(/.test(matchText)) {
            continue;
          }
        }
        if (rule.id === 'CP-SG-003') {
          // Skip safe hardcoded literal RegExp or regex-escaped bounded internal identifiers
          if (
            /^new\s+RegExp\s*\(\s*['"][^'"]+['"]/.test(matchText) ||
            /\\$&|escapeRegExp|escaped\b|\bnew\s+RegExp\s*\(\s*`[^`]*\\\\b\$\{/.test(matchText)
          ) {
            continue;
          }
        }
        const range = match.range();
        const rewrite = rule.fix ? applyMetaVarFix(rule.fix, match) : undefined;
        diagnostics.push({
          ruleId: rule.id,
          tool: 'ast-grep',
          severity: rule.severity,
          category: rule.category,
          file: posix,
          lineStart: range.start.line + 1,
          lineEnd: range.end.line + 1,
          message: maskSecrets(rule.message),
          ...(rule.cwe ? { cwe: rule.cwe } : {}),
          suggestion: rewrite
            ? `Zero-token rewrite available:\n${rewrite}`
            : rule.suggestion
        });
      }
    }
  } catch {
    // Graceful skip on parse errors
  }

  return diagnostics;
}

/**
 * Apply deterministic zero-token `@ast-grep/napi` rewrite across a source string.
 */
export async function applyAstGrepFix(
  filePath: string,
  content: string,
  rule: Pick<AstGrepRule, 'pattern' | 'fix'>
): Promise<{ updatedContent: string; replacements: number }> {
  const mod = await getAstGrep();
  if (!mod || !rule.fix) return { updatedContent: content, replacements: 0 };

  const ext = path.posix.extname(toPosixPath(filePath)).toLowerCase();
  const mapped = mapExtToAstGrepLang(ext, mod);
  if (!mapped) return { updatedContent: content, replacements: 0 };

  const root = mod.parse(mapped.lang, content).root();
  const matches = root.findAll(rule.pattern);
  if (matches.length === 0) return { updatedContent: content, replacements: 0 };

  const edits = matches
    .map((m) => m.replace(applyMetaVarFix(rule.fix!, m)))
    .sort((a, b) => b.start - a.start);

  let updated = content;
  for (const edit of edits) {
    updated = `${updated.slice(0, edit.start)}${edit.insertedText}${updated.slice(edit.end)}`;
  }

  return { updatedContent: updated, replacements: edits.length };
}

export interface AstGrepPlaygroundMatch {
  file: string;
  line: number;
  matchedText: string;
  rewritePreview?: string;
}

/**
 * Interactive 0-token YAML/Pattern Playground tester against workspace source files.
 */
export async function testAstGrepPatternOnRepo(
  repoPath: string,
  options: { language: string; pattern: string; fix?: string; files?: string[] }
): Promise<{
  scannedFiles: number;
  matches: AstGrepPlaygroundMatch[];
  error?: string;
}> {
  const mod = await getAstGrep();
  if (!mod) return { scannedFiles: 0, matches: [], error: '@ast-grep/napi is unavailable in this environment.' };
  const pattern = String(options.pattern || '').trim();
  if (!pattern) return { scannedFiles: 0, matches: [], error: 'Pattern is required.' };

  let candidates = options.files ?? [];
  if (candidates.length === 0) {
    const walk = async (dir: string, relBase = '', depth = 0): Promise<string[]> => {
      if (depth > 4) return [];
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      const out: string[] = [];
      for (const ent of entries) {
        if (/^(?:node_modules|dist|build|\.git|\.codepulse|\.agents|\.next|coverage|\.venv|venv|target)$/i.test(ent.name)) continue;
        const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
        if (ent.isDirectory()) out.push(...(await walk(path.join(dir, ent.name), rel, depth + 1)));
        else if (/\.(?:ts|tsx|js|jsx|mjs|cjs|html|css)$/i.test(ent.name)) out.push(rel);
        if (out.length >= 5000) break;
      }
      return out;
    };
    candidates = await walk(repoPath);
  }

  const reqLang = String(options.language || 'typescript').toLowerCase();
  const matches: AstGrepPlaygroundMatch[] = [];
  let scannedFiles = 0;

  for (const rel of candidates) {
    const ext = path.posix.extname(toPosixPath(rel)).toLowerCase();
    const mapped = mapExtToAstGrepLang(ext, mod);
    if (!mapped) continue;
    const compat =
      mapped.key === reqLang ||
      ((reqLang === 'ts' || reqLang === 'typescript') && (mapped.key === 'typescript' || mapped.key === 'tsx')) ||
      ((reqLang === 'js' || reqLang === 'javascript') && mapped.key === 'javascript');
    if (!compat) continue;

    scannedFiles += 1;
    try {
      const content = await fs.readFile(path.join(repoPath, rel), 'utf8');
      const root = mod.parse(mapped.lang, content).root();
      const found = root.findAll(pattern);
      for (const m of found.slice(0, 10)) {
        matches.push({
          file: toPosixPath(rel),
          line: m.range().start.line + 1,
          matchedText: maskSecrets(m.text().slice(0, 220)),
          ...(options.fix ? { rewritePreview: maskSecrets(applyMetaVarFix(options.fix, m).slice(0, 220)) } : {})
        });
      }
    } catch (err) {
      return { scannedFiles, matches, error: `Invalid AST pattern for ${reqLang}: ${(err as Error).message}` };
    }
    if (matches.length >= 50) break;
  }

  return { scannedFiles, matches };
}
