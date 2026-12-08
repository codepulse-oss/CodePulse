import {
  linearRegression,
  linearRegressionLine,
  mean,
  rSquared,
  standardDeviation
} from 'simple-statistics';

export interface TimeSeriesAnalytics {
  slope: number;
  intercept: number;
  rSquared: number;
  ewma: number[];
  zScores: number[];
  anomalyIndices: number[];
  forecast: number[];
  trendDirection: 'improving' | 'degrading' | 'stable';
}

export interface ConfidenceCalibrationInput {
  baseConfidence: number;
  corroboratedCount?: number;
  reachability?: string;
  epssScore?: number;
  cisaKev?: boolean;
  runtimeExercised?: boolean;
}

export interface BootstrapCiResult {
  mean: number;
  lower: number;
  upper: number;
}

export interface WelchSignificanceResult {
  meanA: number;
  meanB: number;
  tStatistic: number;
  significantAt95: boolean;
}

export interface FormulaEvalResult {
  ok: boolean;
  value: number;
  error?: string;
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Linear regression, EWMA smoothing, rolling Z-score anomaly detection, and multi-step forecast.
 */
export function computeLinearForecastAndAnomalies(
  values: number[],
  horizon = 5
): TimeSeriesAnalytics {
  const clean = values.filter((n) => Number.isFinite(n));
  if (clean.length === 0) {
    return {
      slope: 0,
      intercept: 0,
      rSquared: 0,
      ewma: [],
      zScores: [],
      anomalyIndices: [],
      forecast: [],
      trendDirection: 'stable'
    };
  }

  const pairs: Array<[number, number]> = clean.map((y, idx) => [idx, y]);
  let slope = 0;
  let intercept = clean[0]!;
  let r2 = 0;
  if (pairs.length >= 2) {
    const reg = linearRegression(pairs);
    slope = Number.isFinite(reg.m) ? Number(reg.m.toFixed(4)) : 0;
    intercept = Number.isFinite(reg.b) ? Number(reg.b.toFixed(4)) : clean[0]!;
    const lineFn = linearRegressionLine(reg);
    const rawR2 = rSquared(pairs, lineFn);
    r2 = Number.isFinite(rawR2) ? Number(clampNum(rawR2, 0, 1).toFixed(4)) : 0;
  }

  const alpha = 0.35;
  const ewma: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const prev = i === 0 ? clean[0]! : ewma[i - 1]!;
    ewma.push(Number((alpha * clean[i]! + (1 - alpha) * prev).toFixed(3)));
  }

  const avg = mean(clean);
  const stdev = clean.length >= 2 ? standardDeviation(clean) : 0;
  const zScores: number[] = [];
  const anomalyIndices: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const z = stdev > 1e-9 ? (clean[i]! - avg) / stdev : 0;
    const rounded = Number(z.toFixed(3));
    zScores.push(rounded);
    if (Math.abs(rounded) > 2.0) {
      anomalyIndices.push(i);
    }
  }

  const safeHorizon = Math.max(0, Math.min(30, Math.floor(horizon)));
  const forecast: number[] = [];
  for (let step = 1; step <= safeHorizon; step++) {
    const x = clean.length - 1 + step;
    forecast.push(Number(clampNum(slope * x + intercept, 0, 100).toFixed(2)));
  }

  const trendDirection: TimeSeriesAnalytics['trendDirection'] =
    slope >= 0.4 ? 'improving' : slope <= -0.4 ? 'degrading' : 'stable';

  return {
    slope,
    intercept,
    rSquared: r2,
    ewma,
    zScores,
    anomalyIndices,
    forecast,
    trendDirection
  };
}

/**
 * Robert Martin Instability metric I = Ce / (Ca + Ce) in [0, 1].
 */
export function computeRobertMartinInstability(afferentCa: number, efferentCe: number): number {
  const ca = Math.max(0, afferentCa);
  const ce = Math.max(0, efferentCe);
  const total = ca + ce;
  if (total === 0) return 0;
  return Number((ce / total).toFixed(4));
}

/**
 * Gini coefficient [0, 1] measuring hotspot concentration across files/modules.
 */
export function computeGiniCoefficient(values: number[]): number {
  const clean = values.map((v) => Math.max(0, Number.isFinite(v) ? v : 0)).sort((a, b) => a - b);
  const n = clean.length;
  if (n <= 1) return 0;
  const total = clean.reduce((s, x) => s + x, 0);
  if (total <= 0) return 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    weightedSum += (2 * (i + 1) - n - 1) * clean[i]!;
  }
  return Number(clampNum(weightedSum / (n * total), 0, 1).toFixed(4));
}

/**
 * Newman-Girvan weighted modularity Q across community partitions.
 */
export function computeLouvainModularity(
  edges: Array<{ source: string; target: string; weight?: number }>,
  partition: Map<string, number | string>
): number {
  if (edges.length === 0) return 0;
  const degree = new Map<string, number>();
  let twiceM = 0;
  for (const e of edges) {
    const w = Math.max(0, e.weight ?? 1);
    if (w === 0) continue;
    if (e.source === e.target) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 2 * w);
      twiceM += 2 * w;
    } else {
      degree.set(e.source, (degree.get(e.source) ?? 0) + w);
      degree.set(e.target, (degree.get(e.target) ?? 0) + w);
      twiceM += 2 * w;
    }
  }
  if (twiceM <= 0) return 0;

  let q = 0;
  const nodes = Array.from(partition.keys());
  const adj = new Map<string, Map<string, number>>();
  for (const e of edges) {
    const w = Math.max(0, e.weight ?? 1);
    if (!adj.has(e.source)) adj.set(e.source, new Map());
    if (!adj.has(e.target)) adj.set(e.target, new Map());
    adj.get(e.source)!.set(e.target, (adj.get(e.source)!.get(e.target) ?? 0) + w);
    if (e.source !== e.target) {
      adj.get(e.target)!.set(e.source, (adj.get(e.target)!.get(e.source) ?? 0) + w);
    }
  }

  for (const u of nodes) {
    const cu = partition.get(u);
    const ku = degree.get(u) ?? 0;
    const nu = adj.get(u);
    for (const v of nodes) {
      if (cu !== partition.get(v)) continue;
      const kv = degree.get(v) ?? 0;
      const aij = nu?.get(v) ?? 0;
      q += aij - (ku * kv) / twiceM;
    }
  }

  return Number(clampNum(q / twiceM, -0.5, 1).toFixed(4));
}

/**
 * Bayesian log-odds confidence fusion across SAST, corroboration, reachability, EPSS, KEV, and runtime.
 */
export function calibrateBayesianConfidence(input: ConfidenceCalibrationInput): number {
  const base = clampNum(input.baseConfidence, 0.05, 0.99);
  let logOdds = Math.log(base / (1 - base));

  const corr = Math.max(1, input.corroboratedCount ?? 1);
  if (corr >= 2) {
    logOdds += Math.min(1.6, 0.55 * (corr - 1));
  }

  if (input.reachability === 'external_reachable' || input.reachability === 'exploitable') {
    logOdds += 0.65;
  } else if (input.reachability === 'internal_reachable') {
    logOdds += 0.25;
  } else if (input.reachability === 'dead' || input.reachability === 'unreachable') {
    logOdds -= 1.1;
  }

  if (typeof input.epssScore === 'number' && input.epssScore > 0) {
    logOdds += clampNum(input.epssScore * 1.4, 0, 1.4);
  }
  if (input.cisaKev) {
    logOdds += 1.25;
  }
  if (input.runtimeExercised) {
    logOdds += 0.7;
  }

  const prob = 1 / (1 + Math.exp(-logOdds));
  return Number(clampNum(prob, 0.05, 0.99).toFixed(3));
}

/**
 * Deterministic bootstrap confidence interval using seeded PRNG.
 */
export function computeBootstrapConfidenceInterval(
  values: number[],
  iterations = 400,
  alpha = 0.05
): BootstrapCiResult {
  const clean = values.filter((n) => Number.isFinite(n));
  if (clean.length === 0) return { mean: 0, lower: 0, upper: 0 };
  const observedMean = mean(clean);
  if (clean.length === 1) {
    return {
      mean: Number(observedMean.toFixed(4)),
      lower: Number(observedMean.toFixed(4)),
      upper: Number(observedMean.toFixed(4))
    };
  }

  let seed = 0x9e3779b9;
  const nextRand = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x100000000;
  };

  const n = clean.length;
  const iters = Math.max(50, Math.min(2000, iterations));
  const bootMeans: number[] = [];
  for (let b = 0; b < iters; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += clean[Math.floor(nextRand() * n)]!;
    }
    bootMeans.push(sum / n);
  }
  bootMeans.sort((a, b) => a - b);

  const loIdx = Math.max(0, Math.floor((alpha / 2) * bootMeans.length));
  const hiIdx = Math.min(bootMeans.length - 1, Math.floor((1 - alpha / 2) * bootMeans.length));
  return {
    mean: Number(observedMean.toFixed(4)),
    lower: Number(bootMeans[loIdx]!.toFixed(4)),
    upper: Number(bootMeans[hiIdx]!.toFixed(4))
  };
}

/**
 * Welch's t-statistic for unequal-variance two-sample comparison.
 */
export function computeWelchSignificance(sampleA: number[], sampleB: number[]): WelchSignificanceResult {
  const a = sampleA.filter((n) => Number.isFinite(n));
  const b = sampleB.filter((n) => Number.isFinite(n));
  const meanA = a.length > 0 ? mean(a) : 0;
  const meanB = b.length > 0 ? mean(b) : 0;
  if (a.length < 2 || b.length < 2) {
    return { meanA: Number(meanA.toFixed(4)), meanB: Number(meanB.toFixed(4)), tStatistic: 0, significantAt95: false };
  }

  const sdA = standardDeviation(a);
  const sdB = standardDeviation(b);
  const se = Math.sqrt((sdA * sdA) / a.length + (sdB * sdB) / b.length);
  const tStatistic = se > 1e-9 ? (meanA - meanB) / se : 0;
  return {
    meanA: Number(meanA.toFixed(4)),
    meanB: Number(meanB.toFixed(4)),
    tStatistic: Number(tStatistic.toFixed(4)),
    significantAt95: Math.abs(tStatistic) >= 1.96
  };
}

/**
 * Normalized Shannon entropy [0..1] relative to maximum alphabet dispersion.
 */
export function normalizedShannonEntropy(value: string): number {
  if (!value || value.length < 2) return 0;
  const freq = new Map<string, number>();
  for (const ch of value) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const count of freq.values()) {
    const p = count / value.length;
    h -= p * Math.log2(p);
  }
  const maxH = Math.log2(Math.min(value.length, 64));
  if (maxH <= 0) return 0;
  return Number(clampNum(h / maxH, 0, 1).toFixed(4));
}

/**
 * Chi-square character uniformity score: higher `uniformityScore` [0..1] indicates
 * randomized secret/key material rather than skewed English identifiers.
 */
export function characterUniformityChiSquare(value: string): { chiSquare: number; uniformityScore: number } {
  if (!value || value.length < 4) return { chiSquare: 0, uniformityScore: 0 };
  const freq = new Map<string, number>();
  for (const ch of value) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  const k = freq.size;
  if (k <= 1) return { chiSquare: value.length, uniformityScore: 0 };
  const expected = value.length / k;
  let chi2 = 0;
  for (const count of freq.values()) {
    const diff = count - expected;
    chi2 += (diff * diff) / expected;
  }
  const normalizedChi = chi2 / Math.max(1, value.length);
  const uniformityScore = clampNum(1 - normalizedChi * 0.5, 0, 1) * clampNum(k / Math.min(value.length, 16), 0, 1);
  return {
    chiSquare: Number(chi2.toFixed(3)),
    uniformityScore: Number(clampNum(uniformityScore, 0, 1).toFixed(4))
  };
}

// --- Zero-Dependency Safe Recursive-Descent Math Expression Evaluator ---

type MathTok =
  | { kind: 'num'; value: number }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' };

const FORBIDDEN_IDENTIFIERS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'globalthis',
  'global',
  'window',
  'process',
  'require',
  'import',
  'module',
  'exports',
  'eval',
  'function',
  'tostring',
  'valueof',
  'hasownproperty'
]);

const SAFE_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: (...args) => (args.length > 0 ? Math.min(...args) : 0),
  max: (...args) => (args.length > 0 ? Math.max(...args) : 0),
  clamp: (val = 0, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, val)),
  log: (x = 1) => (x > 0 ? Math.log(x) : 0),
  log10: (x = 1) => (x > 0 ? Math.log10(x) : 0),
  sqrt: (x = 0) => (x >= 0 ? Math.sqrt(x) : 0),
  abs: (x = 0) => Math.abs(x),
  round: (x = 0) => Math.round(x),
  floor: (x = 0) => Math.floor(x),
  ceil: (x = 0) => Math.ceil(x),
  pow: (a = 0, b = 1) => Math.pow(a, b)
};

function tokenizeSafeFormula(formula: string): MathTok[] {
  if (formula.length > 512) {
    throw new Error('Formula exceeds 512 character safety limit.');
  }
  const tokens: MathTok[] = [];
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '[' || ch === ']' || ch === '{' || ch === '}' || ch === '.' || ch === '"' || ch === "'" || ch === '`' || ch === ';' || ch === '$') {
      throw new Error(`Disallowed character "${ch}" in safe math formula.`);
    }
    if ((ch >= '0' && ch <= '9')) {
      let end = i;
      while (end < formula.length && /[0-9.]/.test(formula[end]!)) end++;
      if (end < formula.length && (formula[end] === 'e' || formula[end] === 'E')) {
        end++;
        if (formula[end] === '+' || formula[end] === '-') end++;
        while (end < formula.length && /[0-9]/.test(formula[end]!)) end++;
      }
      const rawNum = formula.slice(i, end);
      const val = Number(rawNum);
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${rawNum}" in formula.`);
      tokens.push({ kind: 'num', value: val });
      i = end;
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      let end = i + 1;
      while (end < formula.length && /[A-Za-z0-9_]/.test(formula[end]!)) end++;
      const ident = formula.slice(i, end);
      if (FORBIDDEN_IDENTIFIERS.has(ident.toLowerCase())) {
        throw new Error(`Forbidden identifier "${ident}" in formula.`);
      }
      tokens.push({ kind: 'ident', value: ident });
      i = end;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
      continue;
    }
    const two = formula.slice(i, i + 2);
    if (two === '**' || two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '&&' || two === '||') {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === ';') {
      throw new Error(`Assignment operator "${ch}" is forbidden in formula.`);
    }
    if ('+-*/%<>!'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected token "${ch}" in formula.`);
  }
  return tokens;
}

class FormulaParser {
  private pos = 0;
  private depth = 0;

  constructor(
    private readonly tokens: MathTok[],
    private readonly variables: Record<string, number>
  ) {}

  private peek(): MathTok | undefined {
    return this.tokens[this.pos];
  }

  private consume(): MathTok {
    return this.tokens[this.pos++]!;
  }

  private guardDepth<T>(fn: () => T): T {
    this.depth++;
    if (this.depth > 32) throw new Error('Formula recursion depth exceeded 32.');
    try {
      return fn();
    } finally {
      this.depth--;
    }
  }

  parseAll(): number {
    if (this.tokens.length === 0) throw new Error('Empty formula.');
    const v = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens in formula.');
    }
    return Number.isFinite(v) ? v : 0;
  }

  private parseOr(): number {
    return this.guardDepth(() => {
      let left = this.parseAnd();
      while (this.peek()?.kind === 'op' && (this.peek() as { value: string }).value === '||') {
        this.consume();
        const right = this.parseAnd();
        left = left !== 0 || right !== 0 ? 1 : 0;
      }
      return left;
    });
  }

  private parseAnd(): number {
    return this.guardDepth(() => {
      let left = this.parseComparison();
      while (this.peek()?.kind === 'op' && (this.peek() as { value: string }).value === '&&') {
        this.consume();
        const right = this.parseComparison();
        left = left !== 0 && right !== 0 ? 1 : 0;
      }
      return left;
    });
  }

  private parseComparison(): number {
    return this.guardDepth(() => {
      let left = this.parseAddSub();
      while (this.peek()?.kind === 'op') {
        const op = (this.peek() as { value: string }).value;
        if (!['<', '<=', '>', '>=', '==', '!='].includes(op)) break;
        this.consume();
        const right = this.parseAddSub();
        if (op === '<') left = left < right ? 1 : 0;
        else if (op === '<=') left = left <= right ? 1 : 0;
        else if (op === '>') left = left > right ? 1 : 0;
        else if (op === '>=') left = left >= right ? 1 : 0;
        else if (op === '==') left = left === right ? 1 : 0;
        else left = left !== right ? 1 : 0;
      }
      return left;
    });
  }

  private parseAddSub(): number {
    return this.guardDepth(() => {
      let left = this.parseMulDiv();
      while (this.peek()?.kind === 'op' && ((this.peek() as { value: string }).value === '+' || (this.peek() as { value: string }).value === '-')) {
        const op = (this.consume() as { value: string }).value;
        const right = this.parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    });
  }

  private parseMulDiv(): number {
    return this.guardDepth(() => {
      let left = this.parsePow();
      while (this.peek()?.kind === 'op') {
        const op = (this.peek() as { value: string }).value;
        if (op !== '*' && op !== '/' && op !== '%') break;
        this.consume();
        const right = this.parsePow();
        if (op === '*') left *= right;
        else if (op === '/') left = right === 0 ? 0 : left / right;
        else left = right === 0 ? 0 : left % right;
      }
      return left;
    });
  }

  private parsePow(): number {
    return this.guardDepth(() => {
      const base = this.parseUnary();
      if (this.peek()?.kind === 'op' && (this.peek() as { value: string }).value === '**') {
        this.consume();
        const exp = this.parsePow();
        return Math.pow(base, exp);
      }
      return base;
    });
  }

  private parseUnary(): number {
    return this.guardDepth(() => {
      const tok = this.peek();
      if (tok?.kind === 'op' && (tok.value === '-' || tok.value === '+' || tok.value === '!')) {
        this.consume();
        const val = this.parseUnary();
        if (tok.value === '-') return -val;
        if (tok.value === '!') return val === 0 ? 1 : 0;
        return val;
      }
      return this.parsePrimary();
    });
  }

  private parsePrimary(): number {
    return this.guardDepth(() => {
      const tok = this.consume();
      if (!tok) throw new Error('Unexpected end of formula.');
      if (tok.kind === 'num') return tok.value;
      if (tok.kind === 'lparen') {
        const inner = this.parseOr();
        if (this.peek()?.kind !== 'rparen') throw new Error('Missing closing parenthesis.');
        this.consume();
        return inner;
      }
      if (tok.kind === 'ident') {
        if (this.peek()?.kind === 'lparen') {
          this.consume();
          const fn = Object.hasOwn(SAFE_FUNCTIONS, tok.value) ? SAFE_FUNCTIONS[tok.value] : undefined;
          if (!fn) {
            throw new Error(`Unknown or disallowed math function "${tok.value}".`);
          }
          const args: number[] = [];
          if (this.peek()?.kind !== 'rparen') {
            while (true) {
              args.push(this.parseOr());
              if (this.peek()?.kind === 'comma') {
                this.consume();
                continue;
              }
              break;
            }
          }
          if (this.peek()?.kind !== 'rparen') throw new Error(`Missing ')' after ${tok.value}(...).`);
          this.consume();
          return fn(...args);
        }
        if (FORBIDDEN_IDENTIFIERS.has(tok.value.toLowerCase())) {
          throw new Error(`Forbidden variable "${tok.value}".`);
        }
        const rawVal = Object.hasOwn(this.variables, tok.value) ? this.variables[tok.value] : 0;
        return typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : 0;
      }
      throw new Error(`Unexpected token "${tok.kind}" in expression.`);
    });
  }
}

/**
 * Evaluate a `.codepulse.yml` custom risk formula safely with ZERO `eval`/`new Function`/reflection.
 */
export function evaluateSafeRiskFormula(
  formula: string,
  variables: Record<string, number>
): FormulaEvalResult {
  try {
    const tokens = tokenizeSafeFormula(formula);
    const parser = new FormulaParser(tokens, variables);
    const val = parser.parseAll();
    return { ok: true, value: Number(val.toFixed(4)) };
  } catch (err) {
    return {
      ok: false,
      value: 0,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
