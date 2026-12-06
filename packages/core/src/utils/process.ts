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

export const SAFE_DEVELOPER_ALLOWLIST = [
  'npm',
  'npx',
  'node',
  'git',
  'tsc',
  'eslint',
  'vitest',
  'jest',
  'pytest',
  'go',
  'cargo',
  'codepulse'
] as const;

export const TERMINAL_PRESETS = [
  { id: 'git-status', label: 'git status -s', command: 'git status -s' },
  { id: 'git-log', label: 'git log -n 8', command: 'git log --oneline -n 8' },
  { id: 'npm-test', label: 'npm test', command: 'npm test' },
  { id: 'tsc-check', label: 'npx tsc --noEmit', command: 'npx tsc --noEmit' },
  { id: 'codepulse-doctor', label: 'codepulse doctor', command: 'codepulse doctor' }
] as const;

const ALLOWED_TERMINAL_SET = new Set<string>(SAFE_DEVELOPER_ALLOWLIST);
const FORBIDDEN_TERMINAL_METACHARS_RE = /[;&|`$<>\r\n\\]/;
const BANNED_DANGEROUS_FLAGS = new Set(['-e', '--eval', '-p', '--print', 'push', 'force-push', 'clean', 'reset']);

const RESOLVED_BINARY_MAP = new Map<string, string>([
  ['npm', process.platform === 'win32' ? 'npm.cmd' : 'npm'],
  ['npx', process.platform === 'win32' ? 'npx.cmd' : 'npx'],
  ['node', process.execPath],
  ['git', 'git'],
  ['tsc', 'tsc'],
  ['eslint', 'eslint'],
  ['vitest', 'vitest'],
  ['jest', 'jest'],
  ['pytest', 'pytest'],
  ['go', 'go'],
  ['cargo', 'cargo'],
  ['codepulse', 'codepulse']
]);

/**
 * Validate and tokenize a safe developer terminal command using the strict binary allowlist,
 * blocking shell metacharacters, path traversal, and dangerous eval/mutating flags.
 */
export function parseSafeDeveloperCommand(raw: string): { bin: string; args: string[]; commandName: string } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Command is empty.');
  if (FORBIDDEN_TERMINAL_METACHARS_RE.test(trimmed)) {
    throw new Error('Shell metacharacters (;, &, |, `, $, <, >) are blocked for security.');
  }

  const tokens =
    trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) =>
      (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t
    ) ?? [];

  const binRaw = (tokens[0] ?? '').toLowerCase();
  const args = tokens.slice(1);
  if (!ALLOWED_TERMINAL_SET.has(binRaw)) {
    throw new Error(
      `Command "${binRaw}" is not in the safe developer allowlist (${SAFE_DEVELOPER_ALLOWLIST.join(', ')}).`
    );
  }
  for (const arg of args) {
    if (arg.includes('..') || FORBIDDEN_TERMINAL_METACHARS_RE.test(arg)) {
      throw new Error(`Unsafe argument "${arg}" blocked.`);
    }
    if (BANNED_DANGEROUS_FLAGS.has(arg.toLowerCase()) && (binRaw === 'node' || binRaw === 'git')) {
      throw new Error(`Mutating or inline-eval flag "${arg}" is blocked in Cockpit terminal.`);
    }
  }
  if (binRaw === 'npm' && args[0] === 'publish') {
    throw new Error('`npm publish` is blocked inside the Cockpit terminal.');
  }

  const resolvedBin = RESOLVED_BINARY_MAP.get(binRaw);
  if (!resolvedBin) {
    throw new Error(`Command "${binRaw}" is not in the safe developer allowlist.`);
  }

  return { bin: resolvedBin, args, commandName: binRaw };
}
