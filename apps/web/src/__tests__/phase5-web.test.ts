import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCommand } from '@codepulse-oss/core';
import { createCodePulseServer } from '../index.js';

test('Web Cockpit Fastify API handles repos, parallel jobs, Arabic chat, safe .md export, and bridge detection', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-web-e2e-'));
  const dbPath = path.join(tmpRepo, '.codepulse', 'test.db');
  const srv = await createCodePulseServer({ port: 0, host: '127.0.0.1', dbPath, concurrency: 3 });

  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });
    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'pay.ts'),
      `export function fee(amount: string) { return parseFloat(amount) * 0.03; }\n`,
      'utf8'
    );
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: tmpRepo });

    // 1. Health check & static HTML
    const healthRes = await fetch(`${srv.url}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; concurrency: number };
    assert.equal(health.ok, true);
    assert.equal(health.concurrency, 3);

    const htmlRes = await fetch(`${srv.url}/`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('CodePulse'));

    // 2. Connect repo
    const repoRes = await fetch(`${srv.url}/api/repos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localPath: tmpRepo, name: 'web-demo' })
    });
    const { repo } = (await repoRes.json()) as { repo: { id: string } };
    assert.ok(repo.id);

    // 3. Natural Language Arabic Commander launching main scan + report folder
    const chatRes = await fetch(`${srv.url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoId: repo.id,
        message: 'افحص برانش main للثغرات المالية واحفظ التقرير في مجلد reports'
      })
    });
    const chatData = (await chatRes.json()) as { action: string; job: { id: string } };
    assert.equal(chatData.action, 'started_job');

    const completed = await srv.queue.waitForJob(chatData.job.id, 30_000);
    assert.equal(completed.status, 'completed');
    assert.ok(completed.resultJson?.findings.some((f) => f.rule_id === 'CP-FIN-001'));

    // 4. Verify reports/*.md was auto-saved AND path traversal export is blocked
    const reportsFiles = await fs.readdir(path.join(tmpRepo, 'reports'));
    assert.ok(reportsFiles.some((f) => f.endsWith('.md')));

    const badExport = await fetch(`${srv.url}/api/jobs/${chatData.job.id}/export-md`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exportDir: path.join(tmpRepo, 'reports'), filename: '../../evil.md' })
    });
    assert.equal(badExport.status, 400);

    // 5. Bridge detection
    const bridgeRes = await fetch(`${srv.url}/api/bridge/detect`);
    assert.equal(bridgeRes.status, 200);
    const bridgeData = (await bridgeRes.json()) as { platforms: unknown[] };
    assert.ok(bridgeData.platforms.length >= 8);
  } finally {
    await srv.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
