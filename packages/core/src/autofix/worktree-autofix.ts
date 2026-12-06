import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase, PatchAttemptRecord } from '../db/database.js';
import { detectRepoFormattingStyle } from '../sast/oxlint-runner.js';
import { commandExists, runCommand } from '../utils/process.js';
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
      content = content.replace(block.search, block.replace);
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

  const shortId = crypto.randomBytes(4).toString('hex');
  const branchName = `codepulse/fix-${shortId}`;
  const worktreesRoot = path.join(req.repoPath, '.codepulse', 'worktrees');
  const worktreePath = safeResolveInside(worktreesRoot, shortId);
  await fs.mkdir(worktreesRoot, { recursive: true });

  // Create isolated git worktree
  const wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath], {
    cwd: req.repoPath,
    timeoutMs: 30_000
  });
  if (wtAdd.exitCode !== 0) {
    throw new Error(`Failed to create isolated git worktree: ${wtAdd.stderr || wtAdd.stdout}`);
  }

  try {
    const targetFileRel = toPosixPath(finding.file);
    const targetFileAbs = safeResolveInside(worktreePath, targetFileRel);
    const sourceFileAbs = safeResolveInside(req.repoPath, targetFileRel);
    // Sync uncommitted/untracked target file from main working tree into isolated worktree
    const originalContent = await fs.readFile(sourceFileAbs, 'utf8');
    await fs.mkdir(path.dirname(targetFileAbs), { recursive: true });
    await fs.writeFile(targetFileAbs, originalContent, 'utf8');

    const fmtProfile = await detectRepoFormattingStyle(req.repoPath);
    let patchedContent: string | null = null;
    if (req.manualPatchedContent && req.manualPatchedContent !== originalContent) {
      patchedContent = req.manualPatchedContent;
    } else if (req.aiClient?.isConfigured()) {
      const quoteHint = fmtProfile.singleQuote ? 'single quotes' : 'double quotes';
      const semiHint = fmtProfile.semi ? 'semicolons' : 'no semicolons';
      const aiRes = await req.aiClient.complete({
        systemPrompt: `You are fixing a verified code finding safely using surgical SEARCH/REPLACE blocks.
Follow repo style (${fmtProfile.tool}: ${fmtProfile.tabWidth}-space indent, ${quoteHint}, ${semiHint}).
Preferred output format (one or more blocks):
<<<<<<< SEARCH
exact existing lines from the file
=======
minimal replacement lines
>>>>>>> REPLACE
Or return ONLY the complete updated file "${targetFileRel}" if multiple disjoint edits are needed. No markdown fences.`,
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
      const candidate = aiRes.text.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '');
      const blocks = parseSearchReplaceBlocks(candidate);
      if (blocks.length > 0) {
        const applied = applySearchReplaceBlocks(originalContent, blocks, req.selectedHunkIndices);
        if (applied.appliedCount > 0 && applied.updatedContent !== originalContent) {
          patchedContent = applied.updatedContent;
        }
      } else if (candidate.trim().length > 0 && candidate !== originalContent) {
        patchedContent = candidate;
      }
    } else if (finding.patch_suggestion && !finding.patch_suggestion.startsWith('---')) {
      const blocks = parseSearchReplaceBlocks(finding.patch_suggestion);
      if (blocks.length > 0) {
        const applied = applySearchReplaceBlocks(originalContent, blocks, req.selectedHunkIndices);
        if (applied.appliedCount > 0 && applied.updatedContent !== originalContent) {
          patchedContent = applied.updatedContent;
        }
      } else {
        // Deterministic line-range replacement when patch_suggestion contains replacement lines
        const lines = originalContent.split(/\r?\n/);
        const before = lines.slice(0, finding.line_start - 1);
        const after = lines.slice(finding.line_end);
        const replacementLines = finding.patch_suggestion.split(/\r?\n/);
        patchedContent = [...before, ...replacementLines, ...after].join('\n');
      }
    }

    if (!patchedContent) {
      throw new Error('Could not synthesize a deterministic or AI patch for this finding.');
    }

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
    }
  }
}

async function runWorktreeValidation(
  worktreePath: string,
  customCommand?: string[]
): Promise<{ passed: boolean; output: string }> {
  if (customCommand && customCommand.length > 0) {
    const [cmd, ...args] = customCommand;
    const res = await runCommand(cmd!, args, { cwd: worktreePath, timeoutMs: 90_000 });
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
