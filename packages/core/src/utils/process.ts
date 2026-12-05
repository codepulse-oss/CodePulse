import spawn from 'cross-spawn';
import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  stdin?: string;
  maxOutputBytes?: number;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/**
 * Kill a process tree safely on Windows (taskkill /T /F) and POSIX (process group kill).
 */
export async function killProcessTree(pid: number | undefined): Promise<void> {
  if (!pid || pid <= 0) return;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5000
      });
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Process already exited
      }
    }
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
    await new Promise((r) => setTimeout(r, 250));
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already exited
    }
  }
}

/**
 * Execute an external CLI command safely across Windows 10/11 and Linux/macOS
 * without shell injection or hanging child processes.
 */
export function runCommand(
  command: string,
  args: string[],
  options: CommandOptions = {}
): Promise<CommandResult> {
  const {
    cwd = process.cwd(),
    env = process.env,
    timeoutMs = 60_000,
    stdin,
    maxOutputBytes = 8 * 1024 * 1024
  } = options;

  if (!command || command.includes('\0')) {
    return Promise.reject(new Error('Invalid executable command'));
  }
  const safeCommand = path.isAbsolute(command) ? path.resolve(command) : command;
  const resolvedCwdAbs = path.resolve(cwd);
  let safeCwd = resolvedCwdAbs;
  try {
    safeCwd = fsSync.realpathSync(resolvedCwdAbs);
  } catch {
    safeCwd = resolvedCwdAbs;
  }

  return new Promise((resolve, reject) => {
    const child = spawn(safeCommand, args, {
      cwd: safeCwd,
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    let timedOut = false;

    const timer = timeoutMs > 0
      ? setTimeout(async () => {
          timedOut = true;
          await killProcessTree(child.pid);
        }, timeoutMs)
      : null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
    };

    const appendChunk = (target: Buffer[], chunk: Buffer) => {
      if (totalBytes >= maxOutputBytes) return;
      const remaining = maxOutputBytes - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      target.push(slice);
      totalBytes += slice.length;
    };

    child.stdout?.on('data', (chunk: Buffer) => appendChunk(stdoutChunks, chunk));
    child.stderr?.on('data', (chunk: Buffer) => appendChunk(stderrChunks, chunk));

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        exitCode: code ?? (timedOut ? 124 : 1),
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        timedOut
      });
    });

    if (stdin !== undefined && child.stdin) {
      child.stdin.write(stdin);
      child.stdin.end();
    } else if (child.stdin) {
      child.stdin.end();
    }
  });
}

/**
 * Check if a binary exists on PATH in a cross-platform way.
 */
export async function commandExists(command: string): Promise<boolean> {
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const res = await runCommand(checker, [command], { timeoutMs: 3000 });
    return res.exitCode === 0 && res.stdout.trim().length > 0;
  } catch {
    return false;
  }
}
