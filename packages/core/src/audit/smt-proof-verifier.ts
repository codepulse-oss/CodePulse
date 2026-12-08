import type { ReviewFinding } from '../types/review.js';

export type SmtProofStatus = 'vulnerable_sat' | 'safe_unsat' | 'unknown';

export interface SmtProofResult {
  status: SmtProofStatus;
  variable: string;
  goal: string;
  counterexample?: Record<string, string | number | boolean>;
  expressionSummary: string;
  durationMs: number;
}

type Z3Module = typeof import('z3-solver');
type Z3InitializedApi = Awaited<ReturnType<Z3Module['init']>>;

let z3ApiPromise: Promise<Z3InitializedApi> | null = null;
let z3ApiResolved: Z3InitializedApi | null = null;
let z3ShutdownRequested = false;

function unrefIdleZ3Workers(api: Z3InitializedApi | null): void {
  if (!api) return;
  const pthread = (api.em as unknown as {
    PThread?: {
      unusedWorkers?: Array<{ unref?: () => void }>;
      runningWorkers?: Array<{ unref?: () => void }>;
    };
  }).PThread;
  if (!pthread) return;
  for (const w of pthread.unusedWorkers ?? []) {
    w?.unref?.();
  }
}

async function getZ3Api(): Promise<Z3InitializedApi> {
  if (z3ShutdownRequested) {
    throw new Error('Z3 SMT solver has been shut down');
  }
  if (!z3ApiPromise) {
    z3ApiPromise = (async () => {
      const mod = await import('z3-solver');
      const api = await mod.init();
      z3ApiResolved = api;
      return api;
    })();
  }
  return z3ApiPromise;
}

/**
 * Cleanly terminate Z3 WASM pthread workers (`killThreads(api.em)`) on shutdown/exit
 * so Node/Worker threads never hang waiting on Emscripten worker threads.
 */
export async function shutdownSmtSolver(): Promise<void> {
  if (!z3ApiPromise && !z3ApiResolved) return;
  z3ShutdownRequested = true;
  try {
    const api = z3ApiResolved ?? (await z3ApiPromise?.catch(() => null));
    if (api) {
      const mod = await import('z3-solver');
      await mod.killThreads(api.em);
    }
  } catch {
    // Ignore already-terminated pthreads during shutdown
  } finally {
    z3ApiPromise = null;
    z3ApiResolved = null;
  }
}

type ExprAst =
  | { kind: 'num'; value: number }
  | { kind: 'bool'; value: boolean }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: '!' | '-'; arg: ExprAst }
  | { kind: 'binary'; op: string; left: ExprAst; right: ExprAst };

interface Token {
  kind: 'num' | 'ident' | 'op' | 'lparen' | 'rparen';
  value: string;
}

function tokenizeGuardExpr(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')' });
      i++;
      continue;
    }
    const three = expr.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ kind: 'op', value: three === '===' ? '==' : '!=' });
      i += 3;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }
    if ('<>!+-*/%'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[0-9.]/.test(expr[end]!)) end++;
      tokens.push({ kind: 'num', value: expr.slice(i, end) });
      i = end;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[A-Za-z0-9_$.]/.test(expr[end]!)) end++;
      const ident = expr.slice(i, end);
      if (ident === 'and') tokens.push({ kind: 'op', value: '&&' });
      else if (ident === 'or') tokens.push({ kind: 'op', value: '||' });
      else if (ident === 'not') tokens.push({ kind: 'op', value: '!' });
      else tokens.push({ kind: 'ident', value: ident });
      i = end;
      continue;
    }
    i++;
  }
  return tokens;
}

/**
 * Recursive-descent AST parser for extracted Tree-sitter / source guard conditions
 * (`&&`, `||`, `!`, comparisons, linear/nonlinear arithmetic, member identifiers).
 */
export function parseGuardExpressionAst(expr: string): ExprAst | null {
  const tokens = tokenizeGuardExpr(expr);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (): ExprAst | null => {
    let left = parseAnd();
    if (!left) return null;
    while (peek()?.kind === 'op' && peek()!.value === '||') {
      consume();
      const right = parseAnd();
      if (!right) return null;
      left = { kind: 'binary', op: '||', left, right };
    }
    return left;
  };

  const parseAnd = (): ExprAst | null => {
    let left = parseEq();
    if (!left) return null;
    while (peek()?.kind === 'op' && peek()!.value === '&&') {
      consume();
      const right = parseEq();
      if (!right) return null;
      left = { kind: 'binary', op: '&&', left, right };
    }
    return left;
  };

  const parseEq = (): ExprAst | null => {
    let left = parseRel();
    if (!left) return null;
    while (peek()?.kind === 'op' && (peek()!.value === '==' || peek()!.value === '!=')) {
      const op = consume()!.value;
      const right = parseRel();
      if (!right) return null;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseRel = (): ExprAst | null => {
    let left = parseAdd();
    if (!left) return null;
    while (peek()?.kind === 'op' && ['<', '<=', '>', '>='].includes(peek()!.value)) {
      const op = consume()!.value;
      const right = parseAdd();
      if (!right) return null;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseAdd = (): ExprAst | null => {
    let left = parseMul();
    if (!left) return null;
    while (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value;
      const right = parseMul();
      if (!right) return null;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseMul = (): ExprAst | null => {
    let left = parseUnary();
    if (!left) return null;
    while (peek()?.kind === 'op' && ['*', '/', '%'].includes(peek()!.value)) {
      const op = consume()!.value;
      const right = parseUnary();
      if (!right) return null;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseUnary = (): ExprAst | null => {
    if (peek()?.kind === 'op' && (peek()!.value === '!' || peek()!.value === '-')) {
      const op = consume()!.value as '!' | '-';
      const arg = parseUnary();
      if (!arg) return null;
      return { kind: 'unary', op, arg };
    }
    return parsePrimary();
  };

  const parsePrimary = (): ExprAst | null => {
    const t = peek();
    if (!t) return null;
    if (t.kind === 'lparen') {
      consume();
      const inner = parseOr();
      if (peek()?.kind === 'rparen') consume();
      return inner;
    }
    if (t.kind === 'num') {
      consume();
      const n = Number(t.value);
      return Number.isFinite(n) ? { kind: 'num', value: n } : null;
    }
    if (t.kind === 'ident') {
      consume();
      if (t.value === 'true') return { kind: 'bool', value: true };
      if (t.value === 'false') return { kind: 'bool', value: false };
      return { kind: 'ident', name: t.value };
    }
    return null;
  };

  return parseOr();
}

function sanitizeIdent(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

function astToZ3Expr(
  ctx: InstanceType<Z3InitializedApi['Context']>,
  ast: ExprAst,
  intVars: Map<string, ReturnType<typeof ctx.Int.const>>,
  boolVars: Map<string, ReturnType<typeof ctx.Bool.const>>,
  expectBool: boolean
): unknown {
  const getInt = (name: string) => {
    const k = sanitizeIdent(name);
    let v = intVars.get(k);
    if (!v) {
      v = ctx.Int.const(k);
      intVars.set(k, v);
    }
    return v;
  };
  const getBool = (name: string) => {
    const k = sanitizeIdent(name);
    let v = boolVars.get(k);
    if (!v) {
      v = ctx.Bool.const(k);
      boolVars.set(k, v);
    }
    return v;
  };

  if (ast.kind === 'num') {
    const iv = ctx.Int.val(Math.round(ast.value));
    return expectBool ? iv.neq(0) : iv;
  }
  if (ast.kind === 'bool') {
    return ctx.Bool.val(ast.value);
  }
  if (ast.kind === 'ident') {
    return expectBool ? getBool(ast.name) : getInt(ast.name);
  }
  if (ast.kind === 'unary') {
    if (ast.op === '!') {
      const inner = astToZ3Expr(ctx, ast.arg, intVars, boolVars, true);
      return ctx.Not(inner as Parameters<typeof ctx.Not>[0]);
    }
    const inner = astToZ3Expr(ctx, ast.arg, intVars, boolVars, false) as ReturnType<typeof ctx.Int.const>;
    return inner.neg();
  }

  // binary
  if (ast.op === '&&' || ast.op === '||') {
    const l = astToZ3Expr(ctx, ast.left, intVars, boolVars, true) as Parameters<typeof ctx.And>[0];
    const r = astToZ3Expr(ctx, ast.right, intVars, boolVars, true) as Parameters<typeof ctx.And>[0];
    return ast.op === '&&' ? ctx.And(l, r) : ctx.Or(l, r);
  }

  if (['<', '<=', '>', '>=', '==', '!='].includes(ast.op)) {
    const isBoolSide = (node: ExprAst) => node.kind === 'bool' || (node.kind === 'unary' && node.op === '!');
    if ((ast.op === '==' || ast.op === '!=') && (isBoolSide(ast.left) || isBoolSide(ast.right))) {
      const l = astToZ3Expr(ctx, ast.left, intVars, boolVars, true) as ReturnType<typeof ctx.Bool.const>;
      const r = astToZ3Expr(ctx, ast.right, intVars, boolVars, true) as ReturnType<typeof ctx.Bool.const>;
      return ast.op === '==' ? l.eq(r) : l.neq(r);
    }
    const l = astToZ3Expr(ctx, ast.left, intVars, boolVars, false) as ReturnType<typeof ctx.Int.const>;
    const r = astToZ3Expr(ctx, ast.right, intVars, boolVars, false) as ReturnType<typeof ctx.Int.const>;
    switch (ast.op) {
      case '<': return l.lt(r);
      case '<=': return l.le(r);
      case '>': return l.gt(r);
      case '>=': return l.ge(r);
      case '==': return l.eq(r);
      case '!=': return l.neq(r);
    }
  }

  const l = astToZ3Expr(ctx, ast.left, intVars, boolVars, false) as ReturnType<typeof ctx.Int.const>;
  const r = astToZ3Expr(ctx, ast.right, intVars, boolVars, false) as ReturnType<typeof ctx.Int.const>;
  switch (ast.op) {
    case '+': return l.add(r);
    case '-': return l.sub(r);
    case '*': return l.mul(r);
    case '/': return l.div(r);
    case '%': return l.mod(r);
    default: return l;
  }
}

export interface GuardConstraint {
  condition: string;
  polarity: 'rejects' | 'allows';
}

/**
 * Extract `if (<cond>)` guard clauses targeting `varName` from a surrounding function/block snippet
 * using a balanced-parenthesis/brace scanner (supports arbitrarily nested expressions & early-return/else bodies).
 */
export function extractGuardConstraintsForVar(codeWindow: string, varName: string): GuardConstraint[] {
  const constraints: GuardConstraint[] = [];
  const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const identRe = new RegExp(`\\b${escaped}\\b`);
  const ifStartRe = /\bif\s*\(/g;

  for (const m of codeWindow.matchAll(ifStartRe)) {
    const openParenIdx = m.index! + m[0].length - 1;
    let depth = 0;
    let closeParenIdx = -1;
    let inQuote: string | null = null;
    for (let i = openParenIdx; i < codeWindow.length && i < openParenIdx + 400; i++) {
      const ch = codeWindow[i]!;
      if (inQuote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inQuote) inQuote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inQuote = ch;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          closeParenIdx = i;
          break;
        }
      }
    }
    if (closeParenIdx <= openParenIdx) continue;
    const cond = codeWindow.slice(openParenIdx + 1, closeParenIdx).trim();
    if (!cond || !identRe.test(cond)) continue;

    // Scan consequent block or single statement
    let cursor = closeParenIdx + 1;
    while (cursor < codeWindow.length && /\s/.test(codeWindow[cursor]!)) cursor++;
    let body = '';
    if (codeWindow[cursor] === '{') {
      let bDepth = 0;
      let bEnd = cursor;
      for (let i = cursor; i < codeWindow.length && i < cursor + 500; i++) {
        if (codeWindow[i] === '{') bDepth++;
        else if (codeWindow[i] === '}') {
          bDepth--;
          if (bDepth === 0) {
            bEnd = i + 1;
            break;
          }
        }
      }
      body = codeWindow.slice(cursor, bEnd);
    } else {
      const semi = codeWindow.indexOf(';', cursor);
      const nl = codeWindow.indexOf('\n', cursor);
      const end = semi > 0 ? semi : nl > 0 ? nl : cursor + 160;
      body = codeWindow.slice(cursor, Math.min(codeWindow.length, end));
    }

    // Strip JS/TS non-numeric checks cleanly
    const normalized = cond
      .replace(new RegExp(`!Number\\.isFinite\\(${escaped}\\)`, 'g'), 'false')
      .replace(new RegExp(`Number\\.isFinite\\(${escaped}\\)`, 'g'), 'true')
      .replace(new RegExp(`typeof\\s+${escaped}\\s*!==\\s*['"]number['"]`, 'g'), 'false')
      .replace(new RegExp(`typeof\\s+${escaped}\\s*===\\s*['"]number['"]`, 'g'), 'true');
    const isReject = /\b(?:throw\b|return\b|next\s*\(|res\.status\s*\(\s*4)/.test(body);
    constraints.push({
      condition: normalized,
      polarity: isReject ? 'rejects' : 'allows'
    });
  }
  return constraints;
}

function readZ3Value(valNode: unknown): string | number | boolean {
  const anyVal = valNode as { value?: () => unknown; toString?: () => string };
  if (anyVal && typeof anyVal.value === 'function') {
    const raw = anyVal.value();
    if (typeof raw === 'bigint') {
      const n = Number(raw);
      return Number.isSafeInteger(n) ? n : raw.toString();
    }
    if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  }
  const s = typeof anyVal?.toString === 'function' ? anyVal.toString() : String(valNode);
  const negLisp = /^\(-\s+(\d+)\)$/.exec(s);
  if (negLisp?.[1]) return -Number(negLisp[1]);
  return s;
}

/**
 * Formally prove with Z3 whether a dangerous state (`x <= 0`, `denom == 0`, out-of-bounds index)
 * can STILL reach the sink given the extracted AST/source guard constraints (`timeout <= 1500ms`).
 */
export async function verifyNumericBoundGuard(options: {
  variable: string;
  codeWindow: string;
  hazard: 'non_positive' | 'zero_divisor' | 'index_oob' | 'negative_only';
  arrayLengthVar?: string;
  extraConstraints?: GuardConstraint[];
}): Promise<SmtProofResult> {
  const start = Date.now();
  const varClean = sanitizeIdent(options.variable);
  const guards = options.extraConstraints ?? extractGuardConstraintsForVar(options.codeWindow, options.variable);
  try {
    const api = await getZ3Api();
    const ctx = new api.Context(`cp_${varClean}` as string);
    const solver = new ctx.Solver();
    solver.set('timeout', 1500);

    const intVars = new Map<string, ReturnType<typeof ctx.Int.const>>();
    const boolVars = new Map<string, ReturnType<typeof ctx.Bool.const>>();
    const targetVar = ctx.Int.const(varClean);
    intVars.set(varClean, targetVar);

    const guardSummaryParts: string[] = [];
    for (const g of guards) {
      const ast = parseGuardExpressionAst(g.condition);
      if (!ast) continue;
      const zExpr = astToZ3Expr(ctx, ast, intVars, boolVars, true);
      const boolExpr = zExpr as Parameters<typeof solver.add>[0];
      if (g.polarity === 'rejects') {
        solver.add(ctx.Not(boolExpr as Parameters<typeof ctx.Not>[0]));
        guardSummaryParts.push(`!(${g.condition})`);
      } else {
        solver.add(boolExpr);
        guardSummaryParts.push(g.condition);
      }
    }

    let goalDesc = '';
    if (options.hazard === 'non_positive') {
      solver.add(targetVar.le(0));
      goalDesc = `${options.variable} <= 0`;
    } else if (options.hazard === 'negative_only') {
      solver.add(targetVar.lt(0));
      goalDesc = `${options.variable} < 0`;
    } else if (options.hazard === 'zero_divisor') {
      solver.add(targetVar.eq(0));
      goalDesc = `${options.variable} == 0`;
    } else {
      const lenName = sanitizeIdent(options.arrayLengthVar || 'length');
      const lenVar = intVars.get(lenName) ?? ctx.Int.const(lenName);
      intVars.set(lenName, lenVar);
      solver.add(lenVar.ge(0));
      solver.add(ctx.Or(targetVar.lt(0), targetVar.ge(lenVar)));
      goalDesc = `${options.variable} < 0 || ${options.variable} >= ${lenName}`;
    }

    const res = await solver.check();
    let counterexample: Record<string, string | number | boolean> | undefined;
    if (res === 'sat') {
      const m = solver.model();
      counterexample = {};
      for (const [k, v] of intVars.entries()) {
        counterexample[k] = readZ3Value(m.eval(v, true));
      }
      for (const [k, v] of boolVars.entries()) {
        counterexample[k] = readZ3Value(m.eval(v, true));
      }
    }
    unrefIdleZ3Workers(api);

    return {
      status: res === 'sat' ? 'vulnerable_sat' : res === 'unsat' ? 'safe_unsat' : 'unknown',
      variable: options.variable,
      goal: goalDesc,
      ...(counterexample ? { counterexample } : {}),
      expressionSummary:
        guardSummaryParts.length > 0 ? `(${guardSummaryParts.join(' && ')}) && (${goalDesc})` : goalDesc,
      durationMs: Date.now() - start
    };
  } catch {
    return {
      status: 'unknown',
      variable: options.variable,
      goal: `${options.variable} ${options.hazard}`,
      expressionSummary: guards.map((g) => g.condition).join(' && ') || options.hazard,
      durationMs: Date.now() - start
    };
  }
}

/**
 * Verify whether an authorization guard expression can short-circuit to allow access
 * when `isAuthenticated` / `hasRole` is false (proves tautological `A || true` / inverted `!auth` bugs).
 */
export async function verifyAuthGuardReachability(options: {
  guardCondition: string;
  untrustedBooleans: string[];
}): Promise<SmtProofResult> {
  const start = Date.now();
  try {
    const ast = parseGuardExpressionAst(options.guardCondition);
    if (!ast) {
      return {
        status: 'unknown',
        variable: options.untrustedBooleans[0] ?? 'auth',
        goal: options.guardCondition,
        expressionSummary: options.guardCondition,
        durationMs: Date.now() - start
      };
    }
    const api = await getZ3Api();
    const ctx = new api.Context('cp_auth' as string);
    const solver = new ctx.Solver();
    solver.set('timeout', 1500);

    const intVars = new Map<string, ReturnType<typeof ctx.Int.const>>();
    const boolVars = new Map<string, ReturnType<typeof ctx.Bool.const>>();
    for (const b of options.untrustedBooleans) {
      const k = sanitizeIdent(b);
      const bv = ctx.Bool.const(k);
      boolVars.set(k, bv);
      solver.add(bv.eq(false));
    }

    const condZ3 = astToZ3Expr(ctx, ast, intVars, boolVars, true) as Parameters<typeof solver.add>[0];
    solver.add(condZ3);
    const res = await solver.check();
    let counterexample: Record<string, string | number | boolean> | undefined;
    if (res === 'sat') {
      const m = solver.model();
      counterexample = {};
      for (const [k, v] of boolVars.entries()) {
        counterexample[k] = readZ3Value(m.eval(v, true));
      }
      for (const [k, v] of intVars.entries()) {
        counterexample[k] = readZ3Value(m.eval(v, true));
      }
    }
    unrefIdleZ3Workers(api);

    return {
      status: res === 'sat' ? 'vulnerable_sat' : res === 'unsat' ? 'safe_unsat' : 'unknown',
      variable: options.untrustedBooleans[0] ?? 'auth',
      goal: `unauthenticated reachability of (${options.guardCondition})`,
      ...(counterexample ? { counterexample } : {}),
      expressionSummary: options.guardCondition,
      durationMs: Date.now() - start
    };
  } catch {
    return {
      status: 'unknown',
      variable: options.untrustedBooleans[0] ?? 'auth',
      goal: options.guardCondition,
      expressionSummary: options.guardCondition,
      durationMs: Date.now() - start
    };
  }
}

/**
 * Deterministic Stage 5 verifier helper for financial/bounds/guard findings:
 * suppresses false positives proven `safe_unsat` and upgrades `vulnerable_sat` with Z3 counterexamples.
 */
export async function applySmtProofVerification(
  findings: ReviewFinding[],
  readSourceFn: (relPath: string) => Promise<string | null>
): Promise<{ findings: ReviewFinding[]; provenSatCount: number; suppressedUnsatCount: number }> {
  const out: ReviewFinding[] = [];
  let provenSatCount = 0;
  let suppressedUnsatCount = 0;

  for (const f of findings) {
    if (f.rule_id !== 'CP-FIN-NEGATIVE') {
      out.push(f);
      continue;
    }
    const content = await readSourceFn(f.file);
    if (!content) {
      out.push(f);
      continue;
    }
    const varMatch = /parameter "([A-Za-z0-9_]+)"/.exec(f.title);
    const variable = varMatch?.[1] || 'amount';
    const lines = content.split(/\r?\n/);
    const sliceStart = Math.max(0, f.line_start - 12);
    const sliceEnd = Math.min(lines.length, f.line_start + 22);
    const codeWindow = lines.slice(sliceStart, sliceEnd).join('\n');

    const proof = await verifyNumericBoundGuard({
      variable,
      codeWindow,
      hazard: 'non_positive'
    });
    if (proof.status === 'safe_unsat') {
      suppressedUnsatCount++;
      continue;
    }
    if (proof.status === 'vulnerable_sat' && proof.counterexample) {
      provenSatCount++;
      const cx = Object.entries(proof.counterexample)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      out.push({
        ...f,
        confidence: Math.max(f.confidence, 0.95),
        evidence: `${f.evidence ? `${f.evidence} | ` : ''}Z3 SMT Counterexample: ${cx} satisfies (${proof.expressionSummary})`,
        corroborated_by: Array.from(new Set([...(f.corroborated_by ?? []), 'z3-smt']))
      });
      continue;
    }
    out.push(f);
  }

  return { findings: out, provenSatCount, suppressedUnsatCount };
}
