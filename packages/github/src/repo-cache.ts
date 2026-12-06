import fs from 'node:fs/promises';
import path from 'node:path';
import type { Octokit } from '@octokit/rest';
import { maskSecrets, runCommand, safeResolveInside, trimTrailingSlashes } from '@codepulse-oss/core';
import { parsePublicRepoInput, type GitHostingProvider } from './url-parser.js';

export interface ManagedRepoSyncOptions {
  reposCacheRoot: string;
  owner: string;
  repo: string;
  provider?: GitHostingProvider;
  cloneUrl?: string;
  gitLabBaseUrl?: string;
  token?: string;
  prNumber?: number;
  baseRef?: string;
  shallow?: boolean;
}

export interface PublicPrMetadata {
  provider: GitHostingProvider;
  owner: string;
  repo: string;
  prNumber: number;
  title: string;
  baseRef: string;
  headRef: string;
  headSha: string;
  htmlUrl: string;
  defaultBranch: string;
  isOwnedByUser: boolean;
  diffText?: string;
}

export function buildGitAuthArgs(token?: string): string[] {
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
 * Ensure a remote public or authenticated Git repository has an up-to-date managed shallow local clone
 * inside `reposCacheRoot/{provider_or_owner}/{repo}` (e.g. `%APPDATA%/CodePulse/repos/{owner}/{repo}`).
 * Credentials are passed transiently per git command (or omitted for anonymous public clones)
 * and NEVER written into `.git/config`.
 */
export async function ensureManagedRepoClone(options: ManagedRepoSyncOptions): Promise<string> {
  const { reposCacheRoot, owner, repo, token, prNumber, baseRef } = options;
  const provider = options.provider ?? 'github';

  let remoteUrl: string;
  if (options.cloneUrl) {
    const validated = parsePublicRepoInput(options.cloneUrl, { gitLabBaseUrl: options.gitLabBaseUrl });
    remoteUrl = validated.cloneUrl;
  } else {
    const validated = parsePublicRepoInput(
      provider === 'gitlab'
        ? `https://gitlab.com/${owner}/${repo}`
        : provider === 'bitbucket'
          ? `https://bitbucket.org/${owner}/${repo}`
          : `https://github.com/${owner}/${repo}`,
      { gitLabBaseUrl: options.gitLabBaseUrl }
    );
    remoteUrl = validated.cloneUrl;
  }

  const safeOwnerParts = owner
    .split('/')
    .map((p) => p.replace(/[^A-Za-z0-9._-]/g, ''))
    .filter((p) => p && p !== '.' && p !== '..');
  const safeRepo = repo.replace(/[^A-Za-z0-9._-]/g, '');
  if (safeOwnerParts.length === 0 || !safeRepo || safeRepo === '.' || safeRepo === '..') {
    throw new Error('Invalid repository owner or name.');
  }

  const cacheSubpath =
    provider === 'github'
      ? path.join(...safeOwnerParts, safeRepo)
      : path.join(provider, ...safeOwnerParts, safeRepo);
  const targetDir = safeResolveInside(path.resolve(reposCacheRoot), cacheSubpath);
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
    const cloneDepth = options.shallow ? '1' : '50';
    const cloneRes = await runCommand(
      'git',
      [...authArgs, 'clone', '--depth', cloneDepth, remoteUrl, targetDir],
      { timeoutMs: 480_000 }
    );
    if (cloneRes.exitCode !== 0) {
      throw new Error(maskSecrets(`Failed to clone ${owner}/${repo}: ${cloneRes.stderr || cloneRes.stdout}`));
    }
  } else {
    await runCommand('git', [...authArgs, 'fetch', 'origin', '--prune'], {
      cwd: targetDir,
      timeoutMs: 120_000
    });
  }

  if (baseRef) {
    await runCommand(
      'git',
      [...authArgs, 'fetch', '--depth', '50', 'origin', `${baseRef}:refs/remotes/origin/${baseRef}`],
      { cwd: targetDir, timeoutMs: 45_000 }
    ).catch(() => undefined);
  }

  if (prNumber) {
    const prRefSpec =
      provider === 'gitlab'
        ? `merge-requests/${prNumber}/head:refs/remotes/origin/pr-${prNumber}`
        : `pull/${prNumber}/head:refs/remotes/origin/pr-${prNumber}`;
    await runCommand(
      'git',
      [...authArgs, 'fetch', '--depth', '50', 'origin', prRefSpec],
      { cwd: targetDir, timeoutMs: 45_000 }
    ).catch(() => undefined);
  }

  return targetDir;
}

/**
 * Safely determine whether the currently authenticated user has write/push access to a GitHub repo.
 * Anonymous sessions always receive `false`.
 */
export async function checkGitHubRepoOwnership(
  owner: string,
  repo: string,
  octokit?: Octokit | null
): Promise<{ defaultBranch: string; isOwnedByUser: boolean }> {
  if (!octokit) {
    try {
      const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
        headers: { 'User-Agent': 'CodePulse-Client/3.2.0', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) {
        const data = (await res.json()) as { default_branch?: string };
        return { defaultBranch: data.default_branch ?? 'main', isOwnedByUser: false };
      }
    } catch {
      // ignore offline/rate-limit fallback
    }
    return { defaultBranch: 'main', isOwnedByUser: false };
  }

  try {
    const { data } = await octokit.repos.get({ owner, repo });
    const perms = data.permissions as { push?: boolean; maintain?: boolean; admin?: boolean } | undefined;
    const canPush = Boolean(perms?.push || perms?.maintain || perms?.admin);
    return {
      defaultBranch: data.default_branch ?? 'main',
      isOwnedByUser: canPush
    };
  } catch {
    return { defaultBranch: 'main', isOwnedByUser: false };
  }
}

/**
 * Fetch public or authenticated Pull/Merge Request metadata cleanly across GitHub, GitLab, and Bitbucket.
 */
export async function fetchPublicPrMetadata(options: {
  provider: GitHostingProvider;
  owner: string;
  repo: string;
  prNumber: number;
  octokit?: Octokit | null;
  token?: string;
  gitLabBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicPrMetadata> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (options.provider === 'gitlab') {
    const base = trimTrailingSlashes(options.gitLabBaseUrl || 'https://gitlab.com');
    const proj = encodeURIComponent(`${options.owner}/${options.repo}`);
    const headers: Record<string, string> = options.token ? { 'PRIVATE-TOKEN': options.token } : {};
    const res = await fetchFn(`${base}/api/v4/projects/${proj}/merge_requests/${options.prNumber}`, {
      headers,
      signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch GitLab MR !${options.prNumber} (HTTP ${res.status})`);
    }
    const mr = (await res.json()) as {
      title?: string;
      source_branch?: string;
      target_branch?: string;
      sha?: string;
      web_url?: string;
    };
    return {
      provider: 'gitlab',
      owner: options.owner,
      repo: options.repo,
      prNumber: options.prNumber,
      title: mr.title ?? `MR !${options.prNumber}`,
      baseRef: mr.target_branch ?? 'main',
      headRef: mr.source_branch ?? `mr-${options.prNumber}`,
      headSha: mr.sha ?? '',
      htmlUrl: mr.web_url ?? `${base}/${options.owner}/${options.repo}/-/merge_requests/${options.prNumber}`,
      defaultBranch: mr.target_branch ?? 'main',
      isOwnedByUser: false
    };
  }

  if (options.provider === 'bitbucket') {
    const headers: Record<string, string> = options.token ? { Authorization: `Bearer ${options.token}` } : {};
    const res = await fetchFn(
      `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}/pullrequests/${options.prNumber}`,
      { headers, signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch Bitbucket PR #${options.prNumber} (HTTP ${res.status})`);
    }
    const pr = (await res.json()) as {
      title?: string;
      source?: { branch?: { name?: string }; commit?: { hash?: string } };
      destination?: { branch?: { name?: string } };
      links?: { html?: { href?: string } };
    };
    const baseRef = pr.destination?.branch?.name ?? 'main';
    return {
      provider: 'bitbucket',
      owner: options.owner,
      repo: options.repo,
      prNumber: options.prNumber,
      title: pr.title ?? `PR #${options.prNumber}`,
      baseRef,
      headRef: pr.source?.branch?.name ?? `pr-${options.prNumber}`,
      headSha: pr.source?.commit?.hash ?? '',
      htmlUrl: pr.links?.html?.href ?? `https://bitbucket.org/${options.owner}/${options.repo}/pull-requests/${options.prNumber}`,
      defaultBranch: baseRef,
      isOwnedByUser: false
    };
  }

  // GitHub: use Octokit if authenticated, else anonymous public REST endpoint
  if (options.octokit) {
    const [{ data: pr }, ownership] = await Promise.all([
      options.octokit.pulls.get({ owner: options.owner, repo: options.repo, pull_number: options.prNumber }),
      checkGitHubRepoOwnership(options.owner, options.repo, options.octokit)
    ]);
    return {
      provider: 'github',
      owner: options.owner,
      repo: options.repo,
      prNumber: options.prNumber,
      title: pr.title,
      baseRef: pr.base.ref,
      headRef: pr.head.ref,
      headSha: pr.head.sha,
      htmlUrl: pr.html_url,
      defaultBranch: ownership.defaultBranch,
      isOwnedByUser: ownership.isOwnedByUser
    };
  }

  const res = await fetchFn(
    `https://api.github.com/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}/pulls/${options.prNumber}`,
    {
      headers: {
        'User-Agent': 'CodePulse-Client/3.2.0',
        Accept: 'application/vnd.github+json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {})
      },
      signal: AbortSignal.timeout(10_000)
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch public GitHub PR #${options.prNumber} (HTTP ${res.status})`);
  }
  const pr = (await res.json()) as {
    title?: string;
    html_url?: string;
    base?: { ref?: string; repo?: { default_branch?: string } };
    head?: { ref?: string; sha?: string };
  };
  const baseRef = pr.base?.ref ?? 'main';
  return {
    provider: 'github',
    owner: options.owner,
    repo: options.repo,
    prNumber: options.prNumber,
    title: pr.title ?? `PR #${options.prNumber}`,
    baseRef,
    headRef: pr.head?.ref ?? `pr-${options.prNumber}`,
    headSha: pr.head?.sha ?? '',
    htmlUrl: pr.html_url ?? `https://github.com/${options.owner}/${options.repo}/pull/${options.prNumber}`,
    defaultBranch: pr.base?.repo?.default_branch ?? baseRef,
    isOwnedByUser: false
  };
}
