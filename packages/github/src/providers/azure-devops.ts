import crypto from 'node:crypto';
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

function resolveAzureOrgUrl(cfg: GitForgeConfig): string {
  const raw = cfg.baseUrl?.trim() || cfg.organization?.trim() || process.env.AZURE_ORG_URL || '';
  if (!raw) throw new Error('Azure DevOps baseUrl or organization URL (e.g. https://dev.azure.com/org) is required.');
  if (/^https?:\/\//i.test(raw)) {
    return assertSafeForgeBaseUrl(raw, {
      allowInsecureLanHttp: cfg.allowInsecureLanHttp,
      allowedInsecureHosts: cfg.allowedInsecureHosts
    });
  }
  return `https://dev.azure.com/${encodeURIComponent(raw)}`;
}

function buildAzureAuthHeader(token: string): string {
  return `Basic ${Buffer.from(`:${token}`, 'utf8').toString('base64')}`;
}

function resolveProject(cfg: GitForgeConfig, repoRef: ForgeRepoRef): string {
  return repoRef.project || cfg.project || repoRef.owner || '';
}

export class AzureDevOpsForgeProvider implements GitForgeProvider {
  readonly id = 'azure-devops' as const;
  readonly displayName = 'Azure DevOps (Cloud & Server)';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const res = await fetchImpl(`${base}/_apis/projects?api-version=7.1&$top=20`, {
      headers: { Authorization: buildAzureAuthHeader(cfg.token) },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Azure DevOps auth HTTP ${res.status}`);
    const data = (await res.json()) as { value?: Array<{ name?: string }> };
    return {
      provider: 'azure-devops',
      handle: cfg.username || 'azure-devops-pat',
      instanceUrl: base,
      organizations: (data.value ?? []).map((p) => p.name || '').filter(Boolean)
    };
  }

  async listRepositories(cfg: GitForgeConfig): Promise<ForgeRepoSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const projPrefix = cfg.project ? `/${encodeURIComponent(cfg.project)}` : '';
    const res = await fetchImpl(`${base}${projPrefix}/_apis/git/repositories?api-version=7.1`, {
      headers: { Authorization: buildAzureAuthHeader(cfg.token) },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Azure DevOps repos HTTP ${res.status}`);
    const data = (await res.json()) as {
      value?: Array<{
        id: string;
        name: string;
        webUrl?: string;
        remoteUrl?: string;
        defaultBranch?: string;
        project?: { name?: string };
      }>;
    };
    return (data.value ?? []).map((r) => {
      const proj = r.project?.name || cfg.project || 'Default';
      return {
        provider: 'azure-devops',
        id: r.id,
        owner: proj,
        repo: r.name,
        fullName: `${proj}/${r.name}`,
        webUrl: r.webUrl ?? `${base}/${proj}/_git/${r.name}`,
        cloneUrl: r.remoteUrl ?? `${base}/${proj}/_git/${r.name}`,
        defaultBranch: (r.defaultBranch ?? 'refs/heads/main').replace(/^refs\/heads\//, ''),
        isPrivate: true
      };
    });
  }

  async listOpenPullRequests(cfg: GitForgeConfig, repoRef: ForgeRepoRef): Promise<ForgePrSummary[]> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const proj = encodeURIComponent(resolveProject(cfg, repoRef));
    const repo = encodeURIComponent(repoRef.repo);
    const res = await fetchImpl(`${base}/${proj}/_apis/git/repositories/${repo}/pullrequests?searchCriteria.status=active&api-version=7.1`, {
      headers: { Authorization: buildAzureAuthHeader(cfg.token) },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Azure DevOps PRs HTTP ${res.status}`);
    const data = (await res.json()) as {
      value?: Array<{
        pullRequestId: number;
        title: string;
        sourceRefName?: string;
        targetRefName?: string;
        lastMergeSourceCommit?: { commitId?: string };
        lastMergeTargetCommit?: { commitId?: string };
        url?: string;
        status?: string;
        createdBy?: { displayName?: string };
      }>;
    };
    return (data.value ?? []).map((pr) => ({
      id: pr.pullRequestId,
      title: pr.title,
      sourceBranch: (pr.sourceRefName ?? '').replace(/^refs\/heads\//, ''),
      targetBranch: (pr.targetRefName ?? 'main').replace(/^refs\/heads\//, ''),
      headSha: pr.lastMergeSourceCommit?.commitId,
      baseSha: pr.lastMergeTargetCommit?.commitId,
      webUrl: pr.url ?? `${base}/${proj}/_git/${repo}/pullrequest/${pr.pullRequestId}`,
      state: pr.status ?? 'active',
      author: pr.createdBy?.displayName
    }));
  }

  async getPullRequestDiff(cfg: GitForgeConfig, repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const proj = encodeURIComponent(resolveProject(cfg, repoRef));
    const repo = encodeURIComponent(repoRef.repo);
    const res = await fetchImpl(`${base}/${proj}/_apis/git/repositories/${repo}/pullRequests/${prId}/iterations?api-version=7.1`, {
      headers: { Authorization: buildAzureAuthHeader(cfg.token) },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`Azure DevOps iterations HTTP ${res.status}`);
    const data = (await res.json()) as {
      value?: Array<{ id: number; sourceRefCommit?: { commitId?: string }; targetRefCommit?: { commitId?: string } }>;
    };
    const latest = (data.value ?? []).slice(-1)[0];
    let files: ForgePullRequestDiff['files'] = [];
    if (latest) {
      const chRes = await fetchImpl(
        `${base}/${proj}/_apis/git/repositories/${repo}/pullRequests/${prId}/iterations/${latest.id}/changes?api-version=7.1`,
        { headers: { Authorization: buildAzureAuthHeader(cfg.token) }, signal: AbortSignal.timeout(15_000) }
      );
      if (chRes.ok) {
        const ch = (await chRes.json()) as { changeEntries?: Array<{ changeType?: string; item?: { path?: string } }> };
        files = (ch.changeEntries ?? [])
          .filter((e) => e.item?.path)
          .map((e) => ({
            path: String(e.item!.path).replace(/^\/+/, ''),
            status: (e.changeType === 'add' ? 'added' : e.changeType === 'delete' ? 'deleted' : 'modified') as ForgePullRequestDiff['files'][number]['status'],
            patch: ''
          }));
      }
    }
    return {
      prId,
      title: `PR #${prId}`,
      headSha: latest?.sourceRefCommit?.commitId ?? '',
      baseSha: latest?.targetRefCommit?.commitId ?? '',
      unifiedDiff: files.map((f) => `diff --git a/${f.path} b/${f.path}\n--- a/${f.path}\n+++ b/${f.path}`).join('\n'),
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
    const base = resolveAzureOrgUrl(cfg);
    const proj = encodeURIComponent(resolveProject(cfg, repoRef));
    const repo = encodeURIComponent(repoRef.repo);
    const endpoint = `${base}/${proj}/_apis/git/repositories/${repo}/pullRequests/${prId}/threads?api-version=7.1`;

    let postedCount = 0;
    for (const f of findings.slice(0, 15)) {
      const content = sanitizeForgeCommentMarkdown(
        `**[CodePulse · ${f.severity.toUpperCase()}] ${f.title}**\n\n${f.body}${f.recommendation ? `\n\n**Fix:** ${f.recommendation}` : ''}`
      );
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { Authorization: buildAzureAuthHeader(cfg.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comments: [{ parentCommentId: 0, content, commentType: 1 }],
          status: 1,
          threadContext: {
            filePath: f.file.startsWith('/') ? f.file : `/${f.file}`,
            rightFileStart: { line: Math.max(1, f.line), offset: 1 },
            rightFileEnd: { line: Math.max(1, f.line), offset: 1 }
          }
        }),
        signal: AbortSignal.timeout(12_000)
      });
      if (res.ok) postedCount++;
    }

    const sumRes = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Authorization: buildAzureAuthHeader(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        comments: [{ parentCommentId: 0, content: sanitizeForgeCommentMarkdown(summaryMarkdown), commentType: 1 }],
        status: 1
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!sumRes.ok) throw new Error(`Azure DevOps summary thread HTTP ${sumRes.status}`);
    const sumJson = (await sumRes.json()) as { id?: number };
    return { postedCount, summaryId: sumJson.id };
  }

  async updateCommitStatus(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    sha: string,
    gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean; statusUrl?: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const proj = encodeURIComponent(resolveProject(cfg, repoRef));
    const repo = encodeURIComponent(repoRef.repo);
    const state = gateResult.state === 'success' ? 'succeeded' : gateResult.state === 'pending' ? 'pending' : 'failed';
    const res = await fetchImpl(`${base}/${proj}/_apis/git/repositories/${repo}/commits/${encodeURIComponent(sha)}/statuses?api-version=7.1`, {
      method: 'POST',
      headers: { Authorization: buildAzureAuthHeader(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state,
        description: gateResult.description.slice(0, 140),
        context: { name: gateResult.context || 'CodePulse', genre: 'CodePulse-Security' },
        ...(gateResult.targetUrl ? { targetUrl: gateResult.targetUrl } : {})
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) throw new Error(`Azure DevOps status HTTP ${res.status}`);
    return { ok: true, statusUrl: gateResult.targetUrl };
  }

  async createAutoFixPullRequest(
    cfg: GitForgeConfig,
    repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
    const base = resolveAzureOrgUrl(cfg);
    const proj = encodeURIComponent(resolveProject(cfg, repoRef));
    const repo = encodeURIComponent(repoRef.repo);

    // Fetch target branch objectId cleanly before pushing commit + creating PR
    const refRes = await fetchImpl(
      `${base}/${proj}/_apis/git/repositories/${repo}/refs?filter=${encodeURIComponent(`heads/${fix.targetBranch}`)}&api-version=7.1`,
      { headers: { Authorization: buildAzureAuthHeader(cfg.token) }, signal: AbortSignal.timeout(12_000) }
    );
    if (!refRes.ok) throw new Error(`Azure DevOps refs HTTP ${refRes.status}`);
    const refJson = (await refRes.json()) as { value?: Array<{ objectId?: string }> };
    const oldObjectId = refJson.value?.[0]?.objectId ?? '0000000000000000000000000000000000000000';

    const pushRes = await fetchImpl(`${base}/${proj}/_apis/git/repositories/${repo}/pushes?api-version=7.1`, {
      method: 'POST',
      headers: { Authorization: buildAzureAuthHeader(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refUpdates: [{ name: `refs/heads/${fix.sourceBranch}`, oldObjectId }],
        commits: [
          {
            comment: fix.commitMessage,
            changes: [
              {
                changeType: 'edit',
                item: { path: fix.filePath.startsWith('/') ? fix.filePath : `/${fix.filePath}` },
                newContent: { content: fix.updatedContent, contentType: 'rawtext' }
              }
            ]
          }
        ]
      }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!pushRes.ok) throw new Error(`Azure DevOps push HTTP ${pushRes.status}`);

    const prRes = await fetchImpl(`${base}/${proj}/_apis/git/repositories/${repo}/pullrequests?api-version=7.1`, {
      method: 'POST',
      headers: { Authorization: buildAzureAuthHeader(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceRefName: `refs/heads/${fix.sourceBranch}`,
        targetRefName: `refs/heads/${fix.targetBranch}`,
        title: fix.title,
        description: sanitizeForgeCommentMarkdown(fix.description)
      }),
      signal: AbortSignal.timeout(12_000)
    });
    if (!prRes.ok) throw new Error(`Azure DevOps create PR HTTP ${prRes.status}`);
    const pr = (await prRes.json()) as { pullRequestId: number; url?: string };
    return { prNumber: pr.pullRequestId, webUrl: pr.url ?? '', branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string): boolean {
    const hmacSig = readHeaderCaseInsensitive(headers, 'x-ado-signature') ?? readHeaderCaseInsensitive(headers, 'x-hub-signature-256');
    if (hmacSig) return verifyHmacSha256Signature(rawBody, secret, hmacSig, 'sha256=');
    const sharedSecret = readHeaderCaseInsensitive(headers, 'x-webhook-token') ?? readHeaderCaseInsensitive(headers, 'authorization')?.replace(/^Bearer\s+/i, '');
    if (!secret || !sharedSecret) return false;
    const a = Buffer.from(sharedSecret.trim(), 'utf8');
    const b = Buffer.from(secret.trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  parseWebhookEvent(_headers: Record<string, string | string[] | undefined>, rawBody: string): ForgeWebhookEvent | null {
    try {
      const payload = JSON.parse(rawBody) as {
        eventType?: string;
        resource?: {
          pullRequestId?: number;
          sourceRefName?: string;
          targetRefName?: string;
          lastMergeSourceCommit?: { commitId?: string };
          repository?: { name?: string; project?: { name?: string } };
          comment?: { content?: string; id?: number };
        };
      };
      const repo = payload.resource?.repository?.name ?? '';
      const proj = payload.resource?.repository?.project?.name ?? '';
      const fullName = proj ? `${proj}/${repo}` : repo;
      if (payload.eventType?.includes('pullrequest')) {
        return {
          provider: 'azure-devops',
          eventType: payload.eventType.includes('comment') ? 'comment' : 'pull_request',
          repoFullName: fullName,
          owner: proj,
          repo,
          prNumber: payload.resource?.pullRequestId,
          headSha: payload.resource?.lastMergeSourceCommit?.commitId,
          headRef: payload.resource?.sourceRefName?.replace(/^refs\/heads\//, ''),
          baseRef: payload.resource?.targetRefName?.replace(/^refs\/heads\//, ''),
          commentBody: payload.resource?.comment?.content,
          commentId: payload.resource?.comment?.id
        };
      }
      return { provider: 'azure-devops', eventType: 'unknown', repoFullName: fullName, owner: proj, repo };
    } catch {
      return null;
    }
  }
}
