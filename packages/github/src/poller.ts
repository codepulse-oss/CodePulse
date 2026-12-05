import { Webhooks } from '@octokit/webhooks';
import type { Octokit } from '@octokit/rest';
import type { CodePulseDatabase } from '@codepulse-oss/core';
import { parsePrCommentCommand, type ParsedPrCommand } from './commands.js';

export interface PrEventTrigger {
  type: 'pull_request' | 'pr_comment' | 'pr_review_comment';
  owner: string;
  repo: string;
  prNumber: number;
  headSha: string;
  baseRef: string;
  headRef: string;
  prTitle?: string;
  installationId?: number;
  command?: ParsedPrCommand;
  commentId?: number;
  commentFile?: string;
  commentLine?: number;
}

export interface PollerStateStore {
  seenHeadShas: Map<string, string>;
  seenCommentIds: Set<number>;
}

/**
 * Windows Zero-Port Poller: periodically inspects open PRs & PR comments on
 * connected public/private repos via PAT or `gh` CLI with zero inbound ports required.
 */
export class GitHubRepoPoller {
  private timer: NodeJS.Timeout | null = null;
  private readonly state: PollerStateStore = {
    seenHeadShas: new Map(),
    seenCommentIds: new Set()
  };

  constructor(
    private readonly octokit: Octokit,
    private readonly db: CodePulseDatabase,
    private readonly onTrigger: (trigger: PrEventTrigger) => Promise<void> | void
  ) {}

  async pollRepoOnce(owner: string, repo: string): Promise<PrEventTrigger[]> {
    const triggers: PrEventTrigger[] = [];
    const { data: prs } = await this.octokit.pulls.list({
      owner,
      repo,
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      per_page: 20
    });

    for (const pr of prs) {
      const prKey = `${owner}/${repo}#${pr.number}`;
      const lastSeenSha = this.state.seenHeadShas.get(prKey) ?? this.db.getSetting<string>(`gh:pr_sha:${prKey}`);

      if (lastSeenSha !== pr.head.sha) {
        this.state.seenHeadShas.set(prKey, pr.head.sha);
        this.db.setSetting(`gh:pr_sha:${prKey}`, pr.head.sha);
        const trig: PrEventTrigger = {
          type: 'pull_request',
          owner,
          repo,
          prNumber: pr.number,
          headSha: pr.head.sha,
          baseRef: pr.base.ref,
          headRef: pr.head.ref,
          prTitle: pr.title
        };
        triggers.push(trig);
        await this.onTrigger(trig);
      }

      const { data: comments } = await this.octokit.issues.listComments({
        owner,
        repo,
        issue_number: pr.number,
        per_page: 30
      });

      for (const comment of comments) {
        if (this.state.seenCommentIds.has(comment.id)) continue;
        const alreadyHandled = this.db.getSetting<boolean>(`gh:comment_handled:${comment.id}`);
        if (alreadyHandled) {
          this.state.seenCommentIds.add(comment.id);
          continue;
        }

        const parsed = parsePrCommentCommand(comment.body ?? '');
        this.state.seenCommentIds.add(comment.id);
        this.db.setSetting(`gh:comment_handled:${comment.id}`, true);

        if (parsed) {
          const trig: PrEventTrigger = {
            type: 'pr_comment',
            owner,
            repo,
            prNumber: pr.number,
            headSha: pr.head.sha,
            baseRef: pr.base.ref,
            headRef: pr.head.ref,
            command: parsed,
            commentId: comment.id
          };
          triggers.push(trig);
          await this.onTrigger(trig);
        }
      }
    }

    return triggers;
  }

  startPolling(repos: Array<{ owner: string; repo: string }>, intervalSeconds = 60): void {
    this.stop();
    if (intervalSeconds <= 0 || repos.length === 0) return;

    const tick = async () => {
      for (const r of repos) {
        try {
          await this.pollRepoOnce(r.owner, r.repo);
        } catch {
          // Continue polling other repos on transient error
        }
      }
    };

    this.timer = setInterval(() => {
      void tick();
    }, intervalSeconds * 1000);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

/**
 * Create a GitHub Webhook verifier + router for server/tunnel deployments,
 * supporting `pull_request`, `issue_comment`, and `pull_request_review_comment`.
 */
export function createWebhookRouter(
  secret: string,
  onTrigger: (trigger: PrEventTrigger) => Promise<void> | void
): Webhooks {
  const webhooks = new Webhooks({ secret });

  webhooks.on(['pull_request.opened', 'pull_request.synchronize', 'pull_request.reopened'], async ({ payload }) => {
    const installationId = (payload as { installation?: { id?: number } }).installation?.id;
    await onTrigger({
      type: 'pull_request',
      owner: payload.repository.owner.login,
      repo: payload.repository.name,
      prNumber: payload.pull_request.number,
      headSha: payload.pull_request.head.sha,
      baseRef: payload.pull_request.base.ref,
      headRef: payload.pull_request.head.ref,
      installationId
    });
  });

  webhooks.on('issue_comment.created', async ({ payload }) => {
    if (!payload.issue.pull_request) return;
    const parsed = parsePrCommentCommand(payload.comment.body);
    if (!parsed) return;
    const installationId = (payload as { installation?: { id?: number } }).installation?.id;

    await onTrigger({
      type: 'pr_comment',
      owner: payload.repository.owner.login,
      repo: payload.repository.name,
      prNumber: payload.issue.number,
      headSha: '',
      baseRef: payload.repository.default_branch,
      headRef: '',
      installationId,
      command: parsed,
      commentId: payload.comment.id
    });
  });

  webhooks.on('pull_request_review_comment.created', async ({ payload }) => {
    const parsed = parsePrCommentCommand(payload.comment.body);
    if (!parsed) return;
    const installationId = (payload as { installation?: { id?: number } }).installation?.id;

    await onTrigger({
      type: 'pr_review_comment',
      owner: payload.repository.owner.login,
      repo: payload.repository.name,
      prNumber: payload.pull_request.number,
      headSha: payload.pull_request.head.sha,
      baseRef: payload.pull_request.base.ref,
      headRef: payload.pull_request.head.ref,
      installationId,
      command: parsed,
      commentId: payload.comment.id,
      commentFile: payload.comment.path,
      commentLine: payload.comment.line ?? payload.comment.original_line ?? undefined
    });
  });

  return webhooks;
}
