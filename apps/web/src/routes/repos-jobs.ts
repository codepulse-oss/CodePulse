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
  computeScanDiff,
  computeWeightedPageRank,
  createPreFixSnapshot,
  detectArchitectureLayerViolations,
  estimateScanBudget,
  estimateScanPreFlight,
  explainFindingLikeImNew,
  fetchOfficialCveRecord,
  generateComplianceEvidenceZip,
  generateExcelAuditWorkbook,
  generateProjectDocs,
  generateProjectSbom,
  generateScorecardPng,
  generateSeoGeoAssetsForRepo,
  generateSmartContextPack,
  generateUnitTestsForTarget,
  getRepoHookStatus,
  getSymbolCallHierarchy,
  installGitHooks,
  isInsideFsDir,
  isProtectedBranchName,
  isSameFsPath,
  loadAstGrepRules,
  loadCachedProjectDocs,
  loadCodePulseRepoConfig,
  loadFeedbackMemory,
  loadSavedBatchAutoFix,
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
  runBatchPrAutoFix,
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
  formatGitHubAuthErrorGuidance,
  getForgeProvider,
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
  commitAndPushBatchPrFix,
  renderGitHubManifestRedirectHtml,
  resolveGitHubAuth,
  startGitHubDeviceFlow,
  submitHumanReviewedPrFeedback,
  verifyGitHubWebhookSignature,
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
import { safeResolveInside } from '@codepulse-oss/core';

import { AI_PROVIDER_KEY_ENV, maskSecretTail, type WebServerContext } from './context.js';

export function registerReposAndJobsRoutes(app: FastifyInstance, ctx: WebServerContext): void {
  const {
    db,
    queue,
    options,
    appVer,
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

  // 1-Click Import Public Repo / PR URL (GitHub, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo, Generic Git)
  app.post('/api/repos/import-url', async (request, reply) => {
    const body = (request.body ?? {}) as { url?: string; defaultBranch?: string };
    if (!body.url?.trim()) {
      return reply.code(400).send({ error: 'Public repository or PR URL is required.' });
    }

    const gitLabBaseUrl = db.getSetting<string>('provider.gitlab.baseUrl') ?? db.getSetting<string>('gitHosting.gitlabBaseUrl') ?? process.env.GITLAB_BASE_URL;
    const giteaBaseUrl = db.getSetting<string>('gitHosting.giteaBaseUrl') ?? process.env.GITEA_BASE_URL;
    const azureBaseUrl = db.getSetting<string>('gitHosting.azureDevOpsBaseUrl') ?? process.env.AZURE_DEVOPS_BASE_URL;
    let parsed;
    try {
      parsed = parsePublicRepoInput(body.url, {
        gitLabBaseUrl: gitLabBaseUrl || undefined,
        giteaBaseUrl: giteaBaseUrl || undefined,
        azureBaseUrl: azureBaseUrl || undefined
      });
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }

    const ghClient =
      parsed.provider === 'github'
        ? await resolveRepoOctokit({ owner: parsed.owner, repo: parsed.repo }).catch(() => null)
        : null;
    const glToken = db.getSetting<string>('provider.gitlab.token') || process.env.GITLAB_TOKEN || '';
    const bbToken = db.getSetting<string>('provider.bitbucket.token') || process.env.BITBUCKET_TOKEN || '';
    const azToken = process.env.AZURE_DEVOPS_TOKEN || '';
    const gtToken = process.env.GITEA_TOKEN || '';
    const cloneToken =
      parsed.provider === 'gitlab'
        ? glToken || undefined
        : parsed.provider === 'bitbucket'
          ? bbToken || undefined
          : parsed.provider === 'azure-devops'
            ? azToken || undefined
            : parsed.provider === 'gitea'
              ? gtToken || undefined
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
          baseRef: prMetadata?.baseRef ?? defaultBranch,
          shallow: parsed.kind === 'repo'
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
    const existing = db.getRepo(id);
    if (!existing) return reply.code(404).send({ error: 'Repository not found' });

    ctx.stopRepoAutomation?.(id);
    await queue.cancelJobsForRepo(id, 600);

    const deleted = db.deleteRepo(id);
    if (!deleted) return reply.code(404).send({ error: 'Repository not found' });

    // Clean up managed remote cache folder strictly inside reposCacheRoot when no remaining repo uses it
    let removedCacheDir = false;
    if (existing.localPath && ctx.reposCacheRoot) {
      const cacheRootResolved = path.resolve(ctx.reposCacheRoot);
      const repoPathResolved = path.resolve(existing.localPath);
      const isInsideManagedCache =
        isInsideFsDir(cacheRootResolved, repoPathResolved) &&
        !isSameFsPath(cacheRootResolved, repoPathResolved);
      const stillReferenced = db
        .listRepos()
        .some((other) => other.localPath && isSameFsPath(other.localPath, repoPathResolved));
      if (isInsideManagedCache && !stillReferenced) {
        await fs.rm(repoPathResolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
        removedCacheDir = true;
      }
    }

    await refreshPoller().catch(() => undefined);
    return { ok: true, deleted: true, repoId: id, removedCacheDir };
  });

  // --- Jobs & Concurrent Queue ---
  app.get('/api/jobs', async () => {
    queue.reconcileOrphanJobs();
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
      auditDepth?: 'standard' | 'exhaustive_fortress';
      executeTests?: boolean;
      resumeCheckpoint?: boolean;
      baseRef?: string;
      headRef?: string;
      prNumber?: number;
      prScope?: 'auto_incremental' | 'full_pr' | 'single_commit';
      targetCommitSha?: string;
      directoryPath?: string;
      saveMarkdownOnce?: boolean;
      exportDir?: string;
      postToGithub?: boolean;
      profileId?: string;
      discoveryProfileId?: string;
      verifierProfileId?: string;
      autofixProfileId?: string;
    };
    let repo = body.repoId ? db.getRepo(body.repoId) : null;
    let repoPath: string | undefined;
    try {
      repoPath = resolveHttpWorkspacePath(body.repoPath, repo?.localPath);
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }

    const needsManagedCloneOrPrFetch = Boolean(
      repo?.githubOwner &&
      repo?.githubRepo &&
      !options.skipRemoteSync &&
      (!repoPath || (body.target === 'pr' && body.prNumber))
    );

    if (!repoPath && !needsManagedCloneOrPrFetch) {
      return reply.code(400).send({ error: 'Repository localPath or connected GitHub owner/repo is required to execute scan.' });
    }

    const effectiveTarget: ReviewTarget = body.target ?? 'local_uncommitted';
    const cachedRootResolved = path.resolve(reposCacheRoot);
    const usesManagedPrRefs = repoPath
      ? isInsideFsDir(cachedRootResolved, repoPath)
      : Boolean(repo?.githubOwner && repo?.githubRepo);
    const effectiveBase =
      effectiveTarget === 'pr' && usesManagedPrRefs && (body.baseRef ?? repo?.defaultBranch)
        ? `origin/${body.baseRef ?? repo?.defaultBranch}`
        : body.baseRef;
    const effectiveHead =
      effectiveTarget === 'pr' && usesManagedPrRefs && body.prNumber
        ? `origin/pr-${body.prNumber}`
        : body.headRef;

    const repoSnapshot = repo;
    const initialRepoPath = repoPath;
    const prepareRepo = needsManagedCloneOrPrFetch && repoSnapshot?.githubOwner && repoSnapshot?.githubRepo
      ? async ({
          signal,
          reportProgress
        }: {
          signal: AbortSignal;
          reportProgress: (progress: number, message: string) => void;
        }) => {
          const owner = repoSnapshot.githubOwner!;
          const ghRepoName = repoSnapshot.githubRepo!;
          const ghClient = await resolveRepoOctokit({ owner, repo: ghRepoName });
          const repoProvider: GitForgeId =
            repoSnapshot.sourceType === 'gitlab' ||
            repoSnapshot.sourceType === 'bitbucket' ||
            repoSnapshot.sourceType === 'azure-devops' ||
            repoSnapshot.sourceType === 'gitea' ||
            repoSnapshot.sourceType === 'generic-git'
              ? repoSnapshot.sourceType
              : 'github';

          const priorCp = body.prNumber ? db.getPrReviewCheckpoint(repoSnapshot.id, body.prNumber) : null;
          const requiredCommits = [body.targetCommitSha, priorCp?.lastReviewedHeadSha].filter(
            (s): s is string => Boolean(s && s.trim())
          );
          let clonedPath = initialRepoPath;
          try {
            clonedPath = await ensureManagedRepoClone({
              reposCacheRoot,
              provider: repoProvider,
              owner,
              repo: ghRepoName,
              cloneUrl: repoSnapshot.providerUrl ?? undefined,
              token: ghClient?.token,
              prNumber: body.prNumber,
              baseRef: body.baseRef ?? repoSnapshot.defaultBranch,
              requiredCommits,
              signal,
              onProgress: reportProgress
            });
          } catch (err) {
            if (!initialRepoPath || (err as Error)?.name === 'AbortError') throw err;
            clonedPath = initialRepoPath;
          }
          if (clonedPath && clonedPath !== repoSnapshot.localPath) {
            db.upsertRepo({
              id: repoSnapshot.id,
              name: repoSnapshot.name,
              localPath: clonedPath,
              githubOwner: owner,
              githubRepo: ghRepoName,
              defaultBranch: repoSnapshot.defaultBranch,
              authMode: repoSnapshot.authMode,
              sourceType: repoSnapshot.sourceType,
              isOwnedByUser: repoSnapshot.isOwnedByUser,
              providerUrl: repoSnapshot.providerUrl,
              autofixEnabled: repoSnapshot.autofixEnabled
            });
          }
          const isManaged = (() => {
            const rel = path.relative(cachedRootResolved, path.resolve(clonedPath));
            return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
          })();
          return {
            repoPath: clonedPath,
            baseRef:
              effectiveTarget === 'pr' && isManaged && (body.baseRef ?? repoSnapshot.defaultBranch)
                ? `origin/${body.baseRef ?? repoSnapshot.defaultBranch}`
                : body.baseRef,
            headRef:
              effectiveTarget === 'pr' && isManaged && body.prNumber
                ? `origin/pr-${body.prNumber}`
                : body.headRef
          };
        }
      : undefined;

    const job = queue.enqueueScan({
      repoId: repo?.id,
      ...(repoPath ? { repoPath } : {}),
      target: effectiveTarget,
      mode: body.mode ?? 'debate',
      auditDepth: body.auditDepth,
      executeTests: body.executeTests,
      resumeCheckpoint: body.resumeCheckpoint,
      baseRef: effectiveBase,
      headRef: effectiveHead,
      prNumber: body.prNumber,
      prScope: body.prScope,
      targetCommitSha: body.targetCommitSha,
      directoryPath: body.directoryPath,
      saveMarkdownOnce: body.saveMarkdownOnce,
      exportDir: body.exportDir,
      profileId: body.profileId,
      discoveryProfileId: body.discoveryProfileId,
      verifierProfileId: body.verifierProfileId,
      autofixProfileId: body.autofixProfileId,
      ...(prepareRepo ? { prepareRepo } : {})
    });

    const allowPrPublish = Boolean(
      body.postToGithub &&
      effectiveTarget === 'pr' &&
      body.prNumber &&
      repo?.githubOwner &&
      repo?.githubRepo &&
      repo?.sourceType !== 'local'
    );
    if (allowPrPublish && body.prNumber && repo?.githubOwner && repo?.githubRepo) {
      const ghClient = await resolveRepoOctokit({ owner: repo.githubOwner, repo: repo.githubRepo });
      if (ghClient) {
        const owner = repo.githubOwner;
        const repoName = repo.githubRepo;
        const prNumber = body.prNumber;
        const repoIdForPublish = repo.id;
        trackBackgroundTask(
          queue
            .waitForJob(job.id, 300_000)
            .then(async (done) => {
              if (!done.resultJson) return;
              const freshRepo = db.getRepo(repoIdForPublish);
              const targetPath = freshRepo?.localPath ?? repoPath ?? '';
              const pr = await ghClient.octokit.pulls.get({ owner, repo: repoName, pull_number: prNumber });
              const diffRes = await ghClient.octokit.pulls.get({
                owner,
                repo: repoName,
                pull_number: prNumber,
                mediaType: { format: 'diff' }
              });
              const repoCfg = targetPath
                ? await loadCodePulseRepoConfig(targetPath)
                : { attribution: undefined, prReview: undefined };
              const botBrokerUrl = db.getSetting<string>('github.botBrokerUrl', process.env.CODEPULSE_BOT_BROKER_URL || '') || undefined;
              const prPublishRes = await publishPrReview({
                octokit: ghClient.octokit,
                owner,
                repo: repoName,
                prNumber,
                commitSha: body.prScope === 'single_commit' && body.targetCommitSha ? body.targetCommitSha : pr.data.head.sha,
                output: done.resultJson,
                prDiffText: String(diffRes.data),
                attribution: repoCfg.attribution,
                maxInlineComments: repoCfg.prReview?.inlineLimit,
                authMode: ghClient.authMode,
                userToken: ghClient.token,
                botBrokerUrl,
                airGapMode: db.getSetting<boolean>('network.airGapMode', false) === true,
                fetchImpl: options.fetchImpl
              });
              const effScope = done.resultJson.pipelineMetrics?.prEffectiveScope;
              await babysitPrThreads({
                db,
                octokit: ghClient.octokit,
                repoId: repoIdForPublish,
                repoPath: targetPath || undefined,
                owner,
                repo: repoName,
                prNumber,
                headSha: pr.data.head.sha,
                latestReview: done.resultJson,
                prDiffText: String(diffRes.data),
                isIncrementalScope: effScope === 'incremental_delta' || effScope === 'single_commit'
              });
              broadcastWsPayload({
                type: 'pr_review_published',
                jobId: job.id,
                prNumber,
                postedInline: prPublishRes.postedInline,
                summaryCommentId: prPublishRes.summaryCommentId
              });
            })
            .catch((err) => {
              broadcastWsPayload({
                type: 'pr_review_publish_error',
                jobId: job.id,
                prNumber,
                error: formatGitHubAuthErrorGuidance(err, { owner, repo: repoName })
              });
            })
        );
      }
    }

    broadcastWsPayload({
      type: 'queue_update',
      jobId: job.id,
      activeJobs: queue.getActiveCount(),
      queuedJobs: queue.getPendingCount(),
      activeCount: queue.getActiveCount(),
      pendingCount: queue.getPendingCount(),
      concurrency: queue.concurrency
    });
    return { job };
  });

  app.post('/api/jobs/compare', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      repoPath?: string;
      target?: ReviewTarget;
      mode?: ReviewMode;
      auditDepth?: 'standard' | 'exhaustive_fortress';
      baseRef?: string;
      headRef?: string;
      prNumber?: number;
      prScope?: 'auto_incremental' | 'full_pr' | 'single_commit';
      targetCommitSha?: string;
      directoryPath?: string;
      enableExternalSast?: boolean;
      profileIds?: string[];
      verifierProfileId?: string;
    };
    const profileIds = Array.from(
      new Set((Array.isArray(body.profileIds) ? body.profileIds : []).map((x) => String(x || '').trim()).filter(Boolean))
    );
    if (profileIds.length < 2) {
      return reply.code(400).send({ error: 'Select at least 2 AI profiles in profileIds to run a parallel comparison.' });
    }

    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    let repoPath: string | undefined;
    try {
      repoPath = resolveHttpWorkspacePath(body.repoPath, repo?.localPath);
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }
    const needsManagedClone = Boolean(
      repo?.githubOwner &&
      repo?.githubRepo &&
      !options.skipRemoteSync &&
      (!repoPath || (body.target === 'pr' && body.prNumber))
    );
    if (!repoPath && !needsManagedClone) {
      return reply.code(400).send({ error: 'Repository localPath or GitHub owner/repo is required to dispatch parallel model comparison.' });
    }

    const cachedRootResolved = path.resolve(reposCacheRoot);
    let clonePromise: Promise<{ repoPath: string; baseRef?: string; headRef?: string }> | null = null;
    const makeSharedPrepareRepo =
      needsManagedClone && repo?.githubOwner && repo?.githubRepo
        ? ({ signal, reportProgress }: { signal: AbortSignal; reportProgress: (progress: number, message: string) => void }) => {
            if (!clonePromise) {
              clonePromise = (async () => {
                const owner = repo.githubOwner!;
                const ghRepoName = repo.githubRepo!;
                const ghClient = await resolveRepoOctokit({ owner, repo: ghRepoName });
                const clonedPath = await ensureManagedRepoClone({
                  reposCacheRoot,
                  provider: 'github',
                  owner,
                  repo: ghRepoName,
                  cloneUrl: repo.providerUrl ?? undefined,
                  token: ghClient?.token,
                  prNumber: body.prNumber,
                  baseRef: body.baseRef ?? repo.defaultBranch,
                  signal,
                  onProgress: reportProgress
                });
                if (!isSameFsPath(clonedPath, repo.localPath)) {
                  db.upsertRepo({
                    id: repo.id,
                    name: repo.name,
                    localPath: clonedPath,
                    githubOwner: owner,
                    githubRepo: ghRepoName,
                    defaultBranch: repo.defaultBranch,
                    authMode: repo.authMode,
                    sourceType: repo.sourceType,
                    isOwnedByUser: repo.isOwnedByUser,
                    providerUrl: repo.providerUrl,
                    autofixEnabled: repo.autofixEnabled
                  });
                }
                const isManaged = (() => {
            const rel = path.relative(cachedRootResolved, path.resolve(clonedPath));
            return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
          })();
                return {
                  repoPath: clonedPath,
                  baseRef:
                    body.target === 'pr' && isManaged && (body.baseRef ?? repo.defaultBranch)
                      ? `origin/${body.baseRef ?? repo.defaultBranch}`
                      : body.baseRef,
                  headRef:
                    body.target === 'pr' && isManaged && body.prNumber
                      ? `origin/pr-${body.prNumber}`
                      : body.headRef
                };
              })();
            }
            return clonePromise;
          }
        : undefined;

    const compareGroupId = `cmp-${Date.now().toString(36)}`;
    const jobs = profileIds.map((pid) =>
      queue.enqueueScan({
        repoId: repo?.id,
        ...(repoPath ? { repoPath } : {}),
        target: body.target ?? 'local_uncommitted',
        mode: body.mode ?? 'debate',
        auditDepth: body.auditDepth,
        baseRef: body.baseRef,
        headRef: body.headRef,
        prNumber: body.prNumber,
        prScope: body.prScope,
        targetCommitSha: body.targetCommitSha,
        directoryPath: body.directoryPath,
        enableExternalSast: body.enableExternalSast,
        profileId: pid,
        discoveryProfileId: pid,
        ...(body.verifierProfileId ? { verifierProfileId: body.verifierProfileId } : {}),
        ...(makeSharedPrepareRepo ? { prepareRepo: makeSharedPrepareRepo } : {})
      })
    );

    broadcastWsPayload({
      type: 'queue_update',
      compareGroupId,
      activeJobs: queue.getActiveCount(),
      queuedJobs: queue.getPendingCount(),
      activeCount: queue.getActiveCount(),
      pendingCount: queue.getPendingCount(),
      concurrency: queue.concurrency
    });
    return { compareGroupId, jobs };
  });

  app.get('/api/jobs/diff', async (request, reply) => {
    const q = request.query as { baseJobId?: string; targetJobId?: string };
    if (!q.baseJobId || !q.targetJobId) {
      return reply.code(400).send({ error: 'baseJobId and targetJobId are required' });
    }
    const baseJob = db.getJob(q.baseJobId);
    const targetJob = db.getJob(q.targetJobId);
    if (!baseJob?.resultJson || !targetJob?.resultJson) {
      return reply.code(404).send({ error: 'Both baseline and target completed scan jobs are required for diffing' });
    }
    return {
      baseJobId: baseJob.id,
      targetJobId: targetJob.id,
      diff: computeScanDiff(baseJob.resultJson, targetJob.resultJson)
    };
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
      auditDepth?: 'standard' | 'exhaustive_fortress';
      profileId?: string;
      discoveryProfileId?: string;
      verifierProfileId?: string;
      baseRef?: string;
      headRef?: string;
      model?: string;
    };
    const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
    const routing = db.getSetting<{ discoveryProfileId?: string; verifierProfileId?: string }>('ai.stageRouting', {}) ?? {};
    const activeProfileId = db.getSetting<string>('ai.activeProfileId', '');
    const discoveryPid = body.discoveryProfileId || body.profileId || routing.discoveryProfileId || activeProfileId;
    const verifierPid = body.verifierProfileId || routing.verifierProfileId || undefined;
    const discoveryProf = discoveryPid ? profiles.find((p) => p.id === discoveryPid) : undefined;
    const verifierProf = verifierPid ? profiles.find((p) => p.id === verifierPid) : undefined;
    const aiCfg = resolveActiveAiConfig(discoveryPid ? { profileId: discoveryPid } : undefined);

    const effectiveProvider = discoveryProf?.provider ?? aiCfg.provider;
    const effectiveModel = body.model ?? discoveryProf?.model ?? aiCfg.model;
    const effectiveFastModel = discoveryProf?.fastModel ?? aiCfg.fastModel;
    const auditDepth = body.auditDepth === 'exhaustive_fortress' ? 'exhaustive_fortress' : 'standard';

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
        auditDepth,
        provider: effectiveProvider,
        model: effectiveModel,
        fastModel: effectiveFastModel,
        verifierProvider: verifierProf?.provider,
        verifierModel: verifierProf?.model
      });
      return {
        parsed,
        estimate: { fileCount: estFiles, addedLines: parsed.kind === 'pr' ? 180 : 1200, truncated: false, ...budget },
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
    if (!repoPath && repo?.githubOwner && repo?.githubRepo) {
      const mode: ReviewMode = body.mode ?? (body.target === 'pr' ? 'debate' : 'comprehensive');
      const estFiles = body.target === 'pr' ? 12 : 48;
      const budget = estimateScanBudget({
        filesCount: estFiles,
        totalBytes: estFiles * 3400,
        mode,
        auditDepth,
        provider: effectiveProvider,
        model: effectiveModel,
        fastModel: effectiveFastModel,
        verifierProvider: verifierProf?.provider,
        verifierModel: verifierProf?.model
      });
      return {
        remoteOnly: true,
        estimate: { fileCount: estFiles, addedLines: body.target === 'pr' ? 180 : 1200, truncated: false, ...budget },
        budget
      };
    }
    if (!repoPath) return reply.code(400).send({ error: 'repoId, repoPath, or url required for pre-flight estimate' });
    const estimate = await estimateScanPreFlight({
      db,
      repoId: repo?.id ?? 'preview',
      repoPath,
      target: body.target ?? 'local_uncommitted',
      baseRef: body.baseRef,
      headRef: body.headRef,
      model: effectiveModel
    });
    const budget = estimateScanBudget({
      filesCount: estimate.fileCount,
      totalBytes: Math.max(0, estimate.rawBytes),
      mode: body.mode ?? 'debate',
      auditDepth,
      provider: effectiveProvider,
      model: effectiveModel,
      fastModel: effectiveFastModel,
      verifierProvider: verifierProf?.provider,
      verifierModel: verifierProf?.model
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

    let unsub: () => void = () => {};
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unsub();
    };
    const writeSse = (payload: unknown) => {
      if (reply.raw.writableEnded || reply.raw.destroyed) {
        cleanup();
        return;
      }
      try {
        reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        cleanup();
      }
    };

    writeSse({ type: 'snapshot', jobId: id, job });
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      reply.raw.end();
      return reply;
    }

    unsub = queue.subscribe((ev) => {
      if (ev.jobId !== id) return;
      writeSse(ev);
      if (ev.type === 'job_completed' || ev.type === 'job_failed' || ev.type === 'job_cancelled') {
        cleanup();
        if (!reply.raw.writableEnded) reply.raw.end();
      }
    });

    request.raw.on('close', cleanup);
    request.raw.on('error', cleanup);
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

  app.get('/api/jobs/:id/scorecard.png', async (request, reply) => {
    const { id } = request.params as { id: string };
    const q = request.query as { lang?: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const open = job.resultJson.findings.filter(
      (f) => f.status !== 'dismissed' && f.status !== 'verified_fixed' && f.status !== 'suppressed'
    );
    const openCounts = {
      critical: open.filter((f) => f.severity === 'critical').length,
      high: open.filter((f) => f.severity === 'high').length,
      medium: open.filter((f) => f.severity === 'medium').length,
      low: open.filter((f) => f.severity === 'low').length
    };
    const pulseScore = computePulseScore(openCounts);
    const png = await generateScorecardPng({
      repoName: repo?.name ?? 'CodePulse Workspace',
      pulseScore,
      verdict: job.resultJson.verdict,
      openCounts,
      mode: job.mode,
      language: q.lang === 'ar' ? 'ar' : 'en'
    });
    return reply.type('image/png').send(png);
  });

  app.get('/api/jobs/:id/export.xlsx', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const sbomRes = repo?.localPath
      ? await generateProjectSbom({ repoPath: repo.localPath, repoName: repo.name, format: 'cyclonedx' }).catch(() => null)
      : null;
    const xlsxBuf = await generateExcelAuditWorkbook({
      repoName: repo?.name ?? 'workspace',
      jobId: job.id,
      mode: job.mode,
      output: job.resultJson,
      sbom: sbomRes ? { components: sbomRes.components, licenseConflicts: sbomRes.licenseConflicts } : null
    });
    const safeName = `${(repo?.name ?? 'codepulse').replace(/[^A-Za-z0-9._-]+/g, '-')}-findings.xlsx`;
    return reply
      .header('Content-Disposition', `attachment; filename="${safeName}"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(xlsxBuf);
  });

  app.get('/api/jobs/:id/compliance-pack.zip', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const repoName = repo?.name ?? 'workspace';
    const md = renderReviewMarkdown(job.resultJson, {
      repoName,
      branch: job.headRef ?? 'HEAD',
      prNumber: job.prNumber ?? undefined,
      mode: job.mode,
      target: job.target,
      createdAt: job.completedAt ?? job.createdAt
    });
    const sarifDoc = renderSarifReport(job.resultJson, {
      toolVersion: appVer,
      repoUri: repo?.githubOwner && repo?.githubRepo ? `https://github.com/${repo.githubOwner}/${repo.githubRepo}` : undefined
    });
    const sbomRes = repo?.localPath
      ? await generateProjectSbom({ repoPath: repo.localPath, repoName, format: 'cyclonedx' }).catch(() => null)
      : null;
    const excelBuffer = await generateExcelAuditWorkbook({
      repoName,
      jobId: job.id,
      mode: job.mode,
      output: job.resultJson,
      sbom: sbomRes ? { components: sbomRes.components, licenseConflicts: sbomRes.licenseConflicts } : null
    }).catch(() => undefined);
    const zipBuf = await generateComplianceEvidenceZip({
      repoName,
      markdownReport: md,
      sarifDoc,
      sbomJson: sbomRes?.serializedJson,
      sbomFormat: 'cyclonedx',
      excelBuffer
    });
    const safeName = `${repoName.replace(/[^A-Za-z0-9._-]+/g, '-')}-compliance-pack.zip`;
    return reply
      .header('Content-Disposition', `attachment; filename="${safeName}"`)
      .type('application/zip')
      .send(zipBuf);
  });

  app.post('/api/jobs/:id/export-md', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { exportDir?: string; filename?: string };
    const job = db.getJob(id);
    if (!job?.resultJson) return reply.code(404).send({ error: 'Completed job result not found' });
    const repo = db.getRepo(job.repoId);
    const rule = db.getOutputRuleForRepo(job.repoId);
    const baseWorkspace = repo?.localPath ?? process.cwd();
    const rawExportDir = body.exportDir ?? rule?.exportDir ?? process.env.CODEPULSE_EXPORT_ROOT ?? path.join(baseWorkspace, 'reports');
    let exportDir: string;
    try {
      const candidateAbs = path.isAbsolute(rawExportDir) ? rawExportDir : path.resolve(baseWorkspace, rawExportDir);
      exportDir = resolveHttpWorkspacePath(candidateAbs, repo?.localPath) ?? path.join(baseWorkspace, 'reports');
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }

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
      snippetStartLine?: number;
      snippetEndLine?: number;
      selectedHunkIndices?: number[];
    };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Repo has no localPath' });

    try {
      const snapshot = await createPreFixSnapshot(repo.localPath, finding.file).catch(() => null);
      const autofixRouting = db.getSetting<{ autofixProfileId?: string }>('ai.stageRouting', {}) ?? {};
      const aiClient = new ByokAiClient(
        resolveActiveAiConfig(autofixRouting.autofixProfileId ? { profileId: autofixRouting.autofixProfileId } : undefined)
      );
      const attempt = await runControlledAutoFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        findingId: id,
        optIn: body.optIn,
        aiClient,
        manualPatchedContent: body.manualPatchedContent,
        snippetStartLine: body.snippetStartLine,
        snippetEndLine: body.snippetEndLine,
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

  app.post('/api/prs/:prNumber/autofix-batch', async (request, reply) => {
    const { prNumber } = request.params as { prNumber: string };
    const prNum = Number(prNumber);
    if (!Number.isInteger(prNum) || prNum <= 0) {
      return reply.code(400).send({ error: 'Invalid pull request number' });
    }
    const body = (request.body ?? {}) as {
      repoId?: string;
      jobId?: string;
      findingIds?: string[];
      mode?: 'blockers' | 'selected';
      headRef?: string;
      optIn?: boolean;
      validationCommand?: string[];
    };
    const job = body.jobId ? db.getJob(body.jobId) : null;
    const repo = body.repoId ? db.getRepo(body.repoId) : job ? db.getRepo(job.repoId) : null;
    if (!repo?.localPath || !job) {
      return reply.code(400).send({ error: 'Valid repoId (with localPath) and jobId are required for batch PR auto-fix.' });
    }

    let headRef = (body.headRef ?? job.headRef ?? '').trim();
    let isForkReadOnly = false;
    if (repo.githubOwner && repo.githubRepo && !options.skipRemoteSync) {
      const ghClient = await resolveRepoOctokit({ owner: repo.githubOwner, repo: repo.githubRepo });
      if (ghClient) {
        try {
          const prRes = await ghClient.octokit.pulls.get({
            owner: repo.githubOwner,
            repo: repo.githubRepo,
            pull_number: prNum
          });
          if (!headRef || headRef.startsWith('origin/pr-')) {
            headRef = prRes.data.head.ref;
          }
          const isFork = Boolean(prRes.data.head.repo?.fork && prRes.data.head.repo.full_name !== prRes.data.base.repo.full_name);
          if (isFork && prRes.data.maintainer_can_modify === false) {
            isForkReadOnly = true;
          }
        } catch {
          // Proceed with local branch ref
        }
      }
    }

    if (headRef && isProtectedBranchName(headRef, repo.defaultBranch)) {
      return reply.code(400).send({
        error: `Refusing batch PR Auto-Fix on protected branch "${headRef}".`
      });
    }

    try {
      const aiClient = new ByokAiClient(resolveActiveAiConfig());
      const manifest = await runBatchPrAutoFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        jobId: job.id,
        findingIds: body.findingIds,
        mode: body.mode ?? (body.findingIds?.length ? 'selected' : 'blockers'),
        headRef: headRef || 'HEAD',
        defaultBranch: repo.defaultBranch,
        isForkReadOnly,
        optIn: body.optIn,
        validationCommand: body.validationCommand,
        aiClient
      });
      return {
        ok: true,
        ...manifest,
        defaultCommitMessage: `fix(codepulse): resolve ${manifest.totalFixed} verified blocker(s) in PR #${prNum}`
      };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/prs/:prNumber/commit-and-rescan', async (request, reply) => {
    const { prNumber } = request.params as { prNumber: string };
    const prNum = Number(prNumber);
    if (!Number.isInteger(prNum) || prNum <= 0) {
      return reply.code(400).send({ error: 'Invalid pull request number' });
    }
    const body = (request.body ?? {}) as {
      repoId?: string;
      batchId?: string;
      headRef?: string;
      commitMessage?: string;
      humanConfirmed?: boolean;
      autoRescan?: boolean;
      skipRemotePush?: boolean;
    };
    if (!body.humanConfirmed) {
      return reply.code(400).send({ error: 'Explicit humanConfirmed: true is required before committing & pushing to a PR branch.' });
    }
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !body.batchId) {
      return reply.code(400).send({ error: 'repoId and batchId are required.' });
    }

    let manifest;
    try {
      manifest = await loadSavedBatchAutoFix(repo.localPath, body.batchId);
    } catch (err) {
      return reply.code(404).send({ error: (err as Error).message });
    }

    let headRef = (body.headRef || manifest.headRef || '').trim();
    const ghClient =
      repo.githubOwner && repo.githubRepo
        ? await resolveRepoOctokit({ preferUserAuth: true, owner: repo.githubOwner, repo: repo.githubRepo })
        : null;
    if ((!headRef || headRef === 'HEAD' || /^pr-\d+$/i.test(headRef)) && ghClient && repo.githubOwner && repo.githubRepo) {
      try {
        const prRes = await ghClient.octokit.pulls.get({
          owner: repo.githubOwner,
          repo: repo.githubRepo,
          pull_number: prNum
        });
        headRef = prRes.data.head.ref;
      } catch {
        // Use local headRef
      }
    }

    if (!headRef || isProtectedBranchName(headRef, repo.defaultBranch)) {
      return reply.code(400).send({
        error: `Blocked atomic PR commit: refusing to commit or push to protected branch "${headRef || 'main'}".`
      });
    }

    const commitMessage =
      body.commitMessage?.trim() ||
      `fix(codepulse): resolve ${manifest.totalFixed} verified blocker(s) in PR #${prNum}`;

    const commitRes = await commitAndPushBatchPrFix({
      repoPath: repo.localPath,
      headRef,
      defaultBranch: repo.defaultBranch,
      modifiedFiles: manifest.modifiedFiles,
      commitMessage,
      humanConfirmed: true,
      token: ghClient?.token,
      skipRemotePush: Boolean(body.skipRemotePush ?? options.skipRemoteSync)
    });

    if (!commitRes.allowed || !commitRes.committed) {
      return reply.code(commitRes.allowed ? 500 : 400).send({ error: commitRes.reason, ...commitRes });
    }

    for (const fid of manifest.fixedFindingIds) {
      db.updateFindingStatus(fid, 'verified_fixed');
    }

    const resolved = await autoResolveRevalidatedThreads({
      db,
      octokit: ghClient?.octokit,
      repoId: repo.id,
      owner: repo.githubOwner ?? undefined,
      repo: repo.githubRepo ?? undefined,
      prNumber: prNum,
      verifiedFixedIds: manifest.fixedFindingIds
    });

    if (commitRes.prevHeadSha) {
      db.upsertPrReviewCheckpoint({
        repoId: repo.id,
        prNumber: prNum,
        baseRef: repo.defaultBranch || 'main',
        lastReviewedHeadSha: commitRes.prevHeadSha,
        lastReviewedJobId: manifest.jobId
      });
    }

    let rescanJobId: string | null = null;
    if (body.autoRescan !== false && commitRes.commitSha) {
      const prevJob = db.getJob(manifest.jobId);
      const rescanJob = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath,
        target: 'pr',
        mode: (prevJob?.mode as ReviewMode | undefined) ?? 'debate',
        prNumber: prNum,
        prScope: 'auto_incremental',
        baseRef: repo.defaultBranch || 'main',
        headRef: commitRes.commitSha
      });
      rescanJobId = rescanJob.id;
    }

    return {
      ok: true,
      ...commitRes,
      resolvedThreadIds: resolved.resolvedThreadIds,
      repliedCommentsCount: resolved.repliedCommentsCount,
      rescanJobId
    };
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
    const ghClient = await resolveRepoOctokit({ owner: repo.githubOwner, repo: repo.githubRepo });
    if (!ghClient) {
      return reply.code(401).send({ errorCode: 'GITHUB_AUTH_REQUIRED', error: 'Connect GitHub (Device Flow / PAT) to post feedback via your account, or use Copy Markdown Review.' });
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
      return reply.code(400).send({ error: formatGitHubAuthErrorGuidance(maskSecrets((err as Error).message), { owner: repo.githubOwner, repo: repo.githubRepo }) });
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
    const ghClient = await resolveRepoOctokit({ preferUserAuth: true, owner: repo.githubOwner, repo: repo.githubRepo });
    if (!ghClient) {
      return reply.code(401).send({ errorCode: 'GITHUB_AUTH_REQUIRED', error: 'Connect your GitHub account (Device Flow or PAT) to fork & open a Pull Request.' });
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
      return reply.code(400).send({ error: formatGitHubAuthErrorGuidance(maskSecrets((err as Error).message), { owner: repo.githubOwner, repo: repo.githubRepo }) });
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
}
