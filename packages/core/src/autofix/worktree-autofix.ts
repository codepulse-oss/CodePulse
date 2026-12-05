import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase, PatchAttemptRecord } from '../db/database.js';
import { commandExists, runCommand } from '../utils/process.js';
import { maskSecrets, safeResolveInside, toPosixPath, writeFileAtomic } from '../utils/platform.js';

export interface AutoFixRequest {
  repoId: string;
  repoPath: string;
  findingId: string;
  optIn?: boolean;
  validationCommand?: string[];
  aiClient?: ByokAiClient;
  keepWorktree?: boolean;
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

    let patchedContent: string | null = null;
    if (req.aiClient?.isConfigured()) {
      const aiRes = await req.aiClient.complete({
        systemPrompt: `You are fixing a verified code finding safely.
Return ONLY the complete updated content of the file "${targetFileRel}" with the minimal fix applied. No markdown fences.`,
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
      if (candidate.trim().length > 0 && candidate !== originalContent) {
        patchedContent = candidate;
      }
    } else if (finding.patch_suggestion && !finding.patch_suggestion.startsWith('---')) {
      // Deterministic line-range replacement when patch_suggestion contains replacement lines
      const lines = originalContent.split(/\r?\n/);
      const before = lines.slice(0, finding.line_start - 1);
      const after = lines.slice(finding.line_end);
      const replacementLines = finding.patch_suggestion.split(/\r?\n/);
      patchedContent = [...before, ...replacementLines, ...after].join('\n');
    }

    if (!patchedContent) {
      throw new Error('Could not synthesize a deterministic or AI patch for this finding.');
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
