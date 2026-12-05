import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  ByokAiClient,
  CodePulseDatabase,
  GitAdapter,
  TreeSitterGraphIndexer,
  generateProjectDocs,
  loadCodePulseRepoConfig,
  maskSecrets,
  renderReviewMarkdown,
  resolveAiConfigFromEnv,
  revalidateFindings,
  runControlledAutoFix,
  saveMarkdownReport,
  type AiProviderKind,
  type ReviewMode,
  type ReviewTarget
} from '@codepulse/core';
import {
  answerNaturalLanguagePrQuestion,
  babysitPrThreads,
  buildGitHubAppManifest,
  createOctokitClient,
  createWebhookRouter,
  exchangeGitHubAppManifestCode,
  persistGitHubAppCredentialsToEnv,
  publishPrReview,
  renderGitHubManifestRedirectHtml,
  resolveGitHubAuth,
  verifyGitHubWebhookSignature
} from '@codepulse/github';
import {
  JobQueueManager,
  detectInstalledPlatforms,
  installAgentBridges,
  type AgentPlatform
} from '@codepulse/mcp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  envPath?: string;
  authToken?: string;
  concurrency?: number;
  publicDir?: string;
  fetchImpl?: typeof fetch;
}

export interface CodePulseAppInstance {
  app: FastifyInstance;
  db: CodePulseDatabase;
  queue: JobQueueManager;
  url: string;
  close: () => Promise<void>;
}

export async function createCodePulseServer(options: ServerOptions = {}): Promise<CodePulseAppInstance> {
  const port = options.port ?? Number(process.env.CODEPULSE_PORT ?? 4310);
  const host = options.host ?? process.env.CODEPULSE_HOST ?? '127.0.0.1';
  const dbPath = options.dbPath ?? process.env.CODEPULSE_DB_PATH ?? path.join(process.cwd(), '.codepulse', 'codepulse.db');
  const envPath = options.envPath ?? path.join(process.cwd(), '.env');
  const authToken = options.authToken ?? (process.env.CODEPULSE_AUTH_TOKEN || undefined);
  const publicDir = options.publicDir ?? process.env.CODEPULSE_PUBLIC_DIR ?? path.resolve(__dirname, '../public');

  const db = new CodePulseDatabase(dbPath);
  const queue = new JobQueueManager(db, options.concurrency);
  const app = Fastify({ logger: false });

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

  // Optional API token guard for server/Docker deployments
  app.addHook('onRequest', async (request, reply) => {
    if (!authToken) return;
    if (!request.url.startsWith('/api/') || request.url === '/api/health' || request.url === '/api/webhooks/github') {
      return;
    }
    const header = request.headers.authorization ?? '';
    const token = header.replace(/^Bearer\s+/i, '').trim();
    if (token !== authToken) {
      return reply.code(401).send({ error: 'Unauthorized: invalid or missing CODEPULSE_AUTH_TOKEN' });
    }
  });

  // WebSocket live job stream
  const wsClients = new Set<{ send: (data: string) => void }>();
  queue.subscribe((ev) => {
    const payload = JSON.stringify(ev);
    for (const client of wsClients) {
      try {
        client.send(payload);
      } catch {
        wsClients.delete(client);
      }
    }
  });

  app.get('/ws', { websocket: true }, (socket) => {
    wsClients.add(socket);
    socket.on('close', () => wsClients.delete(socket));
  });

  // --- Health ---
  app.get('/api/health', async () => {
    const aiCfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      baseUrl: db.getSetting<string>('ai.baseUrl')
    });
    const aiClient = new ByokAiClient(aiCfg);
    return {
      ok: true,
      version: '1.0.0',
      platform: process.platform,
      node: process.version,
      concurrency: queue.concurrency,
      activeJobs: queue.getActiveCount(),
      pendingJobs: queue.getPendingCount(),
      aiProvider: aiCfg.provider,
      aiModel: aiCfg.model,
      aiConfigured: aiClient.isConfigured()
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
    return { repo };
  });

  // --- Jobs & Concurrent Queue ---
  app.get('/api/jobs', async () => {
    return {
      jobs: db.listJobs(60),
      activeCount: queue.getActiveCount(),
      pendingCount: queue.getPendingCount(),
      concurrency: queue.concurrency
    };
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
    };
    const repo = body.repoId ? db.getRepo(body.repoId) : null;
    const repoPath = body.repoPath ?? repo?.localPath;
    if (!repoPath) {
      return reply.code(400).send({ error: 'Repository localPath is required to execute scan.' });
    }
    const job = queue.enqueueScan({
      repoId: repo?.id,
      repoPath,
      target: body.target ?? 'local_uncommitted',
      mode: body.mode ?? 'debate',
      baseRef: body.baseRef,
      headRef: body.headRef,
      prNumber: body.prNumber,
      directoryPath: body.directoryPath,
      saveMarkdownOnce: body.saveMarkdownOnce,
      exportDir: body.exportDir
    });
    return { job };
  });

  app.get('/api/jobs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = db.getJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return { job };
  });

  app.post('/api/jobs/:id/cancel', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = queue.cancelJob(id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return { job };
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

  // --- Auto-Fix & Revalidate ---
  app.post('/api/findings/:id/autofix', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { optIn?: boolean };
    const finding = db.getFinding(id);
    if (!finding) return reply.code(404).send({ error: 'Finding not found' });
    const repo = db.getRepo(finding.repoId);
    if (!repo?.localPath) return reply.code(400).send({ error: 'Repo has no localPath' });

    try {
      const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
      const attempt = await runControlledAutoFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath,
        findingId: id,
        optIn: body.optIn,
        aiClient
      });
      return { attempt };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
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
    return result;
  });

  // --- Docs & AST Graph ---
  app.post('/api/docs/generate', async (request, reply) => {
    const body = (request.body ?? {}) as { repoId: string; outputDir?: string };
    const repo = db.getRepo(body.repoId);
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found' });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const docs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath: repo.localPath,
      repoName: repo.name,
      outputDir: body.outputDir,
      aiClient
    });
    return docs;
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

  app.get('/api/settings', async () => {
    const cfg = resolveAiConfigFromEnv({
      provider: db.getSetting<AiProviderKind>('ai.provider'),
      model: db.getSetting<string>('ai.model'),
      baseUrl: db.getSetting<string>('ai.baseUrl')
    });
    return {
      provider: cfg.provider,
      model: cfg.model,
      fastModel: cfg.fastModel ?? '',
      baseUrl: cfg.baseUrl ?? '',
      hasApiKey: Boolean(cfg.apiKey && cfg.apiKey.length > 0),
      maskedKey: cfg.apiKey ? `${cfg.apiKey.slice(0, 4)}...${cfg.apiKey.slice(-2)}` : '',
      autofixDefault: process.env.CODEPULSE_AUTOFIX_ENABLED === 'true'
    };
  });

  app.put('/api/settings', async (request) => {
    const body = (request.body ?? {}) as {
      provider?: AiProviderKind;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
    };
    if (body.provider) db.setSetting('ai.provider', body.provider);
    if (body.model) db.setSetting('ai.model', body.model);
    if (body.baseUrl !== undefined) db.setSetting('ai.baseUrl', body.baseUrl);
    if (body.apiKey) {
      // Hold in-memory for current process only; never persist raw secret keys into SQLite!
      process.env.CODEPULSE_AI_API_KEY = body.apiKey;
      process.env.CODEPULSE_AI_PROVIDER = body.provider ?? process.env.CODEPULSE_AI_PROVIDER ?? 'gemini';
    }
    return { ok: true };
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

    if (/(?:scan\s*main|افحص.*main|برانش\s*main|audit\s*main)/i.test(msg) && repo?.localPath) {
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

    if (/(?:revalidate|حلت|تم حل|تحقق.*تعديلات|verify fix)/i.test(msg) && repo?.localPath) {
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

    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const answer = await answerNaturalLanguagePrQuestion({
      question: maskSecrets(msg),
      astNodes: repo ? db.getAstNodesForRepo(repo.id) : [],
      aiClient
    });
    return { action: 'answered', reply: answer };
  });

  // --- Universal Agent Bridge ---
  app.get('/api/bridge/detect', async (request) => {
    const q = request.query as { workspacePath?: string };
    const platforms = await detectInstalledPlatforms(q.workspacePath ?? process.cwd());
    return { platforms };
  });

  app.post('/api/bridge/install', async (request) => {
    const body = (request.body ?? {}) as {
      platforms?: AgentPlatform[];
      workspacePath?: string;
      dryRun?: boolean;
      includeHooks?: boolean;
    };
    const results = await installAgentBridges(body);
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

    const webhooks = createWebhookRouter(secret, async (trigger) => {
      const matchingRepo = db
        .listRepos()
        .find((r) => r.githubOwner === trigger.owner && r.githubRepo === trigger.repo);

      const cmd = trigger.command?.command;
      const mode: ReviewMode =
        cmd === 'adversarial'
          ? 'adversarial'
          : cmd === 'security'
            ? 'security'
            : cmd === 'deep-review' || cmd === 'debate'
              ? 'debate'
              : 'debate';

      if (matchingRepo?.localPath) {
        const job = queue.enqueueScan({
          repoId: matchingRepo.id,
          repoPath: matchingRepo.localPath,
          target: cmd === 'scan-main' ? 'main_full' : 'branch_diff',
          mode,
          baseRef: trigger.baseRef,
          headRef: trigger.headRef || 'HEAD',
          prNumber: trigger.prNumber
        });

        // If GitHub App installation credentials are configured, publish review + babysit threads upon completion
        const auth = await resolveGitHubAuth({ installationId: trigger.installationId });
        if (auth) {
          void queue
            .waitForJob(job.id, 180_000)
            .then(async (done) => {
              if (!done.resultJson) return;
              const octokit = await createOctokitClient(auth);
              const pr = await octokit.pulls.get({
                owner: trigger.owner,
                repo: trigger.repo,
                pull_number: trigger.prNumber
              });
              const diffRes = await octokit.pulls.get({
                owner: trigger.owner,
                repo: trigger.repo,
                pull_number: trigger.prNumber,
                mediaType: { format: 'diff' }
              });
              const prDiffText = String(diffRes.data);
              const repoCfg = await loadCodePulseRepoConfig(matchingRepo.localPath ?? process.cwd());
              await publishPrReview({
                octokit,
                owner: trigger.owner,
                repo: trigger.repo,
                prNumber: trigger.prNumber,
                commitSha: pr.data.head.sha,
                output: done.resultJson,
                prDiffText,
                attribution: repoCfg.attribution
              });
              await babysitPrThreads({
                db,
                octokit,
                repoId: matchingRepo.id,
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
    });

    await webhooks.verifyAndReceive({
      id: String(request.headers['x-github-delivery'] ?? ''),
      name: String(request.headers['x-github-event'] ?? '') as never,
      signature: signatureHeader ?? '',
      payload: rawPayload
    });
    return { ok: true };
  });

  await app.listen({ port, host });
  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;

  return {
    app,
    db,
    queue,
    url,
    close: async () => {
      await app.close();
      db.close();
    }
  };
}
