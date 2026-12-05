# GitHub App (`codepulse[bot]`) Setup & Marketplace Publishing Guide

CodePulse supports **two zero-friction ways** to integrate with public and private GitHub repositories:

1. **1-Click GitHub App Manifest Flow** (for self-hosted servers & bots)
2. **Zero-Port PAT / `gh` CLI Poller** (for local Windows 10/11 desktops behind NAT with no open ports)

---

## Option A: 1-Click Self-Hosted GitHub App Setup

1. Run the CodePulse server or CLI setup helper:
   ```bash
   npx codepulse github-app setup
   ```
   *(Or start `npx codepulse ui` and visit `http://127.0.0.1:4310/api/github/app-manifest` — pass `?org=your-org` to register under a GitHub Organization, or `?webhookUrl=https://your-domain.com/api/webhooks/github` if using a reverse proxy or Cloudflare Tunnel).*

2. Click **Create CodePulse GitHub App**. GitHub automatically pre-fills minimal permissions:
   - `pull_requests: write` (inline suggestions & PR review comments)
   - `checks: write` (CodePulse Review Gate check runs)
   - `contents: read` (diff & AST context)
   - `issues: write` (PR summary comments & slash-command replies)
   - `metadata: read`
   - Events: `pull_request`, `issue_comment`, `pull_request_review_comment`

3. GitHub redirects back to `/api/github/app-callback`, which exchanges the temporary code for `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, and `GITHUB_APP_PRIVATE_KEY` and writes them **strictly into your local `.env` file** (gitignored and masked in UI).

4. Install your newly created GitHub App on your target repositories.

---

## Option B: Publishing the Official `CodePulse` App to GitHub Marketplace

1. Create the public GitHub App under `https://github.com/ymorningstar` using `/api/github/app-manifest` with your production HTTPS webhook URL (`https://<your-host>/api/webhooks/github`).
2. Upload the CodePulse logo (`docs/logo.svg` exported to PNG) and set Homepage URL to `https://github.com/ymorningstar/CodePulse`.
3. Under **App Settings -> Marketplace**, configure the free open-source listing (linking `LICENSE` AGPL-3.0 and `COMMERCIAL-LICENSE.md`), verify publisher domain, and submit for GitHub Marketplace review.
