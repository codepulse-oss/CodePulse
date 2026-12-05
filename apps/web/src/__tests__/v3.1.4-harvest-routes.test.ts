import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { computePrReviewMetrics } from '@codepulse-oss/github';
import { createCodePulseServer } from '../server.js';

const execFileAsync = promisify(execFile);

test('v3.1.4 routes: AST playground, git secret time-machine, dead code, complexity hotspots, SBOM license audit & PR effort metrics', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-web-v314-'));
  const repoDir = path.join(tmpDir, 'demo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });

  await execFileAsync('git', ['init'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'ci@codepulse.local'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'CI'], { cwd: repoDir });

  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'demo', license: 'MIT', dependencies: { 'unused-pkg': '1.0.0' } }),
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'package-lock.json'),
    JSON.stringify({
      name: 'demo',
      lockfileVersion: 3,
      packages: {
        'node_modules/unused-pkg': { version: '1.0.0', license: 'MIT' },
        'node_modules/copyleft-pkg': { version: '2.0.0', license: 'AGPL-3.0-only' }
      }
    }),
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'src', 'app.ts'),
    [
      'export function complexFn(x: number, arr: number[]) {',
      '  if (x > 0 && arr.length > 0) {',
      '    for (const v of arr) {',
      '      if (v === x || v < 0) return v;',
      '    }',
      '  }',
      "  console.log('trace');",
      '  return 0;',
      '}'
    ].join('\n'),
    'utf8'
  );
  const dummyGh = ['ghp', '1234567890abcdefghijklmnopqrstuvwx99'].join('_');
  await fs.writeFile(path.join(repoDir, 'src', 'leaked.ts'), `export const TOKEN = '${dummyGh}';\n`, 'utf8');
  await execFileAsync('git', ['add', '.'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'init with secret'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'src', 'leaked.ts'), `export const TOKEN = '';\n`, 'utf8');
  await execFileAsync('git', ['add', 'src/leaked.ts'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'clean secret'], { cwd: repoDir });

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  try {
    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'demo', localPath: repoDir }
    });
    const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;

    // 1. ast-grep live playground endpoint
    const pgRes = await srv.app.inject({
      method: 'POST',
      url: `/api/repos/${repoId}/ast-rules/playground`,
      payload: { language: 'typescript', pattern: 'console.log($$$ARGS)', fix: 'logger.debug($$$ARGS)' }
    });
    assert.equal(pgRes.statusCode, 200);
    assert.ok((pgRes.json() as { matches: unknown[] }).matches.length >= 1);

    // 2. Git commit history secret time-machine endpoint
    const secRes = await srv.app.inject({
      method: 'POST',
      url: `/api/repos/${repoId}/secrets/history`,
      payload: { maxCommits: 10 }
    });
    assert.equal(secRes.statusCode, 200);
    assert.ok((secRes.json() as { findings: unknown[] }).findings.length >= 1);

    // 3. Dead code & groupedSummary endpoint
    const deadRes = await srv.app.inject({ method: 'GET', url: `/api/repos/${repoId}/dead-code` });
    assert.equal(deadRes.statusCode, 200);
    assert.ok((deadRes.json() as { groupedSummary: { unusedDepsCount: number } }).groupedSummary.unusedDepsCount >= 1);

    // 4. Complexity hotspots endpoint
    const hsRes = await srv.app.inject({ method: 'GET', url: `/api/graph/${repoId}/hotspots?limit=10` });
    assert.equal(hsRes.statusCode, 200);
    assert.ok((hsRes.json() as { hotspots: Array<{ cyclomaticComplexity: number }> }).hotspots.length >= 1);

    // 5. SBOM license breakdown & copyleft conflict audit
    const sbomRes = await srv.app.inject({ method: 'GET', url: `/api/sbom/${repoId}?format=cyclonedx` });
    assert.equal(sbomRes.statusCode, 200);
    const sbomJson = sbomRes.json() as { licenseBreakdown: Record<string, number>; licenseConflicts: unknown[] };
    assert.equal(sbomJson.licenseBreakdown.AGPL, 1);
    assert.ok(sbomJson.licenseConflicts.length >= 1);

    // 6. PR effort metrics helper & /api/jobs/:id response
    const prMetrics = computePrReviewMetrics(
      [{ newPath: 'src/app.ts', hunks: [{ addedLines: [2], deletedLines: [] }] }],
      [{
        id: 'f1',
        severity: 'critical',
        confidence: 0.9,
        category: 'security',
        title: 'Critical security test',
        body: 'Test body',
        file: 'src/app.ts',
        line_start: 2,
        line_end: 2,
        source: 'sast',
        blast_radius: { risk_score: 75, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Fix query parameterization',
        status: 'open'
      }]
    );
    assert.ok(prMetrics.reviewEffortScore >= 2);
    assert.ok(prMetrics.estimatedMinutes >= 4);
    assert.ok(prMetrics.changeTypes.includes('Security'));

    const job = srv.db.createJob({ repoId, target: 'directory', mode: 'comprehensive' });
    srv.db.updateJobProgress(job.id, {
      status: 'completed',
      result: {
        verdict: 'needs-attention',
        summary: 'Seeded finding',
        findings: [
          {
            id: 'jf1',
            severity: 'high',
            confidence: 0.9,
            category: 'security',
            title: 'Seeded issue',
            body: 'Body',
            file: 'src/app.ts',
            line_start: 2,
            line_end: 2,
            source: 'sast',
            blast_radius: { risk_score: 45, direct_callers: [], affected_tests: [], impacted_files: [] },
            recommendation: 'Sanitize input',
            status: 'open'
          }
        ],
        merge_gate: { passed: false, blockers_count: 0, high_count: 1, reason: '1 high issue' },
        next_steps: ['Fix high severity issue in src/app.ts']
      }
    });
    const jobRes = await srv.app.inject({ method: 'GET', url: `/api/jobs/${job.id}` });
    assert.equal(jobRes.statusCode, 200);
    const parsedJob = jobRes.json() as { prMetrics?: { reviewEffortScore: number } };
    assert.ok((parsedJob.prMetrics?.reviewEffortScore ?? 0) >= 1);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
