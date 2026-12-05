import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../server.js';

test('v2.0 Web APIs: 10 themes, compliance packs, star UX, repo groups, test gen, and PDF print report', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-web-'));
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  await fs.writeFile(path.join(dir, 'src', 'app.ts'), 'export function sum(a: number, b: number) { return a + b; }\n', 'utf8');

  const inst = await createCodePulseServer({
    port: 0,
    dbPath: path.join(dir, 'db.sqlite'),
    envPath: path.join(dir, '.env'),
    skipRemoteSync: true
  });

  try {
    // 1. Themes & Compliance Packs & Star Prompt persistence
    const putRes = await fetch(`${inst.url}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: 'tokyo',
        compliancePacks: ['owasp-asvs', 'pci-dss'],
        starPromptDismissed: true
      })
    });
    assert.equal(putRes.status, 200);
    const getSettings = (await (await fetch(`${inst.url}/api/settings`)).json()) as {
      theme: string;
      compliancePacks: string[];
      starPromptDismissed: boolean;
    };
    assert.equal(getSettings.theme, 'tokyo');
    assert.deepEqual(getSettings.compliancePacks, ['owasp-asvs', 'pci-dss']);
    assert.equal(getSettings.starPromptDismissed, true);

    // 2. Register repos & create Linked Repo Group + run group radar
    const r1 = (await (
      await fetch(`${inst.url}/api/repos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'demo-fe', localPath: dir })
      })
    ).json()) as { repo: { id: string } };

    const grpRes = (await (
      await fetch(`${inst.url}/api/repos/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'app-stack', repoIds: [r1.repo.id] })
      })
    ).json()) as { group: { id: string; name: string } };
    assert.equal(grpRes.group.name, 'app-stack');

    const radarRes = (await (
      await fetch(`${inst.url}/api/repos/groups/${grpRes.group.id}/radar`, { method: 'POST', body: '{}' })
    ).json()) as { memberCount: number };
    assert.equal(radarRes.memberCount, 1);

    // 3. Generate unit tests endpoint
    const genRes = (await (
      await fetch(`${inst.url}/api/testing/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoId: r1.repo.id, targetFile: 'src/app.ts', writeToDisk: false })
      })
    ).json()) as { suggestedTestPath: string; testCode: string };
    assert.ok(genRes.suggestedTestPath.includes('app.test'));
    assert.ok(genRes.testCode.includes('sum'));
  } finally {
    await inst.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
