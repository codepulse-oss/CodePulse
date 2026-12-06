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

function resolveGiteaBase(cfg: GitForgeConfig): string {
  const raw = cfg.baseUrl?.trim() || process.env.GITEA_BASE_URL || 'https://codeberg.org';
  return assertSafeForgeBaseUrl(raw, {
    allowInsecureLanHttp: cfg.allowInsecureLanHttp,
    allowedInsecureHosts: cfg.allowedInsecureHosts
  });
}

function giteaHeaders(token: string): Record<string, string> {
  return {
    Authorization: `token ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
}

export class GiteaForgejoProvider implements GitForgeProvider {
  readonly id = 'gitea' as const;
  readonly displayName = 'Gitea / Forgejo / Codeberg';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveGiteaBase(cfg);
    const res = await fetchImpl(`${base}/api/v1/user`, {
      headers: giteaHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Gitea/Forgejo auth HTTP ${res.status}`);
    const u = (await res.json()) as { login?: string; username?: string; full_name?: string };
    return {
      provider: 'gitea',
      handle: u.login || u.username || 'gitea-user',
      displayName: u.full_name,
      instanceUrl: base
    };
  }

  async listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveGiteaBase(cfg);
    const res = await fetchImpl(`${base}/api/v1/user/repos?limit=30`, {
      headers: giteaHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Gitea repos HTTP ${res.status}`);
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
      provider: 'gitea',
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
    const base = resolveGiteaBase(cfg);
    const res = await fetchImpl(
      `${base}/api/v1/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls?state=open&limit=25`,
      { headers: giteaHeaders(cfg.token), signal: AbortSignal.timeout(12_000) }
    );
    if (!res.ok) throw new Error(`Gitea PRs HTTP ${res.status}`);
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
    const base = resolveGiteaBase(cfg);
    const res = await fetchImpl(
      `${base}/api/v1/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls/${prId}.diff`,
      { headers: { Authorization: `token ${cfg.token}` }, signal: AbortSignal.timeout(15_000) }
    );
    if (!res.ok) throw new Error(`Gitea PR diff HTTP ${res.status}`);
    const unifiedDiff = await res.text();
    return {
      prId,
      title: `PR #${prId}`,
      headSha: '',
      baseSha: '',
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
    const base = resolveGiteaBase(cfg);
    const reviewUrl = `${base}/api/v1/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/pulls/${prId}/reviews`;
    const comments = findings.slice(0, 15).map((f) => ({
      path: f.file,
      new_position: Math.max(1, f.line),
      body: sanitizeForgeCommentMarkdown(
        `**[CodePulse · ${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.recommendation ? `\n\n**Fix:** ${f.recommendation}` : ''}`
      )
    }));

    const res = await fetchImpl(reviewUrl, {
      method: 'POST',
      headers: giteaHeaders(cfg.token),
      body: JSON.stringify({
        body: sanitizeForgeCommentMarkdown(summaryMarkdown),
        event: findings.some((f) => f.severity === 'critical' || f.severity === 'high') ? 'REQUEST_CHANGES' : 'COMMENT',
        comments
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Gitea PR review HTTP ${res.status}`);
    const out = (await res.json()) as { id?: number };
    return { postedCount: comments.length, summaryId: out.id };
  }

  async updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveGiteaBase(cfg);
    const res = await fetchImpl(
      `${base}/api/v1/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/statuses/${encodeURIComponent(sha)}`,
      {
        method: 'POST',
        headers: giteaHeaders(cfg.token),
        body: JSON.stringify({
          state: gateResult.state,
          context: gateResult.context || 'CodePulse',
          description: gateResult.description.slice(0, 140),
          ...(gateResult.targetUrl ? { target_url: gateResult.targetUrl } : {})
        }),
        signal: AbortSignal.timeout(12_000)
      }
    );
    if (!res.ok) throw new Error(`Gitea status HTTP ${res.status}`);
    return { ok: true, statusUrl: gateResult.targetUrl };
  }

  async createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveGiteaBase(cfg);
    const repoPath = `${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}`;

    await fetchImpl(`${base}/api/v1/repos/${repoPath}/branches`, {
      method: 'POST',
      headers: giteaHeaders(cfg.token),
      body: JSON.stringify({ new_branch_name: fix.sourceBranch, old_branch_name: fix.targetBranch }),
      signal: AbortSignal.timeout(12_000)
    });

    const contentUrl = `${base}/api/v1/repos/${repoPath}/contents/${fix.filePath.replace(/^\/+/, '')}`;
    const existingRes = await fetchImpl(`${contentUrl}?ref=${encodeURIComponent(fix.sourceBranch)}`, {
      headers: giteaHeaders(cfg.token),
      signal: AbortSignal.timeout(12_000)
    });
    const existingSha = existingRes.ok ? ((await existingRes.json()) as { sha?: string }).sha : undefined;
    const method = existingSha ? 'PUT' : 'POST';
    const commitRes = await fetchImpl(contentUrl, {
      method,
      headers: giteaHeaders(cfg.token),
      body: JSON.stringify({
        branch: fix.sourceBranch,
        message: fix.commitMessage,
        content: Buffer.from(fix.updatedContent, 'utf8').toString('base64'),
        ...(existingSha ? { sha: existingSha } : {})
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!commitRes.ok) throw new Error(`Gitea file update HTTP ${commitRes.status}`);

    const prRes = await fetchImpl(`${base}/api/v1/repos/${repoPath}/pulls`, {
      method: 'POST',
      headers: giteaHeaders(cfg.token),
      body: JSON.stringify({
        head: fix.sourceBranch,
        base: fix.targetBranch,
        title: fix.title,
        body: sanitizeForgeCommentMarkdown(fix.description)
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!prRes.ok) throw new Error(`Gitea create PR HTTP ${prRes.status}`);
    const pr = (await prRes.json()) as { number: number; html_url: string };
    return { prNumber: pr.number, webUrl: pr.html_url, branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string): boolean {
    const sig =
      readHeaderCaseInsensitive(headers, 'x-forgejo-signature') ??
      readHeaderCaseInsensitive(headers, 'x-gitea-signature') ??
      readHeaderCaseInsensitive(headers, 'x-hub-signature-256');
    return verifyHmacSha256Signature(rawBody, secret, sig);
  }

  parseWebhookEvent(headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null {
    try {
      const evt =
        readHeaderCaseInsensitive(headers, 'x-forgejo-event') ??
        readHeaderCaseInsensitive(headers, 'x-gitea-event') ??
        '';
      const payload = JSON.parse(rawBody) as {
        repository?: { full_name?: string; name?: string; owner?: { login?: string } };
        pull_request?: { number?: number; head?: { ref?: string; sha?: string }; base?: { ref?: string } };
        comment?: { id?: number; body?: string };
      };
      const fullName = payload.repository?.full_name ?? '';
      const owner = payload.repository?.owner?.login ?? fullName.split('/')[0] ?? '';
      const repo = payload.repository?.name ?? fullName.split('/')[1] ?? '';
      if (evt.includes('pull_request') || payload.pull_request) {
        return {
          provider: 'gitea',
          eventType: payload.comment ? 'comment' : 'pull_request',
          repoFullName: fullName,
          owner,
          repo,
          prNumber: payload.pull_request?.number,
          headSha: payload.pull_request?.head?.sha,
          headRef: payload.pull_request?.head?.ref,
          baseRef: payload.pull_request?.base?.ref,
          commentBody: payload.comment?.body,
          commentId: payload.comment?.id
        };
      }
      return {
        provider: 'gitea',
        eventType: evt === 'push' ? 'push' : 'unknown',
        repoFullName: fullName,
        owner,
        repo
      };
    } catch {
      return null;
    }
  }
}
