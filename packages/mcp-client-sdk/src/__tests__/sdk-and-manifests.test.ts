import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodePulseHttpClient } from '../index.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

test('MIT mcp-client-sdk client dispatches scan and revalidation calls cleanly', async () => {
  const calls: string[] = [];
  const client = new CodePulseHttpClient({
    baseUrl: 'http://localhost:4310',
    authToken: 'tok-1',
    fetchImpl: async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ job: { id: 'j1', status: 'queued' }, verifiedFixedIds: ['f1'] }), {
        status: 200
      });
    }
  });

  const started = await client.startScan({ repoPath: '.' });
  assert.equal(started.job.id, 'j1');
  await client.revalidate('r1', 'j1');
  assert.equal(calls.length, 2);
});

test('Licensing, action.yml, server.json, registry manifests, and packaging files are valid', async () => {
  const license = await fs.readFile(path.join(ROOT_DIR, 'LICENSE'), 'utf8');
  assert.ok(license.includes('GNU AFFERO GENERAL PUBLIC LICENSE'));
  assert.ok(license.includes('Version 3, 19 November 2007'));

  const mitTemplateLicense = await fs.readFile(path.join(ROOT_DIR, 'templates', 'LICENSE'), 'utf8');
  assert.ok(mitTemplateLicense.includes('MIT License'));

  const rootPkg = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8')) as { license: string };
  assert.equal(rootPkg.license, 'AGPL-3.0-only');

  const sdkPkg = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'packages', 'mcp-client-sdk', 'package.json'), 'utf8')
  ) as { license: string };
  assert.equal(sdkPkg.license, 'MIT');

  const serverJson = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'server.json'), 'utf8')) as {
    name: string;
    packages: Array<{ identifier: string; transport: { type: string } }>;
  };
  assert.equal(serverJson.name, 'io.github.ymorningstar/codepulse');
  assert.equal(serverJson.packages[0]?.identifier, '@codepulse-oss/cli');
  assert.equal(serverJson.packages[0]?.transport.type, 'stdio');

  const actionYml = await fs.readFile(path.join(ROOT_DIR, 'action.yml'), 'utf8');
  assert.ok(actionYml.includes('using: "composite"'));
  assert.ok(actionYml.includes('merge_gate_passed:'));

  const claudeMkt = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, '.claude-plugin', 'marketplace.json'), 'utf8')
  ) as { plugins: Array<{ name: string; license: string }> };
  assert.equal(claudeMkt.plugins[0]?.name, 'codepulse');
  assert.equal(claudeMkt.plugins[0]?.license, 'AGPL-3.0-only');

  const agyPlugin = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, '.antigravity-plugin', 'plugin.json'), 'utf8')
  ) as { id: string; mcpServers: Record<string, unknown> };
  assert.equal(agyPlugin.id, 'codepulse');
  assert.ok(agyPlugin.mcpServers.codepulse);

  const scoop = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'packaging', 'scoop', 'codepulse.json'), 'utf8')
  ) as { license: string; bin: string; homepage: string };
  assert.equal(scoop.license, 'AGPL-3.0-only');
  assert.equal(scoop.bin, 'codepulse-desktop.exe');
  assert.equal(scoop.homepage, 'https://github.com/ymorningstar/CodePulse');
});
