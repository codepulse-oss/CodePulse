import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  ByokAiClient,
  CodePulseDatabase,
  DEFAULT_MODELS_BY_PROVIDER,
  GitAdapter,
  SAFE_DEVELOPER_ALLOWLIST,
  TreeSitterGraphIndexer,
  addIgnoredPattern,
  computeHotspotMatrix,
  detectArchitectureLayerViolations,
  detectCircularDependencies,
  generatePrGuaranteeReceipt,
  generateProjectDocs,
  generateProjectSbom,
  generateSeoGeoAssetsForRepo,
  generateSmartContextPack,
  generateUnitTestsForTarget,
  getSymbolCallHierarchy,
  maskSecrets,
  parseSafeDeveloperCommand,
  rankComplexityHotspots,
  renderRepoPageRankMap,
  renderSarifReport,
  resolveAiConfigFromEnv,
  revalidateFindings,
  runCommand,
  runControlledAutoFix,
  runSastSuite,
  safeResolveInside,
  saveMarkdownReport,
  scanSeoAndGeo,
  verifyRuntimeAndTests,
  verifyTeamBaseline,
  writeFileAtomic,
  ProjectBrain,
  analyzeBehavioralDiff,
  computeGraphDelta,
  evaluateConstitutionRules,
  parseUnifiedDiff,
  preflightEditGuard,
  proveFindingAndFix,
  resolveSemanticCallEdges,
  runPrePrFlightCheck,
  syncRepoConstitution,
  verifyAgentPatch,
  type AiProfileRecord,
  type FindingSeverity,
  type ReviewFinding
} from '@codepulse-oss/core';
import type { JobQueueManager } from './queue.js';

export const CODEPULSE_MCP_TOOL_COUNT = 52;

export interface McpGitHubOps {
  listPullRequests?: (opts: { owner: string; repo: string }) => Promise<Array<Record<string, unknown>>>;
  postPrReview?: (opts: {
    owner: string;
    repo: string;
    prNumber: number;
    summaryMarkdown: string;
    inlineComments?: Array<{ path: string; line: number; body: string }>;
    humanConfirmed?: boolean;
    jobId?: string;
    repoPath?: string;
  }) => Promise<Record<string, unknown>>;
  createFixPr?: (opts: {
    repoId?: string;
    repoPath: string;
    owner: string;
    repo: string;
    defaultBranch?: string;
    branchName?: string;
    selectedFiles: string[];
    prTitle: string;
    prBody: string;
    commitMessage?: string;
    humanConfirmed: boolean;
  }) => Promise<Record<string, unknown>>;
  publishJobPrReview?: (opts: { jobId: string; owner: string; repo: string; prNumber: number; repoPath?: string }) => Promise<void>;
}

export interface McpServerDeps {
  db: CodePulseDatabase;
  queue: JobQueueManager;
  defaultRepoPath?: string;
  githubOps?: McpGitHubOps;
  fetchImpl?: typeof fetch;
}

function readMcpPackageVersion(): string {
  try {
    const raw = fsSync.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../package.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw) as { version?: string };
    if (typeof parsed.version === 'string' && parsed.version.trim()) return parsed.version.trim();
  } catch {
    // Fallback cleanly when bundled
  }
  return '3.3.1';
}

const MCP_PACKAGE_VERSION = readMcpPackageVersion();

/**
 * Create the CodePulse Closed-Loop MCP Server exposing all 52 full-parity tools for
 * AI coding agents (Antigravity, Claude Code, Codex, Cursor, Windsurf, OpenCode, Gemini CLI).
 */
export function createCodePulseMcpServer(deps: McpServerDeps): McpServer {
  const { db, queue, defaultRepoPath = process.cwd(), githubOps, fetchImpl = globalThis.fetch } = deps;

  const server = new McpServer({
    name: 'codepulse',
    version: MCP_PACKAGE_VERSION
  });

  const warmIndexedAt = new Map<string, number>();
  const WARM_INDEX_TTL_MS = 30_000;

  const mcpError = (error: string, hint?: string) => ({
    isError: true as const,
    content: [{ type: 'text' as const, text: JSON.stringify({ error, ...(hint ? { hint } : {}) }, null, 2) }]
  });

  const resolveRepo = (repoPath?: string, repoId?: string) => {
    if (repoId) {
      const existing = db.getRepo(repoId);
      if (existing) return existing;
    }
    const abs = path.resolve(repoPath ?? defaultRepoPath);
    return db.upsertRepo({ name: path.basename(abs) || 'workspace', localPath: abs });
  };

  const ensureGraphIndexed = async (repoId: string, absRepo: string, forceReindex = false): Promise<void> => {
    const hasNodes = db.getAstNodesForRepo(repoId).length > 0;
    const cachedAt = warmIndexedAt.get(repoId) ?? 0;
    if (!forceReindex && hasNodes && (cachedAt === 0 || Date.now() - cachedAt < WARM_INDEX_TTL_MS)) {
      if (cachedAt === 0) warmIndexedAt.set(repoId, Date.now());
      return;
    }
    await new TreeSitterGraphIndexer(db).indexRepository(repoId, absRepo);
    warmIndexedAt.set(repoId, Date.now());
  };

  // 1. start_scan
  server.tool(
    'start_scan',
    'Start an asynchronous CodePulse review/audit job and return its jobId. Supports multi-profile AI routing, test-suite execution, and optional PR review publishing.',
    {
      target: z.enum(['local_uncommitted', 'branch_diff', 'pr', 'main_full', 'directory']).default('local_uncommitted'),
      mode: z.enum(['comprehensive', 'ultrareview', 'fast', 'deep', 'debate', 'adversarial', 'security', 'docs', 'seo-geo', 'test-suite']).default('debate'),
      auditDepth: z.enum(['standard', 'exhaustive_fortress']).optional(),
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      baseRef: z.string().optional(),
      headRef: z.string().optional(),
      prNumber: z.number().int().min(1).optional(),
      directoryPath: z.string().optional(),
      executeTests: z.boolean().optional(),
      profileId: z.string().optional(),
      discoveryProfileId: z.string().optional(),
      verifierProfileId: z.string().optional(),
      postToGithub: z.boolean().optional()
    },
    async (args) => {
      const repo = resolveRepo(args.repoPath, args.repoId);
      const effectiveTarget = args.target;
      const job = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath ?? defaultRepoPath,
        target: effectiveTarget,
        mode: args.mode,
        auditDepth: args.auditDepth,
        baseRef: args.baseRef,
        headRef: args.headRef,
        prNumber: args.prNumber,
        directoryPath: args.directoryPath,
        executeTests: args.executeTests,
        profileId: args.profileId,
        discoveryProfileId: args.discoveryProfileId,
        verifierProfileId: args.verifierProfileId
      });
      if (args.postToGithub && effectiveTarget === 'pr' && args.prNumber && repo.githubOwner && repo.githubRepo && githubOps?.publishJobPrReview) {
        void githubOps.publishJobPrReview({
          jobId: job.id,
          owner: repo.githubOwner,
          repo: repo.githubRepo,
          prNumber: args.prNumber,
          repoPath: repo.localPath ?? undefined
        }).catch(() => undefined);
      }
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
      repoPath: z.string().optional(),
      forceReindex: z.boolean().default(false)
    },
    async ({ files, symbols, repoPath, forceReindex }) => {
      const repo = resolveRepo(repoPath);
      const abs = repo.localPath ?? defaultRepoPath;
      const indexer = new TreeSitterGraphIndexer(db);
      await ensureGraphIndexed(repo.id, abs, forceReindex);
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
      await ensureGraphIndexed(repo.id, absRepo);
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
      await ensureGraphIndexed(repo.id, absRepo);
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
      await ensureGraphIndexed(repo.id, absRepo);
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
      await ensureGraphIndexed(repo.id, absRepo);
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
      await ensureGraphIndexed(repo.id, absRepo);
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
      await ensureGraphIndexed(repo.id, absRepo);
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

  // 19. list_repos
  server.tool(
    'list_repos',
    'List all connected CodePulse repositories (local workspaces and GitHub/GitLab/Bitbucket/Azure/Gitea repos).',
    {},
    async () => {
      const repos = db.listRepos();
      return { content: [{ type: 'text', text: JSON.stringify({ count: repos.length, repos }, null, 2) }] };
    }
  );

  // 20. connect_repo
  server.tool(
    'connect_repo',
    'Connect a local repository directory and/or GitHub owner/repo metadata into CodePulse.',
    {
      name: z.string().optional(),
      localPath: z.string().optional(),
      githubOwner: z.string().optional(),
      githubRepo: z.string().optional(),
      defaultBranch: z.string().default('main'),
      sourceType: z.enum(['local', 'github', 'gitlab', 'bitbucket', 'azure-devops', 'gitea', 'generic-git']).optional(),
      autofixEnabled: z.boolean().default(false)
    },
    async (args) => {
      if (!args.localPath && !(args.githubOwner && args.githubRepo)) {
        return mcpError('Provide localPath or githubOwner + githubRepo.', 'Example: { localPath: "/path/to/repo" } or { githubOwner: "org", githubRepo: "repo" }');
      }
      const absLocal = args.localPath ? path.resolve(args.localPath) : null;
      const name = args.name ?? (absLocal ? path.basename(absLocal) : `${args.githubOwner}/${args.githubRepo}`);
      const repo = db.upsertRepo({
        name,
        localPath: absLocal,
        githubOwner: args.githubOwner ?? null,
        githubRepo: args.githubRepo ?? null,
        defaultBranch: args.defaultBranch,
        authMode: args.githubOwner ? 'pat' : 'local',
        sourceType: args.sourceType ?? (args.githubOwner ? 'github' : 'local'),
        autofixEnabled: args.autofixEnabled
      });
      return { content: [{ type: 'text', text: JSON.stringify({ repo }, null, 2) }] };
    }
  );

  // 21. remove_repo
  server.tool(
    'remove_repo',
    'Disconnect and remove a repository by repoId from CodePulse local state.',
    {
      repoId: z.string().min(1)
    },
    async ({ repoId }) => {
      const deleted = db.deleteRepo(repoId);
      if (!deleted) {
        return mcpError(`Repository "${repoId}" not found.`, 'Run list_repos first to inspect connected repoId values.');
      }
      warmIndexedAt.delete(repoId);
      return { content: [{ type: 'text', text: JSON.stringify({ deleted: true, repoId }) }] };
    }
  );

  // 22. list_pull_requests
  server.tool(
    'list_pull_requests',
    'List open GitHub Pull Requests for a connected repoId or owner/repo.',
    {
      repoId: z.string().optional(),
      owner: z.string().optional(),
      repo: z.string().optional()
    },
    async (args) => {
      const rec = args.repoId ? db.getRepo(args.repoId) : null;
      const owner = args.owner ?? rec?.githubOwner ?? undefined;
      const repoName = args.repo ?? rec?.githubRepo ?? undefined;
      if (!owner || !repoName) {
        return mcpError('owner/repo or connected repoId with githubOwner/githubRepo is required.', 'Call connect_repo or pass owner + repo explicitly.');
      }
      if (githubOps?.listPullRequests) {
        try {
          const pulls = await githubOps.listPullRequests({ owner, repo: repoName });
          return { content: [{ type: 'text', text: JSON.stringify({ owner, repo: repoName, count: pulls.length, pulls }, null, 2) }] };
        } catch (err) {
          return mcpError((err as Error).message, 'Verify GitHub authentication or repository visibility.');
        }
      }
      const headers: Record<string, string> = {
        'User-Agent': `CodePulse-MCP/${MCP_PACKAGE_VERSION}`,
        Accept: 'application/vnd.github+json'
      };
      if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
      const res = await fetchImpl(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/pulls?state=open&per_page=25`,
        { headers, signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) {
        return mcpError(`GitHub PR list returned HTTP ${res.status}.`, 'Set GITHUB_TOKEN or install CodePulse GitHub App on the repository for private repos.');
      }
      const items = (await res.json()) as Array<{ number: number; title: string; html_url: string; base?: { ref?: string }; head?: { ref?: string } }>;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                owner,
                repo: repoName,
                count: items.length,
                pulls: items.map((p) => ({
                  number: p.number,
                  title: p.title,
                  baseRef: p.base?.ref ?? 'main',
                  headRef: p.head?.ref ?? '',
                  htmlUrl: p.html_url
                }))
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 23. post_pr_review
  server.tool(
    'post_pr_review',
    'Publish a CodePulse review summary and inline comments onto a GitHub Pull Request (requires explicit humanConfirmed or completed jobId).',
    {
      repoId: z.string().optional(),
      owner: z.string().optional(),
      repo: z.string().optional(),
      prNumber: z.number().int().min(1),
      jobId: z.string().optional(),
      summaryMarkdown: z.string().optional(),
      inlineComments: z.array(z.object({ path: z.string(), line: z.number().int().min(1), body: z.string() })).optional(),
      humanConfirmed: z.boolean().default(false)
    },
    async (args) => {
      const rec = args.repoId ? db.getRepo(args.repoId) : null;
      const owner = args.owner ?? rec?.githubOwner ?? undefined;
      const repoName = args.repo ?? rec?.githubRepo ?? undefined;
      if (!owner || !repoName) {
        return mcpError('owner/repo or connected repoId with githubOwner/githubRepo is required.');
      }
      if (!args.humanConfirmed && !args.jobId) {
        return mcpError('Explicit humanConfirmed=true (or a completed jobId) is required before posting to GitHub.');
      }
      if (githubOps?.postPrReview) {
        try {
          const res = await githubOps.postPrReview({
            owner,
            repo: repoName,
            prNumber: args.prNumber,
            summaryMarkdown: args.summaryMarkdown ?? '',
            inlineComments: args.inlineComments,
            humanConfirmed: args.humanConfirmed,
            jobId: args.jobId,
            repoPath: rec?.localPath ?? undefined
          });
          return { content: [{ type: 'text', text: JSON.stringify({ posted: true, ...res }, null, 2) }] };
        } catch (err) {
          return mcpError((err as Error).message, 'Install CodePulsebot App on the repository or connect a PAT with pull_requests:write scope.');
        }
      }
      if (!process.env.GITHUB_TOKEN || !args.summaryMarkdown) {
        return mcpError('GitHub App ops or GITHUB_TOKEN + summaryMarkdown are required in standalone stdio MCP mode.');
      }
      const res = await fetchImpl(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/issues/${args.prNumber}/comments`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
            'User-Agent': `CodePulse-MCP/${MCP_PACKAGE_VERSION}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ body: args.summaryMarkdown }),
          signal: AbortSignal.timeout(10000)
        }
      );
      if (!res.ok) {
        return mcpError(`GitHub PR comment failed (${res.status}): ${await res.text()}`);
      }
      const json = (await res.json()) as { id?: number; html_url?: string };
      return { content: [{ type: 'text', text: JSON.stringify({ posted: true, commentId: json.id, url: json.html_url }, null, 2) }] };
    }
  );

  // 24. create_fix_pr
  server.tool(
    'create_fix_pr',
    'Fork/branch verified fixes and open a GitHub Pull Request cleanly (requires explicit humanConfirmed=true).',
    {
      repoId: z.string().optional(),
      repoPath: z.string().optional(),
      owner: z.string().optional(),
      repo: z.string().optional(),
      defaultBranch: z.string().default('main'),
      branchName: z.string().optional(),
      selectedFiles: z.array(z.string()).min(1),
      prTitle: z.string().min(3),
      prBody: z.string().min(3),
      commitMessage: z.string().optional(),
      humanConfirmed: z.boolean()
    },
    async (args) => {
      if (!args.humanConfirmed) {
        return mcpError('Explicit humanConfirmed=true is required before creating branches or opening a Pull Request.');
      }
      const rec = args.repoId ? db.getRepo(args.repoId) : null;
      const absRepo = rec?.localPath ?? (args.repoPath ? path.resolve(args.repoPath) : defaultRepoPath);
      const owner = args.owner ?? rec?.githubOwner ?? undefined;
      const repoName = args.repo ?? rec?.githubRepo ?? undefined;
      if (!owner || !repoName) {
        return mcpError('Upstream GitHub owner and repo are required.');
      }
      if (!githubOps?.createFixPr) {
        return mcpError('create_fix_pr requires the CodePulse HTTP server GitHub integration.', 'Start `codepulse ui` and call via `/mcp` or connect GitHub credentials.');
      }
      try {
        const res = await githubOps.createFixPr({
          repoId: rec?.id,
          repoPath: absRepo,
          owner,
          repo: repoName,
          defaultBranch: args.defaultBranch || rec?.defaultBranch || 'main',
          branchName: args.branchName,
          selectedFiles: args.selectedFiles,
          prTitle: args.prTitle,
          prBody: args.prBody,
          commitMessage: args.commitMessage,
          humanConfirmed: true
        });
        return { content: [{ type: 'text', text: JSON.stringify({ contributed: true, ...res }, null, 2) }] };
      } catch (err) {
        return mcpError((err as Error).message, 'Ensure user GitHub PAT/gh CLI auth is connected with public_repo/repo scope.');
      }
    }
  );

  // 25. list_jobs
  server.tool(
    'list_jobs',
    'List recent CodePulse scan jobs filtered optionally by repoId or status.',
    {
      repoId: z.string().optional(),
      status: z.enum(['queued', 'running', 'completed', 'failed', 'cancelled']).optional(),
      limit: z.number().int().min(1).max(100).default(25)
    },
    async ({ repoId, status, limit }) => {
      let jobs = db.listJobs(Math.max(limit, 50));
      if (repoId) jobs = jobs.filter((j) => j.repoId === repoId);
      if (status) jobs = jobs.filter((j) => j.status === status);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                count: jobs.slice(0, limit).length,
                activeCount: queue.getActiveCount(),
                pendingCount: queue.getPendingCount(),
                jobs: jobs.slice(0, limit).map((j) => ({
                  id: j.id,
                  repoId: j.repoId,
                  target: j.target,
                  mode: j.mode,
                  status: j.status,
                  progress: j.progress,
                  currentStep: j.currentStep,
                  verdict: j.verdict,
                  mergeGatePassed: j.mergeGatePassed,
                  createdAt: j.createdAt,
                  completedAt: j.completedAt
                }))
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 26. get_job_status
  server.tool(
    'get_job_status',
    'Fast live status, progress, active pipeline step, and verdict check for any scan jobId.',
    {
      jobId: z.string().min(1)
    },
    async ({ jobId }) => {
      const job = db.getJob(jobId);
      if (!job) return mcpError(`Job "${jobId}" not found.`, 'Use list_jobs to inspect active and historical jobs.');
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                jobId: job.id,
                repoId: job.repoId,
                status: job.status,
                progress: job.progress,
                currentStep: job.currentStep,
                verdict: job.verdict,
                mergeGatePassed: job.mergeGatePassed,
                summary: job.summary,
                errorMessage: job.errorMessage,
                pipelineMetrics: job.resultJson?.pipelineMetrics ?? null
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 27. cancel_job
  server.tool(
    'cancel_job',
    'Cancel a queued or running CodePulse scan job cleanly.',
    {
      jobId: z.string().min(1)
    },
    async ({ jobId }) => {
      const job = queue.cancelJob(jobId);
      if (!job) return mcpError(`Job "${jobId}" not found.`);
      return { content: [{ type: 'text', text: JSON.stringify({ jobId: job.id, status: job.status }) }] };
    }
  );

  // 28. retry_job
  server.tool(
    'retry_job',
    'Re-enqueue an earlier or failed scan job with the same repository, target, and mode.',
    {
      jobId: z.string().min(1)
    },
    async ({ jobId }) => {
      const prev = db.getJob(jobId);
      if (!prev) return mcpError(`Job "${jobId}" not found.`);
      const repo = db.getRepo(prev.repoId);
      if (!repo?.localPath) return mcpError(`Repository "${prev.repoId}" has no localPath available for retry.`);
      const retried = queue.enqueueScan({
        repoId: repo.id,
        repoPath: repo.localPath,
        target: prev.target as 'local_uncommitted' | 'branch_diff' | 'pr' | 'main_full' | 'directory',
        mode: prev.mode as 'comprehensive' | 'ultrareview' | 'fast' | 'deep' | 'debate' | 'adversarial' | 'security' | 'docs' | 'seo-geo' | 'test-suite',
        baseRef: prev.baseRef ?? undefined,
        headRef: prev.headRef ?? undefined,
        prNumber: prev.prNumber ?? undefined
      });
      return { content: [{ type: 'text', text: JSON.stringify({ jobId: retried.id, status: retried.status, retriedFrom: jobId }) }] };
    }
  );

  // 29. compare_models_scan
  server.tool(
    'compare_models_scan',
    'Run 2+ parallel scans comparing different AI Vault profiles against the same codebase/PR target.',
    {
      profileIds: z.array(z.string().min(1)).min(2),
      verifierProfileId: z.string().optional(),
      target: z.enum(['local_uncommitted', 'branch_diff', 'pr', 'main_full', 'directory']).default('local_uncommitted'),
      mode: z.enum(['comprehensive', 'ultrareview', 'fast', 'deep', 'debate', 'adversarial', 'security', 'docs', 'seo-geo', 'test-suite']).default('debate'),
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      baseRef: z.string().optional(),
      headRef: z.string().optional(),
      prNumber: z.number().int().min(1).optional()
    },
    async (args) => {
      const uniqueIds = Array.from(new Set(args.profileIds.map((x) => x.trim()).filter(Boolean)));
      if (uniqueIds.length < 2) {
        return mcpError('Provide at least 2 distinct AI profile IDs in profileIds.', 'Call list_ai_profiles to view configured profiles.');
      }
      const repo = resolveRepo(args.repoPath, args.repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      const compareGroupId = `cmp-${Date.now().toString(36)}`;
      const jobs = uniqueIds.map((pid) =>
        queue.enqueueScan({
          repoId: repo.id,
          repoPath: absRepo,
          target: args.target,
          mode: args.mode,
          baseRef: args.baseRef,
          headRef: args.headRef,
          prNumber: args.prNumber,
          profileId: pid,
          discoveryProfileId: pid,
          ...(args.verifierProfileId ? { verifierProfileId: args.verifierProfileId } : {})
        })
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { compareGroupId, repoId: repo.id, jobs: jobs.map((j) => ({ id: j.id, status: j.status, currentStep: j.currentStep })) },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 30. list_ai_profiles
  server.tool(
    'list_ai_profiles',
    'List saved AI Vault model profiles (sanitized metadata only — API keys are strictly masked and never returned).',
    {},
    async () => {
      const rawProfiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
      const activeProfileId = db.getSetting<string>('ai.activeProfileId', '') ?? '';
      const sanitized = rawProfiles.map((p) => ({
        id: p.id,
        name: p.name,
        provider: p.provider,
        model: p.model,
        fastModel: p.fastModel,
        baseUrl: p.baseUrl,
        temperature: p.temperature,
        maxOutputTokens: p.maxOutputTokens,
        timeoutSec: p.timeoutSec,
        privacyFirewall: p.privacyFirewall,
        hasApiKey: Boolean(p.hasApiKey),
        maskedKey: p.maskedKey ? maskSecrets(p.maskedKey) : '',
        updatedAt: p.updatedAt
      }));
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                activeProfileId,
                activeProvider: db.getSetting<string>('ai.provider', 'pollinations-free'),
                activeModel: db.getSetting<string>('ai.model', DEFAULT_MODELS_BY_PROVIDER['pollinations-free']),
                profiles: sanitized
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 31. switch_ai_profile
  server.tool(
    'switch_ai_profile',
    'Switch the active AI Vault profile (or override global provider/model) without exposing keys.',
    {
      profileId: z.string().min(1)
    },
    async ({ profileId }) => {
      const profiles = db.getSetting<AiProfileRecord[]>('ai.profiles', []) ?? [];
      const target = profiles.find((p) => p.id === profileId);
      if (!target) {
        return mcpError(`AI profile "${profileId}" not found.`, 'Run list_ai_profiles to inspect valid profile IDs.');
      }
      db.setSetting('ai.activeProfileId', target.id);
      db.setSetting('ai.provider', target.provider);
      db.setSetting('ai.model', target.model);
      if (target.fastModel !== undefined) db.setSetting('ai.fastModel', target.fastModel);
      if (target.baseUrl !== undefined) db.setSetting('ai.baseUrl', target.baseUrl);
      db.setSetting('ai.privacyFirewall', target.privacyFirewall);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ switched: true, activeProfileId: target.id, provider: target.provider, model: target.model })
          }
        ]
      };
    }
  );

  // 32. get_settings
  server.tool(
    'get_settings',
    'Read current non-secret CodePulse workspace settings (language, theme, scan rules, diff prefs, concurrency).',
    {},
    async () => {
      const cfg = resolveAiConfigFromEnv({
        provider: db.getSetting('ai.provider'),
        model: db.getSetting('ai.model'),
        baseUrl: db.getSetting('ai.baseUrl')
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                provider: cfg.provider,
                model: cfg.model,
                activeProfileId: db.getSetting<string>('ai.activeProfileId', ''),
                language: db.getSetting<string>('ui.language', 'en'),
                theme: db.getSetting<string>('ui.theme', 'obsidian'),
                concurrency: queue.concurrency,
                privacyFirewall: db.getSetting<boolean>('ai.privacyFirewall', true) !== false,
                airGapMode: db.getSetting<boolean>('network.airGapMode', false) === true,
                maxFileKb: db.getSetting<number>('scan.maxFileKb', 512),
                autoScanOpenPrsOnPoll: db.getSetting<boolean>('github.autoScanOpenPrsOnPoll', false) === true,
                enableOsv: db.getSetting<boolean>('scan.enableOsv', true) !== false,
                enableRadar: db.getSetting<boolean>('scan.enableRadar', true) !== false,
                includeSeoGeo: db.getSetting<boolean>('scan.includeSeoGeo', true) !== false
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 33. update_settings
  server.tool(
    'update_settings',
    'Update non-secret CodePulse settings (language, theme, privacyFirewall, concurrency, maxFileKb, autoScanOpenPrsOnPoll, etc.).',
    {
      language: z.enum(['en', 'es', 'ar', 'fr', 'de', 'zh', 'ja', 'pt', 'ko']).optional(),
      theme: z.string().optional(),
      concurrency: z.number().int().min(1).max(8).optional(),
      privacyFirewall: z.boolean().optional(),
      airGapMode: z.boolean().optional(),
      maxFileKb: z.number().int().min(64).max(10240).optional(),
      autoScanOpenPrsOnPoll: z.boolean().optional(),
      enableOsv: z.boolean().optional(),
      enableRadar: z.boolean().optional(),
      includeSeoGeo: z.boolean().optional()
    },
    async (args) => {
      if (args.language !== undefined) db.setSetting('ui.language', args.language);
      if (args.theme !== undefined) db.setSetting('ui.theme', args.theme);
      if (args.concurrency !== undefined) {
        queue.setConcurrency(args.concurrency);
        db.setSetting('scan.concurrency', queue.concurrency);
      }
      if (args.privacyFirewall !== undefined) db.setSetting('ai.privacyFirewall', args.privacyFirewall);
      if (args.airGapMode !== undefined) db.setSetting('network.airGapMode', args.airGapMode);
      if (args.maxFileKb !== undefined) db.setSetting('scan.maxFileKb', args.maxFileKb);
      if (args.autoScanOpenPrsOnPoll !== undefined) db.setSetting('github.autoScanOpenPrsOnPoll', args.autoScanOpenPrsOnPoll);
      if (args.enableOsv !== undefined) db.setSetting('scan.enableOsv', args.enableOsv);
      if (args.enableRadar !== undefined) db.setSetting('scan.enableRadar', args.enableRadar);
      if (args.includeSeoGeo !== undefined) db.setSetting('scan.includeSeoGeo', args.includeSeoGeo);
      return {
        content: [{ type: 'text', text: JSON.stringify({ updated: true, applied: Object.keys(args).filter((k) => (args as Record<string, unknown>)[k] !== undefined) }) }]
      };
    }
  );

  // 34. update_finding_status
  server.tool(
    'update_finding_status',
    'Update a finding status (e.g. open, dismissed, verified_fixed) and optionally record dismissal into `.codepulse/memory.json`.',
    {
      findingId: z.string().min(1),
      status: z.enum(['open', 'uncertain', 'verified_fixed', 'still_open', 'dismissed']),
      reason: z.string().optional()
    },
    async ({ findingId, status, reason }) => {
      const finding = db.getFinding(findingId);
      if (!finding) return mcpError(`Finding "${findingId}" not found.`);
      db.updateFindingStatus(findingId, status);
      if (status === 'dismissed') {
        const repo = db.getRepo(finding.repoId);
        if (repo?.localPath) {
          await addIgnoredPattern(repo.localPath, {
            finding,
            reason: reason || 'Dismissed via CodePulse MCP'
          }).catch(() => undefined);
        }
      }
      return { content: [{ type: 'text', text: JSON.stringify({ updated: true, findingId, status }) }] };
    }
  );

  // 35. draft_pr_feedback
  server.tool(
    'draft_pr_feedback',
    'Generate an editable Pull Request review summary and inline comments draft without posting externally.',
    {
      repoId: z.string().optional(),
      jobId: z.string().optional(),
      prNumber: z.number().int().min(1).optional(),
      findingIds: z.array(z.string()).optional()
    },
    async (args) => {
      const job = args.jobId ? db.getJob(args.jobId) : null;
      const repoId = args.repoId ?? job?.repoId;
      const repo = repoId ? db.getRepo(repoId) : db.listRepos()[0] ?? null;
      if (!repo) return mcpError('Repository or jobId required to draft PR feedback.');
      const allFindings: ReviewFinding[] = job?.resultJson?.findings ?? db.listFindingsForRepo(repo.id);
      const selectedSet = new Set(args.findingIds ?? []);
      const chosen = selectedSet.size > 0 ? allFindings.filter((f) => selectedSet.has(f.id)) : allFindings.slice(0, 12);
      const lines = chosen.map((f) => `- **[${f.severity.toUpperCase()}]** \`${f.file}:${f.line_start}\` — ${f.title}: ${f.patch_suggestion ?? f.body.slice(0, 140)}`);
      const markdown = [
        `## CodePulse Review Draft${args.prNumber ? ` (PR #${args.prNumber})` : ''}`,
        '',
        lines.length > 0 ? lines.join('\n') : '_No open findings selected._'
      ].join('\n');
      const inlineComments = chosen.map((f) => ({
        findingId: f.id,
        path: f.file,
        line: f.line_start,
        side: 'RIGHT' as const,
        body: `**[${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.patch_suggestion ? `\n\n**Fix:** ${f.patch_suggestion}` : ''}`
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify({ markdown, inlineComments, selectedCount: chosen.length }, null, 2) }]
      };
    }
  );

  // 36. export_sarif
  server.tool(
    'export_sarif',
    'Export a completed scan job into a GitHub Security compatible SARIF v2.1.0 JSON report.',
    {
      jobId: z.string().min(1)
    },
    async ({ jobId }) => {
      const job = db.getJob(jobId);
      if (!job?.resultJson) return mcpError(`Completed job "${jobId}" not found.`);
      const repo = db.getRepo(job.repoId);
      const sarif = renderSarifReport(job.resultJson, {
        toolVersion: MCP_PACKAGE_VERSION,
        repoUri: repo?.githubOwner && repo?.githubRepo ? `https://github.com/${repo.githubOwner}/${repo.githubRepo}` : undefined
      });
      return { content: [{ type: 'text', text: JSON.stringify(sarif, null, 2) }] };
    }
  );

  // 37. export_pr_receipt
  server.tool(
    'export_pr_receipt',
    'Generate a verifiable cryptographic PR Guarantee Receipt (SHA-256 digest + severity counts + gate status) for a completed job.',
    {
      jobId: z.string().min(1)
    },
    async ({ jobId }) => {
      const job = db.getJob(jobId);
      if (!job?.resultJson) return mcpError(`Completed job "${jobId}" not found.`);
      const repo = db.getRepo(job.repoId);
      const receipt = generatePrGuaranteeReceipt({
        repoName: repo?.name ?? 'repository',
        headRef: job.headRef ?? 'HEAD',
        baseRef: job.baseRef ?? undefined,
        output: job.resultJson
      });
      return { content: [{ type: 'text', text: JSON.stringify(receipt, null, 2) }] };
    }
  );

  // 38. get_compressed_context
  server.tool(
    'get_compressed_context',
    'Generate an ultra-compressed Smart Context Pack (Markdown or XML) ranked by AST connectivity for optimal LLM prompting.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      format: z.enum(['markdown', 'xml']).default('markdown')
    },
    async ({ repoPath, repoId, format }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      await ensureGraphIndexed(repo.id, absRepo);
      const pack = await generateSmartContextPack({
        db,
        repoId: repo.id,
        repoPath: absRepo,
        repoName: repo.name,
        format
      });
      return { content: [{ type: 'text', text: JSON.stringify(pack, null, 2) }] };
    }
  );

  // 39. get_seo_geo_vitals
  server.tool(
    'get_seo_geo_vitals',
    'Audit local repository source code for technical SEO, Generative Engine Optimization (GEO), schema markup, and llms.txt readiness.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      siteUrl: z.string().default('https://example.com')
    },
    async ({ repoPath, repoId, siteUrl }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      const result = await scanSeoAndGeo({ repoPath: absRepo });
      const assets = await generateSeoGeoAssetsForRepo(absRepo, siteUrl);
      return { content: [{ type: 'text', text: JSON.stringify({ ...result, assets }, null, 2) }] };
    }
  );

  // 40. get_security_trends
  server.tool(
    'get_security_trends',
    'Retrieve 30/90-day security velocity trends, Churn x Complexity hotspots, and signed team baseline status.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      days: z.number().int().min(7).max(365).default(90)
    },
    async ({ repoPath, repoId, days }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      await ensureGraphIndexed(repo.id, absRepo);
      const trends = db.getSecurityTrends(repo.id, days);
      const nodes = db.getAstNodesForRepo(repo.id);
      const hotspots = await computeHotspotMatrix(absRepo, nodes, 15).catch(() => []);
      const baseline = await verifyTeamBaseline(absRepo).catch(() => null);
      return { content: [{ type: 'text', text: JSON.stringify({ repoId: repo.id, days, trends, hotspots, baseline }, null, 2) }] };
    }
  );

  // 41. simulate_blast_radius
  server.tool(
    'simulate_blast_radius',
    'Run a "What-If" breakage simulation across the cached AST call/import graph for any file or symbol.',
    {
      file: z.string().min(1),
      symbol: z.string().optional(),
      repoPath: z.string().optional(),
      repoId: z.string().optional()
    },
    async ({ file, symbol, repoPath, repoId }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      await ensureGraphIndexed(repo.id, absRepo);
      const indexer = new TreeSitterGraphIndexer(db);
      const blast = indexer.queryBlastRadius(repo.id, [file], symbol ? [symbol] : []);
      const affectedSet = new Set([file, ...blast.dependents]);
      const affectedRoutes = db
        .getAstNodesForRepo(repo.id)
        .filter((n) => n.kind === 'route' && affectedSet.has(n.file))
        .map((n) => ({ file: n.file, route: n.name, line: n.lineStart }));
      return { content: [{ type: 'text', text: JSON.stringify({ targetFile: file, symbol: symbol ?? null, ...blast, affectedRoutes }, null, 2) }] };
    }
  );

  // 42. run_terminal_command
  server.tool(
    'run_terminal_command',
    `Execute a strictly allowlisted non-interactive developer command (${SAFE_DEVELOPER_ALLOWLIST.join(', ')}) inside the locked repository root.`,
    {
      command: z.string().min(1),
      repoPath: z.string().optional(),
      repoId: z.string().optional()
    },
    async ({ command, repoPath, repoId }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      let parsed;
      try {
        parsed = parseSafeDeveloperCommand(command);
      } catch (err) {
        return mcpError((err as Error).message, `Allowed commands: ${SAFE_DEVELOPER_ALLOWLIST.join(', ')}`);
      }
      try {
        const res = await runCommand(parsed.bin, parsed.args, { cwd: absRepo, timeoutMs: 90_000 });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ok: res.exitCode === 0,
                  exitCode: res.exitCode,
                  cwd: absRepo,
                  output: maskSecrets(`${res.stdout}\n${res.stderr}`.trim().slice(0, 14_000))
                },
                null,
                2
              )
            }
          ]
        };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 43. get_rules
  server.tool(
    'get_rules',
    'Read repository `.codepulse.yml` rules, output/export rules, and `.codepulseignore` patterns.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional()
    },
    async ({ repoPath, repoId }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      const ymlPath = safeResolveInside(absRepo, '.codepulse.yml');
      const ignorePath = safeResolveInside(absRepo, '.codepulseignore');
      const ymlContent = await fs.readFile(ymlPath, 'utf8').catch(() => null);
      const ignoreContent = await fs.readFile(ignorePath, 'utf8').catch(() => '');
      const outputRule = db.getOutputRuleForRepo(repo.id) ?? db.getOutputRuleForRepo(null);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repoId: repo.id,
                hasCodepulseYml: ymlContent !== null,
                codepulseYml: ymlContent ?? 'privacy_firewall: true\narchitecture:\n  forbidCircular: true\n',
                ignorePatterns: ignoreContent.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')),
                outputRule
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 44. update_rules
  server.tool(
    'update_rules',
    'Safely update `.codepulse.yml` rules or per-repo output/comment settings.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      codepulseYml: z.string().optional(),
      outputRule: z
        .object({
          exportDir: z.string().optional(),
          autoSave: z.boolean().optional(),
          postGithubComments: z.boolean().optional(),
          commentPolicy: z.enum(['fresh_per_commit', 'update_summary']).optional(),
          minSeverity: z.enum(['critical', 'high', 'medium', 'low']).optional()
        })
        .optional()
    },
    async ({ repoPath, repoId, codepulseYml, outputRule }) => {
      const repo = resolveRepo(repoPath, repoId);
      const absRepo = repo.localPath ?? defaultRepoPath;
      if (typeof codepulseYml === 'string') {
        const ymlPath = safeResolveInside(absRepo, '.codepulse.yml');
        await writeFileAtomic(ymlPath, codepulseYml, absRepo);
      }
      let savedRule = null;
      if (outputRule) {
        const existing = db.getOutputRuleForRepo(repo.id);
        savedRule = db.upsertOutputRule({
          id: `rule-${repo.id}`,
          repoId: repo.id,
          exportDir: outputRule.exportDir ?? existing?.exportDir ?? './reports',
          filenameTemplate: existing?.filenameTemplate ?? '{repo}-{branch}-{date}-{mode}.md',
          autoSave: outputRule.autoSave ?? existing?.autoSave ?? false,
          postGithubComments: outputRule.postGithubComments ?? existing?.postGithubComments ?? true,
          commentPolicy: outputRule.commentPolicy ?? existing?.commentPolicy ?? 'update_summary',
          minSeverity: outputRule.minSeverity ?? existing?.minSeverity ?? 'low'
        });
      }
      return { content: [{ type: 'text', text: JSON.stringify({ updated: true, repoId: repo.id, savedRule }, null, 2) }] };
    }
  );

  // 45. preflight_edit_guard
  server.tool(
    'preflight_edit_guard',
    'Pre-Edit AI Guardrail (<50ms warm): inspect callers, tests, coupled contracts, wheel-reinvention duplicate helpers, and Constitution rules BEFORE editing a file.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      targetFile: z.string().min(1),
      symbolName: z.string().optional(),
      intentSummary: z.string().optional()
    },
    async ({ repoPath, repoId, targetFile, symbolName, intentSummary }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const res = await preflightEditGuard({
          db,
          repoId: repo.id,
          repoPath: repo.localPath ?? defaultRepoPath,
          targetFile,
          symbolName,
          intentSummary
        });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 46. verify_agent_patch
  server.tool(
    'verify_agent_patch',
    'Post-write fast incremental verification (<150ms): runs Graph Delta broken-caller detection, Repo Constitution rules, AST security queries, and secret scan on changed files.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      changedFiles: z.array(z.string()).min(1)
    },
    async ({ repoPath, repoId, changedFiles }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const res = await verifyAgentPatch({
          db,
          repoId: repo.id,
          repoPath: repo.localPath ?? defaultRepoPath,
          changedFiles
        });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 47. sync_repo_constitution
  server.tool(
    'sync_repo_constitution',
    'Compile AGENTS.md, CLAUDE.md, .cursorrules & .agents/*.md into `.codepulse/constitution.yml` for 0ms/0-token deterministic rule enforcement.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional()
    },
    async ({ repoPath, repoId }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const abs = repo.localPath ?? defaultRepoPath;
        const synced = await syncRepoConstitution({ repoPath: abs });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  configPath: synced.configPath,
                  sources: synced.constitution.sources,
                  rulesCount: synced.constitution.rules.length,
                  rules: synced.constitution.rules
                },
                null,
                2
              )
            }
          ]
        };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 48. prove_finding_and_fix
  server.tool(
    'prove_finding_and_fix',
    'Run Red -> Green Adversarial Worktree Proof: confirm bug reproduction test fails (RED), apply coordinated single/multi-file patch, and prove tests pass (GREEN).',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      findingId: z.string().min(1),
      customPatchByFile: z.record(z.string(), z.string()).optional(),
      reproTestPath: z.string().optional(),
      reproTestContent: z.string().optional(),
      testCommand: z.array(z.string()).optional()
    },
    async ({ repoPath, repoId, findingId, customPatchByFile, reproTestPath, reproTestContent, testCommand }) => {
      try {
        if (testCommand && testCommand.length > 0) {
          parseSafeDeveloperCommand(testCommand.join(' '));
        }
        const repo = resolveRepo(repoPath, repoId);
        const res = await proveFindingAndFix(db, {
          repoId: repo.id,
          repoPath: repo.localPath ?? defaultRepoPath,
          findingId,
          customPatchByFile,
          reproTestPath,
          reproTestContent,
          testCommand
        });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 49. analyze_behavioral_diff
  server.tool(
    'analyze_behavioral_diff',
    'Generate plain-English behavioral delta analysis (removed auth/CSRF guards, new side effects, complexity jumps, required DTO changes) across uncommitted or branch diff.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      baseRef: z.string().optional()
    },
    async ({ repoPath, repoId, baseRef }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const abs = repo.localPath ?? defaultRepoPath;
        const git = new GitAdapter(abs);
        const diffFiles = (await git.isGitRepo())
          ? baseRef
            ? await git.getBranchDiff(baseRef, 'HEAD')
            : await git.getLocalUncommittedDiff()
          : [];
        const res = analyzeBehavioralDiff(diffFiles);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 50. run_pre_pr_check
  server.tool(
    'run_pre_pr_check',
    'Run complete pre-push flight check: Behavioral Diff + Graph Delta + Selective Tests + Constitution Rules + Env Parity + Slopsquatting Shield + PR Split advisor.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      baseRef: z.string().optional(),
      runSelectiveTests: z.boolean().optional()
    },
    async ({ repoPath, repoId, baseRef, runSelectiveTests }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const res = await runPrePrFlightCheck({
          db,
          repoId: repo.id,
          repoPath: repo.localPath ?? defaultRepoPath,
          baseRef,
          runSelectiveTests
        });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 51. get_module_brain
  server.tool(
    'get_module_brain',
    'Query persistent SQLite FTS5 Project Brain for architectural decisions (ADRs), rejected review patterns, conventions, and defect history.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      query: z.string().optional(),
      modulePath: z.string().optional(),
      limit: z.number().int().min(1).max(40).optional()
    },
    async ({ repoPath, repoId, query, modulePath, limit }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const brain = new ProjectBrain(db);
        const res = brain.queryModuleBrain({ repoId: repo.id, query, modulePath, limit });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
    }
  );

  // 52. record_architecture_decision
  server.tool(
    'record_architecture_decision',
    'Store an Architectural Decision Record (ADR), review feedback learning, or convention into the persistent SQLite FTS5 Project Brain.',
    {
      repoPath: z.string().optional(),
      repoId: z.string().optional(),
      kind: z.enum(['decision', 'review_learning', 'bug_history', 'convention']).default('decision'),
      modulePath: z.string().optional(),
      title: z.string().min(1),
      body: z.string().min(1),
      tags: z.array(z.string()).optional(),
      outcome: z.enum(['accepted', 'rejected', 'fixed']).optional()
    },
    async ({ repoPath, repoId, kind, modulePath, title, body, tags, outcome }) => {
      try {
        const repo = resolveRepo(repoPath, repoId);
        const brain = new ProjectBrain(db);
        const entry = brain.recordEntry({ repoId: repo.id, kind, modulePath, title, body, tags, outcome });
        return { content: [{ type: 'text', text: JSON.stringify(entry, null, 2) }] };
      } catch (err) {
        return mcpError(maskSecrets((err as Error).message));
      }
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
