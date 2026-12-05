import type { UpdateStatusPayload } from '@codepulse/web';

export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit?: boolean;
  on(event: string, listener: (...args: any[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(): void;
}

/**
 * Smart In-App Auto-Updater state machine backed by `electron-updater`
 * (or an injected mock for unit testing). Never auto-downloads without consent
 * (`autoDownload = false`) and degrades gracefully when offline or unpackaged.
 */
export class DesktopUpdaterManager {
  private state: UpdateStatusPayload;
  private readonly listeners = new Set<(status: UpdateStatusPayload) => void>();

  constructor(
    currentVersion: string,
    private readonly updater: AutoUpdaterLike | null,
    private readonly isPackaged: boolean
  ) {
    this.state = {
      currentVersion,
      status: 'idle',
      isDesktop: true
    };

    if (this.updater) {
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
      // Gracefully show up-to-date when offline / no published latest.yml yet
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
    if (!this.updater || !this.isPackaged) {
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
    if (this.updater && this.isPackaged) {
      this.updater.quitAndInstall();
    }
  }
}
