import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  ByokAiClient,
  CURATED_AI_MODELS,
  CodePulseDatabase,
  TreeSitterGraphIndexer,
  evaluateConstitutionRules,
  generateProjectDocs,
  generateUnitTestsForTarget,
  loadCodePulseRepoConfig,
  persistEnvVariables,
  resolveAiConfigFromEnv,
  runBuiltinSastOnContent,
  scanSecretsWithRegistry,
  type AiProfileRecord,
  type AiProviderConfig,
  type AiProviderKind,
  type ReviewMode
} from '@codepulse-oss/core';
import type { Octokit } from '@octokit/rest';
import {
  GitHubRepoPoller,
  answerNaturalLanguagePrQuestion,
  babysitPrThreads,
  createRepoOctokitClient,
  formatGitHubAuthErrorGuidance,
  ensureManagedRepoClone,
  forkFixAndOpenContributionPr,
  listOpenPullRequests,
  publishPrReview,
  resolveGitHubAuth,
  submitHumanReviewedPrFeedback,
  type PrEventTrigger
} from '@codepulse-oss/github';
import { JobQueueManager, handleMcpHttpRequest } from '@codepulse-oss/mcp';
import {
  type CodePulseAppInstance,
  type PendingPrNotice,
  type ServerOptions,
  type WebServerContext,
  maskSecretTail,
  verifyAuthToken
} from './routes/context.js';
import { registerReposAndJobsRoutes } from './routes/repos-jobs.js';
import { registerWorkspaceIntelligenceRoutes } from './routes/workspace-intelligence.js';
import { registerSettingsVaultRoutes } from './routes/settings-vault.js';
import { registerGithubChatRoutes } from './routes/github-chat.js';
import { registerTerminalRoutes } from './routes/terminal.js';
import { registerCreditsAndTestingRoutes } from './routes/credits.js';

export type {
  CodePulseAppInstance,
  DesktopBridge,
  DesktopPreferences,
  PendingPrNotice,
  SecretVaultAdapter,
  ServerOptions,
  UpdateStatusPayload
} from './routes/context.js';
export { CURATED_AI_MODELS };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readServerPackageVersion(): string {
  try {
    const raw = fsSync.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    if (typeof parsed.version === 'string' && parsed.version.trim()) return parsed.version.trim();
  } catch {
    // Fallback cleanly if packaged standalone without adjacent package.json
  }
  return '3.3.1';
}

export async function createCodePulseServer(options: ServerOptions = {}): Promise<CodePulseAppInstance> {
  const port = options.port ?? Number(process.env.CODEPULSE_PORT ?? 4310);
  const host = options.host ?? process.env.CODEPULSE_HOST ?? '127.0.0.1';
  const dbPath = options.dbPath ?? process.env.CODEPULSE_DB_PATH ?? path.join(process.cwd(), '.codepulse', 'codepulse.db');
  const envPath = options.envPath ?? path.join(process.cwd(), '.env');
  const reposCacheRoot =
    dbPath === ':memory:'
      ? path.join(process.cwd(), '.codepulse', 'repos')
      : path.join(path.dirname(path.resolve(dbPath)), 'repos');
  const authToken = options.authToken ?? (process.env.CODEPULSE_AUTH_TOKEN || undefined);
  const publicDir = options.publicDir ?? process.env.CODEPULSE_PUBLIC_DIR ?? path.resolve(__dirname, '../public');
  const appVer = options.appVersion ?? readServerPackageVersion();

  const db = new CodePulseDatabase(dbPath);
  const queue = new JobQueueManager(db, options.concurrency, appVer);
  const app = Fastify({ logger: false });

  function resolveHttpWorkspacePath(candidate: string | undefined, repoLocalPath?: string | null): string | undefined {
    if (!candidate) return repoLocalPath ?? undefined;
    if (candidate.includes('\0')) throw new Error('Invalid workspace path');
    const resolved = path.resolve(candidate);
    const allowedRoots: string[] = [process.cwd(), reposCacheRoot, os.tmpdir()];
    for (const r of db.listRepos()) {
      if (r.localPath) allowedRoots.push(r.localPath);
    }
    for (const rawBase of allowedRoots) {
      const base = path.resolve(rawBase);
      const prefix = base.endsWith(path.sep) ? base : base + path.sep;
      if (resolved === base || resolved.startsWith(prefix)) return resolved;
    }
    throw new Error('Workspace path must reside within a registered repository, workspace root, cache, or temp directory.');
  }

  let activePoller: GitHubRepoPoller | null = null;
  let isClosing = false;
  const inFlightTriggers = new Set<Promise<void>>();
  const pendingPrNotices = new Map<string, PendingPrNotice>();
  const wsClients = new Set<{ send: (data: string) => void }>();
  const repoWatchers = new Map<string, fsSync.FSWatcher>();
  const repoWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const repoSweepTimers = new Map<string, ReturnType<typeof setInterval>>();
  let pollIntervalSeconds =
    options.pollIntervalSeconds ?? db.getSetting<number>('github.pollSeconds') ?? Number(process.env.CODEPULSE_GITHUB_POLL_SECONDS ?? 60);

  const broadcastWsPayload = (payloadObj: unknown) => {
    const payload = JSON.stringify(payloadObj);
    for (const client of wsClients) {
      try {
        client.send(payload);
      } catch {
        wsClients.delete(client);
      }
    }
  };
  const trackBackgroundTask = (p: Promise<void>) => {
    inFlightTriggers.add(p);
    void p.finally(() => inFlightTriggers.delete(p));
  };
  const profileEnvPrefix = (profileId: string) => `CODEPULSE_PROFILE_${profileId.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;

  async function persistSecretsRecord(updates: Record<string, string | undefined>): Promise<void> {
    const cleanUpdates: Record<string, string> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) {
        cleanUpdates[k] = v;
        process.env[k] = v;
      }
    }
    if (Object.keys(cleanUpdates).length === 0) return;
    if (options.secretVault) await options.secretVault.saveSecrets(cleanUpdates);
    else await persistEnvVariables(envPath, cleanUpdates);
  }

  function sanitizeProfileForApi(p: AiProfileRecord): AiProfileRecord {
    const prefix = profileEnvPrefix(p.id);
    const key = process.env[`${prefix}_KEY`];
    return { ...p, hasApiKey: Boolean(key && key.length > 0), maskedKey: maskSecretTail(key), hasCustomHeaders: Boolean(process.env[`${prefix}_HEADERS`]) };
  }

  function resolveActiveAiConfig(overrides: Partial<AiProviderConfig> & { profileId?: string } = {}): AiProviderConfig {
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const active = profiles.find((p) => p.id === (overrides.profileId || db.getSetting<string>('ai.activeProfileId', '')));
    const provider = overrides.provider ?? active?.provider ?? db.getSetting<AiProviderKind>('ai.provider');
    const model = overrides.model ?? active?.model ?? db.getSetting<string>('ai.model');
    const fastModel = overrides.fastModel ?? active?.fastModel ?? db.getSetting<string>('ai.fastModel');
    const baseUrl = overrides.baseUrl !== undefined ? overrides.baseUrl : active?.baseUrl ?? db.getSetting<string>('ai.baseUrl');
    const timeoutSec = active?.timeoutSec ?? db.getSetting<number>('ai.timeoutSec', 90) ?? 90;
    const prefix = active ? profileEnvPrefix(active.id) : '';
    let customHeaders = overrides.customHeaders;
    if (!customHeaders && prefix && process.env[`${prefix}_HEADERS`]) {
      try { customHeaders = JSON.parse(process.env[`${prefix}_HEADERS`] || '{}') as Record<string, string>; } catch { /* ignore */ }
    }
    return resolveAiConfigFromEnv({
      ...overrides,
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(fastModel ? { fastModel } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(prefix && !overrides.apiKey && process.env[`${prefix}_KEY`] ? { apiKey: process.env[`${prefix}_KEY`] } : {}),
      ...(customHeaders ? { customHeaders } : {}),
      ...(active?.temperature !== undefined ? { temperature: active.temperature } : {}),
      ...(active?.maxOutputTokens ? { maxOutputTokens: active.maxOutputTokens } : {}),
      timeoutMs: overrides.timeoutMs ?? timeoutSec * 1000,
      airGapMode: overrides.airGapMode ?? (db.getSetting<boolean>('network.airGapMode', false) === true),
      proxyUrl: overrides.proxyUrl ?? (db.getSetting<string>('network.proxyUrl', '') || undefined),
      privacyFirewall: overrides.privacyFirewall ?? active?.privacyFirewall ?? (db.getSetting<boolean>('ai.privacyFirewall', true) !== false)
    });
  }

  async function resolveRepoOctokit(
    opts?: number | { installationId?: number; owner?: string; repo?: string; preferUserAuth?: boolean }
  ): Promise<{ octokit: Octokit; token?: string; authMode?: string } | null> {
    if (options.octokitOverride) return { octokit: options.octokitOverride, token: process.env.GITHUB_TOKEN, authMode: 'pat' };
    const norm = typeof opts === 'number' ? { installationId: opts } : (opts ?? {});
    return createRepoOctokitClient(norm);
  }

  async function handlePrEventTrigger(trigger: PrEventTrigger, opts: { source?: 'poll' | 'webhook' | 'manual' } = {}): Promise<void> {
    const key = `${trigger.owner}/${trigger.repo}#${trigger.prNumber}`;
    if (opts.source === 'poll' && trigger.type === 'pull_request' && !trigger.command && db.getSetting<boolean>('github.autoScanOpenPrsOnPoll', true) !== true) {
      pendingPrNotices.set(key, { key, owner: trigger.owner, repo: trigger.repo, prNumber: trigger.prNumber, headSha: trigger.headSha, baseRef: trigger.baseRef, headRef: trigger.headRef, title: trigger.prTitle, installationId: trigger.installationId, detectedAt: new Date().toISOString() });
      broadcastWsPayload({ type: 'pr_updates_detected', pendingPrs: Array.from(pendingPrNotices.values()) });
      return;
    }
    pendingPrNotices.delete(key);
    const provider = trigger.provider ?? 'github';
    let repo = db.listRepos().find((r) => r.githubOwner === trigger.owner && r.githubRepo === trigger.repo) ?? db.upsertRepo({ name: `${trigger.owner}/${trigger.repo}`, githubOwner: trigger.owner, githubRepo: trigger.repo, defaultBranch: trigger.baseRef || 'main', sourceType: provider, authMode: 'pat' });
    const ghClient =
      provider === 'github'
        ? await resolveRepoOctokit({
            installationId: trigger.installationId,
            owner: trigger.owner,
            repo: trigger.repo
          })
        : null;
    const forgeToken =
      provider === 'gitlab'
        ? process.env.GITLAB_TOKEN
        : provider === 'bitbucket'
          ? process.env.BITBUCKET_TOKEN
          : provider === 'azure-devops'
            ? process.env.AZURE_DEVOPS_TOKEN
            : provider === 'gitea'
              ? process.env.GITEA_TOKEN
              : ghClient?.token;
    if (!repo.localPath && !options.skipRemoteSync && !isClosing) {
      try {
        const cloned = await ensureManagedRepoClone({ reposCacheRoot, provider, owner: trigger.owner, repo: trigger.repo, token: forgeToken, prNumber: trigger.prNumber, baseRef: trigger.baseRef });
        repo = db.upsertRepo({ id: repo.id, name: repo.name, localPath: cloned, githubOwner: repo.githubOwner, githubRepo: repo.githubRepo, defaultBranch: repo.defaultBranch, authMode: repo.authMode, sourceType: repo.sourceType, autofixEnabled: repo.autofixEnabled });
      } catch { return; }
    }
    if (!repo.localPath) return;
    const outputRule = db.getOutputRuleForRepo(repo.id);
    const shouldPublish = outputRule ? outputRule.postGithubComments : true;
    const cmd = trigger.command?.command;
    if (cmd && ['question', 'explain', 'describe', 'add_docs', 'test'].includes(cmd)) {
      if (ghClient && shouldPublish) {
        const aiClient = new ByokAiClient(resolveActiveAiConfig());
        if (cmd === 'test') {
          const tf = trigger.command?.args?.trim() || db.getAstNodesForRepo(repo.id).find((n) => n.kind === 'function')?.file;
          if (tf) {
            const gen = await generateUnitTestsForTarget({ repoPath: repo.localPath, targetFile: tf, astNodes: db.getAstNodesForRepo(repo.id), aiClient });
            await ghClient.octokit.issues.createComment({ owner: trigger.owner, repo: trigger.repo, issue_number: trigger.prNumber, body: `### CodePulse Generated Unit Test (\`${gen.suggestedTestPath}\`)\n\n\`\`\`\n${gen.testCode.slice(0, 6000)}\n\`\`\`` });
          }
        } else if (cmd === 'add_docs') {
          const docs = await generateProjectDocs({ db, repoId: repo.id, repoPath: repo.localPath, repoName: repo.name, aiClient });
          await ghClient.octokit.issues.createComment({ owner: trigger.owner, repo: trigger.repo, issue_number: trigger.prNumber, body: `### CodePulse Architecture Docs\n\n${docs.architectureMd.slice(0, 4000)}` });
        } else {
          const replyBody = await answerNaturalLanguagePrQuestion({ question: cmd === 'describe' ? 'Provide a structured PR Walkthrough summary.' : trigger.command?.args || 'Explain this PR', astNodes: db.getAstNodesForRepo(repo.id), aiClient });
          await ghClient.octokit.issues.createComment({ owner: trigger.owner, repo: trigger.repo, issue_number: trigger.prNumber, body: replyBody });
        }
      }
      return;
    }
    const mode: ReviewMode = (['comprehensive', 'ultrareview', 'adversarial', 'security', 'fast', 'test-suite'].includes(String(cmd)) ? cmd : 'debate') as ReviewMode;
    const job = queue.enqueueScan({ repoId: repo.id, repoPath: repo.localPath, target: cmd === 'scan-main' ? 'main_full' : 'branch_diff', mode, baseRef: repo.localPath.startsWith(path.resolve(reposCacheRoot)) && trigger.baseRef ? `origin/${trigger.baseRef}` : trigger.baseRef, headRef: repo.localPath.startsWith(path.resolve(reposCacheRoot)) && trigger.prNumber ? `origin/pr-${trigger.prNumber}` : trigger.headRef || 'HEAD', prNumber: trigger.prNumber });
    if (ghClient && shouldPublish && trigger.prNumber) {
      void queue.waitForJob(job.id, 180_000).then(async (done) => {
        if (!done.resultJson) return;
        const pr = await ghClient.octokit.pulls.get({ owner: trigger.owner, repo: trigger.repo, pull_number: trigger.prNumber! });
        const diffRes = await ghClient.octokit.pulls.get({ owner: trigger.owner, repo: trigger.repo, pull_number: trigger.prNumber!, mediaType: { format: 'diff' } });
        const repoCfg = await loadCodePulseRepoConfig(repo.localPath!);
        await publishPrReview({ octokit: ghClient.octokit, owner: trigger.owner, repo: trigger.repo, prNumber: trigger.prNumber!, commitSha: pr.data.head.sha, output: done.resultJson, prDiffText: String(diffRes.data), commentPolicy: outputRule?.commentPolicy, attribution: repoCfg.attribution });
        await babysitPrThreads({ db, octokit: ghClient.octokit, repoId: repo.id, owner: trigger.owner, repo: trigger.repo, prNumber: trigger.prNumber!, headSha: pr.data.head.sha, latestReview: done.resultJson, prDiffText: String(diffRes.data) });
      }).catch((err) => {
        broadcastWsPayload({
          type: 'pr_review_publish_error',
          jobId: job.id,
          prNumber: trigger.prNumber,
          error: formatGitHubAuthErrorGuidance(err, { owner: trigger.owner, repo: trigger.repo })
        });
      });
    }
  }

  async function refreshPoller(): Promise<void> {
    activePoller?.stop(); activePoller = null;
    if (pollIntervalSeconds <= 0) return;
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) return;
    const ghRepos = db.listRepos().filter((r) => Boolean(r.githubOwner && r.githubRepo)).map((r) => ({ owner: r.githubOwner!, repo: r.githubRepo! }));
    activePoller = new GitHubRepoPoller(ghClient.octokit, db, (trig) => handlePrEventTrigger(trig, { source: 'poll' }));
    if (ghRepos.length > 0) activePoller.startPolling(ghRepos, pollIntervalSeconds);
  }

  async function pollNow(opts: { autoEnqueue?: boolean } = {}) {
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) throw new Error('GitHub credentials not configured.');
    const poller = new GitHubRepoPoller(ghClient.octokit, db, (t) => handlePrEventTrigger(t, { source: opts.autoEnqueue ? 'manual' : 'poll' }));
    const ghRepos = db.listRepos().filter((r) => Boolean(r.githubOwner && r.githubRepo)).map((r) => ({ owner: r.githubOwner!, repo: r.githubRepo! }));
    const triggers: PrEventTrigger[] = [];
    for (const r of ghRepos) triggers.push(...(await poller.pollRepoOnce(r.owner, r.repo)));
    return { polledRepos: ghRepos.length, triggers, pendingPrs: Array.from(pendingPrNotices.values()) };
  }

  const daemonMetrics: {
    lastIncrementalMs: number | null;
    lastFile: string | null;
    lastUpdatedAt: string | null;
    lastDiagnosticsCount: number;
  } = {
    lastIncrementalMs: null,
    lastFile: null,
    lastUpdatedAt: null,
    lastDiagnosticsCount: 0
  };
  const daemonIndexer = new TreeSitterGraphIndexer(db);

  function applyRepoAutomationRuntime(repoId: string): void {
    repoWatchers.get(repoId)?.close(); repoWatchers.delete(repoId);
    if (repoWatchTimers.has(repoId)) { clearTimeout(repoWatchTimers.get(repoId)!); repoWatchTimers.delete(repoId); }
    if (repoSweepTimers.has(repoId)) { clearInterval(repoSweepTimers.get(repoId)!); repoSweepTimers.delete(repoId); }
    if (isClosing) return;
    const repo = db.getRepo(repoId); const sched = db.getRepoSchedule(repoId);
    if (!repo?.localPath || !sched || sched.paused) return;
    if (sched.watchEnabled) {
      try {
        repoWatchers.set(repoId, fsSync.watch(repo.localPath, { recursive: true }, (_ev, filename) => {
          if (isClosing || !filename) return;
          const rel = String(filename).replace(/\\/g, '/');
          if (/^(?:\.git|node_modules|\.codepulse|dist|out|release)\b/i.test(rel)) return;
          if (repoWatchTimers.has(repoId)) clearTimeout(repoWatchTimers.get(repoId)!);
          const t = setTimeout(() => {
            repoWatchTimers.delete(repoId);
            const t0 = Date.now();
            void fs.readFile(path.join(repo.localPath!, rel), 'utf8').then(async (c) => {
              await daemonIndexer.indexRepository(repoId, repo.localPath!, [rel]).catch(() => undefined);
              const secretHits = scanSecretsWithRegistry(rel, c);
              const sastHits = runBuiltinSastOnContent(rel, c);
              const constRes = await evaluateConstitutionRules({
                repoPath: repo.localPath!,
                files: [rel],
                contentByFile: new Map([[rel, c]])
              }).catch(() => ({ findings: [] }));
              const elapsedMs = Math.max(1, Date.now() - t0);
              const totalHits = secretHits.length + sastHits.length + constRes.findings.length;
              daemonMetrics.lastIncrementalMs = elapsedMs;
              daemonMetrics.lastFile = rel;
              daemonMetrics.lastUpdatedAt = new Date().toISOString();
              daemonMetrics.lastDiagnosticsCount = totalHits;
              db.upsertRepoSchedule({ repoId, lastRunAt: daemonMetrics.lastUpdatedAt });
              const lines = [
                ...secretHits.map((h) => `[${h.severity}] ${h.message}`),
                ...sastHits.map((h) => `[${h.severity}] ${h.ruleId}: ${h.message}`),
                ...constRes.findings.map((h) => `[${h.severity}] ${h.title}`)
              ];
              broadcastWsPayload({
                type: 'daemon_update',
                repoId,
                file: rel,
                elapsedMs,
                diagnosticsCount: totalHits
              });
              broadcastWsPayload({
                type: 'terminal_output',
                repoId,
                heading: `Watch Daemon (${rel} · ${elapsedMs}ms)`,
                output: totalHits === 0 ? `0 issues in ${rel} (AST + Constitution + SAST in ${elapsedMs}ms)` : lines.join('\n'),
                isError: totalHits > 0
              });
            }).catch(() => undefined);
          }, 250);
          t.unref?.(); repoWatchTimers.set(repoId, t);
        }));
      } catch { /* ignore unsupported watch */ }
    }
    if (sched.intervalMinutes > 0) {
      const iv = setInterval(() => { if (!isClosing) { db.upsertRepoSchedule({ repoId, lastRunAt: new Date().toISOString(), nextRunAt: new Date(Date.now() + sched.intervalMinutes * 60_000).toISOString() }); queue.enqueueScan({ repoId, repoPath: repo.localPath!, target: 'directory', mode: 'security' }); } }, Math.max(60_000, sched.intervalMinutes * 60_000));
      iv.unref?.(); repoSweepTimers.set(repoId, iv);
    }
  }

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (req as { rawBody?: string }).rawBody = raw;
    try { done(null, raw ? JSON.parse(raw) : {}); } catch (err) { done(err as Error, undefined); }
  });
  await app.register(fastifyRateLimit, { global: true, max: 1000, timeWindow: '1 minute' });
  await app.register(fastifyWebsocket);
  try { await fs.access(publicDir); await app.register(fastifyStatic, { root: publicDir, prefix: '/' }); } catch { /* optional */ }

  app.addHook('onRequest', async (request, reply) => {
    if (!authToken) return;
    const rawPath = request.url.split('?')[0] ?? request.url;
    const isProtected = rawPath.startsWith('/api/') || rawPath === '/mcp' || rawPath.startsWith('/mcp/') || rawPath === '/ws';
    if (!isProtected || rawPath === '/api/health' || rawPath === '/api/webhooks/github' || rawPath.startsWith('/api/webhooks/forge/')) return;
    const bearer = (request.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim();
    const candidate = bearer || ((request.query as { token?: string } | undefined)?.token ?? '');
    if (!verifyAuthToken(candidate, authToken)) {
      return reply.code(401).send({ errorCode: 'CODEPULSE_AUTH_REQUIRED', error: 'Unauthorized: invalid or missing CODEPULSE_AUTH_TOKEN' });
    }
  });

  app.all('/mcp', async (request, reply) => {
    reply.hijack();
    await handleMcpHttpRequest(
      {
        db,
        queue,
        fetchImpl: options.fetchImpl,
        githubOps: {
          listPullRequests: async ({ owner, repo }) => {
            const ghClient = await resolveRepoOctokit({ owner, repo });
            if (!ghClient) {
              throw new Error('GitHub auth required for private repos or set GITHUB_TOKEN.');
            }
            const pulls = await listOpenPullRequests(ghClient.octokit, owner, repo);
            return pulls as unknown as Array<Record<string, unknown>>;
          },
          postPrReview: async (opts) => {
            const ghClient = await resolveRepoOctokit({ owner: opts.owner, repo: opts.repo });
            if (!ghClient) {
              throw new Error('Connect GitHub (App / PAT / gh CLI) to post PR feedback.');
            }
            try {
              if (opts.jobId && !opts.summaryMarkdown) {
                const job = db.getJob(opts.jobId);
                if (!job?.resultJson) throw new Error(`Completed job ${opts.jobId} not found.`);
                const pr = await ghClient.octokit.pulls.get({ owner: opts.owner, repo: opts.repo, pull_number: opts.prNumber });
                const diffRes = await ghClient.octokit.pulls.get({
                  owner: opts.owner,
                  repo: opts.repo,
                  pull_number: opts.prNumber,
                  mediaType: { format: 'diff' }
                });
                const repoCfg = opts.repoPath ? await loadCodePulseRepoConfig(opts.repoPath) : { attribution: undefined };
                return (await publishPrReview({
                  octokit: ghClient.octokit,
                  owner: opts.owner,
                  repo: opts.repo,
                  prNumber: opts.prNumber,
                  commitSha: pr.data.head.sha,
                  output: job.resultJson,
                  prDiffText: String(diffRes.data),
                  attribution: repoCfg.attribution
                })) as unknown as Record<string, unknown>;
              }
              return (await submitHumanReviewedPrFeedback({
                octokit: ghClient.octokit,
                owner: opts.owner,
                repo: opts.repo,
                prNumber: opts.prNumber,
                summaryMarkdown: opts.summaryMarkdown,
                inlineComments: opts.inlineComments ?? [],
                humanConfirmed: Boolean(opts.humanConfirmed)
              })) as unknown as Record<string, unknown>;
            } catch (err) {
              throw new Error(formatGitHubAuthErrorGuidance(err, { owner: opts.owner, repo: opts.repo }));
            }
          },
          createFixPr: async (opts) => {
            const ghClient = await resolveRepoOctokit({ preferUserAuth: true, owner: opts.owner, repo: opts.repo });
            if (!ghClient) {
              throw new Error('Connect user GitHub account (Device Flow / PAT / gh CLI) to fork & open a Fix PR.');
            }
            try {
              return (await forkFixAndOpenContributionPr({
                octokit: ghClient.octokit,
                repoPath: opts.repoPath,
                upstreamOwner: opts.owner,
                upstreamRepo: opts.repo,
                defaultBranch: opts.defaultBranch || 'main',
                branchName: opts.branchName,
                selectedFiles: opts.selectedFiles,
                prTitle: opts.prTitle,
                prBody: opts.prBody,
                commitMessage: opts.commitMessage,
                token: ghClient.token,
                humanConfirmed: opts.humanConfirmed,
                waitForkReadyMs: options.octokitOverride ? 0 : 20_000
              })) as unknown as Record<string, unknown>;
            } catch (err) {
              throw new Error(formatGitHubAuthErrorGuidance(err, { owner: opts.owner, repo: opts.repo }));
            }
          },
          publishJobPrReview: async (opts) => {
            const ghClient = await resolveRepoOctokit({ owner: opts.owner, repo: opts.repo });
            if (!ghClient) return;
            const done = await queue.waitForJob(opts.jobId, 180_000);
            if (!done.resultJson) return;
            const pr = await ghClient.octokit.pulls.get({ owner: opts.owner, repo: opts.repo, pull_number: opts.prNumber });
            const diffRes = await ghClient.octokit.pulls.get({
              owner: opts.owner,
              repo: opts.repo,
              pull_number: opts.prNumber,
              mediaType: { format: 'diff' }
            });
            const repoCfg = opts.repoPath ? await loadCodePulseRepoConfig(opts.repoPath) : { attribution: undefined };
            await publishPrReview({
              octokit: ghClient.octokit,
              owner: opts.owner,
              repo: opts.repo,
              prNumber: opts.prNumber,
              commitSha: pr.data.head.sha,
              output: done.resultJson,
              prDiffText: String(diffRes.data),
              attribution: repoCfg.attribution
            });
          }
        }
      },
      request.raw,
      reply.raw,
      request.body
    );
  });
  const unsubQueueWs = queue.subscribe((ev) => broadcastWsPayload(ev));
  app.get('/ws', { websocket: true }, (socket, request) => {
    if (authToken) {
      const candidate = (request.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim() || new URL(request.url, 'http://localhost').searchParams.get('token') || '';
      if (!verifyAuthToken(candidate, authToken)) { socket.close(4001, 'Unauthorized'); return; }
    }
    wsClients.add(socket);
    socket.on('close', () => wsClients.delete(socket));
    socket.on('error', () => wsClients.delete(socket));
  });

  app.get('/api/health', async () => {
    const aiCfg = resolveActiveAiConfig();
    const activeProfile = (db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? []).find((p) => p.id === db.getSetting<string>('ai.activeProfileId', ''));
    return { ok: true, version: appVer, platform: process.platform, node: process.version, concurrency: queue.concurrency, activeJobs: queue.getActiveCount(), pendingJobs: queue.getPendingCount(), aiProvider: aiCfg.provider, aiModel: aiCfg.model, aiConfigured: new ByokAiClient(aiCfg).isConfigured(), activeProfileId: activeProfile?.id ?? '', activeProfileName: activeProfile?.name ?? '', airGapMode: Boolean(aiCfg.airGapMode), githubConnected: Boolean((await resolveGitHubAuth()) || options.octokitOverride), reposCount: db.listRepos().length, isDesktop: Boolean(options.desktopBridge), authRequired: Boolean(authToken), mcpToolCount: 52 };
  });

  app.get('/api/daemon/status', async () => ({
    watchingCount: repoWatchers.size,
    ...daemonMetrics
  }));

  const ctx: WebServerContext = {
    app, db, queue, options, appVer, host, port, envPath, reposCacheRoot, authToken, pendingPrNotices,
    resolveHttpWorkspacePath, resolveRepoOctokit, resolveActiveAiConfig, persistSecretsRecord, profileEnvPrefix, sanitizeProfileForApi,
    broadcastWsPayload, trackBackgroundTask, handlePrEventTrigger, refreshPoller, pollNow,
    setPollIntervalSeconds: (s) => { pollIntervalSeconds = s; }, getPollIntervalSeconds: () => pollIntervalSeconds,
    isPollerActive: () => Boolean(activePoller),
    applyRepoAutomationRuntime, isServerClosing: () => isClosing
  };

  registerReposAndJobsRoutes(app, ctx);
  registerWorkspaceIntelligenceRoutes(app, ctx);
  registerSettingsVaultRoutes(app, ctx, { watchCount: () => repoWatchers.size, sweepCount: () => repoSweepTimers.size, hasWatcher: (id) => repoWatchers.has(id), hasSweep: (id) => repoSweepTimers.has(id) });
  registerGithubChatRoutes(app, ctx);
  registerTerminalRoutes(app, ctx);
  registerCreditsAndTestingRoutes(app, ctx);

  await refreshPoller();
  await app.listen({ port, host });
  const addr = app.server.address();
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${typeof addr === 'object' && addr ? addr.port : port}`;
  return {
    app, db, queue, url, pollNow,
    close: async () => {
      isClosing = true; unsubQueueWs(); wsClients.clear(); activePoller?.stop(); activePoller = null;
      for (const w of repoWatchers.values()) w.close(); repoWatchers.clear();
      for (const t of repoWatchTimers.values()) clearTimeout(t); repoWatchTimers.clear();
      for (const iv of repoSweepTimers.values()) clearInterval(iv); repoSweepTimers.clear();
      await Promise.allSettled(Array.from(inFlightTriggers));
      await app.close(); db.close();
    }
  };
}
