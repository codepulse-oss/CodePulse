import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  computeScanDiff,
  computeTextUnifiedDiff,
  createWorkspaceWatcher,
  isBlockedPrivateOrMetadataIp,
  probeHardwareCapabilities,
  resolveCodePulsePaths,
  runLiveRuntimeAccessibilityAndSeoAudit,
  safeFetchWithSsrfPinning,
  type ReviewFinding,
  type ReviewOutput
} from '../index.js';

function makeFinding(id: string, ruleId: string, file: string, line: number, severity: ReviewFinding['severity']): ReviewFinding {
  return {
    id,
    severity,
    tier: 'Important / Major',
    confidence: 0.9,
    category: 'security',
    title: ruleId,
    body: 'body',
    file,
    line_start: line,
    line_end: line,
    source: 'sast',
    rule_id: ruleId,
    blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: 'fix it',
    status: 'open'
  };
}

test('Wave 6B: Hardware probe, OS env-paths, Scan Diff (diff+microdiff), Undici DNS-rebinding SSRF shield & workspace watcher', async () => {
  // 1. Hardware probe + cache
  const hw = await probeHardwareCapabilities();
  assert.ok(hw.cpuBrand.length > 0);
  assert.ok(hw.totalRamGB > 0);
  assert.ok(hw.recommendedWebLlmModel.includes('Qwen'));

  // 2. env-paths OS data paths
  const paths = resolveCodePulsePaths();
  assert.ok(paths.userData.includes('CodePulse') || Boolean(process.env.CODEPULSE_USER_DATA_DIR));
  assert.ok(paths.sigstoreTuf.endsWith('sigstore-tuf'));

  // 3. Scan Diff & Text Diff
  const f1 = makeFinding('1', 'CP-SQLI', 'src/db.ts', 12, 'critical');
  const f2 = makeFinding('2', 'CP-XSS', 'src/ui.ts', 44, 'high');
  const baseOut: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'before',
    findings: [f1],
    next_steps: [],
    merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: '1 critical' }
  };
  const nextOut: ReviewOutput = {
    verdict: 'needs-attention',
    summary: 'after',
    findings: [f1, f2],
    next_steps: [],
    merge_gate: { passed: false, blockers_count: 1, high_count: 1, reason: '1 critical, 1 high' }
  };
  const diffRes = computeScanDiff(baseOut, nextOut);
  assert.equal(diffRes.addedFindings.length, 1);
  assert.equal(diffRes.unchangedCount, 1);
  assert.equal(diffRes.severityDelta.high, 1);
  assert.ok(diffRes.metricDeltas.some((d) => d.path === 'highs'));

  const textPatch = computeTextUnifiedDiff('src/a.ts', 'const x = 1;\n', 'const x = 2;\n');
  assert.equal(textPatch.addedLines, 1);
  assert.equal(textPatch.removedLines, 1);
  assert.ok(textPatch.patch.includes('-const x = 1;'));
  assert.ok(textPatch.patch.includes('+const x = 2;'));

  // 4. Undici DNS-pinning blocks external DNS rebinding to metadata / loopback IPs
  await assert.rejects(
    () =>
      safeFetchWithSsrfPinning('http://rebind.evil.test:8080/latest', {
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
        timeoutMs: 2000
      }),
    /DNS-rebinding|restricted IP|169\.254\.169\.254/i
  );

  // Explicit 127.0.0.1 local dev server succeeds via pinned Undici fetch
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok-local');
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;
  try {
    const okRes = await safeFetchWithSsrfPinning(`http://127.0.0.1:${port}/`, {
      allowExplicitLoopback: true,
      timeoutMs: 3000
    });
    assert.equal(okRes.status, 200);
    assert.equal(await okRes.text(), 'ok-local');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  // 4b. IPv4-mapped IPv6 WHATWG hex normalization SSRF bypass prevention + Air-Gap fail-closed check
  assert.equal(isBlockedPrivateOrMetadataIp('::ffff:7f00:1'), true);
  assert.equal(isBlockedPrivateOrMetadataIp('::ffff:a9fe:a9fe'), true);
  assert.equal(isBlockedPrivateOrMetadataIp('::ffff:0:127.0.0.1'), true);
  assert.equal(isBlockedPrivateOrMetadataIp('fec0::1'), true);
  await assert.rejects(
    () => safeFetchWithSsrfPinning('http://[::ffff:127.0.0.1]:80/', { timeoutMs: 1500 }),
    /Blocked internal\/private|restricted IP/i
  );
  await assert.rejects(
    () => safeFetchWithSsrfPinning('http://[::ffff:169.254.169.254]/latest/meta-data/', { timeoutMs: 1500 }),
    /Blocked internal\/private|restricted IP/i
  );
  const airGapLive = await runLiveRuntimeAccessibilityAndSeoAudit({
    url: 'https://example.com',
    airGapMode: true
  });
  assert.equal(airGapLive.reachable, false);
  assert.ok(airGapLive.networkErrors.some((e) => /air-gap/i.test(e)));

  // 5. Workspace watcher detects file writes cleanly
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-wave6b-watch-'));
  try {
    let seenFile = '';
    const handle = await createWorkspaceWatcher(tmpDir, (files) => {
      const matched = files.find((f) => f.includes('probe.ts'));
      if (matched) seenFile = matched;
    });
    assert.ok(handle.backend === 'parcel-watcher' || handle.backend === 'fs-watch');
    await new Promise((r) => setTimeout(r, 120));
    await fs.writeFile(path.join(tmpDir, 'probe.ts'), 'export const p = 1;\n', 'utf8');
    const deadline = Date.now() + 5000;
    while (!seenFile && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
    }
    await handle.close();
    assert.ok(seenFile.includes('probe.ts'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
