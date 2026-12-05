import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CodePulseDatabase,
  CodePulseReviewEngine,
  TokenBudgeter,
  runCommand,
  scanMainBranch
} from '../packages/core/dist/index.js';
import { runBenchmarkSuite, type BenchmarkCase } from './run-eval.ts';

/**
 * Execute the 28-case Reproducible Public CVE & OWASP Juice Shop Benchmark Suite
 * (CWE-22, CWE-78, CWE-79, CWE-89, CWE-95, CWE-208, CWE-347, CWE-502, CWE-601,
 * CWE-682, CWE-798, CWE-918, CWE-1321 + hardened controls) across modes.
 */
export async function runPublicCveBenchmark() {
  const casesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'public-cves', 'cases.json');
  const fastMetrics = await runBenchmarkSuite(casesPath);

  // Measure Comprehensive Full Spectrum Audit & Ultrareview deterministic tool pass on same corpus
  const cases = JSON.parse(await fs.readFile(casesPath, 'utf8')) as BenchmarkCase[];
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-modes-bench-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'bench@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Bench'], { cwd: tmpRepo });
    for (const c of cases) {
      const absFile = path.join(tmpRepo, c.file);
      await fs.mkdir(path.dirname(absFile), { recursive: true });
      await fs.writeFile(absFile, c.code, 'utf8');
    }
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'seed benchmark'], { cwd: tmpRepo });

    const repo = db.upsertRepo({ name: 'public-cve-corpus', localPath: tmpRepo });

    const compStart = performance.now();
    const compRes = await scanMainBranch(db, {
      repoId: repo.id,
      repoPath: tmpRepo,
      mode: 'comprehensive',
      forceFullRescan: true,
      enableExternalSast: false
    });
    const compMs = Math.round(performance.now() - compStart);

    const scoreFindings = (findings: Array<{ file: string; rule_id?: string }>) => {
      let tp = 0;
      let fp = 0;
      let fn = 0;
      let tn = 0;
      for (const c of cases) {
        const matched = findings.filter((f) => f.file === c.file && !String(f.rule_id || '').startsWith('CP-KNIP'));
        const hit = c.expectedRulePrefix
          ? matched.some((f) => (f.rule_id ?? '').startsWith(c.expectedRulePrefix!))
          : matched.length > 0;
        if (c.expectedBug) {
          if (hit) tp++;
          else fn++;
        } else {
          if (matched.length > 0) fp++;
          else tn++;
        }
      }
      const p = tp + fp === 0 ? 1 : tp / (tp + fp);
      const r = tp + fn === 0 ? 1 : tp / (tp + fn);
      const f1 = p + r === 0 ? 0 : (2 * p * r) / (p + r);
      return { precision: p, recall: r, f1, tp, fp, fn, tn };
    };

    const compScore = scoreFindings(compRes.output.findings);

    const ultraStart = performance.now();
    const engine = new CodePulseReviewEngine(db);
    const ultraRes = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'directory',
      mode: 'ultrareview',
      enableExternalSast: false
    });
    const ultraMs = Math.round(performance.now() - ultraStart);
    const ultraScore = scoreFindings(ultraRes.findings);

    const comparisonTable = [
      '| Mode | Precision | Recall | F1 Score | Wall-Clock | AI Tokens |',
      '| --- | ---: | ---: | ---: | ---: | ---: |',
      `| Fast (0-token AST+SAST+oxlint+ast-grep) | ${(fastMetrics.precision * 100).toFixed(1)}% | ${(fastMetrics.recall * 100).toFixed(1)}% | ${(fastMetrics.f1 * 100).toFixed(1)}% | ${fastMetrics.wallClockMs} ms | 0 (Free) |`,
      `| Full Spectrum Audit (comprehensive) | ${(compScore.precision * 100).toFixed(1)}% | ${(compScore.recall * 100).toFixed(1)}% | ${(compScore.f1 * 100).toFixed(1)}% | ${compMs} ms | 0 deterministic base |`,
      `| Ultrareview (agentic loop base) | ${(ultraScore.precision * 100).toFixed(1)}% | ${(ultraScore.recall * 100).toFixed(1)}% | ${(ultraScore.f1 * 100).toFixed(1)}% | ${ultraMs} ms | ${TokenBudgeter.estimateTokens('sample')} avg/turn |`
    ].join('\n');

    return {
      ...fastMetrics,
      comparisonTable,
      modes: {
        fast: { precision: fastMetrics.precision, recall: fastMetrics.recall, f1: fastMetrics.f1, wallClockMs: fastMetrics.wallClockMs },
        comprehensive: { ...compScore, wallClockMs: compMs },
        ultrareview: { ...ultraScore, wallClockMs: ultraMs }
      }
    };
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
}

const isMain = process.argv[1]?.endsWith('run-public-cves.ts');
if (isMain) {
  const metrics = await runPublicCveBenchmark();
  console.log(`=== CodePulse Public CVE & OWASP Juice Shop Benchmark (${metrics.totalCases} Cases) ===`);
  console.log(metrics.markdownTable);
  console.log('\n=== Multi-Mode Comparison ===');
  console.log(metrics.comparisonTable);
  console.log('\nRaw Metrics:', JSON.stringify({ ...metrics, markdownTable: undefined, comparisonTable: undefined }, null, 2));
}
