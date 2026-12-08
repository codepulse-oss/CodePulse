import type { GitForgeId } from './providers/types.js';

export type GitHostingProvider = GitForgeId;

export interface ParsedPublicRepoInput {
  provider: GitHostingProvider;
  kind: 'repo' | 'pr';
  owner: string;
  repo: string;
  project?: string;
  fullName: string;
  cloneUrl: string;
  webUrl: string;
  host: string;
  prNumber?: number;
  sourceType: 'external_public' | 'gitlab' | 'bitbucket' | 'azure-devops' | 'gitea' | 'generic-git';
}

export interface ParsePublicRepoOptions {
  gitLabBaseUrl?: string;
  giteaBaseUrl?: string;
  azureBaseUrl?: string;
  bitbucketBaseUrl?: string;
  allowedInsecureHosts?: string[];
  allowInsecureLanHttp?: boolean;
}

const SLUG_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_])?$/;
const UNSAFE_INPUT_RE = /[\s\0-\x1f\x7f;|&$`<>\\{}[\]*?!#'"]/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function validateSlug(segment: string, label: string): string {
  const clean = segment.trim();
  if (!clean || clean === '.' || clean === '..' || clean.includes('..') || !SLUG_RE.test(clean)) {
    throw new Error(`Invalid ${label} slug "${segment}"`);
  }
  return clean;
}

function stripGitSuffix(repoName: string): string {
  return repoName.endsWith('.git') ? repoName.slice(0, -4) : repoName;
}

/**
 * Quick check whether a CLI token or UI field looks like a supported remote Repo/PR URL or `owner/repo` shorthand.
 */
export function isPublicRepoInputLike(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('-')) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/i.test(trimmed);
}

/**
 * Strictly parse & validate a public repository or PR/MR URL across GitHub, GitLab, and Bitbucket.
 * Enforces anti-SSRF, anti-flag-injection, and anti-path-traversal checks before any `git` or HTTP call.
 */
export function parsePublicRepoInput(
  rawInput: string,
  options: ParsePublicRepoOptions = {}
): ParsedPublicRepoInput {
  const raw = rawInput.trim();
  if (!raw) {
    throw new Error('Repository or PR URL is required.');
  }
  if (raw.startsWith('-')) {
    throw new Error('Rejected unsafe git URL starting with "-".');
  }
  if (UNSAFE_INPUT_RE.test(raw)) {
    throw new Error('Rejected unsafe URL containing whitespace, control characters, query strings, or shell metacharacters.');
  }
  if (/^(?:file|ext::|ssh|git|ftp|javascript|data):/i.test(raw)) {
    throw new Error('Unsupported URL protocol. Only HTTPS repository URLs are permitted.');
  }

  // Handle shorthand `owner/repo`
  if (!raw.includes('://')) {
    if (raw.includes(':') || raw.includes('@')) {
      throw new Error('SSH/SCP-style or credentialed remotes are not permitted. Use https:// or owner/repo.');
    }
    const parts = raw.split('/').filter(Boolean);
    if (parts.length !== 2) {
      throw new Error(`Invalid shorthand repository "${raw}". Expected owner/repo or https://github.com/owner/repo.`);
    }
    const owner = validateSlug(parts[0]!, 'owner');
    const repo = validateSlug(stripGitSuffix(parts[1]!), 'repository');
    return {
      provider: 'github',
      kind: 'repo',
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
      host: 'github.com',
      sourceType: 'external_public'
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw);
  } catch {
    throw new Error(`Malformed repository URL "${rawInput}".`);
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }
  if (parsedUrl.search || parsedUrl.hash) {
    throw new Error('Repository URL must not contain query parameters or fragments.');
  }

  const host = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const v4Mapped = host.startsWith('::ffff:') ? host.slice(7) : host;
  if (
    v4Mapped === '169.254.169.254' ||
    v4Mapped.startsWith('169.254.') ||
    v4Mapped === '100.100.100.200' ||
    v4Mapped === '0.0.0.0' ||
    v4Mapped === '::' ||
    v4Mapped === 'metadata.google.internal' ||
    v4Mapped === 'metadata.azure.internal' ||
    v4Mapped.startsWith('fe80:')
  ) {
    throw new Error(`Blocked restricted metadata/SSRF host "${host}".`);
  }
  const extractHost = (raw?: string): string | null => {
    const val = raw?.trim();
    if (!val) return null;
    try {
      return new URL(val).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    } catch {
      return null;
    }
  };
  const configuredGitLabHost = extractHost(options.gitLabBaseUrl);
  const configuredGiteaHost = extractHost(options.giteaBaseUrl);
  const configuredAzureHost = extractHost(options.azureBaseUrl);
  const configuredBitbucketHost = extractHost(options.bitbucketBaseUrl);

  const isPrivateLan =
    LOOPBACK_HOSTS.has(host) ||
    LOOPBACK_HOSTS.has(v4Mapped) ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4Mapped) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4Mapped) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(v4Mapped) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v4Mapped) ||
    /^(?:fc|fd)[0-9a-f]{0,2}:/i.test(host) ||
    host.endsWith('.local');

  const allowedHttpHosts = new Set<string>([
    'localhost',
    '127.0.0.1',
    '::1',
    ...(configuredGitLabHost ? [configuredGitLabHost] : []),
    ...(configuredGiteaHost ? [configuredGiteaHost] : []),
    ...(configuredAzureHost ? [configuredAzureHost] : []),
    ...(configuredBitbucketHost ? [configuredBitbucketHost] : []),
    ...(options.allowedInsecureHosts ?? []).map((h) => h.toLowerCase().replace(/^\[|\]$/g, ''))
  ]);

  if (parsedUrl.protocol === 'http:') {
    if (!allowedHttpHosts.has(host) && !allowedHttpHosts.has(v4Mapped) && !(options.allowInsecureLanHttp && isPrivateLan)) {
      throw new Error('Insecure http:// URLs are blocked except for localhost or explicitly configured self-hosted LAN hosts.');
    }
  } else if (parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsedUrl.protocol}". Only https:// is allowed.`);
  }

  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.includes('..')) {
      throw new Error('Path traversal segments ("..") are not permitted in repository URLs.');
    }
  }

  const origin = `${parsedUrl.protocol}//${parsedUrl.host}`;

  // Azure DevOps: https://dev.azure.com/<org>/<project>/_git/<repo>[/pullrequest/<id>] or https://<org>.visualstudio.com/<project>/_git/<repo>
  const isAzure =
    host === 'dev.azure.com' ||
    host.endsWith('.visualstudio.com') ||
    (configuredAzureHost !== null && host === configuredAzureHost);
  if (isAzure) {
    const gitIdx = segments.indexOf('_git');
    if (gitIdx >= 1 && segments[gitIdx + 1]) {
      const repo = validateSlug(stripGitSuffix(segments[gitIdx + 1]!), 'Azure DevOps repo');
      const project = validateSlug(segments[gitIdx - 1]!, 'Azure DevOps project');
      const org = gitIdx >= 2 ? validateSlug(segments[0]!, 'Azure DevOps organization') : host.split('.')[0]!;
      let prNumber: number | undefined;
      if (segments[gitIdx + 2] === 'pullrequest' && segments[gitIdx + 3]) {
        if (!/^\d+$/.test(segments[gitIdx + 3]!)) throw new Error('Invalid Azure DevOps PR ID.');
        prNumber = Number(segments[gitIdx + 3]);
      }
      const basePrefix = host === 'dev.azure.com' ? `${origin}/${org}/${project}/_git/${repo}` : `${origin}/${project}/_git/${repo}`;
      return {
        provider: 'azure-devops',
        kind: prNumber ? 'pr' : 'repo',
        owner: org,
        project,
        repo,
        fullName: `${org}/${project}/${repo}`,
        cloneUrl: basePrefix,
        webUrl: prNumber ? `${basePrefix}/pullrequest/${prNumber}` : basePrefix,
        host,
        ...(prNumber ? { prNumber } : {}),
        sourceType: 'azure-devops'
      };
    }
  }

  // Gitea / Forgejo / Codeberg: https://codeberg.org/<owner>/<repo>[/pulls/<id>]
  const isGitea =
    host === 'codeberg.org' ||
    host === 'gitea.com' ||
    (configuredGiteaHost !== null && host === configuredGiteaHost);
  if (isGitea) {
    if (segments.length < 2) {
      throw new Error(`Invalid Gitea/Forgejo URL. Expected ${origin}/owner/repo.`);
    }
    const owner = validateSlug(segments[0]!, 'owner');
    const repo = validateSlug(stripGitSuffix(segments[1]!), 'repository');
    let prNumber: number | undefined;
    if (segments[2] === 'pulls' && segments[3]) {
      if (!/^\d+$/.test(segments[3]!)) throw new Error('Invalid Gitea/Forgejo pull request ID.');
      prNumber = Number(segments[3]);
    }
    return {
      provider: 'gitea',
      kind: prNumber ? 'pr' : 'repo',
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      cloneUrl: `${origin}/${owner}/${repo}.git`,
      webUrl: prNumber ? `${origin}/${owner}/${repo}/pulls/${prNumber}` : `${origin}/${owner}/${repo}`,
      host,
      ...(prNumber ? { prNumber } : {}),
      sourceType: 'gitea'
    };
  }

  // Bitbucket (Cloud or Self-Hosted Data Center): https://bitbucket.org/<workspace>/<repo>[/pull-requests/<id>]
  if (host === 'bitbucket.org' || (configuredBitbucketHost !== null && host === configuredBitbucketHost)) {
    if (segments.length < 2) {
      throw new Error('Invalid Bitbucket URL. Expected https://bitbucket.org/workspace/repo.');
    }
    const workspace = validateSlug(segments[0]!, 'workspace');
    const repo = validateSlug(stripGitSuffix(segments[1]!), 'repository');
    let prNumber: number | undefined;
    if (segments[2] === 'pull-requests' && segments[3]) {
      if (!/^\d+$/.test(segments[3])) throw new Error('Invalid Bitbucket pull request ID.');
      prNumber = Number(segments[3]);
    }
    return {
      provider: 'bitbucket',
      kind: prNumber ? 'pr' : 'repo',
      owner: workspace,
      repo,
      fullName: `${workspace}/${repo}`,
      cloneUrl: `${origin}/${workspace}/${repo}.git`,
      webUrl: prNumber
        ? `${origin}/${workspace}/${repo}/pull-requests/${prNumber}`
        : `${origin}/${workspace}/${repo}`,
      host,
      ...(prNumber ? { prNumber } : {}),
      sourceType: 'bitbucket'
    };
  }

  // GitLab: https://gitlab.com/<group>[/<subgroup>]/<repo>[/-/merge_requests/<iid>]
  const isGitLab = host === 'gitlab.com' || (configuredGitLabHost !== null && host === configuredGitLabHost);
  if (isGitLab) {
    const dashIdx = segments.indexOf('-');
    const projectSegs = dashIdx >= 0 ? segments.slice(0, dashIdx) : segments;
    if (projectSegs.length < 2) {
      throw new Error('Invalid GitLab URL. Expected https://gitlab.com/group/repo.');
    }
    const groupParts = projectSegs.slice(0, -1).map((g) => validateSlug(g, 'GitLab group'));
    const owner = groupParts.join('/');
    const repo = validateSlug(stripGitSuffix(projectSegs[projectSegs.length - 1]!), 'GitLab project');
    let prNumber: number | undefined;
    if (dashIdx >= 0 && segments[dashIdx + 1] === 'merge_requests' && segments[dashIdx + 2]) {
      if (!/^\d+$/.test(segments[dashIdx + 2]!)) throw new Error('Invalid GitLab merge request ID.');
      prNumber = Number(segments[dashIdx + 2]);
    }
    const fullName = `${owner}/${repo}`;
    return {
      provider: 'gitlab',
      kind: prNumber ? 'pr' : 'repo',
      owner,
      repo,
      fullName,
      cloneUrl: `${origin}/${fullName}.git`,
      webUrl: prNumber ? `${origin}/${fullName}/-/merge_requests/${prNumber}` : `${origin}/${fullName}`,
      host,
      ...(prNumber ? { prNumber } : {}),
      sourceType: 'gitlab'
    };
  }

  // GitHub: https://github.com/<owner>/<repo>[/pull/<number>]
  if (host === 'github.com' || host === 'www.github.com') {
    if (segments.length < 2) {
      throw new Error('Invalid GitHub URL. Expected https://github.com/owner/repo.');
    }
    const owner = validateSlug(segments[0]!, 'owner');
    const repo = validateSlug(stripGitSuffix(segments[1]!), 'repository');
    let prNumber: number | undefined;
    if (segments[2] === 'pull' && segments[3]) {
      if (!/^\d+$/.test(segments[3])) throw new Error('Invalid GitHub pull request number.');
      prNumber = Number(segments[3]);
    } else if (segments[2] && !['tree', 'blob', 'pulls', 'issues', 'releases', 'commits'].includes(segments[2])) {
      validateSlug(segments[2], 'path segment');
    }
    return {
      provider: 'github',
      kind: prNumber ? 'pr' : 'repo',
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: prNumber
        ? `https://github.com/${owner}/${repo}/pull/${prNumber}`
        : `https://github.com/${owner}/${repo}`,
      host: 'github.com',
      ...(prNumber ? { prNumber } : {}),
      sourceType: 'external_public'
    };
  }

  // Generic self-hosted Git HTTPS / localhost clone URL fallback when explicit URL has valid owner/repo path or .git
  if (segments.length >= 2 && (raw.endsWith('.git') || isPrivateLan || allowedHttpHosts.has(host))) {
    const owner = validateSlug(segments[0]!, 'owner');
    const repo = validateSlug(stripGitSuffix(segments[segments.length - 1]!), 'repository');
    return {
      provider: 'generic-git',
      kind: 'repo',
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      cloneUrl: raw.endsWith('.git') ? raw : `${origin}/${segments.join('/')}.git`,
      webUrl: raw.replace(/\.git$/, ''),
      host,
      sourceType: 'generic-git'
    };
  }

  throw new Error(
    `Unsupported Git host "${host}". Supported: github.com, gitlab.com, bitbucket.org, dev.azure.com, codeberg.org, gitea.com, or configured self-hosted instances.`
  );
}
