import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../index.js';

process.env.CODEPULSE_DISABLE_TELEMETRY = '1';

test('v1.1 Settings Center, Theme/Concurrency/Telemetry APIs, lightweight jobs list, and Legal Docs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-v11-web-'));
  const repoDir = path.join(tmpDir, 'web-app');
  const dbPath = path.join(tmpDir, 'v11.db');

  await fs.mkdir(path.join(repoDir, 'public'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'public', 'robots.txt'),
    'User-agent: GPTBot\nDisallow: /\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'index.html'),
    '<html><body><p>Hello world without title or alt</p><img src="/a.png"></body></html>',
    'utf8'
  );

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    skipRemoteSync: true,
    pollIntervalSeconds: 0,
    appVersion: '3.1.6'
  });

  try {
    // 1. Update Settings (theme, concurrency, scan policies, telemetry opt-in, consentCompleted)
    const putRes = await fetch(`${srv.url}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: 'light',
        language: 'ar',
        concurrency: 8,
        pollSeconds: 120,
        includeSeoGeo: true,
        enableOsv: false,
        enableRadar: true,
        telemetryOptIn: true,
        consentCompleted: true
      })
    });
    assert.equal(putRes.status, 200);

    const getRes = await fetch(`${srv.url}/api/settings`);
    const s = (await getRes.json()) as {
      theme: string;
      language: string;
      concurrency: number;
      telemetryOptIn: boolean;
      consentCompleted: boolean;
      enableOsv: boolean;
      includeSeoGeo: boolean;
    };
    assert.equal(s.theme, 'light');
    assert.equal(s.language, 'ar');
    assert.equal(s.concurrency, 8);
    assert.equal(s.telemetryOptIn, true);
    assert.equal(s.consentCompleted, true);
    assert.equal(s.enableOsv, false);
    assert.equal(s.includeSeoGeo, true);

    // 2. Run SEO & GEO scan via POST /api/jobs
    const repoRes = await fetch(`${srv.url}/api/repos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'web-app', localPath: repoDir })
    });
    const { repo } = (await repoRes.json()) as { repo: { id: string } };

    const jobRes = await fetch(`${srv.url}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoId: repo.id, target: 'directory', mode: 'seo-geo' })
    });
    const { job } = (await jobRes.json()) as { job: { id: string } };
    await srv.queue.waitForJob(job.id, 30_000);

    // 3. Lightweight GET /api/jobs omits resultJson while GET /api/jobs/:id includes full seoScore/geoScore
    const listRes = await fetch(`${srv.url}/api/jobs`);
    const listJson = (await listRes.json()) as { jobs: Array<{ id: string; resultJson: unknown }> };
    assert.equal(listJson.jobs[0]?.id, job.id);
    assert.equal(listJson.jobs[0]?.resultJson, null);

    const detailRes = await fetch(`${srv.url}/api/jobs/${job.id}`);
    const detailJson = (await detailRes.json()) as { job: { resultJson?: { seoScore?: number; geoScore?: number } } };
    assert.equal(typeof detailJson.job.resultJson?.seoScore, 'number');
    assert.equal(typeof detailJson.job.resultJson?.geoScore, 'number');

    // 4. Telemetry preview & legal docs
    const telRes = await fetch(`${srv.url}/api/telemetry/preview`);
    const telJson = (await telRes.json()) as { stats: { totalScans: number }; samplePayload: { osPlatform: string } };
    assert.ok(telJson.stats.totalScans >= 1);
    assert.ok(telJson.samplePayload.osPlatform.length > 0);

    const legalRes = await fetch(`${srv.url}/api/legal/docs`);
    const legalJson = (await legalRes.json()) as { termsMd: string; privacyMd: string; licenseTxt: string };
    assert.ok(legalJson.termsMd.length > 20);
    assert.ok(legalJson.privacyMd.length > 20);
    assert.ok(legalJson.licenseTxt.length > 20);

    // 5. Clear completed jobs & delete repo
    const clearRes = await fetch(`${srv.url}/api/jobs/history`, { method: 'DELETE' });
    const clearJson = (await clearRes.json()) as { cleared: number };
    assert.ok(clearJson.cleared >= 1);

    const delRepoRes = await fetch(`${srv.url}/api/repos/${repo.id}`, { method: 'DELETE' });
    const delRepoJson = (await delRepoRes.json()) as { deleted: boolean };
    assert.equal(delRepoJson.deleted, true);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5 });
  }
});
