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
  applySearchReplaceBlocks,
  auditSupplyChainTrust,
  buildGuidedWalkthrough,
  buildStandaloneHtmlReport,
  computeHotspotMatrix,
  computePulseScore,
  computeWeightedPageRank,
  computeDeterministicEmbedding,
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
  ProjectBrain,
  analyzeBehavioralDiff,
  computeGraphDelta,
  detectPreEditAgentHooks,
  installPreEditAgentHooks,
  loadRepoConstitution,
  parseSearchReplaceBlocks,
  parseUnifiedDiff,
  preflightEditGuard,
  proveFindingAndFix,
  removePreEditAgentHooks,
  runPrePrFlightCheck,
  syncRepoConstitution,
  toggleConstitutionRule,
  verifyAgentPatch,
  type GuardrailHookPlatform,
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

import { AI_PROVIDER_KEY_ENV, maskSecretTail, type WebServerContext } from './context.js';

export function registerWorkspaceIntelligenceRoutes(app: FastifyInstance, ctx: WebServerContext): void {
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
    const scopes = memberRepos.map((r) => ({
      repoId: r.id,
      repoPath: r.localPath!,
      astNodes: db.getAstNodesForRepo(r.id)
    }));
    const radarFindings = await runCrossLayerDriftRadar(scopes);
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
    const gh = await resolveRepoOctokit({ owner, repo: repoName });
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
      baseRef?: string;
      headRef?: string;
    };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const aiClient = new ByokAiClient(resolveActiveAiConfig());
    const result = await revalidateFindings(db, {
      repoId: repo.id,
      repoPath: repo.localPath,
      target: body.target ?? 'local_uncommitted',
      baseScanId: body.baseScanId,
      findingIds: body.findingIds,
      baseRef: body.baseRef,
      headRef: body.headRef,
      aiClient
    });

    if (result.verifiedFixedIds.length > 0) {
      const baseJob = body.baseScanId ? db.getJob(body.baseScanId) : db.listJobs(10).find((j) => j.repoId === repo.id && j.prNumber);
      const prNumber = baseJob?.prNumber ?? undefined;
      let octokit: Octokit | undefined;
      if (prNumber && repo.githubOwner && repo.githubRepo) {
        const gh = await resolveRepoOctokit({ owner: repo.githubOwner, repo: repo.githubRepo }).catch(() => null);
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
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) return { docs: null, cached: false, remoteOnly: true };
    const cached =
      (await loadCachedProjectDocs(path.join(repo.localPath, '.codepulse', 'docs')).catch(() => null)) ??
      (await loadCachedProjectDocs(path.join(repo.localPath, 'docs')).catch(() => null));
    return { docs: cached, cached: Boolean(cached) };
  });

  app.post('/api/docs/generate', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId: string; outputDir?: string };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const aiClient = new ByokAiClient(resolveActiveAiConfig());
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
    const aiCfg = resolveActiveAiConfig({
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
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) {
      return { localOnly: true, available: false, isGitRepo: false, preCommitInstalled: false, prePushInstalled: false };
    }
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
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) {
      return {
        localOnly: true,
        exists: false,
        content: `privacy_firewall: true\narchitecture:\n  forbidCircular: true\n`
      };
    }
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
    const aiClient = new ByokAiClient(resolveActiveAiConfig());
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
    let targetAbs: string;
    try {
      targetAbs = safeResolveInside(repoRootAbs, finding.file);
    } catch {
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

    // Build unredacted local snippet + pre-resolved SEARCH/REPLACE preview for Monaco manual editing
    let snippetStartLine = start;
    let snippetEndLine = end;
    let monacoOriginalSnippet = currentLines.slice(start - 1, end).join('\n');
    let monacoModifiedSnippet = monacoOriginalSnippet;
    const rawPatch = finding.patch_suggestion ?? '';
    if (rawPatch) {
      const srBlocks = parseSearchReplaceBlocks(rawPatch);
      if (srBlocks.length > 0) {
        const windowApplied = applySearchReplaceBlocks(monacoOriginalSnippet, srBlocks);
        if (windowApplied.appliedCount > 0) {
          monacoModifiedSnippet = windowApplied.updatedContent;
        } else {
          const fullApplied = applySearchReplaceBlocks(currentLines.join('\n'), srBlocks);
          if (fullApplied.appliedCount > 0) {
            snippetStartLine = 1;
            snippetEndLine = currentLines.length;
            monacoOriginalSnippet = currentLines.join('\n');
            monacoModifiedSnippet = fullApplied.updatedContent;
          }
        }
      } else if (!rawPatch.startsWith('---') && !rawPatch.startsWith('@@')) {
        const relStart = Math.max(0, Math.max(1, finding.line_start) - start);
        const relEnd = Math.max(relStart + 1, Math.max(finding.line_start, finding.line_end) - start + 1);
        const winLines = currentLines.slice(start - 1, end);
        const repLines = rawPatch.split(/\r?\n/);
        monacoModifiedSnippet = [...winLines.slice(0, relStart), ...repLines, ...winLines.slice(relEnd)].join('\n');
      }
    }

    const normalizedUriPath = targetAbs.replace(/\\/g, '/');
    return {
      file: finding.file,
      absPath: targetAbs,
      vscodeUri: `vscode://file/${normalizedUriPath}:${finding.line_start}`,
      cursorUri: `cursor://file/${normalizedUriPath}:${finding.line_start}`,
      startLine: start,
      snippetStartLine,
      snippetEndLine,
      monacoOriginalSnippet,
      monacoModifiedSnippet,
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
    if (!repo) return reply.code(404).send({ error: 'Repo not found' });
    if (!repo.localPath) return { memory: { rules: [] }, remoteOnly: true };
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
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    const fmt = q.format === 'spdx' ? 'spdx' : 'cyclonedx';
    if (!repo.localPath) {
      return { format: fmt, componentCount: 0, components: [], licenseConflicts: [], remoteOnly: true };
    }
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
    const body = (request.body ?? {}) as {
      repoId?: string;
      siteUrl?: string;
      allowSearchBlockTraining?: boolean;
      saveRun?: boolean;
    };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const cfg = resolveActiveAiConfig();
    const aiClient = new ByokAiClient(cfg);
    const result = await scanSeoAndGeo({ repoPath: repo.localPath, aiClient: aiClient.isConfigured() ? aiClient : undefined });
    const assets = await generateSeoGeoAssetsForRepo(repo.localPath, body.siteUrl || 'https://example.com', {
      allowSearchBlockTraining: Boolean(body.allowSearchBlockTraining)
    });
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

  app.post('/api/seo-geo/write-assets', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      siteUrl?: string;
      allowSearchBlockTraining?: boolean;
      assetKinds?: Array<'robots' | 'sitemap' | 'nextSitemapTs' | 'llms' | 'llmsFull'>;
      files?: Array<{ relativePath: string; content: string }>;
      humanConfirmed?: boolean;
      allowOverwrite?: boolean;
    };
    if (body.humanConfirmed !== true) {
      return reply.code(400).send({
        errorCode: 'HUMAN_CONFIRMATION_REQUIRED',
        error: 'Explicit humanConfirmed: true is required before writing SEO/GEO assets to the repository.'
      });
    }
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });

    const ALLOWED_SEO_ASSET_PATH_RE =
      /^(?:(?:apps\/[A-Za-z0-9._-]+\/|packages\/[A-Za-z0-9._-]+\/|sites\/[A-Za-z0-9._-]+\/)?(?:public\/|src\/app\/|app\/)?)?(?:robots\.(?:txt|ts)|sitemap\.(?:xml|ts)|llms(?:-full)?\.txt)$/;

    let plannedFiles: Array<{ relativePath: string; content: string }> = [];
    if (Array.isArray(body.files) && body.files.length > 0) {
      plannedFiles = body.files.map((f) => ({
        relativePath: String(f.relativePath || '').replace(/\\/g, '/').replace(/^\/+/, ''),
        content: String(f.content ?? '')
      }));
    } else {
      const generated = await generateSeoGeoAssetsForRepo(repo.localPath, body.siteUrl || 'https://example.com', {
        allowSearchBlockTraining: Boolean(body.allowSearchBlockTraining)
      });
      const hasPublicDir = await fs
        .stat(path.join(repo.localPath, 'public'))
        .then((s) => s.isDirectory())
        .catch(() => false);
      const pubPrefix = hasPublicDir ? 'public/' : '';
      const kinds =
        Array.isArray(body.assetKinds) && body.assetKinds.length > 0
          ? body.assetKinds
          : (['robots', 'sitemap', 'llms', 'llmsFull'] as const);
      for (const k of kinds) {
        if (k === 'robots') plannedFiles.push({ relativePath: `${pubPrefix}robots.txt`, content: generated.robotsTxt });
        else if (k === 'sitemap') plannedFiles.push({ relativePath: `${pubPrefix}sitemap.xml`, content: generated.sitemapXml });
        else if (k === 'nextSitemapTs') plannedFiles.push({ relativePath: 'app/sitemap.ts', content: generated.nextSitemapTs });
        else if (k === 'llms') plannedFiles.push({ relativePath: `${pubPrefix}llms.txt`, content: generated.llmsTxt });
        else if (k === 'llmsFull') plannedFiles.push({ relativePath: `${pubPrefix}llms-full.txt`, content: generated.llmsFullTxt });
      }
    }

    if (plannedFiles.length === 0) {
      return reply.code(400).send({ error: 'No SEO/GEO assets selected to write.' });
    }

    const resolvedTargets: Array<{ relativePath: string; absPath: string; content: string; exists: boolean }> = [];
    for (const item of plannedFiles) {
      if (!ALLOWED_SEO_ASSET_PATH_RE.test(item.relativePath)) {
        return reply.code(403).send({
          error: `Disallowed SEO/GEO asset path "${item.relativePath}". Only robots.txt/ts, sitemap.xml/ts, llms.txt, and llms-full.txt are permitted.`
        });
      }
      let absPath: string;
      try {
        absPath = safeResolveInside(repo.localPath, item.relativePath);
      } catch (err) {
        return reply.code(403).send({ error: (err as Error).message });
      }
      const exists = await fs
        .stat(absPath)
        .then(() => true)
        .catch(() => false);
      resolvedTargets.push({ relativePath: item.relativePath, absPath, content: item.content, exists });
    }

    const conflicts = resolvedTargets.filter((t) => t.exists).map((t) => t.relativePath);
    if (conflicts.length > 0 && body.allowOverwrite !== true) {
      return reply.code(409).send({
        errorCode: 'OVERWRITE_CONFIRMATION_REQUIRED',
        error: `Existing file(s) detected (${conflicts.join(', ')}). Confirm overwrite to replace them.`,
        conflicts
      });
    }

    const writtenFiles: string[] = [];
    for (const t of resolvedTargets) {
      await fs.mkdir(path.dirname(t.absPath), { recursive: true });
      if (t.exists) {
        await createPreFixSnapshot(repo.localPath, t.relativePath).catch(() => null);
      }
      await writeFileAtomic(t.absPath, t.content, repo.localPath);
      writtenFiles.push(t.relativePath);
    }

    return { ok: true, writtenFiles, overwritten: conflicts };
  });

  app.post('/api/seo-geo/live', async (request, reply) => {
    const body = (request.body ?? {}) as {
      url?: string;
      repoId?: string;
      crawlSitemap?: boolean;
      runW3cValidator?: boolean;
      passiveDast?: boolean;
      saveRun?: boolean;
    };
    if (!body.url?.trim()) return reply.code(400).send({ error: 'url is required' });
    try {
      const airGapMode = db.getSetting<boolean>('network.airGapMode', false) === true;
      const res = await runLiveRuntimeAccessibilityAndSeoAudit({
        url: body.url.trim(),
        crawlSitemap: Boolean(body.crawlSitemap),
        runW3cValidator: Boolean(body.runW3cValidator),
        passiveDast: body.passiveDast !== false,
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
    const cfg = resolveActiveAiConfig();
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
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) return { patterns: [], raw: '', remoteOnly: true };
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
    const ghClient = await resolveRepoOctokit({ owner: repo.githubOwner, repo: repo.githubRepo }).catch(() => null);
    if (!ghClient) return reply.code(401).send({ errorCode: 'GITHUB_AUTH_REQUIRED', error: 'Connect GitHub first to diagnose CI checks.' });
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
          const findings = (run0?.results || []).map((r, idx) => {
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
            components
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

  // --- v3.3.1 Pillar 1-7 Routes (Constitution, Guardrail, Hooks, Red->Green Proof, Behavioral Diff, Graph Delta, Pre-PR, Brain) ---
  app.get('/api/constitution/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) {
      return { repoId, localOnly: true, configPath: '.codepulse/constitution.yml', constitution: { version: 1, compiledAt: '', sources: [], rules: [] } };
    }
    const constitution = await loadRepoConstitution(repo.localPath);
    return { repoId, configPath: '.codepulse/constitution.yml', constitution };
  });

  app.post('/api/constitution/:repoId/sync', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    const res = await syncRepoConstitution({ repoPath: repo.localPath });
    return { repoId, ...res };
  });

  app.post('/api/constitution/:repoId/toggle', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { ruleId?: string; enabled?: boolean };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    if (!body.ruleId) return reply.code(400).send({ error: 'ruleId is required' });
    const constitution = await toggleConstitutionRule(repo.localPath, body.ruleId, Boolean(body.enabled));
    return { repoId, constitution };
  });

  app.get('/api/guard/hooks/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) return { repoId, localOnly: true, hooks: [] };
    const hooks = await detectPreEditAgentHooks(repo.localPath);
    return { repoId, hooks };
  });

  app.post('/api/guard/hooks/:repoId/install', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { platforms?: GuardrailHookPlatform[] };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    const hooks = await installPreEditAgentHooks({ repoPath: repo.localPath, platforms: body.platforms });
    return { repoId, hooks };
  });

  app.post('/api/guard/hooks/:repoId/remove', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as { platforms?: GuardrailHookPlatform[] };
    const repo = db.getRepo(repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    const hooks = await removePreEditAgentHooks({ repoPath: repo.localPath, platforms: body.platforms });
    return { repoId, hooks };
  });

  app.post('/api/guard/preflight', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; targetFile?: string; symbolName?: string; intentSummary?: string };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !body.targetFile) return reply.code(400).send({ error: 'repoId and targetFile required' });
    return await preflightEditGuard({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      targetFile: body.targetFile,
      symbolName: body.symbolName,
      intentSummary: body.intentSummary
    });
  });

  app.post('/api/guard/verify', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; changedFiles?: string[] };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath || !Array.isArray(body.changedFiles)) return reply.code(400).send({ error: 'repoId and changedFiles required' });
    return await verifyAgentPatch({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      changedFiles: body.changedFiles
    });
  });

  app.post('/api/findings/:id/prove', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { customPatchByFile?: Record<string, string>; reproTestPath?: string; reproTestContent?: string; testCommand?: string[] };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Local repository path required for worktree proof' });
    try {
      const proof = await proveFindingAndFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        findingId: id,
        customPatchByFile: body.customPatchByFile,
        reproTestPath: body.reproTestPath,
        reproTestContent: body.reproTestContent,
        testCommand: body.testCommand
      });
      return proof;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/diff/behavioral', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; baseRef?: string; diffText?: string };
    if (body.diffText) {
      return analyzeBehavioralDiff(parseUnifiedDiff(body.diffText));
    }
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    const git = new GitAdapter(repo.localPath);
    const diffFiles = (await git.isGitRepo())
      ? body.baseRef
        ? await git.getBranchDiff(body.baseRef, 'HEAD').catch(() => [])
        : await git.getLocalUncommittedDiff().catch(() => [])
      : [];
    return analyzeBehavioralDiff(diffFiles);
  });

  app.post('/api/pre-pr', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId?: string; baseRef?: string; runSelectiveTests?: boolean };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Local repository not found' });
    return await runPrePrFlightCheck({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      baseRef: body.baseRef,
      runSelectiveTests: body.runSelectiveTests
    });
  });

  app.get('/api/graph/:repoId/delta', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!repo.localPath) {
      return { changedFiles: [], newEdges: [], brokenCallers: [], impactedUneditedFiles: [], deltaEdgesCount: 0, localOnly: true };
    }
    const git = new GitAdapter(repo.localPath);
    const diffFiles = (await git.isGitRepo()) ? await git.getLocalUncommittedDiff().catch(() => []) : [];
    const changedFiles = diffFiles.map((d) => d.newPath);
    const beforeNodes = db.getAstNodesForRepo(repoId);
    const beforeEdges = db.getAstEdgesForRepo(repoId);
    if (changedFiles.length > 0) {
      await new TreeSitterGraphIndexer(db).indexRepository(repoId, repo.localPath, changedFiles);
    }
    const afterNodes = db.getAstNodesForRepo(repoId);
    const afterEdges = db.getAstEdgesForRepo(repoId);
    return computeGraphDelta({ changedFiles, beforeNodes, beforeEdges, afterNodes, afterEdges });
  });

  app.get('/api/brain/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const q = request.query as { q?: string; module?: string; limit?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    const brain = new ProjectBrain(db);
    return brain.queryModuleBrain({
      repoId,
      query: q.q,
      modulePath: q.module,
      limit: q.limit ? Number(q.limit) : undefined
    });
  });

  app.post('/api/brain/:repoId', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const body = (request.body ?? {}) as {
      kind?: 'decision' | 'review_learning' | 'bug_history' | 'convention';
      modulePath?: string;
      title?: string;
      body?: string;
      tags?: string[];
      outcome?: 'accepted' | 'rejected' | 'fixed';
    };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    if (!body.title?.trim() || !body.body?.trim()) {
      return reply.code(400).send({ error: 'title and body are required' });
    }
    const brain = new ProjectBrain(db);
    const entry = brain.recordEntry({
      repoId,
      kind: body.kind ?? 'decision',
      modulePath: body.modulePath,
      title: body.title.trim(),
      body: body.body.trim(),
      tags: body.tags,
      outcome: body.outcome
    });
    return { entry };
  });

  app.get('/api/repos/:repoId/semantic-search', async (request, reply) => {
    const { repoId } = request.params as { repoId: string };
    const { q, limit } = request.query as { q?: string; limit?: string };
    const repo = db.getRepo(repoId);
    if (!repo) return reply.code(404).send({ error: 'Repository not found' });
    const query = String(q || '').trim();
    if (!query) return { results: [] };

    const safeLimit = Math.max(1, Math.min(20, Number(limit || 8) || 8));
    const qVec = computeDeterministicEmbedding(query);
    let results = db.searchSimilarCodeChunks(repoId, qVec, safeLimit);
    if (results.length === 0) {
      // Lazy-populate code chunk embeddings from cached AST symbols on first search
      const nodes = db.getAstNodesForRepo(repoId);
      for (const n of nodes.filter((x) => x.kind === 'function' || x.kind === 'method' || x.kind === 'class').slice(0, 180)) {
        db.upsertCodeChunkEmbedding({
          id: `${repoId}:${n.id}`,
          repoId,
          file: n.file,
          symbol: n.name,
          lineStart: n.lineStart,
          lineEnd: n.lineEnd,
          preview: n.signature || n.qualifiedName,
          embedding: computeDeterministicEmbedding(`${n.file} ${n.qualifiedName} ${n.signature || n.name}`)
        });
      }
      results = db.searchSimilarCodeChunks(repoId, qVec, safeLimit);
    }
    return { results };
  });

}
