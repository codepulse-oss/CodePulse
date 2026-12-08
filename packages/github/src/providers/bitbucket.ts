import { maskSecrets } from '@codepulse-oss/core';
import {
  assertSafeForgeBaseUrl,
  readHeaderCaseInsensitive,
  sanitizeForgeCommentMarkdown,
  verifyHmacSha256Signature,
  type ForgeAutoFixRequest,
  type ForgeGateStatus,
  type ForgeIdentity,
  type ForgeInlineFinding,
  type ForgePrSummary,
  type ForgePullRequestDiff,
  type ForgeRepoRef,
  type ForgeRepoSummary,
  type ForgeWebhookEvent,
  type GitForgeConfig,
  type GitForgeProvider
} from './types.js';

export interface BitbucketConfig {
  token: string;
  username?: string;
  baseUrl?: string;
  allowInsecureLanHttp?: boolean;
  allowedInsecureHosts?: string[];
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
  headSha?: string;
  htmlUrl: string;
  state: string;
}

function buildBitbucketAuthHeader(cfg: { token: string; username?: string }): string {
  if (cfg.username) {
    return `Basic ${Buffer.from(`${cfg.username}:${cfg.token}`, 'utf8').toString('base64')}`;
  }
  return `Bearer ${cfg.token}`;
}

function resolveBitbucketEndpoint(cfg?: Partial<BitbucketConfig | GitForgeConfig>): { isDataCenter: boolean; apiBase: string; webBase: string } {
  const raw = cfg?.baseUrl?.trim() || process.env.BITBUCKET_BASE_URL?.trim() || '';
  if (!raw) {
    return { isDataCenter: false, apiBase: 'https://api.bitbucket.org/2.0', webBase: 'https://bitbucket.org' };
  }
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === 'bitbucket.org' || host === 'api.bitbucket.org') {
      return { isDataCenter: false, apiBase: 'https://api.bitbucket.org/2.0', webBase: 'https://bitbucket.org' };
    }
  } catch {
    // Let assertSafeForgeBaseUrl produce descriptive validation error
  }
  const safe = assertSafeForgeBaseUrl(raw, {
    allowInsecureLanHttp: cfg?.allowInsecureLanHttp,
    allowedInsecureHosts: cfg?.allowedInsecureHosts
  });
  return { isDataCenter: true, apiBase: `${safe}/rest/api/1.0`, webBase: safe };
}

/**
 * List accessible Bitbucket Cloud (2.0) or Data Center (1.0) repositories.
 */
export async function listAccessibleBitbucketRepos(cfg: BitbucketConfig): Promise<BitbucketRepoSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const ep = resolveBitbucketEndpoint(cfg);
  if (ep.isDataCenter) {
    const res = await fetchImpl(`${ep.apiBase}/repos?limit=30`, {
      headers: { Authorization: buildBitbucketAuthHeader(cfg) },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Bitbucket Data Center HTTP ${res.status}`);
    const data = (await res.json()) as {
      values?: Array<{ slug: string; project?: { key?: string }; links?: { self?: Array<{ href?: string }> } }>;
    };
    return (data.values ?? []).map((r) => {
      const ws = r.project?.key ?? 'PROJ';
      return {
        fullName: `${ws}/${r.slug}`,
        slug: r.slug,
        workspace: ws,
        htmlUrl: r.links?.self?.[0]?.href ?? `${ep.webBase}/projects/${ws}/repos/${r.slug}`,
        mainBranch: 'main'
      };
    });
  }

  const res = await fetchImpl(`${ep.apiBase}/repositories?role=member&pagelen=30`, {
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
  const ep = resolveBitbucketEndpoint(cfg);
  const url = ep.isDataCenter
    ? `${ep.apiBase}/projects/${encodeURIComponent(workspace)}/repos/${encodeURIComponent(repoSlug)}/pull-requests?state=OPEN`
    : `${ep.apiBase}/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests?state=OPEN`;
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
      source?: { branch?: { name?: string }; commit?: { hash?: string } };
      destination?: { branch?: { name?: string }; commit?: { hash?: string } };
      fromRef?: { displayId?: string; latestCommit?: string };
      toRef?: { displayId?: string; latestCommit?: string };
      links?: { html?: { href?: string }; self?: Array<{ href?: string }> };
    }>;
  };
  return (data.values ?? []).map((pr) => ({
    id: pr.id,
    title: pr.title,
    sourceBranch: pr.source?.branch?.name ?? pr.fromRef?.displayId ?? '',
    destinationBranch: pr.destination?.branch?.name ?? pr.toRef?.displayId ?? 'main',
    headSha: pr.source?.commit?.hash ?? pr.fromRef?.latestCommit ?? undefined,
    htmlUrl: pr.links?.html?.href ?? pr.links?.self?.[0]?.href ?? '',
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
  const ep = resolveBitbucketEndpoint(cfg);
  const url = ep.isDataCenter
    ? `${ep.apiBase}/projects/${encodeURIComponent(workspace)}/repos/${encodeURIComponent(repoSlug)}/pull-requests/${prId}/comments`
    : `${ep.apiBase}/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/comments`;
  const payload = ep.isDataCenter
    ? { text: maskSecrets(bodyMarkdown) }
    : { content: { raw: maskSecrets(bodyMarkdown) } };
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: buildBitbucketAuthHeader(cfg),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000)
  });
  if (!res.ok) throw new Error(`Bitbucket PR comment HTTP ${res.status}`);
  return (await res.json()) as { id: number };
}

export class BitbucketForgeProvider implements GitForgeProvider {
  readonly id = 'bitbucket' as const;
  readonly displayName = 'Bitbucket (Cloud & Data Center)';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const ep = resolveBitbucketEndpoint(cfg);
    if (ep.isDataCenter) {
      const res = await fetchImpl(`${ep.apiBase}/users`, {
        headers: { Authorization: buildBitbucketAuthHeader(cfg) },
        signal: AbortSignal.timeout(12_000)
      });
      if (!res.ok) throw new Error(`Bitbucket DC auth HTTP ${res.status}`);
      return {
        provider: 'bitbucket',
        handle: cfg.username || 'bitbucket-dc-user',
        instanceUrl: ep.webBase
      };
    }
    const res = await fetchImpl(`${ep.apiBase}/user`, {
      headers: { Authorization: buildBitbucketAuthHeader(cfg) },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Bitbucket Cloud auth HTTP ${res.status}`);
    const u = (await res.json()) as { username?: string; display_name?: string };
    return {
      provider: 'bitbucket',
      handle: u.username || cfg.username || 'bitbucket-user',
      displayName: u.display_name,
      instanceUrl: ep.webBase
    };
  }

  async listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]> {
    const ep = resolveBitbucketEndpoint(cfg);
    const repos = await listAccessibleBitbucketRepos(cfg);
    return repos.map((r) => ({
      provider: 'bitbucket',
      id: r.fullName,
      owner: r.workspace,
      repo: r.slug,
      fullName: r.fullName,
      webUrl: r.htmlUrl,
      cloneUrl: ep.isDataCenter ? `${ep.webBase}/scm/${r.workspace.toLowerCase()}/${r.slug}.git` : `https://bitbucket.org/${r.fullName}.git`,
      defaultBranch: r.mainBranch,
      isPrivate: true
    }));
  }

  async listOpenPullRequests(cfg: GitForgeConfig, repoRef: ForgeRepoRef): Promise<ForgePrSummary[]> {
    const list = await listOpenBitbucketPullRequests(cfg, repoRef.owner, repoRef.repo);
    return list.map((p) => ({
      id: p.id,
      title: p.title,
      sourceBranch: p.sourceBranch,
      targetBranch: p.destinationBranch,
      headSha: p.headSha,
      webUrl: p.htmlUrl,
      state: p.state
    }));
  }

  async getPullRequestDiff(cfg: GitForgeConfig, repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const ep = resolveBitbucketEndpoint(cfg);
    const metaUrl = ep.isDataCenter
      ? `${ep.apiBase}/projects/${encodeURIComponent(repoRef.owner)}/repos/${encodeURIComponent(repoRef.repo)}/pull-requests/${prId}`
      : `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pullrequests/${prId}`;
    const diffUrl = ep.isDataCenter
      ? `${ep.apiBase}/projects/${encodeURIComponent(repoRef.owner)}/repos/${encodeURIComponent(repoRef.repo)}/pull-requests/${prId}/diff`
      : `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pullrequests/${prId}/diff`;
    const [res, metaRes] = await Promise.all([
      fetchImpl(diffUrl, {
        headers: { Authorization: buildBitbucketAuthHeader(cfg) },
        signal: AbortSignal.timeout(15_000)
      }),
      fetchImpl(metaUrl, {
        headers: { Authorization: buildBitbucketAuthHeader(cfg) },
        signal: AbortSignal.timeout(10_000)
      }).catch(() => null)
    ]);
    if (!res.ok) throw new Error(`Bitbucket PR diff HTTP ${res.status}`);
    const unifiedDiff = await res.text();
    let title = `PR #${prId}`;
    let headSha = '';
    let baseSha = '';
    if (metaRes?.ok) {
      const meta = (await metaRes.json().catch(() => null)) as {
        title?: string;
        source?: { commit?: { hash?: string } };
        destination?: { commit?: { hash?: string } };
        fromRef?: { latestCommit?: string };
        toRef?: { latestCommit?: string };
      } | null;
      if (meta) {
        if (meta.title) title = meta.title;
        headSha = meta.source?.commit?.hash ?? meta.fromRef?.latestCommit ?? '';
        baseSha = meta.destination?.commit?.hash ?? meta.toRef?.latestCommit ?? '';
      }
    }
    return {
      prId,
      title,
      headSha,
      baseSha,
      unifiedDiff,
      files: []
    };
  }

  async postInlineReviewComments(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    prId: number,
    findings: ForgeInlineFinding[],
    summaryMarkdown: string
  ): Promise<{ postedCount: number; summaryId?: string | number }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const ep = resolveBitbucketEndpoint(cfg);
    let postedCount = 0;

    for (const f of findings.slice(0, 15)) {
      const commentText = sanitizeForgeCommentMarkdown(
        `**[CodePulse · ${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.recommendation ? `\n\n**Fix:** ${f.recommendation}` : ''}`
      );
      const url = ep.isDataCenter
        ? `${ep.apiBase}/projects/${encodeURIComponent(repoRef.owner)}/repos/${encodeURIComponent(repoRef.repo)}/pull-requests/${prId}/comments`
        : `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pullrequests/${prId}/comments`;
      const payload = ep.isDataCenter
        ? { text: commentText, anchor: { path: f.file, line: Math.max(1, f.line), lineType: 'ADDED', fileType: 'TO' } }
        : { content: { raw: commentText }, inline: { path: f.file, to: Math.max(1, f.line) } };
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: buildBitbucketAuthHeader(cfg), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000)
      });
      if (res.ok) postedCount++;
    }

    const summary = await postBitbucketPrComment(cfg, repoRef.owner, repoRef.repo, prId, summaryMarkdown);
    return { postedCount, summaryId: summary.id };
  }

  async updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const ep = resolveBitbucketEndpoint(cfg);
    const state =
      gateResult.state === 'success' ? 'SUCCESSFUL' : gateResult.state === 'pending' ? 'INPROGRESS' : 'FAILED';
    const url = ep.isDataCenter
      ? `${ep.webBase}/rest/build-status/1.0/commits/${encodeURIComponent(sha)}`
      : `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/commit/${encodeURIComponent(sha)}/statuses/build`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: buildBitbucketAuthHeader(cfg), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state,
        key: 'CODEPULSE_GATE',
        name: gateResult.context || 'CodePulse Merge Gate',
        url: gateResult.targetUrl || 'https://github.com/codepulse-oss/CodePulse',
        description: gateResult.description.slice(0, 140)
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Bitbucket status HTTP ${res.status}`);
    return { ok: true, statusUrl: gateResult.targetUrl };
  }

  async createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const ep = resolveBitbucketEndpoint(cfg);
    if (ep.isDataCenter) {
      const res = await fetchImpl(
        `${ep.apiBase}/projects/${encodeURIComponent(repoRef.owner)}/repos/${encodeURIComponent(repoRef.repo)}/pull-requests`,
        {
          method: 'POST',
          headers: { Authorization: buildBitbucketAuthHeader(cfg), 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: fix.title,
            description: sanitizeForgeCommentMarkdown(fix.description),
            fromRef: { id: `refs/heads/${fix.sourceBranch}` },
            toRef: { id: `refs/heads/${fix.targetBranch}` }
          }),
          signal: AbortSignal.timeout(12_000)
        }
      );
      if (!res.ok) throw new Error(`Bitbucket DC create PR HTTP ${res.status}`);
      const pr = (await res.json()) as { id: number; links?: { self?: Array<{ href?: string }> } };
      return { prNumber: pr.id, webUrl: pr.links?.self?.[0]?.href ?? '', branchName: fix.sourceBranch };
    }

    // Cloud: commit file to sourceBranch via /src multipart/form-urlencoded, then create PR
    const form = new URLSearchParams();
    form.set(fix.filePath, fix.updatedContent);
    form.set('message', fix.commitMessage);
    form.set('branch', fix.sourceBranch);
    const srcRes = await fetchImpl(
      `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/src`,
      {
        method: 'POST',
        headers: { Authorization: buildBitbucketAuthHeader(cfg) },
        body: form,
        signal: AbortSignal.timeout(15_000)
      }
    );
    if (!srcRes.ok) throw new Error(`Bitbucket commit /src HTTP ${srcRes.status}`);

    const prRes = await fetchImpl(
      `${ep.apiBase}/repositories/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pullrequests`,
      {
        method: 'POST',
        headers: { Authorization: buildBitbucketAuthHeader(cfg), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: fix.title,
          description: sanitizeForgeCommentMarkdown(fix.description),
          source: { branch: { name: fix.sourceBranch } },
          destination: { branch: { name: fix.targetBranch } }
        }),
        signal: AbortSignal.timeout(12_000)
      }
    );
    if (!prRes.ok) throw new Error(`Bitbucket Cloud PR HTTP ${prRes.status}`);
    const pr = (await prRes.json()) as { id: number; links?: { html?: { href?: string } } };
    return { prNumber: pr.id, webUrl: pr.links?.html?.href ?? '', branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string): boolean {
    const sig = readHeaderCaseInsensitive(headers, 'x-hub-signature') ?? readHeaderCaseInsensitive(headers, 'x-hub-signature-256');
    return verifyHmacSha256Signature(rawBody, secret, sig, 'sha256=');
  }

  parseWebhookEvent(_headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null {
    try {
      const payload = JSON.parse(rawBody) as {
        repository?: { full_name?: string; slug?: string };
        pullrequest?: { id?: number; source?: { branch?: { name?: string }; commit?: { hash?: string } }; destination?: { branch?: { name?: string } } };
        comment?: { id?: number; content?: { raw?: string } };
      };
      const fullName = payload.repository?.full_name ?? '';
      const [owner = '', repo = ''] = fullName.split('/');
      if (payload.pullrequest) {
        return {
          provider: 'bitbucket',
          eventType: payload.comment ? 'comment' : 'pull_request',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.pullrequest.id,
          headSha: payload.pullrequest.source?.commit?.hash,
          headRef: payload.pullrequest.source?.branch?.name,
          baseRef: payload.pullrequest.destination?.branch?.name,
          commentBody: payload.comment?.content?.raw,
          commentId: payload.comment?.id
        };
      }
      return { provider: 'bitbucket', eventType: 'unknown', repoFullName: fullName, owner, repo };
    } catch {
      return null;
    }
  }
}
