import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import MagicString from 'magic-string';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase, PatchAttemptRecord } from '../db/database.js';
import { detectRepoFormattingStyle } from '../sast/oxlint-runner.js';
import { commandExists, parseSafeDeveloperCommand, runCommand } from '../utils/process.js';
import { maskSecrets, safeResolveInside, toPosixPath, writeFileAtomic } from '../utils/platform.js';

export interface SearchReplaceBlock {
  index: number;
  search: string;
  replace: string;
}

export interface PatchSnapshotRecord {
  snapshotId: string;
  file: string;
  createdAt: string;
  originalContent: string;
}

/**
 * Parse Aider-style `<<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE` blocks cleanly.
 */
export function parseSearchReplaceBlocks(text: string): SearchReplaceBlock[] {
  const blocks: SearchReplaceBlock[] = [];
  const lines = text.split(/\r?\n/);
  let idx = 0;
  let state: 'idle' | 'search' | 'replace' = 'idle';
  let searchBuf: string[] = [];
  let replaceBuf: string[] = [];
  for (const line of lines) {
    if (state === 'idle') {
      if (/^<{7}\s*SEARCH\s*$/.test(line)) {
        state = 'search';
        searchBuf = [];
        replaceBuf = [];
      }
    } else if (state === 'search') {
      if (/^={7}\s*$/.test(line)) {
        state = 'replace';
      } else {
        searchBuf.push(line);
      }
    } else if (/^>{7}\s*REPLACE\s*$/.test(line)) {
      blocks.push({ index: idx++, search: searchBuf.join('\n'), replace: replaceBuf.join('\n') });
      state = 'idle';
    } else {
      replaceBuf.push(line);
    }
  }
  return blocks;
}

/**
 * Apply parsed `SEARCH/REPLACE` blocks with exact match first and whitespace-tolerant
 * line-trim fallback, optionally filtered to specific hunk indices (`GitButler` style).
 */
export function applySearchReplaceBlocks(
  originalContent: string,
  blocks: SearchReplaceBlock[],
  selectedIndices?: number[]
): { updatedContent: string; appliedCount: number; failedCount: number } {
  let content = originalContent;
  let appliedCount = 0;
  let failedCount = 0;
  const allowSet = selectedIndices ? new Set(selectedIndices) : null;

  for (const block of blocks) {
    if (allowSet && !allowSet.has(block.index)) continue;
    if (!block.search) {
      failedCount++;
      continue;
    }

    if (content.includes(block.search)) {
      content = content.replace(block.search, () => block.replace);
      appliedCount++;
      continue;
    }

    // Fuzzy whitespace-tolerant line match fallback
    const norm = (s: string) => s.split(/\r?\n/).map((l) => l.trimEnd());
    const contentLines = content.split(/\r?\n/);
    const searchLines = norm(block.search);
    let matchedStart = -1;
    for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
      let ok = true;
      for (let j = 0; j < searchLines.length; j++) {
        if (contentLines[i + j]!.trim() !== searchLines[j]!.trim()) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matchedStart = i;
        break;
      }
    }

    if (matchedStart >= 0) {
      const replacementLines = block.replace.split(/\r?\n/);
      const nextLines = [
        ...contentLines.slice(0, matchedStart),
        ...replacementLines,
        ...contentLines.slice(matchedStart + searchLines.length)
      ];
      content = nextLines.join('\n');
      appliedCount++;
    } else {
      failedCount++;
    }
  }

  return { updatedContent: content, appliedCount, failedCount };
}

export interface SurgicalSpanEdit {
  start: number;
  end: number;
  replacement: string;
}

/**
 * Apply byte/character-exact AST span edits cleanly using `MagicString` without shifting offsets.
 */
export function applySurgicalSpanEdits(
  originalContent: string,
  edits: SurgicalSpanEdit[]
): { updatedContent: string; appliedCount: number } {
  if (edits.length === 0) return { updatedContent: originalContent, appliedCount: 0 };
  const s = new MagicString(originalContent);
  let appliedCount = 0;
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let lastStart = originalContent.length + 1;
  for (const ed of sorted) {
    if (ed.start < 0 || ed.end < ed.start || ed.end > originalContent.length || ed.end > lastStart) {
      continue;
    }
    s.overwrite(ed.start, ed.end, ed.replacement);
    lastStart = ed.start;
    appliedCount++;
  }
  return { updatedContent: s.toString(), appliedCount };
}

/**
 * Format patched code in-memory using `prettier/standalone` with static ESBuild-safe plugin imports
 * so standalone/asar builds never perform dynamic fs plugin resolution.
 */
export async function formatPatchedSource(
  filePath: string,
  content: string,
  style?: { tabWidth?: number; singleQuote?: boolean; semi?: boolean }
): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const parserByExt: Record<string, string> = {
    '.ts': 'typescript',
    '.mts': 'typescript',
    '.cts': 'typescript',
    '.tsx': 'typescript',
    '.js': 'babel',
    '.mjs': 'babel',
    '.cjs': 'babel',
    '.jsx': 'babel',
    '.json': 'json',
    '.css': 'css',
    '.scss': 'scss',
    '.less': 'less',
    '.html': 'html',
    '.md': 'markdown',
    '.yaml': 'yaml',
    '.yml': 'yaml'
  };
  const parser = parserByExt[ext];
  if (!parser) return content;

  try {
    const [prettier, tsMod, babelMod, estreeMod, postcssMod, htmlMod, mdMod, yamlMod] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/typescript'),
      import('prettier/plugins/babel'),
      import('prettier/plugins/estree'),
      import('prettier/plugins/postcss'),
      import('prettier/plugins/html'),
      import('prettier/plugins/markdown'),
      import('prettier/plugins/yaml')
    ]);
    const unwrap = (m: unknown) => ((m as { default?: unknown }).default ?? m) as never;
    return await prettier.format(content, {
      parser,
      tabWidth: style?.tabWidth ?? 2,
      singleQuote: style?.singleQuote ?? true,
      semi: style?.semi ?? true,
      plugins: [
        unwrap(tsMod),
        unwrap(babelMod),
        unwrap(estreeMod),
        unwrap(postcssMod),
        unwrap(htmlMod),
        unwrap(mdMod),
        unwrap(yamlMod)
      ]
    });
  } catch {
    return content;
  }
}

/**
 * Save a GitButler-style pre-fix snapshot before mutating a workspace file for 1-click Undo.
 */
export async function createPreFixSnapshot(repoPath: string, fileRel: string): Promise<PatchSnapshotRecord> {
  const cleanRel = toPosixPath(fileRel);
  const absFile = safeResolveInside(repoPath, cleanRel);
  const originalContent = await fs.readFile(absFile, 'utf8');
  const snapshotId = `snap-${crypto.randomBytes(6).toString('hex')}`;
  const snapDir = path.join(repoPath, '.codepulse', 'snapshots');
  await fs.mkdir(snapDir, { recursive: true });
  const record: PatchSnapshotRecord = {
    snapshotId,
    file: cleanRel,
    createdAt: new Date().toISOString(),
    originalContent
  };
  await writeFileAtomic(safeResolveInside(snapDir, `${snapshotId}.json`), JSON.stringify(record), snapDir);
  return record;
}

/**
 * Restore a file to its exact pre-fix snapshot state (1-Click Undo).
 */
export async function restorePreFixSnapshot(repoPath: string, snapshotId: string): Promise<{ restoredFile: string; snapshotId: string }> {
  if (!/^snap-[0-9a-f]{12}$/i.test(snapshotId)) {
    throw new Error('Invalid snapshot ID.');
  }
  const snapDir = path.join(repoPath, '.codepulse', 'snapshots');
  const snapFile = safeResolveInside(snapDir, `${snapshotId}.json`);
  const record = JSON.parse(await fs.readFile(snapFile, 'utf8')) as PatchSnapshotRecord;
  const targetAbs = safeResolveInside(repoPath, record.file);
  await writeFileAtomic(targetAbs, record.originalContent, repoPath);
  return { restoredFile: record.file, snapshotId };
}

export interface AutoFixRequest {
  repoId: string;
  repoPath: string;
  findingId: string;
  optIn?: boolean;
  validationCommand?: string[];
  aiClient?: ByokAiClient;
  keepWorktree?: boolean;
  selectedHunkIndices?: number[];
  manualPatchedContent?: string;
  snippetStartLine?: number;
  snippetEndLine?: number;
}

/**
 * Controlled Auto-Fix Engine:
 * - Off by default (`repo.autofixEnabled` or explicit `optIn: true` required).
 * - Clones into an isolated `git worktree` on branch `codepulse/fix-<shortId>`.
 * - Applies fix, runs validation (`tsc --noEmit` / tests) inside worktree.
 * - NEVER pushes directly to `main` and NEVER marks a finding `verified_fixed` directly:
 *   always marks finding `uncertain` until `revalidateFindings` promotes it!
 */
export async function runControlledAutoFix(
  db: CodePulseDatabase,
  req: AutoFixRequest
): Promise<PatchAttemptRecord> {
  const repo = db.getRepo(req.repoId);
  if (!repo) {
    throw new Error(`Repository not found: ${req.repoId}`);
  }
  const envEnabled = process.env.CODEPULSE_AUTOFIX_ENABLED === 'true';
  if (!repo.autofixEnabled && !req.optIn && !envEnabled) {
    throw new Error(
      'Controlled Auto-Fix is disabled by default. Enable autofix on the repository or pass explicit optIn: true.'
    );
  }

  const finding = db.getFinding(req.findingId);
  if (!finding) {
    throw new Error(`Finding not found: ${req.findingId}`);
  }

  const targetFileRel = toPosixPath(finding.file);
  const sourceFileAbs = safeResolveInside(req.repoPath, targetFileRel);
  const originalContent = await fs.readFile(sourceFileAbs, 'utf8');
  if (req.manualPatchedContent !== undefined) {
    if (req.manualPatchedContent.includes('[REDACTED') && !originalContent.includes('[REDACTED')) {
      throw new Error('Refusing to apply manual patch containing [REDACTED] placeholder tokens.');
    }
  }

  const shortId = crypto.randomBytes(4).toString('hex');
  const branchName = `codepulse/fix-${shortId}`;
  const worktreesRoot = path.join(req.repoPath, '.codepulse', 'worktrees');
  const worktreePath = safeResolveInside(worktreesRoot, shortId);
  await fs.mkdir(worktreesRoot, { recursive: true });
  await runCommand('git', ['worktree', 'prune'], { cwd: req.repoPath, timeoutMs: 10_000 }).catch(() => undefined);
  await fs.rm(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  await runCommand('git', ['branch', '-D', branchName], { cwd: req.repoPath, timeoutMs: 10_000 }).catch(() => undefined);

  // Create isolated git worktree
  const wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath], {
    cwd: req.repoPath,
    timeoutMs: 30_000
  });
  if (wtAdd.exitCode !== 0) {
    throw new Error(`Failed to create isolated git worktree: ${wtAdd.stderr || wtAdd.stdout}`);
  }

  try {
    const targetFileAbs = safeResolveInside(worktreePath, targetFileRel);
    // Sync uncommitted/untracked target file from main working tree into isolated worktree
    await fs.mkdir(path.dirname(targetFileAbs), { recursive: true });
    await fs.writeFile(targetFileAbs, originalContent, 'utf8');

    const fmtProfile = await detectRepoFormattingStyle(req.repoPath);
    let patchedContent: string | null = null;
    if (req.manualPatchedContent !== undefined) {
      if (req.manualPatchedContent.includes('[REDACTED') && !originalContent.includes('[REDACTED')) {
        throw new Error('Refusing to apply manual patch containing [REDACTED] placeholder tokens.');
      }
      if (
        typeof req.snippetStartLine === 'number' &&
        typeof req.snippetEndLine === 'number' &&
        req.snippetStartLine >= 1 &&
        req.snippetEndLine >= req.snippetStartLine - 1
      ) {
        const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
        const origLines = originalContent.split(/\r?\n/);
        const sStart = Math.max(1, Math.min(origLines.length + 1, Math.floor(req.snippetStartLine)));
        const sEnd = Math.max(sStart - 1, Math.min(origLines.length, Math.floor(req.snippetEndLine)));
        const editedLines = req.manualPatchedContent.split(/\r?\n/);
        const merged = [...origLines.slice(0, sStart - 1), ...editedLines, ...origLines.slice(sEnd)].join(eol);
        if (merged !== originalContent) {
          patchedContent = merged;
        }
      } else if (req.manualPatchedContent && req.manualPatchedContent !== originalContent) {
        patchedContent = req.manualPatchedContent;
      }
    } else if (req.aiClient?.isConfigured()) {
      const quoteHint = fmtProfile.singleQuote ? 'single quotes' : 'double quotes';
      const semiHint = fmtProfile.semi ? 'semicolons' : 'no semicolons';
      const aiRes = await req.aiClient.complete({
        systemPrompt: `You are fixing a verified code finding safely using surgical SEARCH/REPLACE blocks.
Follow repo style (${fmtProfile.tool}: ${fmtProfile.tabWidth}-space indent, ${quoteHint}, ${semiHint}).
Required output format (one or more blocks):
<<<<<<< SEARCH
exact existing lines from the file
=======
minimal replacement lines
>>>>>>> REPLACE`,
        userPrompt: JSON.stringify({
          finding: {
            title: finding.title,
            body: finding.body,
            line_start: finding.line_start,
            line_end: finding.line_end,
            recommendation: finding.recommendation,
            patch_suggestion: finding.patch_suggestion
          },
          file_content: originalContent
        }),
        temperature: 0.05
      });
      const rawAiText = aiRes.text.trim();
      const blocks = parseSearchReplaceBlocks(rawAiText);
      if (blocks.length > 0) {
        const applied = applySearchReplaceBlocks(originalContent, blocks, req.selectedHunkIndices);
        if (applied.appliedCount > 0 && applied.updatedContent !== originalContent) {
          patchedContent = applied.updatedContent;
        }
      } else {
        const fencedMatch = /^```[A-Za-z0-9_-]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(rawAiText);
        if (fencedMatch?.[1] && fencedMatch[1] !== originalContent) {
          patchedContent = fencedMatch[1];
        }
      }
    } else if (finding.patch_suggestion && !finding.patch_suggestion.startsWith('---')) {
      const blocks = parseSearchReplaceBlocks(finding.patch_suggestion);
      if (blocks.length > 0) {
        const applied = applySearchReplaceBlocks(originalContent, blocks, req.selectedHunkIndices);
        if (applied.appliedCount > 0 && applied.updatedContent !== originalContent) {
          patchedContent = applied.updatedContent;
        }
      } else {
        // Deterministic line-range replacement when patch_suggestion contains clean replacement lines
        const lines = originalContent.split(/\r?\n/);
        const safeStart = Math.max(1, finding.line_start);
        const safeEnd = Math.max(safeStart, finding.line_end);
        const before = lines.slice(0, safeStart - 1);
        const after = lines.slice(safeEnd);
        const replacementLines = finding.patch_suggestion.split(/\r?\n/);
        patchedContent = [...before, ...replacementLines, ...after].join('\n');
      }
    }

    if (!patchedContent) {
      throw new Error('Could not synthesize a deterministic or AI patch for this finding.');
    }

    patchedContent = await formatPatchedSource(targetFileRel, patchedContent, fmtProfile);

    const fixReview = verifyProposedPatchDiff(originalContent, patchedContent, targetFileRel);
    if (!fixReview.ok) {
      throw new Error(`Patch rejected by fix-review verifier: ${fixReview.reasons.join('; ')}`);
    }

    await writeFileAtomic(targetFileAbs, patchedContent);

    // Run validation checks inside the isolated worktree
    const { passed, output } = await runWorktreeValidation(worktreePath, req.validationCommand);

    await runCommand('git', ['add', '-N', targetFileRel], {
      cwd: worktreePath,
      timeoutMs: 10_000
    }).catch(() => undefined);
    const diffRes = await runCommand('git', ['diff', '--unified=3'], {
      cwd: worktreePath,
      timeoutMs: 15_000
    });
    const diffPatch = maskSecrets(diffRes.stdout);

    // Explicit lifecycle rule (`clawpatch`): NEVER mark fixed right away — mark `uncertain` until `revalidate`!
    db.updateFindingStatus(finding.id, 'uncertain');

    const attempt = db.savePatchAttempt({
      id: `patch-${shortId}`,
      findingId: finding.id,
      repoId: req.repoId,
      worktreePath,
      branchName,
      diffPatch,
      checksPassed: passed,
      checksOutput: output,
      status: 'uncertain',
      prUrl: null
    });

    return attempt;
  } finally {
    if (!req.keepWorktree) {
      await runCommand('git', ['worktree', 'remove', '--force', worktreePath], {
        cwd: req.repoPath,
        timeoutMs: 15_000
      }).catch(() => undefined);
      await fs.rm(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
      await runCommand('git', ['worktree', 'prune'], {
        cwd: req.repoPath,
        timeoutMs: 10_000
      }).catch(() => undefined);
      await runCommand('git', ['branch', '-D', branchName], {
        cwd: req.repoPath,
        timeoutMs: 10_000
      }).catch(() => undefined);
    }
  }
}

async function runWorktreeValidation(
  worktreePath: string,
  customCommand?: string[]
): Promise<{ passed: boolean; output: string }> {
  if (customCommand && customCommand.length > 0) {
    const parsed = parseSafeDeveloperCommand(customCommand.join(' '));
    const res = await runCommand(parsed.executable, parsed.args, { cwd: worktreePath, timeoutMs: 90_000 });
    return {
      passed: res.exitCode === 0,
      output: maskSecrets(`${res.stdout}\n${res.stderr}`.trim().slice(0, 8000))
    };
  }

  const outputs: string[] = [];
  let passed = true;

  try {
    await fs.access(path.join(worktreePath, 'tsconfig.json'));
    if (await commandExists('tsc')) {
      const tscRes = await runCommand('tsc', ['--noEmit', '--pretty', 'false'], {
        cwd: worktreePath,
        timeoutMs: 60_000
      });
      outputs.push(`[tsc] exit=${tscRes.exitCode}\n${tscRes.stdout}`);
      if (tscRes.exitCode !== 0) passed = false;
    }
  } catch {
    // No tsconfig.json
  }

  try {
    const pkgRaw = await fs.readFile(path.join(worktreePath, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
    if (pkg.scripts?.test && !pkg.scripts.test.includes('no test specified')) {
      const testRes = await runCommand('npm', ['test'], { cwd: worktreePath, timeoutMs: 90_000 });
      outputs.push(`[npm test] exit=${testRes.exitCode}\n${testRes.stdout}\n${testRes.stderr}`);
      if (testRes.exitCode !== 0) passed = false;
    }
  } catch {
    // No package.json test script
  }

  return {
    passed,
    output: maskSecrets(outputs.join('\n').trim().slice(0, 8000)) || 'No test runner configured; syntax untouched.'
  };
}

export interface FixReviewVerdict {
  ok: boolean;
  reasons: string[];
  lineDelta: number;
}

const PROTECTED_FIX_BRANCHES = new Set(['main', 'master', 'prod', 'production', 'release']);

export function isProtectedBranchName(branchRef?: string, defaultBranch = 'main'): boolean {
  const clean = (branchRef || '')
    .trim()
    .replace(/^refs\/heads\//, '')
    .replace(/^origin\//, '');
  const cleanDefault = (defaultBranch || 'main')
    .trim()
    .replace(/^refs\/heads\//, '')
    .replace(/^origin\//, '');
  if (!clean) return true;
  return PROTECTED_FIX_BRANCHES.has(clean.toLowerCase()) || clean.toLowerCase() === cleanDefault.toLowerCase();
}

export interface BatchPrAutoFixRequest {
  repoId: string;
  repoPath: string;
  jobId: string;
  findingIds?: string[];
  mode?: 'blockers' | 'selected';
  headRef?: string;
  defaultBranch?: string;
  isForkReadOnly?: boolean;
  optIn?: boolean;
  validationCommand?: string[];
  aiClient?: ByokAiClient;
}

export interface SkippedBatchFinding {
  findingId: string;
  file: string;
  reason: string;
}

export interface BatchPrAutoFixManifest {
  batchId: string;
  repoId: string;
  jobId: string;
  headRef: string;
  baseSha: string;
  totalFixed: number;
  fixedFindingIds: string[];
  skippedFindings: SkippedBatchFinding[];
  modifiedFiles: Array<{ file: string; content: string }>;
  unifiedDiff: string;
  checksPassed: boolean;
  checksOutput: string;
  preFixSnapshots: PatchSnapshotRecord[];
  createdAt: string;
}

export async function loadSavedBatchAutoFix(repoPath: string, batchId: string): Promise<BatchPrAutoFixManifest> {
  if (!/^batch-[0-9a-f]{10}$/i.test(batchId)) {
    throw new Error('Invalid batch autofix ID.');
  }
  const snapDir = path.join(repoPath, '.codepulse', 'snapshots');
  const manifestPath = safeResolveInside(snapDir, `${batchId}.json`);
  return JSON.parse(await fs.readFile(manifestPath, 'utf8')) as BatchPrAutoFixManifest;
}

/**
 * Batch Controlled Auto-Fix across PR findings inside an isolated git worktree:
 * - Refuses protected branches (`main`, `master`, `prod`, `production`, `release`) & read-only forks.
 * - Sorts edits within the same file bottom-to-top (`line_start` descending) to prevent line-shift corruption.
 * - Validates and rolls back any individual patch that breaks checks/syntax while preserving valid fixes.
 */
export async function runBatchPrAutoFix(
  db: CodePulseDatabase,
  req: BatchPrAutoFixRequest
): Promise<BatchPrAutoFixManifest> {
  const repo = db.getRepo(req.repoId);
  if (!repo) {
    throw new Error(`Repository not found: ${req.repoId}`);
  }
  const envEnabled = process.env.CODEPULSE_AUTOFIX_ENABLED === 'true';
  if (!repo.autofixEnabled && !req.optIn && !envEnabled) {
    throw new Error('Batch PR Auto-Fix requires explicit optIn: true or repository autofixEnabled.');
  }
  if (req.isForkReadOnly) {
    throw new Error('Cannot auto-fix & push: Pull Request originates from a read-only external fork without maintainer push access.');
  }
  const effectiveDefault = req.defaultBranch || repo.defaultBranch || 'main';
  const cleanHead = (req.headRef || '').trim();
  if (cleanHead && isProtectedBranchName(cleanHead, effectiveDefault)) {
    throw new Error(`Refusing batch PR Auto-Fix on protected branch "${cleanHead}". Switch to a non-protected PR head branch.`);
  }

  const jobFindings = db.getFindingsByJob(req.jobId);
  const selectedMode = req.mode ?? (req.findingIds?.length ? 'selected' : 'blockers');
  const allowIds = req.findingIds?.length ? new Set(req.findingIds) : null;

  let candidates = jobFindings.filter((f) => {
    if (f.status === 'verified_fixed' || f.status === 'dismissed' || f.status === 'ignored') return false;
    if (selectedMode === 'selected' && allowIds) return allowIds.has(f.id);
    return f.severity === 'critical' || f.severity === 'high';
  });
  if (candidates.length === 0 && selectedMode === 'blockers') {
    candidates = jobFindings.filter(
      (f) => f.status !== 'verified_fixed' && f.status !== 'dismissed' && Boolean(f.patch_suggestion)
    );
  }
  if (candidates.length === 0) {
    throw new Error('No eligible open PR blockers or patchable findings found in this job.');
  }

  const shortId = crypto.randomBytes(5).toString('hex');
  const batchId = `batch-${shortId}`;
  const branchName = `codepulse/batch-${shortId}`;
  const worktreesRoot = path.join(req.repoPath, '.codepulse', 'worktrees');
  const worktreePath = safeResolveInside(worktreesRoot, `batch-${shortId}`);
  await fs.mkdir(worktreesRoot, { recursive: true });

  const startRef = cleanHead || 'HEAD';
  let wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath, startRef], {
    cwd: req.repoPath,
    timeoutMs: 30_000
  });
  if (wtAdd.exitCode !== 0 && cleanHead && !cleanHead.startsWith('origin/')) {
    wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath, `origin/${cleanHead}`], {
      cwd: req.repoPath,
      timeoutMs: 30_000
    });
  }
  if (wtAdd.exitCode !== 0) {
    wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath], {
      cwd: req.repoPath,
      timeoutMs: 30_000
    });
  }
  if (wtAdd.exitCode !== 0) {
    throw new Error(`Failed to create isolated batch PR worktree: ${wtAdd.stderr || wtAdd.stdout}`);
  }

  try {
    const headShaRes = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: worktreePath, timeoutMs: 10_000 });
    const baseSha = headShaRes.stdout.trim();
    const fmtProfile = await detectRepoFormattingStyle(req.repoPath);

    // Group findings by file and sort strictly bottom-to-top (`line_start` DESC) to avoid line-offset shifts
    const byFile = new Map<string, typeof candidates>();
    for (const f of candidates) {
      const rel = toPosixPath(f.file);
      const arr = byFile.get(rel) ?? [];
      arr.push(f);
      byFile.set(rel, arr);
    }
    for (const arr of byFile.values()) {
      arr.sort((a, b) => b.line_start - a.line_start || b.line_end - a.line_end);
    }

    const fixedFindingIds: string[] = [];
    const skippedFindings: SkippedBatchFinding[] = [];
    const preFixSnapshots: PatchSnapshotRecord[] = [];
    const touchedFiles = new Set<string>();
    let lastChecksPassed = true;
    let lastChecksOutput = 'All verified patches passed worktree validation.';

    for (const [fileRel, fileFindings] of byFile.entries()) {
      const wtFileAbs = safeResolveInside(worktreePath, fileRel);
      let currentContent: string;
      try {
        currentContent = await fs.readFile(wtFileAbs, 'utf8');
      } catch {
        // Fallback to main working tree file if untracked in worktree
        try {
          currentContent = await fs.readFile(safeResolveInside(req.repoPath, fileRel), 'utf8');
          await fs.mkdir(path.dirname(wtFileAbs), { recursive: true });
          await fs.writeFile(wtFileAbs, currentContent, 'utf8');
        } catch {
          for (const f of fileFindings) {
            skippedFindings.push({ findingId: f.id, file: fileRel, reason: 'Target file not found in PR worktree' });
          }
          continue;
        }
      }

      const snap = await createPreFixSnapshot(req.repoPath, fileRel).catch(() => ({
        snapshotId: `snap-${crypto.randomBytes(6).toString('hex')}`,
        file: fileRel,
        createdAt: new Date().toISOString(),
        originalContent: currentContent
      }));
      preFixSnapshots.push(snap);

      for (const finding of fileFindings) {
        const beforeThisPatch = currentContent;
        let nextContent: string | null = null;

        if (finding.patch_suggestion && !finding.patch_suggestion.startsWith('---')) {
          const cleanSug = finding.patch_suggestion
            .replace(/^```(?:suggestion|diff|[a-z0-9_-]+)?\s*\r?\n?/i, '')
            .replace(/\r?\n?```\s*$/i, '');
          const blocks = parseSearchReplaceBlocks(cleanSug);
          if (blocks.length > 0) {
            const applied = applySearchReplaceBlocks(beforeThisPatch, blocks);
            if (applied.appliedCount > 0 && applied.updatedContent !== beforeThisPatch) {
              nextContent = applied.updatedContent;
            }
          } else if (!cleanSug.startsWith('@@ ')) {
            const lines = beforeThisPatch.split(/\r?\n/);
            if (finding.line_start >= 1 && finding.line_end <= lines.length) {
              const before = lines.slice(0, finding.line_start - 1);
              const after = lines.slice(finding.line_end);
              nextContent = [...before, ...cleanSug.split(/\r?\n/), ...after].join('\n');
            }
          }
        }

        if (!nextContent && req.aiClient?.isConfigured()) {
          const quoteHint = fmtProfile.singleQuote ? 'single quotes' : 'double quotes';
          const semiHint = fmtProfile.semi ? 'semicolons' : 'no semicolons';
          try {
            const aiRes = await req.aiClient.complete({
              systemPrompt: `Fix the finding using surgical SEARCH/REPLACE blocks (${fmtProfile.tabWidth}-space indent, ${quoteHint}, ${semiHint}).
<<<<<<< SEARCH
exact existing lines
=======
minimal replacement lines
>>>>>>> REPLACE`,
              userPrompt: JSON.stringify({
                finding: {
                  title: finding.title,
                  body: finding.body,
                  line_start: finding.line_start,
                  line_end: finding.line_end,
                  recommendation: finding.recommendation
                },
                file_content: beforeThisPatch
              }),
              temperature: 0.05
            });
            const blocks = parseSearchReplaceBlocks(aiRes.text);
            if (blocks.length > 0) {
              const applied = applySearchReplaceBlocks(beforeThisPatch, blocks);
              if (applied.appliedCount > 0 && applied.updatedContent !== beforeThisPatch) {
                nextContent = applied.updatedContent;
              }
            }
          } catch (err) {
            skippedFindings.push({ findingId: finding.id, file: fileRel, reason: (err as Error).message });
            continue;
          }
        }

        if (!nextContent) {
          skippedFindings.push({
            findingId: finding.id,
            file: fileRel,
            reason: 'No deterministic patch_suggestion or configured AI fixer available'
          });
          continue;
        }

        const reviewVerdict = verifyProposedPatchDiff(beforeThisPatch, nextContent, fileRel);
        if (!reviewVerdict.ok) {
          skippedFindings.push({
            findingId: finding.id,
            file: fileRel,
            reason: `Rejected by fix-review safety gate: ${reviewVerdict.reasons.join('; ')}`
          });
          continue;
        }

        await writeFileAtomic(wtFileAbs, nextContent);
        const checkRes = await runWorktreeValidation(worktreePath, req.validationCommand);
        if (!checkRes.passed) {
          // Roll back ONLY this broken patch so earlier/later valid patches remain clean!
          await writeFileAtomic(wtFileAbs, beforeThisPatch);
          skippedFindings.push({
            findingId: finding.id,
            file: fileRel,
            reason: `Rolled back — validation failed: ${checkRes.output.slice(0, 220)}`
          });
          continue;
        }

        currentContent = nextContent;
        lastChecksPassed = checkRes.passed;
        lastChecksOutput = checkRes.output;
        fixedFindingIds.push(finding.id);
        touchedFiles.add(fileRel);
        db.updateFindingStatus(finding.id, 'uncertain');
      }
    }

    const modifiedFiles: Array<{ file: string; content: string }> = [];
    for (const rel of touchedFiles) {
      const abs = safeResolveInside(worktreePath, rel);
      modifiedFiles.push({ file: rel, content: await fs.readFile(abs, 'utf8') });
      await runCommand('git', ['add', '-N', rel], { cwd: worktreePath, timeoutMs: 10_000 }).catch(() => undefined);
    }

    const diffRes = await runCommand('git', ['diff', '--unified=3'], {
      cwd: worktreePath,
      timeoutMs: 15_000
    });
    const unifiedDiff = maskSecrets(diffRes.stdout);

    const manifest: BatchPrAutoFixManifest = {
      batchId,
      repoId: req.repoId,
      jobId: req.jobId,
      headRef: cleanHead.replace(/^origin\//, '') || 'HEAD',
      baseSha,
      totalFixed: fixedFindingIds.length,
      fixedFindingIds,
      skippedFindings,
      modifiedFiles,
      unifiedDiff,
      checksPassed: lastChecksPassed,
      checksOutput: lastChecksOutput,
      preFixSnapshots,
      createdAt: new Date().toISOString()
    };

    const snapDir = path.join(req.repoPath, '.codepulse', 'snapshots');
    await fs.mkdir(snapDir, { recursive: true });
    await writeFileAtomic(safeResolveInside(snapDir, `${batchId}.json`), JSON.stringify(manifest), snapDir);

    return manifest;
  } finally {
    await runCommand('git', ['worktree', 'remove', '--force', worktreePath], {
      cwd: req.repoPath,
      timeoutMs: 15_000
    }).catch(() => undefined);
    await runCommand('git', ['branch', '-D', branchName], {
      cwd: req.repoPath,
      timeoutMs: 10_000
    }).catch(() => undefined);
  }
}

/**
 * Deterministic `fix-review` safety gate run BEFORE persisting or shipping any Auto-Fix diff:
 * blocks no-op patches, massive destructive deletions (>55% of non-trivial file),
 * introduced bracket/brace syntax imbalance, and leaked hardcoded credentials.
 */
export function verifyProposedPatchDiff(
  originalContent: string,
  patchedContent: string,
  filePath: string
): FixReviewVerdict {
  const reasons: string[] = [];
  if (originalContent === patchedContent) {
    reasons.push('no-op patch produces zero diff');
  }
  const origLines = originalContent.split(/\r?\n/);
  const nextLines = patchedContent.split(/\r?\n/);
  const lineDelta = nextLines.length - origLines.length;

  if (origLines.length >= 20 && nextLines.length < Math.floor(origLines.length * 0.45)) {
    reasons.push(`patch truncates >55% of ${filePath} (${origLines.length} -> ${nextLines.length} lines)`);
  }
  if (/(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(patchedContent) &&
      !/(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(originalContent)) {
    reasons.push('patch introduces literal credential/private key material');
  }

  const ext = path.extname(filePath).toLowerCase();
  if (['.ts', '.tsx', '.js', '.jsx', '.json'].includes(ext)) {
    const diffBrace = (s: string) => (s.match(/\{/g)?.length ?? 0) - (s.match(/\}/g)?.length ?? 0);
    if (diffBrace(patchedContent) !== diffBrace(originalContent) && diffBrace(patchedContent) !== 0) {
      reasons.push(`unbalanced curly braces introduced in ${filePath}`);
    }
  }

  return { ok: reasons.length === 0, reasons, lineDelta };
}
