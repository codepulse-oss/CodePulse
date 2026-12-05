# GitHub App (`codepulsebot`) & Device Flow Setup Guide

CodePulse connects to **public and private** GitHub repositories with zero manual token headaches using any of three methods:

1. **1-Click GitHub Device Flow OAuth (Recommended for Desktop & Local Windows):**
   - Click **Sign in with GitHub (1-Click)** inside the CodePulse Desktop App or Onboarding Wizard.
   - CodePulse uses the official public `CodePulsebot` App (`Client ID: Iv23liO2ym8AEequZMcc`, with zero embedded secrets or `.pem` keys), displays an 8-character code, opens `https://github.com/login/device`, and stores your `ghu_` token locally (encrypted via Electron `safeStorage` / local `.env`).
   - Install the official GitHub App on any org/repository at [**https://github.com/apps/codepulsebot**](https://github.com/apps/codepulsebot).
   - Zero-Port Polling (`CODEPULSE_GITHUB_POLL_SECONDS=60`) watches open PRs & PR comments automatically and posts inline suggestions back to GitHub.

2. **Local `gh` CLI / Personal Access Token (PAT):**
   - If `gh auth login` is already active on Windows/Linux, CodePulse detects `gh auth token` automatically, or you can paste a fine-grained PAT inside the **AI & GitHub Key Vault** panel.

3. **Self-Hosted `[bot]` GitHub App Manifest (For Servers & Reverse Proxies):**
   - Run `npx codepulse github-app setup` or visit `http://127.0.0.1:4310/api/github/app-manifest` (`?org=your-org`, `?webhookUrl=https://your-domain.com/api/webhooks/github`).
   - GitHub creates the App with minimal scopes (`pull_requests: write`, `checks: write`, `contents: read`, `issues: write`, `metadata: read`) and webhook events (`pull_request`, `issue_comment`, `pull_request_review_comment`).
   - The callback `/api/github/app-callback` persists `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, and `GITHUB_APP_PRIVATE_KEY` locally into `.env` only.
