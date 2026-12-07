import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  ByokAiClient,
  CodePulseDatabase,
  CodePulseReviewEngine,
  GitAdapter,
  TelemetryManager,
  resolveAiConfigFromEnv,
  saveMarkdownReport,
  scanMainBranch,
  writeLocalCrashLog,
  type AuditDepth,
  type JobRow,
  type ReviewMode,
  type ReviewOutput,
  type ReviewProgressEvent,
  type ReviewTarget
} from '@codepulse-oss/core';

export interface EnqueueScanInput {
  repoId?: string;
  repoPath: string;
  target: ReviewTarget;
  mode: ReviewMode;
  auditDepth?: AuditDepth;
  resumeCheckpoint?: boolean;
  executeTests?: boolean;
  baseRef?: string;
  headRef?: string;
  prNumber?: number;
  directoryPath?: string;
  enableExternalSast?: boolean;
  saveMarkdownOnce?: boolean;
  exportDir?: string;
  profileId?: string;
  discoveryProfileId?: string;
  verifierProfileId?: string;
  autofixProfileId?: string;
}

export interface QueueEvent {
  type: 'job_created' | 'job_updated' | 'job_completed' | 'job_failed' | 'job_cancelled' | 'progress';
  jobId: string;
  job?: JobRow;
  progressEvent?: ReviewProgressEvent;
}

/**
 * Persistent SQLite-backed concurrent worker queue (default concurrency 4)
 * allowing PR reviews, main-branch audits, docs, and revalidations to run in parallel
 * while supporting blocking `waitForJob()` for closed-loop AI agents.
 */
export class JobQueueManager {
  private readonly emitter = new EventEmitter();
  private readonly pendingQueue: Array<{ jobId: string; input: EnqueueScanInput }> = [];
  private readonly activeJobs = new Set<string>();
  private readonly activeJobSignatures = new Map<string, string>();
  private readonly cancelledJobs = new Set<string>();
  private readonly jobControllers = new Map<string, AbortController>();
  private readonly engine: CodePulseReviewEngine;
  public readonly telemetry: TelemetryManager;

  constructor(
    public readonly db: CodePulseDatabase,
    public concurrency: number = Number(process.env.CODEPULSE_CONCURRENCY ?? 4),
    public readonly appVersion: string = '3.3.1'
  ) {
    this.engine = new CodePulseReviewEngine(db);
    this.telemetry = new TelemetryManager(db);
    // Reconcile any interrupted jobs from a previous crashed/closed session so zombie cards never linger on startup
    this.db.reconcileZombieJobs();
    const savedConc = db.getSetting<number>('queue.concurrency');
    if (typeof savedConc === 'number' && savedConc >= 1 && savedConc <= 16) {
      this.concurrency = savedConc;
    }
    if (
      (this.telemetry.hasCompletedConsent() || process.env.CODEPULSE_HEADLESS === '1') &&
      !process.env.NODE_TEST_CONTEXT &&
      process.env.CODEPULSE_DISABLE_TELEMETRY !== '1'
    ) {
      void this.telemetry.sendHeartbeatOncePerDay(this.appVersion).catch(() => undefined);
    }
  }

  setConcurrency(next: number): number {
    const clamped = Math.max(1, Math.min(16, Math.round(next)));
    this.concurrency = clamped;
    this.db.setSetting('queue.concurrency', clamped);
    this.pumpQueue();
    return clamped;
  }

  clearCompleted(): number {
    const count = this.db.clearCompletedJobs();
    this.emitEvent({ type: 'job_updated', jobId: '' });
    return count;
  }

  subscribe(listener: (ev: QueueEvent) => void): () => void {
    this.emitter.on('event', listener);
    return () => this.emitter.off('event', listener);
  }

  private emitEvent(ev: QueueEvent): void {
    this.emitter.emit('event', ev);
  }

  getActiveCount(): number {
    return this.activeJobs.size;
  }

  getPendingCount(): number {
    return this.pendingQueue.length;
  }

  enqueueScan(input: EnqueueScanInput): JobRow {
    const absPath = path.resolve(input.repoPath);
    const repo =
      (input.repoId ? this.db.getRepo(input.repoId) : null) ??
      this.db.upsertRepo({
        name: path.basename(absPath) || 'workspace',
        localPath: absPath
      });

    // Deduplicate identical active/pending jobs ONLY when repo, target, prNumber, mode, and AI model signature all match
    // (allows comparing multiple AI models on the exact same PR/repo in parallel!)
    const targetPr = input.prNumber ?? null;
    const aiSig = [
      input.profileId ?? '',
      input.discoveryProfileId ?? '',
      input.verifierProfileId ?? '',
      input.autofixProfileId ?? ''
    ].join('|');
    const jobSignature = [repo.id, input.target, targetPr ?? '', input.mode, input.directoryPath ?? '', aiSig].join('::');

    for (const activeId of this.activeJobs) {
      if (this.activeJobSignatures.get(activeId) === jobSignature) {
        const existing = this.db.getJob(activeId);
        if (existing) return existing;
      }
    }
    const pendingDup = this.pendingQueue.find((item) => {
      const pSig = [
        item.input.repoId ?? '',
        item.input.target,
        item.input.prNumber ?? '',
        item.input.mode,
        item.input.directoryPath ?? '',
        [
          item.input.profileId ?? '',
          item.input.discoveryProfileId ?? '',
          item.input.verifierProfileId ?? '',
          item.input.autofixProfileId ?? ''
        ].join('|')
      ].join('::');
      return pSig === jobSignature;
    });
    if (pendingDup) {
      const existingPending = this.db.getJob(pendingDup.jobId);
      if (existingPending) return existingPending;
    }

    const job = this.db.createJob({
      repoId: repo.id,
      target: input.target,
      mode: input.mode,
      baseRef: input.baseRef,
      headRef: input.headRef,
      prNumber: input.prNumber
    });
    this.activeJobSignatures.set(job.id, jobSignature);

    this.emitEvent({ type: 'job_created', jobId: job.id, job });
    this.pendingQueue.push({ jobId: job.id, input: { ...input, repoId: repo.id, repoPath: absPath } });
    this.pumpQueue();
    return job;
  }

  cancelJob(jobId: string): JobRow | null {
    this.cancelledJobs.add(jobId);
    const ctrl = this.jobControllers.get(jobId);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort();
    }
    const idx = this.pendingQueue.findIndex((item) => item.jobId === jobId);
    if (idx >= 0) {
      this.pendingQueue.splice(idx, 1);
    }
    const updated = this.db.updateJobProgress(jobId, {
      status: 'cancelled',
      currentStep: 'Cancelled by user'
    });
    if (updated) {
      this.emitEvent({ type: 'job_cancelled', jobId, job: updated });
    }
    return updated;
  }

  /**
   * Event-driven blocking wait for a scan job to complete, fail, or be cancelled.
   */
  waitForJob(jobId: string, timeoutMs = 180_000): Promise<JobRow> {
    const current = this.db.getJob(jobId);
    if (!current) {
      return Promise.reject(new Error(`Job not found: ${jobId}`));
    }
    if (current.status === 'completed' || current.status === 'failed' || current.status === 'cancelled') {
      return Promise.resolve(current);
    }

    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      const unsub = this.subscribe((ev) => {
        if (ev.jobId !== jobId) return;
        const job = ev.job ?? this.db.getJob(jobId);
        if (!job) return;
        if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
          if (timer) clearTimeout(timer);
          unsub();
          resolve(job);
        }
      });

      timer = setTimeout(() => {
        unsub();
        reject(new Error(`Timed out waiting for job ${jobId} after ${timeoutMs}ms`));
      }, timeoutMs);
    });
  }

  private pumpQueue(): void {
    const limit = Math.max(1, this.concurrency);
    while (this.activeJobs.size < limit && this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift()!;
      if (this.cancelledJobs.has(next.jobId)) continue;
      this.activeJobs.add(next.jobId);
      void this.executeJob(next.jobId, next.input).finally(() => {
        this.activeJobs.delete(next.jobId);
        this.pumpQueue();
      });
    }
  }

  private buildProfileAiConfig(
    profileId: string | undefined,
    shared: {
      airGapMode: boolean;
      proxyUrl?: string;
      fallbackChain?: Array<Omit<ReturnType<typeof resolveAiConfigFromEnv>, 'fallbackProvider' | 'fallbackChain'>>;
    }
  ): ReturnType<typeof resolveAiConfigFromEnv> | undefined {
    const profiles = this.db.getSetting<Array<{
      id: string;
      provider: string;
      model: string;
      fastModel?: string;
      baseUrl?: string;
      temperature?: number;
      maxOutputTokens?: number;
      timeoutSec?: number;
      privacyFirewall?: boolean;
    }>>('ai.profiles', []) ?? [];
    const profile = profileId ? profiles.find((p) => p.id === profileId) : undefined;
    if (!profile) return undefined;

    const envPrefix = `CODEPULSE_PROFILE_${profile.id.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
    const profileApiKey = process.env[`${envPrefix}_KEY`] || undefined;
    let customHeaders: Record<string, string> | undefined;
    const rawHeaders = process.env[`${envPrefix}_HEADERS`];
    if (rawHeaders) {
      try {
        customHeaders = JSON.parse(rawHeaders) as Record<string, string>;
      } catch {
        // Ignore malformed headers
      }
    }

    return resolveAiConfigFromEnv({
      provider: profile.provider as ReturnType<typeof resolveAiConfigFromEnv>['provider'],
      model: profile.model,
      ...(profile.fastModel ? { fastModel: profile.fastModel } : {}),
      ...(profile.baseUrl ? { baseUrl: profile.baseUrl } : {}),
      ...(profileApiKey ? { apiKey: profileApiKey } : {}),
      ...(profile.temperature !== undefined ? { temperature: profile.temperature } : {}),
      ...(profile.maxOutputTokens ? { maxOutputTokens: profile.maxOutputTokens } : {}),
      ...(customHeaders ? { customHeaders } : {}),
      timeoutMs: (profile.timeoutSec ?? 90) * 1000,
      airGapMode: shared.airGapMode,
      proxyUrl: shared.proxyUrl,
      privacyFirewall: profile.privacyFirewall !== false,
      ...(shared.fallbackChain?.length ? { fallbackChain: shared.fallbackChain } : {})
    });
  }

  private createAiClientsFromSettings(jobOverrides?: {
    profileId?: string;
    discoveryProfileId?: string;
    verifierProfileId?: string;
    autofixProfileId?: string;
  }): {
    primary: ByokAiClient;
    byStage: { discovery: ByokAiClient; verifier: ByokAiClient; autofix: ByokAiClient };
  } {
    const airGapMode = this.db.getSetting<boolean>('network.airGapMode', false) === true;
    const proxyUrl = this.db.getSetting<string>('network.proxyUrl', '') || undefined;
    const privacyFirewall = this.db.getSetting<boolean>('ai.privacyFirewall', true) !== false;
    const fallbackChainIds = this.db.getSetting<string[]>('ai.fallbackChain', []) ?? [];

    const fallbackConfigs: Array<Omit<ReturnType<typeof resolveAiConfigFromEnv>, 'fallbackProvider' | 'fallbackChain'>> = [];
    for (const fid of fallbackChainIds) {
      const cfg = this.buildProfileAiConfig(fid, { airGapMode, proxyUrl });
      if (cfg) {
        const { fallbackProvider: _fp, fallbackChain: _fc, ...plain } = cfg;
        fallbackConfigs.push(plain);
      }
    }

    const activeProfileId = jobOverrides?.profileId || this.db.getSetting<string>('ai.activeProfileId', '');
    const activeCfg = this.buildProfileAiConfig(activeProfileId, {
      airGapMode,
      proxyUrl,
      fallbackChain: fallbackConfigs
    });

    const savedProvider = this.db.getSetting<string>('ai.provider');
    const savedModel = this.db.getSetting<string>('ai.model');
    const savedFastModel = this.db.getSetting<string>('ai.fastModel');
    const savedBaseUrl = this.db.getSetting<string>('ai.baseUrl');
    const timeoutSec = this.db.getSetting<number>('ai.timeoutSec', 90) ?? 90;
    const savedFallbackProvider = this.db.getSetting<string>('ai.fallbackProvider');
    const savedFallbackModel = this.db.getSetting<string>('ai.fallbackModel');

    const primaryConfig =
      activeCfg ??
      resolveAiConfigFromEnv({
        ...(savedProvider ? { provider: savedProvider as ReturnType<typeof resolveAiConfigFromEnv>['provider'] } : {}),
        ...(savedModel ? { model: savedModel } : {}),
        ...(savedFastModel ? { fastModel: savedFastModel } : {}),
        ...(savedBaseUrl ? { baseUrl: savedBaseUrl } : {}),
        timeoutMs: timeoutSec * 1000,
        airGapMode,
        proxyUrl,
        privacyFirewall,
        ...(fallbackConfigs.length > 0 ? { fallbackChain: fallbackConfigs } : {}),
        ...(savedFallbackProvider
          ? {
              fallbackProvider: {
                provider: savedFallbackProvider as ReturnType<typeof resolveAiConfigFromEnv>['provider'],
                model: savedFallbackModel ?? savedModel ?? 'gemini-2.5-flash',
                privacyFirewall,
                airGapMode
              }
            }
          : {})
      });

    const primary = new ByokAiClient(primaryConfig);
    const stageRouting = this.db.getSetting<{
      discoveryProfileId?: string;
      verifierProfileId?: string;
      autofixProfileId?: string;
    }>('ai.stageRouting', {}) ?? {};

    const mkStageClient = (pid?: string): ByokAiClient => {
      if (!pid || pid === activeProfileId) return primary;
      const stageCfg = this.buildProfileAiConfig(pid, { airGapMode, proxyUrl, fallbackChain: fallbackConfigs });
      return stageCfg ? new ByokAiClient(stageCfg, primary.budgeter) : primary;
    };

    const discoveryPid = jobOverrides?.discoveryProfileId || (jobOverrides?.profileId ? undefined : stageRouting.discoveryProfileId);
    const verifierPid = jobOverrides?.verifierProfileId || stageRouting.verifierProfileId;
    const autofixPid = jobOverrides?.autofixProfileId || stageRouting.autofixProfileId;

    return {
      primary,
      byStage: {
        discovery: mkStageClient(discoveryPid),
        verifier: mkStageClient(verifierPid),
        autofix: mkStageClient(autofixPid)
      }
    };
  }

  private async executeJob(jobId: string, input: EnqueueScanInput): Promise<void> {
    const repoId = input.repoId!;
    const startMs = performance.now();
    const controller = new AbortController();
    this.jobControllers.set(jobId, controller);
    try {
      if (this.cancelledJobs.has(jobId)) {
        controller.abort();
        return;
      }

      const aiClients = this.createAiClientsFromSettings(input);
      const aiClient = aiClients.primary;
      const modelBadge = `${aiClients.byStage.discovery.config.provider}/${aiClients.byStage.discovery.config.model}`;
      const verifierBadge = `${aiClients.byStage.verifier.config.provider}/${aiClients.byStage.verifier.config.model}`;

      const started = this.db.updateJobProgress(jobId, {
        status: 'running',
        progress: 5,
        currentStep: `[${modelBadge}] Starting CodePulse pipeline...`
      });
      if (started) this.emitEvent({ type: 'job_updated', jobId, job: started });
      const explicitUserCap = this.db.getSetting<number>('ai.maxTokensPerJob');
      const enableOsv = this.db.getSetting<boolean>('scan.enableOsv', true) !== false;
      const enableRadar = this.db.getSetting<boolean>('scan.enableRadar', true) !== false;
      const includeSeoGeo = this.db.getSetting<boolean>('scan.includeSeoGeo', true) !== false;
      let output: ReviewOutput;

      if (input.target === 'main_full') {
        const res = await scanMainBranch(this.db, {
          repoId,
          repoPath: input.repoPath,
          jobId,
          mode: input.mode,
          auditDepth: input.auditDepth,
          resumeCheckpoint: input.resumeCheckpoint,
          executeTests: input.executeTests,
          enableExternalSast: input.enableExternalSast,
          enableOsv,
          enableRadar,
          includeSeoGeo,
          ...(typeof explicitUserCap === 'number' && explicitUserCap > 0 ? { explicitUserCap } : {}),
          aiClient,
          aiClientsByStage: aiClients.byStage,
          signal: controller.signal,
          onProgress: (progress, message) => {
            if (controller.signal.aborted || this.cancelledJobs.has(jobId)) return;
            const j = this.db.updateJobProgress(jobId, { progress, currentStep: message });
            if (j) {
              this.emitEvent({
                type: 'progress',
                jobId,
                job: j,
                progressEvent: {
                  timestamp: new Date().toISOString(),
                  jobId,
                  lane: 'main',
                  stage: '7-stage',
                  progress,
                  message
                }
              });
            }
          }
        });
        output = res.output;
      } else {
        output = await this.engine.runReview({
          repoId,
          repoPath: input.repoPath,
          target: input.target,
          mode: input.mode,
          auditDepth: input.auditDepth,
          executeTests: input.executeTests,
          baseRef: input.baseRef,
          headRef: input.headRef,
          directoryPath: input.directoryPath,
          enableExternalSast: input.enableExternalSast,
          enableOsv,
          ...(typeof explicitUserCap === 'number' && explicitUserCap > 0 ? { explicitUserCap } : {}),
          aiClient,
          aiClientsByStage: aiClients.byStage,
          signal: controller.signal,
          onEvent: (progressEvent) => {
            if (controller.signal.aborted || this.cancelledJobs.has(jobId)) return;
            const j = this.db.updateJobProgress(jobId, {
              progress: progressEvent.progress,
              currentStep: progressEvent.message
            });
            this.emitEvent({
              type: 'progress',
              jobId,
              job: j ?? undefined,
              progressEvent: { ...progressEvent, jobId }
            });
          }
        });
      }

      if (this.cancelledJobs.has(jobId) || controller.signal.aborted) return;

      if (output.pipelineMetrics) {
        output.pipelineMetrics.discoveryModel = output.pipelineMetrics.discoveryModel || modelBadge;
        output.pipelineMetrics.verifierModel = output.pipelineMetrics.verifierModel || verifierBadge;
      }

      this.db.saveFindings(jobId, repoId, output.findings);
      this.db.recordPulseScore({
        repoId,
        jobId,
        findings: output.findings
      });
      const tokensUsed = aiClient.budgeter.getUsedTokens();
      const costUsd = aiClient.budgeter.estimateCostUsd(aiClient.config.model);

      // Optional automated or one-shot Markdown persistence
      const outputRule = this.db.getOutputRuleForRepo(repoId);
      const shouldSaveMd = input.saveMarkdownOnce || Boolean(outputRule?.autoSave);
      if (shouldSaveMd) {
        const git = new GitAdapter(input.repoPath);
        const branch = (await git.isGitRepo()) ? await git.getCurrentBranch() : 'local';
        const repo = this.db.getRepo(repoId);
        const rawExportRoot =
          input.exportDir ??
          outputRule?.exportDir ??
          process.env.CODEPULSE_EXPORT_ROOT ??
          path.join(input.repoPath, 'reports');
        const exportRoot = path.isAbsolute(rawExportRoot)
          ? rawExportRoot
          : path.resolve(input.repoPath, rawExportRoot);
        await saveMarkdownReport({
          exportRoot,
          filenameTemplate: outputRule?.filenameTemplate ?? '{repo}-{branch}-{date}-{mode}.md',
          output,
          context: {
            repoName: repo?.name ?? path.basename(input.repoPath),
            branch,
            prNumber: input.prNumber,
            mode: input.mode,
            target: input.target
          }
        });
      }

      const completed = this.db.updateJobProgress(jobId, {
        status: 'completed',
        progress: 100,
        currentStep: 'Completed',
        verdict: output.verdict,
        mergeGatePassed: output.merge_gate.passed,
        summary: output.summary,
        result: output,
        tokensUsed,
        estimatedCostUsd: costUsd
      });
      if (completed) {
        this.emitEvent({ type: 'job_completed', jobId, job: completed });
        void this.telemetry
          .recordAndFlush({
            eventType: 'scan_completed',
            appVersion: this.appVersion,
            aiProvider: aiClient.config.provider,
            scanTarget: input.target,
            scanMode: input.mode,
            output,
            durationMs: performance.now() - startMs
          })
          .catch(() => undefined);
      }
    } catch (err) {
      if (this.cancelledJobs.has(jobId) || (err as Error).name === 'AbortError') {
        return;
      }
      const failed = this.db.updateJobProgress(jobId, {
        status: 'failed',
        currentStep: 'Failed',
        errorMessage: (err as Error).message
      });
      void writeLocalCrashLog({ component: 'scan-queue', error: err, detail: `mode=${input.mode} target=${input.target}` }).catch(() => undefined);
      if (failed) {
        this.emitEvent({ type: 'job_failed', jobId, job: failed });
        void this.telemetry
          .recordAndFlush({
            eventType: 'scan_failed',
            appVersion: this.appVersion,
            scanTarget: input.target,
            scanMode: input.mode,
            errorCode: 'SCAN_FAILED',
            durationMs: performance.now() - startMs
          })
          .catch(() => undefined);
      }
    } finally {
      this.jobControllers.delete(jobId);
      this.activeJobSignatures.delete(jobId);
    }
  }
}
