import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBenchmarkSuite } from './run-eval.ts';

/**
 * Execute the 22-case Reproducible Public CVE Benchmark Suite (CWE-22, CWE-78, CWE-79,
 * CWE-89, CWE-208, CWE-347, CWE-502, CWE-601, CWE-918, CWE-1321 + hardened controls).
 */
export async function runPublicCveBenchmark() {
  const casesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'public-cves', 'cases.json');
  return runBenchmarkSuite(casesPath);
}

const isMain = process.argv[1]?.endsWith('run-public-cves.ts');
if (isMain) {
  const metrics = await runPublicCveBenchmark();
  console.log('=== CodePulse Public CVE Benchmark (22 Real-World Patterns + Clean Controls) ===');
  console.log(metrics.markdownTable);
  console.log('\nRaw Metrics:', JSON.stringify({ ...metrics, markdownTable: undefined }, null, 2));
}
