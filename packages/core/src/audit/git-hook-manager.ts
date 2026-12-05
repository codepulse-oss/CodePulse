import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafeDirectory, safeResolveInside } from '../utils/platform.js';

export const CODEPULSE_HOOK_MARKER = '# codepulse-managed-hook';

export interface RepoGitHookStatus {
  hasGitDir: boolean;
  preCommitInstalled: boolean;
  prePushInstalled: boolean;
}

/**
 * Inspect whether managed 0-token CodePulse git hooks are installed in a local repository.
 */
export async function getRepoHookStatus(repoPath: string): Promise<RepoGitHookStatus> {
  const safeRoot = resolveSafeDirectory(repoPath);
  try {
    const stat = await fs.stat(safeResolveInside(safeRoot, '.git'));
    if (!stat.isDirectory()) return { hasGitDir: false, preCommitInstalled: false, prePushInstalled: false };
  } catch {
    return { hasGitDir: false, preCommitInstalled: false, prePushInstalled: false };
  }
  const check = async (name: string) => {
    try {
      const content = await fs.readFile(safeResolveInside(safeRoot, path.join('.git', 'hooks', name)), 'utf8');
      return content.includes(CODEPULSE_HOOK_MARKER);
    } catch {
      return false;
    }
  };
  const [preCommitInstalled, prePushInstalled] = await Promise.all([check('pre-commit'), check('pre-push')]);
  return { hasGitDir: true, preCommitInstalled, prePushInstalled };
}

/**
 * Install 0-token local secret + AST vulnerability git hooks (`pre-commit` / `pre-push`).
 */
export async function installGitHooks(
  repoPath: string,
  target: 'pre-commit' | 'pre-push' | 'both' = 'pre-commit'
): Promise<string[]> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const hooksDir = safeResolveInside(safeRoot, path.join('.git', 'hooks'));
  try {
    const stat = await fs.stat(safeResolveInside(safeRoot, '.git'));
    if (!stat.isDirectory()) return [];
  } catch {
    return [];
  }

  await fs.mkdir(hooksDir, { recursive: true });
  const names = target === 'both' ? ['pre-commit', 'pre-push'] : [target];
  const installed: string[] = [];

  for (const name of names) {
    const hookPath = path.join(hooksDir, name);
    const cmdLine = name === 'pre-commit' ? 'npx --no-install codepulse hook run --staged' : 'npx --no-install codepulse stop-gate';
    const script = [
      '#!/bin/sh',
      CODEPULSE_HOOK_MARKER,
      '# Fast 0-token local security & secret guard installed by CodePulse',
      'if command -v codepulse >/dev/null 2>&1; then',
      `  ${name === 'pre-commit' ? 'codepulse hook run --staged' : 'codepulse stop-gate'} || exit $?`,
      'else',
      `  ${cmdLine} || exit $?`,
      'fi',
      ''
    ].join('\n');

    let existing = '';
    try {
      existing = await fs.readFile(hookPath, 'utf8');
    } catch {
      // new hook
    }

    if (existing.includes(CODEPULSE_HOOK_MARKER)) {
      await fs.writeFile(hookPath, script, 'utf8');
    } else if (existing.trim().length > 0) {
      const merged = `${existing.trimEnd()}\n\n${CODEPULSE_HOOK_MARKER}\ncodepulse hook run --staged || exit $?\n`;
      await fs.writeFile(hookPath, merged, 'utf8');
    } else {
      await fs.writeFile(hookPath, script, 'utf8');
    }

    try {
      await fs.chmod(hookPath, 0o755);
    } catch {
      // Windows NTFS ignores POSIX chmod
    }
    installed.push(`.git/hooks/${name}`);
  }

  return installed;
}

/**
 * Remove managed CodePulse sections/scripts from `.git/hooks`.
 */
export async function uninstallGitHooks(
  repoPath: string,
  target: 'pre-commit' | 'pre-push' | 'both' = 'both'
): Promise<string[]> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const hooksDir = safeResolveInside(safeRoot, path.join('.git', 'hooks'));
  const names = target === 'both' ? ['pre-commit', 'pre-push'] : [target];
  const removed: string[] = [];

  for (const name of names) {
    const hookPath = path.join(hooksDir, name);
    try {
      const content = await fs.readFile(hookPath, 'utf8');
      if (!content.includes(CODEPULSE_HOOK_MARKER)) continue;
      if (content.startsWith(`#!/bin/sh\n${CODEPULSE_HOOK_MARKER}`)) {
        await fs.unlink(hookPath);
      } else {
        const cleaned = content.split(CODEPULSE_HOOK_MARKER)[0]!.trimEnd() + '\n';
        await fs.writeFile(hookPath, cleaned, 'utf8');
      }
      removed.push(`.git/hooks/${name}`);
    } catch {
      // ignore missing hook
    }
  }
  return removed;
}
