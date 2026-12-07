import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ByokAiClient,
  CodePulseDatabase,
  TreeSitterGraphIndexer,
  alignBudgetForScanMode,
  generateProjectDocs,
  getRepoHookStatus,
  installGitHooks,
  loadCachedProjectDocs,
  partitionFilesIntoTokenBatches,
  runGlobalCrossModuleSynthesisPass,
  runIndependentVerifierStage,
  uninstallGitHooks,
  type ReviewFinding
} from '../index.js';

function makeCandidateFinding(id: string, file: string, title: string, line = 2): ReviewFinding {
  return {
    id,
    severity: 'high',
    confidence: 0.85,
    category: 'security',
    title,
    body: 'Potential vulnerability candidate needing independent verification.',
    file,
    line_start: line,
    line_end: line,
    rule_id: 'CP-TEST-01',
    source: 'ai',
    reachability: 'external_reachable',
    call_path: [file],
    blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: 'Validate and sanitize input.',
    status: 'open'
  };
}

test('v3.1.3 Pipeline Stages: sub-batching >8 files, dynamic comprehensive budget, Agent-2 tool verifier, Docs cache & Git hooks', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v313-core-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpRepo, 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'services'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, '.git', 'hooks'), { recursive: true });

    // Create 14 source files (>8 cap) so sub-batching must include every single one
    const createdFiles: string[] = [];
    for (let i = 1; i <= 14; i++) {
      const rel = `src/services/mod_${String(i).padStart(2, '0')}.ts`;
      createdFiles.push(rel);
      await fs.writeFile(
        path.join(tmpRepo, rel),
        `export function runService${i}(input: string) {\n  // helper comment ${i}\n  return input.trim() + '_ok_${i}';\n}\n`,
        'utf8'
      );
    }
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'routes', 'checkout.ts'),
      `import { runService1 } from '../services/mod_01.js';\n// POST /api/checkout\nexport function handleCheckout(req: { id: string }) {\n  return runService1(req.id);\n}\n`,
      'utf8'
    );
    createdFiles.push('src/routes/checkout.ts');

    // 1. Mock OpenAI-compatible fetch for Stage 3 synthesis + Stage 4 Agent-2 tool-using verifier
    let callCount = 0;
    const seenToolFollowup: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      callCount += 1;
      const bodyObj = JSON.parse(String(init?.body || '{}')) as { messages?: Array<{ content?: string }> };
      const joinedPrompt = (bodyObj.messages || []).map((m) => m.content || '').join('\n');
      seenToolFollowup.push(joinedPrompt);

      let content = '{}';
      if (joinedPrompt.includes('MULTI-HOP COMPOUND VULNERABILITIES')) {
        content = JSON.stringify({
          findings: [
            {
              severity: 'high',
              confidence: 0.91,
              category: 'architecture',
              title: 'Cross-module auth boundary bypass across checkout route',
              body: 'Checkout route delegates directly without session verification.',
              file: 'src/routes/checkout.ts',
              line_start: 3,
              line_end: 4,
              recommendation: 'Enforce requireAuth middleware.'
            }
          ]
        });
      } else if (joinedPrompt.includes('Stage 4 Independent Verifier Agent') && callCount === 2) {
        // Agent-2 requests a real read-only tool inspection on Turn 1
        content = JSON.stringify({
          tool_calls: [{ tool: 'read_file_lines', file: 'src/routes/checkout.ts', line_start: 1, line_end: 10 }],
          agreed: [],
          contested: [],
          refuted_ids: []
        });
      } else {
        content = JSON.stringify({
          agreed: [
            {
              id: 'cand-verify',
              file: 'src/routes/checkout.ts',
              line_start: 2,
              title: 'Verified auth issue',
              severity: 'high',
              confidence: 0.97,
              category: 'security',
              body: 'Confirmed unguarded route entry in checkout.ts',
              recommendation: 'Enforce authentication check.',
              resolution_note: 'Confirmed unguarded route entry in checkout.ts'
            }
          ],
          contested: [],
          refuted_ids: ['cand-refute'],
          refuted_count: 1
        });
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 450, completion_tokens: 180, total_tokens: 630 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const aiClient = new ByokAiClient({
      provider: 'openai',
      apiKey: 'sk-test-local-mock',
      model: 'gpt-4o-mini',
      fetchImpl: mockFetch
    });

    alignBudgetForScanMode(aiClient, { mode: 'comprehensive', filesCount: 120 });
    assert.ok(aiClient.budgeter.maxTokensPerJob >= 250_000);

    // 2. Partition all 15 files with small batch file cap -> 0 files silently dropped
    const repo = db.upsertRepo({ name: 'v313-demo', localPath: tmpRepo });
    await new TreeSitterGraphIndexer(db).indexRepository(repo.id, tmpRepo);
    const nodes = db.getAstNodesForRepo(repo.id);
    const edges = db.getAstEdgesForRepo(repo.id);

    const { batches, eligibleFilesCount } = await partitionFilesIntoTokenBatches(tmpRepo, createdFiles, [], {
      maxFilesPerBatch: 6,
      targetBatchTokens: 4000
    });
    assert.equal(eligibleFilesCount, 15);
    assert.ok(batches.length >= 3);
    const batchedFiles = batches.flatMap((b) => b.files);
    assert.equal(batchedFiles.length, 15);

    // 3. Stage 3 Global Cross-Module Synthesis pass
    const synth = await runGlobalCrossModuleSynthesisPass({
      aiClient,
      repoId: repo.id,
      repoPath: tmpRepo,
      repoName: 'v313-demo',
      nodes,
      edges,
      sliceSummaries: [
        {
          name: 'core-services',
          domain: 'backend',
          fileCount: 14,
          files: createdFiles.slice(0, 14),
          riskScore: 72
        }
      ],
      candidates: [],
      blastLookup: () => undefined
    });
    assert.equal(synth.findings.length, 1);
    assert.ok(synth.findings[0]!.title.includes('Cross-module'));

    // 4. Stage 4 Tool-Using Independent Verifier Agent
    const verified = await runIndependentVerifierStage({
      aiClient,
      repoPath: tmpRepo,
      nodes,
      edges,
      candidates: [
        makeCandidateFinding('cand-verify', 'src/routes/checkout.ts', 'Verified auth issue'),
        makeCandidateFinding('cand-refute', 'src/services/mod_01.ts', 'Refuted false positive')
      ]
    });
    assert.equal(verified.verifiedCount, 1);
    assert.equal(verified.refutedCount, 1);
    assert.ok(seenToolFollowup.some((p) => p.includes('handleCheckout')));
    const confirmed = verified.verifiedFindings.find((f) => f.id === 'cand-verify');
    assert.equal(confirmed?.debate?.status, 'agreed');
    assert.ok(confirmed?.debate?.resolution_note?.includes('✓ Verified by Agent-2'));
    assert.equal(verified.verifiedFindings.some((f) => f.id === 'cand-refute'), false);

    // 5. All 5 Project Docs including SEQUENCE_FLOW.md generated & reloaded via loadCachedProjectDocs
    const docsDir = path.join(tmpRepo, '.codepulse', 'docs');
    const docs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath: tmpRepo,
      repoName: 'v313-demo',
      outputDir: docsDir
    });
    assert.ok(docs.sequenceDiagramMd.includes('sequenceDiagram'));
    assert.ok(docs.writtenFiles.some((f) => f.endsWith('SEQUENCE_FLOW.md')));
    const reloaded = await loadCachedProjectDocs(docsDir);
    assert.ok(reloaded !== null);
    assert.equal(reloaded!.sequenceDiagramMd, docs.sequenceDiagramMd);
    assert.equal(reloaded!.architectureMd, docs.architectureMd);

    // 5b. Next.js (group)/[slug] routes never emit unescaped []() inside Mermaid diagrams
    await fs.mkdir(path.join(tmpRepo, 'src', 'app', '(storefront)', 't', '[slug]'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'app', '(storefront)', 't', '[slug]', 'page.tsx'),
      'export default function Page() { return <main>Tenant</main>; }\n',
      'utf8'
    );
    await new TreeSitterGraphIndexer(db).indexRepository(repo.id, tmpRepo);
    const nextDocs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath: tmpRepo,
      repoName: 'next-storefront'
    });
    assert.equal(/\[slug\]|\(storefront\)/.test(nextDocs.sequenceDiagramMd), false);
    assert.equal(/call codepulseOpenFromDiagram\("[^"]*\[/.test(nextDocs.architectureMd), false);

    // 6. Git Hook Manager install / inspect / uninstall
    const before = await getRepoHookStatus(tmpRepo);
    assert.equal(before.hasGitDir, true);
    assert.equal(before.preCommitInstalled, false);
    const installed = await installGitHooks(tmpRepo, 'pre-commit');
    assert.deepEqual(installed, ['.git/hooks/pre-commit']);
    const afterInstall = await getRepoHookStatus(tmpRepo);
    assert.equal(afterInstall.preCommitInstalled, true);
    const removed = await uninstallGitHooks(tmpRepo);
    assert.deepEqual(removed, ['.git/hooks/pre-commit']);
    const afterUninstall = await getRepoHookStatus(tmpRepo);
    assert.equal(afterUninstall.preCommitInstalled, false);
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
