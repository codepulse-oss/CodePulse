import { maskSecrets } from '@codepulse-oss/core';

export interface BitbucketConfig {
  token: string;
  username?: string;
  fetchImpl?: typeof fetch;
}

export interface BitbucketRepoSummary {
  fullName: string;
  slug: string;
  workspace: string;
  htmlUrl: string;
  mainBranch: string;
}

export interface BitbucketPrSummary {
  id: number;
  title: string;
  sourceBranch: string;
  destinationBranch: string;
  htmlUrl: string;
  state: string;
}

function buildBitbucketAuthHeader(cfg: BitbucketConfig): string {
  if (cfg.username) {
    return `Basic ${Buffer.from(`${cfg.username}:${cfg.token}`, 'utf8').toString('base64')}`;
  }
  return `Bearer ${cfg.token}`;
}

/**
 * List accessible Bitbucket Cloud repositories via REST API v2.0.
 */
export async function listAccessibleBitbucketRepos(cfg: BitbucketConfig): Promise<BitbucketRepoSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl('https://api.bitbucket.org/2.0/repositories?role=member&pagelen=30', {
    headers: { Authorization: buildBitbucketAuthHeader(cfg) },
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`Bitbucket API HTTP ${res.status}`);
  const data = (await res.json()) as {
    values?: Array<{
      full_name: string;
      slug: string;
      workspace?: { slug?: string };
      mainbranch?: { name?: string };
      links?: { html?: { href?: string } };
    }>;
  };
  return (data.values ?? []).map((r) => ({
    fullName: r.full_name,
    slug: r.slug,
    workspace: r.workspace?.slug ?? r.full_name.split('/')[0] ?? '',
    htmlUrl: r.links?.html?.href ?? `https://bitbucket.org/${r.full_name}`,
    mainBranch: r.mainbranch?.name ?? 'main'
  }));
}

export async function listOpenBitbucketPullRequests(
  cfg: BitbucketConfig,
  workspace: string,
  repoSlug: string
): Promise<BitbucketPrSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const url = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests?state=OPEN`;
  const res = await fetchImpl(url, {
    headers: { Authorization: buildBitbucketAuthHeader(cfg) },
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`Bitbucket PR API HTTP ${res.status}`);
  const data = (await res.json()) as {
    values?: Array<{
      id: number;
      title: string;
      state: string;
      source?: { branch?: { name?: string } };
      destination?: { branch?: { name?: string } };
      links?: { html?: { href?: string } };
    }>;
  };
  return (data.values ?? []).map((pr) => ({
    id: pr.id,
    title: pr.title,
    sourceBranch: pr.source?.branch?.name ?? '',
    destinationBranch: pr.destination?.branch?.name ?? 'main',
    htmlUrl: pr.links?.html?.href ?? '',
    state: pr.state
  }));
}

export async function postBitbucketPrComment(
  cfg: BitbucketConfig,
  workspace: string,
  repoSlug: string,
  prId: number,
  bodyMarkdown: string
): Promise<{ id: number }> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const url = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/comments`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: buildBitbucketAuthHeader(cfg),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ content: { raw: maskSecrets(bodyMarkdown) } }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`Bitbucket PR comment HTTP ${res.status}`);
  return (await res.json()) as { id: number };
}
