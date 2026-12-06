import type { FastifyInstance } from 'fastify';
import { maskSecrets, runCommand } from '@codepulse-oss/core';
import type { WebServerContext } from './context.js';

const ALLOWED_TERMINAL_BINARIES = new Set([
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
]);

const FORBIDDEN_METACHARS_RE = /[;&|`$<>\r\n\\]/;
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

function tokenizeSafeCommand(raw: string): { bin: string; args: string[] } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Command is empty.');
  if (FORBIDDEN_METACHARS_RE.test(trimmed)) {
    throw new Error('Shell metacharacters (;, &, |, `, $, <, >) are blocked for security.');
  }

  const tokens = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) =>
    (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t
  ) ?? [];

  const binRaw = (tokens[0] ?? '').toLowerCase();
  const args = tokens.slice(1);
  if (!ALLOWED_TERMINAL_BINARIES.has(binRaw)) {
    throw new Error(
      `Command "${binRaw}" is not in the safe developer allowlist (${Array.from(ALLOWED_TERMINAL_BINARIES).join(', ')}).`
    );
  }
  for (const arg of args) {
    if (arg.includes('..') || FORBIDDEN_METACHARS_RE.test(arg)) {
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

  return { bin: resolvedBin, args };
}

/**
 * Register Safe Interactive Developer Terminal routes (`GET /api/terminal/presets`, `POST /api/terminal/run`)
 * using strict arg-array `execFile` (`shell: false`), locked repo `cwd`, allowlisted developer tools, and CSRF guard.
 */
export function registerTerminalRoutes(app: FastifyInstance, ctx: WebServerContext): void {
  app.get('/api/terminal/presets', async () => {
    return {
      allowlist: Array.from(ALLOWED_TERMINAL_BINARIES),
      presets: [
        { id: 'git-status', label: 'git status -s', command: 'git status -s' },
        { id: 'git-log', label: 'git log -n 8', command: 'git log --oneline -n 8' },
        { id: 'npm-test', label: 'npm test', command: 'npm test' },
        { id: 'tsc-check', label: 'npx tsc --noEmit', command: 'npx tsc --noEmit' },
        { id: 'codepulse-doctor', label: 'codepulse doctor', command: 'codepulse doctor' }
      ]
    };
  });

  app.post('/api/terminal/run', async (request, reply) => {
    // Local CSRF defense-in-depth when Origin/Referer is present
    const origin = request.headers.origin;
    const hostHeader = request.headers.host;
    if (origin && hostHeader) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== hostHeader) {
          return reply.code(403).send({ error: 'Cross-origin terminal execution denied.' });
        }
      } catch {
        return reply.code(403).send({ error: 'Malformed Origin header.' });
      }
    }

    const body = (request.body ?? {}) as { repoId?: string; repoPath?: string; command?: string };
    const repo = body.repoId ? ctx.db.getRepo(body.repoId) : ctx.db.listRepos()[0] ?? null;
    let cwd: string | undefined;
    try {
      cwd = ctx.resolveHttpWorkspacePath(body.repoPath, repo?.localPath) ?? process.cwd();
    } catch (err) {
      return reply.code(403).send({ error: (err as Error).message });
    }

    let parsed;
    try {
      parsed = tokenizeSafeCommand(String(body.command || ''));
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }

    const t0 = performance.now();
    try {
      const res = await runCommand(parsed.bin, parsed.args, { cwd, timeoutMs: 90_000 });
      const durationMs = Math.round(performance.now() - t0);
      const output = maskSecrets(`${res.stdout}\n${res.stderr}`.trim().slice(0, 14_000));
      ctx.broadcastWsPayload({
        type: 'terminal_output',
        repoId: repo?.id ?? null,
        heading: `$ ${body.command?.trim()} (${res.exitCode === 0 ? 'OK' : `exit ${res.exitCode}`} · ${durationMs}ms)`,
        output,
        isError: res.exitCode !== 0
      });
      return {
        ok: res.exitCode === 0,
        cwd,
        command: body.command?.trim(),
        exitCode: res.exitCode,
        durationMs,
        output
      };
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      const msg = maskSecrets((err as Error).message);
      ctx.broadcastWsPayload({
        type: 'terminal_output',
        repoId: repo?.id ?? null,
        heading: `$ ${body.command?.trim()} (ERROR · ${durationMs}ms)`,
        output: msg,
        isError: true
      });
      return reply.code(500).send({ error: msg, durationMs });
    }
  });
}
