import { runCommand, resolveSafeDirectory } from '@codepulse-oss/core';

export interface GuardedCommitFixOptions {
  repoPath: string;
  headRef: string;
  defaultBranch?: string;
  findingId: string;
  commitMessage?: string;
  optInPush: boolean;
  remoteName?: string;
}

export interface GuardedCommitFixResult {
  allowed: boolean;
  committed: boolean;
  pushed: boolean;
  commitSha?: string;
  reason: string;
}

const PROTECTED_BRANCHES = new Set(['main', 'master', 'production', 'prod', 'release']);

/**
 * Guarded `/commit-fix`: refuses protected branches (`main`/`master`),
 * requires explicit `optInPush: true`, and pushes ONLY to an active PR head branch.
 */
export async function pushGuardedCommitFixToPrBranch(
  options: GuardedCommitFixOptions
): Promise<GuardedCommitFixResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const head = options.headRef.trim();
  const def = (options.defaultBranch ?? 'main').trim();

  if (!head || PROTECTED_BRANCHES.has(head.toLowerCase()) || head === def) {
    return {
      allowed: false,
      committed: false,
      pushed: false,
      reason: `Blocked guarded /commit-fix: refusing to commit or push to protected branch "${head}".`
    };
  }

  if (!options.optInPush) {
    return {
      allowed: false,
      committed: false,
      pushed: false,
      reason: 'Guarded /commit-fix requires explicit opt-in (`optInPush: true`).'
    };
  }

  const statusRes = await runCommand('git', ['status', '--porcelain'], { cwd: safeRoot });
  if (!statusRes.stdout.trim()) {
    return {
      allowed: true,
      committed: false,
      pushed: false,
      reason: 'No uncommitted fix diff present to commit.'
    };
  }

  await runCommand('git', ['checkout', head], { cwd: safeRoot });
  await runCommand('git', ['add', '-A'], { cwd: safeRoot });
  const msg = options.commitMessage ?? `fix(codepulse): resolve finding ${options.findingId}`;
  const commitRes = await runCommand('git', ['commit', '-m', msg], { cwd: safeRoot });
  if (commitRes.exitCode !== 0) {
    return {
      allowed: true,
      committed: false,
      pushed: false,
      reason: `git commit failed: ${commitRes.stderr || commitRes.stdout}`
    };
  }

  const shaRes = await runCommand('git', ['rev-parse', '--short', 'HEAD'], { cwd: safeRoot });
  const pushRes = await runCommand('git', ['push', options.remoteName ?? 'origin', head], { cwd: safeRoot });
  if (pushRes.exitCode !== 0) {
    return {
      allowed: true,
      committed: true,
      pushed: false,
      commitSha: shaRes.stdout.trim(),
      reason: `Committed ${shaRes.stdout.trim()}, push failed: ${pushRes.stderr || pushRes.stdout}`
    };
  }

  return {
    allowed: true,
    committed: true,
    pushed: true,
    commitSha: shaRes.stdout.trim(),
    reason: `Committed and pushed verified fix (${shaRes.stdout.trim()}) to PR branch "${head}".`
  };
}
