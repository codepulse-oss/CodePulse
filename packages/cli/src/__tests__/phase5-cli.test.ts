import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from '@codepulse-oss/core';
import { parseArgs } from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_ENTRY = path.resolve(__dirname, '../index.js');

test('CLI parseArgs handles flags and stop-gate blocks on critical/high uncommitted issues', async () => {
  const parsed = parseArgs(['review', '--local', '--mode', 'debate', '--wait', '--json']);
  assert.equal(parsed.command, 'review');
  assert.equal(parsed.flags.local, true);
  assert.equal(parsed.flags.mode, 'debate');
  assert.equal(parsed.flags.wait, true);

  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-cli-e2e-'));
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });
    await fs.writeFile(path.join(tmpRepo, 'index.ts'), 'export const a = 1;\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: tmpRepo });

    // Clean repo -> ALLOW
    const cleanGate = await runCommand('node', [CLI_ENTRY, 'stop-gate', '--repo', tmpRepo], { cwd: tmpRepo });
    assert.equal(cleanGate.exitCode, 0);
    assert.ok(cleanGate.stdout.includes('ALLOW:'));

    // Introduce uncommitted SQLi -> BLOCK (exit code 2)
    await fs.writeFile(
      path.join(tmpRepo, 'bad.ts'),
      'export const q = (db: any, x: string) => db.query(`SELECT * FROM t WHERE id = ${x}`);\n',
      'utf8'
    );
    const blockedGate = await runCommand('node', [CLI_ENTRY, 'stop-gate', '--repo', tmpRepo], { cwd: tmpRepo });
    assert.equal(blockedGate.exitCode, 2);
    assert.ok(blockedGate.stderr.includes('BLOCK:'));
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
