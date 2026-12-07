import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  TelemetryManager,
  sanitizeCrashReport,
  sanitizeCrashText,
  writeLocalCrashLog
} from '../index.js';

test('v3.1.6 crash sanitizer strips OS paths, URLs, emails, and secrets while computing deterministic fingerprint', () => {
  const err = new Error(
    'Failed at C:\\Users\\youss\\secret\\app.ts and /home/alice/.env for https://example.com?token=ghp_1234567890abcdef1234567890abcdef1234 mail=dev@example.com'
  );
  const report = sanitizeCrashReport(err, 'desktop-main', 'ERR_TEST');
  assert.equal(report.errorComponent, 'desktop-main');
  assert.equal(report.errorCode, 'ERR_TEST');
  assert.equal(report.errorFingerprint.length, 16);
  assert.ok(!report.sanitizedMessage.includes('youss'));
  assert.ok(!report.sanitizedMessage.includes('/home/alice'));
  assert.ok(!report.sanitizedMessage.includes('ghp_'));
  assert.ok(!report.sanitizedMessage.includes('dev@example.com'));
  assert.ok(sanitizeCrashText('file:///Users/bob/app.js').includes('<file-uri>'));
});

test('v3.1.6 writeLocalCrashLog appends masked diagnostics and rotates at 2MB', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-crashlog-'));
  const logPath = path.join(tmpDir, 'crash.log');
  try {
    await fs.writeFile(logPath, 'X'.repeat(2 * 1024 * 1024 - 10), 'utf8');
    await writeLocalCrashLog({
      component: 'scan-queue',
      error: new Error('Boom at C:\\Users\\secret\\file.ts key=sk-ant-api03-1234567890abcdefghij'),
      logPath
    });
    const [cur, rotated] = await Promise.all([
      fs.readFile(logPath, 'utf8'),
      fs.readFile(`${logPath}.1`, 'utf8')
    ]);
    assert.ok(rotated.length > 2_000_000);
    assert.ok(cur.includes('[scan-queue]'));
    assert.ok(!cur.includes('sk-ant-'));
    assert.ok(!cur.includes('C:\\Users\\secret'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v3.1.6 TelemetryManager defaults ON, respects opt-out/Air-Gap, and sends 24h heartbeat + crash_report', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-tel-v316-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    const mgr = new TelemetryManager(db);
    assert.equal(mgr.isOptedIn(), true);
    let postCount = 0;
    const mockFetch = async () => {
      postCount++;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    // Opt-out explicitly -> no heartbeat or crash sent
    mgr.setOptIn(false);
    const hbOut = await mgr.sendHeartbeatOncePerDay('3.3.0', { endpoint: 'https://t.example', fetchImpl: mockFetch });
    assert.equal(hbOut.sent, false);
    assert.equal(postCount, 0);

    // Crash writes local log ALWAYS, never sends when opted out
    const crashOut = await mgr.reportSanitizedCrash(
      { component: 'web-ui', error: new Error('Crash test'), appVersion: '3.3.0', logPath: path.join(tmpDir, 'c.log') },
      { endpoint: 'https://t.example', fetchImpl: mockFetch }
    );
    assert.equal(crashOut.sent, false);
    assert.equal(postCount, 0);

    // Opt-in ON -> 24h heartbeat deduplicates within window and crash_report sends cleanly
    mgr.setOptIn(true);
    const now = Date.now();
    const hb1 = await mgr.sendHeartbeatOncePerDay('3.3.0', { endpoint: 'https://t.example', fetchImpl: mockFetch, nowMs: now });
    assert.equal(hb1.sent, true);
    const hb2 = await mgr.sendHeartbeatOncePerDay('3.3.0', { endpoint: 'https://t.example', fetchImpl: mockFetch, nowMs: now + 60_000 });
    assert.equal(hb2.sent, false);
    assert.equal(hb2.skipped, 'recent_heartbeat');

    const crashIn = await mgr.reportSanitizedCrash(
      { component: 'desktop-renderer', error: new Error('Renderer lost'), appVersion: '3.3.0', logPath: path.join(tmpDir, 'c.log') },
      { endpoint: 'https://t.example', fetchImpl: mockFetch }
    );
    assert.equal(crashIn.sent, true);
    assert.equal(postCount, 2);

    const payload = mgr.buildSanitizedPayload({
      eventType: 'report_exported',
      appVersion: '3.1.6',
      reportFormat: 'html',
      uiTheme: 'pink',
      seoScore: 95,
      geoScore: 90,
      a11yScore: 97,
      vitalsGrade: 'good'
    });
    assert.equal(payload.reportFormat, 'html');
    assert.equal(payload.uiTheme, 'pink');
    assert.equal(payload.vitalsGrade, 'good');
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
