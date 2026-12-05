import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBenchmarkSuite } from './run-eval.ts';
import { runPublicCveBenchmark } from './run-public-cves.ts';

async function main() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(dir, '..', 'docs', 'BENCHMARK_REPORT.md');

  const aacr = await runBenchmarkSuite();
  const publicCves = await runPublicCveBenchmark();
  const generatedAt = new Date().toISOString();

  const md = [
    '# CodePulse Reproducible Benchmark Report',
    '',
    `- **Generated:** \`${generatedAt}\``,
    `- **Platform:** \`${process.platform}-${process.arch}\` (Node \`${process.version}\`)`,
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
