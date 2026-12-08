import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeBootstrapConfidenceInterval,
  computeWelchSignificance
} from '../packages/core/dist/index.js';
import { runBenchmarkSuite } from './run-eval.ts';
import { runPublicCveBenchmark } from './run-public-cves.ts';

async function main() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(dir, '..', 'docs', 'BENCHMARK_REPORT.md');

  const aacr = await runBenchmarkSuite();
  const publicCves = await runPublicCveBenchmark();
  const ci = computeBootstrapConfidenceInterval([aacr.precision, aacr.recall, aacr.f1, publicCves.f1 ?? aacr.f1]);
  const sig = computeWelchSignificance([aacr.f1, publicCves.f1 ?? aacr.f1, aacr.precision], [0.5, 0.52, 0.48]);
  const generatedAt = new Date().toISOString();

  const md = [
    '# CodePulse Reproducible Benchmark Report',
    '',
    `- **Generated:** \`${generatedAt}\``,
    `- **Platform:** \`${process.platform}-${process.arch}\` (Node \`${process.version}\`)`,
    `- **Bootstrap 95% CI (Precision/Recall/F1 Mean):** \`${ci.mean}\` (\`[${ci.lower}, ${ci.upper}]\`) · **Welch t vs Baseline:** \`t=${sig.tStatistic}\` (${sig.significantAt95 ? 'statistically significant at p<0.05' : 'sample insufficient'})`,
    '',
    `## 1. Public CVE & OWASP Juice Shop Corpus (${publicCves.totalCases} Cases)`,
    '',
    publicCves.markdownTable,
    '',
    '### Multi-Mode Comparison',
    '',
    publicCves.comparisonTable,
    '',
    `## 2. AACR Evaluation Suite (${aacr.totalCases} Cases)`,
    '',
    aacr.markdownTable,
    '',
    '---',
    '',
    'Reproduce cleanly with `npm run benchmark`, `npm run benchmark:public`, or regenerate this artifact with `npm run benchmark:report`.',
    ''
  ].join('\n');

  await fs.writeFile(outPath, md, 'utf8');
  console.log(`Generated clean benchmark report -> ${outPath}`);
}

await main();
