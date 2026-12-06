import type { FastifyInstance } from 'fastify';
import {
  TreeSitterGraphIndexer,
  generatePrGuaranteeReceipt,
  loadCreditsRegistry,
  runDiffAwareSelectiveRetest,
  verifyRuntimeAndTests
} from '@codepulse-oss/core';
import type { WebServerContext } from './context.js';

/**
 * Register Credits & Contributors Registry (`GET /api/credits`), Diff-Aware Selective Retest,
 * Ephemeral Runtime Verification Loop, and PR Guarantee Receipt endpoints.
 */
export function registerCreditsAndTestingRoutes(app: FastifyInstance, ctx: WebServerContext): void {
  app.get('/api/credits', async (request) => {
    const q = request.query as { repoPath?: string };
    const repoRoot = q.repoPath ? ctx.resolveHttpWorkspacePath(q.repoPath) : process.cwd();
    return loadCreditsRegistry(repoRoot ?? process.cwd());
  });

  app.post('/api/testing/selective-retest', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      changedFiles?: string[];
      baseRef?: string;
      execute?: boolean;
    };
    const repo = body.repoId ? ctx.db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found.' });

    if (ctx.db.getAstNodesForRepo(repo.id).length === 0) {
      await new TreeSitterGraphIndexer(ctx.db).indexRepository(repo.id, repo.localPath);
    }
    const res = await runDiffAwareSelectiveRetest({
      repoPath: repo.localPath,
      nodes: ctx.db.getAstNodesForRepo(repo.id),
      edges: ctx.db.getAstEdgesForRepo(repo.id),
      changedFiles: body.changedFiles,
      baseRef: body.baseRef,
      execute: body.execute !== false
    });
    ctx.broadcastWsPayload({
      type: 'terminal_output',
      repoId: repo.id,
      heading: `Selective Retest (${res.affectedTests.length} test file(s) · ${res.executed ? (res.passed ? 'PASS' : 'FAIL') : 'DRY RUN'})`,
      output: res.output,
      isError: res.executed && !res.passed
    });
    return res;
  });

  app.post('/api/runtime/verify', async (request, reply) => {
    const body = (request.body ?? {}) as {
      repoId?: string;
      targetUrl?: string;
      passiveDast?: boolean;
      changedFiles?: string[];
    };
    const repo = body.repoId ? ctx.db.getRepo(body.repoId) : null;
    if (!repo?.localPath) return reply.code(404).send({ error: 'Repository with localPath not found.' });
    if (ctx.db.getAstNodesForRepo(repo.id).length === 0) {
      await new TreeSitterGraphIndexer(ctx.db).indexRepository(repo.id, repo.localPath);
    }
    const airGapMode = ctx.db.getSetting<boolean>('network.airGapMode', false) === true;
    const res = await verifyRuntimeAndTests({
      repoPath: repo.localPath,
      nodes: ctx.db.getAstNodesForRepo(repo.id),
      edges: ctx.db.getAstEdgesForRepo(repo.id),
      targetUrl: body.targetUrl,
      passiveDast: body.passiveDast !== false,
      changedFiles: body.changedFiles,
      airGapMode
    });
    ctx.broadcastWsPayload({
      type: 'terminal_output',
      repoId: repo.id,
      heading: `Runtime Verification (${res.passed ? 'PASS' : 'ATTENTION'} · ${res.durationMs}ms)`,
      output: `${res.summary}\n${res.selectiveRetest.output}`,
      isError: !res.passed
    });
    return res;
  });

  app.get('/api/jobs/:id/pr-receipt', async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = ctx.db.getJob(id);
    if (!job || !job.resultJson) {
      return reply.code(404).send({ error: 'Completed job result not found for PR receipt.' });
    }
    const repo = ctx.db.getRepo(job.repoId);
    return generatePrGuaranteeReceipt({
      repoName: repo?.name || 'repository',
      headRef: job.headRef || repo?.defaultBranch || 'HEAD',
      baseRef: job.baseRef || undefined,
      output: job.resultJson
    });
  });
}
