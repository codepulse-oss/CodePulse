import { maskSecrets } from '@codepulse-oss/core';

export interface GitLabConfig {
  baseUrl?: string;
  token: string;
  fetchImpl?: typeof fetch;
}

export interface GitLabProjectSummary {
  id: number;
  nameWithNamespace: string;
  pathWithNamespace: string;
  webUrl: string;
  defaultBranch: string;
}

export interface GitLabMergeRequestSummary {
  iid: number;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  webUrl: string;
  state: string;
}

function normalizeGitLabBase(baseUrl?: string): string {
  let base = (baseUrl || process.env.GITLAB_BASE_URL || 'https://gitlab.com').trim();
  while (base.endsWith('/')) base = base.slice(0, -1);
  return base;
}

/**
 * List accessible GitLab repositories (GitLab.com or self-hosted Enterprise).
 */
export async function listAccessibleGitLabProjects(cfg: GitLabConfig): Promise<GitLabProjectSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const base = normalizeGitLabBase(cfg.baseUrl);
  const res = await fetchImpl(`${base}/api/v4/projects?membership=true&simple=true&per_page=30&order_by=last_activity_at`, {
    headers: { 'PRIVATE-TOKEN': cfg.token },
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) {
    throw new Error(`GitLab API HTTP ${res.status}`);
  }
  const items = (await res.json()) as Array<{
    id: number;
    name_with_namespace: string;
    path_with_namespace: string;
    web_url: string;
    default_branch?: string;
  }>;
  return items.map((p) => ({
    id: p.id,
    nameWithNamespace: p.name_with_namespace,
    pathWithNamespace: p.path_with_namespace,
    webUrl: p.web_url,
    defaultBranch: p.default_branch ?? 'main'
  }));
}

export async function listOpenGitLabMergeRequests(
  cfg: GitLabConfig,
  projectIdOrPath: string | number
): Promise<GitLabMergeRequestSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const base = normalizeGitLabBase(cfg.baseUrl);
  const enc = encodeURIComponent(String(projectIdOrPath));
  const res = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests?state=opened&per_page=25`, {
    headers: { 'PRIVATE-TOKEN': cfg.token },
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`GitLab MR API HTTP ${res.status}`);
  const items = (await res.json()) as Array<{
    iid: number;
    title: string;
    source_branch: string;
    target_branch: string;
    web_url: string;
    state: string;
  }>;
  return items.map((mr) => ({
    iid: mr.iid,
    title: mr.title,
    sourceBranch: mr.source_branch,
    targetBranch: mr.target_branch,
    webUrl: mr.web_url,
    state: mr.state
  }));
}

export async function postGitLabMrSummaryNote(
  cfg: GitLabConfig,
  projectIdOrPath: string | number,
  mrIid: number,
  bodyMarkdown: string
): Promise<{ id: number }> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const base = normalizeGitLabBase(cfg.baseUrl);
  const enc = encodeURIComponent(String(projectIdOrPath));
  const res = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests/${mrIid}/notes`, {
    method: 'POST',
    headers: {
      'PRIVATE-TOKEN': cfg.token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ body: maskSecrets(bodyMarkdown) }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`GitLab post note HTTP ${res.status}`);
  return (await res.json()) as { id: number };
}
