import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export interface WorkerPidRecord {
  pid: number;
  startedAt?: number;
}

export interface StaleWorkerCleanupResult {
  found: boolean;
  pid?: number;
  killed: boolean;
  alreadyDead?: boolean;
  usedForceKill?: boolean;
}

export function defaultSleepSync(ms: number): void {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      // Fallback spin wait only when SharedArrayBuffer is disabled
    }
  }
}

/**
 * Retry Chromium's single-instance named-pipe lock briefly on startup so fast
 * Task Manager kills or quit-and-reopen transitions do not exit silently.
 */
export function acquireSingleInstanceLockWithRetry(
  tryAcquire: () => boolean,
  options?: {
    maxAttempts?: number;
    retryDelayMs?: number;
    sleepSyncFn?: (ms: number) => void;
  }
): boolean {
  const maxAttempts = Math.max(1, Math.min(20, options?.maxAttempts ?? 6));
  const retryDelayMs = Math.max(10, Math.min(2000, options?.retryDelayMs ?? 150));
  const sleep = options?.sleepSyncFn ?? defaultSleepSync;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (tryAcquire()) {
      return true;
    }
    if (attempt < maxAttempts) {
      sleep(retryDelayMs);
    }
  }
  return false;
}

export function formatWorkerPidPayload(pid: number, startedAt = Date.now()): string {
  return JSON.stringify({ pid, startedAt });
}

export function parseWorkerPidFile(raw: string): WorkerPidRecord | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const pid = Number(trimmed);
    return Number.isInteger(pid) && pid > 1 ? { pid } : null;
  }
  try {
    const parsed = JSON.parse(trimmed) as { pid?: unknown; startedAt?: unknown };
    const pid = Number(parsed?.pid);
    if (!Number.isInteger(pid) || pid <= 1) return null;
    const startedAt = typeof parsed?.startedAt === 'number' && Number.isFinite(parsed.startedAt) ? parsed.startedAt : undefined;
    return startedAt !== undefined ? { pid, startedAt } : { pid };
  } catch {
    return null;
  }
}

export function isProcessAlive(pid: number, killFn: typeof process.kill = process.kill): boolean {
  try {
    killFn(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

/**
 * Clean up an orphaned engine-worker.pid left behind by an unclean kill.
 * Waits for process exit after SIGTERM and falls back to forced process-tree
 * termination (`taskkill /PID <pid> /T /F` on win32) before unlinking the PID file.
 */
export function cleanupStaleEngineWorkerPid(
  pidFilePath: string,
  options?: {
    currentPid?: number;
    timeoutMs?: number;
    pollIntervalMs?: number;
    platform?: NodeJS.Platform;
    killFn?: typeof process.kill;
    execFileSyncFn?: typeof execFileSync;
    sleepSyncFn?: (ms: number) => void;
  }
): StaleWorkerCleanupResult {
  try {
    if (!fs.existsSync(pidFilePath)) {
      return { found: false, killed: false };
    }
    const raw = fs.readFileSync(pidFilePath, 'utf8');
    const parsed = parseWorkerPidFile(raw);
    const currentPid = options?.currentPid ?? process.pid;
    const killFn = options?.killFn ?? process.kill;
    const execSync = options?.execFileSyncFn ?? execFileSync;
    const sleep = options?.sleepSyncFn ?? defaultSleepSync;
    const platform = options?.platform ?? process.platform;
    const timeoutMs = Math.max(0, options?.timeoutMs ?? 1500);
    const pollIntervalMs = Math.max(20, options?.pollIntervalMs ?? 100);

    if (!parsed || parsed.pid === currentPid) {
      fs.rmSync(pidFilePath, { force: true });
      return { found: true, pid: parsed?.pid, killed: false, alreadyDead: true };
    }

    const pid = parsed.pid;
    if (!isProcessAlive(pid, killFn)) {
      fs.rmSync(pidFilePath, { force: true });
      return { found: true, pid, killed: false, alreadyDead: true };
    }

    try {
      killFn(pid);
    } catch {
      // Fall through to polling / force kill if permission or partial exit occurred
    }

    const deadline = Date.now() + timeoutMs;
    while (isProcessAlive(pid, killFn) && Date.now() < deadline) {
      sleep(Math.min(pollIntervalMs, Math.max(10, deadline - Date.now())));
    }

    let usedForceKill = false;
    if (isProcessAlive(pid, killFn)) {
      usedForceKill = true;
      try {
        if (platform === 'win32') {
          execSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
            timeout: 3000,
            stdio: 'ignore',
            windowsHide: true
          });
        } else {
          killFn(pid, 'SIGKILL');
        }
      } catch {
        // Ignore taskkill errors when process exits mid-command
      }
      sleep(120);
    }

    fs.rmSync(pidFilePath, { force: true });
    return {
      found: true,
      pid,
      killed: true,
      ...(usedForceKill ? { usedForceKill: true } : {})
    };
  } catch {
    try {
      fs.rmSync(pidFilePath, { force: true });
    } catch {
      // Ignore PID file unlink errors
    }
    return { found: false, killed: false };
  }
}
