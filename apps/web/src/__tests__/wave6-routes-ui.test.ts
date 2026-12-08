import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCodePulseServer } from '../server.js';

test('Wave 6 Routes: /api/settings/hardware, /api/jobs/diff, scorecard.png, export.xlsx, compliance-pack.zip & isolated WebLLM bundle', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-web-wave6-'));
  const repoDir = path.join(tmpDir, 'demo-repo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'demo', license: 'MIT' }), 'utf8');
  await fs.writeFile(path.join(repoDir, 'src', 'app.ts'), 'export const ok = 1;\n', 'utf8');

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  try {
    // 1. Hardware capability probe
    const hwRes = await srv.app.inject({ method: 'GET', url: '/api/settings/hardware' });
    assert.equal(hwRes.statusCode, 200);
    const hw = hwRes.json() as { cpuBrand: string; totalRamGB: number; recommendedWebLlmModel: string };
    assert.ok(hw.cpuBrand.length > 0);
    assert.ok(hw.totalRamGB > 0);
    assert.ok(hw.recommendedWebLlmModel.length > 0);

    // 2. Register repo & seed two completed jobs for diff/export checks
    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'demo-repo', localPath: repoDir }
    });
    assert.equal(repoRes.statusCode, 200);
    const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;

    const jobA = srv.db.createJob({ repoId, target: 'directory', mode: 'security' });
    srv.db.updateJobProgress(jobA.id, {
      status: 'completed',
      progress: 100,
      currentStep: 'done A',
      result: {
        verdict: 'approve',
        summary: 'Clean baseline',
        findings: [],
        next_steps: [],
        merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'clean' }
      }
    });
    const jobB = srv.db.createJob({ repoId, target: 'directory', mode: 'security' });
    srv.db.updateJobProgress(jobB.id, {
      status: 'completed',
      progress: 100,
      currentStep: 'done B',
      result: {
        verdict: 'needs-attention',
        summary: '1 high issue',
        findings: [
          {
            id: 'w6-f1',
            severity: 'high',
            tier: 'Important / Major',
            confidence: 0.92,
            category: 'security',
            title: '[CP-TEST] Eval usage',
            body: 'Unsafe eval',
            file: 'src/app.ts',
            line_start: 1,
            line_end: 1,
            source: 'sast',
            rule_id: 'CP-TEST',
            cwe: 'CWE-94',
            blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: 'Remove eval',
            status: 'open'
          }
        ],
        next_steps: [],
        merge_gate: { passed: false, blockers_count: 0, high_count: 1, reason: '1 high' }
      }
    });

    // 3. /api/jobs/diff
    const diffRes = await srv.app.inject({
      method: 'GET',
      url: `/api/jobs/diff?baseJobId=${encodeURIComponent(jobA.id)}&targetJobId=${encodeURIComponent(jobB.id)}`
    });
    assert.equal(diffRes.statusCode, 200);
    const diffBody = diffRes.json() as { diff: { addedFindings: unknown[]; severityDelta: { high: number } } };
    assert.equal(diffBody.diff.addedFindings.length, 1);
    assert.equal(diffBody.diff.severityDelta.high, 1);

    // 4. Scorecard PNG (EN + AR)
    const pngRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${jobB.id}/scorecard.png?lang=ar` });
    assert.equal(pngRes.statusCode, 200);
    assert.ok(pngRes.headers['content-type']?.includes('image/png'));
    assert.equal(pngRes.rawPayload[0], 0x89);
    assert.equal(pngRes.rawPayload[1], 0x50);

    // 5. Excel .xlsx workbook
    const xlsxRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${jobB.id}/export.xlsx` });
    assert.equal(xlsxRes.statusCode, 200);
    assert.equal(xlsxRes.rawPayload[0], 0x50);
    assert.equal(xlsxRes.rawPayload[1], 0x4b);

    // 6. Compliance Pack .zip
    const zipRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${jobB.id}/compliance-pack.zip` });
    assert.equal(zipRes.statusCode, 200);
    assert.equal(zipRes.rawPayload[0], 0x50);
    assert.equal(zipRes.rawPayload[1], 0x4b);

    // 7. Isolated WebLLM worker bundle served statically
    const workerRes = await srv.app.inject({ method: 'GET', url: '/dist/webllm-worker.bundle.js' });
    assert.equal(workerRes.statusCode, 200);
    assert.ok(workerRes.rawPayload.length > 1000);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});
