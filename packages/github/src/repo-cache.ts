import fs from 'node:fs/promises';
import path from 'node:path';
import type { Octokit } from '@octokit/rest';
import { maskSecrets, runCommand, safeResolveInside, trimTrailingSlashes } from '@codepulse-oss/core';
import { parsePublicRepoInput, type GitHostingProvider } from './url-parser.js';

const repoSyncLocks = new Map<string, Promise<void>>();

async function withRepoSyncLock<T>(targetDir: string, fn: () => Promise<T>): Promise<T> {
  const key = process.platform === 'win32' ? path.resolve(targetDir).toLowerCase() : path.resolve(targetDir);
  const prev = repoSyncLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current, () => current);
  repoSyncLocks.set(key, chained);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (repoSyncLocks.get(key) === chained) {
      repoSyncLocks.delete(key);
    }
  }
}

async function clearStaleGitLockFiles(gitDir: string): Promise<void> {
  const fixedLocks = ['index.lock', 'HEAD.lock', 'shallow.lock', 'packed-refs.lock', 'config.lock', 'MERGE_HEAD.lock'];
  await Promise.all(
    fixedLocks.map((name) => fs.rm(path.join(gitDir, name), { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined))
  );
  const refsDir = path.join(gitDir, 'refs');
  const walkRefsLocks = async (dir: string, depth: number): Promise<void> => {
    if (depth > 8) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walkRefsLocks(full, depth + 1);
      } else if (entry.name.endsWith('.lock')) {
        await fs.rm(full, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
      }
    }
  };
  await walkRefsLocks(refsDir, 0);
}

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
  requiredCommits?: string[];
  shallow?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: number, message: string) => void;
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

const SAFE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,119}$/;
const SAFE_REMOTE_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_FILE_PATH_RE = /^[A-Za-z0-9._/@+\- ]{1,300}$/;

function assertSafeGitRefName(ref: string, label = 'branch/ref'): string {
  const clean = ref.trim().replace(/^refs\/heads\//, '').replace(/^origin\//, '');
  if (!clean || clean.startsWith('-') || clean.includes('..') || !SAFE_REF_RE.test(clean)) {
    throw new Error(`Unsafe git ${label} rejected: "${ref}"`);
  }
  return clean;
}

export function buildGitAuthArgs(token?: string, originUrl?: string, provider: GitHostingProvider = 'github'): string[] {
  const args: string[] = [];
  if (process.platform === 'win32') {
    args.push('-c', 'http.sslBackend=openssl');
  }
  if (token) {
    let headerValue: string;
    if (provider === 'gitlab') {
      headerValue = `AUTHORIZATION: basic ${Buffer.from(`oauth2:${token}`, 'utf8').toString('base64')}`;
    } else if (provider === 'azure-devops') {
      headerValue = `AUTHORIZATION: basic ${Buffer.from(`:${token}`, 'utf8').toString('base64')}`;
    } else if (provider === 'bitbucket') {
      headerValue = process.env.BITBUCKET_USERNAME
        ? `AUTHORIZATION: basic ${Buffer.from(`${process.env.BITBUCKET_USERNAME}:${token}`, 'utf8').toString('base64')}`
        : `AUTHORIZATION: Bearer ${token}`;
    } else {
      headerValue = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64')}`;
    }
    if (originUrl) {
      try {
        const origin = new URL(originUrl).origin;
        args.push('-c', `http.${origin}/.extraheader=${headerValue}`);
        return args;
      } catch {
        // Fallback when originUrl is invalid
      }
    }
    args.push('-c', `http.extraheader=${headerValue}`);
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
  let remoteOrigin: string | undefined;
  try {
    remoteOrigin = new URL(remoteUrl).origin;
  } catch {
    remoteOrigin = undefined;
  }
  const authArgs = buildGitAuthArgs(token, remoteOrigin, provider);
  const safeBaseRef = baseRef ? assertSafeGitRefName(baseRef, 'baseRef') : undefined;
  const safeRemoteFileHint = options.cloneUrl ? remoteUrl : undefined;
  void safeRemoteFileHint;
  void SAFE_REMOTE_RE;
  void SAFE_FILE_PATH_RE;

  const { signal, onProgress } = options;
  if (signal?.aborted) {
    throw new DOMException('Clone aborted', 'AbortError');
  }

  return withRepoSyncLock(targetDir, async () => {
    let hasGit = false;
    try {
      await fs.access(path.join(targetDir, '.git'));
      await clearStaleGitLockFiles(path.join(targetDir, '.git'));
      const checkRes = await runCommand('git', ['rev-parse', '--is-inside-work-tree'], {
        cwd: targetDir,
        timeoutMs: 10_000,
        signal
      });
      if (checkRes.exitCode === 0 && checkRes.stdout.trim() === 'true') {
        hasGit = true;
      } else {
        await fs.rm(targetDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
      }
    } catch {
      hasGit = false;
    }

    if (!hasGit) {
      onProgress?.(4, `Cloning ${owner}/${repo}...`);
      await fs.mkdir(path.dirname(targetDir), { recursive: true });
      const cloneDepth = options.shallow ? '1' : '50';
      let cloneRes: { exitCode: number; stdout: string; stderr: string };
      try {
        cloneRes = await runCommand(
          'git',
          [...authArgs, 'clone', '--depth', cloneDepth, remoteUrl, targetDir],
          { timeoutMs: 480_000, signal }
        );
      } catch (err) {
        await fs.rm(targetDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
        throw err;
      }
      if (cloneRes.exitCode !== 0 || signal?.aborted) {
        await fs.rm(targetDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
        if (signal?.aborted) {
          throw new DOMException('Clone aborted', 'AbortError');
        }
        throw new Error(maskSecrets(`Failed to clone ${owner}/${repo}: ${cloneRes.stderr || cloneRes.stdout}`));
      }
    } else {
      onProgress?.(6, `Fetching latest refs for ${owner}/${repo}...`);
      await clearStaleGitLockFiles(path.join(targetDir, '.git'));
      await runCommand('git', [...authArgs, 'fetch', 'origin', '--prune'], {
        cwd: targetDir,
        timeoutMs: 120_000,
        signal
      });
    }

    if (safeBaseRef) {
      if (signal?.aborted) throw new DOMException('Fetch aborted', 'AbortError');
      await runCommand(
        'git',
        [...authArgs, 'fetch', '--depth', '50', 'origin', `${safeBaseRef}:refs/remotes/origin/${safeBaseRef}`],
        { cwd: targetDir, timeoutMs: 45_000, signal }
      ).catch((err) => {
        if ((err as Error)?.name === 'AbortError') throw err;
      });
    }

    if (prNumber) {
      if (!Number.isInteger(prNumber) || prNumber <= 0) {
        throw new Error(`Invalid PR number: ${prNumber}`);
      }
      if (signal?.aborted) throw new DOMException('PR fetch aborted', 'AbortError');
      onProgress?.(10, `Fetching PR #${prNumber} refs...`);
      const prRefSpec =
        provider === 'gitlab'
          ? `merge-requests/${prNumber}/head:refs/remotes/origin/pr-${prNumber}`
          : `pull/${prNumber}/head:refs/remotes/origin/pr-${prNumber}`;
      await runCommand(
        'git',
        [...authArgs, 'fetch', '--depth', '50', 'origin', prRefSpec],
        { cwd: targetDir, timeoutMs: 45_000, signal }
      ).catch((err) => {
        if ((err as Error)?.name === 'AbortError') throw err;
      });
    }

    for (const sha of options.requiredCommits ?? []) {
      if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha.trim())) continue;
      await ensureCommitFetchedInClone({
        repoPath: targetDir,
        token,
        provider,
        originUrl: remoteOrigin,
        sha: sha.trim(),
        signal
      });
    }

    return targetDir;
  });
}

export async function ensureCommitFetchedInClone(options: {
  repoPath: string;
  token?: string;
  provider?: GitHostingProvider;
  originUrl?: string;
  sha: string;
  deepenBy?: number;
  signal?: AbortSignal;
}): Promise<boolean> {
  const { repoPath, token, provider = 'github', originUrl, sha, deepenBy = 100, signal } = options;
  const check = await runCommand('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repoPath, timeoutMs: 10_000, signal });
  if (check.exitCode === 0) return true;
  const authArgs = buildGitAuthArgs(token, originUrl, provider);
  await runCommand('git', [...authArgs, 'fetch', `--deepen=${deepenBy}`, 'origin'], {
    cwd: repoPath,
    timeoutMs: 60_000,
    signal
  }).catch((err) => {
    if ((err as Error)?.name === 'AbortError') throw err;
  });
  const check2 = await runCommand('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repoPath, timeoutMs: 10_000, signal });
  if (check2.exitCode === 0) return true;
  await runCommand('git', [...authArgs, 'fetch', '--depth=50', 'origin', sha], {
    cwd: repoPath,
    timeoutMs: 45_000,
    signal
  }).catch((err) => {
    if ((err as Error)?.name === 'AbortError') throw err;
  });
  const check3 = await runCommand('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repoPath, timeoutMs: 10_000, signal });
  return check3.exitCode === 0;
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
