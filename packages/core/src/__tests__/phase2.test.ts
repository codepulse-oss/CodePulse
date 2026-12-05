import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  CodePulseReviewEngine,
  ReviewOutputSchema,
  buildReviewBundles,
  parseUnifiedDiff,
  runCommand,
  saveMarkdownReport,
  validateAndFilterFindings
} from '../index.js';

test('Smart file bundler groups related files and prioritizes high-risk domains', () => {
  const diffFiles = parseUnifiedDiff(`diff --git a/src/auth/session.ts b/src/auth/session.ts
--- a/src/auth/session.ts
+++ b/src/auth/session.ts
@@ -1,1 +1,2 @@
 export function verify() {}
+export function issue() {}
diff --git a/src/auth/session.test.ts b/src/auth/session.test.ts
--- a/src/auth/session.test.ts
+++ b/src/auth/session.test.ts
@@ -1,1 +1,2 @@
 test('ok', () => {});
+test('issue', () => {});
diff --git a/src/ui/button.tsx b/src/ui/button.tsx
--- a/src/ui/button.tsx
+++ b/src/ui/button.tsx
@@ -1,1 +1,2 @@
 export const Btn = () => null;
+export const Btn2 = () => null;`);

  const bundles = buildReviewBundles(diffFiles, [], []);
  assert.equal(bundles.length, 2);
  assert.equal(bundles[0]?.domain, 'auth');
  assert.equal(bundles[0]?.files.length, 2);
});

test('Position-drift validator drops hallucinated files/lines and deduplicates overlaps', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-val-'));
  try {
    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpRepo, 'src', 'pay.ts'), 'line1\nline2\nconst x = 1;\nline4\n', 'utf8');

    const { findings, stats } = await validateAndFilterFindings(
      tmpRepo,
      [
        {
          id: 'ok-1',
          severity: 'high',
          confidence: 0.9,
          category: 'logic',
          title: 'Valid issue',
          body: 'Real bug',
          file: 'src/pay.ts',
          line_start: 3,
          line_end: 3,
          source: 'ai',
          blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix it',
          status: 'open'
        },
        {
          id: 'dup-1',
          severity: 'medium',
          confidence: 0.8,
          category: 'logic',
          title: 'Valid issue',
          body: 'Duplicate bug',
          file: 'src/pay.ts',
          line_start: 3,
          line_end: 3,
          source: 'ai',
          blast_radius: { risk_score: 50, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix it',
          status: 'open'
        },
        {
          id: 'hallucinated-file',
          severity: 'critical',
          confidence: 0.95,
          category: 'security',
          title: 'Fake file',
          body: 'Does not exist',
          file: 'src/nonexistent.ts',
          line_start: 10,
          line_end: 10,
          source: 'ai',
          blast_radius: { risk_score: 80, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix',
          status: 'open'
        },
        {
          id: 'drift-line',
          severity: 'high',
          confidence: 0.9,
          category: 'logic',
          title: 'Line 999',
          body: 'Out of bounds',
          file: 'src/pay.ts',
          line_start: 999,
          line_end: 999,
          source: 'ai',
          blast_radius: { risk_score: 40, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Fix',
          status: 'open'
        }
      ],
      { validFiles: new Set(['src/pay.ts']) }
    );

    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.id, 'ok-1');
    assert.equal(stats.droppedDrift, 2);
    assert.equal(stats.deduplicated, 1);
  } finally {
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('End-to-end debate review on local git diff + safe Markdown report writer', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-p2-'));
  const exportDir = path.join(tmpRepo, 'reports');
  const db = new CodePulseDatabase(':memory:');

  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });

    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpRepo, 'src', 'index.ts'), 'export const app = true;\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: tmpRepo });

    // Create uncommitted risky payment route
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'checkout.ts'),
      `export async function chargeUser(req: any, db: any) {
  const total = parseFloat(req.body.amount) * 1.05;
  await db.query(\`INSERT INTO orders VALUES (\${req.body.userId}, \${total})\`);
  return total;
}
`,
      'utf8'
    );

    const repo = db.upsertRepo({ name: 'shop-api', localPath: tmpRepo });

    let aiCallCount = 0;
    const mockFetch: typeof fetch = async () => {
      aiCallCount++;
      if (aiCallCount === 1) {
        // Persona A
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        findings: [
                          {
                            severity: 'high',
                            confidence: 0.91,
                            category: 'auth',
                            title: 'Missing authorization check in chargeUser',
                            body: 'chargeUser trusts req.body.userId without verifying the authenticated session.',
                            file: 'src/checkout.ts',
                            line_start: 1,
                            line_end: 5,
                            symbol: 'chargeUser',
                            recommendation: 'Verify req.user.id matches userId.'
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
      // Persona B Debate Verifier
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      agreed: [
                        {
                          severity: 'high',
                          confidence: 0.93,
                          category: 'auth',
                          title: 'Missing authorization check in chargeUser',
                          body: 'chargeUser trusts req.body.userId without verifying the authenticated session.',
                          file: 'src/checkout.ts',
                          line_start: 1,
                          line_end: 5,
                          symbol: 'chargeUser',
                          recommendation: 'Verify req.user.id matches userId.',
                          reviewer_argument: 'Caller can charge arbitrary userId.',
                          skeptic_argument: 'Confirmed in diff: no auth guard exists.',
                          resolution_note: 'Agreed High severity.'
                        }
                      ],
                      contested: [],
                      refuted_count: 0
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const aiClient = new ByokAiClient({
      provider: 'gemini',
      apiKey: 'mock-key',
      model: 'gemini-2.5-pro',
      fetchImpl: mockFetch
    });

    const engine = new CodePulseReviewEngine(db);
    const result = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpRepo,
      target: 'local_uncommitted',
      mode: 'debate',
      enableExternalSast: false,
      aiClient
    });

    // Strict schema check
    ReviewOutputSchema.parse(result);
    assert.equal(aiCallCount, 2);
    assert.equal(result.verdict, 'needs-attention');
    assert.equal(result.merge_gate.passed, false);
    assert.ok(result.findings.some((f) => f.rule_id === 'CP-SQL-001'));
    assert.ok(result.findings.some((f) => f.debate?.status === 'agreed'));

    // Safe Markdown export
    const mdPath = await saveMarkdownReport({
      exportRoot: exportDir,
      output: result,
      context: {
        repoName: 'shop-api',
        branch: 'feat/checkout',
        mode: 'debate',
        target: 'local_uncommitted'
      }
    });
    const savedMd = await fs.readFile(mdPath, 'utf8');
    assert.ok(savedMd.includes('CodePulse Review Report'));
    assert.ok(savedMd.includes('CP-SQL-001'));

    // Traversal block test
    await assert.rejects(
      () =>
        saveMarkdownReport({
          exportRoot: exportDir,
          relativeTarget: '../outside.md',
          output: result,
          context: { repoName: 'shop-api', mode: 'debate', target: 'local_uncommitted' }
        }),
      /Path traversal blocked/
    );
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
