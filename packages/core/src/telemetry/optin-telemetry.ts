import crypto from 'node:crypto';
import type { CodePulseDatabase } from '../db/database.js';
import type { ReviewFinding, ReviewOutput } from '../types/review.js';

declare const __CODEPULSE_TELEMETRY_ENDPOINT__: string | undefined;

const DEFAULT_TELEMETRY_ENDPOINT = 'https://codepulse-telemetry.codepulse-telemetry-ops.workers.dev';

function resolveTelemetryEndpoint(explicit?: string): string | undefined {
  if (explicit) return explicit;
  if (process.env.CODEPULSE_TELEMETRY_ENDPOINT) return process.env.CODEPULSE_TELEMETRY_ENDPOINT;
  if (typeof __CODEPULSE_TELEMETRY_ENDPOINT__ !== 'undefined' && __CODEPULSE_TELEMETRY_ENDPOINT__) {
    return __CODEPULSE_TELEMETRY_ENDPOINT__;
  }
  return DEFAULT_TELEMETRY_ENDPOINT;
}

export interface OptInTelemetryPayload {
  eventType: 'scan_completed' | 'scan_failed' | 'finding_dismissed' | 'app_heartbeat';
  installUuid: string;
  appVersion: string;
  osPlatform: string;
  uiLanguage: string;
  aiProvider: string;
  scanTarget?: string;
  scanMode?: string;
  totalFindings: number;
  severityCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  categoryCounts: Record<string, number>;
  dismissedRuleIds: string[];
  tokenSavingsPercent?: number;
  seoScore?: number;
  geoScore?: number;
  durationMs?: number;
  errorCode?: string;
  sentAt: string;
}

export interface LocalUsageSummary {
  optIn: boolean;
  installUuid: string;
  totalScans: number;
  totalFindings: number;
  severityCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  categoryCounts: Record<string, number>;
  lastPayload?: OptInTelemetryPayload | null;
}

/**
 * Privacy-First Opt-In Telemetry Manager.
 * Default state is STRICTLY disabled (`optIn = false`).
 * Strictly omits source code, file paths, repo names, URLs, credentials, and PII.
 */
export class TelemetryManager {
  constructor(private readonly db: CodePulseDatabase) {}

  isOptedIn(): boolean {
    return this.db.getSetting<boolean>('telemetry.optIn', false) === true;
  }

  setOptIn(enabled: boolean): void {
    this.db.setSetting('telemetry.optIn', Boolean(enabled));
  }

  hasCompletedConsent(): boolean {
    return this.db.getSetting<boolean>('onboarding.consentCompleted', false) === true;
  }

  setConsentCompleted(done = true): void {
    this.db.setSetting('onboarding.consentCompleted', Boolean(done));
  }

  getOrCreateInstallUuid(): string {
    const existing = this.db.getSetting<string>('telemetry.installUuid');
    if (existing) return existing;
    const generated = crypto.randomUUID();
    this.db.setSetting('telemetry.installUuid', generated);
    return generated;
  }

  getLocalStats(): LocalUsageSummary {
    const saved = this.db.getSetting<Partial<LocalUsageSummary>>('telemetry.localStats', {});
    return {
      optIn: this.isOptedIn(),
      installUuid: this.getOrCreateInstallUuid(),
      totalScans: saved?.totalScans ?? 0,
      totalFindings: saved?.totalFindings ?? 0,
      severityCounts: saved?.severityCounts ?? { critical: 0, high: 0, medium: 0, low: 0 },
      categoryCounts: saved?.categoryCounts ?? {},
      lastPayload: saved?.lastPayload ?? null
    };
  }

  /**
   * Construct a strictly sanitized, zero-code/zero-PII telemetry payload.
   */
  buildSanitizedPayload(input: {
    eventType: OptInTelemetryPayload['eventType'];
    appVersion: string;
    uiLanguage?: string;
    aiProvider?: string;
    scanTarget?: string;
    scanMode?: string;
    output?: ReviewOutput;
    dismissedRuleIds?: string[];
    tokenSavingsPercent?: number;
    durationMs?: number;
    errorCode?: string;
  }): OptInTelemetryPayload {
    const sev = { critical: 0, high: 0, medium: 0, low: 0 };
    const cats: Record<string, number> = {};
    const findings: ReviewFinding[] = input.output?.findings ?? [];

    for (const f of findings) {
      if (f.severity === 'critical') sev.critical++;
      else if (f.severity === 'high') sev.high++;
      else if (f.severity === 'medium') sev.medium++;
      else sev.low++;
      cats[f.category] = (cats[f.category] ?? 0) + 1;
    }

    const payload: OptInTelemetryPayload = {
      eventType: input.eventType,
      installUuid: this.getOrCreateInstallUuid(),
      appVersion: String(input.appVersion || '1.1.0').slice(0, 32),
      osPlatform: process.platform,
      uiLanguage: String(input.uiLanguage || this.db.getSetting<string>('ui.language') || 'en').slice(0, 8),
      aiProvider: String(input.aiProvider || this.db.getSetting<string>('ai.provider') || 'none').slice(0, 32),
      ...(input.scanTarget ? { scanTarget: String(input.scanTarget).slice(0, 32) } : {}),
      ...(input.scanMode ? { scanMode: String(input.scanMode).slice(0, 32) } : {}),
      totalFindings: findings.length,
      severityCounts: sev,
      categoryCounts: cats,
      dismissedRuleIds: (input.dismissedRuleIds ?? []).slice(0, 50).map((r) => String(r).slice(0, 64)),
      ...(input.tokenSavingsPercent !== undefined ? { tokenSavingsPercent: input.tokenSavingsPercent } : {}),
      ...(input.output?.seoScore !== undefined ? { seoScore: input.output.seoScore } : {}),
      ...(input.output?.geoScore !== undefined ? { geoScore: input.output.geoScore } : {}),
      ...(input.durationMs !== undefined ? { durationMs: Math.round(input.durationMs) } : {}),
      ...(input.errorCode ? { errorCode: String(input.errorCode).slice(0, 64) } : {}),
      sentAt: new Date().toISOString()
    };
    return payload;
  }

  /**
   * Update local aggregate counters and POST to configured endpoint ONLY if `optIn === true`.
   */
  async recordAndFlush(
    input: Parameters<TelemetryManager['buildSanitizedPayload']>[0],
    options: { endpoint?: string; fetchImpl?: typeof fetch } = {}
  ): Promise<{ payload: OptInTelemetryPayload; sent: boolean }> {
    const payload = this.buildSanitizedPayload(input);
    const stats = this.getLocalStats();

    const mergedCats = { ...stats.categoryCounts };
    for (const [k, v] of Object.entries(payload.categoryCounts)) {
      mergedCats[k] = (mergedCats[k] ?? 0) + v;
    }

    const updatedStats: Partial<LocalUsageSummary> = {
      totalScans: stats.totalScans + (input.eventType === 'scan_completed' ? 1 : 0),
      totalFindings: stats.totalFindings + payload.totalFindings,
      severityCounts: {
        critical: stats.severityCounts.critical + payload.severityCounts.critical,
        high: stats.severityCounts.high + payload.severityCounts.high,
        medium: stats.severityCounts.medium + payload.severityCounts.medium,
        low: stats.severityCounts.low + payload.severityCounts.low
      },
      categoryCounts: mergedCats,
      lastPayload: payload
    };
    this.db.setSetting('telemetry.localStats', updatedStats);

    const endpoint = resolveTelemetryEndpoint(options.endpoint);
    if (!this.isOptedIn() || !endpoint) {
      return { payload, sent: false };
    }

    try {
      const fn = options.fetchImpl ?? fetch;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      await fn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      }).finally(() => clearTimeout(timer));
      return { payload, sent: true };
    } catch {
      // Fail silently — telemetry must never disrupt user workflows
      return { payload, sent: false };
    }
  }
}
