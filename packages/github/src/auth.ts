import { App } from '@octokit/app';
import { Octokit } from '@octokit/rest';
import { commandExists, runCommand } from '@codepulse-oss/core';

export interface GitHubAuthConfig {
  mode: 'pat' | 'github_app' | 'gh_cli';
  token?: string;
  appId?: string;
  privateKey?: string;
  installationId?: number;
}

/**
 * Resolve GitHub authentication from explicit config, environment variables,
 * or the local `gh` CLI (`gh auth token`) for zero-config Windows desktop usage.
 */
export async function resolveGitHubAuth(
  overrides: Partial<GitHubAuthConfig> = {}
): Promise<GitHubAuthConfig | null> {
  const appId = overrides.appId ?? process.env.GITHUB_APP_ID;
  const privateKey = overrides.privateKey ?? process.env.GITHUB_APP_PRIVATE_KEY;

  if (appId && privateKey) {
    return {
      mode: 'github_app',
      appId,
      privateKey: privateKey.replace(/\\n/g, '\n'),
      installationId: overrides.installationId
    };
  }

  const pat = overrides.token ?? process.env.GITHUB_TOKEN;
  if (pat && pat.trim().length > 0) {
    return { mode: 'pat', token: pat.trim() };
  }

  // Fallback to GitHub CLI (`gh auth token`) on local dev machines
  if (await commandExists('gh')) {
    try {
      const res = await runCommand('gh', ['auth', 'token'], { timeoutMs: 5000 });
      if (res.exitCode === 0 && res.stdout.trim().length > 0) {
        return { mode: 'gh_cli', token: res.stdout.trim() };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Create an authenticated Octokit client for either PAT/gh-CLI or GitHub App installation.
 */
export async function createOctokitClient(auth: GitHubAuthConfig): Promise<Octokit> {
  if (auth.mode === 'github_app' && auth.appId && auth.privateKey && auth.installationId) {
    const app = new App({
      appId: auth.appId,
      privateKey: auth.privateKey
    });
    const instOctokit = await app.getInstallationOctokit(auth.installationId);
    return instOctokit as unknown as Octokit;
  }

  if (!auth.token) {
    throw new Error('No GitHub token or GitHub App installation credentials available.');
  }

  return new Octokit({ auth: auth.token });
}
