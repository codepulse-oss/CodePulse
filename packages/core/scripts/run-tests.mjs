import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(pkgRoot, 'dist', '__tests__');
const requested = process.argv.slice(2).filter((a) => a.endsWith('.test.js'));

const testFiles =
  requested.length > 0
    ? requested.map((f) => path.resolve(pkgRoot, f))
    : fs
        .readdirSync(testDir)
        .filter((f) => f.endsWith('.test.js'))
        .sort()
        .map((f) => path.join(testDir, f));

const v8Flags = [
  '--liftoff-only',
  '--no-concurrent-recompilation',
  '--v8-pool-size=1',
  '--max-semi-space-size=2',
  '--max-old-space-size=512',
  '--test',
  '--test-isolation=none'
];

let failed = 0;
for (const file of testFiles) {
  const rel = path.relative(pkgRoot, file);
  const res = spawnSync(process.execPath, [...v8Flags, file], {
    cwd: pkgRoot,
    stdio: 'inherit'
  });
  if (res.status !== 0) {
    failed += 1;
    console.error(`FAILED: ${rel} (exit=${res.status ?? 'signal'}, signal=${res.signal ?? 'none'})`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} test file(s) failed out of ${testFiles.length}.`);
  process.exit(1);
}
console.log(`\nAll ${testFiles.length} test files passed (${v8Flags.slice(0, 5).join(' ')}).`);
