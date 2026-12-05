import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../server.js';

test('v3.1.7 routes: Multi-Profile AI Vault, Storage Health/Vacuum/Prune, CVE/SupplyChain Intel, 4-Port Discovery & Extended Settings', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v317-routes-'));
  const repoDir = path.join(tmp, 'sample-repo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'sample-repo', license: 'MIT', dependencies: { lodash: '4.17.21' } }),
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'package-lock.json'),
    JSON.stringify({
      name: 'sample-repo',
      lockfileVersion: 3,
      packages: { 'node_modules/lodash': { version: '4.17.21', license: 'MIT' } }
    }),
    'utf8'
  );
  await fs.writeFile(path.join(repoDir, 'src', 'index.ts'), 'export const ok = true;\n', 'utf8');

  const mockFetch: typeof fetch = async (input) => {
    const u = String(input);
    if (u.includes('11434/api/tags')) {
      return new Response(JSON.stringify({ models: [{ name: 'qwen2.5-coder:14b' }] }), { status: 200 });
    }
    if (u.includes('8080/v1/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'llama-cpp-local' }] }), { status: 200 });
    }
    if (u.includes('1234/v1/models') || u.includes('1337/v1/models')) {
      return new Response('{}', { status: 404 });
    }
    if (u.includes('cveawg.mitre.org/api/cve/CVE-2025-12345')) {
      return new Response(
        JSON.stringify({
          cveMetadata: { cveId: 'CVE-2025-12345', state: 'PUBLISHED' },
          containers: {
            cna: {
              descriptions: [{ lang: 'en', value: 'Route test CVE record.' }],
              problemTypes: [{ descriptions: [{ cweId: 'CWE-79' }] }],
              metrics: [{ cvssV3_1: { baseScore: 7.5, vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N' } }],
              references: [{ url: 'https://cve.org' }]
            }
          }
        }),
        { status: 200 }
      );
    }
    if (u.includes('api.deps.dev')) {
      return new Response(JSON.stringify({ versions: [{ versionKey: { version: '4.17.21' }, isDefault: true, licenses: ['MIT'] }] }), { status: 200 });
    }
    if (u.includes('securityscorecards.dev')) {
      return new Response(JSON.stringify({ score: 9.1, checks: [{ name: 'Maintained', score: 10 }] }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const savedVaultRecords: Record<string, string>[] = [];
  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmp, 'cp.db'),
    envPath: path.join(tmp, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true,
    fetchImpl: mockFetch,
    secretVault: {
      saveSecrets: async (updates) => {
        savedVaultRecords.push(updates);
      }
    }
  });

  try {
    // 1. Create, activate & inspect Multi-Profile AI Vault (keys masked only)
    const createProf = await srv.app.inject({
      method: 'POST',
      url: '/api/ai/profiles',
      payload: {
        id: 'groq-fast',
        name: 'Groq LPU Fast',
        provider: 'groq',
        model: 'llama-3.3-70b-versatile',
        temperature: 0.1,
        maxOutputTokens: 4096,
        timeoutSec: 45,
        apiKey: 'gsk_super_secret_test_key_123456',
        activate: true
      }
    });
    assert.equal(createProf.statusCode, 200);
    const profBody = createProf.json();
    assert.equal(profBody.activeProfileId, 'groq-fast');
    assert.equal(profBody.profile.hasApiKey, true);
    assert.ok(!JSON.stringify(profBody).includes('gsk_super_secret_test_key'));
    assert.ok(savedVaultRecords.some((r) => r.CODEPULSE_PROFILE_GROQ_FAST_KEY === 'gsk_super_secret_test_key_123456'));

    const listProfs = await srv.app.inject({ method: 'GET', url: '/api/ai/profiles' });
    assert.equal(listProfs.statusCode, 200);
    assert.equal(listProfs.json().profiles.length, 1);

    const actRes = await srv.app.inject({ method: 'POST', url: '/api/ai/profiles/groq-fast/activate', payload: {} });
    assert.equal(actRes.statusCode, 200);

    // 2. Expanded settings persistence
    const putSettings = await srv.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: {
        uiScale: 1.05,
        reducedMotion: true,
        diffFontSize: 15,
        diffTabSize: 4,
        diffWordWrap: true,
        diffDefaultMode: 'unified',
        maxFileKb: 1024,
        airGapMode: false,
        aiTimeoutSec: 120
      }
    });
    assert.equal(putSettings.statusCode, 200);
    const gotSettings = (await srv.app.inject({ method: 'GET', url: '/api/settings' })).json();
    assert.equal(gotSettings.uiScale, 1.05);
    assert.equal(gotSettings.reducedMotion, true);
    assert.equal(gotSettings.diffFontSize, 15);
    assert.equal(gotSettings.diffTabSize, 4);
    assert.equal(gotSettings.maxFileKb, 1024);

    // 3. 4-Port Local Server Auto-Discovery
    const det = (await srv.app.inject({ method: 'POST', url: '/api/settings/detect-local-models', payload: {} })).json();
    assert.equal(det.ollama.running, true);
    assert.equal(det.llamaCpp.running, true);
    assert.equal(det.servers.length, 4);

    // 4. Storage Health, Vacuum, Prune
    const sh = (await srv.app.inject({ method: 'GET', url: '/api/storage/health' })).json();
    assert.ok(sh.storage.dbSizeBytes > 0);
    const vac = (await srv.app.inject({ method: 'POST', url: '/api/storage/vacuum', payload: {} })).json();
    assert.equal(vac.ok, true);
    const prn = (await srv.app.inject({ method: 'POST', url: '/api/storage/prune', payload: { keepLast: 10, cleanTemp: false } })).json();
    assert.equal(prn.ok, true);

    // 5. Threat Intel CVE.org & Supply Chain deps.dev/OpenSSF endpoints
    const badCve = await srv.app.inject({ method: 'GET', url: '/api/threat-intel/cve/invalid-cve' });
    assert.equal(badCve.statusCode, 400);
    const okCve = await srv.app.inject({ method: 'GET', url: '/api/threat-intel/cve/CVE-2025-12345' });
    assert.equal(okCve.statusCode, 200);
    assert.equal(okCve.json().record.cvssScore, 7.5);

    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'sample-repo', localPath: repoDir, githubOwner: 'lodash', githubRepo: 'lodash' }
    });
    const repoId = repoRes.json().repo.id as string;
    const scRes = await srv.app.inject({ method: 'GET', url: `/api/supply-chain/${repoId}` });
    assert.equal(scRes.statusCode, 200);
    assert.equal(scRes.json().trust.repoScorecard.score, 9.1);

    // 6. Delete AI profile cleanup
    const delRes = await srv.app.inject({ method: 'DELETE', url: '/api/ai/profiles/groq-fast' });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.json().profiles.length, 0);
  } finally {
    await srv.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
