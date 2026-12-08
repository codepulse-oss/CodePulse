import crypto from 'node:crypto';
import { maskSecrets } from '@codepulse-oss/core';
import {
  assertSafeForgeBaseUrl,
  readHeaderCaseInsensitive,
  sanitizeForgeCommentMarkdown,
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

export interface GitLabConfig {
  baseUrl?: string;
  token: string;
  allowInsecureLanHttp?: boolean;
  allowedInsecureHosts?: string[];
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

function normalizeGitLabBase(cfg?: Partial<GitLabConfig | GitForgeConfig>): string {
  const raw = cfg?.baseUrl || process.env.GITLAB_BASE_URL || 'https://gitlab.com';
  return assertSafeForgeBaseUrl(raw, {
    allowInsecureLanHttp: cfg?.allowInsecureLanHttp,
    allowedInsecureHosts: cfg?.allowedInsecureHosts
  });
}

function projectPathFor(ref: ForgeRepoRef): string {
  if (ref.fullName) return ref.fullName;
  return ref.owner ? `${ref.owner}/${ref.repo}` : ref.repo;
}

/**
 * List accessible GitLab repositories (GitLab.com or self-hosted Enterprise).
 */
export async function listAccessibleGitLabProjects(cfg: GitLabConfig): Promise<GitLabProjectSummary[]> {
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const base = normalizeGitLabBase(cfg);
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
  const base = normalizeGitLabBase(cfg);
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
  const base = normalizeGitLabBase(cfg);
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

export class GitLabForgeProvider implements GitForgeProvider {
  readonly id = 'gitlab' as const;
  readonly displayName = 'GitLab (Cloud & Self-Hosted)';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = normalizeGitLabBase(cfg);
    const res = await fetchImpl(`${base}/api/v4/user`, {
      headers: { 'PRIVATE-TOKEN': cfg.token },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`GitLab auth HTTP ${res.status}`);
    const user = (await res.json()) as { username?: string; name?: string };
    return {
      provider: 'gitlab',
      handle: user.username || 'gitlab-user',
      displayName: user.name,
      instanceUrl: base
    };
  }

  async listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]> {
    const base = normalizeGitLabBase(cfg);
    const list = await listAccessibleGitLabProjects({
      baseUrl: base,
      token: cfg.token,
      allowInsecureLanHttp: cfg.allowInsecureLanHttp,
      allowedInsecureHosts: cfg.allowedInsecureHosts,
      fetchImpl: cfg.fetchImpl
    });
    return list.map((p) => {
      const parts = p.pathWithNamespace.split('/');
      const repo = parts.pop() || p.pathWithNamespace;
      const owner = parts.join('/');
      return {
        provider: 'gitlab',
        id: String(p.id),
        owner,
        repo,
        fullName: p.pathWithNamespace,
        webUrl: p.webUrl,
        cloneUrl: `${base}/${p.pathWithNamespace}.git`,
        defaultBranch: p.defaultBranch,
        isPrivate: true
      };
    });
  }

  async listOpenPullRequests(cfg: GitForgeConfig, repoRef: ForgeRepoRef): Promise<ForgePrSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = normalizeGitLabBase(cfg);
    const enc = encodeURIComponent(projectPathFor(repoRef));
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
      sha?: string;
      diff_refs?: { head_sha?: string; base_sha?: string };
      web_url: string;
      state: string;
      author?: { username?: string };
    }>;
    return items.map((mr) => ({
      id: mr.iid,
      title: mr.title,
      sourceBranch: mr.source_branch,
      targetBranch: mr.target_branch,
      headSha: mr.diff_refs?.head_sha || mr.sha,
      baseSha: mr.diff_refs?.base_sha,
      webUrl: mr.web_url,
      state: mr.state,
      author: mr.author?.username
    }));
  }

  async getPullRequestDiff(cfg: GitForgeConfig, repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = normalizeGitLabBase(cfg);
    const enc = encodeURIComponent(projectPathFor(repoRef));
    const res = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests/${prId}/changes`, {
      headers: { 'PRIVATE-TOKEN': cfg.token },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`GitLab MR changes HTTP ${res.status}`);
    const data = (await res.json()) as {
      title?: string;
      sha?: string;
      diff_refs?: { base_sha?: string; head_sha?: string; start_sha?: string };
      changes?: Array<{ new_path: string; deleted_file?: boolean; new_file?: boolean; renamed_file?: boolean; diff?: string }>;
    };
    const files = (data.changes ?? []).map((c) => ({
      path: c.new_path,
      status: (c.new_file ? 'added' : c.deleted_file ? 'deleted' : c.renamed_file ? 'renamed' : 'modified') as ForgePullRequestDiff['files'][number]['status'],
      patch: c.diff ?? ''
    }));
    return {
      prId,
      title: data.title ?? `MR !${prId}`,
      headSha: data.diff_refs?.head_sha || data.sha || '',
      baseSha: data.diff_refs?.base_sha || '',
      unifiedDiff: files.map((f) => `diff --git a/${f.path} b/${f.path}\n--- a/${f.path}\n+++ b/${f.path}\n${f.patch}`).join('\n\n'),
      files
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
    const base = normalizeGitLabBase(cfg);
    const enc = encodeURIComponent(projectPathFor(repoRef));

    // Fetch MR diff_refs cleanly for inline Discussion positioning
    let baseSha = '';
    let headSha = '';
    let startSha = '';
    try {
      const mrRes = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests/${prId}`, {
        headers: { 'PRIVATE-TOKEN': cfg.token },
        signal: AbortSignal.timeout(12_000)
      });
      if (mrRes.ok) {
        const mrJson = (await mrRes.json()) as { diff_refs?: { base_sha?: string; head_sha?: string; start_sha?: string } };
        baseSha = mrJson.diff_refs?.base_sha || '';
        headSha = mrJson.diff_refs?.head_sha || '';
        startSha = mrJson.diff_refs?.start_sha || baseSha;
      }
    } catch {
      // Fall back to summary note cleanly if refs fail
    }

    let postedCount = 0;
    if (baseSha && headSha) {
      for (const f of findings.slice(0, 15)) {
        const noteBody = sanitizeForgeCommentMarkdown(
          `**[CodePulse · ${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.recommendation ? `\n\n**Fix:** ${f.recommendation}` : ''}`
        );
        const res = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests/${prId}/discussions`, {
          method: 'POST',
          headers: { 'PRIVATE-TOKEN': cfg.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            body: noteBody,
            position: {
              position_type: 'text',
              base_sha: baseSha,
              start_sha: startSha,
              head_sha: headSha,
              old_path: f.file,
              new_path: f.file,
              new_line: Math.max(1, f.line)
            }
          }),
          signal: AbortSignal.timeout(12_000)
        });
        if (res.ok) postedCount++;
      }
    }

    const summaryNote = await postGitLabMrSummaryNote(
      { baseUrl: base, token: cfg.token, fetchImpl },
      projectPathFor(repoRef),
      prId,
      summaryMarkdown
    );
    return { postedCount, summaryId: summaryNote.id };
  }

  async updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = normalizeGitLabBase(cfg);
    const enc = encodeURIComponent(projectPathFor(repoRef));
    const state = gateResult.state === 'failure' || gateResult.state === 'error' ? 'failed' : gateResult.state;
    const res = await fetchImpl(`${base}/api/v4/projects/${enc}/statuses/${encodeURIComponent(sha)}`, {
      method: 'POST',
      headers: { 'PRIVATE-TOKEN': cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state,
        name: gateResult.context || 'CodePulse Merge Gate',
        description: gateResult.description.slice(0, 140),
        ...(gateResult.targetUrl ? { target_url: gateResult.targetUrl } : {})
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`GitLab commit status HTTP ${res.status}`);
    const body = (await res.json()) as { id?: number; target_url?: string };
    return { ok: true, statusUrl: body.target_url };
  }

  async createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = normalizeGitLabBase(cfg);
    const enc = encodeURIComponent(projectPathFor(repoRef));

    const branchRes = await fetchImpl(`${base}/api/v4/projects/${enc}/repository/branches`, {
      method: 'POST',
      headers: { 'PRIVATE-TOKEN': cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch: fix.sourceBranch, ref: fix.targetBranch }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!branchRes.ok && branchRes.status !== 400) {
      throw new Error(`GitLab create branch HTTP ${branchRes.status}`);
    }

    const commitRes = await fetchImpl(`${base}/api/v4/projects/${enc}/repository/commits`, {
      method: 'POST',
      headers: { 'PRIVATE-TOKEN': cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch: fix.sourceBranch,
        commit_message: fix.commitMessage,
        actions: [{ action: 'update', file_path: fix.filePath, content: fix.updatedContent }]
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!commitRes.ok) throw new Error(`GitLab commit HTTP ${commitRes.status}`);

    const mrRes = await fetchImpl(`${base}/api/v4/projects/${enc}/merge_requests`, {
      method: 'POST',
      headers: { 'PRIVATE-TOKEN': cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_branch: fix.sourceBranch,
        target_branch: fix.targetBranch,
        title: fix.title,
        description: sanitizeForgeCommentMarkdown(fix.description)
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!mrRes.ok) throw new Error(`GitLab MR creation HTTP ${mrRes.status}`);
    const mr = (await mrRes.json()) as { iid: number; web_url: string };
    return { prNumber: mr.iid, webUrl: mr.web_url, branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, _rawBody: string, secret: string): boolean {
    const token = readHeaderCaseInsensitive(headers, 'x-gitlab-token');
    if (!secret || !token) return false;
    const a = Buffer.from(token.trim(), 'utf8');
    const b = Buffer.from(secret.trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  parseWebhookEvent(_headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null {
    try {
      const payload = JSON.parse(rawBody) as {
        object_kind?: string;
        project?: { path_with_namespace?: string; name?: string };
        object_attributes?: { iid?: number; source_branch?: string; target_branch?: string; last_commit?: { id?: string }; note?: string; id?: number };
        merge_request?: { iid?: number; source_branch?: string; target_branch?: string; last_commit?: { id?: string } };
      };
      const fullName = payload.project?.path_with_namespace ?? '';
      const segs = fullName.split('/');
      const repo = segs.pop() ?? '';
      const owner = segs.join('/');
      if (payload.object_kind === 'merge_request') {
        return {
          provider: 'gitlab',
          eventType: 'pull_request',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.object_attributes?.iid,
          headSha: payload.object_attributes?.last_commit?.id,
          headRef: payload.object_attributes?.source_branch,
          baseRef: payload.object_attributes?.target_branch
        };
      }
      if (payload.object_kind === 'note' && payload.merge_request) {
        return {
          provider: 'gitlab',
          eventType: 'comment',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.merge_request.iid,
          headSha: payload.merge_request.last_commit?.id,
          commentBody: payload.object_attributes?.note,
          commentId: payload.object_attributes?.id
        };
      }
      return {
        provider: 'gitlab',
        eventType: payload.object_kind === 'push' ? 'push' : 'unknown',
        repoFullName: fullName,
        owner,
        repo
      };
    } catch {
      return null;
    }
  }
}
