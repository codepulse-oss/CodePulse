import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  TokenBudgeter,
  buildContributorsRegistryFromGit,
  chunkFileWithLineWindows,
  explainFindingLikeImNew,
  generatePrGuaranteeReceipt,
  runArchitectureAndI18nAudit,
  runBugVariantHunter,
  runCrossFileTaintTracker,
  runDataIntegrityScanner,
  runIndependentVerifierStage,
  runLlmSecurityScanner,
  runLogicRaceIdorScanner,
  runPassiveDastAndClientLibAudit,
  runSqlAndRlsAudit,
  runTestSuiteAudit,
  verifyProposedPatchDiff,
  type ReviewFinding
} from '../index.js';

test('v3.2.0: full-file overlapping line-window chunking preserves lines past 10k chars', () => {
  const bigLines = Array.from({ length: 620 }, (_, i) => `export const lineValue_${i + 1} = "${'x'.repeat(40)}";`).join('\n');
  const chunks = chunkFileWithLineWindows('src/big.ts', bigLines, { windowLines: 250, overlapLines: 20 });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks[0]!.startLine, 1);
  assert.equal(chunks[0]!.endLine, 250);
  assert.equal(chunks[1]!.startLine, 231);
  assert.ok(chunks[chunks.length - 1]!.snippet.includes('[L0620]'));
});

test('v3.2.0: chunked Stage-4 verifier validates more than 30 findings without truncation cap', async () => {
  const candidates: ReviewFinding[] = Array.from({ length: 42 }, (_, idx) => ({
    id: `cand-${idx}`,
    severity: idx < 5 ? 'critical' : 'high',
    tier: 'Important / Major',
    confidence: 0.85,
    category: 'security',
    title: `Candidate ${idx}`,
    body: 'Suspicious flow detected.',
    file: 'src/app.ts',
    line_start: idx + 1,
    line_end: idx + 1,
    source: 'ai',
    blast_radius: { risk_score: 60, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: 'Fix input handling.',
    status: 'open'
  }));

  let calls = 0;
  const mockAi = new ByokAiClient({
    provider: 'openai-compatible',
    apiKey: 'mock-key',
    model: 'mock-model',
    baseUrl: 'http://127.0.0.1:9999/v1',
    fetchImpl: (async (_url, init) => {
      calls++;
      const parsed = JSON.parse(String(init?.body || '{}')) as { messages?: Array<{ content?: string }> };
      const u = parsed.messages?.[1]?.content ?? '';
      const ids = Array.from(u.matchAll(/"id":\s*"(cand-\d+)"/g)).map((m) => m[1]!);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  agreed: ids.map((id) => ({ id, resolution_note: 'Confirmed' })),
                  contested: [],
                  refuted_ids: []
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch
  });

  const res = await runIndependentVerifierStage({
    aiClient: mockAi,
    repoPath: process.cwd(),
    nodes: [],
    edges: [],
    candidates,
    batchSize: 25
  });

  assert.equal(calls, 2);
  assert.equal(res.verifiedCount, 42);
  assert.equal(res.verifiedFindings.length, 42);
});

test('v3.2.0: TokenBudgeter unlimited mode (0) & SQLite scan_checkpoints persist/resume cleanly', () => {
  const budgeter = new TokenBudgeter(120_000);
  budgeter.adjustDynamicJobBudget(500_000, 0);
  assert.equal(budgeter.maxTokensPerJob, 0);
  assert.equal(budgeter.canAfford(9_999_999), true);

  const db = new CodePulseDatabase(':memory:');
  try {
    const repo = db.upsertRepo({ name: 'cp-test', localPath: process.cwd() });
    db.upsertScanCheckpoint({
      repoId: repo.id,
      mode: 'comprehensive',
      auditDepth: 'exhaustive_fortress',
      chunkKey: 'core:2A:b1',
      filePath: 'src/index.ts',
      startLine: 1,
      endLine: 250,
      findings: [],
      tokensUsed: 1200
    });
    const list = db.getCompletedCheckpoints(repo.id, 'comprehensive', 'exhaustive_fortress');
    assert.equal(list.length, 1);
    assert.equal(list[0]!.chunkKey, 'core:2A:b1');
    assert.equal(db.clearScanCheckpoints(repo.id, 'comprehensive', 'exhaustive_fortress'), 1);
  } finally {
    db.close();
  }
});

test('v3.2.0: specialized SQL/RLS, Data Integrity, Taint, OWASP LLM, Race/IDOR, Variant, Arch Auto-Split & Fix-Review engines', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-v320-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'supabase'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'supabase', '001.sql'),
      `CREATE FUNCTION public.elevate(p_user_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN UPDATE u SET admin=true WHERE id=p_user_id; END; $$;
       GRANT EXECUTE ON FUNCTION public.elevate(uuid) TO authenticated;
       CREATE POLICY open_all ON accounts USING (true);`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'orders.ts'),
      `export async function calcTotal(db: any, req: any) {
        const { data, error } = await db.from('orders').select('total').limit(25);
        await cache.set('orders', data.slice(0, 10));
        return data.reduce((a: number, r: any) => a + r.total, 0);
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'exec.ts'),
      `import { execSync } from 'node:child_process';
      export function runCmd(req: any) { const target = req.query.cmd; return execSync('ls ' + target); }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'ai.ts'),
      `export async function ask(req: any, llm: any) {
        const systemPrompt = \`Prompt \${req.body.userPrompt}\`;
        const modelOutput = await llm.complete({ systemPrompt });
        return eval(modelOutput.text);
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'wallet.ts'),
      `export async function charge(db: any, req: any) {
        const acct = await db.from('wallets').select('balance').eq('id', req.params.id).findUnique();
        if (acct.balance >= 10) {
          await db.from('wallets').update({ balance: acct.balance - 10 });
        }
      }`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'clone.ts'),
      `import { execSync } from 'node:child_process';
      export function runOther(x: string) { return execSync('cat ' + x); }`,
      'utf8'
    );

    const files = ['supabase/001.sql', 'src/orders.ts', 'src/exec.ts', 'src/ai.ts', 'src/wallet.ts', 'src/clone.ts'];

    const sqlRes = await runSqlAndRlsAudit({ repoPath: tmpDir, files });
    assert.ok(sqlRes.some((f) => f.rule_id === 'CP-SQL-RPC-001'));
    assert.ok(sqlRes.some((f) => f.rule_id === 'CP-SQL-RLS-001'));

    const diRes = await runDataIntegrityScanner({ repoPath: tmpDir, files });
    assert.ok(diRes.some((f) => f.rule_id === 'CP-REL-SWALLOW-ERR'));
    assert.ok(diRes.some((f) => f.rule_id === 'CP-DATA-AGG-LIMIT'));
    assert.ok(diRes.some((f) => f.rule_id === 'CP-PERF-PARTIAL-CACHE'));

    const taintRes = await runCrossFileTaintTracker({ repoPath: tmpDir, files, nodes: [], edges: [] });
    assert.ok(taintRes.some((f) => f.rule_id === 'CP-TAINT-CWE-78' && (f.call_path?.length ?? 0) >= 2));

    const llmRes = await runLlmSecurityScanner({ repoPath: tmpDir, files });
    assert.ok(llmRes.some((f) => f.rule_id === 'CP-LLM-01'));
    assert.ok(llmRes.some((f) => f.rule_id === 'CP-LLM-05'));

    const raceRes = await runLogicRaceIdorScanner({ repoPath: tmpDir, files });
    assert.ok(raceRes.some((f) => f.rule_id === 'CP-RACE-TOCTOU'));
    assert.ok(raceRes.some((f) => f.rule_id === 'CP-AUTH-IDOR'));

    const varRes = await runBugVariantHunter({ repoPath: tmpDir, files, confirmedFindings: taintRes });
    assert.ok(varRes.variants.some((v) => v.title.includes('Variant Clone Detected')));

    const archRes = await runArchitectureAndI18nAudit({
      repoPath: tmpDir,
      files,
      nodes: [],
      edges: []
    });
    assert.ok(archRes.metrics.length > 0);

    const badFix = verifyProposedPatchDiff('a\n'.repeat(30), 'a\n', 'src/test.ts');
    assert.equal(badFix.ok, false);
    const goodFix = verifyProposedPatchDiff('const a = 1;', 'const a = 2;', 'src/test.ts');
    assert.equal(goodFix.ok, true);

    const dastRes = await runPassiveDastAndClientLibAudit({
      url: new URL('https://example.com/'),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' },
      setCookies: ['sid=abc123; Path=/'],
      rawHtml: '<html><script src="https://cdn.example.com/jquery-3.4.1.min.js"></script></html>',
      airGapMode: false
    });
    assert.ok(dastRes.corsMisconfigured);
    assert.ok(dastRes.cookieIssues.length === 1);
    assert.ok(dastRes.vulnerableClientLibs.some((l) => l.library === 'jQuery'));

    const tsRes = await runTestSuiteAudit({
      repoPath: tmpDir,
      files,
      nodes: [],
      edges: [],
      executeTests: false
    });
    assert.ok(tsRes.untestedRiskFiles.length > 0);

    const receipt = generatePrGuaranteeReceipt({
      repoName: 'demo',
      headRef: 'feat/test',
      baseRef: 'main',
      output: {
        verdict: 'needs-attention',
        summary: 'summary',
        merge_gate: { passed: false, blockers_count: 1, high_count: 1, reason: 'open blockers' },
        findings: taintRes,
        next_steps: []
      },
      selectiveTestsPassed: true,
      passiveDastChecked: true
    });
    assert.ok(receipt.markdown.includes('CodePulse PR Guarantee Receipt'));

    for (const lang of ['en', 'ar', 'es', 'fr', 'de', 'zh', 'ja', 'pt', 'ko']) {
      const exp = await explainFindingLikeImNew({ finding: taintRes[0]!, lang });
      assert.equal(exp.lang, lang);
      assert.ok(exp.whatHappens.length > 5);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v3.2.0: contributors registry deduplicates handles & sorts chronologically Oldest -> Newest', async () => {
  const reg = await buildContributorsRegistryFromGit(process.cwd());
  assert.equal(reg.sortOrder, 'oldest_to_newest');
  assert.ok(reg.contributors.length >= 1);
  const handles = reg.contributors.map((c) => c.canonicalHandle);
  assert.equal(new Set(handles).size, handles.length);
  for (let i = 1; i < reg.contributors.length; i++) {
    assert.ok(
      new Date(reg.contributors[i - 1]!.firstCommitAt).getTime() <=
        new Date(reg.contributors[i]!.firstCommitAt).getTime()
    );
  }
});
