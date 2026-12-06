import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  ByokAiClient,
  CodePulseDatabase,
  GitAdapter,
  TreeSitterGraphIndexer,
  computeHotspotMatrix,
  detectArchitectureLayerViolations,
  detectCircularDependencies,
  generateProjectDocs,
  generateProjectSbom,
  generateUnitTestsForTarget,
  getSymbolCallHierarchy,
  rankComplexityHotspots,
  renderRepoPageRankMap,
  resolveAiConfigFromEnv,
  revalidateFindings,
  runControlledAutoFix,
  runSastSuite,
  saveMarkdownReport,
  verifyRuntimeAndTests,
  type FindingSeverity
} from '@codepulse-oss/core';
import type { JobQueueManager } from './queue.js';

export interface McpServerDeps {
  db: CodePulseDatabase;
  queue: JobQueueManager;
  defaultRepoPath?: string;
}

/**
 * Create the CodePulse Closed-Loop MCP Server exposing all 18 tools for
 * AI coding agents (Antigravity, Claude Code, Codex, Cursor, Windsurf, OpenCode, Gemini CLI).
 */
export function createCodePulseMcpServer(deps: McpServerDeps): McpServer {
  const { db, queue, defaultRepoPath = process.cwd() } = deps;

  const server = new McpServer({
    name: 'codepulse',
    version: '3.2.0'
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
      mode: z.enum(['comprehensive', 'ultrareview', 'fast', 'deep', 'debate', 'adversarial', 'security', 'docs', 'seo-geo', 'test-suite']).default('debate'),
      auditDepth: z.enum(['standard', 'exhaustive_fortress']).optional(),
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
        auditDepth: args.auditDepth,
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
      jobId: z.string().min(1),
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
      jobId: z.string().min(1),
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
      findingId: z.string().min(1),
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
      jobId: z.string().min(1),
      exportDir: z.string().min(1),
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
      targetFile: z.string().min(1),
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

  // 12. find_circular_deps
  server.tool(
    'find_circular_deps',
    'Detect exact circular dependency cycles (A -> B -> C -> A) across the Tree-sitter AST import graph.',
    {
      repoPath: z.string().optional()
    },
    async ({ repoPath }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const cycles = detectCircularDependencies(db.getAstNodesForRepo(repo.id), db.getAstEdgesForRepo(repo.id));
      return {
        content: [{ type: 'text', text: JSON.stringify({ cycleCount: cycles.length, cycles }, null, 2) }]
      };
    }
  );

  // 13. detect_layer_violations
  server.tool(
    'detect_layer_violations',
    'Enforce `.codepulse.yml` architectural boundaries (and circular rules) across AST imports.',
    {
      repoPath: z.string().optional()
    },
    async ({ repoPath }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const res = await detectArchitectureLayerViolations({
        repoPath: absRepo,
        nodes: db.getAstNodesForRepo(repo.id),
        edges: db.getAstEdgesForRepo(repo.id)
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                cycleCount: res.cycles.length,
                violationCount: res.violations.length,
                violations: res.violations
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 14. get_symbol_call_hierarchy
  server.tool(
    'get_symbol_call_hierarchy',
    'Trace callers and callees across up to 5 AST hops for any function, class, route, or method.',
    {
      symbol: z.string().min(1),
      repoPath: z.string().optional(),
      maxDepth: z.number().int().min(1).max(6).default(3)
    },
    async ({ symbol, repoPath, maxDepth }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const hierarchy = getSymbolCallHierarchy(
        db.getAstNodesForRepo(repo.id),
        db.getAstEdgesForRepo(repo.id),
        symbol,
        maxDepth
      );
      return { content: [{ type: 'text', text: JSON.stringify(hierarchy, null, 2) }] };
    }
  );

  // 15. generate_sbom
  server.tool(
    'generate_sbom',
    'Generate a CycloneDX v1.5 or SPDX v2.3 Software Bill of Materials from repository lockfiles.',
    {
      repoPath: z.string().optional(),
      format: z.enum(['cyclonedx', 'spdx']).default('cyclonedx')
    },
    async ({ repoPath, format }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      const sbom = await generateProjectSbom({
        repoPath: absRepo,
        repoName: repo.name,
        format
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                format: sbom.format,
                componentCount: sbom.componentCount,
                manifestsScanned: sbom.manifestsScanned,
                document: sbom.document
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 16. get_repo_pagerank_map
  server.tool(
    'get_repo_pagerank_map',
    'Compute Aider-style weighted PageRank centrality RepoMap highlighting core entrypoints and top symbols.',
    {
      repoPath: z.string().optional(),
      maxFiles: z.number().int().min(5).max(100).default(35),
      maxTokens: z.number().int().min(500).max(16000).default(4000)
    },
    async ({ repoPath, maxFiles, maxTokens }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const map = renderRepoPageRankMap(db.getAstNodesForRepo(repo.id), db.getAstEdgesForRepo(repo.id), {
        maxFiles,
        maxTokens
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                estimatedTokens: map.estimatedTokens,
                topFiles: map.rankedFiles.slice(0, maxFiles),
                mapText: map.mapText
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 17. find_hotspots
  server.tool(
    'find_hotspots',
    'Rank files & AST symbols combining Cyclomatic/Cognitive Complexity and 30-day git commit churn.',
    {
      repoPath: z.string().optional(),
      limit: z.number().int().min(1).max(50).default(15)
    },
    async ({ repoPath, limit }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const nodes = db.getAstNodesForRepo(repo.id);
      const astHotspots = rankComplexityHotspots(nodes, limit);
      const churnHotspots = await computeHotspotMatrix(absRepo, nodes, limit).catch(() => []);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ astHotspots, churnHotspots }, null, 2)
          }
        ]
      };
    }
  );

  // 18. verify_runtime_and_tests
  server.tool(
    'verify_runtime_and_tests',
    'Run Ephemeral Runtime Verification Loop: optionally start dev server cleanly, audit Passive DAST + live URL, run Diff-Aware Selective Retest, and tear down cleanly.',
    {
      repoPath: z.string().optional(),
      targetUrl: z.string().url().optional(),
      passiveDast: z.boolean().default(true),
      changedFiles: z.array(z.string()).optional()
    },
    async ({ repoPath, targetUrl, passiveDast, changedFiles }) => {
      const repo = resolveRepo(repoPath);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (db.getAstNodesForRepo(repo.id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repo.id, absRepo);
      }
      const res = await verifyRuntimeAndTests({
        repoPath: absRepo,
        nodes: db.getAstNodesForRepo(repo.id),
        edges: db.getAstEdgesForRepo(repo.id),
        targetUrl,
        passiveDast,
        changedFiles
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }]
      };
    }
  );

  // --- MCP Resources (codepulse://repo/{id}/...) ---
  const repoIdCompleter = async () => db.listRepos().map((r) => r.id);

  server.registerResource(
    'repo-findings',
    new ResourceTemplate('codepulse://repo/{id}/findings', { list: async () => ({ resources: db.listRepos().map((r) => ({ uri: `codepulse://repo/${r.id}/findings`, name: `${r.name} Findings` })) }), complete: { id: repoIdCompleter } }),
    { title: 'Repository Security & Code Findings', mimeType: 'application/json' },
    async (uri, vars) => {
      const id = String(vars.id || '');
      const findings = db.listFindingsForRepo(id, 120);
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ repoId: id, findings }, null, 2) }] };
    }
  );

  server.registerResource(
    'repo-pagerank',
    new ResourceTemplate('codepulse://repo/{id}/pagerank', { list: async () => ({ resources: db.listRepos().map((r) => ({ uri: `codepulse://repo/${r.id}/pagerank`, name: `${r.name} PageRank RepoMap` })) }), complete: { id: repoIdCompleter } }),
    { title: 'Weighted PageRank Centrality RepoMap', mimeType: 'application/json' },
    async (uri, vars) => {
      const id = String(vars.id || '');
      const repo = db.getRepo(id);
      if (repo?.localPath && db.getAstNodesForRepo(id).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(id, repo.localPath);
      }
      const map = renderRepoPageRankMap(db.getAstNodesForRepo(id), db.getAstEdgesForRepo(id), { maxFiles: 35, maxTokens: 4000 });
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ repoId: id, ...map }, null, 2) }] };
    }
  );

  server.registerResource(
    'repo-sbom',
    new ResourceTemplate('codepulse://repo/{id}/sbom', { list: async () => ({ resources: db.listRepos().map((r) => ({ uri: `codepulse://repo/${r.id}/sbom`, name: `${r.name} CycloneDX SBOM` })) }), complete: { id: repoIdCompleter } }),
    { title: 'CycloneDX v1.5 Supply-Chain SBOM', mimeType: 'application/json' },
    async (uri, vars) => {
      const id = String(vars.id || '');
      const repo = db.getRepo(id);
      const sbom = await generateProjectSbom({ repoPath: repo?.localPath ?? defaultRepoPath, repoName: repo?.name, format: 'cyclonedx' });
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: sbom.serializedJson }] };
    }
  );

  // --- MCP Prompts ---
  server.prompt(
    'review-pr',
    'Review the current branch diff / Pull Request using CodePulse AST + SAST + Closed-Loop Revalidation.',
    { baseRef: z.string().optional(), mode: z.string().optional() },
    async ({ baseRef, mode }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Run CodePulse review on branch_diff (baseRef="${baseRef || 'main'}", mode="${mode || 'debate'}") using start_scan -> wait_for_scan -> get_scan_result. Focus on high/critical findings, propose fixes only where verified, and always call revalidate_findings afterwards.`
          }
        }
      ]
    })
  );

  server.prompt(
    'security-audit',
    'Perform a zero-leak security, secrets, OSV CVE, IaC, and license compliance audit.',
    { repoPath: z.string().optional() },
    async ({ repoPath }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Perform a full CodePulse security audit (${repoPath || 'workspace'}) using run_sast, generate_sbom, find_hotspots, and start_scan(mode="comprehensive"). Inspect external_reachable vulnerabilities first.`
          }
        }
      ]
    })
  );

  server.prompt(
    'explain-blast-radius',
    'Explain downstream impact, callers, affected tests, and layer violations for a target file or symbol.',
    { targetFile: z.string(), symbol: z.string().optional() },
    async ({ targetFile, symbol }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call get_blast_radius(file="${targetFile}")${symbol ? `, get_symbol_call_hierarchy(symbol="${symbol}")` : ''}, and detect_layer_violations to summarize architectural impact and required regression tests.`
          }
        }
      ]
    })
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
