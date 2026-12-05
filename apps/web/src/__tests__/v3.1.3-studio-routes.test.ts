import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCodePulseServer } from '../server.js';

test('v3.1.3 Studio Routes: Docs cache/explain, .codepulse.yml, ast-grep autofix, Git hooks & maxTokensPerJob settings', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-web-v313-'));
  const repoDir = path.join(tmpDir, 'demo-studio');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.mkdir(path.join(repoDir, '.git', 'hooks'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'src', 'clone.ts'),
    `export function deepCloneDemo(obj: Record<string, unknown>) {\n  return JSON.parse(JSON.stringify(obj));\n}\n`,
    'utf8'
  );

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  try {
    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'demo-studio', localPath: repoDir }
    });
    const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;

    // 1. Project Docs GET cache miss -> POST generate -> GET cache hit + Explain Architecture
    const missRes = await srv.app.inject({ method: 'GET', url: `/api/docs/${repoId}` });
    assert.equal(missRes.statusCode, 200);
    assert.equal((missRes.json() as { cached: boolean; docs: unknown }).cached, false);

    const genRes = await srv.app.inject({
      method: 'POST',
      url: '/api/docs/generate',
      payload: { repoId }
    });
    assert.equal(genRes.statusCode, 200);
    const genBody = genRes.json() as { sequenceDiagramMd: string; writtenFiles: string[] };
    assert.ok(genBody.sequenceDiagramMd.includes('sequenceDiagram'));

    const hitRes = await srv.app.inject({ method: 'GET', url: `/api/docs/${repoId}` });
    assert.equal(hitRes.statusCode, 200);
    assert.equal((hitRes.json() as { cached: boolean; docs: { sequenceDiagramMd?: string } }).cached, true);

    const explainRes = await srv.app.inject({
      method: 'POST',
      url: '/api/docs/explain',
      payload: { repoId, section: 'architectureMd' }
    });
    assert.equal(explainRes.statusCode, 200);
    assert.ok((explainRes.json() as { explanation: string }).explanation.length > 20);

    // 2. .codepulse.yml GET/PUT
    const ymlPut = await srv.app.inject({
      method: 'PUT',
      url: `/api/repos/${repoId}/codepulse-yml`,
      payload: { content: 'architecture:\n  layers:\n    - name: routes\n      canImport: [services]\n' }
    });
    assert.equal(ymlPut.statusCode, 200);
    const ymlGet = await srv.app.inject({ method: 'GET', url: `/api/repos/${repoId}/codepulse-yml` });
    assert.equal(ymlGet.statusCode, 200);
    assert.ok((ymlGet.json() as { exists: boolean; content: string }).exists);
    assert.ok((ymlGet.json() as { content: string }).content.includes('routes'));

    // 3. @ast-grep/napi 0-token scan & autofix rewrite
    const astScan = await srv.app.inject({
      method: 'POST',
      url: `/api/repos/${repoId}/ast-rules/run`,
      payload: { applyFixes: true }
    });
    assert.equal(astScan.statusCode, 200);
    const astBody = astScan.json() as { scannedFiles: number; diagnostics: unknown[]; fixedFiles: string[] };
    assert.ok(astBody.scannedFiles >= 1);
    assert.ok(astBody.diagnostics.length >= 1);
    assert.ok(astBody.fixedFiles.includes('src/clone.ts'));
    const updatedSource = await fs.readFile(path.join(repoDir, 'src', 'clone.ts'), 'utf8');
    assert.ok(updatedSource.includes('structuredClone(obj)'));

    // 4. Git Hook GET/POST/DELETE
    const hookPost = await srv.app.inject({ method: 'POST', url: `/api/repos/${repoId}/hooks`, payload: { preCommit: true } });
    assert.equal(hookPost.statusCode, 200);
    const hookGet = await srv.app.inject({ method: 'GET', url: `/api/repos/${repoId}/hooks` });
    assert.equal((hookGet.json() as { preCommitInstalled: boolean }).preCommitInstalled, true);
    const hookDel = await srv.app.inject({ method: 'DELETE', url: `/api/repos/${repoId}/hooks` });
    assert.equal(hookDel.statusCode, 200);

    // 5. Settings maxTokensPerJob roundtrip
    const setRes = await srv.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { maxTokensPerJob: 350000 }
    });
    assert.equal(setRes.statusCode, 200);
    const getSetRes = await srv.app.inject({ method: 'GET', url: '/api/settings' });
    assert.equal((getSetRes.json() as { maxTokensPerJob: number }).maxTokensPerJob, 350000);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
