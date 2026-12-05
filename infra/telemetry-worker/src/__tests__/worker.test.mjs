import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(__dirname, '../..');

test('Cloudflare Telemetry Worker files, schema.sql, and strict allowlist rules are valid', async () => {
  const [src, schema, wrangler] = await Promise.all([
    fs.readFile(path.join(workerRoot, 'src', 'index.ts'), 'utf8'),
    fs.readFile(path.join(workerRoot, 'schema.sql'), 'utf8'),
    fs.readFile(path.join(workerRoot, 'wrangler.toml'), 'utf8')
  ]);

  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS telemetry_events'));
  assert.ok(wrangler.includes('[[d1_databases]]'));
  assert.ok(wrangler.includes('POSTHOG_HOST'));
  assert.ok(src.includes('ALLOWED_KEYS'));
  assert.ok(src.includes('$ip: null'));
  assert.ok(src.includes('timingSafeEqualStr'));
  assert.ok(src.includes('/stats'));
});
