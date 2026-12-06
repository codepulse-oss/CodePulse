import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  CodePulseReviewEngine,
  runGlobalCrossModuleSynthesisPass,
  type ReviewFinding
} from '../index.js';
import { readTextLinesStreaming } from '../utils/platform.js';

test('v3.2.4 unlimited engine streams >2MB source files line-by-line instead of silently skipping them', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v324-bigfile-'));
  try {
    const bigFilePath = path.join(tmpDir, 'massive-module.ts');
    const padLine = '// padding comment to cross 2MB without truncation cap safely 0123456789abcdef\n';
    const repeatCount = Math.ceil(2_150_000 / Buffer.byteLength(padLine, 'utf8'));
    const tailVuln = "export function tailSql(db: any, id: string) { return db.query(`SELECT * FROM t WHERE id = '${id}'`); }\n";
    await fs.writeFile(bigFilePath, padLine.repeat(repeatCount) + tailVuln, 'utf8');

    const stat = await fs.stat(bigFilePath);
    assert.ok(stat.size > 2_000_000, `Expected > 2MB file, got ${stat.size}`);

    const streamed = await readTextLinesStreaming(bigFilePath, stat.size);
    assert.ok(streamed && streamed.length >= repeatCount);
    assert.ok(streamed.some((l) => l.includes('tailSql')));

    // Verify NUL binary files still return null immediately
    const binPath = path.join(tmpDir, 'blob.bin');
    await fs.writeFile(binPath, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01]));
    assert.equal(await readTextLinesStreaming(binPath, 6), null);

    // Run CodePulseReviewEngine in comprehensive mode (no AI) over the >2MB file directory
    const db = new CodePulseDatabase(':memory:');
    const repo = db.upsertRepo({ name: 'big-repo', localPath: tmpDir });
    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath: tmpDir,
      target: 'directory',
      mode: 'comprehensive',
      auditDepth: 'exhaustive_fortress',
      enableOsv: false,
      enableExternalSast: false
    });
    assert.ok(out.findings.length > 0 && out.summary.length > 0);
    db.close();
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v3.2.4 runGlobalCrossModuleSynthesisPass paginates >120 candidate findings cleanly with zero 120-item cutoff', async () => {
  const seenPages: string[] = [];
  const seenFindingTitles = new Set<string>();

  const client = new ByokAiClient({
    provider: 'openai',
    apiKey: 'sk-test-dummy-1234567890',
    model: 'gpt-4o-mini',
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> };
      const userMsg = payload.messages?.find((m) => m.content?.includes('SUMMARY:'))?.content ?? '';
      const jsonMatch = userMsg.match(/SUMMARY:\n([\s\S]*?)\n\nPAGERANK MAP:/);
      const parsedSummary = JSON.parse(jsonMatch?.[1] ?? '{}') as {
        digestPage?: string;
        existingFindingsDigest?: Array<{ title: string }>;
      };
      if (parsedSummary.digestPage) seenPages.push(parsedSummary.digestPage);
      for (const item of parsedSummary.existingFindingsDigest ?? []) {
        seenFindingTitles.add(item.title);
      }
      const pageNum = seenPages.length;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  findings: [
                    {
                      severity: 'high',
                      confidence: 0.9,
                      category: 'architecture',
                      title: `Cross-Module Finding Page ${pageNum}`,
                      body: `Observed across page ${pageNum}`,
                      file: `src/mod-${pageNum}.ts`,
                      line_start: 10,
                      line_end: 14
                    }
                  ]
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
  });

  const candidates: ReviewFinding[] = Array.from({ length: 250 }, (_, idx) => ({
    id: `f-${idx}`,
    severity: 'medium',
    tier: 'Minor',
    confidence: 0.8,
    category: 'logic',
    title: `Candidate Issue #${idx}`,
    body: `Body #${idx}`,
    file: `src/file-${idx}.ts`,
    line_start: idx + 1,
    line_end: idx + 1,
    source: 'sast',
    blast_radius: { risk_score: 20, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: 'Review candidate issue.',
    status: 'open'
  }));

  const res = await runGlobalCrossModuleSynthesisPass({
    aiClient: client,
    repoId: 'r-1',
    repoPath: process.cwd(),
    repoName: 'test-repo',
    nodes: [],
    edges: [],
    sliceSummaries: [{ name: 'api', domain: 'api', fileCount: 10, files: ['src/file-0.ts'], riskScore: 60 }],
    candidates,
    blastLookup: () => undefined
  });

  assert.deepEqual(seenPages, ['1/3', '2/3', '3/3']);
  assert.equal(seenFindingTitles.size, 250);
  assert.ok(seenFindingTitles.has('Candidate Issue #249'));
  assert.equal(res.findings.length, 3);
});
