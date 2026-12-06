import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ByokAiClient } from '../ai/provider.js';
import { computeWeightedPageRank } from '../graph/pagerank-map.js';
import {
  mapSeverityToTier,
  type AstEdgeRecord,
  type AstNodeRecord,
  type ReviewFinding,
  type ReviewOutput
} from '../types/review.js';
import { buildValidatedReviewOutput } from '../review/validator.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';
import { runCommand } from '../utils/process.js';
import { detectTestFramework, generateUnitTestsForTarget } from './test-generator.js';

export type DetectedRunnerKind = 'vitest' | 'jest' | 'node-test' | 'npm-test' | 'pytest' | 'go-test' | 'cargo-test' | 'none';

export interface TestSuiteRunnerDetection {
  framework: DetectedRunnerKind;
  command: string;
  args: string[];
  configFile?: string;
}

export interface UntestedRiskFile {
  file: string;
  riskScore: number;
  reasons: string[];
  suggestedTestPath: string;
}

export interface TestSuiteAuditResult {
  detection: TestSuiteRunnerDetection;
  executed: boolean;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
  totalSourceFiles: number;
  totalTestFiles: number;
  untestedRiskFiles: UntestedRiskFile[];
  findings: ReviewFinding[];
  outputSummary: ReviewOutput;
}

const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?|spec|e2e)\/|(?:\.test\.|\.spec\.|_test\.(?:py|go|rs)$)/i;

/**
 * Safely auto-detect the primary repository test runner with fixed binary + arg array (`shell: false`).
 */
export async function detectRepoTestSuiteCommand(repoPath: string): Promise<TestSuiteRunnerDetection> {
  const safeRoot = resolveSafeDirectory(repoPath);

  try {
    const pkgRaw = await fs.readFile(safeResolveInside(safeRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const testScript = pkg.scripts?.test ?? '';
    if (testScript && !testScript.includes('no test specified')) {
      return {
        framework: deps.vitest || testScript.includes('vitest') ? 'vitest' : deps.jest || testScript.includes('jest') ? 'jest' : 'npm-test',
        command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
        args: ['test'],
        configFile: 'package.json'
      };
    }
    if (deps.vitest) {
      return {
        framework: 'vitest',
        command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
        args: ['vitest', 'run'],
        configFile: 'package.json'
      };
    }
  } catch {
    // Check non-JS ecosystems below
  }

  for (const cfg of ['pyproject.toml', 'pytest.ini', 'requirements.txt']) {
    try {
      await fs.access(safeResolveInside(safeRoot, cfg));
      return { framework: 'pytest', command: 'pytest', args: ['-q'], configFile: cfg };
    } catch {
      // continue
    }
  }

  try {
    await fs.access(safeResolveInside(safeRoot, 'go.mod'));
    return { framework: 'go-test', command: 'go', args: ['test', './...'], configFile: 'go.mod' };
  } catch {
    // continue
  }

  try {
    await fs.access(safeResolveInside(safeRoot, 'Cargo.toml'));
    return { framework: 'cargo-test', command: 'cargo', args: ['test'], configFile: 'Cargo.toml' };
  } catch {
    // continue
  }

  return { framework: 'none', command: '', args: [] };
}

/**
 * Rank untested source files using PageRank centrality combined with Auth/Payment/SQL risk weighting.
 */
export function rankUntestedRiskZones(
  files: string[],
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[]
): UntestedRiskFile[] {
  const posixFiles = files.map(toPosixPath);
  const testFiles = posixFiles.filter((f) => TEST_FILE_RE.test(f));
  const testStems = new Set(
    testFiles.map((t) =>
      path.posix
        .basename(t)
        .replace(/(?:\.test|\.spec|_test)\.[^.]+$/i, '')
        .replace(/^test_/i, '')
        .toLowerCase()
    )
  );

  const ranked = computeWeightedPageRank(nodes, edges);
  const rankMap = new Map(ranked.map((r) => [toPosixPath(r.file), r.normalizedScore]));

  const untested: UntestedRiskFile[] = [];
  for (const f of posixFiles) {
    if (TEST_FILE_RE.test(f)) continue;
    if (/(?:^|\/)(?:node_modules|dist|build|coverage|\.git|docs|scripts|release)\/|(?:\.d\.ts$|\.md$|\.json$|\.css$|\.html$)/i.test(f)) {
      continue;
    }
    const ext = path.posix.extname(f).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.py', '.go', '.rs'].includes(ext)) continue;

    const stem = path.posix.basename(f, ext).toLowerCase();
    const hasMatchingTest =
      testStems.has(stem) ||
      testFiles.some((t) => t.toLowerCase().includes(`/${stem}.`) || t.toLowerCase().includes(`test_${stem}`));
    if (hasMatchingTest) continue;

    const prScore = rankMap.get(f) ?? 15;
    let domainBoost = 0;
    const reasons: string[] = [];
    if (prScore >= 40) reasons.push(`High PageRank centrality (${Math.round(prScore)})`);
    if (/(?:auth|session|jwt|oauth|rbac|permission|guard|login)/i.test(f)) {
      domainBoost += 32;
      reasons.push('Authentication/authorization surface');
    }
    if (/(?:pay|stripe|billing|checkout|invoice|order|refund|wallet|ledger)/i.test(f)) {
      domainBoost += 36;
      reasons.push('Payment/financial transaction surface');
    }
    if (/(?:route|controller|api|webhook|server|rpc|sql|db)/i.test(f)) {
      domainBoost += 20;
      reasons.push('Server route/database boundary');
    }
    if (reasons.length === 0) reasons.push('Core application module without direct unit test');

    const totalRisk = Math.min(100, Math.round(prScore * 0.7 + domainBoost));
    const dir = path.posix.dirname(f);
    const suggestedTestPath =
      ext === '.py'
        ? `${dir === '.' ? '' : dir + '/'}tests/test_${stem}.py`
        : ext === '.go'
          ? `${dir === '.' ? '' : dir + '/'}${stem}_test.go`
          : `${dir === '.' ? '' : dir + '/'}__tests__/${path.posix.basename(f, ext)}.test${ext === '.tsx' ? '.ts' : ext}`;

    untested.push({
      file: f,
      riskScore: totalRisk,
      reasons,
      suggestedTestPath
    });
  }

  return untested.sort((a, b) => b.riskScore - a.riskScore);
}

/**
 * Run the first-class Unified `Test Suite` Audit Mode (`test-suite`):
 * 1) auto-detect & optionally run repo test suite safely,
 * 2) compute PageRank + Auth/Payment untested risk map,
 * 3) produce prioritized testing diagnostics and scenario scaffolds.
 */
export async function runTestSuiteAudit(options: {
  repoPath: string;
  files: string[];
  nodes: AstNodeRecord[];
  edges: AstEdgeRecord[];
  executeTests?: boolean;
  generateTopScaffolds?: boolean;
  aiClient?: ByokAiClient;
  timeoutMs?: number;
  onProgress?: (progress: number, message: string) => void;
}): Promise<TestSuiteAuditResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  options.onProgress?.(15, 'Detecting test runner and mapping test inventory...');
  const detection = await detectRepoTestSuiteCommand(safeRoot);
  const posixFiles = options.files.map(toPosixPath);
  const totalTestFiles = posixFiles.filter((f) => TEST_FILE_RE.test(f)).length;
  const totalSourceFiles = posixFiles.filter((f) => !TEST_FILE_RE.test(f) && /\.(?:ts|tsx|js|jsx|py|go|rs)$/i.test(f)).length;

  let executed = false;
  let passed = true;
  let exitCode = 0;
  let durationMs = 0;
  let output = '';

  const findings: ReviewFinding[] = [];

  if (options.executeTests !== false && detection.framework !== 'none') {
    options.onProgress?.(40, `Executing ${detection.framework} test suite (${detection.command} ${detection.args.join(' ')})...`);
    const t0 = Date.now();
    const res = await runCommand(detection.command, detection.args, {
      cwd: safeRoot,
      timeoutMs: options.timeoutMs ?? 90_000
    }).catch((err: Error) => ({ exitCode: 1, stdout: '', stderr: err.message }));
    durationMs = Date.now() - t0;
    executed = true;
    exitCode = res.exitCode;
    passed = res.exitCode === 0;
    output = maskSecrets(`${res.stdout}\n${res.stderr}`.trim().slice(0, 12_000));

    if (!passed) {
      findings.push({
        id: `ts-fail-${crypto.createHash('sha1').update(`${detection.framework}:${exitCode}`).digest('hex').slice(0, 10)}`,
        severity: 'high',
        tier: mapSeverityToTier('high'),
        confidence: 0.98,
        category: 'testing',
        title: `[CP-TEST-FAIL] ${detection.framework} test suite failed (exit code ${exitCode})`,
        body: `Executing \`${detection.command} ${detection.args.join(' ')}\` failed after ${durationMs}ms.\n\n\`\`\`\n${output.slice(0, 1200)}\n\`\`\``,
        file: detection.configFile || 'package.json',
        line_start: 1,
        line_end: 1,
        source: 'sast',
        rule_id: 'CP-TEST-FAIL',
        blast_radius: { risk_score: 90, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Fix failing test assertions before merging or releasing.',
        status: 'open'
      });
    }
  }

  options.onProgress?.(72, 'Ranking untested high-risk modules (PageRank + Auth/Payment surfaces)...');
  const untestedRiskFiles = rankUntestedRiskZones(posixFiles, options.nodes, options.edges);

  for (const risk of untestedRiskFiles.slice(0, 12)) {
    if (risk.riskScore < 35) continue;
    let patchSuggestion: string | undefined;
    if (options.generateTopScaffolds && findings.length < 4) {
      try {
        const fw = await detectTestFramework(safeRoot, risk.file);
        const scaffold = await generateUnitTestsForTarget({
          repoPath: safeRoot,
          targetFile: risk.file,
          astNodes: options.nodes,
          aiClient: options.aiClient,
          writeToDisk: false,
          framework: fw
        });
        patchSuggestion = `// Suggested multi-scenario test: ${scaffold.suggestedTestPath}\n${scaffold.testCode}`;
      } catch {
        // Ignore scaffold failure cleanly
      }
    }

    const sev = risk.riskScore >= 65 ? 'high' : 'medium';
    findings.push({
      id: `ts-risk-${crypto.createHash('sha1').update(risk.file).digest('hex').slice(0, 10)}`,
      severity: sev,
      tier: mapSeverityToTier(sev),
      confidence: 0.85,
      category: 'testing',
      title: `[CP-TEST-RISK] Untested high-risk module: ${path.posix.basename(risk.file)} (risk ${risk.riskScore}/100)`,
      body: `Module \`${risk.file}\` has no direct unit test match. Risk signals: ${risk.reasons.join(', ')}. Suggested test path: \`${risk.suggestedTestPath}\`.`,
      file: risk.file,
      line_start: 1,
      line_end: 1,
      source: 'ast',
      rule_id: 'CP-TEST-RISK',
      blast_radius: { risk_score: risk.riskScore, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: `Add unit + negative-path tests at \`${risk.suggestedTestPath}\` covering happy path, invalid inputs, and fail-closed auth/error cases.`,
      ...(patchSuggestion ? { patch_suggestion: patchSuggestion } : {}),
      status: 'open'
    });
  }

  options.onProgress?.(100, 'Test Suite audit complete.');
  const summary = [
    `Test Suite Mode (${detection.framework}): ${executed ? (passed ? 'PASSED' : `FAILED (exit ${exitCode})`) : 'detected, not executed'} in ${durationMs}ms.`,
    `Inventory: ${totalTestFiles} test file(s) covering ${totalSourceFiles} source file(s); ${untestedRiskFiles.length} untested risk file(s) prioritized.`
  ].join(' ');

  return {
    detection,
    executed,
    passed,
    exitCode,
    durationMs,
    output,
    totalSourceFiles,
    totalTestFiles,
    untestedRiskFiles,
    findings,
    outputSummary: buildValidatedReviewOutput(summary, findings, [
      ...(!passed ? ['Resolve failing unit tests immediately.'] : []),
      ...(untestedRiskFiles.slice(0, 3).map((u) => `Add tests for ${u.file} -> ${u.suggestedTestPath}`))
    ])
  };
}
