import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ByokAiClient,
  CodePulseDatabase,
  getProviderMaxBatchChars,
  partitionFilesIntoTokenBatches,
  resolveAiClientForStage,
  scanMainBranch
} from '../index.js';

test('pollinations-free enforces 11,500-char prompt batch ceiling and covers 100% of files cleanly', async () => {
  assert.equal(getProviderMaxBatchChars('pollinations-free'), 11_500);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-poll-cap-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    const files: string[] = [];
    for (let i = 0; i < 6; i++) {
      const rel = `src/mod${i}.ts`;
      files.push(rel);
      const body = Array.from({ length: 120 }, (_, ln) => `export function fn_${i}_${ln}(x: number) { return x + ${ln}; }`).join('\n');
      await fs.writeFile(path.join(tmpDir, rel), body, 'utf8');
    }

    const res = await partitionFilesIntoTokenBatches(tmpDir, files, [], {
      provider: 'pollinations-free',
      auditDepth: 'standard'
    });
    assert.ok(res.batches.length >= 2, 'Should partition across multiple <=11.5k batches');
    const seenFiles = new Set<string>();
    for (const b of res.batches) {
      const joined = b.files.map((f) => f.snippet).join('\n\n');
      assert.ok(joined.length <= 9_300, `Batch char size ${joined.length} exceeded safe pollinations code budget`);
      for (const f of b.files) seenFiles.add(f.file);
    }
    assert.equal(seenFiles.size, 6, '100% of eligible files must remain covered');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('ByokAiClient auto-bisects HTTP 413 PAYLOAD_TOO_LARGE into halves & merges JSON findings + supports ordered fallbackChain', async () => {
  let calls = 0;
  const client413 = new ByokAiClient({
    provider: 'pollinations-free',
    model: 'openai-fast',
    maxRetries: 0,
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> };
      const userText = body.messages?.[1]?.content ?? '';
      if (userText.length > 3_500) {
        return new Response('PAYLOAD_TOO_LARGE', { status: 413 });
      }
      const marker = userText.includes('ALPHA') ? 'ALPHA_FINDING' : 'BETA_FINDING';
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ findings: [{ title: marker, file: 'src/a.ts', line_start: 1 }] }) } }],
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
        }),
        { status: 200 }
      );
    }) as typeof fetch
  });

  const oversizedUser = `### src/alpha.ts\n${'ALPHA '.repeat(450)}\n### src/beta.ts\n${'BETA '.repeat(450)}`;
  const out = await client413.complete({
    systemPrompt: 'Audit JSON',
    userPrompt: oversizedUser,
    jsonMode: true
  });
  assert.ok(calls >= 3, `Expected initial 413 + 2 bisected retries, got ${calls}`);
  const parsed = JSON.parse(out.text) as { findings: Array<{ title: string }> };
  assert.equal(parsed.findings.length, 2);
  assert.ok(parsed.findings.some((f) => f.title === 'ALPHA_FINDING'));
  assert.ok(parsed.findings.some((f) => f.title === 'BETA_FINDING'));

  // Ordered fallback chain: primary 429 -> secondary 503 -> tertiary 200
  const chainOrder: string[] = [];
  const mockChainFetch = (async (input: string | URL | Request) => {
    const u = String(input);
    chainOrder.push(u);
    if (u.includes('groq')) return new Response('rate limited', { status: 429 });
    if (u.includes('mistral')) return new Response('unavailable', { status: 503 });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
  }) as typeof fetch;

  const chainClient = new ByokAiClient({
    provider: 'groq',
    apiKey: 'gsk_test123',
    model: 'llama-3.3-70b-versatile',
    maxRetries: 0,
    fetchImpl: mockChainFetch,
    fallbackChain: [
      { provider: 'mistral', apiKey: 'mis_test', model: 'codestral-latest', fetchImpl: mockChainFetch },
      { provider: 'openai', apiKey: 'sk_test', model: 'gpt-4.1-mini', baseUrl: 'https://openai-tertiary.mock/v1', fetchImpl: mockChainFetch }
    ]
  });
  const fbOut = await chainClient.complete({ systemPrompt: 's', userPrompt: 'u' });
  assert.equal(fbOut.usedFallback, true);
  assert.equal(fbOut.provider, 'openai');
  assert.equal(chainOrder.length, 3);
});

test('Smart Hybrid Stage Routing dispatches Stage 2 Discovery vs Stage 3/4 Verifier independently', async () => {
  const seenModels: string[] = [];
  const makeClient = (tag: string, model: string) =>
    new ByokAiClient({
      provider: 'openai-compatible',
      apiKey: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model,
      maxRetries: 0,
      fetchImpl: (async () => {
        seenModels.push(tag);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    findings: tag === 'discovery' ? [{ severity: 'high', file: 'src/app.ts', line_start: 1, title: 'Found by discovery' }] : [],
                    agreed: [],
                    contested: [],
                    refuted_ids: []
                  })
                }
              }
            ]
          }),
          { status: 200 }
        );
      }) as typeof fetch
    });

  const discovery = makeClient('discovery', 'bulk-fast');
  const verifier = makeClient('verifier', 'deep-verifier');
  assert.equal(resolveAiClientForStage('verifier', discovery, { verifier: verifier.config })?.config.model, 'deep-verifier');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-hybrid-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'app.ts'), 'export function hi(x: string) { return x; }\n', 'utf8');
    const repo = db.upsertRepo({ name: 'hybrid', localPath: tmpDir, defaultBranch: 'main' });
    await scanMainBranch(db, {
      repoId: repo.id,
      repoPath: tmpDir,
      mode: 'comprehensive',
      auditDepth: 'standard',
      forceFullRescan: true,
      executeTests: false,
      enableOsv: false,
      includeSeoGeo: false,
      aiClient: discovery,
      aiClientsByStage: { discovery, verifier }
    });
    assert.ok(seenModels.includes('discovery'));
    assert.ok(seenModels.includes('verifier'));
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
