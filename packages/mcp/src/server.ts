import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  ByokAiClient,
  CodePulseDatabase,
  GitAdapter,
  TreeSitterGraphIndexer,
  generateProjectDocs,
  generateUnitTestsForTarget,
  resolveAiConfigFromEnv,
  revalidateFindings,
  runControlledAutoFix,
  runSastSuite,
  saveMarkdownReport,
  type FindingSeverity
} from '@codepulse-oss/core';
import type { JobQueueManager } from './queue.js';

export interface McpServerDeps {
  db: CodePulseDatabase;
  queue: JobQueueManager;
  defaultRepoPath?: string;
}

/**
 * Create the CodePulse Closed-Loop MCP Server exposing all 10 tools for
 * AI coding agents (Antigravity, Claude Code, Codex, Cursor, Windsurf, OpenCode, Gemini CLI).
 */
export function createCodePulseMcpServer(deps: McpServerDeps): McpServer {
  const { db, queue, defaultRepoPath = process.cwd() } = deps;

  const server = new McpServer({
    name: 'codepulse',
    version: '2.0.1'
  });

  const resolveRepo = (repoPath?: string) => {
    const abs = path.resolve(repoPath ?? defaultRepoPath);
    return db.upsertRepo({ name: path.basename(abs) || 'workspace', localPath: abs });
  };

  // 1. start_scan
  server.tool(
    'start_scan',
    'Start an asynchronous CodePulse review/audit job and return its jobId.',
    {
      target: z.enum(['local_uncommitted', 'branch_diff', 'pr', 'main_full', 'directory']).default('local_uncommitted'),
      mode: z.enum(['comprehensive', 'ultrareview', 'fast', 'deep', 'debate', 'adversarial', 'security', 'docs', 'seo-geo']).default('debate'),
      repoPath: z.string().optional(),
      baseRef: z.string().optional(),
      headRef: z.string().optional(),
      directoryPath: z.string().optional()
    },
    async (args) => {
      const repo = resolveRepo(args.repoPath);
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        target: args.target,
        mode: args.mode,
        baseRef: args.baseRef,
        headRef: args.headRef,
        directoryPath: args.directoryPath
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ jobId: job.id, status: job.status, repoId: repo.id }) }]
      };
    }
  );

  // 2. wait_for_scan
  server.tool(
    'wait_for_scan',
    'Block cleanly until a CodePulse scan job finishes (no polling loops needed).',
    {
      jobId: z.string(),
      timeoutMs: z.number().int().min(1000).max(600_000).default(180_000)
    },
    async ({ jobId, timeoutMs }) => {
      const finished = await queue.waitForJob(jobId, timeoutMs);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              jobId: finished.id,
              status: finished.status,
              verdict: finished.verdict,
              merge_gate_passed: finished.mergeGatePassed,
              summary: finished.summary,
              error: finished.errorMessage
            })
          }
        ]
      };
    }
  );

  // 3. get_scan_result
  server.tool(
    'get_scan_result',
    'Retrieve strict review-output.schema.json findings for a completed scan job.',
    {
      jobId: z.string(),
      minSeverity: z.enum(['critical', 'high', 'medium', 'low']).optional(),
      onlyOpen: z.boolean().default(false)
    },
    async ({ jobId, minSeverity, onlyOpen }) => {
      const job = db.getJob(jobId);
      if (!job) {
        return { isError: true, content: [{ type: 'text', text: `Job not found: ${jobId}` }] };
      }
      if (!job.resultJson) {
        return { content: [{ type: 'text', text: JSON.stringify({ jobId, status: job.status, progress: job.progress, step: job.currentStep }) }] };
      }
      const sevWeight: Record<FindingSeverity, number> = { critical: 4, high: 3, medium: 2, low: 1 };
      const minW = minSeverity ? sevWeight[minSeverity] : 1;
      const filteredFindings = job.resultJson.findings.filter(
        (f) => sevWeight[f.severity] >= minW && (!onlyOpen || (f.status !== 'verified_fixed' && f.status !== 'dismissed'))
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ...job.resultJson, findings: filteredFindings }, null, 2)
          }
        ]
      };
    }
  );

  // 4. revalidate_findings
  server.tool(
    'revalidate_findings',
    'Re-run deterministic SAST + AST blast radius + targeted verification after agent edits to promote fixed findings to verified_fixed.',
    {
      target: z.enum(['local_uncommitted', 'branch_diff', 'pr', 'main_full', 'directory']).default('local_uncommitted'),
      repoPath: z.string().optional(),
      baseScanId: z.string().optional(),
      findingIds: z.array(z.string()).optional(),
      baseRef: z.string().optional(),
      headRef: z.string().optional()
    },
    async (args) => {
      const repo = resolveRepo(args.repoPath);
      const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
      const res = await revalidateFindings(db, {
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        target: args.target,
        baseScanId: args.baseScanId,
        findingIds: args.findingIds,
        baseRef: args.baseRef,
        headRef: args.headRef,
        aiClient
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }]
      };
    }
  );

  // 5. scan_main_branch
  server.tool(
    'scan_main_branch',
    'Start an incremental whole-repository audit on the main branch using semantic feature slices.',
    {
      repoPath: z.string().optional(),
      wait: z.boolean().default(true)
    },
    async ({ repoPath, wait }) => {
      const repo = resolveRepo(repoPath);
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        target: 'main_full',
        mode: 'deep'
      });
      if (!wait) {
        return { content: [{ type: 'text', text: JSON.stringify({ jobId: job.id, status: job.status }) }] };
      }
      const done = await queue.waitForJob(job.id);
      return { content: [{ type: 'text', text: JSON.stringify(done.resultJson ?? done, null, 2) }] };
    }
  );

  // 6. generate_docs
  server.tool(
    'generate_docs',
    'Generate ARCHITECTURE.md, API endpoint catalog, Database ERD, and RBAC matrix from AST graph.',
    {
      repoPath: z.string().optional(),
      outputDir: z.string().optional()
    },
    async ({ repoPath, outputDir }) => {
      const repo = resolveRepo(repoPath);
      const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
      const docs = await generateProjectDocs({
        db,
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        repoName: repo.name,
        outputDir,
        aiClient
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ writtenFiles: docs.writtenFiles, architectureMd: docs.architectureMd })
          }
        ]
      };
    }
  );

  // 7. get_blast_radius
  server.tool(
    'get_blast_radius',
    'Query direct callers, dependents, affected tests, and risk score for modified files/symbols.',
    {
      files: z.array(z.string()).min(1),
      symbols: z.array(z.string()).optional(),
      repoPath: z.string().optional()
    },
    async ({ files, symbols, repoPath }) => {
      const repo = resolveRepo(repoPath);
      const abs = repo.localPath ?? defaultRepoPath;
      const indexer = new TreeSitterGraphIndexer(db);
      await indexer.indexRepository(repo.id, abs);
      const blast = indexer.queryBlastRadius(repo.id, files, symbols ?? []);
      return { content: [{ type: 'text', text: JSON.stringify(blast, null, 2) }] };
    }
  );

  // 8. run_sast
  server.tool(
    'run_sast',
    'Run deterministic built-in SAST + optional external Semgrep/Gitleaks/tsc diagnostics.',
    {
      files: z.array(z.string()).optional(),
      repoPath: z.string().optional()
    },
    async ({ files, repoPath }) => {
      const abs = path.resolve(repoPath ?? defaultRepoPath);
      const git = new GitAdapter(abs);
      const targetFiles =
        files && files.length > 0
          ? files
          : (await git.isGitRepo())
            ? (await git.getLocalUncommittedDiff()).map((d) => d.newPath)
            : [];
      const res = await runSastSuite({ repoPath: abs, files: targetFiles });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
    }
  );

  // 9. propose_autofix
  server.tool(
    'propose_autofix',
    'Opt-in controlled auto-fix in an isolated git worktree (marks finding uncertain until revalidated).',
    {
      findingId: z.string(),
      repoPath: z.string().optional(),
      optIn: z.boolean().default(false)
    },
    async ({ findingId, repoPath, optIn }) => {
      const repo = resolveRepo(repoPath);
      const aiClient = new ByokAiClient(resolveAiConfigFromEnv());
      const attempt = await runControlledAutoFix(db, {
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        findingId,
        optIn,
        aiClient
      });
      return { content: [{ type: 'text', text: JSON.stringify(attempt, null, 2) }] };
    }
  );

  // 10. export_markdown
  server.tool(
    'export_markdown',
    'Safely export a completed job review report as Markdown (.md) inside exportDir.',
    {
      jobId: z.string(),
      exportDir: z.string(),
      filename: z.string().optional()
    },
    async ({ jobId, exportDir, filename }) => {
      const job = db.getJob(jobId);
      if (!job?.resultJson) {
        return { isError: true, content: [{ type: 'text', text: `No completed result for job ${jobId}` }] };
      }
      const repo = db.getRepo(job.repoId);
      const writtenPath = await saveMarkdownReport({
        exportRoot: exportDir,
        relativeTarget: filename,
        output: job.resultJson,
        context: {
          repoName: repo?.name ?? 'repo',
          branch: job.headRef ?? 'HEAD',
          prNumber: job.prNumber ?? undefined,
          mode: job.mode,
          target: job.target
        }
      });
      return { content: [{ type: 'text', text: JSON.stringify({ writtenPath }) }] };
    }
  );

  // 11. generate_unit_tests
  server.tool(
    'generate_unit_tests',
    'Generate runnable unit tests (Vitest, Jest, node:test, pytest, or Go test) for a file or finding.',
    {
      repoPath: z.string().optional(),
      targetFile: z.string(),
      findingId: z.string().optional(),
      writeToDisk: z.boolean().default(false)
    },
    async ({ repoPath, targetFile, findingId, writeToDisk }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      const astNodes = db.getAstNodesForRepo(repo.id);
      const aiConfig = resolveAiConfigFromEnv();
      const aiClient = new ByokAiClient(aiConfig);
      let finding;
      if (findingId) {
        for (const j of db.listJobs(20)) {
          const hit = j.resultJson?.findings.find((f) => f.id === findingId);
          if (hit) {
            finding = hit;
            break;
          }
        }
      }
      const generated = await generateUnitTestsForTarget({
        repoPath: absRepo,
        targetFile,
        finding,
        astNodes,
        aiClient,
        writeToDisk
      });
      return { content: [{ type: 'text', text: JSON.stringify(generated, null, 2) }] };
    }
  );

  return server;
}

export async function startStdioMcpServer(deps: McpServerDeps): Promise<McpServer> {
  const server = createCodePulseMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

/**
 * Handle Streamable HTTP / SSE MCP requests on `/mcp` for Docker/cloud/remote AI coding agents.
 * Uses stateless JSON/SSE responses per HTTP call so any remote MCP client can connect cleanly.
 */
export async function handleMcpHttpRequest(
  deps: McpServerDeps,
  req: IncomingMessage,
  res: ServerResponse,
  parsedBody?: unknown
): Promise<void> {
  const server = createCodePulseMcpServer(deps);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, parsedBody);
}
