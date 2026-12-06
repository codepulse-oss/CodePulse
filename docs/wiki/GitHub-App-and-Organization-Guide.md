# GitHub App & Organization Migration Guide

## 1. Connecting GitHub Repositories (`CodePulsebot`)
CodePulse supports four authentication modes seamlessly inside **Settings → GitHub & Scan Policies**:
1. **1-Click GitHub Device Flow (`CodePulsebot`):** Authorizes cleanly via `github.com/login/device` with zero exposed client secrets or open inbound ports.
2. **Personal Access Token (PAT):** Stored locally using Windows DPAPI (`safeStorage`) or `0600` `.env`.
3. **Local `gh` CLI (`gh auth login`):** Automatically reused when present on your workstation.
4. **Self-Hosted GitHub App Manifest:** Run `npx codepulse github-app setup` for dedicated organization servers.

> If `Load GitHub Repos` returns `0` repositories after Device Flow login, click **Install CodePulsebot on Your Repos** (`https://github.com/apps/codepulsebot/installations/new`) to grant access to the desired public or private repositories.

## 2. Transferring `CodePulse` to a Dedicated GitHub Organization
Transferring the repository from a personal namespace (`codepulse-oss/CodePulse`) into a dedicated Organization (e.g. `codepulse-dev/CodePulse`) automatically redirects Git URLs, stars, issues, pull requests, and release links on GitHub.

After transferring, update any explicit references (`codepulse-oss/CodePulse` → `neworg/CodePulse` in `electron-builder.yml`, `server.json`, packaging manifests, and workflow badges).
