import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCodePulseServer } from '../server.js';

test('v3.1.5 routes: Dual SEO/GEO/Vitals, SSRF guard, Export HTML, Explain Simply, Ignore Manager, CI Medic, Backup/Restore, Parse Report, Ollama/LM Studio & Automation', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-web-v315-'));
  const repoDir = path.join(tmpDir, 'demo');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'index.html'),
    '<!doctype html><html><head><title>App</title></head><body><h1>Hello</h1></body></html>',
    'utf8'
  );
  await fs.writeFile(path.join(repoDir, 'src', 'index.ts'), 'export const ok = true;\n', 'utf8');

  const localDemoServer = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    if (u === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('User-agent: GPTBot\nAllow: /\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Live Vitals Demo</title><meta name="description" content="Complete SEO & Vitals mock page for Playwright/HTTP testing." /></head><body><h1>CodePulse</h1></body></html>');
  });
  await new Promise<void>((resolve) => localDemoServer.listen(0, '127.0.0.1', () => resolve()));
  const localDemoPort = (localDemoServer.address() as { port: number }).port;

  const mockFetch: typeof fetch = async (input) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.includes('11434/api/tags')) {
      return new Response(JSON.stringify({ models: [{ name: 'qwen2.5-coder:14b' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (urlStr.includes('1234/v1/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'lmstudio-coder' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return globalThis.fetch(input);
  };

  const mockOctokit = {
    rest: {
      pulls: {
        get: async () => ({
          data: {
            head: { sha: 'abc1234', ref: 'feat/test' },
            base: { ref: 'main' }
          }
        })
      },
      checks: {
        listForRef: async () => ({
          data: {
            check_runs: [
              {
                id: 901,
                name: 'CodePulse CI',
                conclusion: 'failure',
                html_url: 'https://github.com/codepulse-oss/CodePulse/actions/runs/901',
                output: { summary: 'AssertionError in test suite' }
              }
            ]
          }
        }),
        listAnnotations: async () => ({
          data: [{ path: 'src/index.ts', start_line: 4, annotation_level: 'failure', message: 'Expected 200' }]
        })
      }
    }
  };

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    skipRemoteSync: true,
    pollIntervalSeconds: 0,
    appVersion: '3.1.5',
    fetchImpl: mockFetch,
    octokitOverride: mockOctokit as never
  });

  try {
    const repo = srv.db.upsertRepo({
      name: 'demo',
      localPath: repoDir,
      githubOwner: 'ymorningstar',
      githubRepo: 'CodePulse'
    });

    // 1. SEO/GEO Code Audit
    const seoCodeRes = await fetch(`${srv.url}/api/seo-geo/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoId: repo.id })
    });
    assert.equal(seoCodeRes.status, 200);
    const seoCode = (await seoCodeRes.json()) as { seoScore: number; assets: { robotsTxt: string } };
    assert.ok(typeof seoCode.seoScore === 'number');
    assert.ok(seoCode.assets.robotsTxt.includes('User-agent'));

    // 2. SSRF Block + Live SEO/Vitals Scan + History + Export HTML
    const ssrfRes = await fetch(`${srv.url}/api/seo-geo/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' })
    });
    assert.equal(ssrfRes.status, 400);

    const liveRes = await fetch(`${srv.url}/api/seo-geo/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `http://127.0.0.1:${localDemoPort}/`, saveRun: true })
    });
    assert.equal(liveRes.status, 200);
    const liveData = (await liveRes.json()) as { runId: string; desktopVitals: unknown; mobileVitals: unknown };
    assert.ok(liveData.runId);
    assert.ok(liveData.desktopVitals);
    assert.ok(liveData.mobileVitals);

    const histRes = await fetch(`${srv.url}/api/seo-geo/history?limit=10`);
    const histData = (await histRes.json()) as { runs: Array<{ id: string }> };
    assert.ok(histData.runs.length >= 2);

    const htmlSeoRes = await fetch(`${srv.url}/api/seo-geo/runs/${liveData.runId}/export-html`);
    assert.equal(htmlSeoRes.status, 200);
    const seoHtml = await htmlSeoRes.text();
    assert.match(seoHtml, /SEO, GEO &amp; Page Vitals/i);
    assert.match(seoHtml, /compressionHeader/i);

    // 3. Seed job + Export Job HTML + Explain Simply (AR/EN)
    const job = srv.db.createJob({ repoId: repo.id, target: 'local_uncommitted', mode: 'debate' });
    const f = {
      id: 'f-v315-1',
      severity: 'high' as const,
      confidence: 0.9,
      category: 'security' as const,
      source: 'sast' as const,
      rule_id: 'CP-XSS-001',
      file: 'index.html',
      line_start: 1,
      line_end: 1,
      title: 'Unescaped innerHTML sink',
      body: 'DOM XSS risk',
      blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Use textContent',
      status: 'open' as const
    };
    srv.db.saveFindings(job.id, repo.id, [f]);
    srv.db.updateJobProgress(job.id, {
      status: 'completed',
      progress: 100,
      verdict: 'needs-attention',
      summary: '1 finding',
      result: { verdict: 'needs-attention', summary: '1 finding', merge_gate: { passed: false, blockers_count: 1, high_count: 1, reason: '1 High' }, findings: [f], next_steps: [] }
    });

    const jobHtmlRes = await fetch(`${srv.url}/api/jobs/${job.id}/export-html`);
    assert.equal(jobHtmlRes.status, 200);
    assert.match(await jobHtmlRes.text(), /Unescaped innerHTML sink/);

    const expRes = await fetch(`${srv.url}/api/findings/${f.id}/explain-simple`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: 'ar' })
    });
    const expData = (await expRes.json()) as { lang: string; whatHappens: string };
    assert.equal(expData.lang, 'ar');
    assert.ok(expData.whatHappens.length > 5);

    // 4. .codepulseignore Manager
    const putIgn = await fetch(`${srv.url}/api/repos/${repo.id}/ignore`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patterns: ['*.snap', 'dist/'] })
    });
    assert.equal(putIgn.status, 200);
    const getIgn = await fetch(`${srv.url}/api/repos/${repo.id}/ignore`);
    const ignJson = (await getIgn.json()) as { patterns: string[] };
    assert.deepEqual(ignJson.patterns, ['*.snap', 'dist/']);

    // 5. CI Medic
    const medicRes = await fetch(`${srv.url}/api/github/ci-medic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoId: repo.id, prNumber: 12 })
    });
    assert.equal(medicRes.status, 200);
    const medicData = (await medicRes.json()) as { failedChecks: unknown[]; rootCauseSummary: string };
    assert.equal(medicData.failedChecks.length, 1);
    assert.match(medicData.rootCauseSummary, /CodePulse CI/);

    // 6. Local Model Auto-Discovery & Watch/Schedule Automation
    const lmRes = await fetch(`${srv.url}/api/settings/detect-local-models`, { method: 'POST', body: '{}' });
    const lmData = (await lmRes.json()) as { ollama: { running: boolean; models: string[] }; lmStudio: { running: boolean; models: string[] } };
    assert.equal(lmData.ollama.running, true);
    assert.equal(lmData.ollama.models[0], 'qwen2.5-coder:14b');
    assert.equal(lmData.lmStudio.running, true);

    const autoPut = await fetch(`${srv.url}/api/repos/${repo.id}/automation`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchEnabled: true, intervalMinutes: 60 })
    });
    const autoData = (await autoPut.json()) as { schedule: { watchEnabled: boolean; intervalMinutes: number } };
    assert.equal(autoData.schedule.watchEnabled, true);
    assert.equal(autoData.schedule.intervalMinutes, 60);

    // 7. Backup Export / Restore & Report Parser
    const bakRes = await fetch(`${srv.url}/api/backup/export`);
    const bakData = (await bakRes.json()) as { repos: unknown[] };
    assert.ok(bakData.repos.length >= 1);
    const restRes = await fetch(`${srv.url}/api/backup/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bakData)
    });
    assert.equal(restRes.status, 200);

    const parseSarif = await fetch(`${srv.url}/api/reports/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'audit.sarif',
        content: JSON.stringify({ version: '2.1.0', runs: [{ results: [{ ruleId: 'CP-1', level: 'error', message: { text: 'Test alert' } }] }] })
      })
    });
    const parsedSarif = (await parseSarif.json()) as { kind: string; totalCount: number };
    assert.equal(parsedSarif.kind, 'sarif');
    assert.equal(parsedSarif.totalCount, 1);
  } finally {
    await srv.close();
    await new Promise<void>((resolve) => localDemoServer.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
