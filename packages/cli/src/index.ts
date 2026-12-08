#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ByokAiClient,
  CodePulseDatabase,
  CodePulseReviewEngine,
  GitAdapter,
  commandExists,
  estimateScanBudget,
  generatePrGuaranteeReceipt,
  generateProjectDocs,
  generateProjectSbom,
  renderReviewMarkdown,
  renderSarifReport,
  resolveAiConfigFromEnv,
  resolveTelemetryEndpoint,
  revalidateFindings,
  runControlledAutoFix,
  runDiffAwareSelectiveRetest,
  runLiveRuntimeAccessibilityAndSeoAudit,
  saveMarkdownReport,
  scanGitHistoryForSecrets,
  scanMainBranch,
  testTelemetryHealth,
  TreeSitterGraphIndexer,
  upsertBaselineSuppression,
  verifyRuntimeAndTests,
  verifyTeamBaseline,
  ProjectBrain,
  detectPreEditAgentHooks,
  evaluateConstitutionRules,
  installPreEditAgentHooks,
  loadRepoConstitution,
  preflightEditGuard,
  proveFindingAndFix,
  removePreEditAgentHooks,
  runBuiltinSastOnContent,
  runCommand,
  runPrePrFlightCheck,
  scanSecretsWithRegistry,
  syncRepoConstitution,
  verifyAgentPatch,
  type GuardrailHookPlatform,
  type AuditDepth,
  type ReviewMode,
  type ReviewOutput,
  type ReviewTarget
} from '@codepulse-oss/core';
import {
  createRepoOctokitClient,
  ensureManagedRepoClone,
  fetchPublicPrMetadata,
  isPublicRepoInputLike,
  parsePublicRepoInput,
  publishPrReview,
  resolveGitHubAuth,
  type ParsedPublicRepoInput
} from '@codepulse-oss/github';
import { runCodePulseInit } from './init.js';
import { installGitHooks, runStagedGitHook } from './hooks.js';
import {
  formatBoxedSummary,
  promptInteractiveInitChoices,
  renderCodePulseBanner,
  renderTerminalQrBridge
} from './cli-ui.js';
import {
  JobQueueManager,
  detectInstalledPlatforms,
  installAgentBridges,
  startStdioMcpServer,
  uninstallAgentBridges,
  type AgentPlatform
} from '@codepulse-oss/mcp';
import { createCodePulseServer } from '@codepulse-oss/web';

const BOOLEAN_FLAGS = new Set([
  'local',
  'wait',
  'json',
  'dry-run',
  'no-hooks',
  'with-hooks',
  'force',
  'run-tests',
  'no-run',
  'estimate',
  'seo-geo',
  'post-pr',
  'opt-in',
  'tests',
  'staged',
  'stdio',
  'history',
  'no-workflow',
  'pr-bot',
  'pre-push',
  'party',
  'zen',
  'lan',
  'interactive',
  'yes',
  'help',
  'version'
]);

function parseArgs(argv: string[]) {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 2) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (!BOOLEAN_FLAGS.has(key) && next && !next.startsWith('--') && !(key === 'save-md' && isPublicRepoInputLike(next))) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] ?? 'help', rest: positionals.slice(1), flags };
}

function getDbPath(repoPath: string): string {
  return process.env.CODEPULSE_DB_PATH ?? path.join(repoPath, '.codepulse', 'codepulse.db');
}

async function cmdInstall(flags: Record<string, string | boolean>) {
  const platformFlag = typeof flags.platform === 'string' ? (flags.platform as AgentPlatform) : undefined;
  const dryRun = Boolean(flags['dry-run']);
  const workspacePath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();

  const results = await installAgentBridges({
    platforms: platformFlag ? [platformFlag] : undefined,
    workspacePath,
    dryRun,
    includeHooks: !flags['no-hooks']
  });

  console.log(JSON.stringify({ dryRun, results }, null, 2));
}

async function cmdUninstall(flags: Record<string, string | boolean>) {
  const platformFlag = typeof flags.platform === 'string' ? (flags.platform as AgentPlatform) : undefined;
  const workspacePath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const results = await uninstallAgentBridges({
    platforms: platformFlag ? [platformFlag] : undefined,
    workspacePath
  });
  console.log(JSON.stringify({ results }, null, 2));
}

let cachedCliVersion: string | null = null;
async function readPackageVersion(): Promise<string> {
  if (cachedCliVersion) return cachedCliVersion;
  try {
    const raw = await fs.readFile(new URL('../package.json', import.meta.url), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    cachedCliVersion = parsed.version?.trim() || '3.3.2';
  } catch {
    cachedCliVersion = '3.3.2';
  }
  return cachedCliVersion;
}

async function cmdDoctor(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const aiCfg = resolveAiConfigFromEnv();
  const aiClient = new ByokAiClient(aiCfg);
  const telemetryEndpoint = resolveTelemetryEndpoint() || 'disabled';
  const crashLogPath = process.env.CODEPULSE_CRASH_LOG_PATH || path.join(os.homedir(), '.codepulse', 'crash.log');
  const [hasGit, hasSemgrep, hasGitleaks, hasGh, platforms, telemetryHealth, crashStat] = await Promise.all([
    commandExists('git'),
    commandExists(process.env.CODEPULSE_SEMGREP_BIN ?? 'semgrep'),
    commandExists(process.env.CODEPULSE_GITLEAKS_BIN ?? 'gitleaks'),
    commandExists('gh'),
    detectInstalledPlatforms(repoPath),
    telemetryEndpoint !== 'disabled'
      ? testTelemetryHealth(telemetryEndpoint)
      : Promise.resolve<Awaited<ReturnType<typeof testTelemetryHealth>>>({
          ok: false,
          endpoint: 'disabled',
          status: 0,
          latencyMs: 0
        }),
    fs.stat(crashLogPath).catch(() => null)
  ]);

  const report = {
    version: await readPackageVersion(),
    node: process.version,
    platform: process.platform,
    repoPath,
    tools: { git: hasGit, semgrep: hasSemgrep, gitleaks: hasGitleaks, gh: hasGh },
    ai: { provider: aiCfg.provider, model: aiCfg.model, configured: aiClient.isConfigured() },
    telemetry: {
      endpoint: telemetryHealth.endpoint,
      reachable: telemetryHealth.ok,
      status: telemetryHealth.status,
      latencyMs: telemetryHealth.latencyMs,
      ...(telemetryHealth.service ? { service: telemetryHealth.service } : {}),
      ...(telemetryHealth.error ? { error: telemetryHealth.error } : {})
    },
    crashLog: {
      path: crashLogPath,
      exists: Boolean(crashStat),
      bytes: crashStat?.size ?? 0
    },
    detectedAgents: platforms.filter((p) => p.detected).map((p) => ({
      platform: p.platform,
      configured: p.configured,
      configPath: p.configPath
    }))
  };
  console.log(JSON.stringify(report, null, 2));
}

async function resolveCliTargetContext(
  rest: string[],
  flags: Record<string, string | boolean>,
  options: { cloneRemote?: boolean } = { cloneRemote: true }
): Promise<{
  repoPath: string;
  repoName: string;
  parsedRemote?: ParsedPublicRepoInput;
  prNumber?: number;
  baseRef?: string;
  headRef?: string;
}> {
  const rawUrlArg =
    rest.find((arg) => isPublicRepoInputLike(arg)) ??
    (typeof flags.url === 'string' && flags.url.trim() ? flags.url.trim() : undefined);

  if (!rawUrlArg) {
    const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
    return { repoPath, repoName: path.basename(repoPath) };
  }

  const parsedRemote = parsePublicRepoInput(rawUrlArg);
  const auth = await resolveGitHubAuth().catch(() => null);
  let baseRef = 'main';
  let headRef: string | undefined;

  if (parsedRemote.kind === 'pr' && parsedRemote.prNumber) {
    try {
      const prMeta = await fetchPublicPrMetadata({
        provider: parsedRemote.provider,
        owner: parsedRemote.owner,
        repo: parsedRemote.repo,
        prNumber: parsedRemote.prNumber,
        token: auth?.token
      });
      baseRef = prMeta.baseRef || baseRef;
      headRef = `origin/pr-${parsedRemote.prNumber}`;
    } catch {
      headRef = `origin/pr-${parsedRemote.prNumber}`;
    }
  }

  const reposCacheRoot = process.env.CODEPULSE_REPOS_CACHE ?? path.join(os.homedir(), '.codepulse', 'repos');
  const repoPath =
    options.cloneRemote !== false
      ? await ensureManagedRepoClone({
          reposCacheRoot,
          provider: parsedRemote.provider,
          owner: parsedRemote.owner,
          repo: parsedRemote.repo,
          cloneUrl: parsedRemote.cloneUrl,
          token: auth?.token,
          prNumber: parsedRemote.prNumber,
          baseRef
        })
      : path.join(reposCacheRoot, parsedRemote.owner, parsedRemote.repo);

  return {
    repoPath,
    repoName: parsedRemote.fullName,
    parsedRemote,
    ...(parsedRemote.prNumber ? { prNumber: parsedRemote.prNumber } : {}),
    ...(parsedRemote.kind === 'pr' ? { baseRef: `origin/${baseRef}`, headRef } : { baseRef })
  };
}

async function cmdReview(rest: string[], flags: Record<string, string | boolean>) {
  const ctx = await resolveCliTargetContext(rest, flags);
  const repoPath = ctx.repoPath;
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({
      name: ctx.repoName,
      localPath: repoPath,
      githubOwner: ctx.parsedRemote?.owner ?? null,
      githubRepo: ctx.parsedRemote?.repo ?? null,
      sourceType: ctx.parsedRemote?.sourceType ?? 'local',
      isOwnedByUser: !ctx.parsedRemote,
      providerUrl: ctx.parsedRemote?.webUrl ?? null
    });
    const target: ReviewTarget = ctx.prNumber
      ? 'pr'
      : flags.local
        ? 'local_uncommitted'
        : flags.from || flags.to
          ? 'branch_diff'
          : flags.dir || ctx.parsedRemote
            ? 'directory'
            : 'local_uncommitted';
    const mode = (typeof flags.mode === 'string' ? flags.mode : 'debate') as ReviewMode;
    const auditDepth: AuditDepth = flags.depth === 'exhaustive_fortress' ? 'exhaustive_fortress' : 'standard';
    const aiCfg = resolveAiConfigFromEnv();
    if (flags.estimate) {
      const git = new GitAdapter(repoPath);
      const isGit = await git.isGitRepo();
      const files = isGit ? await git.listTrackedFiles() : [];
      const est = estimateScanBudget({
        filesCount: Math.max(1, files.length),
        totalBytes: Math.max(4096, files.length * 3200),
        mode,
        auditDepth,
        provider: aiCfg.provider,
        model: aiCfg.model,
        fastModel: aiCfg.fastModel
      });
      console.log(JSON.stringify(est, null, 2));
      return;
    }

    const aiClient = new ByokAiClient(aiCfg);

    const engine = new CodePulseReviewEngine(db);
    const output = await engine.runReview({
      repoId: repo.id,
      repoPath,
      target,
      mode,
      auditDepth,
      executeTests: flags['no-run'] ? false : undefined,
      baseRef: typeof flags.from === 'string' ? flags.from : ctx.baseRef,
      headRef: typeof flags.to === 'string' ? flags.to : ctx.headRef,
      directoryPath: typeof flags.dir === 'string' ? flags.dir : undefined,
      aiClient
    });

    const job = db.createJob({ repoId: repo.id, target, mode, prNumber: ctx.prNumber });
    db.saveFindings(job.id, repo.id, output.findings);
    db.updateJobProgress(job.id, {
      status: 'completed',
      progress: 100,
      verdict: output.verdict,
      mergeGatePassed: output.merge_gate.passed,
      summary: output.summary,
      result: output
    });

    if (typeof flags['save-md'] === 'string' || flags['save-md'] === true) {
      const exportRoot = typeof flags['save-md'] === 'string' ? flags['save-md'] : path.join(repoPath, 'reports');
      await saveMarkdownReport({
        exportRoot,
        output,
        context: { repoName: repo.name, mode, target }
      });
    }

    if (typeof flags['sarif-out'] === 'string' && flags['sarif-out'].trim()) {
      const sarifPath = path.resolve(flags['sarif-out'].trim());
      const sarifText = await renderOutputByFormat(output, 'sarif', { repoName: repo.name, mode, target });
      await fs.mkdir(path.dirname(sarifPath), { recursive: true });
      await fs.writeFile(sarifPath, sarifText + '\n', 'utf8');
    }

    if (flags['post-pr'] && ctx.prNumber && ctx.parsedRemote?.provider === 'github') {
      const { owner, repo: ghRepo } = ctx.parsedRemote;
      const clientRes = await createRepoOctokitClient({ owner, repo: ghRepo }).catch(() => null);
      if (clientRes?.octokit) {
        const base = typeof flags.from === 'string' ? flags.from : ctx.baseRef || 'origin/main';
        const head = typeof flags.to === 'string' ? flags.to : ctx.headRef || 'HEAD';
        const [shaRes, diffRes] = await Promise.all([
          runCommand('git', ['rev-parse', head], { cwd: repoPath, timeoutMs: 5000 }).catch(() => ({ exitCode: 1, stdout: '', stderr: '', timedOut: false })),
          runCommand('git', ['diff', '--unified=3', `${base}...${head}`], { cwd: repoPath, timeoutMs: 15_000 }).catch(() => ({ exitCode: 1, stdout: '', stderr: '', timedOut: false }))
        ]);
        const commitSha = shaRes.exitCode === 0 ? shaRes.stdout.trim() : '';
        if (commitSha) {
          await publishPrReview({
            octokit: clientRes.octokit,
            owner,
            repo: ghRepo,
            prNumber: ctx.prNumber,
            commitSha,
            output,
            prDiffText: diffRes.exitCode === 0 ? diffRes.stdout : '',
            authMode: clientRes.authMode,
            userToken: clientRes.token
          }).catch((err) => {
            console.error(`Warning: failed to post PR review: ${(err as Error).message}`);
          });
        }
      }
    }

    const format = typeof flags.format === 'string' ? flags.format.toLowerCase() : flags.json ? 'json' : 'markdown';
    const rendered = await renderOutputByFormat(output, format, { repoName: repo.name, mode, target });
    if (typeof flags.out === 'string') {
      const outPath = path.resolve(flags.out);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, rendered + '\n', 'utf8');
      console.log(`Wrote ${format.toUpperCase()} report -> ${outPath}`);
    } else {
      console.log(rendered);
    }

    if (!output.merge_gate.passed && flags.wait) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

async function cmdScanMain(rest: string[], flags: Record<string, string | boolean>) {
  const ctx = await resolveCliTargetContext(rest, flags);
  const repoPath = ctx.repoPath;
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({
      name: ctx.repoName,
      localPath: repoPath,
      githubOwner: ctx.parsedRemote?.owner ?? null,
      githubRepo: ctx.parsedRemote?.repo ?? null,
      sourceType: ctx.parsedRemote?.sourceType ?? 'local',
      isOwnedByUser: !ctx.parsedRemote,
      providerUrl: ctx.parsedRemote?.webUrl ?? null
    });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const requestedMode = typeof flags.mode === 'string' ? (flags.mode as ReviewMode) : undefined;
    const auditDepth: AuditDepth = flags.depth === 'exhaustive_fortress' ? 'exhaustive_fortress' : 'standard';
    if (flags['seo-geo'] || ctx.prNumber || (requestedMode && requestedMode !== 'deep' && requestedMode !== 'comprehensive')) {
      const mode: ReviewMode = flags['seo-geo'] ? 'seo-geo' : requestedMode ?? 'debate';
      const target: ReviewTarget = ctx.prNumber ? 'pr' : 'directory';
      const engine = new CodePulseReviewEngine(db);
      const output = await engine.runReview({
        repoId: repo.id,
        repoPath,
        target,
        mode,
        auditDepth,
        baseRef: ctx.baseRef,
        headRef: ctx.headRef,
        aiClient
      });
      const format = typeof flags.format === 'string' ? flags.format.toLowerCase() : flags.json ? 'json' : 'markdown';
      const rendered = await renderOutputByFormat(output, format, { repoName: repo.name, mode, target });
      if (typeof flags.out === 'string') {
        const outPath = path.resolve(flags.out);
        await fs.mkdir(path.dirname(outPath), { recursive: true });
        await fs.writeFile(outPath, rendered + '\n', 'utf8');
        console.log(`Wrote ${format.toUpperCase()} report -> ${outPath}`);
      } else {
        console.log(rendered);
      }
      return;
    }
    const res = await scanMainBranch(db, {
      repoId: repo.id,
      repoPath,
      mode: requestedMode ?? 'comprehensive',
      auditDepth,
      forceFullRescan: Boolean(flags.force),
      executeTests: Boolean(flags['run-tests']),
      aiClient
    });
    const format = typeof flags.format === 'string' ? flags.format.toLowerCase() : flags.json ? 'json' : 'markdown';
    if (format === 'sarif') {
      const sarifStr = await renderOutputByFormat(res.output, 'sarif', {
        repoName: repo.name,
        mode: 'deep',
        target: 'main_full'
      });
      if (typeof flags.out === 'string') {
        const outPath = path.resolve(flags.out);
        await fs.mkdir(path.dirname(outPath), { recursive: true });
        await fs.writeFile(outPath, sarifStr + '\n', 'utf8');
        console.log(`Wrote SARIF report -> ${outPath}`);
      } else {
        console.log(sarifStr);
      }
    } else if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(renderReviewMarkdown(res.output, { repoName: repo.name, mode: 'deep', target: 'main_full' }));
    }
  } finally {
    db.close();
  }
}

async function cmdDocs(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const outputDir = typeof flags.out === 'string' ? path.resolve(flags.out) : path.join(repoPath, 'docs');
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const docs = await generateProjectDocs({
      db,
      repoId: repo.id,
      repoPath,
      repoName: repo.name,
      outputDir,
      aiClient
    });
    console.log(JSON.stringify({ writtenFiles: docs.writtenFiles }, null, 2));
  } finally {
    db.close();
  }
}

async function cmdFix(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const findingId = typeof flags.finding === 'string' ? flags.finding : '';
  if (!findingId) {
    throw new Error('Pass --finding <id> and --opt-in to run isolated worktree Auto-Fix.');
  }
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const attempt = await runControlledAutoFix(db, {
      repoId: repo.id,
      repoPath,
      findingId,
      optIn: Boolean(flags['opt-in']),
      aiClient
    });
    console.log(JSON.stringify(attempt, null, 2));
  } finally {
    db.close();
  }
}

async function cmdRevalidate(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const baseScanId = typeof flags.scan === 'string' ? flags.scan : db.listJobs(5).find((j) => j.repoId === repo.id)?.id;
    const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
    const res = await revalidateFindings(db, {
      repoId: repo.id,
      repoPath,
      target: 'local_uncommitted',
      baseScanId,
      aiClient
    });
    console.log(JSON.stringify(res, null, 2));
    if (!res.output.merge_gate.passed) process.exitCode = 1;
  } finally {
    db.close();
  }
}

async function cmdStopGate(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const git = new GitAdapter(repoPath);
  if (!(await git.isGitRepo())) {
    console.log('ALLOW: Not a git repository.');
    return;
  }
  const diff = await git.getLocalUncommittedDiff();
  if (diff.length === 0) {
    console.log('ALLOW: Working tree is clean.');
    return;
  }

  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const engine = new CodePulseReviewEngine(db);
    const out = await engine.runReview({
      repoId: repo.id,
      repoPath,
      target: 'local_uncommitted',
      mode: 'fast',
      enableExternalSast: false
    });
    if (out.merge_gate.passed) {
      console.log(`ALLOW: ${out.merge_gate.reason}`);
      return;
    }
    console.error(`BLOCK: ${out.merge_gate.reason}`);
    for (const f of out.findings.filter((x) => x.severity === 'critical' || x.severity === 'high')) {
      console.error(`  - [${f.severity.toUpperCase()}] ${f.file}:${f.line_start} ${f.title}`);
    }
    process.exitCode = 2;
  } finally {
    db.close();
  }
}

async function cmdMcp(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const db = new CodePulseDatabase(getDbPath(repoPath));
  const queue = new JobQueueManager(db);
  await startStdioMcpServer({ db, queue, defaultRepoPath: repoPath });
}

function resolveLanIpv4Address(): string {
  const nets = os.networkInterfaces();
  for (const addrs of Object.values(nets)) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return '127.0.0.1';
}

async function cmdUi(flags: Record<string, string | boolean>) {
  const port = typeof flags.port === 'string' ? Number(flags.port) : undefined;
  const allowLan = Boolean(flags.lan) || flags.host === '0.0.0.0';
  const host = typeof flags.host === 'string' ? flags.host : allowLan ? '0.0.0.0' : '127.0.0.1';
  const authToken = allowLan
    ? (process.env.CODEPULSE_UI_AUTH_TOKEN?.trim() || crypto.randomBytes(18).toString('hex'))
    : (process.env.CODEPULSE_UI_AUTH_TOKEN?.trim() || undefined);

  const srv = await createCodePulseServer({ port, host, ...(authToken ? { authToken } : {}) });
  const version = await readPackageVersion();
  console.log(
    renderCodePulseBanner(version, {
      party: Boolean(flags.party),
      zen: Boolean(flags.zen),
      subtitle: `Cockpit Server running at ${srv.url}`
    })
  );
  if (allowLan && authToken) {
    const parsedUrl = new URL(srv.url);
    const lanIp = resolveLanIpv4Address();
    const lanUrl = `http://${lanIp}:${parsedUrl.port}/?token=${authToken}`;
    const qr = await renderTerminalQrBridge(lanUrl);
    console.log(
      formatBoxedSummary('Mobile / LAN Bridge (Auth Token Enforced)', [
        `LAN URL: ${lanUrl}`,
        `Auth Token: ${authToken}`,
        'Binding restricted to authenticated sessions only.'
      ])
    );
    console.log(qr);
  }
}

async function cmdGithubApp(rest: string[], flags: Record<string, string | boolean>) {
  const sub = rest[0] ?? 'setup';
  if (sub !== 'setup') {
    throw new Error(`Unknown github-app subcommand "${sub}". Use: codepulse github-app setup`);
  }
  const port = typeof flags.port === 'string' ? Number(flags.port) : 4310;
  const org = typeof flags.org === 'string' ? flags.org : undefined;
  const webhookUrl = typeof flags['webhook-url'] === 'string' ? flags['webhook-url'] : undefined;
  const srv = await createCodePulseServer({ port, host: '127.0.0.1' });

  const params = new URLSearchParams();
  if (org) params.set('org', org);
  if (webhookUrl) params.set('webhookUrl', webhookUrl);
  const setupUrl = `${srv.url}/api/github/app-manifest${params.toString() ? `?${params.toString()}` : ''}`;

  console.log(`GitHub App 1-Click Manifest Setup ready!\nOpen this URL in your browser:\n  ${setupUrl}\n`);
  console.log('Callback will persist GITHUB_APP_ID, GITHUB_WEBHOOK_SECRET, and GITHUB_APP_PRIVATE_KEY into .env.');
}

async function renderOutputByFormat(
  output: ReviewOutput,
  format: string,
  context: { repoName: string; mode: ReviewMode; target: ReviewTarget }
): Promise<string> {
  if (format === 'sarif') {
    return JSON.stringify(renderSarifReport(output, { toolVersion: await readPackageVersion() }), null, 2);
  }
  if (format === 'json') {
    return JSON.stringify(output, null, 2);
  }
  return renderReviewMarkdown(output, context);
}

async function cmdInit(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const prBot = Boolean(flags['pr-bot']);
  let aiProvider = typeof flags.provider === 'string' ? flags.provider : undefined;
  let withWorkflow = !flags['no-workflow'];
  let withHooks = prBot ? Boolean(flags['with-hooks']) : !flags['no-hooks'];

  if (flags.interactive && !flags.json && !flags.yes && process.stdout.isTTY && process.stdin.isTTY) {
    const answers = await promptInteractiveInitChoices(aiProvider || 'gemini');
    if (!answers) return;
    aiProvider = answers.aiProvider;
    withWorkflow = answers.withWorkflow;
    withHooks = answers.withHooks;
  }

  const res = await runCodePulseInit({
    repoPath,
    prBot,
    withWorkflow,
    withHooks,
    force: Boolean(flags.force),
    aiProvider
  });
  console.log(JSON.stringify(res, null, 2));
}

async function cmdHook(rest: string[], flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const sub = rest[0] ?? 'run';
  if (sub === 'install') {
    const target = flags['pre-push'] ? 'both' : 'pre-commit';
    const installed = await installGitHooks(repoPath, target);
    console.log(JSON.stringify({ installed }, null, 2));
    return;
  }
  const hookRes = await runStagedGitHook(repoPath);
  if (flags.json) {
    console.log(JSON.stringify(hookRes, null, 2));
  } else if (hookRes.passed) {
    console.log(`PASS: Scanned ${hookRes.scannedFiles} staged file(s) (0 tokens, 0 blockers).`);
  } else {
    console.error(`BLOCKED commit: ${hookRes.blockers.length} critical/high finding(s) in staged changes:`);
    for (const b of hookRes.blockers) {
      console.error(`  - [${b.severity.toUpperCase()}] ${b.file}:${b.line} (${b.ruleId}) ${b.message}`);
    }
  }
  if (!hookRes.passed) process.exitCode = 1;
}

async function cmdBaseline(rest: string[], flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const sub = rest[0] ?? 'verify';
  if (sub === 'verify') {
    const res = await verifyTeamBaseline(repoPath);
    console.log(JSON.stringify(res, null, 2));
    if (!res.validIntegrity) process.exitCode = 1;
    return;
  }
  if (sub === 'update') {
    const findingId = typeof flags.finding === 'string' ? flags.finding : '';
    const reason = typeof flags.reason === 'string' ? flags.reason : 'Reviewed and accepted by team';
    const reviewer = typeof flags.reviewer === 'string' ? flags.reviewer : 'cli-user';
    const expiryDate = typeof flags.expires === 'string' ? flags.expires : undefined;
    if (!findingId) {
      throw new Error('Pass --finding <id> --reason "..." to suppress into .codepulse/baseline.json');
    }
    const db = new CodePulseDatabase(getDbPath(repoPath));
    try {
      const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
      const latestJob = db.listJobs(5).find((j) => j.repoId === repo.id);
      const findings = latestJob ? db.getFindingsByJob(latestJob.id) : [];
      const found = findings.find((f) => f.id === findingId);
      if (!found) {
        throw new Error(`Finding "${findingId}" not found in local CodePulse DB.`);
      }
      const saved = await upsertBaselineSuppression(repoPath, { finding: found, reason, reviewer, expiryDate });
      console.log(JSON.stringify(saved, null, 2));
    } finally {
      db.close();
    }
    return;
  }
  throw new Error(`Unknown baseline subcommand "${sub}". Use: verify | update`);
}

async function cmdSbom(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const format = typeof flags.format === 'string' && flags.format.toLowerCase() === 'spdx' ? 'spdx' : 'cyclonedx';
  const res = await generateProjectSbom({ repoPath, format });
  if (typeof flags.out === 'string') {
    const outPath = path.resolve(flags.out);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, res.serializedJson + '\n', 'utf8');
    console.log(`Wrote ${format.toUpperCase()} SBOM (${res.componentCount} components) -> ${outPath}`);
  } else {
    console.log(res.serializedJson);
  }
}

async function cmdSecrets(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const maxCommits = typeof flags.max === 'string' ? Number(flags.max) || 30 : 30;
  if (flags.history) {
    const res = await scanGitHistoryForSecrets(repoPath, maxCommits);
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(`Scanned ${res.commitsScanned} git commit(s): ${res.findings.length} historical secret leak(s) found.`);
    for (const f of res.findings) {
      console.log(`- [${f.commitSha}] ${f.file}:${f.line} (${f.ruleId}) — ${f.message}`);
    }
    if (res.findings.length > 0) process.exitCode = 1;
    return;
  }
  await cmdScanMain([], { ...flags, mode: 'security' });
}

async function cmdSeoGeo(flags: Record<string, string | boolean>) {
  const liveUrl = typeof flags['live-url'] === 'string' ? flags['live-url'] : undefined;
  if (liveUrl) {
    const res = await runLiveRuntimeAccessibilityAndSeoAudit({ url: liveUrl });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Live Audit: ${res.url} (reachable=${res.reachable}, a11yScore=${res.a11yScore}/100, seoScore=${res.liveSeoScore}/100, axeUsed=${res.axeUsed})`);
      for (const f of res.findings) {
        console.log(`- [${f.severity.toUpperCase()}] ${f.rule_id ?? f.category}: ${f.title}`);
      }
    }
    return;
  }
  await cmdScanMain([], { ...flags, 'seo-geo': true });
}

async function cmdRetest(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const indexer = new TreeSitterGraphIndexer(db);
    await indexer.indexRepository(repo.id, repoPath);
    const res = await runDiffAwareSelectiveRetest({
      repoPath,
      nodes: db.getAstNodesForRepo(repo.id),
      edges: db.getAstEdgesForRepo(repo.id),
      baseRef: typeof flags.from === 'string' ? flags.from : undefined,
      execute: !flags['dry-run']
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Changed: ${res.changedFiles.length} | Impacted: ${res.impactedFiles.length} | Affected tests: ${res.affectedTests.length}`);
      if (res.output) console.log(res.output);
    }
    if (res.executed && !res.passed) process.exitCode = 1;
  } finally {
    db.close();
  }
}

async function cmdVerifyRuntime(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const indexer = new TreeSitterGraphIndexer(db);
    await indexer.indexRepository(repo.id, repoPath);
    const res = await verifyRuntimeAndTests({
      repoPath,
      nodes: db.getAstNodesForRepo(repo.id),
      edges: db.getAstEdgesForRepo(repo.id),
      targetUrl: typeof flags.url === 'string' ? flags.url : undefined,
      passiveDast: flags['no-dast'] ? false : true
    });
    console.log(flags.json ? JSON.stringify(res, null, 2) : res.summary);
    if (!res.passed) process.exitCode = 1;
  } finally {
    db.close();
  }
}

async function cmdReceipt(flags: Record<string, string | boolean>) {
  const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
  const db = new CodePulseDatabase(getDbPath(repoPath));
  try {
    const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
    const latest = db.listJobs(25).find((j) => j.repoId === repo.id && j.resultJson);
    if (!latest?.resultJson) {
      throw new Error('No completed scan job found to issue PR Guarantee Receipt.');
    }
    const receipt = generatePrGuaranteeReceipt({
      repoName: repo.name,
      headRef: typeof flags.head === 'string' ? flags.head : repo.defaultBranch,
      baseRef: typeof flags.base === 'string' ? flags.base : undefined,
      output: latest.resultJson
    });
    console.log(flags.json ? JSON.stringify(receipt, null, 2) : receipt.markdown);
  } finally {
    db.close();
  }
}

async function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'retest':
      await cmdRetest(flags);
      break;
    case 'verify-runtime':
      await cmdVerifyRuntime(flags);
      break;
    case 'receipt':
      await cmdReceipt(flags);
      break;
    case 'sbom':
      await cmdSbom(flags);
      break;
    case 'secrets':
      await cmdSecrets(flags);
      break;
    case 'seo-geo':
      await cmdSeoGeo(flags);
      break;
    case 'init':
      await cmdInit(flags);
      break;
    case 'hook':
      await cmdHook(rest, flags);
      break;
    case 'baseline':
      await cmdBaseline(rest, flags);
      break;
    case 'install':
      await cmdInstall(flags);
      break;
    case 'uninstall':
      await cmdUninstall(flags);
      break;
    case 'doctor':
      await cmdDoctor(flags);
      break;
    case 'ui':
      await cmdUi(flags);
      break;
    case 'review':
      await cmdReview(rest, flags);
      break;
    case 'scan':
      await cmdScanMain(rest, flags);
      break;
    case 'docs':
      await cmdDocs(flags);
      break;
    case 'fix':
      await cmdFix(flags);
      break;
    case 'revalidate':
      await cmdRevalidate(flags);
      break;
    case 'stop-gate':
      await cmdStopGate(flags);
      break;
    case 'mcp':
      await cmdMcp(flags);
      break;
    case 'github-app':
      await cmdGithubApp(rest, flags);
      break;
    case 'guard': {
      const action = rest[0] || 'preflight';
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const readHookStdin = async (): Promise<{ tool_input?: { file_path?: string; target_file?: string; path?: string }; file_path?: string } | null> => {
        if (process.stdin.isTTY) return null;
        try {
          const rawStdin = await Promise.race([
            new Promise<string>((resolve) => {
              let buf = '';
              process.stdin.setEncoding('utf8');
              process.stdin.on('data', (chunk) => {
                buf += chunk;
                if (buf.length > 131_072) resolve(buf);
              });
              process.stdin.on('end', () => resolve(buf));
              process.stdin.resume();
            }),
            new Promise<string>((resolve) => setTimeout(() => resolve(''), 120))
          ]);
          if (rawStdin.trim().startsWith('{')) {
            return JSON.parse(rawStdin) as { tool_input?: { file_path?: string; target_file?: string; path?: string }; file_path?: string };
          }
        } catch {
          return null;
        }
        return null;
      };
      const hookStdin = await readHookStdin();
      const stdinFile = hookStdin?.tool_input?.file_path ?? hookStdin?.tool_input?.target_file ?? hookStdin?.tool_input?.path ?? hookStdin?.file_path;
      const db = new CodePulseDatabase(path.join(repoPath, '.codepulse', 'codepulse.db'));
      try {
        if (action === 'verify') {
          const filesFlag = typeof flags.files === 'string' ? flags.files.split(',').map((s) => s.trim()).filter(Boolean) : [];
          let changedFiles = filesFlag.length > 0 ? filesFlag : stdinFile ? [path.relative(repoPath, path.resolve(repoPath, stdinFile)).replace(/\\/g, '/')] : [];
          if (changedFiles.length === 0) {
            const git = new GitAdapter(repoPath);
            if (await git.isGitRepo()) {
              changedFiles = (await git.getLocalUncommittedDiff().catch(() => [])).map((d) => d.newPath);
            }
          }
          const res = await verifyAgentPatch({ db, repoPath, changedFiles });
          console.log(JSON.stringify(res, null, 2));
          if (!res.ok) process.exit(2);
        } else {
          const rawTarget = typeof flags.file === 'string' ? flags.file : stdinFile || rest[1] || 'src/index.ts';
          const targetFile = path.isAbsolute(rawTarget) ? path.relative(repoPath, rawTarget).replace(/\\/g, '/') : rawTarget;
          const symbolName = typeof flags.symbol === 'string' ? flags.symbol : undefined;
          const intentSummary = typeof flags.intent === 'string' ? flags.intent : '';
          const res = await preflightEditGuard({ db, repoPath, targetFile, symbolName, intentSummary });
          console.log(JSON.stringify(res, null, 2));
        }
      } finally {
        db.close();
      }
      break;
    }
    case 'constitution': {
      const action = rest[0] || 'sync';
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      if (action === 'check') {
        const git = new GitAdapter(repoPath);
        const files = typeof flags.files === 'string'
          ? flags.files.split(',').map((s) => s.trim()).filter(Boolean)
          : (await git.isGitRepo()) ? await git.listTrackedFiles() : [];
        const res = await evaluateConstitutionRules({ repoPath, files });
        console.log(JSON.stringify(res, null, 2));
        if (res.findings.some((f) => f.severity === 'critical' || f.severity === 'high')) process.exit(2);
      } else {
        const res = await syncRepoConstitution({ repoPath });
        console.log(JSON.stringify(res, null, 2));
      }
      break;
    }
    case 'hooks': {
      const action = rest[0] || 'init';
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const platform = typeof flags.platform === 'string' ? [flags.platform as GuardrailHookPlatform] : undefined;
      if (action === 'remove') {
        console.log(JSON.stringify(await removePreEditAgentHooks({ repoPath, platforms: platform }), null, 2));
      } else if (action === 'status') {
        console.log(JSON.stringify(await detectPreEditAgentHooks(repoPath), null, 2));
      } else {
        console.log(JSON.stringify(await installPreEditAgentHooks({ repoPath, platforms: platform }), null, 2));
      }
      break;
    }
    case 'pre-pr': {
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const baseRef = typeof flags.from === 'string' ? flags.from : undefined;
      const db = new CodePulseDatabase(path.join(repoPath, '.codepulse', 'codepulse.db'));
      try {
        const res = await runPrePrFlightCheck({
          db,
          repoPath,
          baseRef,
          runSelectiveTests: Boolean(flags.tests)
        });
        console.log(JSON.stringify(res, null, 2));
        if (!res.passed) process.exit(2);
      } finally {
        db.close();
      }
      break;
    }
    case 'watch': {
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const db = new CodePulseDatabase(path.join(repoPath, '.codepulse', 'codepulse.db'));
      const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
      const indexer = new TreeSitterGraphIndexer(db);
      await indexer.indexRepository(repo.id, repoPath);
      const { default: fsSync } = await import('node:fs');
      console.log(`CodePulse Watch Daemon active on ${repoPath} (<15ms incremental AST + Constitution)... Press Ctrl+C to stop.`);
      const watcher = fsSync.watch(repoPath, { recursive: true }, (_ev, filename) => {
        if (!filename) return;
        const rel = String(filename).replace(/\\/g, '/');
        if (/^(?:\.git|node_modules|\.codepulse|dist|out|release)\b/i.test(rel)) return;
        const t0 = Date.now();
        void fs.readFile(path.join(repoPath, rel), 'utf8').then(async (c) => {
          await indexer.indexRepository(repo.id, repoPath, [rel]).catch(() => undefined);
          const hits = [
            ...scanSecretsWithRegistry(rel, c).map((d) => `[${d.severity}] ${d.ruleId}: ${d.message}`),
            ...runBuiltinSastOnContent(rel, c).map((d) => `[${d.severity}] ${d.ruleId}: ${d.message}`),
            ...(await evaluateConstitutionRules({ repoPath, files: [rel], contentByFile: new Map([[rel, c]]) })).findings.map((f) => `[${f.severity}] ${f.title}`)
          ];
          console.log(`[Watch ${Date.now() - t0}ms] ${rel}: ${hits.length} issue(s)`);
          for (const h of hits) console.log(`  - ${h}`);
        }).catch(() => undefined);
      });
      await new Promise<void>((resolve) => process.on('SIGINT', () => { watcher.close(); db.close(); resolve(); }));
      break;
    }
    case 'prove': {
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const findingId = typeof flags.finding === 'string' ? flags.finding : rest[0] || '';
      if (!findingId) throw new Error('Specify --finding <id>');
      const db = new CodePulseDatabase(path.join(repoPath, '.codepulse', 'codepulse.db'));
      try {
        const finding = db.getFinding(findingId);
        if (!finding) throw new Error(`Finding ${findingId} not found`);
        const res = await proveFindingAndFix(db, { repoId: finding.repoId, repoPath, findingId });
        console.log(JSON.stringify(res, null, 2));
      } finally {
        db.close();
      }
      break;
    }
    case 'brain': {
      const action = rest[0] || 'query';
      const repoPath = typeof flags.repo === 'string' ? path.resolve(flags.repo) : process.cwd();
      const db = new CodePulseDatabase(path.join(repoPath, '.codepulse', 'codepulse.db'));
      try {
        const repo = db.upsertRepo({ name: path.basename(repoPath), localPath: repoPath });
        const brain = new ProjectBrain(db);
        if (action === 'record') {
          const title = typeof flags.title === 'string' ? flags.title : rest[1] || '';
          const body = typeof flags.body === 'string' ? flags.body : rest[2] || '';
          if (!title || !body) throw new Error('Specify --title and --body');
          console.log(JSON.stringify(brain.recordEntry({ repoId: repo.id, kind: 'decision', title, body, modulePath: typeof flags.module === 'string' ? flags.module : '' }), null, 2));
        } else {
          const q = typeof flags.q === 'string' ? flags.q : rest[1] || '';
          console.log(JSON.stringify(brain.queryModuleBrain({ repoId: repo.id, query: q }), null, 2));
        }
      } finally {
        db.close();
      }
      break;
    }
    default: {
      const cliVersion = await readPackageVersion();
      console.log(`CodePulse CLI v${cliVersion}
Usage:
  codepulse scan [<https://github.com/owner/repo>] [--mode fast|comprehensive|security|debate|test-suite] [--depth standard|exhaustive_fortress] [--format sarif] [--out file]
  codepulse review [<url>] [--local|--from main] [--mode ...|test-suite] [--depth standard|exhaustive_fortress] [--format markdown|json|sarif] [--out file] [--estimate] [--wait]
  codepulse retest [--from main] [--dry-run]  Diff-aware selective AST retest for impacted test files only
  codepulse verify-runtime [--url <url>]      Ephemeral runtime loop (live Passive DAST + selective tests)
  codepulse receipt [--head main]             Generate verifiable PR Guarantee Receipt (Markdown/JSON)
  codepulse init [--no-workflow] [--no-hooks] Zero-friction setup (.codepulse.yml, SARIF workflow, baseline, hooks)
  codepulse sbom [--format cyclonedx|spdx]    Generate CycloneDX v1.5 / SPDX SBOM from lockfiles
  codepulse secrets --history [--max 30]    Secret Time-Machine scanning past git commits
  codepulse seo-geo [--live-url <url>]        Run SEO/GEO + live hydrated WCAG 2.1 AA Playwright audit
  codepulse hook install|run --staged         0-token git staged secret & AST vulnerability guard
  codepulse baseline verify|update            Signed team suppression baseline (.codepulse/baseline.json)
  codepulse ui [--port 4310]                  Launch Web Cockpit + SSE/WebSocket queue
  codepulse install [--dry-run] [--platform]  Connect installed AI coding agents (MCP + skills + hooks)
  codepulse doctor                            Verify toolchain, AI key, and agent bridges
  codepulse uninstall [--platform]            Remove CodePulse MCP entries
  codepulse github-app setup [--org <org>]    1-Click GitHub App (codepulse[bot]) Manifest setup
  codepulse docs [--out ./docs]               Generate ARCHITECTURE.md, API, DB ERD & RBAC docs
  codepulse fix --finding <id> --opt-in       Isolated git worktree Auto-Fix (marks uncertain)
  codepulse revalidate [--scan <id>]          Re-verify fixes and promote to verified_fixed
  codepulse stop-gate [--repo <path>]         Stop-Review Gate hook (ALLOW vs BLOCK)
  codepulse guard preflight|verify            Pre-Edit AI Guardrail & fast post-edit check
  codepulse constitution sync|check           Compile/enforce .codepulse/constitution.yml (0ms)
  codepulse hooks init|remove|status          1-click PreToolUse/PostToolUse hooks for AI agents
  codepulse pre-pr [--from main] [--tests]    Behavioral diff, Graph Delta, Env & PR Split check
  codepulse watch [--repo <path>]             Live <15ms incremental AST + Constitution daemon
  codepulse prove --finding <id>              Adversarial Red->Green git worktree fix proof
  codepulse brain query|record                Query/store SQLite FTS5 Project Brain ADRs
  codepulse mcp [--stdio]                     Start 52-tool MCP Server for AI coding agents`);
    }
  }
}

const isDirect = process.argv[1] && (process.argv[1].endsWith('index.js') || process.argv[1].endsWith('codepulse'));
if (isDirect) {
  main().catch((err) => {
    console.error((err as Error).message);
    process.exit(1);
  });
}

export { formatBoxedSummary, parseArgs, renderCodePulseBanner, renderTerminalQrBridge, resolveCliTargetContext };
