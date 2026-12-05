import type { UpdateStatusPayload } from '@codepulse-oss/web';

export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit?: boolean;
  on(event: string, listener: (...args: any[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(): void;
}

const DEFAULT_RELEASES_API = 'https://api.github.com/repos/ymorningstar/CodePulse/releases/latest';
const DEFAULT_RELEASES_PAGE = 'https://github.com/ymorningstar/CodePulse/releases/latest';

function isSemverNewer(candidate: string, current: string): boolean {
  const clean = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]!
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const a = clean(candidate);
  const b = clean(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff > 0) return true;
    if (diff < 0) return false;
  }
  return false;
}

/**
 * Smart In-App Auto-Updater state machine backed by `electron-updater` on Windows/Linux
 * and graceful GitHub Releases version checking (`manualDownloadOnly: true`) on unsigned macOS.
 */
export class DesktopUpdaterManager {
  private state: UpdateStatusPayload;
  private readonly listeners = new Set<(status: UpdateStatusPayload) => void>();

  constructor(
    currentVersion: string,
    private readonly updater: AutoUpdaterLike | null,
    private readonly isPackaged: boolean,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    this.state = {
      currentVersion,
      status: 'idle',
      isDesktop: true
    };

    if (this.updater && this.platform !== 'darwin') {
      this.updater.autoDownload = false;
      this.updater.autoInstallOnAppQuit = true;
      this.bindEvents(this.updater);
    }
  }

  private bindEvents(u: AutoUpdaterLike): void {
    u.on('checking-for-update', () => {
      this.updateState({ status: 'checking', errorMessage: undefined });
    });

    u.on('update-available', (info: { version?: string; releaseNotes?: string | Array<{ note?: string }> }) => {
      const notes =
        typeof info?.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info?.releaseNotes)
            ? info.releaseNotes.map((r) => r.note ?? '').join('\n')
            : undefined;
      this.updateState({
        status: 'available',
        latestVersion: info?.version,
        releaseNotes: notes,
        errorMessage: undefined
      });
    });

    u.on('update-not-available', () => {
      this.updateState({ status: 'up-to-date', downloadPercent: undefined, errorMessage: undefined });
    });

    u.on('download-progress', (progress: { percent?: number }) => {
      this.updateState({
        status: 'downloading',
        downloadPercent: Math.round(Number(progress?.percent ?? 0))
      });
    });

    u.on('update-downloaded', (info: { version?: string }) => {
      this.updateState({
        status: 'downloaded',
        latestVersion: info?.version ?? this.state.latestVersion,
        downloadPercent: 100
      });
    });

    u.on('error', (err: Error) => {
      const msg = err?.message ?? 'Update check failed';
      if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|404|Cannot find latest\.yml/i.test(msg)) {
        this.updateState({ status: 'up-to-date', errorMessage: undefined });
        return;
      }
      this.updateState({ status: 'error', errorMessage: msg });
    });
  }

  private updateState(patch: Partial<UpdateStatusPayload>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch {
        // ignore listener failure
      }
    }
  }

  subscribe(listener: (status: UpdateStatusPayload) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getStatus(): UpdateStatusPayload {
    return { ...this.state };
  }

  async checkForUpdates(): Promise<UpdateStatusPayload> {
    if (!this.isPackaged) {
      this.updateState({ status: 'up-to-date', errorMessage: undefined });
      return this.getStatus();
    }

    // Unsigned macOS (.app) builds cannot use Squirrel.Mac self-replacement: check GitHub Releases directly
    if (this.platform === 'darwin') {
      this.updateState({ status: 'checking', errorMessage: undefined });
      try {
        const res = await this.fetchImpl(DEFAULT_RELEASES_API, {
          headers: { 'User-Agent': `CodePulse/${this.state.currentVersion}` }
        });
        if (!res.ok) {
          this.updateState({ status: 'up-to-date', errorMessage: undefined });
          return this.getStatus();
        }
        const json = (await res.json()) as { tag_name?: string; body?: string; html_url?: string };
        const latest = (json.tag_name ?? '').replace(/^v/i, '');
        if (latest && isSemverNewer(latest, this.state.currentVersion)) {
          this.updateState({
            status: 'available',
            latestVersion: latest,
            releaseNotes: json.body?.slice(0, 600),
            manualDownloadOnly: true,
            releaseUrl: json.html_url || DEFAULT_RELEASES_PAGE,
            errorMessage: undefined
          });
        } else {
          this.updateState({ status: 'up-to-date', errorMessage: undefined });
        }
      } catch {
        this.updateState({ status: 'up-to-date', errorMessage: undefined });
      }
      return this.getStatus();
    }

    if (!this.updater) {
      this.updateState({ status: 'up-to-date', errorMessage: undefined });
      return this.getStatus();
    }

    this.updateState({ status: 'checking', errorMessage: undefined });
    try {
      await this.updater.checkForUpdates();
    } catch (err) {
      const msg = (err as Error)?.message ?? 'Update check failed';
      if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|404|Cannot find latest\.yml/i.test(msg)) {
        this.updateState({ status: 'up-to-date', errorMessage: undefined });
      } else {
        this.updateState({ status: 'error', errorMessage: msg });
      }
    }
    return this.getStatus();
  }

  async downloadUpdate(): Promise<UpdateStatusPayload> {
    if (this.platform === 'darwin') {
      return this.getStatus();
    }
    if (!this.updater || !this.isPackaged) {
      return this.getStatus();
    }
    this.updateState({ status: 'downloading', downloadPercent: 0 });
    try {
      await this.updater.downloadUpdate();
    } catch (err) {
      this.updateState({ status: 'error', errorMessage: (err as Error).message });
    }
    return this.getStatus();
  }

  installAndRestart(): void {
    if (this.platform === 'darwin') return;
    if (this.updater && this.isPackaged) {
      this.updater.quitAndInstall();
    }
  }
}
