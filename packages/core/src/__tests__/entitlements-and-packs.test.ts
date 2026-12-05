import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  EntitlementRegistry,
  FREE_CORE_CAPABILITIES,
  LocalTokenAuthAdapter,
  loadCodePulseRepoConfig,
  loadRulePacks,
  parseCodePulseYamlConfig,
  runRulePacksOnContent,
  runSastSuite
} from '../index.js';

test('EntitlementRegistry never gates any core AGPL free capability', async () => {
  const reg = new EntitlementRegistry();
  assert.equal(reg.getContext().edition, 'community-agpl');

  for (const cap of FREE_CORE_CAPABILITIES) {
    assert.equal(reg.isAllowed(cap), true, `Core capability ${cap} must always be free and allowed`);
  }

  // Enterprise extensions are gated until commercial pack enabled
  assert.equal(reg.isAllowed('enterprise_sso_saml'), false);
  reg.enableEnterprisePack(['enterprise_sso_saml']);
  assert.equal(reg.isAllowed('enterprise_sso_saml'), true);
  assert.equal(reg.getContext().edition, 'commercial-enterprise');

  // Pluggable AuthAdapter
  const auth = new LocalTokenAuthAdapter('secret-tok');
  reg.registerAuthAdapter(auth);
  assert.equal(await reg.getAuthAdapter().authenticate('Bearer wrong'), null);
  const principal = await reg.getAuthAdapter().authenticate('Bearer secret-tok');
  assert.equal(principal?.subject, 'api-token-user');

  // Pluggable TelemetrySink
  const events: string[] = [];
  reg.registerTelemetrySink({
    name: 'test-sink',
    emitAuditEvent: async (ev) => {
      events.push(`${ev.action}:${ev.jobId}`);
    }
  });
  await reg.publishAuditEvent({
    timestamp: new Date().toISOString(),
    repoId: 'r1',
    jobId: 'j1',
    action: 'scan_completed'
  });
  assert.deepEqual(events, ['scan_completed:j1']);
});

test('Pluggable rule packs execute alongside built-in SAST and .codepulse.yml parses attribution settings', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-packs-'));
  try {
    await fs.mkdir(path.join(tmpRepo, '.codepulse', 'rule-packs'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, '.codepulse', 'rule-packs', 'custom-pack.json'),
      JSON.stringify({
        name: 'custom-fintech',
        version: '1.0.0',
        tier: 'community',
        rules: [
          {
            id: 'CUSTOM-001',
            severity: 'high',
            category: 'finance',
            extensions: ['.ts'],
            pattern: 'Math\\.random\\(\\).*invoice',
            message: 'Non-cryptographic Math.random() used in invoice reference.',
            suggestion: 'Use crypto.randomUUID() instead.'
          }
        ]
      }),
      'utf8'
    );

    const packs = await loadRulePacks(tmpRepo);
    assert.equal(packs.length, 1);

    const sample = `export const id = Math.random() + '-invoice';\n`;
    const diags = runRulePacksOnContent('src/billing.ts', sample, packs);
    assert.equal(diags.length, 1);
    assert.equal(diags[0]?.ruleId, 'CUSTOM-001');

    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpRepo, 'src', 'billing.ts'), sample, 'utf8');
    const suite = await runSastSuite({
      repoPath: tmpRepo,
      files: ['src/billing.ts'],
      enableExternalTools: false
    });
    assert.ok(suite.toolsExecuted.includes('pack:custom-fintech'));
    assert.ok(suite.diagnostics.some((d) => d.ruleId === 'CUSTOM-001'));

    // .codepulse.yml attribution toggle parsing
    await fs.writeFile(
      path.join(tmpRepo, '.codepulse.yml'),
      `attribution:\n  enabled: false\n  show_token_savings: false\n  repo_url: https://github.com/acme/codepulse\n`,
      'utf8'
    );
    const loadedCfg = await loadCodePulseRepoConfig(tmpRepo);
    assert.equal(loadedCfg.attribution.enabled, false);
    assert.equal(loadedCfg.attribution.showTokenSavings, false);
    assert.equal(loadedCfg.attribution.repoUrl, 'https://github.com/acme/codepulse');

    const defaultCfg = parseCodePulseYamlConfig('');
    assert.equal(defaultCfg.attribution.enabled, true);
    assert.equal(defaultCfg.attribution.showTokenSavings, true);
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
