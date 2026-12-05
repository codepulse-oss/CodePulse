import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../server.js';

test('v3.0 backend routes: SSE stream, SARIF export, Split Diff, Baseline, Trends, What-If & Privacy Firewall', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v3-web-'));
  const dbPath = path.join(dir, 'cp.db');
  const envPath = path.join(dir, '.env');
  const repoDir = path.join(dir, 'sample-repo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'src', 'auth.ts'),
    ['export function login(u: string) {', '  return u.trim();', '}'].join('\n'),
    'utf8'
  );

  const srv = await createCodePulseServer({ port: 0, host: '127.0.0.1', dbPath, envPath });
  try {
    // 1. Privacy Firewall & Fallback Provider Settings round-trip
    const putSet = await srv.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { privacyFirewall: true, fallbackProvider: 'ollama', fallbackModel: 'qwen2.5-coder:14b' }
    });
    assert.equal(putSet.statusCode, 200);
    const getSet = await srv.app.inject({ method: 'GET', url: '/api/settings' });
    const settings = getSet.json() as { privacyFirewall: boolean; fallbackProvider: string };
    assert.equal(settings.privacyFirewall, true);
    assert.equal(settings.fallbackProvider, 'ollama');

    // 2. Register repo & seed completed job with finding
    const addRepo = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'sample-repo', localPath: repoDir }
    });
    const repo = (addRepo.json() as { repo: { id: string } }).repo;

    const finding = {
      id: 'v3-f1',
      severity: 'high' as const,
      confidence: 0.91,
      category: 'auth' as const,
      title: 'Missing signature verification',
      body: 'Login accepts unverified token.',
      file: 'src/auth.ts',
      line_start: 1,
      line_end: 3,
      rule_id: 'CP-AST-JWT-NONE',
      source: 'sast' as const,
      blast_radius: { risk_score: 64, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Verify signature with RSA/ECDSA.',
      patch_suggestion: 'export function login(u: string) {\n  return verifyJwt(u.trim());\n}',
      status: 'open' as const
    };
    const job = srv.db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'debate' });
    srv.db.saveFindings(job.id, repo.id, [finding]);
    srv.db.recordPulseScore({ repoId: repo.id, jobId: job.id, findings: [finding] });
    srv.db.updateJobProgress(job.id, {
      status: 'completed',
      progress: 100,
      verdict: 'needs-attention',
      mergeGatePassed: false,
      summary: 'Found 1 high auth issue',
      result: {
        verdict: 'needs-attention',
        summary: 'Found 1 high auth issue',
        merge_gate: { passed: false, blockers_count: 0, high_count: 1, reason: '1 high issue' },
        findings: [finding],
        next_steps: []
      }
    });

    // 3. SARIF & Walkthrough
    const sarifRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${job.id}/sarif` });
    assert.equal(sarifRes.statusCode, 200);
    assert.equal((sarifRes.json() as { version: string }).version, '2.1.0');

    const walkRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${job.id}/walkthrough` });
    assert.equal(walkRes.statusCode, 200);
    assert.equal((walkRes.json() as { totalFiles: number }).totalFiles, 1);

    // 4. Split Diff Viewer payload
    const diffRes = await srv.app.inject({ method: 'GET', url: '/api/findings/v3-f1/diff' });
    assert.equal(diffRes.statusCode, 200);
    const diffBody = diffRes.json() as { vscodeUri: string; afterLines: unknown[] };
    assert.ok(diffBody.vscodeUri.startsWith('vscode://file/'));
    assert.ok(diffBody.afterLines.length >= 3);

    // 5. Signed Team Baseline suppress & verify
    const supRes = await srv.app.inject({
      method: 'POST',
      url: `/api/baseline/${repo.id}/suppress`,
      payload: { findingId: 'v3-f1', reason: 'Accepted temporary exception', reviewer: 'staff-sec' }
    });
    assert.equal(supRes.statusCode, 200);

    const baseRes = await srv.app.inject({ method: 'GET', url: `/api/baseline/${repo.id}` });
    assert.equal(baseRes.statusCode, 200);
    assert.equal((baseRes.json() as { validIntegrity: boolean; activeCount: number }).validIntegrity, true);
    assert.equal((baseRes.json() as { validIntegrity: boolean; activeCount: number }).activeCount, 1);

    // 6. Security Trends & Simulate
    const trendsRes = await srv.app.inject({ method: 'GET', url: `/api/trends/${repo.id}?days=30` });
    assert.equal(trendsRes.statusCode, 200);
    assert.ok((trendsRes.json() as { trends: { series: unknown[] } }).trends.series.length >= 1);

    const simRes = await srv.app.inject({
      method: 'GET',
      url: `/api/graph/${repo.id}/simulate?file=src/auth.ts`
    });
    assert.equal(simRes.statusCode, 200);

    // 7. SSE live job stream snapshot & chat stream
    const sseJobRes = await fetch(`${srv.url}/api/jobs/${job.id}/stream`);
    assert.equal(sseJobRes.status, 200);
    const sseText = await sseJobRes.text();
    assert.ok(sseText.includes('"type":"snapshot"'));

    const chatStreamRes = await fetch(`${srv.url}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Summarize auth module status', repoId: repo.id })
    });
    assert.equal(chatStreamRes.status, 200);
    const chatSse = await chatStreamRes.text();
    assert.ok(chatSse.includes('"type":"done"'));
  } finally {
    await srv.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
