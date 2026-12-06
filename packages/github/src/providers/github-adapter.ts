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

function resolveGitHubApiBase(cfg: GitForgeConfig): string {
  const raw = cfg.baseUrl?.trim();
  if (!raw) return 'https://api.github.com';
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === 'github.com' || host === 'api.github.com') {
      return 'https://api.github.com';
    }
  } catch {
    // Let assertSafeForgeBaseUrl validate and reject malformed baseUrl cleanly
  }
  const safe = assertSafeForgeBaseUrl(raw, {
    allowInsecureLanHttp: cfg.allowInsecureLanHttp,
    allowedInsecureHosts: cfg.allowedInsecureHosts
  });
  return safe.endsWith('/api/v3') ? safe : `${safe}/api/v3`;
}

function ghHeaders(token: string, accept = 'application/vnd.github+json'): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'User-Agent': 'CodePulse-Forge/3.2.1',
    'Content-Type': 'application/json'
  };
}

export class GitHubForgeProvider implements GitForgeProvider {
  readonly id = 'github' as const;
  readonly displayName = 'GitHub (Cloud & Enterprise Server)';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const res = await fetchImpl(`${apiBase}/user`, {
      headers: ghHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
    const u = (await res.json()) as { login?: string; name?: string };
    return {
      provider: 'github',
      handle: u.login || 'github-user',
      displayName: u.name,
      instanceUrl: apiBase === 'https://api.github.com' ? 'https://github.com' : apiBase.replace(/\/api\/v3$/, '')
    };
  }

  async listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const res = await fetchImpl(`${apiBase}/user/repos?sort=updated&per_page=30`, {
      headers: ghHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`GitHub repos HTTP ${res.status}`);
    const items = (await res.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      owner?: { login?: string };
      html_url: string;
      clone_url: string;
      default_branch?: string;
      private?: boolean;
    }>;
    return items.map((r) => ({
      provider: 'github',
      id: String(r.id),
      owner: r.owner?.login || r.full_name.split('/')[0] || '',
      repo: r.name,
      fullName: r.full_name,
      webUrl: r.html_url,
      cloneUrl: r.clone_url,
      defaultBranch: r.default_branch || 'main',
      isPrivate: Boolean(r.private)
    }));
  }

  async listOpenPullRequests(cfg: GitForgeConfig, repoRef: ForgeRepoRef): Promise<ForgePrSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const res = await fetchImpl(
      `${apiBase}/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls?state=open&per_page=25`,
      { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(12_000) }
    );
    if (!res.ok) throw new Error(`GitHub PRs HTTP ${res.status}`);
    const items = (await res.json()) as Array<{
      number: number;
      title: string;
      state: string;
      html_url: string;
      head?: { ref?: string; sha?: string };
      base?: { ref?: string; sha?: string };
      user?: { login?: string };
    }>;
    return items.map((pr) => ({
      id: pr.number,
      title: pr.title,
      sourceBranch: pr.head?.ref ?? '',
      targetBranch: pr.base?.ref ?? 'main',
      headSha: pr.head?.sha,
      baseSha: pr.base?.sha,
      webUrl: pr.html_url,
      state: pr.state,
      author: pr.user?.login
    }));
  }

  async getPullRequestDiff(cfg: GitForgeConfig, repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const baseRepo = `${apiBase}/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls/${prId}`;
    const [prRes, diffRes, filesRes] = await Promise.all([
      fetchImpl(baseRepo, { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(12_000) }),
      fetchImpl(baseRepo, { headers: ghHeaders(cfg.token, 'application/vnd.github.v3.diff'), signal: AbortSignal.timeout(15_000) }),
      fetchImpl(`${baseRepo}/files?per_page=100`, { headers: ghHeaders(cfg.token), signal: AbortSignal.timeout(15_000) })
    ]);
    if (!prRes.ok) throw new Error(`GitHub PR HTTP ${prRes.status}`);
    const pr = (await prRes.json()) as { title?: string; head?: { sha?: string }; base?: { sha?: string } };
    const unifiedDiff = diffRes.ok ? await diffRes.text() : '';
    const rawFiles = filesRes.ok
      ? ((await filesRes.json()) as Array<{ filename: string; status: string; patch?: string }>)
      : [];
    return {
      prId,
      title: pr.title ?? `PR #${prId}`,
      headSha: pr.head?.sha ?? '',
      baseSha: pr.base?.sha ?? '',
      unifiedDiff,
      files: rawFiles.map((f) => ({
        path: f.filename,
        status: (f.status === 'added' || f.status === 'removed' || f.status === 'renamed'
          ? f.status === 'removed'
            ? 'deleted'
            : f.status
          : 'modified') as ForgePullRequestDiff['files'][number]['status'],
        patch: f.patch ?? ''
      }))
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
    const apiBase = resolveGitHubApiBase(cfg);
    const url = `${apiBase}/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls/${prId}/reviews`;
    const comments = findings.slice(0, 15).map((f) => ({
      path: f.file,
      line: Math.max(1, f.line),
      side: 'RIGHT',
      body: sanitizeForgeCommentMarkdown(
        `**[CodePulse · ${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.recommendation ? `\n\n**Fix:** ${f.recommendation}` : ''}`
      )
    }));
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: ghHeaders(cfg.token),
      body: JSON.stringify({
        body: sanitizeForgeCommentMarkdown(summaryMarkdown),
        event: findings.some((f) => f.severity === 'critical' || f.severity === 'high') ? 'REQUEST_CHANGES' : 'COMMENT',
        comments
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`GitHub review HTTP ${res.status}`);
    const json = (await res.json()) as { id?: number };
    return { postedCount: comments.length, summaryId: json.id };
  }

  async updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const res = await fetchImpl(
      `${apiBase}/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/statuses/${encodeURIComponent(sha)}`,
      {
        method: 'POST',
        headers: ghHeaders(cfg.token),
        body: JSON.stringify({
          state: gateResult.state,
          context: gateResult.context || 'CodePulse Merge Gate',
          description: gateResult.description.slice(0, 140),
          ...(gateResult.targetUrl ? { target_url: gateResult.targetUrl } : {})
        }),
        signal: AbortSignal.timeout(12_000)
      }
    );
    if (!res.ok) throw new Error(`GitHub status HTTP ${res.status}`);
    const out = (await res.json()) as { url?: string };
    return { ok: true, statusUrl: out.url };
  }

  async createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const apiBase = resolveGitHubApiBase(cfg);
    const repoBase = `${apiBase}/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}`;
    const refRes = await fetchImpl(`${repoBase}/git/ref/heads/${encodeURIComponent(fix.targetBranch)}`, {
      headers: ghHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    if (!refRes.ok) throw new Error(`GitHub base ref HTTP ${refRes.status}`);
    const baseSha = ((await refRes.json()) as { object?: { sha?: string } }).object?.sha ?? '';

    await fetchImpl(`${repoBase}/git/refs`, {
      method: 'POST',
      headers: ghHeaders(cfg.token),
      body: JSON.stringify({ ref: `refs/heads/${fix.sourceBranch}`, sha: baseSha }),
      signal: AbortSignal.timeout(12_000)
    });

    const cleanFile = fix.filePath
      .replace(/^\/+/, '')
      .split('/')
      .filter((seg) => seg && seg !== '..' && seg !== '.')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const curFileRes = await fetchImpl(`${repoBase}/contents/${cleanFile}?ref=${encodeURIComponent(fix.sourceBranch)}`, {
      headers: ghHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    const curSha = curFileRes.ok ? ((await curFileRes.json()) as { sha?: string }).sha : undefined;
    const putRes = await fetchImpl(`${repoBase}/contents/${cleanFile}`, {
      method: 'PUT',
      headers: ghHeaders(cfg.token),
      body: JSON.stringify({
        message: fix.commitMessage,
        content: Buffer.from(fix.updatedContent, 'utf8').toString('base64'),
        branch: fix.sourceBranch,
        ...(curSha ? { sha: curSha } : {})
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!putRes.ok) throw new Error(`GitHub commit PUT HTTP ${putRes.status}`);

    const prRes = await fetchImpl(`${repoBase}/pulls`, {
      method: 'POST',
      headers: ghHeaders(cfg.token),
      body: JSON.stringify({
        title: fix.title,
        head: fix.sourceBranch,
        base: fix.targetBranch,
        body: sanitizeForgeCommentMarkdown(fix.description)
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!prRes.ok) throw new Error(`GitHub create PR HTTP ${prRes.status}`);
    const pr = (await prRes.json()) as { number: number; html_url: string };
    return { prNumber: pr.number, webUrl: pr.html_url, branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string): boolean {
    const sig = readHeaderCaseInsensitive(headers, 'x-hub-signature-256');
    return verifyHmacSha256Signature(rawBody, secret, sig, 'sha256=');
  }

  parseWebhookEvent(headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null {
    try {
      const evt = readHeaderCaseInsensitive(headers, 'x-github-event') ?? '';
      const payload = JSON.parse(rawBody) as {
        repository?: { full_name?: string; name?: string; owner?: { login?: string } };
        pull_request?: { number?: number; head?: { ref?: string; sha?: string }; base?: { ref?: string } };
        issue?: { number?: number; pull_request?: unknown };
        comment?: { id?: number; body?: string };
      };
      const fullName = payload.repository?.full_name ?? '';
      const owner = payload.repository?.owner?.login ?? fullName.split('/')[0] ?? '';
      const repo = payload.repository?.name ?? fullName.split('/')[1] ?? '';
      if (evt === 'pull_request' && payload.pull_request) {
        return {
          provider: 'github',
          eventType: 'pull_request',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.pull_request.number,
          headSha: payload.pull_request.head?.sha,
          headRef: payload.pull_request.head?.ref,
          baseRef: payload.pull_request.base?.ref
        };
      }
      if (evt === 'issue_comment' && payload.issue?.pull_request && payload.comment) {
        return {
          provider: 'github',
          eventType: 'comment',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.issue.number,
          commentBody: payload.comment.body,
          commentId: payload.comment.id
        };
      }
      return { provider: 'github', eventType: evt === 'push' ? 'push' : 'unknown', repoFullName: fullName, owner, repo };
    } catch {
      return null;
    }
  }
}
