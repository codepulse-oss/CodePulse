import type { Octokit } from '@octokit/rest';

export const DEFAULT_GITHUB_DEVICE_CLIENT_ID =
  process.env.GITHUB_OAUTH_CLIENT_ID || 'Iv23liO2ym8AEequZMcc';

export interface DeviceFlowStartResult {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface DeviceFlowPollResult {
  status: 'pending' | 'slow_down' | 'authorized' | 'expired' | 'denied' | 'error';
  accessToken?: string;
  tokenType?: string;
  scope?: string;
  interval?: number;
  error?: string;
}

export interface GitHubRepoSummary {
  id: number;
  fullName: string;
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  description: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface GitHubPullSummary {
  number: number;
  title: string;
  author: string;
  headRef: string;
  headSha: string;
  baseRef: string;
  updatedAt: string;
  htmlUrl: string;
}

/**
 * Start GitHub OAuth Device Flow (`https://github.com/login/device/code`)
 * using the public CodePulsebot Client ID (no client_secret embedded).
 */
export async function startGitHubDeviceFlow(options: {
  clientId?: string;
  scope?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<DeviceFlowStartResult> {
  const clientId = options.clientId ?? DEFAULT_GITHUB_DEVICE_CLIENT_ID;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const params = new URLSearchParams({ client_id: clientId });
  if (options.scope) {
    params.set('scope', options.scope);
  }

  const res = await fetchImpl('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GitHub Device Flow start failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error_description?: string;
  };

  if (!json.device_code || !json.user_code) {
    throw new Error(json.error_description || 'Invalid Device Flow response from GitHub');
  }

  return {
    deviceCode: json.device_code,
    userCode: json.user_code,
    verificationUri: json.verification_uri ?? 'https://github.com/login/device',
    expiresIn: Number(json.expires_in ?? 900),
    interval: Number(json.interval ?? 5)
  };
}

/**
 * Poll GitHub Device Flow access token endpoint once.
 */
export async function pollGitHubDeviceFlow(options: {
  deviceCode: string;
  clientId?: string;
  fetchImpl?: typeof fetch;
}): Promise<DeviceFlowPollResult> {
  const clientId = options.clientId ?? DEFAULT_GITHUB_DEVICE_CLIENT_ID;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const params = new URLSearchParams({
    client_id: clientId,
    device_code: options.deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
  });

  const res = await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });

  if (!res.ok) {
    return { status: 'error', error: `HTTP ${res.status}` };
  }

  const json = (await res.json()) as {
    access_token?: string;
    token_type?: string;
    scope?: string;
    error?: string;
    error_description?: string;
    interval?: number;
  };

  if (json.access_token) {
    return {
      status: 'authorized',
      accessToken: json.access_token,
      tokenType: json.token_type,
      scope: json.scope
    };
  }

  switch (json.error) {
    case 'authorization_pending':
      return { status: 'pending' };
    case 'slow_down':
      return { status: 'slow_down', interval: json.interval ? Number(json.interval) : undefined };
    case 'expired_token':
      return { status: 'expired', error: json.error_description ?? 'Device code expired' };
    case 'access_denied':
      return { status: 'denied', error: json.error_description ?? 'Authorization cancelled by user' };
    default:
      return { status: 'error', error: json.error_description ?? json.error ?? 'Unknown error' };
  }
}

/**
 * List all accessible Public & Private repositories for the authenticated GitHub user.
 */
export async function listAccessibleGitHubRepos(
  octokit: Octokit,
  page = 1
): Promise<GitHubRepoSummary[]> {
  const { data } = await octokit.repos.listForAuthenticatedUser({
    affiliation: 'owner,collaborator,organization_member',
    sort: 'updated',
    direction: 'desc',
    per_page: 100,
    page
  });

  return data.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    owner: r.owner?.login ?? '',
    name: r.name,
    private: Boolean(r.private),
    defaultBranch: r.default_branch ?? 'main',
    description: r.description ?? '',
    updatedAt: r.updated_at ?? '',
    htmlUrl: r.html_url
  }));
}

/**
 * List open Pull Requests for a repository.
 */
export async function listOpenPullRequests(
  octokit: Octokit,
  owner: string,
  repo: string
): Promise<GitHubPullSummary[]> {
  const { data } = await octokit.pulls.list({
    owner,
    repo,
    state: 'open',
    sort: 'updated',
    direction: 'desc',
    per_page: 50
  });

  return data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    author: pr.user?.login ?? 'unknown',
    headRef: pr.head.ref,
    headSha: pr.head.sha,
    baseRef: pr.base.ref,
    updatedAt: pr.updated_at,
    htmlUrl: pr.html_url
  }));
}
