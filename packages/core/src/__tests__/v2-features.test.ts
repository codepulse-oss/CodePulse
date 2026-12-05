import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  CodePulseReviewEngine,
  analyzeDiffCoverage,
  annotateFindingsReachability,
  generateUnitTestsForTarget,
  runCommand
} from '../index.js';
import type { DiffFile } from '../git/git-adapter.js';

test('v2.0 Coverage analyzer parses LCOV and flags uncovered diff hunks cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-cov-'));
  try {
    await fs.mkdir(path.join(dir, 'coverage'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'coverage', 'lcov.info'),
      [
        'SF:src/billing/refund.ts',
        'DA:1,1',
        'DA:2,0',
        'DA:3,0',
        'DA:4,0',
        'DA:5,0',
        'end_of_record'
      ].join('\n'),
      'utf8'
    );

    const diffFiles: DiffFile[] = [
      {
        oldPath: 'src/billing/refund.ts',
        newPath: 'src/billing/refund.ts',
        status: 'modified',
        hunks: [],
        addedLineSet: new Set([1, 2, 3, 4, 5]),
        rawDiff: '+...'
      }
    ];

    const cov = await analyzeDiffCoverage(dir, diffFiles);
    assert.equal(cov.summary.detected, true);
    assert.equal(cov.summary.format, 'lcov');
    assert.equal(cov.summary.patchCoveragePercent, 20);
    assert.equal(cov.findings.length, 1);
    assert.equal(cov.findings[0]?.rule_id, 'CP-COV-001');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('v2.0 Test generator detects framework and produces runnable scaffold cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-testgen-'));
  try {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { vitest: '^2.0.0' } }), 'utf8');
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(path.join(dir, 'src', 'auth.ts'), 'export function verifyUser(id: string) { return Boolean(id); }\n', 'utf8');

    const res = await generateUnitTestsForTarget({
      repoPath: dir,
      targetFile: 'src/auth.ts',
      writeToDisk: true
    });
    assert.equal(res.framework, 'vitest');
    assert.equal(res.suggestedTestPath, 'src/__tests__/auth.test.ts');
    assert.ok(res.testCode.includes("from 'vitest'"));
    const onDisk = await fs.readFile(path.join(dir, res.writtenPath!), 'utf8');
    assert.ok(onDisk.includes('verifyUser'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('v2.0 Reachability analyzer maps route -> caller -> sink to external_reachable', () => {
  const nodes = [
    {
      id: 'n-route',
      repoId: 'r1',
      file: 'src/routes/orders.ts',
      kind: 'route' as const,
      name: 'POST /api/orders',
      qualifiedName: 'POST /api/orders',
      lineStart: 10,
      lineEnd: 20,
      language: 'typescript'
    },
    {
      id: 'n-fn',
      repoId: 'r1',
      file: 'src/db/queries.ts',
      kind: 'function' as const,
      name: 'runRawOrderSql',
      qualifiedName: 'runRawOrderSql',
      lineStart: 5,
      lineEnd: 12,
      language: 'typescript'
    }
  ];
  const edges = [
    {
      id: 'e1',
      repoId: 'r1',
      sourceNodeId: 'n-route',
      targetName: 'runRawOrderSql',
      kind: 'calls' as const,
      file: 'src/routes/orders.ts',
      line: 15
    }
  ];

  const [reachable, isolated] = annotateFindingsReachability(
    [
      {
        id: 'f-reach',
        severity: 'critical',
        confidence: 0.95,
        category: 'security',
        title: 'SQLi',
        body: 'SQLi',
        file: 'src/db/queries.ts',
        line_start: 8,
        line_end: 8,
        symbol: 'runRawOrderSql',
        source: 'sast',
        blast_radius: { risk_score: 80, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Parameterize SQL',
        status: 'open'
      },
      {
        id: 'f-dead',
        severity: 'low',
        confidence: 0.8,
        category: 'dead-code',
        title: 'Unused helper',
        body: 'Dead code',
        file: 'src/unused/legacy.ts',
        line_start: 2,
        line_end: 2,
        source: 'sast',
        blast_radius: { risk_score: 10, direct_callers: [], affected_tests: [], impacted_files: [] },
        recommendation: 'Remove unused helper',
        status: 'open'
      }
    ],
    nodes,
    edges
  );

  assert.equal(reachable?.reachability, 'external_reachable');
  assert.ok((reachable?.call_path?.length ?? 0) >= 2);
  assert.equal(isolated?.reachability, 'isolated_unreachable');
});

test('v2.0 Ultrareview agentic loop executes multi-turn read-only tool inspection before finalizing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v2-ultra-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: dir });
    await runCommand('git', ['config', 'user.email', 'u@codepulse.dev'], { cwd: dir });
    await runCommand('git', ['config', 'user.name', 'Tester'], { cwd: dir });
    await fs.writeFile(path.join(dir, 'README.md'), '# app\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: dir });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: dir });

    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'src', 'pay.ts'),
      'export function chargeCard(total: number) {\n  return total;\n}\n',
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'ultra-repo', localPath: dir });
    let callIdx = 0;
    const mockAi = new ByokAiClient({
      provider: 'openai-compatible',
      apiKey: 'mock-key',
      model: 'mock-model',
      fetchImpl: async () => {
        callIdx++;
        if (callIdx === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      tool_calls: [{ tool: 'read_file_lines', file: 'src/pay.ts', line_start: 1, line_end: 5 }],
                      findings: []
                    })
                  }
                }
              ]
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    agreed: [
                      {
                        severity: 'medium',
                        confidence: 0.9,
                        category: 'logic',
                        title: 'Missing negative amount validation',
                        body: 'chargeCard accepts negative numbers.',
                        file: 'src/pay.ts',
                        line_start: 1,
                        line_end: 2,
                        symbol: 'chargeCard',
                        recommendation: 'Reject non-positive amounts.',
                        reviewer_argument: 'Verified via read_file_lines.',
                        skeptic_argument: 'Agreed.',
                        resolution_note: 'Confirmed'
                      }
                    ],
                    contested: [],
                    findings: [
                      {
                        severity: 'medium',
                        confidence: 0.9,
                        category: 'logic',
                        title: 'Missing negative amount validation',
                        body: 'chargeCard accepts negative numbers.',
                        file: 'src/pay.ts',
                        line_start: 1,
                        line_end: 2,
                        symbol: 'chargeCard',
                        recommendation: 'Reject non-positive amounts.'
                      }
                    ]
                  })
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
    });

    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath: dir,
      target: 'local_uncommitted',
      mode: 'ultrareview',
      aiClient: mockAi
    });

    assert.ok(callIdx >= 2, 'Should run tool-use turn then finalize');
    assert.ok(out.findings.some((f) => f.title.includes('Missing negative amount validation')));
  } finally {
    db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
