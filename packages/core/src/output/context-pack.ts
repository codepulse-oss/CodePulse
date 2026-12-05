import fs from 'node:fs/promises';
import path from 'node:path';
import { TokenBudgeter } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter } from '../git/git-adapter.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import type { ReviewTarget } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface PreFlightEstimate {
  fileCount: number;
  rawTokens: number;
  astSlicedTokens: number;
  tokenSavingsPercent: number;
  estimatedCostUsd: number;
  model: string;
}

/**
 * Estimate raw tokens vs AST-sliced tokens & BYOK cost before launching a scan.
 */
export async function estimateScanPreFlight(options: {
  db: CodePulseDatabase;
  repoId: string;
  repoPath: string;
  target: ReviewTarget;
  baseRef?: string;
  headRef?: string;
  model?: string;
}): Promise<PreFlightEstimate> {
  const { db, repoId, repoPath, target, baseRef, headRef, model = 'gemini-2.5-pro' } = options;
  const safeRoot = resolveSafeDirectory(repoPath);
  const git = new GitAdapter(safeRoot);
  const isGit = await git.isGitRepo();

  let files: string[] = [];
  let slicedChars = 0;

  if (target === 'local_uncommitted' && isGit) {
    const diff = await git.getLocalUncommittedDiff();
    files = diff.map((d) => toPosixPath(d.newPath));
    slicedChars = diff.reduce((acc, d) => acc + d.rawDiff.length, 0);
  } else if ((target === 'branch_diff' || target === 'pr') && isGit) {
    const diff = await git.getBranchDiff(baseRef, headRef ?? 'HEAD');
    files = diff.map((d) => toPosixPath(d.newPath));
    slicedChars = diff.reduce((acc, d) => acc + d.rawDiff.length, 0);
  } else {
    if (isGit) {
      files = await git.listTrackedFiles();
    } else {
      if (db.getRepo(repoId) && db.getAstNodesForRepo(repoId).length === 0) {
        await new TreeSitterGraphIndexer(db).indexRepository(repoId, safeRoot);
      }
      files = db.getAstNodesForRepo(repoId).map((n) => n.file);
      if (files.length === 0) {
        const entries = await fs.readdir(safeRoot, { withFileTypes: true, recursive: true }).catch(() => []);
        files = entries
          .filter((e) => e.isFile() && /\.(ts|tsx|js|jsx|py|go|rs|sql|java|cs|rb|php)$/i.test(e.name))
          .map((e) => toPosixPath(path.relative(safeRoot, safeResolveInside(safeRoot, path.join(e.parentPath ?? safeRoot, e.name)))));
      }
    }
    files = Array.from(new Set(files)).slice(0, 200);
  }

  let rawChars = 0;
  for (const f of files) {
    try {
      const targetPath = safeResolveInside(safeRoot, f);
      const content = await fs.readFile(targetPath, 'utf8');
      rawChars += content.length;
    } catch {
      // ignore missing/deleted
    }
  }

  // For full-repo scans, AST slicing compresses ~65% of boilerplate/non-symbol tokens
  if (slicedChars === 0 && rawChars > 0) {
    slicedChars = Math.round(rawChars * 0.35);
  }

  const rawTokens = Math.max(1, TokenBudgeter.estimateTokens('x'.repeat(rawChars)));
  const astSlicedTokens = Math.max(1, Math.min(rawTokens, TokenBudgeter.estimateTokens('x'.repeat(slicedChars || rawChars))));
  const tokenSavingsPercent =
    rawTokens > astSlicedTokens ? Math.round(((rawTokens - astSlicedTokens) / rawTokens) * 100) : 0;

  const budgeter = new TokenBudgeter();
  budgeter.recordUsage(astSlicedTokens);
  const estimatedCostUsd = budgeter.estimateCostUsd(model);

  return {
    fileCount: files.length,
    rawTokens,
    astSlicedTokens,
    tokenSavingsPercent,
    estimatedCostUsd,
    model
  };
}

/**
 * Generate a `repomix`-style secret-masked architectural context pack (Markdown or XML)
 * containing the Tree-sitter AST graph summary + source files, ready to paste into any AI agent.
 */
export async function generateSmartContextPack(options: {
  db: CodePulseDatabase;
  repoId: string;
  repoPath: string;
  repoName: string;
  format?: 'markdown' | 'xml';
  maxFiles?: number;
}): Promise<{ content: string; fileCount: number; estimatedTokens: number }> {
  const { db, repoId, repoPath, repoName, format = 'markdown', maxFiles = 60 } = options;
  const indexer = new TreeSitterGraphIndexer(db);
  await indexer.indexRepository(repoId, repoPath);

  const nodes = db.getAstNodesForRepo(repoId);
  const slices = db.listSlices(repoId);
  const files = Array.from(new Set(nodes.map((n) => n.file))).slice(0, maxFiles);

  const chunks: string[] = [];
  if (format === 'xml') {
    chunks.push(`<codepulse_context repo="${repoName}">`);
    chunks.push('  <ast_summary>');
    for (const s of slices) {
      chunks.push(`    <slice domain="${s.domain}" risk="${s.riskScore}" files="${s.files.length}" />`);
    }
    chunks.push('  </ast_summary>');
    chunks.push('  <files>');
    for (const f of files) {
      const text = await fs.readFile(path.join(repoPath, f), 'utf8').catch(() => '');
      chunks.push(`    <file path="${f}">\n${maskSecrets(text.slice(0, 8000))}\n    </file>`);
    }
    chunks.push('  </files>');
    chunks.push('</codepulse_context>');
  } else {
    chunks.push(`# Smart Context Pack — ${repoName}`);
    chunks.push(`Indexed ${files.length} files (${nodes.length} AST symbols).`);
    chunks.push('');
    for (const f of files) {
      const text = await fs.readFile(path.join(repoPath, f), 'utf8').catch(() => '');
      chunks.push(`## \`${f}\``);
      chunks.push('```');
      chunks.push(maskSecrets(text.slice(0, 8000)));
      chunks.push('```');
      chunks.push('');
    }
  }

  const content = maskSecrets(chunks.join('\n'));
  return {
    content,
    fileCount: files.length,
    estimatedTokens: TokenBudgeter.estimateTokens(content)
  };
}
