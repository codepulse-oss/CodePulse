import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  ByokAiClient,
  COMPLIANCE_PACKS,
  CURATED_AI_MODELS,
  CodePulseDatabase,
  DEFAULT_MODELS_BY_PROVIDER,
  GitAdapter,
  TreeSitterGraphIndexer,
  addIgnoredPattern,
  analyzeDeadCodeAndUnusedDeps,
  applyAstGrepFix,
  auditSupplyChainTrust,
  buildGuidedWalkthrough,
  buildStandaloneHtmlReport,
  computeHotspotMatrix,
  computePulseScore,
  computeWeightedPageRank,
  createPreFixSnapshot,
  detectArchitectureLayerViolations,
  estimateScanBudget,
  estimateScanPreFlight,
  explainFindingLikeImNew,
  fetchOfficialCveRecord,
  generateProjectDocs,
  generateProjectSbom,
  generateSeoGeoAssetsForRepo,
  generateSmartContextPack,
  generateUnitTestsForTarget,
  getRepoHookStatus,
  getSymbolCallHierarchy,
  installGitHooks,
  loadAstGrepRules,
  loadCachedProjectDocs,
  loadCodePulseRepoConfig,
  loadFeedbackMemory,
  maskSecrets,
  persistEnvVariables,
  rankComplexityHotspots,
  readCodePulseIgnore,
  removeBaselineSuppression,
  removeIgnoredPattern,
  renderExecutiveAuditHtml,
  renderRepoPageRankMap,
  renderReviewMarkdown,
  renderSarifReport,
  resolveAiConfigFromEnv,
  restorePreFixSnapshot,
  revalidateFindings,
  runAstGrepRulesOnFile,
  runCommand,
  runControlledAutoFix,
  runCrossLayerDriftRadar,
  runLiveRuntimeAccessibilityAndSeoAudit,
  saveMarkdownReport,
  scanGitHistoryForSecrets,
  scanSecretsWithRegistry,
  scanSeoAndGeo,
  testAstGrepPatternOnRepo,
  uninstallGitHooks,
  upsertBaselineSuppression,
  verifyTeamBaseline,
  writeCodePulseIgnore,
  writeFileAtomic,
  type AiProfileRecord,
  type AiProviderConfig,
  type AiProviderKind,
  type CompliancePackId,
  type ReviewMode,
  type ReviewTarget
} from '@codepulse-oss/core';
import type { Octokit } from '@octokit/rest';
import {
  GitHubRepoPoller,
  answerNaturalLanguagePrQuestion,
  babysitPrThreads,
  autoResolveRevalidatedThreads,
  buildEditablePrFeedbackDraft,
  buildGitHubAppManifest,
  checkGitHubRepoOwnership,
  diagnoseFailedPrChecks,
  computePrReviewMetrics,
  createOctokitClient,
  createWebhookRouter,
  detectStackedPrChains,
  ensureManagedRepoClone,
  exchangeGitHubAppManifestCode,
  fetchPublicPrMetadata,
  forkFixAndOpenContributionPr,
  listAccessibleBitbucketRepos,
  listAccessibleGitHubRepos,
  listAccessibleGitLabProjects,
  listOpenPullRequests,
  listWorkingTreeChanges,
  parsePublicRepoInput,
  persistGitHubAppCredentialsToEnv,
  pollGitHubDeviceFlow,
  publishPrReview,
  pushGuardedCommitFixToPrBranch,
  renderGitHubManifestRedirectHtml,
  resolveGitHubAuth,
  startGitHubDeviceFlow,
  submitHumanReviewedPrFeedback,
  verifyGitHubWebhookSignature,
  type PrEventTrigger
} from '@codepulse-oss/github';
import {
  JobQueueManager,
  detectInstalledPlatforms,
  handleMcpHttpRequest,
  installAgentBridges,
  type AgentPlatform
} from '@codepulse-oss/mcp';
import { safeResolveInside } from '@codepulse-oss/core';

function verifyAuthToken(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface UpdateStatusPayload {
  currentVersion: string;
  status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error';
  latestVersion?: string;
  releaseNotes?: string;
  downloadPercent?: number;
  errorMessage?: string;
  isDesktop?: boolean;
  manualDownloadOnly?: boolean;
  releaseUrl?: string;
}

export interface DesktopPreferences {
  closeAction: 'tray' | 'quit';
  openAtLogin: boolean;
  checkUpdatesOnStartup: boolean;
  autoDownloadUpdates: boolean;
  muteNotifications?: boolean;
  hwAccel?: boolean;
}

export interface DesktopBridge {
  getUpdateStatus: () => UpdateStatusPayload | Promise<UpdateStatusPayload>;
  checkForUpdates: () => Promise<UpdateStatusPayload>;
  downloadUpdate: () => Promise<UpdateStatusPayload>;
  installUpdateAndRestart: () => void | Promise<void>;
  pickLocalFolder?: () => Promise<string | null>;
  getDesktopPrefs?: () => Promise<DesktopPreferences>;
  setDesktopPrefs?: (patch: Partial<DesktopPreferences>) => Promise<DesktopPreferences>;
  exportPdf?: (html: string, suggestedFilename: string) => Promise<{ saved: boolean; path?: string }>;
}

export interface SecretVaultAdapter {
  saveSecrets: (updates: Record<string, string>) => Promise<void>;
  loadSecrets?: () => Promise<Record<string, string>>;
}

export { CURATED_AI_MODELS };

export interface ServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  envPath?: string;
  authToken?: string;
  concurrency?: number;
  publicDir?: string;
  fetchImpl?: typeof fetch;
  octokitOverride?: Octokit;
  pollIntervalSeconds?: number;
  skipRemoteSync?: boolean;
  secretVault?: SecretVaultAdapter;
  desktopBridge?: DesktopBridge;
  appVersion?: string;
}

export interface PendingPrNotice {
  key: string;
  owner: string;
  repo: string;
  prNumber: number;
  headSha: string;
  baseRef: string;
  headRef: string;
  title?: string;
  installationId?: number;
  detectedAt: string;
}

export interface CodePulseAppInstance {
  app: FastifyInstance;
  db: CodePulseDatabase;
  queue: JobQueueManager;
  url: string;
  pollNow: (opts?: { autoEnqueue?: boolean }) => Promise<{ polledRepos: number; triggers: PrEventTrigger[]; pendingPrs: PendingPrNotice[] }>;
  close: () => Promise<void>;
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

  const appVer = options.appVersion ?? '3.1.6';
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
      if (resolved === base || resolved.startsWith(prefix)) {
        return resolved;
      }
    }
    throw new Error('Workspace path must reside within a registered repository, workspace root, cache, or temp directory.');
  }

  let activePoller: GitHubRepoPoller | null = null;
  let isClosing = false;
  const inFlightTriggers = new Set<Promise<void>>();
  const pendingPrNotices = new Map<string, PendingPrNotice>();
  const wsClients = new Set<{ send: (data: string) => void }>();
  let pollIntervalSeconds =
    options.pollIntervalSeconds ?? db.getSetting<number>('github.pollSeconds') ?? Number(process.env.CODEPULSE_GITHUB_POLL_SECONDS ?? 60);

  function broadcastWsPayload(payloadObj: unknown): void {
    const payload = JSON.stringify(payloadObj);
    for (const client of wsClients) {
      try {
        client.send(payload);
      } catch {
        wsClients.delete(client);
      }
    }
  }

  function trackBackgroundTask(promise: Promise<void>): void {
    inFlightTriggers.add(promise);
    void promise.finally(() => inFlightTriggers.delete(promise));
  }

  const AI_PROVIDER_KEY_ENV: Record<AiProviderKind, string> = {
    'pollinations-free': 'CODEPULSE_POLLINATIONS_UNUSED',
    gemini: 'GEMINI_API_KEY',
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    groq: 'GROQ_API_KEY',
    cerebras: 'CEREBRAS_API_KEY',
    deepseek: 'DEEPSEEK_API_KEY',
    mistral: 'MISTRAL_API_KEY',
    xai: 'XAI_API_KEY',
    together: 'TOGETHER_API_KEY',
    'github-models': 'GITHUB_TOKEN',
    openrouter: 'OPENROUTER_API_KEY',
    ollama: 'CODEPULSE_AI_API_KEY',
    lmstudio: 'CODEPULSE_AI_API_KEY',
    'openai-compatible': 'CODEPULSE_AI_API_KEY'
  };

  function profileEnvPrefix(profileId: string): string {
    return `CODEPULSE_PROFILE_${profileId.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
  }

  async function persistSecretsRecord(updates: Record<string, string | undefined>): Promise<void> {
    const cleanUpdates: Record<string, string> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) {
        cleanUpdates[k] = v;
        process.env[k] = v;
      }
    }
    if (Object.keys(cleanUpdates).length === 0) return;
    if (options.secretVault) {
      await options.secretVault.saveSecrets(cleanUpdates);
    } else {
      await persistEnvVariables(envPath, cleanUpdates);
    }
  }

  function sanitizeProfileForApi(p: AiProfileRecord): AiProfileRecord {
    const prefix = profileEnvPrefix(p.id);
    const key = process.env[`${prefix}_KEY`];
    const hasCustomHeaders = Boolean(process.env[`${prefix}_HEADERS`]);
    return {
      ...p,
      hasApiKey: Boolean(key && key.length > 0),
      maskedKey: maskSecretTail(key),
      hasCustomHeaders
    };
  }

  function resolveActiveAiConfig(overrides: Partial<AiProviderConfig> & { profileId?: string } = {}): AiProviderConfig {
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const activeId = overrides.profileId || db.getSetting<string>('ai.activeProfileId', '');
    const active = profiles.find((p) => p.id === activeId);

    const provider = overrides.provider ?? active?.provider ?? db.getSetting<AiProviderKind>('ai.provider');
    const model = overrides.model ?? active?.model ?? db.getSetting<string>('ai.model');
    const fastModel = overrides.fastModel ?? active?.fastModel ?? db.getSetting<string>('ai.fastModel');
    const baseUrl = overrides.baseUrl !== undefined ? overrides.baseUrl : active?.baseUrl ?? db.getSetting<string>('ai.baseUrl');
    const timeoutSec = active?.timeoutSec ?? db.getSetting<number>('ai.timeoutSec', 90) ?? 90;
    const airGapMode = overrides.airGapMode ?? (db.getSetting<boolean>('network.airGapMode', false) === true);
    const proxyUrl = overrides.proxyUrl ?? (db.getSetting<string>('network.proxyUrl', '') || undefined);

    let apiKey = overrides.apiKey;
    let customHeaders = overrides.customHeaders;
    if (active) {
      const prefix = profileEnvPrefix(active.id);
      if (!apiKey && process.env[`${prefix}_KEY`]) {
        apiKey = process.env[`${prefix}_KEY`];
      }
      if (!customHeaders && process.env[`${prefix}_HEADERS`]) {
        try {
          customHeaders = JSON.parse(process.env[`${prefix}_HEADERS`] || '{}') as Record<string, string>;
        } catch {
          // Ignore malformed custom header JSON
        }
      }
    }

    return resolveAiConfigFromEnv({
      ...overrides,
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(fastModel ? { fastModel } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(customHeaders ? { customHeaders } : {}),
      ...(active?.temperature !== undefined ? { temperature: active.temperature } : {}),
      ...(active?.maxOutputTokens ? { maxOutputTokens: active.maxOutputTokens } : {}),
      timeoutMs: overrides.timeoutMs ?? timeoutSec * 1000,
      airGapMode,
      proxyUrl,
      privacyFirewall: overrides.privacyFirewall ?? active?.privacyFirewall ?? (db.getSetting<boolean>('ai.privacyFirewall', true) !== false)
    });
  }

  async function resolveRepoOctokit(installationId?: number): Promise<{ octokit: Octokit; token?: string } | null> {
    if (options.octokitOverride) {
      return { octokit: options.octokitOverride, token: process.env.GITHUB_TOKEN };
    }
    const auth = await resolveGitHubAuth({ installationId });
    if (!auth) return null;
    try {
      const octokit = await createOctokitClient(auth);
      return { octokit, token: auth.token };
    } catch {
      return null;
    }
  }

  async function handlePrEventTrigger(
    trigger: PrEventTrigger,
    opts: { source?: 'poll' | 'webhook' | 'manual' } = {}
  ): Promise<void> {
    const triggerKey = `${trigger.owner}/${trigger.repo}#${trigger.prNumber}`;

    // Opt-in background scanning: by default (`autoScanOpenPrsOnPoll = false`), polling notifies the user instead of spending AI tokens silently
    if (opts.source === 'poll' && trigger.type === 'pull_request' && !trigger.command) {
      const autoScan = db.getSetting<boolean>('github.autoScanOpenPrsOnPoll', false) === true;
      if (!autoScan) {
        pendingPrNotices.set(triggerKey, {
          key: triggerKey,
          owner: trigger.owner,
          repo: trigger.repo,
          prNumber: trigger.prNumber,
          headSha: trigger.headSha,
          baseRef: trigger.baseRef,
          headRef: trigger.headRef,
          title: trigger.prTitle,
          installationId: trigger.installationId,
          detectedAt: new Date().toISOString()
        });
        broadcastWsPayload({
          type: 'pr_updates_detected',
          pendingPrs: Array.from(pendingPrNotices.values())
        });
        return;
      }
    }

    pendingPrNotices.delete(triggerKey);

    let repo = db
      .listRepos()
      .find((r) => r.githubOwner === trigger.owner && r.githubRepo === trigger.repo);

    if (!repo) {
      repo = db.upsertRepo({
        name: `${trigger.owner}/${trigger.repo}`,
        githubOwner: trigger.owner,
        githubRepo: trigger.repo,
        defaultBranch: trigger.baseRef || 'main',
        authMode: 'pat'
      });
    }

    const ghClient = await resolveRepoOctokit(trigger.installationId);

    // Auto-clone remote GitHub repo into managed workspace cache if no localPath exists yet
    if (!repo.localPath) {
      if (options.skipRemoteSync || isClosing) {
        return;
      }
      try {
        const clonedPath = await ensureManagedRepoClone({
          reposCacheRoot,
          owner: trigger.owner,
          repo: trigger.repo,
          token: ghClient?.token,
          prNumber: trigger.prNumber,
          baseRef: trigger.baseRef
        });
        repo = db.upsertRepo({
          id: repo.id,
          name: repo.name,
          localPath: clonedPath,
          githubOwner: repo.githubOwner,
          githubRepo: repo.githubRepo,
          defaultBranch: repo.defaultBranch,
          authMode: repo.authMode,
          autofixEnabled: repo.autofixEnabled
        });
      } catch {
        // If remote clone is unreachable, cannot enqueue local filesystem review
        return;
      }
    }

    const repoPath = repo.localPath!;
    const outputRule = db.getOutputRuleForRepo(repo.id);
    const shouldPublishGithub = outputRule ? outputRule.postGithubComments : true;
    const cmd = trigger.command?.command;

    // Handle natural-language PR question, /explain, /describe, /add_docs, or /test
    if (cmd === 'question' || cmd === 'explain' || cmd === 'describe' || cmd === 'add_docs' || cmd === 'test') {
      if (ghClient && shouldPublishGithub) {
        if (cmd === 'test') {
          const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
          const latestJob = db.listJobs(10).find((j) => j.repoId === repo.id && j.resultJson?.findings.length);
          const targetFinding = latestJob?.resultJson?.findings[0];
          const targetFile =
            trigger.command?.args?.trim() ||
            targetFinding?.file ||
            db.getAstNodesForRepo(repo.id).find((n) => n.kind === 'function')?.file;
          if (targetFile) {
            const gen = await generateUnitTestsForTarget({
              repoPath,
              targetFile,
              finding: targetFinding,
              astNodes: db.getAstNodesForRepo(repo.id),
              aiClient
            });
            await ghClient.octokit.issues.createComment({
              owner: trigger.owner,
              repo: trigger.repo,
              issue_number: trigger.prNumber,
              body: `### CodePulse Generated Unit Test (\`${gen.suggestedTestPath}\` · ${gen.framework})\n\n\`\`\`\n${gen.testCode.slice(0, 6000)}\n\`\`\``
            });
          }
          return;
        }
        if (cmd === 'add_docs') {
          const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
          const docs = await generateProjectDocs({
            db,
            repoId: repo.id,
            repoPath,
            repoName: repo.name,
            aiClient
          });
          await ghClient.octokit.issues.createComment({
            owner: trigger.owner,
            repo: trigger.repo,
            issue_number: trigger.prNumber,
            body: `### CodePulse Architecture Docs Updated\n\nGenerated ${docs.writtenFiles.length} doc artifact(s) from the AST graph.\n\n${docs.architectureMd.slice(0, 4000)}`
          });
        } else {
          const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
          const prompt =
            cmd === 'describe'
              ? 'Provide a structured PR Walkthrough summary grouped by module, key changes, and blast radius risks.'
              : trigger.command?.args || trigger.command?.rawText || 'Explain this PR';
          const replyBody = await answerNaturalLanguagePrQuestion({
            question: prompt,
            astNodes: db.getAstNodesForRepo(repo.id),
            aiClient
          });
          await ghClient.octokit.issues.createComment({
            owner: trigger.owner,
            repo: trigger.repo,
            issue_number: trigger.prNumber,
            body: replyBody
          });
        }
      }
      return;
    }

    const mode: ReviewMode =
      cmd === 'comprehensive'
        ? 'comprehensive'
        : cmd === 'ultrareview'
          ? 'ultrareview'
          : cmd === 'adversarial'
            ? 'adversarial'
            : cmd === 'security'
              ? 'security'
              : cmd === 'fast' as unknown as string
                ? 'fast'
                : 'debate';

    const usesManagedPrRefs = repoPath.startsWith(path.resolve(reposCacheRoot));
    const job = queue.enqueueScan({
      repoId: repo.id,
      repoPath,
      target: cmd === 'scan-main' ? 'main_full' : 'branch_diff',
      mode,
      baseRef: usesManagedPrRefs && trigger.baseRef ? `origin/${trigger.baseRef}` : trigger.baseRef,
      headRef: usesManagedPrRefs && trigger.prNumber ? `origin/pr-${trigger.prNumber}` : trigger.headRef || 'HEAD',
      prNumber: trigger.prNumber
    });

    if (ghClient && shouldPublishGithub && trigger.prNumber) {
      void queue
        .waitForJob(job.id, 180_000)
        .then(async (done) => {
          if (!done.resultJson) return;
          const pr = await ghClient.octokit.pulls.get({
            owner: trigger.owner,
            repo: trigger.repo,
            pull_number: trigger.prNumber
          });
          const diffRes = await ghClient.octokit.pulls.get({
            owner: trigger.owner,
            repo: trigger.repo,
            pull_number: trigger.prNumber,
            mediaType: { format: 'diff' }
          });
          const prDiffText = String(diffRes.data);
          const repoCfg = await loadCodePulseRepoConfig(repoPath);
          await publishPrReview({
            octokit: ghClient.octokit,
            owner: trigger.owner,
            repo: trigger.repo,
            prNumber: trigger.prNumber,
            commitSha: pr.data.head.sha,
            output: done.resultJson,
            prDiffText,
            commentPolicy: outputRule?.commentPolicy,
            attribution: repoCfg.attribution
          });
          await babysitPrThreads({
            db,
            octokit: ghClient.octokit,
            repoId: repo.id,
            owner: trigger.owner,
            repo: trigger.repo,
            prNumber: trigger.prNumber,
            headSha: pr.data.head.sha,
            latestReview: done.resultJson,
            prDiffText
          });
        })
        .catch(() => undefined);
    }
  }

  async function refreshPoller(): Promise<void> {
    if (activePoller) {
      activePoller.stop();
      activePoller = null;
    }
    if (pollIntervalSeconds <= 0) return;

    const ghClient = await resolveRepoOctokit();
    if (!ghClient) return;

    const ghRepos = db
      .listRepos()
      .filter((r) => Boolean(r.githubOwner && r.githubRepo))
      .map((r) => ({ owner: r.githubOwner!, repo: r.githubRepo! }));

    activePoller = new GitHubRepoPoller(ghClient.octokit, db, (trig) => handlePrEventTrigger(trig, { source: 'poll' }));
    if (ghRepos.length > 0) {
      activePoller.startPolling(ghRepos, pollIntervalSeconds);
    }
  }

  async function pollNow(
    opts: { autoEnqueue?: boolean } = {}
  ): Promise<{ polledRepos: number; triggers: PrEventTrigger[]; pendingPrs: PendingPrNotice[] }> {
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) {
      throw new Error('GitHub credentials not configured (set GITHUB_TOKEN or connect GitHub App).');
    }
    const sourceMode = opts.autoEnqueue ? 'manual' : 'poll';
    const poller = new GitHubRepoPoller(ghClient.octokit, db, (trig) => handlePrEventTrigger(trig, { source: sourceMode }));
    const ghRepos = db
      .listRepos()
      .filter((r) => Boolean(r.githubOwner && r.githubRepo))
      .map((r) => ({ owner: r.githubOwner!, repo: r.githubRepo! }));

    const allTriggers: PrEventTrigger[] = [];
    for (const r of ghRepos) {
      const trigs = await poller.pollRepoOnce(r.owner, r.repo);
      allTriggers.push(...trigs);
    }
    return {
      polledRepos: ghRepos.length,
      triggers: allTriggers,
      pendingPrs: Array.from(pendingPrNotices.values())
    };
  }

  // Preserve exact raw payload string for timing-safe GitHub HMAC signature verification
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (req as { rawBody?: string }).rawBody = raw;
    try {
      done(null, raw ? JSON.parse(raw) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(fastifyRateLimit, {
    global: true,
    max: 1000,
    timeWindow: '1 minute'
  });

  await app.register(fastifyWebsocket);

  try {
    await fs.access(publicDir);
    await app.register(fastifyStatic, {
      root: publicDir,
      prefix: '/'
    });
  } catch {
    // Public dir optional in unit test mode
  }

  // Timing-safe API, MCP & WebSocket token guard for server/Docker deployments
  app.addHook('onRequest', async (request, reply) => {
    if (!authToken) return;
    const rawPath = request.url.split('?')[0] ?? request.url;
    const isProtected = rawPath.startsWith('/api/') || rawPath === '/mcp' || rawPath.startsWith('/mcp/') || rawPath === '/ws';
    if (!isProtected || rawPath === '/api/health' || rawPath === '/api/webhooks/github') {
      return;
    }
    const header = request.headers.authorization ?? '';
    const bearer = header.replace(/^Bearer\s+/i, '').trim();
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    const candidate = bearer || queryToken || '';
    if (!verifyAuthToken(candidate, authToken)) {
      return reply.code(401).send({ error: 'Unauthorized: invalid or missing CODEPULSE_AUTH_TOKEN' });
    }
  });

  // Streamable HTTP / SSE MCP Endpoint for Docker, Cloud & IDE agents
  app.all('/mcp', async (request, reply) => {
    reply.hijack();
    await handleMcpHttpRequest({ db, queue }, request.raw, reply.raw, request.body);
  });

  // WebSocket live job stream
  queue.subscribe((ev) => {
    broadcastWsPayload(ev);
  });

  app.get('/ws', { websocket: true }, (socket, request) => {
    if (authToken) {
      const urlObj = new URL(request.url, 'http://localhost');
      const header = request.headers.authorization ?? '';
      const bearer = header.replace(/^Bearer\s+/i, '').trim();
      const candidate = bearer || urlObj.searchParams.get('token') || '';
      if (!verifyAuthToken(candidate, authToken)) {
        socket.close(4001, 'Unauthorized');
        return;
      }
    }
    wsClients.add(socket);
    socket.on('close', () => wsClients.delete(socket));
  });

  // --- Health ---
  app.get('/api/health', async () => {
    const aiCfg = resolveActiveAiConfig();
    const aiClient = new ByokAiClient(aiCfg);
    const ghAuth = await resolveGitHubAuth();
    const activeProfileId = db.getSetting<string>('ai.activeProfileId', '');
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const activeProfile = profiles.find((p) => p.id === activeProfileId);
    return {
      ok: true,
      version: options.appVersion ?? '3.1.7',
      platform: process.platform,
      node: process.version,
      concurrency: queue.concurrency,
      activeJobs: queue.getActiveCount(),
      pendingJobs: queue.getPendingCount(),
      aiProvider: aiCfg.provider,
      aiModel: aiCfg.model,
      aiConfigured: aiClient.isConfigured(),
      activeProfileId: activeProfile?.id ?? '',
      activeProfileName: activeProfile?.name ?? '',
      airGapMode: Boolean(aiCfg.airGapMode),
      githubConnected: Boolean(ghAuth || options.octokitOverride),
      reposCount: db.listRepos().length,
      isDesktop: Boolean(options.desktopBridge),
      authRequired: Boolean(authToken)
    };
  });

  // --- Repositories ---
  app.get('/api/repos', async () => {
    return { repos: db.listRepos() };
  });

  app.post('/api/repos', async (request, reply) => {
    const body = (request.body ?? {}) as {
      name?: string;
      localPath?: string;
      githubOwner?: string;
      githubRepo?: string;
      defaultBranch?: string;
      authMode?: 'local' | 'pat' | 'github_app';
      autofixEnabled?: boolean;
    };
    if (!body.localPath && !(body.githubOwner && body.githubRepo)) {
      return reply.code(400).send({ error: 'Provide localPath or githubOwner + githubRepo' });
    }
    const absLocal = body.localPath ? path.resolve(body.localPath) : null;
    const name = body.name ?? (absLocal ? path.basename(absLocal) : `${body.githubOwner}/${body.githubRepo}`);
    const repo = db.upsertRepo({
      name,
      localPath: absLocal,
      githubOwner: body.githubOwner ?? null,
      githubRepo: body.githubRepo ?? null,
      defaultBranch: body.defaultBranch ?? 'main',
      authMode: body.authMode ?? (body.githubOwner ? 'pat' : 'local'),
      autofixEnabled: Boolean(body.autofixEnabled)
    });
    if (repo.githubOwner && repo.githubRepo) {
      void refreshPoller().catch(() => undefined);
    }
    return { repo };
  });

  // 1-Click Import Public Repo / PR URL (GitHub, GitLab, Bitbucket; anonymous or authenticated)
  app.post('/api/repos/import-url', async (request, reply) => {
    const body = (request.body ?? {}) as { url?: string; defaultBranch?: string };
    if (!body.url?.trim()) {
      return reply.code(400).send({ error: 'Public repository or PR URL is required.' });
    }

    const gitLabBaseUrl = db.getSetting<string>('provider.gitlab.baseUrl') ?? process.env.GITLAB_BASE_URL;
    let parsed;
    try {
      parsed = parsePublicRepoInput(body.url, { gitLabBaseUrl: gitLabBaseUrl || undefined });
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }

    const ghClient = await resolveRepoOctokit().catch(() => null);
    const glToken = db.getSetting<string>('provider.gitlab.token') || process.env.GITLAB_TOKEN || '';
    const bbToken = db.getSetting<string>('provider.bitbucket.token') || process.env.BITBUCKET_TOKEN || '';
    const cloneToken =
      parsed.provider === 'gitlab'
        ? glToken || undefined
        : parsed.provider === 'bitbucket'
          ? bbToken || undefined
          : ghClient?.token;

    let defaultBranch = body.defaultBranch?.trim() || 'main';
    let isOwnedByUser = false;
    let prMetadata: Awaited<ReturnType<typeof fetchPublicPrMetadata>> | null = null;

    if (!options.skipRemoteSync) {
      if (parsed.kind === 'pr' && parsed.prNumber) {
        try {
          prMetadata = await fetchPublicPrMetadata({
            provider: parsed.provider,
            owner: parsed.owner,
            repo: parsed.repo,
            prNumber: parsed.prNumber,
            octokit: parsed.provider === 'github' ? ghClient?.octokit : null,
            token: cloneToken,
            gitLabBaseUrl: gitLabBaseUrl || undefined,
            fetchImpl: options.fetchImpl
          });
          defaultBranch = prMetadata.defaultBranch || defaultBranch;
          isOwnedByUser = prMetadata.isOwnedByUser;
        } catch {
          // Proceed with shallow PR ref fetch if REST API is rate-limited
        }
      } else if (parsed.provider === 'github') {
        const ownership = await checkGitHubRepoOwnership(parsed.owner, parsed.repo, ghClient?.octokit);
        defaultBranch = body.defaultBranch?.trim() || ownership.defaultBranch;
        isOwnedByUser = ownership.isOwnedByUser;
      }
    }

    let clonedPath: string | null = null;
    if (!options.skipRemoteSync) {
      try {
        clonedPath = await ensureManagedRepoClone({
          reposCacheRoot,
          provider: parsed.provider,
          owner: parsed.owner,
          repo: parsed.repo,
          cloneUrl: parsed.cloneUrl,
          gitLabBaseUrl: gitLabBaseUrl || undefined,
          token: cloneToken,
          prNumber: parsed.prNumber,
          baseRef: prMetadata?.baseRef ?? defaultBranch
        });
      } catch (err) {
        return reply.code(502).send({ error: maskSecrets((err as Error).message) });
      }
    }

    const repo = db.upsertRepo({
      name: parsed.fullName,
      localPath: clonedPath,
      githubOwner: parsed.owner,
      githubRepo: parsed.repo,
      defaultBranch,
      authMode: cloneToken ? 'pat' : 'local',
      sourceType: parsed.sourceType,
      isOwnedByUser,
      providerUrl: parsed.webUrl,
      autofixEnabled: false
    });

    return { repo, parsed, prMetadata };
  });

  app.delete('/api/repos/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = db.deleteRepo(id);
    if (!deleted) return reply.code(404).send({ error: 'Repository not found' });
    void refreshPoller().catch(() => undefined);
    return { ok: true, deleted: true, repoId: id };
  });

  // --- Jobs & Concurrent Queue ---
  app.get('/api/jobs', async () => {
    return {
      jobs: db.listJobSummaries(60),
      activeCount: queue.getActiveCount(),
      pendingCount: queue.getPendingCount(),
      concurrency: queue.concurrency
    };
  });

  app.delete('/api/jobs/history', async () => {
    const cleared = queue.clearCompleted();
    return { ok: true, cleared };
  });

  app.post('/api/jobs', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      repoPath?: string;
      target?: ReviewTarget;
      mode?: ReviewMode;
      baseRef?: string;
      headRef?: string;
      prNumber?: number;
      directoryPath?: string;
      saveMarkdownOnce?: boolean;
      exportDir?: string;
      postToGithub?: boolean;
    };
    let repo = body.repoId ? db.getRepo(body.repoId) : null;
    let repoPath: string | undefined;
    try {
      repoPath = resolveHttpWorkspacePath(body.repoPath, repo?.localPath);
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }

    if (!repoPath && repo?.githubOwner && repo?.githubRepo && !options.skipRemoteSync) {
      const ghClient = await resolveRepoOctokit();
      const repoProvider =
        repo.sourceType === 'gitlab' ? 'gitlab' : repo.sourceType === 'bitbucket' ? 'bitbucket' : 'github';
      repoPath = await ensureManagedRepoClone({
        reposCacheRoot,
        provider: repoProvider,
        owner: repo.githubOwner,
        repo: repo.githubRepo,
        cloneUrl: repo.providerUrl ?? undefined,
        token: ghClient?.token,
        prNumber: body.prNumber,
        baseRef: body.baseRef ?? repo.defaultBranch
      });
      repo = db.upsertRepo({
        id: repo.id,
        name: repo.name,
        localPath: repoPath,
        githubOwner: repo.githubOwner,
        githubRepo: repo.githubRepo,
        defaultBranch: repo.defaultBranch,
        authMode: repo.authMode,
        sourceType: repo.sourceType,
        isOwnedByUser: repo.isOwnedByUser,
        providerUrl: repo.providerUrl,
        autofixEnabled: repo.autofixEnabled
      });
    } else if (repoPath && repo?.githubOwner && repo?.githubRepo && body.target === 'pr' && body.prNumber && !options.skipRemoteSync) {
      const ghClient = await resolveRepoOctokit();
      const repoProvider =
        repo.sourceType === 'gitlab' ? 'gitlab' : repo.sourceType === 'bitbucket' ? 'bitbucket' : 'github';
      await ensureManagedRepoClone({
        reposCacheRoot,
        provider: repoProvider,
        owner: repo.githubOwner,
        repo: repo.githubRepo,
        cloneUrl: repo.providerUrl ?? undefined,
        token: ghClient?.token,
        prNumber: body.prNumber,
        baseRef: body.baseRef ?? repo.defaultBranch
      }).catch(() => undefined);
    }

    if (!repoPath) {
      return reply.code(400).send({ error: 'Repository localPath or connected GitHub owner/repo is required to execute scan.' });
    }

    const usesManagedPrRefs = repoPath.startsWith(path.resolve(reposCacheRoot));
    const effectiveTarget: ReviewTarget = body.target ?? 'local_uncommitted';
    const effectiveBase =
      effectiveTarget === 'pr' && usesManagedPrRefs && (body.baseRef ?? repo?.defaultBranch)
        ? `origin/${body.baseRef ?? repo?.defaultBranch}`
        : body.baseRef;
    const effectiveHead =
      effectiveTarget === 'pr' && usesManagedPrRefs && body.prNumber
        ? `origin/pr-${body.prNumber}`
        : body.headRef;

    const job = queue.enqueueScan({
      repoId: repo?.id,
      repoPath,
      target: effectiveTarget,
      mode: body.mode ?? 'debate',
      baseRef: effectiveBase,
      headRef: effectiveHead,
      prNumber: body.prNumber,
      directoryPath: body.directoryPath,
      saveMarkdownOnce: body.saveMarkdownOnce,
      exportDir: body.exportDir
    });

    if (body.postToGithub && body.prNumber && repo?.githubOwner && repo?.githubRepo) {
      const ghClient = await resolveRepoOctokit();
      if (ghClient) {
        const owner = repo.githubOwner;
        const repoName = repo.githubRepo;
        const prNumber = body.prNumber;
        const targetPath = repoPath;
        trackBackgroundTask(
          queue
            .waitForJob(job.id, 180_000)
            .then(async (done) => {
              if (!done.resultJson) return;
              const pr = await ghClient.octokit.pulls.get({ owner, repo: repoName, pull_number: prNumber });
              const diffRes = await ghClient.octokit.pulls.get({
                owner,
                repo: repoName,
                pull_number: prNumber,
                mediaType: { format: 'diff' }
              });
              const repoCfg = await loadCodePulseRepoConfig(targetPath);
              await publishPrReview({
                octokit: ghClient.octokit,
                owner,
                repo: repoName,
                prNumber,
                commitSha: pr.data.head.sha,
                output: done.resultJson,
                prDiffText: String(diffRes.data),
                attribution: repoCfg.attribution
              });
            })
            .catch(() => undefined)
        );
      }
    }

    broadcastWsPayload({
      type: 'queue_update',
      jobId: job.id,
      activeCount: queue.getActiveCount(),
      pendingCount: queue.getPendingCount()
    });
    return { job };
  });

  app.get('/api/jobs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    const findings = job.resultJson?.findings ?? [];
    const prMetrics = job.resultJson
      ? computePrReviewMetrics(
          Array.from(new Set(findings.map((f) => f.file))).map((file) => ({
            oldPath: file,
            newPath: file,
            hunks: findings
              .filter((x) => x.file === file)
              .map((x) => ({
                oldStart: x.line_start,
                oldCount: Math.max(1, x.line_end - x.line_start + 1),
                newStart: x.line_start,
                newCount: Math.max(1, x.line_end - x.line_start + 1),
                addedLines: [x.line_start],
                deletedLines: []
              }))
          })),
          findings
        )
      : undefined;
    return { job, ...(prMetrics ? { prMetrics } : {}) };
  });

  app.post('/api/jobs/:id/cancel', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = queue.cancelJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return { job };
  });

  app.post('/api/jobs/:id/retry', async (request, reply) => {
    const { id } = request.params as { id: string };
    const prev = db.getJob(id);
    if (!prev) return reply.code(404).send({ error: 'Job not found' });
    const repo = db.getRepo(prev.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Repository localPath unavailable for retry' });
    const retried = queue.enqueueScan({
      repoId: repo.id,
      repoPath: repo.localPath,
      target: prev.target as ReviewTarget,
      mode: prev.mode as ReviewMode,
      baseRef: prev.baseRef ?? undefined,
      headRef: prev.headRef ?? undefined,
      prNumber: prev.prNumber ?? undefined
    });
    return { job: retried };
  });

  app.post('/api/jobs/estimate', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      repoPath?: string;
      url?: string;
      target?: ReviewTarget;
      mode?: ReviewMode;
      baseRef?: string;
      headRef?: string;
      model?: string;
    };
    const aiCfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model')
    });

    if (body.url && !body.repoId && !body.repoPath) {
      let parsed;
      try {
        parsed = parsePublicRepoInput(body.url);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      const mode: ReviewMode = body.mode ?? (parsed.kind === 'pr' ? 'debate' : 'comprehensive');
      const estFiles = parsed.kind === 'pr' ? 12 : 48;
      const budget = estimateScanBudget({
        filesCount: estFiles,
        totalBytes: estFiles * 3400,
        mode,
        provider: aiCfg.provider,
        model: body.model ?? aiCfg.model,
        fastModel: aiCfg.fastModel
      });
      return {
        parsed,
        estimate: { fileCount: estFiles, addedLines: parsed.kind === 'pr' ? 180 : 1200, truncated: false },
        budget
      };
    }

    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    let repoPath: string | undefined;
    try {
      repoPath = resolveHttpWorkspacePath(body.repoPath, repo?.localPath);
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    if (!repoPath) return reply.code(400).send({ error: 'repoId, repoPath, or url required for pre-flight estimate' });
    const estimate = await estimateScanPreFlight({
      db,
      repoId: repo?.id ?? 'preview',
      repoPath,
      target: body.target ?? 'local_uncommitted',
      baseRef: body.baseRef,
      headRef: body.headRef,
      model: body.model ?? aiCfg.model
    });
    const budget = estimateScanBudget({
      filesCount: Math.max(1, estimate.fileCount),
      totalBytes: Math.max(2048, estimate.fileCount * 3600),
      mode: body.mode ?? 'debate',
      provider: aiCfg.provider,
      model: body.model ?? aiCfg.model,
      fastModel: aiCfg.fastModel
    });
    return {
      estimate: {
        ...estimate,
        ...budget
      }
    };
  });

  // Real-Time Server-Sent Events (SSE) job stream
  app.get('/api/jobs/:id/stream', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });

    reply.raw.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.flushHeaders?.();

    const writeSse = (payload: unknown) => {
      if (reply.raw.writableEnded) return;
      reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    writeSse({ type: 'snapshot', jobId: id, job });
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      reply.raw.end();
      return reply;
    }

    const unsub = queue.subscribe((ev) => {
      if (ev.jobId !== id) return;
      writeSse(ev);
      if (ev.type === 'job_completed' || ev.type === 'job_failed' || ev.type === 'job_cancelled') {
        unsub();
        reply.raw.end();
      }
    });

    request.raw.on('close', () => {
      unsub();
    });
    return reply;
  });

  // Export SARIF v2.1.0 report for GitHub Security Code Scanning
  app.get('/api/jobs/:id/sarif', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const sarif = renderSarifReport(job.resultJson, { toolVersion: appVer });
    void queue.telemetry
      .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: 'sarif' })
      .catch(() => undefined);
    return reply.type('application/sarif+json; charset=utf-8').send(sarif);
  });

  // Guided 30-Second PR Walkthrough Order ("Architectural Story Order")
  app.get('/api/jobs/:id/walkthrough', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const uniqueFiles = Array.from(new Set(job.resultJson.findings.map((f) => f.file)));
    const groups = buildGuidedWalkthrough(uniqueFiles);
    return { jobId: id, totalFiles: uniqueFiles.length, groups };
  });

  app.get('/api/jobs/:id/print', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const compliancePacks = db.getSetting<CompliancePackId[]>('audit.compliancePacks', []) ?? [];
    const html = renderExecutiveAuditHtml(job.resultJson, {
      repoName: repo?.name ?? 'repo',
      branch: job.headRef ?? 'HEAD',
      prNumber: job.prNumber ?? undefined,
      mode: job.mode,
      target: job.target,
      createdAt: job.completedAt ?? job.createdAt,
      compliancePacks
    });
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.post('/api/jobs/:id/export-pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const compliancePacks = db.getSetting<CompliancePackId[]>('audit.compliancePacks', []) ?? [];
    const html = renderExecutiveAuditHtml(job.resultJson, {
      repoName: repo?.name ?? 'repo',
      branch: job.headRef ?? 'HEAD',
      prNumber: job.prNumber ?? undefined,
      mode: job.mode,
      target: job.target,
      createdAt: job.completedAt ?? job.createdAt,
      compliancePacks
    });
    const safeName = `${(repo?.name ?? 'codepulse').replace(/[^A-Za-z0-9._-]+/g, '-')}-${job.mode}-${new Date().toISOString().slice(0, 10)}.pdf`;
    if (options.desktopBridge?.exportPdf) {
      const pdfRes = await options.desktopBridge.exportPdf(html, safeName);
      if (pdfRes.saved) {
        void queue.telemetry
          .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: 'pdf' })
          .catch(() => undefined);
      }
      return { ...pdfRes, printUrl: `/api/jobs/${encodeURIComponent(id)}/print` };
    }
    return { saved: false, fallbackPrint: true, printUrl: `/api/jobs/${encodeURIComponent(id)}/print` };
  });

  app.get('/api/jobs/:id/markdown', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const md = renderReviewMarkdown(job.resultJson, {
      repoName: repo?.name ?? 'repo',
      branch: job.headRef ?? 'HEAD',
      prNumber: job.prNumber ?? undefined,
      mode: job.mode,
      target: job.target,
      createdAt: job.completedAt ?? job.createdAt
    });
    return { markdown: md };
  });

  app.post('/api/jobs/:id/export-md', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { exportDir?: string; filename?: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const rule = db.getOutputRuleForRepo(job.repoId);
    const rawExportDir = body.exportDir ?? rule?.exportDir ?? process.env.CODEPULSE_EXPORT_ROOT ?? path.join(repo?.localPath ?? process.cwd(), 'reports');
    const exportDir = path.isAbsolute(rawExportDir) ? rawExportDir : path.resolve(repo?.localPath ?? process.cwd(), rawExportDir);

    try {
      const writtenPath = await saveMarkdownReport({
        exportRoot: exportDir,
        relativeTarget: body.filename,
        filenameTemplate: rule?.filenameTemplate,
        output: job.resultJson,
        context: {
          repoName: repo?.name ?? 'repo',
          branch: job.headRef ?? 'HEAD',
          prNumber: job.prNumber ?? undefined,
          mode: job.mode,
          target: job.target
        }
      });
      void queue.telemetry
        .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: 'md' })
        .catch(() => undefined);
      return { writtenPath };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/jobs/:id/github', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { prNumber?: number };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    if (!repo?.githubOwner || !repo?.githubRepo) {
      return reply.code(400).send({ error: 'Repository has no GitHub owner/repo configured' });
    }
    const prNumber = body.prNumber ?? job.prNumber;
    if (!prNumber) return reply.code(400).send({ error: 'prNumber is required' });

    const auth = await resolveGitHubAuth();
    if (!auth) return reply.code(400).send({ error: 'GitHub PAT or App credentials not configured' });
    const octokit = await createOctokitClient(auth);
    const pr = await octokit.pulls.get({ owner: repo.githubOwner, repo: repo.githubRepo, pull_number: prNumber });
    const diffRes = await octokit.pulls.get({
      owner: repo.githubOwner,
      repo: repo.githubRepo,
      pull_number: prNumber,
      mediaType: { format: 'diff' }
    });
    const repoCfg = await loadCodePulseRepoConfig(repo.localPath ?? process.cwd());
    const published = await publishPrReview({
      octokit,
      owner: repo.githubOwner,
      repo: repo.githubRepo,
      prNumber,
      commitSha: pr.data.head.sha,
      output: job.resultJson,
      prDiffText: String(diffRes.data),
      attribution: repoCfg.attribution
    });
    return { published };
  });

  // --- Auto-Fix, Patch Snapshots & Revalidate ---
  app.post('/api/findings/:id/autofix', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      optIn?: boolean;
      manualPatchedContent?: string;
      selectedHunkIndices?: number[];
    };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Repo has no localPath' });

    try {
      const snapshot = await createPreFixSnapshot(repo.localPath, finding.file).catch(() => null);
      const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
      const attempt = await runControlledAutoFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        findingId: id,
        optIn: body.optIn,
        aiClient,
        manualPatchedContent: body.manualPatchedContent,
        selectedHunkIndices: body.selectedHunkIndices
      });
      return { attempt, snapshotId: snapshot?.snapshotId ?? null };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/autofix/snapshot', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; file?: string };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !body.file) return reply.code(400).send({ error: 'repoId and file required' });
    try {
      const snapshot = await createPreFixSnapshot(repo.localPath, body.file);
      return snapshot;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/autofix/undo', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; snapshotId?: string };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !body.snapshotId) return reply.code(400).send({ error: 'repoId and snapshotId required' });
    try {
      return await restorePreFixSnapshot(repo.localPath, body.snapshotId);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  // --- Responsible Open-Source Contributor Mode (Draft/Submit PR Feedback + Fork & Open PR) ---
  app.get('/api/repos/:id/working-changes', async (request, reply) => {
    const { id } = request.params as { id: string };
    const repo = db.getRepo(id);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    try {
      const changes = await listWorkingTreeChanges(repo.localPath);
      const attempts = db.listPatchAttempts(repo.id);
      const findings = db.listFindingsForRepo(repo.id);
      const findingById = new Map(findings.map((f) => [f.id, f]));
      const annotated = changes.map((c) => {
        const matchedAttempt = attempts.find((a) => {
          const f = findingById.get(a.findingId);
          return f && f.file.replace(/\\/g, '/') === c.file;
        });
        return {
          ...c,
          patchStatus: matchedAttempt?.status ?? 'modified',
          checksPassed: matchedAttempt?.checksPassed ?? false,
          checksOutput: matchedAttempt?.checksOutput ?? null
        };
      });
      return {
        repoId: repo.id,
        upstreamOwner: repo.githubOwner,
        upstreamRepo: repo.githubRepo,
        defaultBranch: repo.defaultBranch,
        isOwnedByUser: repo.isOwnedByUser,
        changes: annotated
      };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/github/draft-pr-feedback', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      jobId?: string;
      prNumber?: number;
      findingIds?: string[];
    };
    const job = body.jobId ? db.getJob(body.jobId) : null;
    const repoId = body.repoId ?? job?.repoId;
    const repo = repoId ? db.getRepo(repoId) : null;
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });

    const allFindings = job?.resultJson?.findings ?? db.listFindingsForRepo(repo.id);
    const selectedSet = new Set(body.findingIds ?? []);
    const chosen = selectedSet.size > 0 ? allFindings.filter((f) => selectedSet.has(f.id)) : allFindings.slice(0, 10);

    const draft = buildEditablePrFeedbackDraft({
      owner: repo.githubOwner ?? repo.name.split('/')[0] ?? 'upstream',
      repo: repo.githubRepo ?? repo.name.split('/')[1] ?? repo.name,
      prNumber: body.prNumber ?? job?.prNumber ?? undefined,
      findings: chosen
    });
    return draft;
  });

  app.post('/api/github/submit-pr-feedback', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      prNumber?: number;
      summaryMarkdown?: string;
      inlineComments?: Array<{ path: string; line: number; body: string }>;
      humanConfirmed?: boolean;
    };
    if (!body.humanConfirmed) {
      return reply.code(400).send({ error: 'Explicit human confirmation (`humanConfirmed: true`) is required.' });
    }
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.githubOwner || !repo?.githubRepo) {
      return reply.code(400).send({ error: 'Repository GitHub owner/repo metadata is required.' });
    }
    if (!body.prNumber || body.prNumber < 1) {
      return reply.code(400).send({ error: 'Valid prNumber is required to post PR review.' });
    }
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) {
      return reply.code(401).send({ error: 'Connect GitHub (Device Flow / PAT) to post feedback via your account, or use Copy Markdown Review.' });
    }
    try {
      const res = await submitHumanReviewedPrFeedback({
        octokit: ghClient.octokit,
        owner: repo.githubOwner,
        repo: repo.githubRepo,
        prNumber: body.prNumber,
        summaryMarkdown: body.summaryMarkdown ?? '',
        inlineComments: body.inlineComments ?? [],
        humanConfirmed: true
      });
      return { posted: true, ...res };
    } catch (err) {
      return reply.code(400).send({ error: maskSecrets((err as Error).message) });
    }
  });

  app.post('/api/github/contribute-pr', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      selectedFiles?: string[];
      branchName?: string;
      prTitle?: string;
      prBody?: string;
      commitMessage?: string;
      humanConfirmed?: boolean;
    };
    if (!body.humanConfirmed) {
      return reply.code(400).send({ error: 'Explicit human confirmation (`humanConfirmed: true`) is required before forking and opening a PR.' });
    }
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !repo.githubOwner || !repo.githubRepo) {
      return reply.code(400).send({ error: 'Repository local clone and upstream GitHub owner/repo are required.' });
    }
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) {
      return reply.code(401).send({ error: 'Connect your GitHub account (Device Flow or PAT) to fork & open a Pull Request.' });
    }
    try {
      const result = await forkFixAndOpenContributionPr({
        octokit: ghClient.octokit,
        repoPath: repo.localPath,
        upstreamOwner: repo.githubOwner,
        upstreamRepo: repo.githubRepo,
        defaultBranch: repo.defaultBranch || 'main',
        branchName: body.branchName,
        selectedFiles: body.selectedFiles ?? [],
        prTitle: body.prTitle ?? '',
        prBody: body.prBody ?? '',
        commitMessage: body.commitMessage,
        token: ghClient.token,
        humanConfirmed: true,
        waitForkReadyMs: options.octokitOverride ? 0 : 20_000
      });
      return { contributed: true, ...result };
    } catch (err) {
      return reply.code(400).send({ error: maskSecrets((err as Error).message) });
    }
  });

  app.post('/api/findings/:id/commit-fix', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { headRef?: string; optInPush?: boolean; commitMessage?: string };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Repo has no localPath' });
    const job = db.getJob(finding.jobId);
    const headRef = body.headRef || job?.headRef || '';
    const res = await pushGuardedCommitFixToPrBranch({
      repoPath: repo.localPath,
      headRef,
      defaultBranch: repo.defaultBranch,
      findingId: id,
      commitMessage: body.commitMessage,
      optInPush: Boolean(body.optInPush)
    });
    return res.allowed ? res : reply.code(400).send(res);
  });

  // --- Linked Multi-Repo Workspace Groups ---
  app.get('/api/repos/groups', async () => {
    return { groups: db.listRepoGroups() };
  });

  app.post('/api/repos/groups', async (request, reply) => {
    const body = (request.body ?? {}) as { id?: string; name?: string; description?: string; repoIds?: string[] };
    if (!body.name?.trim()) return reply.code(400).send({ error: 'Group name is required' });
    const group = db.upsertRepoGroup({
      id: body.id,
      name: body.name.trim(),
      description: body.description?.trim(),
      repoIds: Array.isArray(body.repoIds) ? body.repoIds : []
    });
    return { group };
  });

  app.delete('/api/repos/groups/:id', async (request) => {
    const { id } = request.params as { id: string };
    return { deleted: db.deleteRepoGroup(id) };
  });

  app.post('/api/repos/groups/:id/radar', async (request, reply) => {
    const { id } = request.params as { id: string };
    const group = db.listRepoGroups().find((g) => g.id === id);
    if (!group) return reply.code(404).send({ error: 'Repo group not found' });
    const memberRepos = group.repoIds
      .map((rid) => db.getRepo(rid))
      .filter((r): r is NonNullable<typeof r> => Boolean(r?.localPath));
    const combinedNodes = memberRepos.flatMap((r) => db.getAstNodesForRepo(r.id));
    const radarFindings = [];
    for (const r of memberRepos) {
      const f = await runCrossLayerDriftRadar(r.localPath!, combinedNodes).catch(() => []);
      radarFindings.push(...f);
    }
    return { groupId: id, memberCount: memberRepos.length, findings: radarFindings };
  });

  // --- GitLab, Bitbucket & Stacked PR Providers ---
  app.get('/api/providers/gitlab/repos', async (_request, reply) => {
    const token = process.env.GITLAB_TOKEN;
    if (!token) return reply.code(400).send({ error: 'GITLAB_TOKEN not configured' });
    try {
      const repos = await listAccessibleGitLabProjects({
        baseUrl: process.env.GITLAB_BASE_URL || db.getSetting<string>('gitHosting.gitlabBaseUrl') || undefined,
        token,
        fetchImpl: options.fetchImpl
      });
      return { repos };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get('/api/providers/bitbucket/repos', async (_request, reply) => {
    const token = process.env.BITBUCKET_TOKEN;
    if (!token) return reply.code(400).send({ error: 'BITBUCKET_TOKEN not configured' });
    try {
      const repos = await listAccessibleBitbucketRepos({
        token,
        username: process.env.BITBUCKET_USERNAME || undefined,
        fetchImpl: options.fetchImpl
      });
      return { repos };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get('/api/github/stacked-prs', async (request, reply) => {
    const q = request.query as { owner?: string; repo?: string; repoId?: string };
    let owner = q.owner;
    let repoName = q.repo;
    if ((!owner || !repoName) && q.repoId) {
      const r = db.getRepo(q.repoId);
      owner = r?.githubOwner ?? undefined;
      repoName = r?.githubRepo ?? undefined;
    }
    if (!owner || !repoName) return reply.code(400).send({ error: 'owner/repo or repoId required' });
    const gh = await resolveRepoOctokit();
    if (!gh) return reply.code(400).send({ error: 'GitHub credentials not configured' });
    const pulls = await listOpenPullRequests(gh.octokit, owner, repoName);
    const stacked = detectStackedPrChains(
      pulls.map((p) => ({ number: p.number, title: p.title, headRef: p.headRef, baseRef: p.baseRef }))
    );
    return { pulls: stacked };
  });

  app.post('/api/revalidate', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId: string;
      target?: ReviewTarget;
      baseScanId?: string;
      findingIds?: string[];
    };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const result = await revalidateFindings(db, {
      repoId: repo.id,
      repoPath: repo.localPath,
      target: body.target ?? 'local_uncommitted',
      baseScanId: body.baseScanId,
      findingIds: body.findingIds,
      aiClient
    });

    if (result.verifiedFixedIds.length > 0) {
      const baseJob = body.baseScanId ? db.getJob(body.baseScanId) : db.listJobs(10).find((j) => j.repoId === repo.id && j.prNumber);
      const prNumber = baseJob?.prNumber ?? undefined;
      let octokit: Octokit | undefined;
      if (prNumber && repo.githubOwner && repo.githubRepo) {
        const gh = await resolveRepoOctokit().catch(() => null);
        octokit = gh?.octokit;
      }
      await autoResolveRevalidatedThreads({
        db,
        octokit,
        repoId: repo.id,
        owner: repo.githubOwner ?? undefined,
        repo: repo.githubRepo ?? undefined,
        prNumber,
        verifiedFixedIds: result.verifiedFixedIds
      }).catch(() => null);
      broadcastWsPayload({ type: 'trends_updated', repoId: repo.id, verifiedFixedIds: result.verifiedFixedIds });
    }
    return result;
  });

  // --- Docs & AST Graph ---
  app.get('/api/docs/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const cached =
      (await loadCachedProjectDocs(path.join(repo.localPath, '.codepulse', 'docs')).catch(() => null)) ??
      (await loadCachedProjectDocs(path.join(repo.localPath, 'docs')).catch(() => null));
    return { docs: cached, cached: Boolean(cached) };
  });

  app.post('/api/docs/generate', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId: string; outputDir?: string };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    let safeOutputDir: string;
    try {
      safeOutputDir = safeResolveInside(repo.localPath, body.outputDir || path.join('.codepulse', 'docs'));
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    const docs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      repoName: repo.name,
      outputDir: safeOutputDir,
      aiClient
    });
    return docs;
  });

  app.post('/api/docs/explain', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; section?: string };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    if (db.getAstNodesForRepo(repo.id).length === 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repo.id, repo.localPath);
    }
    const nodes = db.getAstNodesForRepo(repo.id);
    const edges = db.getAstEdgesForRepo(repo.id);
    const pageRank = renderRepoPageRankMap(nodes, edges, { maxFiles: 15, maxTokens: 2200 });
    const aiCfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false
    });
    const aiClient = new ByokAiClient(aiCfg);
    if (!aiClient.isConfigured()) {
      return {
        explanation: `### ${repo.name} Deterministic Architecture Overview\n\nIndexed **${nodes.length}** symbols across **${edges.length}** AST edges.\n\n${pageRank.mapText}`,
        fallbackUsed: true,
        tokensUsed: 0
      };
    }
    const res = await aiClient.complete({
      systemPrompt: 'Explain this repository architecture concisely in crisp Markdown (Key Entrypoints, Core Flows, Risks/Tight Couplings) using ONLY the PageRank AST map provided.',
      userPrompt: `Repository: ${repo.name}\nActive Section: ${body.section ?? 'architectureMd'}\n\n${pageRank.mapText}`,
      temperature: 0.2
    });
    return {
      explanation: maskSecrets(res.text),
      fallbackUsed: false,
      tokensUsed: res.totalTokens
    };
  });

  // --- Rules, .codepulse.yml, @ast-grep/napi 0-Token Runner & 1-Click Git Hooks ---
  app.get('/api/repos/:repoId/hooks', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    return getRepoHookStatus(repo.localPath);
  });

  app.post('/api/repos/:repoId/hooks', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { target?: 'pre-commit' | 'pre-push' | 'both' };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const installed = await installGitHooks(repo.localPath, body.target ?? 'pre-commit');
    const status = await getRepoHookStatus(repo.localPath);
    return { installed, ...status };
  });

  app.delete('/api/repos/:repoId/hooks', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const removed = await uninstallGitHooks(repo.localPath, 'both');
    const status = await getRepoHookStatus(repo.localPath);
    return { removed, ...status };
  });

  app.get('/api/repos/:repoId/codepulse-yml', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const ymlPath = safeResolveInside(repo.localPath, '.codepulse.yml');
    try {
      const content = await fs.readFile(ymlPath, 'utf8');
      return { exists: true, content };
    } catch {
      return {
        exists: false,
        content: `privacy_firewall: true\narchitecture:\n  forbidCircular: true\n  rules:\n    - name: no-ui-to-db\n      from: "^src/ui/"\n      to: "^src/db/"\n`
      };
    }
  });

  app.put('/api/repos/:repoId/codepulse-yml', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { content?: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    if (typeof body.content !== 'string') return reply.code(400).send({ error: 'content is required' });
    const ymlPath = safeResolveInside(repo.localPath, '.codepulse.yml');
    await writeFileAtomic(ymlPath, body.content, repo.localPath);
    return { ok: true };
  });

  app.post('/api/repos/:repoId/ast-rules/run', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { applyFixes?: boolean };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const git = new GitAdapter(repo.localPath);
    let candidatePaths = (await git.isGitRepo()) ? await git.listTrackedFiles() : [];
    if (candidatePaths.length === 0) {
      const walkLocal = async (dir: string, relBase = '', depth = 0): Promise<string[]> => {
        if (depth > 4) return [];
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
        const out: string[] = [];
        for (const ent of entries) {
          if (/^(?:node_modules|dist|build|\.git|\.codepulse|coverage)$/i.test(ent.name)) continue;
          const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
          if (ent.isDirectory()) {
            out.push(...(await walkLocal(path.join(dir, ent.name), rel, depth + 1)));
          } else {
            out.push(rel);
          }
          if (out.length >= 160) break;
        }
        return out;
      };
      candidatePaths = await walkLocal(repo.localPath);
    }
    const targetFiles = candidatePaths
      .filter((f) => /\.(?:ts|tsx|js|jsx|mjs|cjs|html|css)$/i.test(f) && !/(?:node_modules|dist|\.git|public\/vendor)/i.test(f))
      .slice(0, 120);

    const customRules = await loadAstGrepRules(repo.localPath);
    const fixableRules = [
      { pattern: 'JSON.parse(JSON.stringify($OBJ))', fix: 'structuredClone($OBJ)' },
      { pattern: '$EL.innerHTML = $HTML', fix: '$EL.textContent = $HTML' },
      ...customRules.filter((r): r is typeof r & { fix: string } => Boolean(r.fix))
    ];
    const diagnostics: Array<{ file: string; line: number; lineStart: number; ruleId: string; severity: string; title: string; message: string; suggestion?: string }> = [];
    const fixedFiles: string[] = [];

    for (const rel of targetFiles) {
      try {
        const abs = safeResolveInside(repo.localPath, rel);
        let content = await fs.readFile(abs, 'utf8');
        const hits = await runAstGrepRulesOnFile(rel, content, customRules);
        for (const h of hits) {
          diagnostics.push({
            file: h.file,
            line: h.lineStart,
            lineStart: h.lineStart,
            ruleId: h.ruleId,
            severity: h.severity,
            title: h.message,
            message: h.message,
            suggestion: h.suggestion
          });
        }
        if (body.applyFixes && hits.length > 0) {
          let totalReplacements = 0;
          for (const rule of fixableRules) {
            const rewrite = await applyAstGrepFix(rel, content, rule);
            if (rewrite.replacements > 0) {
              content = rewrite.updatedContent;
              totalReplacements += rewrite.replacements;
            }
          }
          if (totalReplacements > 0) {
            await createPreFixSnapshot(repo.localPath, rel).catch(() => null);
            await writeFileAtomic(abs, content, repo.localPath);
            fixedFiles.push(rel);
          }
        }
      } catch {
        // skip unreadable file
      }
    }
    return { scannedFiles: targetFiles.length, diagnostics, fixedFiles };
  });

  app.post('/api/repos/:repoId/ast-rules/playground', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { language?: string; pattern?: string; fix?: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    return testAstGrepPatternOnRepo(repo.localPath, {
      language: body.language || 'typescript',
      pattern: body.pattern || '',
      fix: body.fix
    });
  });

  app.post('/api/repos/:repoId/secrets/history', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { maxCommits?: number };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    return scanGitHistoryForSecrets(repo.localPath, body.maxCommits ?? 30);
  });

  app.get('/api/repos/:repoId/dead-code', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    if (db.getAstNodesForRepo(repoId).length === 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repoId, repo.localPath);
    }
    return analyzeDeadCodeAndUnusedDeps(
      repo.localPath,
      db.getAstNodesForRepo(repoId),
      db.getAstEdgesForRepo(repoId)
    );
  });

  app.post('/api/testing/generate', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId: string;
      targetFile: string;
      findingId?: string;
      writeToDisk?: boolean;
    };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    if (!body.targetFile) return reply.code(400).send({ error: 'targetFile is required' });
    let relSafeTarget: string;
    try {
      const absTarget = safeResolveInside(repo.localPath, body.targetFile);
      relSafeTarget = path.relative(path.resolve(repo.localPath), absTarget).replace(/\\/g, '/');
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const findingRecord = body.findingId ? db.getFinding(body.findingId) : null;
    const latestJob = db.listJobs(20).find((j) => j.repoId === repo.id && j.status === 'completed');
    const fullFinding = findingRecord
      ? latestJob?.resultJson?.findings.find((f) => f.id === findingRecord.id)
      : undefined;
    const res = await generateUnitTestsForTarget({
      repoPath: repo.localPath,
      targetFile: relSafeTarget,
      finding: fullFinding,
      astNodes: db.getAstNodesForRepo(repo.id),
      aiClient,
      writeToDisk: Boolean(body.writeToDisk)
    });
    return res;
  });

  // --- Dismiss / Feedback Memory, Pulse Score & Smart Context Pack ---
  app.post('/api/findings/:id/ignore', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { reason?: string };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    db.updateFindingStatus(id, 'dismissed');
    let rule = null;
    if (repo?.localPath) {
      rule = await addIgnoredPattern(repo.localPath, {
        finding,
        reason: body.reason || 'Dismissed via CodePulse Workbench'
      });
    }
    void queue.telemetry
      .recordAndFlush({
        eventType: 'finding_dismissed',
        appVersion: appVer,
        dismissedRuleIds: [finding.rule_id || finding.category]
      })
      .catch(() => undefined);
    return { ok: true, findingId: id, rule };
  });

  app.get('/api/findings/:id/context', async (request, reply) => {
    const { id } = request.params as { id: string };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return { lines: [], startLine: 1, highlightStart: finding.line_start, highlightEnd: finding.line_end };
    try {
      const targetAbs = path.resolve(repo.localPath, finding.file);
      const repoRootAbs = path.resolve(repo.localPath);
      if (!targetAbs.startsWith(repoRootAbs + path.sep) && targetAbs !== repoRootAbs) {
        return reply.code(403).send({ error: 'Path traversal blocked' });
      }
      const raw = await fs.readFile(targetAbs, 'utf8');
      const allLines = raw.split(/\r?\n/);
      const start = Math.max(1, finding.line_start - 12);
      const end = Math.min(allLines.length, Math.max(finding.line_end, finding.line_start) + 12);
      const snippetLines = allLines.slice(start - 1, end).map((text, idx) => ({
        line: start + idx,
        text: maskSecrets(text)
      }));
      return {
        file: finding.file,
        startLine: start,
        highlightStart: finding.line_start,
        highlightEnd: finding.line_end,
        lines: snippetLines,
        patchSuggestion: finding.patch_suggestion ?? null
      };
    } catch {
      return { lines: [], startLine: 1, highlightStart: finding.line_start, highlightEnd: finding.line_end, patchSuggestion: finding.patch_suggestion ?? null };
    }
  });

  // Interactive Split Diff Viewer payload (`Before` vs `After` vs `Proposed Auto-Fix` + VS Code/Cursor URIs)
  app.get('/api/findings/:id/diff', async (request, reply) => {
    const { id } = request.params as { id: string };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) {
      return {
        file: finding.file,
        startLine: finding.line_start,
        endLine: finding.line_end,
        beforeLines: [],
        afterLines: [],
        proposedAfterLines: [],
        patchSuggestion: finding.patch_suggestion ?? null
      };
    }

    const repoRootAbs = path.resolve(repo.localPath);
    const targetAbs = path.resolve(repoRootAbs, finding.file);
    if (!targetAbs.startsWith(repoRootAbs + path.sep) && targetAbs !== repoRootAbs) {
      return reply.code(403).send({ error: 'Path traversal blocked' });
    }

    const currentRaw = await fs.readFile(targetAbs, 'utf8').catch(() => '');
    const currentLines = currentRaw ? currentRaw.split(/\r?\n/) : [];
    const start = Math.max(1, finding.line_start - 10);
    const end = Math.min(Math.max(1, currentLines.length), Math.max(finding.line_end, finding.line_start) + 10);

    // Fetch HEAD version if git repo exists to show true Before vs After diff
    const headShow = await runCommand('git', ['show', `HEAD:${finding.file.replace(/\\/g, '/')}`], {
      cwd: repoRootAbs,
      timeoutMs: 3000
    });
    const headLines = headShow.exitCode === 0 ? headShow.stdout.split(/\r?\n/) : currentLines;

    const beforeLines = headLines.slice(start - 1, end).map((text, idx) => ({
      line: start + idx,
      text: maskSecrets(text),
      changed: currentLines[start - 1 + idx] !== text
    }));
    const afterLines = currentLines.slice(start - 1, end).map((text, idx) => ({
      line: start + idx,
      text: maskSecrets(text),
      highlight: start + idx >= finding.line_start && start + idx <= finding.line_end,
      changed: headLines[start - 1 + idx] !== text
    }));

    const normalizedUriPath = targetAbs.replace(/\\/g, '/');
    return {
      file: finding.file,
      absPath: targetAbs,
      vscodeUri: `vscode://file/${normalizedUriPath}:${finding.line_start}`,
      cursorUri: `cursor://file/${normalizedUriPath}:${finding.line_start}`,
      startLine: start,
      highlightStart: finding.line_start,
      highlightEnd: finding.line_end,
      beforeLines,
      afterLines,
      patchSuggestion: finding.patch_suggestion ?? null,
      archeology: finding.archeology ?? null,
      finding
    };
  });

  // --- Signed Team Baseline & Suppression Governance (`.codepulse/baseline.json`) ---
  app.get('/api/baseline/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const verification = await verifyTeamBaseline(repo.localPath);
    return verification;
  });

  app.post('/api/baseline/:repoId/suppress', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { findingId: string; reason?: string; reviewer?: string; expiryDate?: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const finding = body.findingId ? db.getFinding(body.findingId) : null;
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const saved = await upsertBaselineSuppression(repo.localPath, {
      finding,
      reason: body.reason ?? 'Accepted / suppressed via CodePulse Team Baseline',
      reviewer: body.reviewer ?? 'cockpit-user',
      expiryDate: body.expiryDate
    });
    db.updateFindingStatus(finding.id, 'dismissed');
    void queue.telemetry
      .recordAndFlush({
        eventType: 'finding_dismissed',
        appVersion: appVer,
        dismissedRuleIds: [finding.rule_id || finding.category]
      })
      .catch(() => undefined);
    return { ok: true, baseline: saved };
  });

  app.delete('/api/baseline/:repoId/:fingerprint', async (request, reply) => {
    const { repoId, fingerprint } = request.params as { repoId: string; fingerprint: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const saved = await removeBaselineSuppression(repo.localPath, fingerprint);
    return { ok: true, baseline: saved };
  });

  // --- Zero-Key Threat & Supply Chain Intelligence (CVE.org + deps.dev + OpenSSF Scorecard) ---
  app.get('/api/threat-intel/cve/:cveId', async (request, reply) => {
    const { cveId } = request.params as { cveId: string };
    const clean = String(cveId || '').trim().toUpperCase();
    if (!/^CVE-\d{4}-\d{4,8}$/.test(clean)) {
      return reply.code(400).send({ error: 'Invalid CVE ID format (expected CVE-YYYY-NNNN).' });
    }
    const airGapMode = db.getSetting<boolean>('network.airGapMode', false) === true;
    const record = await fetchOfficialCveRecord(clean, {
      db,
      fetchImpl: options.fetchImpl,
      airGapMode
    });
    if (!record) {
      return reply.code(404).send({
        error: airGapMode
          ? 'CVE lookup disabled while Strict Air-Gap Mode is active (or not yet cached).'
          : `Official CVE record not found for ${clean}.`
      });
    }
    return { record };
  });

  app.get('/api/supply-chain/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const sbom = repo.localPath
      ? await generateProjectSbom({ repoPath: repo.localPath, repoName: repo.name, format: 'cyclonedx' })
      : { format: 'cyclonedx', componentCount: 0, components: [], licenseConflicts: [] };
    const airGapMode = db.getSetting<boolean>('network.airGapMode', false) === true;
    const repoSlug =
      repo.githubOwner && repo.githubRepo ? `${repo.githubOwner}/${repo.githubRepo}` : undefined;
    const trust = await auditSupplyChainTrust({
      components: sbom.components,
      repoSlug,
      db,
      fetchImpl: options.fetchImpl,
      airGapMode
    });
    return {
      sbom: {
        format: sbom.format,
        componentCount: sbom.componentCount,
        licenseConflicts: sbom.licenseConflicts
      },
      trust
    };
  });

  // --- Security Velocity Trends (30/90d) & Hotspot Churn×Complexity Matrix ---
  app.get('/api/trends/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { days?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const days = Math.max(7, Math.min(365, Number(q.days ?? 90) || 90));
    const trends = db.getSecurityTrends(repoId, days);
    const nodes = db.getAstNodesForRepo(repoId);
    const hotspots = repo.localPath ? await computeHotspotMatrix(repo.localPath, nodes, 15) : [];
    const baseline = repo.localPath ? await verifyTeamBaseline(repo.localPath) : null;
    return { trends, hotspots, baseline };
  });

  app.get('/api/memory/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const memory = await loadFeedbackMemory(repo.localPath);
    return { memory };
  });

  app.delete('/api/memory/:repoId/:ruleId', async (request, reply) => {
    const { repoId, ruleId } = request.params as { repoId: string; ruleId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const removed = await removeIgnoredPattern(repo.localPath, ruleId);
    return { removed };
  });

  app.get('/api/pulse/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const history = db.listPulseHistory(repoId, 30);
    const currentScore =
      history.length > 0
        ? history[history.length - 1]!.pulseScore
        : computePulseScore({ critical: 0, high: 0, medium: 0, low: 0 });
    return { currentScore, history };
  });

  app.get('/api/context-pack/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { format?: 'markdown' | 'xml' };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repo with localPath not found' });
    const pack = await generateSmartContextPack({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      repoName: repo.name,
      format: q.format === 'xml' ? 'xml' : 'markdown'
    });
    return { pack };
  });

  app.get('/api/graph/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (repo.localPath && db.getAstNodesForRepo(repoId).length === 0) {
      const indexer = new TreeSitterGraphIndexer(db);
      await indexer.indexRepository(repoId, repo.localPath);
    }
    return {
      nodes: db.getAstNodesForRepo(repoId).slice(0, 300),
      edges: db.getAstEdgesForRepo(repoId).slice(0, 500),
      slices: db.listSlices(repoId)
    };
  });

  // "What-If" Breakage Simulator on Blast Radius Graph
  app.get('/api/graph/:repoId/simulate', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { file?: string; symbol?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const file = q.file?.trim();
    if (!file) return reply.code(400).send({ error: 'file query parameter required' });
    const indexer = new TreeSitterGraphIndexer(db);
    const blast = indexer.queryBlastRadius(repoId, [file], q.symbol ? [q.symbol] : []);
    const allNodes = db.getAstNodesForRepo(repoId);
    const affectedFileSet = new Set([file, ...blast.dependents]);
    const affectedRoutes = allNodes
      .filter((n) => n.kind === 'route' && affectedFileSet.has(n.file))
      .map((n) => ({ file: n.file, route: n.name, line: n.lineStart }));
    return {
      targetFile: file,
      symbol: q.symbol ?? null,
      ...blast,
      affectedRoutes
    };
  });

  // PageRank Centrality RepoMap, Circular Dependencies & Layer Violations, Symbol Hierarchy, SBOM & Live Runtime Audit
  app.get('/api/graph/:repoId/pagerank', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (repo.localPath && db.getAstNodesForRepo(repoId).length === 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repoId, repo.localPath);
    }
    const nodes = db.getAstNodesForRepo(repoId);
    const edges = db.getAstEdgesForRepo(repoId);
    return {
      ranked: computeWeightedPageRank(nodes, edges).slice(0, 80),
      ...renderRepoPageRankMap(nodes, edges)
    };
  });

  app.get('/api/graph/:repoId/architecture', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (repo.localPath && db.getAstNodesForRepo(repoId).length === 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repoId, repo.localPath);
    }
    return detectArchitectureLayerViolations({
      repoPath: repo.localPath ?? undefined,
      nodes: db.getAstNodesForRepo(repoId),
      edges: db.getAstEdgesForRepo(repoId)
    });
  });

  app.get('/api/graph/:repoId/hotspots', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { limit?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (repo.localPath && db.getAstNodesForRepo(repoId).length === 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repoId, repo.localPath);
    }
    const nodes = db.getAstNodesForRepo(repoId);
    const limit = Math.max(1, Math.min(50, Number(q.limit || 20) || 20));
    return { hotspots: rankComplexityHotspots(nodes, limit) };
  });

  app.get('/api/graph/:repoId/hierarchy', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { symbol?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (!q.symbol?.trim()) return reply.code(400).send({ error: 'symbol query parameter required' });
    return getSymbolCallHierarchy(db.getAstNodesForRepo(repoId), db.getAstEdgesForRepo(repoId), q.symbol.trim());
  });

  app.get('/api/sbom/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { format?: 'cyclonedx' | 'spdx' };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const fmt = q.format === 'spdx' ? 'spdx' : 'cyclonedx';
    const sbom = await generateProjectSbom({
      repoPath: repo.localPath,
      repoName: repo.name,
      format: fmt
    });
    void queue.telemetry
      .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: fmt })
      .catch(() => undefined);
    return sbom;
  });

  app.post('/api/seo-geo/code', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; siteUrl?: string; saveRun?: boolean };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const cfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      baseUrl: db.getSetting<string>('ai.baseUrl')
    });
    const aiClient = new ByokAiClient(cfg);
    const result = await scanSeoAndGeo({ repoPath: repo.localPath, aiClient: aiClient.isConfigured() ? aiClient : undefined });
    const assets = await generateSeoGeoAssetsForRepo(repo.localPath, body.siteUrl || 'https://example.com');
    let savedRun = null;
    if (body.saveRun !== false) {
      savedRun = db.saveSeoGeoRun({
        repoId: repo.id,
        url: `code://${repo.name}`,
        mode: 'code',
        seoScore: result.seoScore,
        geoScore: result.geoScore,
        vitalsScore: 100,
        a11yScore: 100,
        resultJson: { ...result, assets }
      });
    }
    return { ...result, assets, runId: savedRun?.id };
  });

  app.post('/api/seo-geo/live', async (request, reply) => {
    const body = (request.body ?? {}) as {
      url?: string;
      repoId?: string;
      crawlSitemap?: boolean;
      runW3cValidator?: boolean;
      saveRun?: boolean;
    };
    if (!body.url?.trim()) return reply.code(400).send({ error: 'url is required' });
    try {
      const airGapMode = db.getSetting<boolean>('network.airGapMode', false) === true;
      const res = await runLiveRuntimeAccessibilityAndSeoAudit({
        url: body.url.trim(),
        crawlSitemap: Boolean(body.crawlSitemap),
        runW3cValidator: Boolean(body.runW3cValidator),
        db,
        airGapMode
      });
      let savedRun = null;
      if (body.saveRun !== false) {
        savedRun = db.saveSeoGeoRun({
          repoId: body.repoId ?? null,
          url: body.url.trim(),
          mode: 'live',
          seoScore: res.liveSeoScore,
          geoScore: res.geoScore ?? res.liveSeoScore,
          vitalsScore: res.vitalsScore ?? 100,
          a11yScore: res.a11yScore,
          desktopLcpMs: res.desktopVitals?.lcpMs ?? null,
          mobileLcpMs: res.mobileVitals?.lcpMs ?? null,
          desktopCls: res.desktopVitals?.clsScore ?? null,
          mobileCls: res.mobileVitals?.clsScore ?? null,
          resultJson: res
        });
      }
      const vScore = res.vitalsScore ?? 100;
      const vitalsGrade = vScore >= 85 ? 'good' : vScore >= 60 ? 'needs_improvement' : 'poor';
      void queue.telemetry
        .recordAndFlush({
          eventType: 'scan_completed',
          appVersion: appVer,
          scanTarget: 'live_url',
          scanMode: 'seo-geo',
          output: {
            verdict: 'approve',
            summary: 'Live URL audit',
            merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: '' },
            findings: res.findings as never,
            next_steps: [],
            seoScore: res.liveSeoScore,
            geoScore: res.geoScore ?? res.liveSeoScore
          },
          seoScore: res.liveSeoScore,
          geoScore: res.geoScore ?? res.liveSeoScore,
          a11yScore: res.a11yScore,
          vitalsGrade
        })
        .catch(() => undefined);
      return { ...res, runId: savedRun?.id };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.get('/api/seo-geo/history', async (request) => {
    const q = request.query as { repoId?: string; limit?: string };
    const limit = Math.max(1, Math.min(100, Number(q.limit || 30)));
    return { runs: db.listSeoGeoRuns(limit, q.repoId || null) };
  });

  app.get('/api/seo-geo/runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = db.getSeoGeoRun(id);
    if (!run) return reply.code(404).send({ error: 'SEO/GEO run not found' });
    return { run };
  });

  app.get('/api/seo-geo/runs/:id/export-html', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = db.getSeoGeoRun(id);
    if (!run || !run.resultJson) return reply.code(404).send({ error: 'SEO/GEO run not found' });
    const data = run.resultJson as {
      url?: string;
      a11yScore?: number;
      liveSeoScore?: number;
      seoScore?: number;
      geoScore?: number;
      vitalsScore?: number;
      hydratedTitle?: string;
      metaDescription?: string;
      ssrTextLength?: number;
      hydratedTextLength?: number;
      desktopVitals?: Record<string, unknown>;
      mobileVitals?: Record<string, unknown>;
      findings?: unknown[];
    };
    const html = buildStandaloneHtmlReport({
      kind: 'seo-live',
      title: `CodePulse SEO, GEO & Page Vitals — ${run.url}`,
      result: {
        url: data.url || run.url,
        a11yScore: data.a11yScore ?? run.a11yScore,
        liveSeoScore: data.liveSeoScore ?? data.seoScore ?? run.seoScore,
        geoScore: data.geoScore ?? run.geoScore,
        vitalsScore: data.vitalsScore ?? run.vitalsScore,
        hydratedTitle: data.hydratedTitle || run.url,
        metaDescription: data.metaDescription || '',
        ssrTextLength: data.ssrTextLength ?? 0,
        hydratedTextLength: data.hydratedTextLength ?? 0,
        desktopVitals: data.desktopVitals,
        mobileVitals: data.mobileVitals,
        findings: (data.findings || []) as never
      }
    });
    void queue.telemetry
      .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: 'html' })
      .catch(() => undefined);
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="codepulse-seo-${id}.html"`);
    return html;
  });

  app.get('/api/jobs/:id/export-html', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job || !job.resultJson) return reply.code(404).send({ error: 'Completed scan job not found' });
    const repo = db.getRepo(job.repoId);
    const findings = db.getFindingsByJob(id);
    const mergedFindings = findings.length > 0 ? findings : job.resultJson.findings;
    const html = buildStandaloneHtmlReport({
      kind: 'review',
      title: `CodePulse Audit — ${repo?.name || job.repoName || 'Repository'} (${job.mode})`,
      repoName: repo?.name || job.repoName || 'Repository',
      verdict: job.resultJson.verdict,
      summary: job.resultJson.summary,
      findings: mergedFindings
    });
    void queue.telemetry
      .recordAndFlush({ eventType: 'report_exported', appVersion: appVer, reportFormat: 'html' })
      .catch(() => undefined);
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="codepulse-report-${id.slice(0, 8)}.html"`);
    return html;
  });

  app.post('/api/findings/:findingId/explain-simple', async (request, reply) => {
    const { findingId } = request.params as { findingId: string };
    const body = (request.body ?? {}) as { lang?: string };
    const f = db.getFinding(findingId);
    if (!f) return reply.code(404).send({ error: 'Finding not found' });
    const cfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      baseUrl: db.getSetting<string>('ai.baseUrl')
    });
    const aiClient = new ByokAiClient(cfg);
    return explainFindingLikeImNew({
      finding: f,
      lang: body.lang || db.getSetting<string>('ui.language') || 'en',
      aiClient: aiClient.isConfigured() ? aiClient : undefined
    });
  });

  app.get('/api/repos/:repoId/ignore', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    return readCodePulseIgnore(repo.localPath);
  });

  app.put('/api/repos/:repoId/ignore', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const body = (request.body ?? {}) as { patterns?: string[] };
    return writeCodePulseIgnore(repo.localPath, Array.isArray(body.patterns) ? body.patterns : []);
  });

  app.post('/api/github/ci-medic', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; prNumber?: number };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.githubOwner || !repo?.githubRepo || !body.prNumber) {
      return reply.code(400).send({ error: 'Connected GitHub repoId and prNumber are required' });
    }
    const ghClient = await resolveRepoOctokit().catch(() => null);
    if (!ghClient) return reply.code(401).send({ error: 'Connect GitHub first to diagnose CI checks.' });
    try {
      return await diagnoseFailedPrChecks({
        octokit: ghClient.octokit,
        owner: repo.githubOwner,
        repo: repo.githubRepo,
        prNumber: Number(body.prNumber)
      });
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get('/api/backup/export', async () => {
    return db.exportSanitizedBackup();
  });

  app.post('/api/backup/restore', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (!body || typeof body !== 'object') return reply.code(400).send({ error: 'Invalid backup payload' });
    const rawRepos = Array.isArray(body.repos) ? (body.repos as Array<{ name: string; localPath?: string | null; githubOwner?: string | null; githubRepo?: string | null; defaultBranch?: string }>) : [];
    const safeRepos = rawRepos.map((r) => ({
      ...r,
      localPath: r.localPath ? (() => { try { return resolveHttpWorkspacePath(r.localPath); } catch { return null; } })() : null
    }));
    const res = db.importSanitizedBackup({
      repos: safeRepos,
      settings: Array.isArray(body.settings) ? (body.settings as Array<{ key: string; value: unknown }>) : [],
      outputRules: Array.isArray(body.outputRules) ? (body.outputRules as never) : []
    });
    return { ok: true, ...res };
  });

  app.post('/api/reports/parse', async (request, reply) => {
    const body = (request.body ?? {}) as { filename?: string; content?: string };
    const name = String(body.filename || 'report');
    const raw = String(body.content || '');
    if (!raw.trim()) return reply.code(400).send({ error: 'Empty report file content' });

    if (/\.html?$/i.test(name)) {
      return { kind: 'html', title: name, html: raw };
    }
    if (/\.(?:sarif|json)$/i.test(name)) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed.version === '2.1.0' && Array.isArray(parsed.runs)) {
          const run0 = parsed.runs[0] as { results?: Array<Record<string, unknown>> } | undefined;
          const findings = (run0?.results || []).slice(0, 200).map((r, idx) => {
            const loc = ((r.locations as Array<{ physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } } }>) || [])[0];
            const msg = (r.message as { text?: string })?.text || String(r.ruleId || 'SARIF Finding');
            const lvl = String(r.level || 'warning');
            return {
              id: `sarif-${idx}`,
              rule_id: String(r.ruleId || ''),
              severity: lvl === 'error' ? 'high' : lvl === 'note' ? 'low' : 'medium',
              title: msg,
              file: loc?.physicalLocation?.artifactLocation?.uri || 'unknown',
              line: Number(loc?.physicalLocation?.region?.startLine || 1)
            };
          });
          return { kind: 'sarif', title: name, findings, totalCount: findings.length };
        }
        if (parsed.bomFormat === 'CycloneDX' || parsed.spdxVersion) {
          const components = Array.isArray(parsed.components)
            ? parsed.components
            : Array.isArray(parsed.packages)
              ? parsed.packages
              : [];
          return {
            kind: 'sbom',
            title: name,
            format: parsed.bomFormat || parsed.spdxVersion,
            componentCount: components.length,
            components: components.slice(0, 200)
          };
        }
        return { kind: 'json', title: name, rawJson: parsed };
      } catch (err) {
        return reply.code(400).send({ error: `Invalid JSON/SARIF: ${(err as Error).message}` });
      }
    }
    return { kind: 'markdown', title: name, markdown: raw };
  });

  // 1-Click Run Affected Unit Tests from What-If Simulator
  app.post('/api/testing/run-affected', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; testFiles?: string[] };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });

    const safeFiles = (body.testFiles ?? [])
      .filter((f) => typeof f === 'string' && !f.includes('..') && /\.(?:test|spec)\.[A-Za-z0-9]+$/i.test(f))
      .slice(0, 10);

    const args = safeFiles.length > 0 ? ['--test', ...safeFiles] : ['test'];
    const bin = safeFiles.length > 0 ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const startedAt = performance.now();
    const res = await runCommand(bin, args, { cwd: repo.localPath, timeoutMs: 45_000 });
    const durationMs = Math.round(performance.now() - startedAt);
    const maskedOut = maskSecrets(`${res.stdout}\n${res.stderr}`).slice(0, 6000);
    broadcastWsPayload({
      type: 'terminal_output',
      repoId: repo.id,
      heading: `Run Affected Tests (${res.exitCode === 0 ? 'PASS' : 'FAIL'} · ${durationMs}ms)`,
      output: maskedOut,
      isError: res.exitCode !== 0
    });
    return {
      passed: res.exitCode === 0,
      exitCode: res.exitCode,
      durationMs,
      testFiles: safeFiles,
      output: maskedOut
    };
  });

  // --- Output Rules & Settings ---
  app.get('/api/output-rules/:repoId', async (request) => {
    const { repoId } = request.params as { repoId: string };
    return { rule: db.getOutputRuleForRepo(repoId === 'default' ? null : repoId) };
  });

  app.put('/api/output-rules/:repoId', async (request) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as {
      exportDir: string;
      filenameTemplate?: string;
      autoSave?: boolean;
      postGithubComments?: boolean;
      commentPolicy?: 'fresh_per_commit' | 'update_summary';
      minSeverity?: 'critical' | 'high' | 'medium' | 'low';
    };
    const normalizedRepoId = repoId === 'default' ? null : repoId;
    const rule = db.upsertOutputRule({
      id: `rule-${normalizedRepoId ?? 'default'}`,
      repoId: normalizedRepoId,
      exportDir: body.exportDir || './reports',
      filenameTemplate: body.filenameTemplate || '{repo}-{branch}-{date}-{mode}.md',
      autoSave: Boolean(body.autoSave),
      postGithubComments: body.postGithubComments ?? true,
      commentPolicy: body.commentPolicy ?? 'update_summary',
      minSeverity: body.minSeverity ?? 'low'
    });
    return { rule };
  });

  function maskSecretTail(val: string | undefined): string {
    if (!val) return '';
    return val.length > 4 ? `****${val.slice(-4)}` : '****';
  }

  const SUPPORTED_LOCALES = new Set(['en', 'es', 'ar', 'fr']);
  const SUPPORTED_THEMES = new Set([
    'obsidian',
    'slate',
    'nord',
    'tokyo',
    'emerald',
    'rose',
    'dracula',
    'amber',
    'light',
    'paper',
    'pink',
    'blush',
    'catppuccin',
    'gruvbox',
    'synthwave',
    'ocean',
    'forest',
    'crimson',
    'solarized',
    'contrast'
  ]);
  const SUPPORTED_PACKS = new Set<CompliancePackId>(['owasp-asvs', 'pci-dss', 'hipaa', 'nca-ecc-gdpr']);

  app.get('/api/settings', async () => {
    const cfg = resolveActiveAiConfig();
    const ghToken = process.env.GITHUB_TOKEN;
    const savedLang = db.getSetting<string>('ui.language') ?? 'en';
    const savedTheme = db.getSetting<string>('ui.theme') ?? 'obsidian';
    const desktopPrefs = options.desktopBridge?.getDesktopPrefs
      ? await options.desktopBridge.getDesktopPrefs().catch(() => null)
      : null;
    const profiles = (db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? []).map(sanitizeProfileForApi);

    return {
      provider: cfg.provider,
      model: cfg.model,
      fastModel: cfg.fastModel ?? '',
      baseUrl: cfg.baseUrl ?? '',
      activeProfileId: db.getSetting<string>('ai.activeProfileId', ''),
      profiles,
      defaultModels: DEFAULT_MODELS_BY_PROVIDER,
      pollinationsPrivacyAcknowledged: db.getSetting<boolean>('ai.pollinationsAck', false) === true,
      language: SUPPORTED_LOCALES.has(savedLang) ? savedLang : 'en',
      theme: SUPPORTED_THEMES.has(savedTheme) ? savedTheme : 'obsidian',
      uiScale: db.getSetting<number>('ui.scale', 1) ?? 1,
      reducedMotion: db.getSetting<boolean>('ui.reducedMotion', false) === true,
      diffFontSize: db.getSetting<number>('diff.fontSize', 13) ?? 13,
      diffTabSize: db.getSetting<number>('diff.tabSize', 2) ?? 2,
      diffWordWrap: db.getSetting<boolean>('diff.wordWrap', false) === true,
      diffContextLines: db.getSetting<number>('diff.contextLines', 4) ?? 4,
      diffDefaultMode: db.getSetting<'split' | 'unified'>('diff.defaultMode', 'split') ?? 'split',
      autoExpandHighFindings: db.getSetting<boolean>('diff.autoExpandHigh', false) === true,
      collapseLowFindings: db.getSetting<boolean>('diff.collapseLow', true) !== false,
      maxFileKb: db.getSetting<number>('scan.maxFileKb', 512) ?? 512,
      autoCleanTempClones: db.getSetting<boolean>('repos.autoCleanTemp', true) !== false,
      proxyUrl: db.getSetting<string>('network.proxyUrl', '') ?? '',
      aiTimeoutSec: db.getSetting<number>('ai.timeoutSec', 90) ?? 90,
      airGapMode: db.getSetting<boolean>('network.airGapMode', false) === true,
      hwAccel: desktopPrefs?.hwAccel ?? (db.getSetting<boolean>('desktop.hwAccel', true) !== false),
      concurrency: queue.concurrency,
      hasApiKey: Boolean(cfg.apiKey && cfg.apiKey.length > 0),
      maskedKey: maskSecretTail(cfg.apiKey),
      hasGithubToken: Boolean(ghToken && ghToken.length > 0),
      maskedGithubToken: maskSecretTail(ghToken),
      hasGitlabToken: Boolean(process.env.GITLAB_TOKEN),
      gitlabBaseUrl: process.env.GITLAB_BASE_URL || db.getSetting<string>('gitHosting.gitlabBaseUrl') || 'https://gitlab.com',
      hasBitbucketToken: Boolean(process.env.BITBUCKET_TOKEN),
      compliancePacks: db.getSetting<CompliancePackId[]>('audit.compliancePacks', []) ?? [],
      availableCompliancePacks: COMPLIANCE_PACKS,
      starPromptDismissed: db.getSetting<boolean>('ui.starPromptDismissed', false) === true,
      pollSeconds: pollIntervalSeconds,
      pollerActive: Boolean(activePoller),
      autoScanOpenPrsOnPoll: db.getSetting<boolean>('github.autoScanOpenPrsOnPoll', false) === true,
      autofixDefault: db.getSetting<boolean>('scan.autofixDefault', process.env.CODEPULSE_AUTOFIX_ENABLED === 'true') ?? false,
      enableOsv: db.getSetting<boolean>('scan.enableOsv', true) !== false,
      enableRadar: db.getSetting<boolean>('scan.enableRadar', true) !== false,
      includeSeoGeo: db.getSetting<boolean>('scan.includeSeoGeo', true) !== false,
      privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false,
      fallbackProvider: db.getSetting<string>('ai.fallbackProvider') ?? '',
      fallbackModel: db.getSetting<string>('ai.fallbackModel') ?? '',
      tokenBudgetWarnUsd: db.getSetting<number>('ai.tokenBudgetWarnUsd', 2),
      maxTokensPerJob: db.getSetting<number>('ai.maxTokensPerJob') ?? 0,
      telemetryOptIn: queue.telemetry.isOptedIn(),
      consentCompleted: queue.telemetry.hasCompletedConsent(),
      onboardingState: db.getSetting('onboarding.state', {
        completed: queue.telemetry.hasCompletedConsent(),
        deferred: false,
        currentStep: 0,
        steps: { ai: 'pending', github: 'pending', target: 'pending', privacy: 'pending', tour: 'pending' }
      }),
      closeAction: desktopPrefs?.closeAction ?? db.getSetting<'tray' | 'quit'>('desktop.closeAction', 'tray') ?? 'tray',
      openAtLogin: desktopPrefs?.openAtLogin ?? db.getSetting<boolean>('desktop.openAtLogin', false) ?? false,
      checkUpdatesOnStartup:
        desktopPrefs?.checkUpdatesOnStartup ?? db.getSetting<boolean>('desktop.checkUpdatesOnStartup', true) !== false,
      autoDownloadUpdates:
        desktopPrefs?.autoDownloadUpdates ?? db.getSetting<boolean>('desktop.autoDownloadUpdates', false) === true,
      muteNotifications:
        desktopPrefs?.muteNotifications ?? db.getSetting<boolean>('desktop.muteNotifications', false) === true
    };
  });

  app.put('/api/settings', async (request) => {
    const body = (request.body ?? {}) as {
      provider?: AiProviderKind;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      language?: string;
      theme?: string;
      uiScale?: number;
      reducedMotion?: boolean;
      diffFontSize?: number;
      diffTabSize?: number;
      diffWordWrap?: boolean;
      diffContextLines?: number;
      diffDefaultMode?: 'split' | 'unified';
      autoExpandHighFindings?: boolean;
      collapseLowFindings?: boolean;
      maxFileKb?: number;
      autoCleanTempClones?: boolean;
      proxyUrl?: string;
      aiTimeoutSec?: number;
      airGapMode?: boolean;
      hwAccel?: boolean;
      pollinationsPrivacyAcknowledged?: boolean;
      concurrency?: number;
      pollSeconds?: number;
      autoScanOpenPrsOnPoll?: boolean;
      autofixDefault?: boolean;
      enableOsv?: boolean;
      enableRadar?: boolean;
      includeSeoGeo?: boolean;
      privacyFirewall?: boolean;
      fallbackProvider?: string;
      fallbackModel?: string;
      tokenBudgetWarnUsd?: number;
      maxTokensPerJob?: number;
      telemetryOptIn?: boolean;
      consentCompleted?: boolean;
      onboardingState?: {
        completed?: boolean;
        deferred?: boolean;
        currentStep?: number;
        steps?: Record<string, string>;
      };
      compliancePacks?: string[];
      starPromptDismissed?: boolean;
      gitlabBaseUrl?: string;
      closeAction?: 'tray' | 'quit';
      openAtLogin?: boolean;
      checkUpdatesOnStartup?: boolean;
      autoDownloadUpdates?: boolean;
      muteNotifications?: boolean;
    };
    if (body.provider) db.setSetting('ai.provider', body.provider);
    if (body.model) db.setSetting('ai.model', body.model);
    if (body.baseUrl !== undefined) db.setSetting('ai.baseUrl', body.baseUrl);
    if (body.gitlabBaseUrl !== undefined) db.setSetting('gitHosting.gitlabBaseUrl', body.gitlabBaseUrl);
    if (typeof body.uiScale === 'number' && body.uiScale >= 0.85 && body.uiScale <= 1.25) {
      db.setSetting('ui.scale', Number(body.uiScale.toFixed(2)));
    }
    if (body.reducedMotion !== undefined) db.setSetting('ui.reducedMotion', Boolean(body.reducedMotion));
    if (typeof body.diffFontSize === 'number' && body.diffFontSize >= 10 && body.diffFontSize <= 22) {
      db.setSetting('diff.fontSize', Math.round(body.diffFontSize));
    }
    if (typeof body.diffTabSize === 'number' && (body.diffTabSize === 2 || body.diffTabSize === 4 || body.diffTabSize === 8)) {
      db.setSetting('diff.tabSize', body.diffTabSize);
    }
    if (body.diffWordWrap !== undefined) db.setSetting('diff.wordWrap', Boolean(body.diffWordWrap));
    if (typeof body.diffContextLines === 'number' && body.diffContextLines >= 1 && body.diffContextLines <= 20) {
      db.setSetting('diff.contextLines', Math.round(body.diffContextLines));
    }
    if (body.diffDefaultMode === 'split' || body.diffDefaultMode === 'unified') {
      db.setSetting('diff.defaultMode', body.diffDefaultMode);
    }
    if (body.autoExpandHighFindings !== undefined) {
      db.setSetting('diff.autoExpandHigh', Boolean(body.autoExpandHighFindings));
    }
    if (body.collapseLowFindings !== undefined) {
      db.setSetting('diff.collapseLow', Boolean(body.collapseLowFindings));
    }
    if (typeof body.maxFileKb === 'number' && body.maxFileKb >= 64 && body.maxFileKb <= 10240) {
      db.setSetting('scan.maxFileKb', Math.round(body.maxFileKb));
    }
    if (body.autoCleanTempClones !== undefined) {
      db.setSetting('repos.autoCleanTemp', Boolean(body.autoCleanTempClones));
    }
    if (body.proxyUrl !== undefined) {
      const cleanProxy = String(body.proxyUrl || '').trim();
      if (!cleanProxy || /^https?:\/\/|^socks5?:\/\//i.test(cleanProxy)) {
        db.setSetting('network.proxyUrl', cleanProxy);
      }
    }
    if (typeof body.aiTimeoutSec === 'number' && body.aiTimeoutSec >= 10 && body.aiTimeoutSec <= 300) {
      db.setSetting('ai.timeoutSec', Math.round(body.aiTimeoutSec));
    }
    if (body.airGapMode !== undefined) {
      db.setSetting('network.airGapMode', Boolean(body.airGapMode));
    }
    if (body.pollinationsPrivacyAcknowledged !== undefined) {
      db.setSetting('ai.pollinationsAck', Boolean(body.pollinationsPrivacyAcknowledged));
    }
    if (Array.isArray(body.compliancePacks)) {
      const cleanPacks = body.compliancePacks.filter((p): p is CompliancePackId =>
        SUPPORTED_PACKS.has(p as CompliancePackId)
      );
      db.setSetting('audit.compliancePacks', cleanPacks);
    }
    if (body.starPromptDismissed !== undefined) {
      db.setSetting('ui.starPromptDismissed', Boolean(body.starPromptDismissed));
    }
    if (body.language && SUPPORTED_LOCALES.has(body.language)) {
      db.setSetting('ui.language', body.language);
    }
    if (body.theme && SUPPORTED_THEMES.has(body.theme)) {
      db.setSetting('ui.theme', body.theme);
    }
    if (typeof body.concurrency === 'number') {
      queue.setConcurrency(body.concurrency);
    }
    if (typeof body.pollSeconds === 'number' && body.pollSeconds >= 0 && body.pollSeconds <= 3600) {
      pollIntervalSeconds = Math.round(body.pollSeconds);
      db.setSetting('github.pollSeconds', pollIntervalSeconds);
      void refreshPoller().catch(() => undefined);
    }
    if (body.autoScanOpenPrsOnPoll !== undefined) {
      db.setSetting('github.autoScanOpenPrsOnPoll', Boolean(body.autoScanOpenPrsOnPoll));
    }
    if (body.autofixDefault !== undefined) db.setSetting('scan.autofixDefault', Boolean(body.autofixDefault));
    if (body.enableOsv !== undefined) db.setSetting('scan.enableOsv', Boolean(body.enableOsv));
    if (body.enableRadar !== undefined) db.setSetting('scan.enableRadar', Boolean(body.enableRadar));
    if (body.includeSeoGeo !== undefined) db.setSetting('scan.includeSeoGeo', Boolean(body.includeSeoGeo));
    if (body.privacyFirewall !== undefined) db.setSetting('ai.privacyFirewall', Boolean(body.privacyFirewall));
    if (body.fallbackProvider !== undefined) db.setSetting('ai.fallbackProvider', body.fallbackProvider);
    if (body.fallbackModel !== undefined) db.setSetting('ai.fallbackModel', body.fallbackModel);
    if (typeof body.tokenBudgetWarnUsd === 'number') db.setSetting('ai.tokenBudgetWarnUsd', body.tokenBudgetWarnUsd);
    if (typeof body.maxTokensPerJob === 'number' && body.maxTokensPerJob >= 0) {
      db.setSetting('ai.maxTokensPerJob', Math.round(body.maxTokensPerJob));
    }
    if (body.telemetryOptIn !== undefined) queue.telemetry.setOptIn(Boolean(body.telemetryOptIn));
    if (body.consentCompleted !== undefined) queue.telemetry.setConsentCompleted(Boolean(body.consentCompleted));
    if (body.onboardingState && typeof body.onboardingState === 'object') {
      const prev = db.getSetting<Record<string, unknown>>('onboarding.state') ?? {
        completed: queue.telemetry.hasCompletedConsent(),
        deferred: false,
        currentStep: 0,
        steps: { ai: 'pending', github: 'pending', target: 'pending', privacy: 'pending', tour: 'pending' }
      };
      const merged = {
        ...prev,
        ...body.onboardingState,
        steps: {
          ...((prev.steps as Record<string, string> | undefined) ?? {}),
          ...(body.onboardingState.steps ?? {})
        }
      };
      db.setSetting('onboarding.state', merged);
      if (merged.completed === true) {
        queue.telemetry.setConsentCompleted(true);
      }
    }

    const desktopPatch: Partial<DesktopPreferences> = {};
    if (body.closeAction === 'tray' || body.closeAction === 'quit') {
      db.setSetting('desktop.closeAction', body.closeAction);
      desktopPatch.closeAction = body.closeAction;
    }
    if (body.openAtLogin !== undefined) {
      db.setSetting('desktop.openAtLogin', Boolean(body.openAtLogin));
      desktopPatch.openAtLogin = Boolean(body.openAtLogin);
    }
    if (body.muteNotifications !== undefined) {
      db.setSetting('desktop.muteNotifications', Boolean(body.muteNotifications));
      desktopPatch.muteNotifications = Boolean(body.muteNotifications);
    }
    if (body.checkUpdatesOnStartup !== undefined) {
      db.setSetting('desktop.checkUpdatesOnStartup', Boolean(body.checkUpdatesOnStartup));
      desktopPatch.checkUpdatesOnStartup = Boolean(body.checkUpdatesOnStartup);
    }
    if (body.autoDownloadUpdates !== undefined) {
      db.setSetting('desktop.autoDownloadUpdates', Boolean(body.autoDownloadUpdates));
      desktopPatch.autoDownloadUpdates = Boolean(body.autoDownloadUpdates);
    }
    if (body.hwAccel !== undefined) {
      db.setSetting('desktop.hwAccel', Boolean(body.hwAccel));
      desktopPatch.hwAccel = Boolean(body.hwAccel);
    }
    if (Object.keys(desktopPatch).length > 0 && options.desktopBridge?.setDesktopPrefs) {
      await options.desktopBridge.setDesktopPrefs(desktopPatch).catch(() => undefined);
    }

    if (body.apiKey) {
      process.env.CODEPULSE_AI_API_KEY = body.apiKey;
      process.env.CODEPULSE_AI_PROVIDER = body.provider ?? process.env.CODEPULSE_AI_PROVIDER ?? 'gemini';
    }
    return {
      ok: true,
      language: db.getSetting<string>('ui.language') ?? 'en',
      theme: db.getSetting<string>('ui.theme') ?? 'obsidian',
      concurrency: queue.concurrency,
      autoScanOpenPrsOnPoll: db.getSetting<boolean>('github.autoScanOpenPrsOnPoll', false) === true,
      telemetryOptIn: queue.telemetry.isOptedIn()
    };
  });

  app.get('/api/telemetry/preview', async () => {
    return {
      stats: queue.telemetry.getLocalStats(),
      samplePayload: queue.telemetry.buildSanitizedPayload({
        eventType: 'app_heartbeat',
        appVersion: appVer
      })
    };
  });

  app.post('/api/telemetry/flush', async () => {
    return queue.telemetry.recordAndFlush({
      eventType: 'app_heartbeat',
      appVersion: appVer
    });
  });

  app.get('/api/telemetry/health-check', async () => {
    return queue.telemetry.checkEndpointHealth();
  });

  app.post('/api/telemetry/client-error', async (request, reply) => {
    const body = (request.body ?? {}) as { component?: string; message?: string; errorCode?: string };
    const message = String(body.message || '').trim().slice(0, 500);
    if (!message) {
      return reply.code(400).send({ error: 'message is required' });
    }
    const res = await queue.telemetry.reportSanitizedCrash({
      component: String(body.component || 'web-ui').slice(0, 32),
      error: new Error(message),
      appVersion: appVer,
      errorCode: body.errorCode ? String(body.errorCode).slice(0, 64) : undefined
    });
    return { ok: true, fingerprint: res.fingerprint, sent: res.sent };
  });

  app.get('/api/legal/docs', async () => {
    const candidates = [
      path.resolve(__dirname, '../../..'),
      ...(options.publicDir ? [path.dirname(options.publicDir)] : []),
      process.cwd()
    ];
    const readDoc = async (name: string, fallback: string) => {
      for (const baseDir of candidates) {
        try {
          return await fs.readFile(path.join(baseDir, name), 'utf8');
        } catch {
          // try next candidate root
        }
      }
      return fallback;
    };
    const [termsMd, privacyMd, licenseTxt] = await Promise.all([
      readDoc('TERMS.md', '# Terms of Service\nAGPL-3.0-only core / MIT SDK & templates. Visit https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md'),
      readDoc('PRIVACY.md', '# Privacy Policy\nLocal-first BYOK execution. Telemetry is opt-in only and never collects code or keys. Visit https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md'),
      readDoc('LICENSE', 'GNU AFFERO GENERAL PUBLIC LICENSE Version 3 (AGPL-3.0-only)')
    ]);
    return { termsMd, privacyMd, licenseTxt };
  });

  /**
   * In-App Key Vault: persist Single AI API Key and/or GITHUB_TOKEN locally into `.env`
   * (userData/.env in Desktop) ONLY — never written to SQLite or git, and strictly masked on GET.
   */
  app.post('/api/settings/secrets', async (request) => {
    const body = (request.body ?? {}) as {
      provider?: AiProviderKind;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      githubToken?: string;
      gitlabToken?: string;
      gitlabBaseUrl?: string;
      bitbucketToken?: string;
      bitbucketUsername?: string;
    };

    if (body.provider) db.setSetting('ai.provider', body.provider);
    if (body.model) db.setSetting('ai.model', body.model);
    if (body.baseUrl !== undefined) db.setSetting('ai.baseUrl', body.baseUrl);
    if (body.gitlabBaseUrl !== undefined) db.setSetting('gitHosting.gitlabBaseUrl', body.gitlabBaseUrl);

    const activeProvider =
      body.provider ?? db.getSetting<AiProviderKind>('ai.provider') ?? (process.env.CODEPULSE_AI_PROVIDER as AiProviderKind) ?? 'gemini';

    const envUpdates: Record<string, string | undefined> = {};
    if (body.provider) envUpdates.CODEPULSE_AI_PROVIDER = body.provider;
    if (body.model) envUpdates.CODEPULSE_AI_MODEL = body.model;
    if (body.baseUrl !== undefined && body.baseUrl !== '') envUpdates.CODEPULSE_AI_BASE_URL = body.baseUrl;

    if (body.apiKey && body.apiKey.trim()) {
      const trimmedKey = body.apiKey.trim();
      envUpdates[AI_PROVIDER_KEY_ENV[activeProvider] ?? 'CODEPULSE_AI_API_KEY'] = trimmedKey;
      envUpdates.CODEPULSE_AI_API_KEY = trimmedKey;
    }

    if (body.githubToken && body.githubToken.trim()) {
      envUpdates.GITHUB_TOKEN = body.githubToken.trim();
    }
    if (body.gitlabToken && body.gitlabToken.trim()) {
      envUpdates.GITLAB_TOKEN = body.gitlabToken.trim();
    }
    if (body.gitlabBaseUrl && body.gitlabBaseUrl.trim()) {
      envUpdates.GITLAB_BASE_URL = body.gitlabBaseUrl.trim();
    }
    if (body.bitbucketToken && body.bitbucketToken.trim()) {
      envUpdates.BITBUCKET_TOKEN = body.bitbucketToken.trim();
    }
    if (body.bitbucketUsername && body.bitbucketUsername.trim()) {
      envUpdates.BITBUCKET_USERNAME = body.bitbucketUsername.trim();
    }

    if (Object.keys(envUpdates).length > 0) {
      await persistSecretsRecord(envUpdates);
    }

    if (body.githubToken) {
      void refreshPoller().catch(() => undefined);
    }

    return {
      ok: true,
      hasApiKey: Boolean(resolveActiveAiConfig().apiKey),
      hasGithubToken: Boolean(process.env.GITHUB_TOKEN),
      pollerActive: Boolean(activePoller)
    };
  });

  // --- Multi-Profile AI Vault (Encrypted Per-Profile Keys + 1-Click Activation) ---
  app.get('/api/ai/profiles', async () => {
    const profiles = (db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? []).map(sanitizeProfileForApi);
    return {
      profiles,
      activeProfileId: db.getSetting<string>('ai.activeProfileId', ''),
      defaultModels: DEFAULT_MODELS_BY_PROVIDER
    };
  });

  app.post('/api/ai/profiles', async (request, reply) => {
    const body = (request.body ?? {}) as {
      id?: string;
      name?: string;
      provider?: AiProviderKind;
      model?: string;
      fastModel?: string;
      baseUrl?: string;
      temperature?: number;
      maxOutputTokens?: number;
      timeoutSec?: number;
      privacyFirewall?: boolean;
      apiKey?: string;
      customHeadersJson?: string;
      activate?: boolean;
    };
    const name = String(body.name || '').trim();
    const provider = (body.provider || 'gemini') as AiProviderKind;
    if (!name) return reply.code(400).send({ error: 'Profile name is required' });
    if (!(provider in DEFAULT_MODELS_BY_PROVIDER)) {
      return reply.code(400).send({ error: `Unsupported AI provider: ${provider}` });
    }

    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const id = (body.id || `prof-${crypto.randomUUID().slice(0, 8)}`).replace(/[^A-Za-z0-9_-]/g, '');
    const nextRecord: AiProfileRecord = {
      id,
      name: name.slice(0, 64),
      provider,
      model: String(body.model || DEFAULT_MODELS_BY_PROVIDER[provider]).trim(),
      ...(body.fastModel ? { fastModel: String(body.fastModel).trim() } : {}),
      ...(body.baseUrl !== undefined ? { baseUrl: String(body.baseUrl).trim() } : {}),
      temperature: typeof body.temperature === 'number' ? Math.max(0, Math.min(2, body.temperature)) : 0.15,
      maxOutputTokens: typeof body.maxOutputTokens === 'number' ? Math.max(256, Math.min(65536, Math.round(body.maxOutputTokens))) : 8192,
      timeoutSec: typeof body.timeoutSec === 'number' ? Math.max(10, Math.min(300, Math.round(body.timeoutSec))) : 90,
      privacyFirewall: provider === 'pollinations-free' ? true : body.privacyFirewall !== false,
      updatedAt: new Date().toISOString()
    };

    const idx = profiles.findIndex((p) => p.id === id);
    if (idx >= 0) profiles[idx] = nextRecord;
    else profiles.push(nextRecord);
    db.setSetting('ai.profiles', profiles);

    const secretUpdates: Record<string, string | undefined> = {};
    const prefix = profileEnvPrefix(id);
    if (body.apiKey && body.apiKey.trim()) {
      secretUpdates[`${prefix}_KEY`] = body.apiKey.trim();
    }
    if (body.customHeadersJson && body.customHeadersJson.trim()) {
      try {
        const parsed = JSON.parse(body.customHeadersJson.trim()) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          secretUpdates[`${prefix}_HEADERS`] = JSON.stringify(parsed);
        }
      } catch {
        return reply.code(400).send({ error: 'Custom headers must be a valid JSON object.' });
      }
    }

    if (body.activate !== false) {
      db.setSetting('ai.activeProfileId', id);
      db.setSetting('ai.provider', nextRecord.provider);
      db.setSetting('ai.model', nextRecord.model);
      db.setSetting('ai.baseUrl', nextRecord.baseUrl ?? '');
      db.setSetting('ai.privacyFirewall', nextRecord.privacyFirewall);
      db.setSetting('ai.timeoutSec', nextRecord.timeoutSec);
      secretUpdates.CODEPULSE_AI_PROVIDER = nextRecord.provider;
      secretUpdates.CODEPULSE_AI_MODEL = nextRecord.model;
      if (secretUpdates[`${prefix}_KEY`]) {
        secretUpdates.CODEPULSE_AI_API_KEY = secretUpdates[`${prefix}_KEY`];
        secretUpdates[AI_PROVIDER_KEY_ENV[nextRecord.provider] ?? 'CODEPULSE_AI_API_KEY'] = secretUpdates[`${prefix}_KEY`];
      }
    }

    await persistSecretsRecord(secretUpdates);
    return {
      ok: true,
      profile: sanitizeProfileForApi(nextRecord),
      activeProfileId: db.getSetting<string>('ai.activeProfileId', ''),
      profiles: profiles.map(sanitizeProfileForApi)
    };
  });

  app.post('/api/ai/profiles/:id/activate', async (request, reply) => {
    const { id } = request.params as { id: string };
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const target = profiles.find((p) => p.id === id);
    if (!target) return reply.code(404).send({ error: 'AI profile not found' });

    db.setSetting('ai.activeProfileId', target.id);
    db.setSetting('ai.provider', target.provider);
    db.setSetting('ai.model', target.model);
    db.setSetting('ai.baseUrl', target.baseUrl ?? '');
    db.setSetting('ai.privacyFirewall', target.privacyFirewall);
    db.setSetting('ai.timeoutSec', target.timeoutSec);

    const prefix = profileEnvPrefix(target.id);
    const savedKey = process.env[`${prefix}_KEY`];
    const updates: Record<string, string | undefined> = {
      CODEPULSE_AI_PROVIDER: target.provider,
      CODEPULSE_AI_MODEL: target.model,
      ...(target.baseUrl ? { CODEPULSE_AI_BASE_URL: target.baseUrl } : {}),
      ...(savedKey ? { CODEPULSE_AI_API_KEY: savedKey, [AI_PROVIDER_KEY_ENV[target.provider]]: savedKey } : {})
    };
    await persistSecretsRecord(updates);

    return {
      ok: true,
      activeProfileId: target.id,
      profile: sanitizeProfileForApi(target)
    };
  });

  app.delete('/api/ai/profiles/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const next = profiles.filter((p) => p.id !== id);
    if (next.length === profiles.length) return reply.code(404).send({ error: 'AI profile not found' });
    db.setSetting('ai.profiles', next);
    const activeId = db.getSetting<string>('ai.activeProfileId', '');
    if (activeId === id) {
      db.setSetting('ai.activeProfileId', next[0]?.id ?? '');
    }
    return {
      ok: true,
      activeProfileId: db.getSetting<string>('ai.activeProfileId', ''),
      profiles: next.map(sanitizeProfileForApi)
    };
  });

  // --- SQLite Storage Health & Maintenance ---
  app.get('/api/storage/health', async () => {
    const storage = db.getStorageHealth();
    let tempClonesCount = 0;
    let tempClonesBytes = 0;
    const tempBase = path.join(os.tmpdir(), 'codepulse-repos');
    try {
      const entries = await fs.readdir(tempBase, { withFileTypes: true });
      tempClonesCount = entries.filter((e) => e.isDirectory()).length;
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const st = await fs.stat(path.join(tempBase, e.name)).catch(() => null);
        if (st) tempClonesBytes += st.size;
      }
    } catch {
      // No temp dir created yet
    }
    return { storage, tempClonesCount, tempClonesMb: Number((tempClonesBytes / 1_048_576).toFixed(2)) };
  });

  app.post('/api/storage/vacuum', async () => {
    db.optimizeDatabase();
    return { ok: true, storage: db.getStorageHealth() };
  });

  app.post('/api/storage/prune', async (request) => {
    const body = (request.body ?? {}) as { keepLast?: number; cleanTemp?: boolean };
    const removedJobs = db.pruneOldJobs(body.keepLast ?? 50);
    let removedTempDirs = 0;
    if (body.cleanTemp) {
      const tempBase = path.join(os.tmpdir(), 'codepulse-repos');
      try {
        const entries = await fs.readdir(tempBase, { withFileTypes: true });
        for (const e of entries) {
          if (e.isDirectory()) {
            await fs.rm(path.join(tempBase, e.name), { recursive: true, force: true });
            removedTempDirs++;
          }
        }
      } catch {
        // Ignore missing temp directory
      }
    }
    return { ok: true, removedJobs, removedTempDirs, storage: db.getStorageHealth() };
  });

  app.get('/api/settings/models', async () => {
    return { models: CURATED_AI_MODELS };
  });

  app.post('/api/settings/test-ai', async (request) => {
    const body = (request.body ?? {}) as {
      profileId?: string;
      provider?: AiProviderKind;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      temperature?: number;
      timeoutSec?: number;
    };
    const cfg = resolveActiveAiConfig({
      profileId: body.profileId,
      provider: body.provider,
      model: body.model,
      baseUrl: body.baseUrl,
      apiKey: body.apiKey || undefined,
      temperature: body.temperature,
      timeoutMs: body.timeoutSec ? body.timeoutSec * 1000 : undefined,
      fetchImpl: options.fetchImpl
    });

    const client = new ByokAiClient(cfg);
    if (!client.isConfigured()) {
      return { ok: false, provider: cfg.provider, model: cfg.model, error: 'No API key configured for this provider.' };
    }

    const start = performance.now();
    try {
      await client.complete({
        systemPrompt: 'Reply with OK.',
        userPrompt: 'Ping',
        maxOutputTokens: 16,
        temperature: 0
      });
      return {
        ok: true,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs: Math.round(performance.now() - start)
      };
    } catch (err) {
      return {
        ok: false,
        provider: cfg.provider,
        model: cfg.model,
        error: maskSecrets((err as Error).message)
      };
    }
  });

  app.post('/api/settings/detect-local-models', async () => {
    const f = options.fetchImpl ?? fetch;
    const probeJson = async (url: string): Promise<unknown | null> => {
      try {
        const r = await f(url, { signal: AbortSignal.timeout(1800) });
        if (!r.ok) return null;
        return await r.json();
      } catch {
        return null;
      }
    };
    const ollamaUrl = 'http://127.0.0.1:11434';
    const lmStudioUrl = 'http://127.0.0.1:1234';
    const llamaCppUrl = 'http://127.0.0.1:8080';
    const janUrl = 'http://127.0.0.1:1337';

    const [ollamaData, lmData, llamaCppData, janData] = await Promise.all([
      probeJson(`${ollamaUrl}/api/tags`),
      probeJson(`${lmStudioUrl}/v1/models`),
      probeJson(`${llamaCppUrl}/v1/models`),
      probeJson(`${janUrl}/v1/models`)
    ]);

    const extractOpenAiModels = (data: unknown): string[] =>
      Array.isArray((data as { data?: Array<{ id?: string }> } | null)?.data)
        ? (data as { data: Array<{ id?: string }> }).data.map((m) => String(m.id || '')).filter(Boolean)
        : [];

    const ollamaModels = Array.isArray((ollamaData as { models?: Array<{ name?: string }> } | null)?.models)
      ? (ollamaData as { models: Array<{ name?: string }> }).models.map((m) => String(m.name || '')).filter(Boolean)
      : [];
    const lmModels = extractOpenAiModels(lmData);
    const llamaCppModels = extractOpenAiModels(llamaCppData);
    const janModels = extractOpenAiModels(janData);

    const servers = [
      { id: 'ollama', label: 'Ollama (:11434)', running: ollamaData !== null, baseUrl: `${ollamaUrl}/v1`, models: ollamaModels },
      { id: 'lmstudio', label: 'LM Studio (:1234)', running: lmData !== null, baseUrl: `${lmStudioUrl}/v1`, models: lmModels },
      { id: 'llamacpp', label: 'llama.cpp / vLLM (:8080)', running: llamaCppData !== null, baseUrl: `${llamaCppUrl}/v1`, models: llamaCppModels },
      { id: 'jan', label: 'Jan.ai (:1337)', running: janData !== null, baseUrl: `${janUrl}/v1`, models: janModels }
    ];

    return {
      ollama: { running: ollamaData !== null, baseUrl: `${ollamaUrl}/v1`, models: ollamaModels },
      lmStudio: { running: lmData !== null, baseUrl: `${lmStudioUrl}/v1`, models: lmModels },
      llamaCpp: { running: llamaCppData !== null, baseUrl: `${llamaCppUrl}/v1`, models: llamaCppModels },
      janAi: { running: janData !== null, baseUrl: `${janUrl}/v1`, models: janModels },
      servers
    };
  });

  // Watch Mode (1.5s debounced 0-token guard) & Scheduled Local Security/OSV Sweeps
  const repoWatchers = new Map<string, fsSync.FSWatcher>();
  const repoWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const repoSweepTimers = new Map<string, ReturnType<typeof setInterval>>();

  function applyRepoAutomationRuntime(repoId: string): void {
    repoWatchers.get(repoId)?.close();
    repoWatchers.delete(repoId);
    const oldDebounce = repoWatchTimers.get(repoId);
    if (oldDebounce) {
      clearTimeout(oldDebounce);
      repoWatchTimers.delete(repoId);
    }
    const oldInterval = repoSweepTimers.get(repoId);
    if (oldInterval) {
      clearInterval(oldInterval);
      repoSweepTimers.delete(repoId);
    }
    if (isClosing) return;
    const repo = db.getRepo(repoId);
    const sched = db.getRepoSchedule(repoId);
    if (!repo?.localPath || !sched || sched.paused) return;

    if (sched.watchEnabled) {
      try {
        const w = fsSync.watch(repo.localPath, { recursive: true }, (_ev, filename) => {
          if (isClosing || !filename) return;
          const rel = String(filename).replace(/\\/g, '/');
          if (/^(?:\.git|node_modules|\.codepulse|dist|out|release)\b/i.test(rel)) return;
          const prevT = repoWatchTimers.get(repoId);
          if (prevT) clearTimeout(prevT);
          const timer = setTimeout(() => {
            repoWatchTimers.delete(repoId);
            if (isClosing) return;
            void (async () => {
              try {
                const absFile = path.join(repo.localPath!, rel);
                const content = await fs.readFile(absFile, 'utf8').catch(() => '');
                const hits = content ? scanSecretsWithRegistry(rel, content) : [];
                db.upsertRepoSchedule({ repoId, lastRunAt: new Date().toISOString() });
                broadcastWsPayload({
                  type: 'terminal_output',
                  repoId,
                  heading: `Watch Guard (${rel})`,
                  output: hits.length === 0 ? `0 secret leaks in ${rel} (${new Date().toLocaleTimeString()})` : hits.map((h) => `[${h.severity}] ${h.message}`).join('\n'),
                  isError: hits.length > 0
                });
              } catch {
                // ignore transient deleted file during save
              }
            })();
          }, 1500);
          timer.unref?.();
          repoWatchTimers.set(repoId, timer);
        });
        repoWatchers.set(repoId, w);
      } catch {
        // Recursive fs.watch unavailable on exotic FS
      }
    }

    if (sched.intervalMinutes > 0) {
      const iv = setInterval(() => {
        if (isClosing) return;
        db.upsertRepoSchedule({
          repoId,
          lastRunAt: new Date().toISOString(),
          nextRunAt: new Date(Date.now() + sched.intervalMinutes * 60_000).toISOString()
        });
        queue.enqueueScan({
          repoId,
          repoPath: repo.localPath!,
          target: 'directory',
          mode: 'security'
        });
      }, Math.max(60_000, sched.intervalMinutes * 60_000));
      iv.unref?.();
      repoSweepTimers.set(repoId, iv);
    }
  }

  app.get('/api/repos/:repoId/automation', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const sched = db.getRepoSchedule(repoId) ?? {
      repoId,
      watchEnabled: false,
      intervalMinutes: 0,
      cronExpr: null,
      paused: false,
      lastRunAt: null,
      nextRunAt: null,
      updatedAt: new Date().toISOString()
    };
    return { schedule: sched, watchActive: repoWatchers.has(repoId), sweepActive: repoSweepTimers.has(repoId) };
  });

  app.put('/api/repos/:repoId/automation', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    const body = (request.body ?? {}) as {
      watchEnabled?: boolean;
      intervalMinutes?: number;
      cronExpr?: string | null;
      paused?: boolean;
    };
    const schedule = db.upsertRepoSchedule({
      repoId,
      watchEnabled: body.watchEnabled,
      intervalMinutes: body.intervalMinutes,
      cronExpr: body.cronExpr,
      paused: body.paused
    });
    applyRepoAutomationRuntime(repoId);
    return { schedule, watchActive: repoWatchers.has(repoId), sweepActive: repoSweepTimers.has(repoId) };
  });

  // --- GitHub Device Flow OAuth + Repo Picker + Open PRs ---
  const deviceSessions = new Map<string, { deviceCode: string; interval: number }>();

  app.post('/api/github/device/start', async (request, reply) => {
    const body = (request.body ?? {}) as { clientId?: string; scope?: string };
    try {
      const started = await startGitHubDeviceFlow({
        clientId: body.clientId,
        scope: body.scope,
        fetchImpl: options.fetchImpl
      });
      const sessionId = crypto.randomUUID();
      deviceSessions.set(sessionId, { deviceCode: started.deviceCode, interval: started.interval });
      return {
        sessionId,
        userCode: started.userCode,
        verificationUri: started.verificationUri,
        expiresIn: started.expiresIn,
        interval: started.interval
      };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/github/device/poll', async (request, reply) => {
    const body = (request.body ?? {}) as { sessionId?: string; deviceCode?: string; clientId?: string };
    const session = body.sessionId ? deviceSessions.get(body.sessionId) : undefined;
    const deviceCode = body.deviceCode ?? session?.deviceCode;
    if (!deviceCode) {
      return reply.code(400).send({ error: 'Missing deviceCode or valid sessionId' });
    }

    const result = await pollGitHubDeviceFlow({
      deviceCode,
      clientId: body.clientId,
      fetchImpl: options.fetchImpl
    });

    if (result.status === 'authorized' && result.accessToken) {
      if (body.sessionId) deviceSessions.delete(body.sessionId);
      process.env.GITHUB_TOKEN = result.accessToken;
      if (options.secretVault) {
        await options.secretVault.saveSecrets({ GITHUB_TOKEN: result.accessToken });
      } else {
        await persistEnvVariables(envPath, { GITHUB_TOKEN: result.accessToken });
      }
      // Run poller refresh in background so Device Flow wizard resolves instantly
      void refreshPoller().catch(() => undefined);
      return {
        status: 'authorized',
        hasGithubToken: true,
        maskedGithubToken: maskSecretTail(result.accessToken)
      };
    }

    return {
      status: result.status,
      interval: result.interval,
      error: result.error
    };
  });

  app.get('/api/github/repos', async (request, reply) => {
    const q = request.query as { page?: string };
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) {
      return reply.code(401).send({ error: 'GitHub not signed in. Use Sign in with GitHub (Device Flow), gh CLI, or PAT.' });
    }
    try {
      const repos = await listAccessibleGitHubRepos(ghClient.octokit, Number(q.page ?? 1));
      return { repos };
    } catch (err) {
      return reply.code(502).send({ error: maskSecrets((err as Error).message) });
    }
  });

  app.get('/api/github/repos/:owner/:repo/pulls', async (request, reply) => {
    const { owner, repo } = request.params as { owner: string; repo: string };
    const ghClient = await resolveRepoOctokit();
    if (!ghClient) {
      // Allow reading public PR list without authentication
      try {
        const fetchFn = options.fetchImpl ?? globalThis.fetch;
        const res = await fetchFn(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=open&per_page=25`,
          {
            headers: { 'User-Agent': 'CodePulse-Client/3.1.6', Accept: 'application/vnd.github+json' },
            signal: AbortSignal.timeout(8000)
          }
        );
        if (!res.ok) return { pulls: [] };
        const items = (await res.json()) as Array<{
          number: number;
          title: string;
          html_url: string;
          base?: { ref?: string };
          head?: { ref?: string };
        }>;
        return {
          pulls: items.map((p) => ({
            number: p.number,
            title: p.title,
            baseRef: p.base?.ref ?? 'main',
            headRef: p.head?.ref ?? '',
            htmlUrl: p.html_url
          }))
        };
      } catch {
        return { pulls: [] };
      }
    }
    try {
      const pulls = await listOpenPullRequests(ghClient.octokit, owner, repo);
      return { pulls };
    } catch (err) {
      return reply.code(502).send({ error: maskSecrets((err as Error).message) });
    }
  });

  // --- Desktop Native Controls & In-App Auto-Updater ---
  const currentVersion = options.appVersion ?? '3.1.6';

  app.get('/api/app/update-status', async () => {
    if (options.desktopBridge) {
      return options.desktopBridge.getUpdateStatus();
    }
    return {
      currentVersion,
      status: 'up-to-date',
      isDesktop: false
    } satisfies UpdateStatusPayload;
  });

  app.post('/api/app/update-check', async () => {
    if (options.desktopBridge) {
      return options.desktopBridge.checkForUpdates();
    }
    return { currentVersion, status: 'up-to-date', isDesktop: false } satisfies UpdateStatusPayload;
  });

  app.post('/api/app/update-download', async () => {
    if (options.desktopBridge) {
      return options.desktopBridge.downloadUpdate();
    }
    return { currentVersion, status: 'up-to-date', isDesktop: false } satisfies UpdateStatusPayload;
  });

  app.post('/api/app/update-install', async () => {
    if (options.desktopBridge) {
      options.desktopBridge.installUpdateAndRestart();
      return { ok: true };
    }
    return { ok: false, error: 'Restart only supported in Desktop App.' };
  });

  app.post('/api/desktop/pick-folder', async () => {
    if (options.desktopBridge?.pickLocalFolder) {
      const folder = await options.desktopBridge.pickLocalFolder();
      return { folder };
    }
    return { folder: null };
  });

  app.post('/api/github/poll-now', async (request, reply) => {
    const body = (request.body ?? {}) as { autoEnqueue?: boolean };
    try {
      const result = await pollNow({ autoEnqueue: body.autoEnqueue });
      return {
        ok: true,
        polledRepos: result.polledRepos,
        triggersCount: result.triggers.length,
        triggers: result.triggers,
        pendingPrs: result.pendingPrs
      };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.get('/api/github/pending-prs', async () => {
    return { pendingPrs: Array.from(pendingPrNotices.values()) };
  });

  app.post('/api/github/pending-prs/review', async (request) => {
    const body = (request.body ?? {}) as { key?: string; all?: boolean };
    const selected = body.all
      ? Array.from(pendingPrNotices.values())
      : body.key && pendingPrNotices.has(body.key)
        ? [pendingPrNotices.get(body.key)!]
        : [];
    let enqueued = 0;
    for (const notice of selected) {
      pendingPrNotices.delete(notice.key);
      await handlePrEventTrigger(
        {
          type: 'pull_request',
          owner: notice.owner,
          repo: notice.repo,
          prNumber: notice.prNumber,
          headSha: notice.headSha,
          baseRef: notice.baseRef,
          headRef: notice.headRef,
          prTitle: notice.title,
          installationId: notice.installationId
        },
        { source: 'manual' }
      );
      enqueued++;
    }
    broadcastWsPayload({
      type: 'pr_updates_detected',
      pendingPrs: Array.from(pendingPrNotices.values())
    });
    return { ok: true, enqueued, pendingPrs: Array.from(pendingPrNotices.values()) };
  });

  app.post('/api/github/pending-prs/dismiss', async (request) => {
    const body = (request.body ?? {}) as { key?: string; all?: boolean };
    if (body.all || !body.key) {
      pendingPrNotices.clear();
    } else {
      pendingPrNotices.delete(body.key);
    }
    broadcastWsPayload({
      type: 'pr_updates_detected',
      pendingPrs: Array.from(pendingPrNotices.values())
    });
    return { ok: true, pendingPrs: Array.from(pendingPrNotices.values()) };
  });

  // --- Natural Language Commander (Arabic + English) ---
  app.post('/api/chat', async (request, reply) => {
    const body = (request.body ?? {}) as { message: string; repoId?: string };
    const msg = (body.message ?? '').trim();
    if (!msg) return reply.code(400).send({ error: 'Message is required' });

    const isArabic = /[\u0600-\u06FF]/.test(msg);
    const repo = body.repoId ? db.getRepo(body.repoId) : db.listRepos()[0] ?? null;

    // Detect folder export request in text (e.g. "save to reports" or "في مجلد reports")
    const folderMatch = /(?:in|to|مجلد|folder)\s+([A-Za-z0-9_./\\-]+)/i.exec(msg);
    const exportDir = folderMatch?.[1];
    const saveOnce = Boolean(exportDir || /(?:save|export|احفظ|تقرير)/i.test(msg));

    if (/(?:full\s*spectrum|comprehensive|all\s*engines|فحص\s*شامل|تدقيق\s*شامل)/i.test(msg) && repo?.localPath) {
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath,
        target: /main/i.test(msg) ? 'main_full' : 'directory',
        mode: 'comprehensive',
        saveMarkdownOnce: saveOnce,
        exportDir
      });
      return {
        action: 'started_job',
        job,
        reply: isArabic
          ? `تم إطلاق التدقيق الشامل الكامل (\`comprehensive\`) للمشروع (رقم المهمة: \`${job.id}\`).`
          : `Started Full Spectrum Audit (\`comprehensive\`) across all engines (job \`${job.id}\`).`
      };
    }

    if (
      (/(?:scan|audit|برانش)\s+main/i.test(msg) || (msg.includes('افحص') && /\bmain\b/i.test(msg))) &&
      repo?.localPath
    ) {
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath,
        target: 'main_full',
        mode: /(?:security|ثغرات|مالي|finance)/i.test(msg) ? 'security' : 'deep',
        saveMarkdownOnce: saveOnce,
        exportDir
      });
      return {
        action: 'started_job',
        job,
        reply: isArabic
          ? `تم تشغيل فحص كامل لفرع \`main\` (${job.mode}) في الطابور المتوازي (رقم المهمة: \`${job.id}\`)${exportDir ? ` وسيتم حفظ التقرير في \`${exportDir}\`` : ''}.`
          : `Started full \`main\` branch scan (${job.mode}) in the parallel queue (job \`${job.id}\`)${exportDir ? ` — report will auto-save to \`${exportDir}\`` : ''}.`
      };
    }

    if (
      (/(?:revalidate|verify fix|حلت|تم حل)/i.test(msg) || (msg.includes('تحقق') && msg.includes('تعديلات'))) &&
      repo?.localPath
    ) {
      const lastJob = db.listJobs(10).find((j) => j.repoId === repo.id && j.status === 'completed');
      const res = await revalidateFindings(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        target: 'local_uncommitted',
        baseScanId: lastJob?.id
      });
      return {
        action: 'revalidated',
        result: res,
        reply: isArabic
          ? `تمت إعادة التحقق: ${res.verifiedFixedIds.length} مشكلة تم تأكيد حلها (\`verified_fixed\`)، و ${res.stillOpenIds.length} لا تزال مفتوحة، و ${res.newRegressions.length} انحدارات جديدة.`
          : `Revalidation complete: ${res.verifiedFixedIds.length} verified fixed, ${res.stillOpenIds.length} still open, ${res.newRegressions.length} new regressions.`
      };
    }

    if (/(?:review|debate|adversarial|افحص|راجع)/i.test(msg) && repo?.localPath) {
      const mode: ReviewMode = /adversarial|هجومي/i.test(msg)
        ? 'adversarial'
        : /security|أمني|ثغرات/i.test(msg)
          ? 'security'
          : 'debate';
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath,
        target: 'local_uncommitted',
        mode,
        saveMarkdownOnce: saveOnce,
        exportDir
      });
      return {
        action: 'started_job',
        job,
        reply: isArabic
          ? `تم بدء المراجعة بنمط \`${mode}\` (مهمة \`${job.id}\`).`
          : `Started \`${mode}\` review (job \`${job.id}\`).`
      };
    }

    const aiClient = new ByokAiClient(resolveAiConfigFromEnv({
      privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false
    }));
    const answer = await answerNaturalLanguagePrQuestion({
      question: maskSecrets(msg),
      astNodes: repo ? db.getAstNodesForRepo(repo.id) : [],
      aiClient
    });
    return { action: 'answered', reply: answer };
  });

  // Live SSE streaming endpoint for Natural Language Chat
  app.post('/api/chat/stream', async (request, reply) => {
    const body = (request.body ?? {}) as { message: string; repoId?: string };
    const msg = (body.message ?? '').trim();
    if (!msg) return reply.code(400).send({ error: 'Message is required' });

    reply.raw.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.flushHeaders?.();

    const write = (obj: unknown) => {
      if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    const repo = body.repoId ? db.getRepo(body.repoId) : db.listRepos()[0] ?? null;
    const aiCfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false
    });
    const aiClient = new ByokAiClient(aiCfg);

    if (aiClient.isConfigured()) {
      const nodes = repo ? db.getAstNodesForRepo(repo.id) : [];
      const edges = repo ? db.getAstEdgesForRepo(repo.id) : [];
      const pinnedExtras: string[] = [];

      // Resolve @-mentions (@graph, @trends, @finding, @blast-radius, @diff, @file:<path>) deterministically
      if (/@graph\b/i.test(msg) && nodes.length > 0) {
        pinnedExtras.push(renderRepoPageRankMap(nodes, edges, { maxFiles: 12, maxTokens: 900 }).mapText);
      }
      if (/@trends\b/i.test(msg) && repo) {
        pinnedExtras.push(`Security Trends (30d): ${JSON.stringify(db.getSecurityTrends(repo.id, 30))}`);
      }
      if (/@finding\b/i.test(msg) && repo) {
        const recent = db.listJobs(3).find((j) => j.repoId === repo.id && j.resultJson)?.resultJson?.findings.slice(0, 8) ?? [];
        pinnedExtras.push(`Open Findings:\n${recent.map((f) => `- [${f.severity}] ${f.file}:${f.line_start} ${f.title}`).join('\n')}`);
      }
      if (/@diff\b/i.test(msg) && repo?.localPath) {
        const diff = await new GitAdapter(repo.localPath).getLocalUncommittedDiff().catch(() => []);
        if (diff.length > 0) {
          pinnedExtras.push(`Uncommitted Diff Summary:\n${diff.slice(0, 5).map((d) => `${d.newPath}:\n${maskSecrets(d.rawDiff.slice(0, 800))}`).join('\n')}`);
        }
      }
      const fileMention = /@file:([^\s]+)/i.exec(msg)?.[1];
      if (fileMention && repo?.localPath) {
        try {
          const safeAbs = path.resolve(repo.localPath, fileMention);
          if (safeAbs.startsWith(path.resolve(repo.localPath) + path.sep)) {
            const rawF = await fs.readFile(safeAbs, 'utf8');
            pinnedExtras.push(`Pinned File ${fileMention}:\n${maskSecrets(rawF.slice(0, 2400))}`);
          }
        } catch {
          // skip unreadable file
        }
      }

      const res = await aiClient.completeStream(
        {
          systemPrompt: 'You are CodePulse, an interactive local-first AI code security & architecture assistant.',
          userPrompt: `Question: ${maskSecrets(msg)}\n\n${pinnedExtras.length > 0 ? `Pinned @-Context:\n${pinnedExtras.join('\n\n')}\n\n` : ''}Known Symbols:\n${nodes.slice(0, 60).map((n) => `${n.file}:${n.lineStart} ${n.kind} ${n.name}`).join('\n')}`,
          temperature: 0.2
        },
        (chunk) => write({ type: 'chunk', delta: chunk })
      );
      write({ type: 'done', reply: res.text, firewall: aiClient.getFirewallStats() });
    } else {
      const fallback = await answerNaturalLanguagePrQuestion({
        question: maskSecrets(msg),
        astNodes: repo ? db.getAstNodesForRepo(repo.id) : [],
        aiClient
      });
      write({ type: 'chunk', delta: fallback });
      write({ type: 'done', reply: fallback });
    }
    reply.raw.end();
    return reply;
  });

  // --- Universal Agent Bridge ---
  app.get('/api/bridge/detect', async (request, reply) => {
    const q = request.query as { workspacePath?: string };
    let safeWs: string;
    try {
      safeWs = resolveHttpWorkspacePath(q.workspacePath) ?? process.cwd();
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    const platforms = await detectInstalledPlatforms(safeWs);
    return { platforms };
  });

  app.post('/api/mcp/health', async () => {
    return {
      ok: true,
      endpoint: '/mcp',
      transport: 'streamable-http',
      toolsCount: 16,
      authProtected: Boolean(authToken),
      activeJobs: queue.getActiveCount()
    };
  });

  app.post('/api/bridge/install', async (request, reply) => {
    const body = (request.body ?? {}) as {
      platforms?: AgentPlatform[];
      workspacePath?: string;
      dryRun?: boolean;
      includeHooks?: boolean;
    };
    let safeWs: string | undefined;
    try {
      safeWs = resolveHttpWorkspacePath(body.workspacePath);
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    const results = await installAgentBridges({
      ...body,
      ...(safeWs ? { workspacePath: safeWs } : {})
    });
    return { results };
  });

  // --- GitHub App 1-Click Manifest Setup & Webhook Receiver ---
  app.get('/api/github/app-manifest', async (request, reply) => {
    const q = request.query as { org?: string; appName?: string; webhookUrl?: string; format?: string; baseUrl?: string };
    const reqProto = (request.headers['x-forwarded-proto'] as string) || 'http';
    const reqHost = (request.headers['x-forwarded-host'] as string) || request.headers.host || `${host}:${port}`;
    const baseUrl = q.baseUrl ?? `${reqProto}://${reqHost}`;

    if (q.format === 'json') {
      return buildGitHubAppManifest({
        baseUrl,
        org: q.org,
        appName: q.appName,
        webhookUrl: q.webhookUrl
      });
    }

    const html = renderGitHubManifestRedirectHtml({
      baseUrl,
      org: q.org,
      appName: q.appName,
      webhookUrl: q.webhookUrl
    });
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.get('/api/github/app-callback', async (request, reply) => {
    const q = request.query as { code?: string };
    if (!q.code) {
      return reply.code(400).send({ error: 'Missing ?code parameter from GitHub App Manifest callback.' });
    }
    try {
      const creds = await exchangeGitHubAppManifestCode(q.code, options.fetchImpl);
      await persistGitHubAppCredentialsToEnv(envPath, creds);
      const maskedId = `${creds.appId}`;
      return reply.type('text/html; charset=utf-8').send(`<!DOCTYPE html>
<html lang="en"><body style="background:#0b0f17;color:#e6edf7;font-family:system-ui,sans-serif;padding:40px;">
  <h2>CodePulse GitHub App Connected</h2>
  <p>App ID: <code>${maskedId}</code>${creds.slug ? ` (<code>${creds.slug}[bot]</code>)` : ''}</p>
  <p>Credentials saved securely to local <code>.env</code> (masked in UI, never committed).</p>
  <p><a href="/" style="color:#60a5fa;">Return to CodePulse Cockpit</a></p>
</body></html>`);
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/webhooks/github', async (request, reply) => {
    const secret = process.env.GITHUB_WEBHOOK_SECRET;
    if (!secret) return reply.code(400).send({ error: 'GITHUB_WEBHOOK_SECRET not configured' });

    const rawPayload = (request as { rawBody?: string }).rawBody ?? JSON.stringify(request.body ?? {});
    const signatureHeader = request.headers['x-hub-signature-256'] as string | undefined;
    if (!verifyGitHubWebhookSignature(secret, rawPayload, signatureHeader)) {
      return reply.code(401).send({ error: 'Invalid X-Hub-Signature-256 webhook signature' });
    }

    const webhooks = createWebhookRouter(secret, (trigger) => {
      if (isClosing) return;
      trackBackgroundTask(handlePrEventTrigger(trigger, { source: 'webhook' }).catch(() => undefined));
    });

    await webhooks.verifyAndReceive({
      id: String(request.headers['x-github-delivery'] ?? ''),
      name: String(request.headers['x-github-event'] ?? '') as never,
      signature: signatureHeader ?? '',
      payload: rawPayload
    });
    return { ok: true };
  });

  await refreshPoller();
  await app.listen({ port, host });
  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;

  return {
    app,
    db,
    queue,
    url,
    pollNow,
    close: async () => {
      isClosing = true;
      activePoller?.stop();
      activePoller = null;
      for (const w of repoWatchers.values()) w.close();
      repoWatchers.clear();
      for (const t of repoWatchTimers.values()) clearTimeout(t);
      repoWatchTimers.clear();
      for (const iv of repoSweepTimers.values()) clearInterval(iv);
      repoSweepTimers.clear();
      await Promise.allSettled(Array.from(inFlightTriggers));
      await app.close();
      db.close();
    }
  };
}
