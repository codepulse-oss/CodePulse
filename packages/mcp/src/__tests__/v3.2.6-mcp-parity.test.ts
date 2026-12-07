import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CodePulseDatabase } from '@codepulse-oss/core';
import { JobQueueManager } from '../queue.js';
import { createCodePulseMcpServer } from '../server.js';

test('MCP Full Parity Tools: repos, jobs, multi-model compare, profiles (no secret leak), settings, exports, terminal allowlist & warm <250ms graph', async () => {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-mcp-parity-'));
  const db = new CodePulseDatabase(':memory:');
  let queue: JobQueueManager | undefined;
  try {
    await fs.mkdir(path.join(tmpRepo, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'service.ts'),
      'export function computeScore(a: number) { return a * 2; }\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(tmpRepo, 'src', 'index.ts'),
      'import { computeScore } from "./service.js";\nexport const res = computeScore(21);\n',
      'utf8'
    );

    // Seed AI vault profiles without putting raw secrets in DB metadata
    db.setSetting('ai.profiles', [
      {
        id: 'prof-free',
        name: 'Pollinations Free',
        provider: 'pollinations-free',
        model: 'openai',
        temperature: 0.2,
        maxOutputTokens: 4096,
        timeoutSec: 90,
        privacyFirewall: true,
        hasApiKey: false,
        maskedKey: '',
        updatedAt: new Date().toISOString()
      },
      {
        id: 'prof-gemini',
        name: 'Gemini Pro Vault',
        provider: 'gemini',
        model: 'gemini-2.5-pro',
        temperature: 0.2,
        maxOutputTokens: 8192,
        timeoutSec: 90,
        privacyFirewall: true,
        hasApiKey: true,
        maskedKey: '...XY99',
        updatedAt: new Date().toISOString()
      }
    ]);
    db.setSetting('ai.activeProfileId', 'prof-free');

    queue = new JobQueueManager(db, 2);
    const server = createCodePulseMcpServer({
      db,
      queue,
      defaultRepoPath: tmpRepo,
      githubOps: {
        listPullRequests: async ({ owner, repo }) => [
          { number: 7, title: `Mock PR for ${owner}/${repo}`, baseRef: 'main', headRef: 'feat/test', htmlUrl: 'https://github.com/test/repo/pull/7' }
        ],
        postPrReview: async (opts) => ({ summaryCommentId: 101, postedInline: opts.inlineComments?.length ?? 0 }),
        createFixPr: async (opts) => ({ forkOwner: 'bot', prNumber: 8, prUrl: `https://github.com/${opts.owner}/${opts.repo}/pull/8`, branchName: opts.branchName ?? 'fix/branch' })
      }
    });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'mcp-parity-test', version: '1.0.0' }, { capabilities: {} });
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    const readJson = (res: unknown) => {
      const r = res as { isError?: boolean; content?: Array<{ type: string; text?: string }> };
      return { isError: Boolean(r.isError), data: JSON.parse(r.content?.find((c) => c.type === 'text')?.text ?? '{}') };
    };

    // Repo lifecycle
    const conn = readJson(await client.callTool({ name: 'connect_repo', arguments: { localPath: tmpRepo, githubOwner: 'codepulse-oss', githubRepo: 'CodePulse' } }));
    assert.equal(conn.isError, false);
    const repoId = conn.data.repo.id as string;

    const reposList = readJson(await client.callTool({ name: 'list_repos', arguments: {} }));
    assert.ok(reposList.data.count >= 1);

    // AI Profiles (never leak raw keys) & switching
    const profList = readJson(await client.callTool({ name: 'list_ai_profiles', arguments: {} }));
    assert.equal(profList.data.activeProfileId, 'prof-free');
    assert.equal(JSON.stringify(profList.data).includes('AIza'), false);

    const switched = readJson(await client.callTool({ name: 'switch_ai_profile', arguments: { profileId: 'prof-gemini' } }));
    assert.equal(switched.data.switched, true);
    assert.equal(switched.data.activeProfileId, 'prof-gemini');

    // Settings get & update
    const updSettings = readJson(await client.callTool({ name: 'update_settings', arguments: { language: 'ar', maxFileKb: 1024 } }));
    assert.equal(updSettings.data.updated, true);
    const gotSettings = readJson(await client.callTool({ name: 'get_settings', arguments: {} }));
    assert.equal(gotSettings.data.language, 'ar');
    assert.equal(gotSettings.data.maxFileKb, 1024);

    // Rules get & update
    const updRules = readJson(await client.callTool({ name: 'update_rules', arguments: { repoId, codepulseYml: 'privacy_firewall: true\n', outputRule: { minSeverity: 'high' } } }));
    assert.equal(updRules.data.updated, true);
    const gotRules = readJson(await client.callTool({ name: 'get_rules', arguments: { repoId } }));
    assert.equal(gotRules.data.hasCodepulseYml, true);

    // Warm AST graph cache & Simulate blast radius (<250ms repeat)
    await client.callTool({ name: 'get_blast_radius', arguments: { repoPath: tmpRepo, files: ['src/service.ts'] } });
    const t0 = performance.now();
    const sim = readJson(await client.callTool({ name: 'simulate_blast_radius', arguments: { repoPath: tmpRepo, file: 'src/service.ts', symbol: 'computeScore' } }));
    const warmElapsed = performance.now() - t0;
    assert.equal(sim.isError, false);
    assert.ok(warmElapsed < 250, `Expected warm repeat graph call <250ms, took ${warmElapsed.toFixed(1)}ms`);

    // Context pack, SEO/GEO, & Trends
    const ctxPack = readJson(await client.callTool({ name: 'get_compressed_context', arguments: { repoId, format: 'markdown' } }));
    assert.ok(typeof ctxPack.data.content === 'string' && ctxPack.data.content.length > 10);
    const seoGeo = readJson(await client.callTool({ name: 'get_seo_geo_vitals', arguments: { repoId } }));
    assert.equal(typeof seoGeo.data.seoScore, 'number');
    const trends = readJson(await client.callTool({ name: 'get_security_trends', arguments: { repoId } }));
    assert.equal(trends.data.repoId, repoId);

    // GitHub PR tools via injected githubOps
    const prs = readJson(await client.callTool({ name: 'list_pull_requests', arguments: { repoId } }));
    assert.equal(prs.data.pulls[0].number, 7);
    const prPosted = readJson(await client.callTool({ name: 'post_pr_review', arguments: { repoId, prNumber: 7, summaryMarkdown: 'Looks clean!', humanConfirmed: true } }));
    assert.equal(prPosted.data.posted, true);
    const fixPrBlocked = readJson(await client.callTool({ name: 'create_fix_pr', arguments: { repoId, selectedFiles: ['src/service.ts'], prTitle: 'Fix', prBody: 'Details', humanConfirmed: false } }));
    assert.equal(fixPrBlocked.isError, true);
    const fixPrOk = readJson(await client.callTool({ name: 'create_fix_pr', arguments: { repoId, selectedFiles: ['src/service.ts'], prTitle: 'Fix', prBody: 'Details', humanConfirmed: true } }));
    assert.equal(fixPrOk.data.contributed, true);

    // Safe Terminal Allowlist enforcement
    const badCmd = readJson(await client.callTool({ name: 'run_terminal_command', arguments: { repoId, command: 'node -e "process.exit(1)" && dir' } }));
    assert.equal(badCmd.isError, true);
    const okCmd = readJson(await client.callTool({ name: 'run_terminal_command', arguments: { repoId, command: 'node --version' } }));
    assert.equal(okCmd.data.ok, true);
    assert.ok(String(okCmd.data.output).includes('v'));

    // Multi-model parallel compare, list_jobs, get_job_status, retry_job, cancel_job
    const cmp = readJson(await client.callTool({ name: 'compare_models_scan', arguments: { repoId, profileIds: ['prof-free', 'prof-gemini'], mode: 'fast' } }));
    assert.equal(cmp.data.jobs.length, 2);
    const jobAId = cmp.data.jobs[0].id as string;
    const jobStatus = readJson(await client.callTool({ name: 'get_job_status', arguments: { jobId: jobAId } }));
    assert.equal(jobStatus.data.jobId, jobAId);

    // Wait for both parallel scans -> SARIF + PR Receipt + Draft PR Feedback
    await Promise.all(
      (cmp.data.jobs as Array<{ id: string }>).map((j) =>
        client.callTool({ name: 'wait_for_scan', arguments: { jobId: j.id, timeoutMs: 25_000 } })
      )
    );
    const sarif = readJson(await client.callTool({ name: 'export_sarif', arguments: { jobId: jobAId } }));
    assert.equal(sarif.data.version, '2.1.0');
    const receipt = readJson(await client.callTool({ name: 'export_pr_receipt', arguments: { jobId: jobAId } }));
    assert.ok(receipt.data.digestSha256);
    const draft = readJson(await client.callTool({ name: 'draft_pr_feedback', arguments: { repoId, jobId: jobAId, prNumber: 7 } }));
    assert.ok(String(draft.data.markdown).includes('CodePulse Review Draft'));

    // v3.3.1: Verify all 52 MCP tools are exposed and Pillars 1-7 tools execute cleanly
    const listed = await client.listTools();
    assert.ok(listed.tools.length >= 52, `Expected >= 52 MCP tools, got ${listed.tools.length}`);
    for (const expectedName of [
      'preflight_edit_guard',
      'verify_agent_patch',
      'sync_repo_constitution',
      'prove_finding_and_fix',
      'analyze_behavioral_diff',
      'run_pre_pr_check',
      'get_module_brain',
      'record_architecture_decision'
    ]) {
      assert.ok(
        listed.tools.some((t) => t.name === expectedName),
        `Missing MCP tool: ${expectedName}`
      );
    }

    await fs.writeFile(
      path.join(tmpRepo, 'AGENTS.md'),
      '# Rules\n- Never use eval() in production code\n',
      'utf8'
    );
    const constSync = readJson(
      await client.callTool({ name: 'sync_repo_constitution', arguments: { repoId } })
    );
    assert.equal(constSync.isError, false);
    assert.ok(Number(constSync.data.rulesCount) >= 1);

    const guard = readJson(
      await client.callTool({
        name: 'preflight_edit_guard',
        arguments: { repoId, targetFile: 'src/auth.ts', intentSummary: 'validate token' }
      })
    );
    assert.equal(guard.isError, false);
    assert.equal(guard.data.targetFile, 'src/auth.ts');

    const patchVerify = readJson(
      await client.callTool({
        name: 'verify_agent_patch',
        arguments: { repoId, changedFiles: ['src/auth.ts'] }
      })
    );
    assert.equal(patchVerify.isError, false);
    assert.ok(Array.isArray(patchVerify.data.findings));

    const behavioral = readJson(
      await client.callTool({ name: 'analyze_behavioral_diff', arguments: { repoId } })
    );
    assert.equal(behavioral.isError, false);
    assert.ok(typeof behavioral.data.summary === 'string');

    const prePr = readJson(
      await client.callTool({
        name: 'run_pre_pr_check',
        arguments: { repoId, runSelectiveTests: false }
      })
    );
    assert.equal(prePr.isError, false);
    assert.equal(typeof prePr.data.passed, 'boolean');
    assert.equal(typeof prePr.data.summary, 'string');

    const recordedAdr = readJson(
      await client.callTool({
        name: 'record_architecture_decision',
        arguments: {
          repoId,
          kind: 'decision',
          modulePath: 'src/auth.ts',
          title: 'Require timingSafeEqual for HMAC',
          body: 'Use crypto.timingSafeEqual instead of === to avoid timing side-channels.',
          tags: ['auth', 'hmac'],
          outcome: 'accepted'
        }
      })
    );
    assert.equal(recordedAdr.isError, false);
    assert.ok(recordedAdr.data.id);

    const brain = readJson(
      await client.callTool({
        name: 'get_module_brain',
        arguments: { repoId, query: 'timingSafeEqual', modulePath: 'src/auth.ts' }
      })
    );
    assert.equal(brain.isError, false);
    assert.ok(Array.isArray(brain.data.entries) && brain.data.entries.length >= 1);

    // Remove synthetic test repo
    const rm = readJson(await client.callTool({ name: 'remove_repo', arguments: { repoId } }));
    assert.equal(rm.data.deleted, true);

    await client.close();
  } finally {
    // Cancel any background jobs still winding down (e.g. parallel model retries) before closing DB
    for (const j of db.listJobs(50)) {
      if (j.status === 'queued' || j.status === 'running') {
        queue?.cancelJob(j.id);
      }
    }
    const settleDeadline = Date.now() + 3000;
    while (queue && (queue.getActiveCount() > 0 || queue.getPendingCount() > 0) && Date.now() < settleDeadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
  }
});
