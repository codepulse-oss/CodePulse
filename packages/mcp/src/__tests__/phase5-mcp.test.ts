import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CodePulseDatabase, runCommand } from '@codepulse-oss/core';
import {
  JobQueueManager,
  createCodePulseMcpServer,
  detectInstalledPlatforms,
  handleMcpHttpRequest,
  installAgentBridges,
  resolveMcpInvocation
} from '../index.js';

test('MCP closed-loop workflow: start_scan -> wait_for_scan -> get_scan_result -> fix -> revalidate_findings -> PASS', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-mcp-e2e-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'test@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Test'], { cwd: tmpRepo });

    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpRepo, 'src', 'app.ts'), 'export const v = 1;\n', 'utf8');
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'init'], { cwd: tmpRepo });

    // Agent writes vulnerable code locally
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'users.ts'),
      `export function findUser(db: any, id: string) {
  return db.query(\`SELECT * FROM users WHERE id = \${id}\`);
}
`,
      'utf8'
    );

    const queue = new JobQueueManager(db, 3);
    const mcpServer = createCodePulseMcpServer({ db, queue, defaultRepoPath: tmpRepo });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await mcpServer.connect(serverTransport);
    const client = new Client({ name: 'test-agent', version: '1.0.0' }, { capabilities: {} });
    await client.connect(clientTransport);

    const readToolText = (res: Record<string, unknown>) =>
      (res.content as Array<{ text: string }>)[0]!.text;

    // 1. start_scan
    const startRes = await client.callTool({
      name: 'start_scan',
      arguments: { target: 'local_uncommitted', mode: 'fast', repoPath: tmpRepo }
    });
    const startJson = JSON.parse(readToolText(startRes));
    assert.ok(startJson.jobId);

    // 2. wait_for_scan
    const waitRes = await client.callTool({
      name: 'wait_for_scan',
      arguments: { jobId: startJson.jobId, timeoutMs: 30_000 }
    });
    const waitJson = JSON.parse(readToolText(waitRes));
    assert.equal(waitJson.status, 'completed');
    assert.equal(waitJson.merge_gate_passed, false);

    // 3. get_scan_result
    const resultRes = await client.callTool({
      name: 'get_scan_result',
      arguments: { jobId: startJson.jobId, onlyOpen: true }
    });
    const resultJson = JSON.parse(readToolText(resultRes));
    assert.ok(resultJson.findings.some((f: { rule_id?: string }) => f.rule_id === 'CP-SQL-001'));

    // 4. Agent fixes the SQL injection
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'users.ts'),
      `export function findUser(db: any, id: string) {
  return db.query('SELECT * FROM users WHERE id = $1', [id]);
}
`,
      'utf8'
    );

    // 5. revalidate_findings
    const revalRes = await client.callTool({
      name: 'revalidate_findings',
      arguments: { target: 'local_uncommitted', repoPath: tmpRepo, baseScanId: startJson.jobId }
    });
    const revalJson = JSON.parse(readToolText(revalRes));
    assert.ok(revalJson.verifiedFixedIds.length >= 1);
    assert.equal(revalJson.output.merge_gate.passed, true);

    await client.close();
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('Universal Agent Bridge detects platforms and supports safe --dry-run installation', async () => {
  const platforms = await detectInstalledPlatforms(process.cwd());
  assert.ok(platforms.length >= 8);
  assert.ok(platforms.some((p) => p.platform === 'antigravity'));
  assert.ok(platforms.some((p) => p.platform === 'cursor'));
  assert.ok(platforms.some((p) => p.platform === 'claude-code'));

  const dry = await installAgentBridges({
    platforms: ['cursor', 'antigravity'],
    dryRun: true
  });
  assert.equal(dry.filter((r) => r.action === 'dry_run').length, 2);

  // When codepulse is not on PATH, fallback resolves [process.execPath, <abs cli/dist/index.js>, "mcp", "--stdio"]
  const fallback = await resolveMcpInvocation({ forceAbsoluteFallback: true });
  assert.equal(fallback.command, process.execPath);
  assert.equal(fallback.args[1], 'mcp');
  assert.equal(fallback.args[2], '--stdio');
  assert.ok(path.isAbsolute(fallback.args[0]!));
});

test('Streamable HTTP /mcp handler serves MCP initialize and tools/list over HTTP POST', async () => {
  const db = new CodePulseDatabase(':memory:');
  const queue = new JobQueueManager(db, 2);
  const srv = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const parsed = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    await handleMcpHttpRequest({ db, queue }, req, res, parsed);
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address() as { port: number };
  const mcpUrl = `http://127.0.0.1:${addr.port}/mcp`;

  try {
    const initRes = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'http-test', version: '1.0.0' }
        }
      })
    });
    assert.equal(initRes.status, 200);
    const initJson = (await initRes.json()) as { result?: { serverInfo?: { name?: string } } };
    assert.equal(initJson.result?.serverInfo?.name, 'codepulse');

    const toolsRes = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {}
      })
    });
    assert.equal(toolsRes.status, 200);
    const toolsJson = (await toolsRes.json()) as { result?: { tools?: Array<{ name: string }> } };
    const names = (toolsJson.result?.tools ?? []).map((t) => t.name);
    assert.ok(names.includes('start_scan'));
    assert.ok(names.includes('get_blast_radius'));
    assert.ok(names.includes('revalidate_findings'));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    db.close();
  }
});

test('JobQueueManager reconciles leftover zombie jobs on boot and deduplicates active scans', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-queue-v13-'));
  const dbPath = path.join(tmpDir, 'queue.db');
  try {
    await fs.writeFile(path.join(tmpDir, 'index.ts'), 'export const a = 1;\n', 'utf8');
    const db1 = new CodePulseDatabase(dbPath);
    const repo = db1.upsertRepo({ name: 'acme/demo', localPath: tmpDir });
    const zombie = db1.createJob({ repoId: repo.id, target: 'branch_diff', mode: 'debate', prNumber: 9 });
    db1.updateJobProgress(zombie.id, { status: 'running', progress: 25, currentStep: 'Updating Tree-sitter AST graph...' });
    db1.close();

    // Booting JobQueueManager on same SQLite DB must reconcile zombie row to cancelled
    const db2 = new CodePulseDatabase(dbPath);
    const queue = new JobQueueManager(db2, 1);
    const reconciled = db2.getJob(zombie.id)!;
    assert.equal(reconciled.status, 'cancelled');
    assert.ok((reconciled.currentStep ?? '').includes('Interrupted'));

    // Enqueueing duplicate (repoId, target, prNumber) while active/pending returns the existing jobId
    const j1 = queue.enqueueScan({
      repoId: repo.id,
      repoPath: tmpDir,
      target: 'directory',
      mode: 'fast',
      prNumber: 12
    });
    const j2 = queue.enqueueScan({
      repoId: repo.id,
      repoPath: tmpDir,
      target: 'directory',
      mode: 'fast',
      prNumber: 12
    });
    assert.equal(j1.id, j2.id);
    await queue.waitForJob(j1.id, 30_000);
    db2.close();
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
