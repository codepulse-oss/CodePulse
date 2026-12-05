import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from '@codepulse/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '../..');

test('Desktop bundle contains main.cjs, icons, Cockpit UI, and Tree-sitter WASMs, and launches in Electron', async () => {
  await fs.access(path.join(desktopRoot, 'dist', 'main.cjs'));
  await fs.access(path.join(desktopRoot, 'build', 'icon.ico'));
  await fs.access(path.join(desktopRoot, 'resources', 'public', 'index.html'));
  await fs.access(path.join(desktopRoot, 'resources', 'wasm', 'tree-sitter.wasm'));

  const electronBin = path.resolve(
    desktopRoot,
    '../../node_modules/.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );

  // Run headless Electron smoke test when display or Windows desktop session is available
  if (process.platform === 'win32' || process.env.DISPLAY) {
    const res = await runCommand(electronBin, ['.', '--smoke-test'], {
      cwd: desktopRoot,
      timeoutMs: 25_000,
      env: { ...process.env, CODEPULSE_DESKTOP_SMOKE: '1', CODEPULSE_PORT: '0' }
    });
    assert.equal(res.exitCode, 0, `Electron smoke test failed: ${res.stderr} ${res.stdout}`);
    assert.ok(res.stdout.includes('DESKTOP_SMOKE_OK'));
  }
});
