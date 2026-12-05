import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CodePulseDatabase } from '@codepulse-oss/core';
import { JobQueueManager } from '../queue.js';
import { createCodePulseMcpServer } from '../server.js';

test('MCP Server exposes all 16 tools and executes PageRank, circular deps, layer violations, call hierarchy & SBOM', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-mcp-v31-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await fs.mkdir(path.join(tmpRepo, 'src', 'a'), { recursive: true });
    await fs.mkdir(path.join(tmpRepo, 'src', 'b'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, 'package-lock.json'),
      JSON.stringify({ name: 'mcp-v31', lockfileVersion: 3, packages: { 'node_modules/chalk': { version: '5.3.0', license: 'MIT' } } }),
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, '.codepulse.yml'),
      `architecture:\n  forbidCircular: true\n  rules:\n    - name: no-a-to-b\n      from: "^src/a/"\n      to: "^src/b/"\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'a', 'entry.ts'),
      `import { coreWork } from '../b/core.js';\nexport function runEntry() { return coreWork(); }\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'b', 'core.ts'),
      `import { runEntry } from '../a/entry.js';\nexport function coreWork() { return typeof runEntry === 'function' ? 1 : 0; }\n`,
      'utf8'
    );

    const queue = new JobQueueManager(db, 2);
    const server = createCodePulseMcpServer({ db, queue, defaultRepoPath: tmpRepo });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'mcp-v31-test', version: '1.0.0' }, { capabilities: {} });

    await server.connect(serverTransport);
    await client.connect(clientTransport);

    const toolsList = await client.listTools();
    assert.equal(toolsList.tools.length, 16);

    const readJson = (res: unknown) => {
      const r = res as { content?: Array<{ type: string; text?: string }> };
      return JSON.parse(r.content?.find((c) => c.type === 'text')?.text ?? '{}');
    };

    const cycles = readJson(await client.callTool({ name: 'find_circular_deps', arguments: { repoPath: tmpRepo } }));
    assert.ok(cycles.cycleCount >= 1);

    const layers = readJson(await client.callTool({ name: 'detect_layer_violations', arguments: { repoPath: tmpRepo } }));
    assert.ok(layers.violationCount >= 1);

    const hierarchy = readJson(await client.callTool({ name: 'get_symbol_call_hierarchy', arguments: { repoPath: tmpRepo, symbol: 'coreWork' } }));
    assert.ok(hierarchy.definitions.length >= 1);

    const sbom = readJson(await client.callTool({ name: 'generate_sbom', arguments: { repoPath: tmpRepo, format: 'cyclonedx' } }));
    assert.equal(sbom.componentCount, 1);

    const prMap = readJson(await client.callTool({ name: 'get_repo_pagerank_map', arguments: { repoPath: tmpRepo } }));
    assert.ok(prMap.mapText.includes('PageRank'));

    await client.close();
    await server.close();
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true });
  }
});
