import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyCompliancePackTags,
  CodePulseDatabase,
  renderExecutiveAuditHtml,
  runCompliancePackChecks
} from '../index.js';

test('v2.0 Compliance packs tag findings and detect cleartext PII/HTTP controls', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-comp-'));
  try {
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'src', 'billing.ts'),
      [
        'export const endpoint = "http://api.example.com/charge";',
        'export function logCard(cardNumber: string) {',
        '  console.log("card:", cardNumber);',
        '}'
      ].join('\n'),
      'utf8'
    );

    const compFindings = await runCompliancePackChecks(dir, ['src/billing.ts'], ['owasp-asvs', 'pci-dss']);
    assert.ok(compFindings.length >= 2);
    const tagged = applyCompliancePackTags(compFindings, ['owasp-asvs', 'pci-dss']);
    assert.ok(tagged.some((f) => f.compliance_tags?.some((t) => t.includes('PCI-DSS'))));
    assert.ok(tagged.some((f) => f.compliance_tags?.some((t) => t.includes('OWASP ASVS'))));

    const html = renderExecutiveAuditHtml(
      {
        verdict: 'needs-attention',
        summary: 'Compliance audit report',
        merge_gate: { passed: false, blockers_count: 0, high_count: 1, reason: '1 high' },
        findings: tagged,
        next_steps: ['Fix compliance issues']
      },
      { repoName: 'demo', mode: 'security', target: 'directory', compliancePacks: ['owasp-asvs', 'pci-dss'] }
    );
    assert.ok(html.includes('CodePulse Executive Security'));
    assert.ok(html.includes('PCI-DSS'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('v2.0 Linked Multi-Repo Workspace Groups persist and cascade safely', () => {
  const db = new CodePulseDatabase(':memory:');
  try {
    const r1 = db.upsertRepo({ name: 'frontend', localPath: '/tmp/fe' });
    const r2 = db.upsertRepo({ name: 'backend', localPath: '/tmp/be' });
    const grp = db.upsertRepoGroup({
      name: 'checkout-stack',
      description: 'FE + BE checkout workspace',
      repoIds: [r1.id, r2.id, 'nonexistent-id']
    });
    assert.equal(grp.repoIds.length, 2);
    assert.equal(db.listRepoGroups().length, 1);
    assert.equal(db.deleteRepoGroup(grp.id), true);
    assert.equal(db.listRepoGroups().length, 0);
  } finally {
    db.close();
  }
});
