import fs from 'node:fs';
import path from 'node:path';
import type { EventEmitter } from 'node:events';
import type { UpdateStatusPayload } from '@codepulse-oss/web';

export interface UpdaterLike extends EventEmitter {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface PersistedUpdaterState {
  downloadedVersion?: string;
  downloadedFilePath?: string;
  lastInstallAttemptVersion?: string;
  lastInstallAttemptAt?: number;
  consecutiveFailures?: number;
  lastError?: string;
}

export interface DesktopUpdaterOptions {
  stateFilePath?: string;
  onBeforeInstall?: () => void;
  onOpenPath?: (filePath: string) => Promise<string> | Promise<void> | void;
  env?: NodeJS.ProcessEnv;
}

type UpdateListener = (status: UpdateStatusPayload) => void;

export type FetchLike = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown> }>;

const GITHUB_RELEASES_API = 'https://api.github.com/repos/codepulse-oss/CodePulse/releases/latest';
const GITHUB_RELEASES_URL = 'https://github.com/codepulse-oss/CodePulse/releases';
const LOOP_WINDOW_MS = 10 * 60 * 1000;

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split(/[-+]/)[0]!.split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split(/[-+]/)[0]!.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export class DesktopUpdaterManager {
  private status: UpdateStatusPayload;
  private listeners = new Set<UpdateListener>();
  private activeDownloadPromise: Promise<UpdateStatusPayload> | null = null;
  private persisted: PersistedUpdaterState = {};
  private readonly isPortable: boolean;
  private readonly stateFilePath?: string;
  private readonly onBeforeInstall?: () => void;
  private readonly onOpenPath?: (filePath: string) => Promise<string> | Promise<void> | void;

  constructor(
    private readonly currentVersion: string,
    private readonly updater: UpdaterLike | null,
    private readonly isPackaged: boolean,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly fetchFn: FetchLike = (u, i) => fetch(u, i),
    private readonly options: DesktopUpdaterOptions = {}
  ) {
    const env = options.env ?? process.env;
    this.isPortable = this.platform === 'win32' && Boolean(env.PORTABLE_EXECUTABLE_DIR);
    this.stateFilePath = options.stateFilePath;
    this.onBeforeInstall = options.onBeforeInstall;
    this.onOpenPath = options.onOpenPath;

    this.loadPersistedState();

    this.status = {
      currentVersion,
      status: 'idle',
      isDesktop: true,
      ...(this.isPortable ? { isPortable: true, manualDownloadOnly: true } : {}),
      ...(this.persisted.downloadedFilePath && fs.existsSync(this.persisted.downloadedFilePath)
        ? { downloadedFilePath: this.persisted.downloadedFilePath }
        : {})
    };

    // If a previous install attempt matches a newer version and we rebooted into an older one quickly,
    // prevent infinite re-download/reinstall loops and surface the cached installer button.
    if (
      this.persisted.lastInstallAttemptVersion &&
      compareSemver(this.currentVersion, this.persisted.lastInstallAttemptVersion) >= 0
    ) {
      // Previous update succeeded! Clear loop counter cleanly.
      this.persisted = {
        ...this.persisted,
        lastInstallAttemptVersion: undefined,
        lastInstallAttemptAt: undefined,
        consecutiveFailures: 0,
        lastError: undefined
      };
      this.savePersistedState();
    } else if (
      this.persisted.lastInstallAttemptVersion &&
      this.persisted.lastInstallAttemptAt &&
      Date.now() - this.persisted.lastInstallAttemptAt < LOOP_WINDOW_MS &&
      (this.persisted.consecutiveFailures ?? 0) >= 2
    ) {
      this.status.loopDetected = true;
    }

    if (this.updater) {
      // Never allow electron-updater to silently bypass our idempotent state machine & loop guard
      this.updater.autoDownload = false;
      this.updater.autoInstallOnAppQuit = false;
      this.bindEvents(this.updater);
    }
  }

  private loadPersistedState(): void {
    if (!this.stateFilePath) return;
    try {
      if (fs.existsSync(this.stateFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8')) as PersistedUpdaterState;
        if (raw && typeof raw === 'object') {
          this.persisted = raw;
        }
      }
    } catch {
      this.persisted = {};
    }
  }

  private savePersistedState(): void {
    if (!this.stateFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      fs.writeFileSync(this.stateFilePath, JSON.stringify(this.persisted, null, 2), 'utf8');
    } catch {
      // Ignore state persistence disk errors
    }
  }

  private bindEvents(updater: UpdaterLike): void {
    updater.on('checking-for-update', () => {
      this.update({ status: 'checking', errorMessage: undefined });
    });

    updater.on('update-available', (info: { version?: string; releaseNotes?: string | Array<{ note?: string }> }) => {
      const notes =
        typeof info?.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info?.releaseNotes)
            ? info.releaseNotes.map((r) => r.note ?? '').join('\n')
            : undefined;
      const latestVersion = info?.version;
      const loopDetected = Boolean(
        latestVersion &&
          this.persisted.lastInstallAttemptVersion === latestVersion &&
          this.persisted.lastInstallAttemptAt &&
          Date.now() - this.persisted.lastInstallAttemptAt < LOOP_WINDOW_MS &&
          (this.persisted.consecutiveFailures ?? 0) >= 2
      );
      const cachedReady = Boolean(
        latestVersion &&
          this.persisted.downloadedVersion === latestVersion &&
          this.persisted.downloadedFilePath &&
          fs.existsSync(this.persisted.downloadedFilePath)
      );
      this.update({
        status: cachedReady ? 'downloaded' : 'available',
        latestVersion,
        releaseNotes: notes,
        releaseUrl: latestVersion ? `${GITHUB_RELEASES_URL}/tag/v${latestVersion.replace(/^v/i, '')}` : GITHUB_RELEASES_URL,
        manualDownloadOnly: this.isPortable ? true : undefined,
        isPortable: this.isPortable ? true : undefined,
        loopDetected,
        ...(cachedReady
          ? { downloadPercent: 100, downloadedFilePath: this.persisted.downloadedFilePath }
          : {}),
        errorMessage: loopDetected
          ? `Repeated installer restarts detected for v${latestVersion}. Launch the cached installer manually or close background locks.`
          : undefined
      });
    });

    updater.on('update-not-available', () => {
      this.update({ status: 'up-to-date', downloadPercent: undefined, errorMessage: undefined, loopDetected: false });
    });

    updater.on('download-progress', (progress: { percent?: number }) => {
      this.update({
        status: 'downloading',
        downloadPercent: Math.round(progress?.percent ?? 0)
      });
    });

    updater.on('update-downloaded', (info: { version?: string; downloadedFile?: string }) => {
      const latestVersion = info?.version ?? this.status.latestVersion;
      const downloadedFilePath = info?.downloadedFile ?? this.status.downloadedFilePath ?? this.persisted.downloadedFilePath;
      if (downloadedFilePath || latestVersion) {
        this.persisted = {
          ...this.persisted,
          ...(latestVersion ? { downloadedVersion: latestVersion } : {}),
          ...(downloadedFilePath ? { downloadedFilePath } : {})
        };
        this.savePersistedState();
      }
      this.update({
        status: 'downloaded',
        latestVersion,
        downloadedFilePath,
        downloadPercent: 100,
        errorMessage: undefined
      });
    });

    updater.on('error', (err: Error) => {
      const msg = err?.message ?? 'Update error';
      this.persisted = { ...this.persisted, lastError: msg };
      this.savePersistedState();
      // Gracefully ignore missing release/404/offline network noise unless user explicitly asked
      if (/404|Cannot find latest|ENOTFOUND|ECONNREFUSED|ERR_NAME_NOT_RESOLVED|net::/i.test(msg)) {
        this.update({
          status: 'up-to-date',
          errorMessage: undefined
        });
        return;
      }
      this.update({
        status: 'error',
        errorMessage: msg
      });
    });
  }

  private update(patch: Partial<UpdateStatusPayload>): UpdateStatusPayload {
    this.status = {
      ...this.status,
      ...patch,
      currentVersion: this.currentVersion,
      isDesktop: true
    };
    for (const listener of this.listeners) {
      listener(this.status);
    }
    return this.status;
  }

  getStatus(): UpdateStatusPayload {
    return { ...this.status };
  }

  getDownloadedInstallerPath(): string | undefined {
    const candidate = this.status.downloadedFilePath || this.persisted.downloadedFilePath;
    if (candidate && fs.existsSync(candidate)) return candidate;
    return undefined;
  }

  subscribe(listener: UpdateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async checkForUpdates(): Promise<UpdateStatusPayload> {
    if (!this.isPackaged) {
      return this.update({
        status: 'up-to-date',
        errorMessage: 'Running unpacked dev build — auto-update checks GitHub Releases in packaged builds.'
      });
    }

    // Unsigned macOS or Windows Portable (.exe) -> non-looping GitHub Release check
    if (this.platform === 'darwin' || this.isPortable || !this.updater) {
      this.update({
        status: 'checking',
        errorMessage: undefined,
        manualDownloadOnly: true,
        ...(this.isPortable ? { isPortable: true } : {})
      });
      try {
        const res = await this.fetchFn(GITHUB_RELEASES_API, {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CodePulse-Desktop' },
          signal: AbortSignal.timeout(8_000)
        });
        if (!res.ok) {
          return this.update({ status: 'up-to-date', errorMessage: undefined, manualDownloadOnly: true });
        }
        const json = (await res.json()) as { tag_name?: string; body?: string; html_url?: string };
        const latest = String(json.tag_name ?? '').replace(/^v/i, '').trim();
        if (latest && compareSemver(latest, this.currentVersion) > 0) {
          return this.update({
            status: 'available',
            latestVersion: latest,
            releaseNotes:
              (this.isPortable
                ? 'Portable Windows build cannot self-overwrite in place. Download the latest release or use the NSIS installer.'
                : 'Click "Download Release" to get the latest build from GitHub Releases.') +
              (json.body ? `\n\n${json.body.slice(0, 600)}` : ''),
            manualDownloadOnly: true,
            isPortable: this.isPortable ? true : undefined,
            releaseUrl: json.html_url || `${GITHUB_RELEASES_URL}/tag/v${latest}`
          });
        }
        return this.update({
          status: 'up-to-date',
          latestVersion: latest || this.currentVersion,
          manualDownloadOnly: true,
          ...(this.isPortable ? { isPortable: true } : {})
        });
      } catch {
        return this.update({ status: 'up-to-date', errorMessage: undefined, manualDownloadOnly: true });
      }
    }

    this.update({ status: 'checking', errorMessage: undefined });
    try {
      await this.updater.checkForUpdates();
    } catch (err) {
      const msg = (err as Error).message;
      if (/404|Cannot find latest|ENOTFOUND|net::/i.test(msg)) {
        return this.update({ status: 'up-to-date', errorMessage: undefined });
      }
      return this.update({ status: 'error', errorMessage: msg });
    }
    return this.getStatus();
  }

  async downloadUpdate(): Promise<UpdateStatusPayload> {
    if (!this.updater || !this.isPackaged || this.isPortable || this.status.manualDownloadOnly) {
      return this.update({
        status: this.status.manualDownloadOnly ? 'available' : 'up-to-date',
        releaseUrl: this.status.releaseUrl || GITHUB_RELEASES_URL
      });
    }

    if (this.status.loopDetected) {
      return this.getStatus();
    }

    // Idempotent guard: already downloaded for the target version
    if (
      this.status.status === 'downloaded' &&
      (!this.status.latestVersion || this.persisted.downloadedVersion === this.status.latestVersion || !this.persisted.downloadedVersion)
    ) {
      return this.getStatus();
    }

    // Idempotent guard: return active in-flight download rather than spawning parallel downloads
    if (this.activeDownloadPromise) {
      return this.activeDownloadPromise;
    }

    this.update({ status: 'downloading', downloadPercent: 0, errorMessage: undefined });
    this.activeDownloadPromise = (async () => {
      try {
        await this.updater!.downloadUpdate();
      } catch (err) {
        this.update({ status: 'error', errorMessage: (err as Error).message });
      } finally {
        this.activeDownloadPromise = null;
      }
      return this.getStatus();
    })();
    return this.activeDownloadPromise;
  }

  installAndRestart(): void {
    if (!this.updater || !this.isPackaged || this.isPortable || this.status.manualDownloadOnly) {
      return;
    }
    const targetVersion = this.status.latestVersion || this.persisted.downloadedVersion;
    const isRepeat =
      Boolean(targetVersion && this.persisted.lastInstallAttemptVersion === targetVersion) &&
      Boolean(this.persisted.lastInstallAttemptAt && Date.now() - this.persisted.lastInstallAttemptAt < LOOP_WINDOW_MS);
    const nextFailures = isRepeat ? (this.persisted.consecutiveFailures ?? 0) + 1 : 1;
    this.persisted = {
      ...this.persisted,
      lastInstallAttemptVersion: targetVersion,
      lastInstallAttemptAt: Date.now(),
      consecutiveFailures: nextFailures
    };
    this.savePersistedState();

    // Release Tray, UtilityProcess worker & BrowserWindow file locks synchronously before NSIS runs
    try {
      this.onBeforeInstall?.();
    } catch {
      // Never block installer invocation on cleanup warning
    }
    this.updater.quitAndInstall(false, true);
  }

  async openCachedInstaller(): Promise<boolean> {
    const installerPath = this.getDownloadedInstallerPath();
    if (!installerPath || !this.onOpenPath) return false;
    try {
      this.onBeforeInstall?.();
    } catch {
      // Ignore pre-launch cleanup warning
    }
    await this.onOpenPath(installerPath);
    return true;
  }
}
