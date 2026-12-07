import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodePulseServer } from '../server.js';
import { SOUND_FX_PRESETS, normalizeSoundPreset } from '../ui/sound-presets.js';

test('v3.2.3 settings auto-save fields, acoustic sound presets, cache clear, purge history & factory reset endpoints', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v323-'));
  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  try {
    // 1. Curated studio & expressive audio presets (clean flat list, valid audio files + legacy aliases)
    assert.deepEqual(
      SOUND_FX_PRESETS.map((p) => p.id),
      [
        'chime', 'drop', 'bell', 'pop', 'ping', 'music-box',
        'power-up', 'slide', 'comedy-whack', 'dramatic-boom', 'evil-laugh', 'sci-fi-comet', 'alert'
      ]
    );
    assert.equal(SOUND_FX_PRESETS.every((p) => p.file.endsWith('.mp3')), true);
    assert.equal(normalizeSoundPreset('chime'), 'chime');
    assert.equal(normalizeSoundPreset('glass'), 'bell');
    assert.equal(normalizeSoundPreset('marimba'), 'chime');
    assert.equal(normalizeSoundPreset('raindrop'), 'drop');
    assert.equal(normalizeSoundPreset('clown-wah'), 'comedy-whack');
    assert.equal(normalizeSoundPreset('cringe-boom'), 'dramatic-boom');
    assert.equal(normalizeSoundPreset('horror-sting'), 'alert');
    const chimeMp3Res = await srv.app.inject({ method: 'GET', url: '/sounds/chime.mp3' });
    assert.equal(chimeMp3Res.statusCode, 200);
    assert.ok(String(chimeMp3Res.headers['content-type'] || '').includes('audio/mpeg'));

    // 2. Settings auto-save properties persist cleanly
    const putRes = await srv.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: {
        uiDensity: 'compact',
        confirmClearScans: false,
        autoSwitchFindings: true,
        defaultExportFormat: 'sarif',
        soundFx: {
          enabled: true,
          preset: 'clown-wah',
          volume: 80,
          focusGuard: false,
          muteTourClicks: true,
          events: { started: true, done: true, issue: true, error: true, tour: false }
        }
      }
    });
    assert.equal(putRes.statusCode, 200);

    const getRes = await srv.app.inject({ method: 'GET', url: '/api/settings' });
    assert.equal(getRes.statusCode, 200);
    const settings = getRes.json() as Record<string, unknown>;
    assert.equal(settings.uiDensity, 'compact');
    assert.equal(settings.confirmClearScans, false);
    assert.equal(settings.autoSwitchFindings, true);
    assert.equal(settings.defaultExportFormat, 'sarif');
    assert.equal((settings.soundFx as { preset?: string }).preset, 'clown-wah');

    // 3. Seed repo + completed job + api_cache
    const repoRes = await srv.app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { name: 'demo-v323', localPath: tmpDir }
    });
    const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;
    const job = srv.db.createJob({ repoId, target: 'local_uncommitted', mode: 'fast' });
    srv.db.updateJobProgress(job.id, { status: 'completed', progress: 100 });
    srv.db.setApiCache('osv:pkg', { vulns: [] }, 60_000);

    // 4. Clear cache clears api_cache without removing repo or jobs
    const clearCacheRes = await srv.app.inject({ method: 'POST', url: '/api/storage/clear-cache', payload: {} });
    assert.equal(clearCacheRes.statusCode, 200);
    const ccJson = clearCacheRes.json() as { clearedCacheRows: number; storage: { reposCount: number; jobsCount: number } };
    assert.ok(ccJson.clearedCacheRows >= 1);
    assert.equal(ccJson.storage.reposCount, 1);
    assert.equal(ccJson.storage.jobsCount, 1);

    // 5. Purge history requires explicit confirmation, then clears completed jobs only
    const badPurge = await srv.app.inject({ method: 'POST', url: '/api/storage/purge-history', payload: {} });
    assert.equal(badPurge.statusCode, 400);
    const okPurge = await srv.app.inject({ method: 'POST', url: '/api/storage/purge-history', payload: { confirmPurge: true } });
    assert.equal(okPurge.statusCode, 200);
    assert.equal((okPurge.json() as { removedJobs: number; storage: { reposCount: number; jobsCount: number } }).removedJobs, 1);
    assert.equal((okPurge.json() as { storage: { reposCount: number } }).storage.reposCount, 1);

    // 6. Factory reset rejects cross-origin & missing token, then wipes cleanly
    const csrfBlocked = await srv.app.inject({
      method: 'POST',
      url: '/api/storage/factory-reset',
      headers: { origin: 'https://evil.example', host: '127.0.0.1:4310' },
      payload: { confirmReset: 'RESET_ALL_DATA' }
    });
    assert.equal(csrfBlocked.statusCode, 403);

    const badReset = await srv.app.inject({ method: 'POST', url: '/api/storage/factory-reset', payload: { confirmReset: 'WRONG' } });
    assert.equal(badReset.statusCode, 400);

    const okReset = await srv.app.inject({
      method: 'POST',
      url: '/api/storage/factory-reset',
      payload: { confirmReset: 'RESET_ALL_DATA' }
    });
    assert.equal(okReset.statusCode, 200);
    const resetBody = okReset.json() as { resetCompleted: boolean; storage: { reposCount: number; jobsCount: number } };
    assert.equal(resetBody.resetCompleted, true);
    assert.equal(resetBody.storage.reposCount, 0);
    assert.equal(resetBody.storage.jobsCount, 0);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
