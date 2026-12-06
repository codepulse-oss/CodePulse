import fs from 'node:fs/promises';
import path from 'node:path';
import { PrivacyFirewall } from '../ai/privacy-firewall.js';
import { TokenBudgeter } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter } from '../git/git-adapter.js';
import { computeWeightedPageRank } from '../graph/pagerank-map.js';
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

export interface CompressedContextResult {
  compressedText: string;
  originalTokens: number;
  compressedTokens: number;
  compressionRatio: number;
  tokensSavedPercent: number;
  firewallRedactions: number;
}

function stripMultilineCommentsLinear(input: string): string {
  let out = '';
  let pos = 0;
  while (pos < input.length) {
    const start = input.indexOf('/*', pos);
    if (start < 0) {
      out += input.slice(pos);
      break;
    }
    out += input.slice(pos, start);
    const end = input.indexOf('*/', start + 2);
    if (end < 0) {
      out += input.slice(start);
      break;
    }
    const block = input.slice(start, end + 2);
    if (/(?:TODO|FIXME|@route|@security)/i.test(block)) {
      out += block;
    }
    pos = end + 2;
  }
  return out;
}

/**
 * Repomix-inspired deterministic Context Compressor:
 * strips redundant block comments/excess whitespace while keeping signatures,
 * routes, imports, and code density intact, and scrubs secrets via PrivacyFirewall.
 */
export function compressContextDeterministic(
  filesAndContents: Array<{ file: string; content: string; rankScore?: number }>,
  options?: { maxChars?: number; stripComments?: boolean; enablePrivacyFirewall?: boolean }
): CompressedContextResult {
  const maxChars = options?.maxChars ?? 64_000;
  const stripComments = options?.stripComments !== false;
  const enableFirewall = options?.enablePrivacyFirewall !== false;

  const sorted = [...filesAndContents].sort((a, b) => (b.rankScore ?? 50) - (a.rankScore ?? 50));
  const rawChars = sorted.reduce((acc, item) => acc + item.content.length, 0);
  const originalTokens = Math.max(1, TokenBudgeter.estimateTokens('x'.repeat(rawChars)));

  const firewall = new PrivacyFirewall();
  let firewallRedactions = 0;
  const chunks: string[] = [];
  let usedChars = 0;

  for (const item of sorted) {
    let body = item.content;
    if (stripComments) {
      // Strip multiline /* ... */ comments while preserving JSDoc @route / TODO annotations when compact
      body = stripMultilineCommentsLinear(body);
      // Remove blank/whitespace-only bloat (>1 empty line -> 1 line) and trim trailing spaces
      body = body
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1]!.length > 0))
        .join('\n');
    }

    if (enableFirewall) {
      const res = firewall.redact(body);
      body = res.redacted;
      firewallRedactions += res.entries.length;
    } else {
      body = maskSecrets(body);
    }

    const header = `## ${item.file}${item.rankScore !== undefined ? ` (centrality=${item.rankScore})` : ''}\n\`\`\`\n`;
    const footer = `\n\`\`\`\n`;
    const budgetLeft = maxChars - usedChars;
    if (budgetLeft <= header.length + footer.length + 80) break;

    const slicedBody = body.length + header.length + footer.length > budgetLeft
      ? `${body.slice(0, budgetLeft - header.length - footer.length - 30)}\n/* ...truncated by centrality budget... */`
      : body;
    const section = `${header}${slicedBody}${footer}`;
    chunks.push(section);
    usedChars += section.length;
  }

  const compressedText = maskSecrets(chunks.join('\n'));
  const compressedTokens = Math.max(1, TokenBudgeter.estimateTokens(compressedText));
  const compressionRatio = Number((originalTokens / compressedTokens).toFixed(2));
  const tokensSavedPercent =
    originalTokens > compressedTokens ? Math.round(((originalTokens - compressedTokens) / originalTokens) * 100) : 0;

  return {
    compressedText,
    originalTokens,
    compressedTokens,
    compressionRatio,
    tokensSavedPercent,
    firewallRedactions
  };
}

/**
 * Generate a `repomix`-style secret-masked & PageRank-prioritized architectural context pack
 * (Markdown or XML) containing the Tree-sitter AST graph summary + compressed source files.
 */
export async function generateSmartContextPack(options: {
  db: CodePulseDatabase;
  repoId: string;
  repoPath: string;
  repoName: string;
  format?: 'markdown' | 'xml';
  maxFiles?: number;
  compress?: boolean;
}): Promise<{ content: string; fileCount: number; estimatedTokens: number; compressionRatio: number }> {
  const { db, repoId, repoPath, repoName, format = 'markdown', maxFiles = 2000, compress = true } = options;
  const indexer = new TreeSitterGraphIndexer(db);
  await indexer.indexRepository(repoId, repoPath);

  const nodes = db.getAstNodesForRepo(repoId);
  const edges = db.getAstEdgesForRepo(repoId);
  const slices = db.listSlices(repoId);
  const ranked = computeWeightedPageRank(nodes, edges);
  const scoreMap = new Map(ranked.map((r) => [r.file, r.normalizedScore]));
  const files = ranked.length > 0
    ? ranked.slice(0, maxFiles).map((r) => r.file)
    : Array.from(new Set(nodes.map((n) => n.file))).slice(0, maxFiles);

  const loadedFiles: Array<{ file: string; content: string; rankScore: number }> = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(repoPath, f), 'utf8').catch(() => '');
    loadedFiles.push({ file: f, content: text, rankScore: scoreMap.get(f) ?? 50 });
  }

  let compressionRatio = 1;
  const chunks: string[] = [];
  if (format === 'xml') {
    const compressed = compress
      ? compressContextDeterministic(loadedFiles, { maxChars: 96_000 })
      : null;
    compressionRatio = compressed?.compressionRatio ?? 1;
    chunks.push(`<codepulse_context repo="${repoName}" compression_ratio="${compressionRatio}">`);
    chunks.push('  <ast_summary>');
    for (const s of slices) {
      chunks.push(`    <slice domain="${s.domain}" risk="${s.riskScore}" files="${s.files.length}" />`);
    }
    chunks.push('  </ast_summary>');
    chunks.push('  <files>');
    for (const item of loadedFiles) {
      chunks.push(`    <file path="${item.file}" centrality="${item.rankScore}">\n${maskSecrets(item.content.slice(0, 8000))}\n    </file>`);
    }
    chunks.push('  </files>');
    chunks.push('</codepulse_context>');
  } else if (compress) {
    const compressed = compressContextDeterministic(loadedFiles, { maxChars: 96_000 });
    compressionRatio = compressed.compressionRatio;
    chunks.push(`# Smart Context Pack — ${repoName}`);
    chunks.push(
      `Indexed ${files.length} PageRank-prioritized files (${nodes.length} AST symbols). Compression: ${compressed.compressionRatio}x (${compressed.tokensSavedPercent}% tokens saved).`
    );
    chunks.push('');
    chunks.push(compressed.compressedText);
  } else {
    chunks.push(`# Smart Context Pack — ${repoName}`);
    chunks.push(`Indexed ${files.length} files (${nodes.length} AST symbols).`);
    chunks.push('');
    for (const item of loadedFiles) {
      chunks.push(`## \`${item.file}\``);
      chunks.push('```');
      chunks.push(maskSecrets(item.content.slice(0, 8000)));
      chunks.push('```');
      chunks.push('');
    }
  }

  const content = maskSecrets(chunks.join('\n'));
  return {
    content,
    fileCount: files.length,
    estimatedTokens: TokenBudgeter.estimateTokens(content),
    compressionRatio
  };
}
