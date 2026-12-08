import type { FastifyInstance } from 'fastify';
import {
  SAFE_DEVELOPER_ALLOWLIST,
  TERMINAL_PRESETS,
  buildChildSafeEnv,
  maskSecrets,
  parseSafeDeveloperCommand,
  runCommand
} from '@codepulse-oss/core';
import type { WebServerContext } from './context.js';

/**
 * Register Safe Interactive Developer Terminal routes (`GET /api/terminal/presets`, `POST /api/terminal/run`)
 * using strict arg-array `execFile` (`shell: false`), locked repo `cwd`, allowlisted developer tools, and CSRF guard.
 */
export function registerTerminalRoutes(app: FastifyInstance, ctx: WebServerContext): void {
  app.get('/api/terminal/presets', async () => {
    return {
      allowlist: Array.from(SAFE_DEVELOPER_ALLOWLIST),
      presets: TERMINAL_PRESETS
    };
  });

  app.post('/api/terminal/run', async (request, reply) => {
    // Local CSRF defense-in-depth when Origin/Referer is present
    const origin = request.headers.origin;
    const hostHeader = request.headers.host;
    if (origin) {
      if (origin === 'null') {
        return reply.code(403).send({ error: 'Null Origin terminal execution denied.' });
      }
      try {
        const originUrl = new URL(origin);
        const originHost = originUrl.host.toLowerCase();
        const originHostname = originUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        const reqHost = (hostHeader || '').toLowerCase();
        const isLoopbackOrigin = originHostname === '127.0.0.1' || originHostname === 'localhost' || originHostname === '::1';
        if ((reqHost && originHost !== reqHost) || !isLoopbackOrigin) {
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
      parsed = parseSafeDeveloperCommand(String(body.command || ''));
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }

    const t0 = performance.now();
    try {
      const res = await runCommand(parsed.bin, parsed.args, {
        cwd,
        env: buildChildSafeEnv(process.env),
        timeoutMs: 90_000
      });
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
