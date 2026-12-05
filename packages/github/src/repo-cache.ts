import fs from 'node:fs/promises';
import path from 'node:path';
import { maskSecrets, runCommand, safeResolveInside } from '@codepulse-oss/core';

export interface ManagedRepoSyncOptions {
  reposCacheRoot: string;
  owner: string;
  repo: string;
  token?: string;
  prNumber?: number;
  baseRef?: string;
}

function buildGitAuthArgs(token?: string): string[] {
  const args: string[] = [];
  if (process.platform === 'win32') {
    args.push('-c', 'http.sslBackend=openssl');
  }
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
    args.push('-c', `http.extraheader=AUTHORIZATION: basic ${basic}`);
  }
  return args;
}

/**
 * Ensure a remote GitHub repository (`owner/repo`) has an up-to-date managed local clone
 * inside `reposCacheRoot/{owner}/{repo}` (e.g. `%APPDATA%/CodePulse/repos/{owner}/{repo}`).
 * Credentials are passed transiently per git command and NEVER written into `.git/config`.
 */
export async function ensureManagedRepoClone(options: ManagedRepoSyncOptions): Promise<string> {
  const { reposCacheRoot, owner, repo, token, prNumber, baseRef } = options;
  const safeOwner = owner.replace(/[^A-Za-z0-9._-]/g, '');
  const safeRepo = repo.replace(/[^A-Za-z0-9._-]/g, '');
  if (!safeOwner || !safeRepo) {
    throw new Error('Invalid GitHub owner or repository name');
  }

  const targetDir = safeResolveInside(path.resolve(reposCacheRoot), path.join(safeOwner, safeRepo));
  const remoteUrl = `https://github.com/${safeOwner}/${safeRepo}.git`;
  const authArgs = buildGitAuthArgs(token);

  let hasGit = false;
  try {
    await fs.access(path.join(targetDir, '.git'));
    hasGit = true;
  } catch {
    hasGit = false;
  }

  if (!hasGit) {
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    const cloneRes = await runCommand(
      'git',
      [...authArgs, 'clone', '--depth', '50', remoteUrl, targetDir],
      { timeoutMs: 120_000 }
    );
    if (cloneRes.exitCode !== 0) {
      throw new Error(maskSecrets(`Failed to clone ${safeOwner}/${safeRepo}: ${cloneRes.stderr || cloneRes.stdout}`));
    }
  } else {
    await runCommand('git', [...authArgs, 'fetch', 'origin', '--prune'], {
      cwd: targetDir,
      timeoutMs: 60_000
    });
  }

  if (baseRef) {
    await runCommand(
      'git',
      [...authArgs, 'fetch', 'origin', `${baseRef}:refs/remotes/origin/${baseRef}`],
      { cwd: targetDir, timeoutMs: 45_000 }
    ).catch(() => undefined);
  }

  if (prNumber) {
    await runCommand(
      'git',
      [...authArgs, 'fetch', 'origin', `pull/${prNumber}/head:refs/remotes/origin/pr-${prNumber}`],
      { cwd: targetDir, timeoutMs: 45_000 }
    ).catch(() => undefined);
  }

  return targetDir;
}
