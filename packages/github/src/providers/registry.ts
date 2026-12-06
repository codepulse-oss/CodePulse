import { AzureDevOpsForgeProvider } from './azure-devops.js';
import { BitbucketForgeProvider } from './bitbucket.js';
import { GiteaForgejoProvider } from './gitea-forgejo.js';
import { GitHubForgeProvider } from './github-adapter.js';
import { GitLabForgeProvider } from './gitlab.js';
import {
  assertSafeForgeBaseUrl,
  type ForgeAutoFixRequest,
  type ForgeGateStatus,
  type ForgeIdentity,
  type ForgeInlineFinding,
  type ForgePrSummary,
  type ForgePullRequestDiff,
  type ForgeRepoRef,
  type ForgeRepoSummary,
  type ForgeSetupGuide,
  type ForgeWebhookEvent,
  type GitForgeConfig,
  type GitForgeId,
  type GitForgeProvider
} from './types.js';

export class GenericGitForgeProvider implements GitForgeProvider {
  readonly id = 'generic-git' as const;
  readonly displayName = 'Generic Private HTTPS / Local Git';

  async verifyConnection(cfg: GitForgeConfig): Promise<ForgeIdentity> {
    const safeUrl = cfg.baseUrl
      ? assertSafeForgeBaseUrl(cfg.baseUrl, {
          allowInsecureLanHttp: cfg.allowInsecureLanHttp,
          allowedInsecureHosts: cfg.allowedInsecureHosts
        })
      : 'local://git';
    return { provider: 'generic-git', handle: cfg.username || 'git-operator', instanceUrl: safeUrl };
  }

  async listRepositories(): Promise<ForgeRepoSummary[]> {
    return [];
  }

  async listOpenPullRequests(): Promise<ForgePrSummary[]> {
    return [];
  }

  async getPullRequestDiff(_cfg: GitForgeConfig, _repoRef: ForgeRepoRef, prId: number): Promise<ForgePullRequestDiff> {
    return { prId, title: `PR #${prId}`, headSha: '', baseSha: '', unifiedDiff: '', files: [] };
  }

  async postInlineReviewComments(
    _cfg: GitForgeConfig,
    _repoRef: ForgeRepoRef,
    _prId: number,
    _findings: ForgeInlineFinding[],
    _summaryMarkdown: string
  ): Promise<{ postedCount: number; summaryId?: string | number }> {
    return { postedCount: 0 };
  }

  async updateCommitStatus(
    _cfg: GitForgeConfig,
    _repoRef: ForgeRepoRef,
    _sha: string,
    _gateResult: ForgeGateStatus
  ): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  async createAutoFixPullRequest(
    _cfg: GitForgeConfig,
    _repoRef: ForgeRepoRef,
    fix: ForgeAutoFixRequest
  ): Promise<{ prNumber: number; webUrl: string; branchName: string }> {
    return { prNumber: 0, webUrl: '', branchName: fix.sourceBranch };
  }

  verifyWebhookSignature(): boolean {
    return false;
  }

  parseWebhookEvent(): ForgeWebhookEvent | null {
    return null;
  }
}

const PROVIDERS: Record<GitForgeId, GitForgeProvider> = {
  github: new GitHubForgeProvider(),
  gitlab: new GitLabForgeProvider(),
  bitbucket: new BitbucketForgeProvider(),
  'azure-devops': new AzureDevOpsForgeProvider(),
  gitea: new GiteaForgejoProvider(),
  'generic-git': new GenericGitForgeProvider()
};

export function getForgeProvider(id: GitForgeId): GitForgeProvider {
  return PROVIDERS[id] ?? PROVIDERS.github;
}

export function listSupportedForges(): Array<{ id: GitForgeId; displayName: string }> {
  return Object.values(PROVIDERS).map((p) => ({ id: p.id, displayName: p.displayName }));
}

export const FORGE_SETUP_GUIDES: Record<GitForgeId, ForgeSetupGuide> = {
  github: {
    provider: 'github',
    displayName: 'GitHub (Cloud & Enterprise Server)',
    requiredScopes: ['repo', 'read:org', 'checks:write'],
    tokenUrlHint: 'https://github.com/settings/tokens/new',
    botNotes: 'Use 1-click Device Flow or GitHub App Manifest (CodePulsebot). Supports Check Runs, inline PR reviews, & Fork PRs.'
  },
  gitlab: {
    provider: 'gitlab',
    displayName: 'GitLab (Cloud & Self-Hosted)',
    requiredScopes: ['api', 'read_repository', 'write_repository'],
    tokenUrlHint: 'https://gitlab.com/-/user_settings/personal_access_tokens',
    botNotes: 'Create a Project Bot Token or Personal Access Token with `api` scope to post MR Discussions & Commit Status gates.'
  },
  bitbucket: {
    provider: 'bitbucket',
    displayName: 'Bitbucket (Cloud & Data Center)',
    requiredScopes: ['repository:read', 'pullrequest:write'],
    tokenUrlHint: 'https://bitbucket.org/account/settings/app-passwords/',
    botNotes: 'Enter App Password + Atlassian Username for Cloud, or HTTP Access Token + Server Base URL for Data Center.'
  },
  'azure-devops': {
    provider: 'azure-devops',
    displayName: 'Azure DevOps (Cloud & Server)',
    requiredScopes: ['Code (Read & Write)', 'Pull Request Threads (Read & Write)', 'Status (Write)'],
    tokenUrlHint: 'https://dev.azure.com/{org}/_usersSettings/tokens',
    botNotes: 'Connect with Organization URL (https://dev.azure.com/org) & PAT to review PR Threads & update PR Policy Status.'
  },
  gitea: {
    provider: 'gitea',
    displayName: 'Gitea / Forgejo / Codeberg',
    requiredScopes: ['repo', 'write:issue', 'write:repository'],
    tokenUrlHint: 'https://codeberg.org/user/settings/applications',
    botNotes: 'Works seamlessly with Codeberg.org or self-hosted Gitea/Forgejo URLs (posts PR reviews & commit status).'
  },
  'generic-git': {
    provider: 'generic-git',
    displayName: 'Generic Private HTTPS / Local Git',
    requiredScopes: ['HTTPS Clone / Local Working Tree'],
    tokenUrlHint: 'Local workspace or private HTTPS git remote',
    botNotes: 'Audits commits, diffs, branches & tests completely offline with zero upstream API requirements.'
  }
};
