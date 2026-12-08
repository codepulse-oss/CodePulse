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
  ProjectBrain,
  TreeSitterGraphIndexer,
  computeDeterministicEmbedding,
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
  safeResolveInside,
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
  FORGE_SETUP_GUIDES,
  GitHubRepoPoller,
  UniversalForgePoller,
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
  getForgeProvider,
  listAccessibleBitbucketRepos,
  listAccessibleGitHubRepos,
  listAccessibleGitLabProjects,
  listOpenPullRequests,
  listSupportedForges,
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
  type GitForgeConfig,
  type GitForgeId,
  type PrEventTrigger
} from '@codepulse-oss/github';
import {
  JobQueueManager,
  detectInstalledPlatforms,
  handleMcpHttpRequest,
  installAgentBridges,
  type AgentPlatform
} from '@codepulse-oss/mcp';

import { AI_PROVIDER_KEY_ENV, maskSecretTail, type UpdateStatusPayload, type WebServerContext } from './context.js';

export function registerGithubChatRoutes(app: FastifyInstance, ctx: WebServerContext): void {
  const {
    db,
    queue,
    options,
    appVer,
    host,
    port,
    authToken,
    envPath,
    reposCacheRoot,
    pendingPrNotices,
    resolveHttpWorkspacePath,
    resolveRepoOctokit,
    resolveActiveAiConfig,
    persistSecretsRecord,
    profileEnvPrefix,
    sanitizeProfileForApi,
    broadcastWsPayload,
    trackBackgroundTask,
    handlePrEventTrigger,
    refreshPoller,
    pollNow,
    setPollIntervalSeconds,
    getPollIntervalSeconds,
    applyRepoAutomationRuntime,
    isServerClosing
  } = ctx;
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
    const ghClient = await resolveRepoOctokit({ preferUserAuth: true });
    if (!ghClient) {
      return reply.code(401).send({ errorCode: 'GITHUB_AUTH_REQUIRED', error: 'GitHub not signed in. Use Sign in with GitHub (Device Flow), gh CLI, or PAT.' });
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
    const ghClient = await resolveRepoOctokit({ owner, repo });
    if (!ghClient) {
      // Allow reading public PR list without authentication
      try {
        const fetchFn = options.fetchImpl ?? globalThis.fetch;
        const res = await fetchFn(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=open&per_page=25`,
          {
            headers: { 'User-Agent': 'CodePulse-Client/3.2.0', Accept: 'application/vnd.github+json' },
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

  app.get('/api/github/repos/:owner/:repo/pulls/:prNumber/commits', async (request, reply) => {
    const { owner, repo, prNumber } = request.params as { owner: string; repo: string; prNumber: string };
    const q = request.query as { repoId?: string };
    const prNum = Number(prNumber);
    if (!Number.isInteger(prNum) || prNum <= 0) {
      return reply.code(400).send({ error: 'Invalid pull request number' });
    }
    const matchedRepo =
      (q.repoId ? db.getRepo(q.repoId) : null) ??
      db.listRepos().find((r) => r.githubOwner === owner && r.githubRepo === repo) ??
      null;
    const checkpoint = matchedRepo ? db.getPrReviewCheckpoint(matchedRepo.id, prNum) : null;

    const cacheKey = `gh_pr_commits:${owner}/${repo}#${prNum}`;
    let rawCommits = db.getApiCache<
      Array<{
        sha: string;
        message: string;
        authorLogin: string;
        authorDate: string;
        committerDate: string;
      }>
    >(cacheKey);

    if (!rawCommits) {
      const ghClient = await resolveRepoOctokit({ owner, repo });
      try {
        if (ghClient) {
          const res = await ghClient.octokit.pulls.listCommits({
            owner,
            repo,
            pull_number: prNum,
            per_page: 100
          });
          rawCommits = res.data.map((c) => ({
            sha: c.sha,
            message: (c.commit?.message || '').split(/\r?\n/)[0]?.trim() || c.sha.slice(0, 7),
            authorLogin: c.author?.login || c.commit?.author?.name || 'author',
            authorDate: c.commit?.author?.date || c.commit?.committer?.date || '',
            committerDate: c.commit?.committer?.date || c.commit?.author?.date || ''
          }));
        } else {
          const fetchFn = options.fetchImpl ?? globalThis.fetch;
          const res = await fetchFn(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNum}/commits?per_page=100`,
            {
              headers: { 'User-Agent': 'CodePulse-Client/3.3.2', Accept: 'application/vnd.github+json' },
              signal: AbortSignal.timeout(8000)
            }
          );
          if (!res.ok) {
            return { commits: [], checkpoint: null };
          }
          const data = (await res.json()) as Array<{
            sha: string;
            author?: { login?: string } | null;
            commit?: {
              message?: string;
              author?: { name?: string; date?: string } | null;
              committer?: { date?: string } | null;
            };
          }>;
          rawCommits = data.map((c) => ({
            sha: c.sha,
            message: (c.commit?.message || '').split(/\r?\n/)[0]?.trim() || c.sha.slice(0, 7),
            authorLogin: c.author?.login || c.commit?.author?.name || 'author',
            authorDate: c.commit?.author?.date || c.commit?.committer?.date || '',
            committerDate: c.commit?.committer?.date || c.commit?.author?.date || ''
          }));
        }
        db.setApiCache(cacheKey, rawCommits, 45_000);
      } catch (err) {
        return reply.code(502).send({ error: maskSecrets((err as Error).message) });
      }
    }

    // Strictly sort Newest -> Oldest by committer timestamp descending (tie-breaking by reverse topological index)
    const indexed = rawCommits.map((c, idx) => ({ ...c, origIndex: idx }));
    indexed.sort((a, b) => {
      const ta = Date.parse(a.committerDate || a.authorDate || '');
      const tb = Date.parse(b.committerDate || b.authorDate || '');
      if (Number.isFinite(ta) && Number.isFinite(tb) && tb !== ta) {
        return tb - ta;
      }
      return b.origIndex - a.origIndex;
    });

    const reviewedSet = new Set<string>(checkpoint?.reviewedCommits ?? []);
    if (checkpoint?.lastReviewedHeadSha) reviewedSet.add(checkpoint.lastReviewedHeadSha);

    const commits = indexed.map((c, idx) => ({
      sha: c.sha,
      shortSha: c.sha.slice(0, 7),
      message: c.message,
      authorLogin: c.authorLogin,
      authorDate: c.authorDate || c.committerDate,
      isLatest: idx === 0,
      isReviewedCheckpoint: reviewedSet.has(c.sha)
    }));

    let newCommitsCount: number | null = null;
    let rebasedSinceCheckpoint = false;
    if (checkpoint?.lastReviewedHeadSha) {
      const cpIdx = commits.findIndex((c) => c.sha === checkpoint.lastReviewedHeadSha);
      if (cpIdx >= 0) {
        newCommitsCount = cpIdx;
      } else {
        rebasedSinceCheckpoint = true;
      }
    }

    return {
      commits,
      checkpoint: checkpoint
        ? {
            lastReviewedHeadSha: checkpoint.lastReviewedHeadSha,
            shortSha: checkpoint.lastReviewedHeadSha.slice(0, 7),
            lastReviewedJobId: checkpoint.lastReviewedJobId,
            newCommitsCount,
            rebasedSinceCheckpoint,
            updatedAt: checkpoint.updatedAt
          }
        : null
    };
  });

  // --- Desktop Native Controls & In-App Auto-Updater ---
  const currentVersion = options.appVersion ?? '3.3.1';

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

  app.post('/api/app/update-cancel', async () => {
    if (options.desktopBridge?.cancelUpdateDownload) {
      return options.desktopBridge.cancelUpdateDownload();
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

    const aiClient = new ByokAiClient(
      resolveActiveAiConfig({
        privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false
      })
    );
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
    const aiCfg = resolveActiveAiConfig({
      privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false
    });
    const aiClient = new ByokAiClient(aiCfg);

    if (aiClient.isConfigured()) {
      const nodes = repo ? db.getAstNodesForRepo(repo.id) : [];
      const edges = repo ? db.getAstEdgesForRepo(repo.id) : [];
      const pinnedExtras: string[] = [];

      // Resolve @-mentions (@graph, @trends, @finding, @blast-radius, @symbol:<Name>, @cve:<ID>, @diff, @file:<path>) deterministically
      if (/@graph\b/i.test(msg) && nodes.length > 0) {
        pinnedExtras.push(renderRepoPageRankMap(nodes, edges, { maxFiles: 12, maxTokens: 900 }).mapText);
      }
      if (/@blast-radius\b/i.test(msg) && repo) {
        const diffFiles = repo.localPath
          ? await new GitAdapter(repo.localPath).getLocalUncommittedDiff().catch(() => [])
          : [];
        const targetFiles = diffFiles.length > 0 ? diffFiles.map((d) => d.newPath) : Array.from(new Set(nodes.slice(0, 5).map((n) => n.file)));
        if (targetFiles.length > 0) {
          const blast = new TreeSitterGraphIndexer(db).queryBlastRadius(repo.id, targetFiles);
          pinnedExtras.push(
            `Blast Radius (${targetFiles.slice(0, 6).join(', ')}): risk=${blast.riskScore}, directCallers=${blast.directCallers
              .slice(0, 10)
              .map((c) => `${c.file}:${c.line} (${c.name})`)
              .join(', ')}, impactedFiles=${blast.dependents.slice(0, 12).join(', ')}, affectedTests=${blast.affectedTests.slice(0, 8).join(', ')}`
          );
        }
      }
      const symbolMention = /@symbol:([A-Za-z0-9_.$:-]+)/i.exec(msg)?.[1];
      if (symbolMention && nodes.length > 0) {
        const hierarchy = getSymbolCallHierarchy(nodes, edges, symbolMention);
        pinnedExtras.push(
          `Symbol Call Hierarchy (@symbol:${symbolMention}):\nDefinitions: ${hierarchy.definitions
            .slice(0, 5)
            .map((d) => `${d.file}:${d.lineStart}-${d.lineEnd} (${d.kind})`)
            .join(', ')}\nCallers: ${hierarchy.callers
            .slice(0, 10)
            .map((c) => `${c.callerFile}:${c.line} (${c.callerName})`)
            .join(', ')}\nCallees: ${hierarchy.callees.slice(0, 10).map((c) => c.targetName).join(', ')}`
        );
      }
      const cveMention = /@cve:(CVE-\d{4}-\d{4,}|GHSA-[A-Za-z0-9-]+)/i.exec(msg)?.[1];
      if (cveMention) {
        const airGap = db.getSetting<boolean>('network.airGapMode', false) === true;
        const cveRec = await fetchOfficialCveRecord(cveMention, { db, airGapMode: airGap }).catch(() => null);
        if (cveRec) {
          pinnedExtras.push(`Threat Intel (@cve:${cveMention}): ${JSON.stringify(cveRec).slice(0, 1400)}`);
        }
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
          const safeAbs = safeResolveInside(repo.localPath, fileMention);
          const rawF = await fs.readFile(safeAbs, 'utf8');
          pinnedExtras.push(`Pinned File ${fileMention}:\n${maskSecrets(rawF.slice(0, 2400))}`);
        } catch {
          // skip unreadable or outside-root file
        }
      }

      if (repo) {
        const qVec = computeDeterministicEmbedding(msg);
        const semHits = db.searchSimilarCodeChunks(repo.id, qVec, 6).filter((h) => h.similarity >= 0.15);
        if (semHits.length > 0) {
          pinnedExtras.push(
            `Semantic Code Matches (${semHits[0]?.backend}):\n${semHits
              .map((h) => `- ${h.file}:${h.lineStart} (${h.symbol || 'symbol'}, sim=${h.similarity}): ${h.preview}`)
              .join('\n')}`
          );
        }
        const brainHits = new ProjectBrain(db).queryModuleBrain({ repoId: repo.id, query: msg, limit: 4 }).entries;
        if (brainHits.length > 0) {
          pinnedExtras.push(
            `Project Brain Memory:\n${brainHits.map((b) => `- [${b.kind}] ${b.title}: ${b.body.slice(0, 180)}`).join('\n')}`
          );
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
      toolsCount: 44,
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
      process.env.GITHUB_APP_ID = creds.appId;
      process.env.GITHUB_WEBHOOK_SECRET = creds.webhookSecret;
      process.env.GITHUB_APP_PRIVATE_KEY = creds.privateKey;
      if (creds.slug) {
        process.env.GITHUB_APP_SLUG = creds.slug;
        db.setSetting('github.appSlug', creds.slug);
      }
      if (options.secretVault) {
        await persistSecretsRecord({
          GITHUB_APP_ID: creds.appId,
          GITHUB_WEBHOOK_SECRET: creds.webhookSecret,
          GITHUB_APP_PRIVATE_KEY: creds.privateKey.replace(/\r?\n/g, '\\n'),
          ...(creds.slug ? { GITHUB_APP_SLUG: creds.slug } : {})
        }).catch(() => undefined);
      } else {
        await persistGitHubAppCredentialsToEnv(envPath, creds);
      }
      void refreshPoller().catch(() => undefined);
      const maskedId = `${creds.appId}`;
      const appSlug = creds.slug || 'codepulsebot';
      const installUrl = `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new`;
      return reply.type('text/html; charset=utf-8').send(`<!DOCTYPE html>
<html lang="en"><body style="background:#0b0f17;color:#e6edf7;font-family:system-ui,sans-serif;padding:40px;line-height:1.55;">
  <h2>CodePulse GitHub App Connected</h2>
  <p>App ID: <code>${maskedId}</code>${creds.slug ? ` (<code>${creds.slug}[bot]</code>)` : ''}</p>
  <p>Credentials are hydrated in memory and saved securely to local storage/<code>.env</code> (masked in UI, never committed).</p>
  <p style="margin:18px 0;">
    <a href="${installUrl}" target="_blank" rel="noreferrer" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#2563eb;color:#ffffff;font-weight:600;text-decoration:none;">Install ${appSlug}[bot] on Your Repositories &rarr;</a>
  </p>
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
      if (isServerClosing()) return;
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

  // --- Universal Multi-Forge Registry, Auth Tester, PR Publisher & Webhooks ---
  const buildForgeConfigForProvider = (providerId: GitForgeId, overrides?: Partial<GitForgeConfig>): GitForgeConfig => {
    const tokenByProvider: Record<GitForgeId, string> = {
      github: process.env.GITHUB_TOKEN || '',
      gitlab: process.env.GITLAB_TOKEN || '',
      bitbucket: process.env.BITBUCKET_TOKEN || '',
      'azure-devops': process.env.AZURE_DEVOPS_TOKEN || '',
      gitea: process.env.GITEA_TOKEN || '',
      'generic-git': ''
    };
    const baseUrlByProvider: Record<GitForgeId, string | undefined> = {
      github: undefined,
      gitlab: process.env.GITLAB_BASE_URL || db.getSetting<string>('gitHosting.gitlabBaseUrl') || 'https://gitlab.com',
      bitbucket: process.env.BITBUCKET_BASE_URL || db.getSetting<string>('gitHosting.bitbucketBaseUrl') || 'https://api.bitbucket.org/2.0',
      'azure-devops': process.env.AZURE_DEVOPS_BASE_URL || db.getSetting<string>('gitHosting.azureDevOpsBaseUrl') || 'https://dev.azure.com',
      gitea: process.env.GITEA_BASE_URL || db.getSetting<string>('gitHosting.giteaBaseUrl') || 'https://codeberg.org',
      'generic-git': undefined
    };
    return {
      provider: providerId,
      token: overrides?.token ?? tokenByProvider[providerId] ?? '',
      username: overrides?.username ?? (providerId === 'bitbucket' ? process.env.BITBUCKET_USERNAME : undefined),
      baseUrl: overrides?.baseUrl ?? baseUrlByProvider[providerId],
      organization: overrides?.organization,
      project: overrides?.project,
      fetchImpl: options.fetchImpl
    };
  };

  app.get('/api/forges', async () => {
    const forges = listSupportedForges().map((entry) => {
      const cfg = buildForgeConfigForProvider(entry.id);
      return {
        id: entry.id,
        displayName: entry.displayName,
        connected: entry.id === 'generic-git' ? true : Boolean(cfg.token),
        maskedToken: maskSecretTail(cfg.token),
        baseUrl: cfg.baseUrl ?? '',
        username: cfg.username ?? '',
        guide: FORGE_SETUP_GUIDES[entry.id]
      };
    });
    return { forges, guides: FORGE_SETUP_GUIDES };
  });

  app.post('/api/forges/test', async (request, reply) => {
    const body = (request.body ?? {}) as {
      forge?: GitForgeId;
      token?: string;
      baseUrl?: string;
      username?: string;
      organization?: string;
    };
    const forgeId = (body.forge || 'github') as GitForgeId;
    try {
      const adapter = getForgeProvider(forgeId);
      const cfg = buildForgeConfigForProvider(forgeId, {
        token: body.token,
        baseUrl: body.baseUrl,
        username: body.username,
        organization: body.organization
      });
      const identity = await adapter.verifyConnection(cfg);
      return { ok: true, identity };
    } catch (err) {
      return reply.code(400).send({ ok: false, error: maskSecrets((err as Error).message) });
    }
  });

  app.get('/api/forges/:provider/repos', async (request, reply) => {
    const { provider } = request.params as { provider: GitForgeId };
    try {
      const adapter = getForgeProvider(provider);
      const cfg = buildForgeConfigForProvider(provider);
      if (provider !== 'generic-git' && !cfg.token) {
        return reply.code(400).send({ error: `${provider} token is not configured in Settings -> Git Forges.` });
      }
      const repos = await adapter.listRepositories(cfg);
      return { provider, repos };
    } catch (err) {
      return reply.code(502).send({ error: maskSecrets((err as Error).message) });
    }
  });

  app.post('/api/forges/post-review', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; jobId?: string; prNumber?: number; headSha?: string };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo || !repo.githubOwner || !repo.githubRepo) {
      return reply.code(404).send({ error: 'Connected forge repository not found.' });
    }
    const prNumber = Number(body.prNumber || 0);
    if (!Number.isInteger(prNumber) || prNumber <= 0) {
      return reply.code(400).send({ error: 'Valid prNumber / MR number is required.' });
    }
    const job = body.jobId
      ? db.getJob(body.jobId)
      : db.listJobs(50).find((j) => j.repoId === repo.id && j.status === 'completed') ?? null;
    if (!job?.resultJson) {
      return reply.code(404).send({ error: 'No completed scan output found to publish.' });
    }
    const forgeId: GitForgeId =
      repo.sourceType === 'gitlab' ||
      repo.sourceType === 'bitbucket' ||
      repo.sourceType === 'azure-devops' ||
      repo.sourceType === 'gitea' ||
      repo.sourceType === 'generic-git'
        ? repo.sourceType
        : 'github';
    const cfg = buildForgeConfigForProvider(forgeId);
    if (forgeId !== 'generic-git' && !cfg.token) {
      return reply.code(400).send({ error: `${forgeId} token not configured in Settings.` });
    }

    const poller = new UniversalForgePoller(db, () => undefined);
    const findings = job.resultJson.findings.map((f) => ({
      file: f.file,
      line: f.line_start || 1,
      severity: f.severity,
      title: f.title,
      body: f.body,
      recommendation: f.recommendation,
      patchSuggestion: f.patch_suggestion
    }));
    const receipt = `### CodePulse Guarantee Receipt\n- **Status:** ${job.resultJson.verdict.toUpperCase()} (${job.resultJson.findings.length} finding(s))\n- **Summary:** ${job.resultJson.summary}\n`;
    const gateStatus = {
      state: (job.resultJson.merge_gate.passed ? 'success' : 'failure') as 'success' | 'failure',
      context: 'CodePulse Review Gate',
      description: `${job.resultJson.merge_gate.blockers_count} blocker(s), ${job.resultJson.merge_gate.high_count} high`
    };
    const published = await poller.publishReviewAndGate(
      cfg,
      { owner: repo.githubOwner, repo: repo.githubRepo, fullName: repo.name },
      prNumber,
      body.headSha || repo.lastIndexedSha || '',
      findings,
      receipt,
      gateStatus
    );
    return { ok: true, forge: forgeId, ...published };
  });

  app.post('/api/forges/contribute-pr', async (request, reply) => {
    const body = (request.body ?? {}) as {
      provider?: GitForgeId;
      owner?: string;
      repo?: string;
      project?: string;
      title?: string;
      description?: string;
      commitMessage?: string;
      filePath?: string;
      updatedContent?: string;
      sourceBranch?: string;
      targetBranch?: string;
    };
    const forgeId = (body.provider || 'github') as GitForgeId;
    if (!body.owner || !body.repo || !body.sourceBranch || !body.title || !body.filePath || body.updatedContent === undefined) {
      return reply.code(400).send({ error: 'provider, owner, repo, sourceBranch, title, filePath, and updatedContent are required.' });
    }
    try {
      const adapter = getForgeProvider(forgeId);
      const cfg = buildForgeConfigForProvider(forgeId);
      if (forgeId !== 'generic-git' && !cfg.token) {
        return reply.code(400).send({ error: `${forgeId} token is not configured in Settings.` });
      }
      const res = await adapter.createAutoFixPullRequest(
        cfg,
        { owner: body.owner, repo: body.repo, project: body.project },
        {
          title: body.title,
          description: body.description || 'Automated fix verified by CodePulse.',
          commitMessage: body.commitMessage || body.title,
          filePath: body.filePath,
          updatedContent: body.updatedContent,
          sourceBranch: body.sourceBranch,
          targetBranch: body.targetBranch || 'main'
        }
      );
      return { ok: true, forge: forgeId, ...res };
    } catch (err) {
      return reply.code(502).send({ error: maskSecrets((err as Error).message) });
    }
  });

  app.post('/api/webhooks/forge/:provider', async (request, reply) => {
    const { provider } = request.params as { provider: GitForgeId };
    const secretMap: Record<GitForgeId, string | undefined> = {
      github: process.env.GITHUB_WEBHOOK_SECRET,
      gitlab: process.env.GITLAB_WEBHOOK_SECRET,
      bitbucket: process.env.BITBUCKET_WEBHOOK_SECRET,
      'azure-devops': process.env.AZURE_DEVOPS_WEBHOOK_SECRET,
      gitea: process.env.GITEA_WEBHOOK_SECRET,
      'generic-git': undefined
    };
    const secret = secretMap[provider];
    if (!secret) {
      return reply.code(400).send({ error: `${provider} webhook secret not configured.` });
    }
    const rawPayload = (request as { rawBody?: string }).rawBody ?? JSON.stringify(request.body ?? {});
    const headers: Record<string, string | string[] | undefined> = {};
    for (const [k, v] of Object.entries(request.headers)) {
      headers[k.toLowerCase()] = v;
    }

    const adapter = getForgeProvider(provider);
    if (!adapter.verifyWebhookSignature(headers, rawPayload, secret)) {
      return reply.code(401).send({ error: `Invalid ${provider} webhook signature.` });
    }
    const event = adapter.parseWebhookEvent(headers, rawPayload);
    if (event && event.prNumber && !isServerClosing()) {
      trackBackgroundTask(
        handlePrEventTrigger(
          {
            type: 'pull_request',
            provider,
            owner: event.owner,
            repo: event.repo,
            prNumber: event.prNumber,
            headSha: event.headSha || '',
            baseRef: event.baseRef || 'main',
            headRef: event.headRef || 'HEAD',
            prTitle: `${event.repoFullName} #${event.prNumber}`
          },
          { source: 'webhook' }
        ).catch(() => undefined)
      );
    }
    return { ok: true, provider, parsed: Boolean(event), eventType: event?.eventType ?? null };
  });
}
