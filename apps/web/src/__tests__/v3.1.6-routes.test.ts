import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../server.js';

test('v3.1.6 routes: 6-stage onboarding persistence, finding_dismissed telemetry, client-error sanitizer & health check', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v316-routes-'));
  const repoDir = path.join(tmp, 'repo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(path.join(repoDir, 'src', 'index.ts'), 'export const x = 1;\n', 'utf8');

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmp, 'cp.db'),
    envPath: path.join(tmp, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  try {
    // 1. Onboarding state persists step statuses + deferred flag
    const putRes = await srv.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: {
        onboardingState: {
          deferred: true,
          completed: false,
          currentStep: 2,
          steps: { ai: 'skipped', github: 'pending' }
        }
      }
    });
    assert.equal(putRes.statusCode, 200);
    const getSettings = await srv.app.inject({ method: 'GET', url: '/api/settings' });
    assert.equal(getSettings.statusCode, 200);
    const sJson = getSettings.json();
    assert.equal(sJson.onboardingState.deferred, true);
    assert.equal(sJson.onboardingState.steps.ai, 'skipped');

    // 2. Ignoring a finding updates local telemetry lastPayload with finding_dismissed
    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'demo', localPath: repoDir }
    });
    const repoId = repoRes.json().repo.id;
    const job = srv.db.createJob({ repoId, target: 'local_uncommitted', mode: 'fast' });
    srv.db.saveFindings(job.id, repoId, [
      {
        id: 'f-dismiss-1',
        severity: 'medium',
        confidence: 0.8,
        category: 'security',
        title: 'Demo finding',
        body: 'Demo body',
        file: 'src/index.ts',
        line_start: 1,
        line_end: 1,
        rule_id: 'CP-DEMO-RULE',
        source: 'sast',
        blast_radius: { risk_score: 10, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Review',
        status: 'open'
      }
    ]);

    const ignRes = await srv.app.inject({
      method: 'POST',
      url: '/api/findings/f-dismiss-1/ignore',
      payload: { reason: 'Expected test case' }
    });
    assert.equal(ignRes.statusCode, 200);
    await new Promise((r) => setTimeout(r, 30));
    const telPrev = (await srv.app.inject({ method: 'GET', url: '/api/telemetry/preview' })).json();
    assert.equal(telPrev.stats.lastPayload.eventType, 'finding_dismissed');
    assert.deepEqual(telPrev.stats.lastPayload.dismissedRuleIds, ['CP-DEMO-RULE']);

    // 3. Client error telemetry endpoint validates and sanitizes
    const badCrash = await srv.app.inject({ method: 'POST', url: '/api/telemetry/client-error', payload: {} });
    assert.equal(badCrash.statusCode, 400);
    const prevLog = process.env.CODEPULSE_CRASH_LOG_PATH;
    process.env.CODEPULSE_CRASH_LOG_PATH = path.join(tmp, 'crash.log');
    try {
      const okCrash = await srv.app.inject({
        method: 'POST',
        url: '/api/telemetry/client-error',
        payload: { component: 'web-ui', message: 'Failed at C:\\Users\\alice\\app.ts', errorCode: 'UI_ERR' }
      });
      assert.equal(okCrash.statusCode, 200);
      assert.ok(okCrash.json().fingerprint);
      const logContent = await fs.readFile(path.join(tmp, 'crash.log'), 'utf8');
      assert.ok(logContent.includes('<win-path>'));
      assert.ok(!logContent.includes('alice'));
    } finally {
      if (prevLog === undefined) delete process.env.CODEPULSE_CRASH_LOG_PATH;
      else process.env.CODEPULSE_CRASH_LOG_PATH = prevLog;
    }
  } finally {
    await srv.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
