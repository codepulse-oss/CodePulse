import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCommand, verifyTeamBaseline } from '@codepulse-oss/core';
import { runCodePulseInit } from '../init.js';
import { runStagedGitHook } from '../hooks.js';

test('codepulse init scaffolds .codepulse.yml, SARIF workflow, signed baseline, and 0-token pre-commit hook', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-cli-init-'));
  try {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { next: '^15.0.0' } }), 'utf8');
    await runCommand('git', ['init'], { cwd: dir });
    await runCommand('git', ['config', 'user.email', 'ci@codepulse.dev'], { cwd: dir });
    await runCommand('git', ['config', 'user.name', 'CI'], { cwd: dir });

    const res = await runCodePulseInit({ repoPath: dir });
    assert.ok(res.detectedStacks.includes('nextjs'));
    assert.ok(res.createdFiles.includes('.codepulse.yml'));
    assert.ok(res.createdFiles.includes('.codepulse/baseline.json'));
    assert.ok(res.createdFiles.includes('.github/workflows/codepulse.yml'));
    assert.ok(res.hooksInstalled.includes('.git/hooks/pre-commit'));

    const baselineCheck = await verifyTeamBaseline(dir);
    assert.equal(baselineCheck.exists, true);
    assert.equal(baselineCheck.validIntegrity, true);

    // Stage an exposed secret and verify 0-token hook blocks commit
    const leakedKey = ['AIza', 'SyDummySecretHookCheck12345678901234'].join('');
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(path.join(dir, 'src', 'config.ts'), `export const k = "${leakedKey}";\n`, 'utf8');
    await runCommand('git', ['add', 'src/config.ts'], { cwd: dir });

    const hook = await runStagedGitHook(dir);
    assert.equal(hook.passed, false);
    assert.ok(hook.firewallSecretsDetected >= 1);
    assert.ok(hook.blockers.some((b) => b.ruleId === 'CP-HOOK-SECRET'));

    // Generate CycloneDX v1.5 SBOM via CLI binary
    await fs.writeFile(
      path.join(dir, 'package-lock.json'),
      JSON.stringify({ name: 'demo', lockfileVersion: 3, packages: { 'node_modules/next': { version: '15.0.0', license: 'MIT' } } }),
      'utf8'
    );
    const cliEntry = path.resolve(import.meta.dirname, '..', 'index.js');
    const sbomOut = path.join(dir, 'sbom.cdx.json');
    const sbomRun = await runCommand(process.execPath, [cliEntry, 'sbom', '--repo', dir, '--format', 'cyclonedx', '--out', sbomOut]);
    assert.equal(sbomRun.exitCode, 0);
    const sbomJson = JSON.parse(await fs.readFile(sbomOut, 'utf8'));
    assert.equal(sbomJson.bomFormat, 'CycloneDX');
    assert.equal(sbomJson.components.length, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
