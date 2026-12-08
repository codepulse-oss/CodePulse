# CodePulse Stateless GitHub Bot Broker (`$0` Cloudflare Worker)

Allows any CodePulse Desktop or CLI user signed in via GitHub OAuth Device Flow (`ghu_...`) or PAT to post PR reviews, inline suggestions, Check Runs, and thread replies strictly as **`codepulsebot [bot]`** — **without embedding `GITHUB_APP_PRIVATE_KEY` inside open-source binaries and without sending source code to any server**.

## Security Guarantees

1. **Zero Source Code Access:** Receives only formatted Markdown review comments and Check Run annotations.
2. **Zero Storage:** Stateless Worker with zero D1, KV, R2, or payload logging.
3. **Strict Write Verification (`403`):** Calls `GET /repos/{owner}/{repo}` using the caller's `Bearer` token and enforces `permissions.push || permissions.maintain || permissions.admin` before minting an installation token.
4. **Installation Precondition (`428`):** Returns HTTP `428` with the direct GitHub App installation URL if `codepulsebot` is not yet installed on `owner/repo`.
5. **Token Isolation:** Signs RS256 App JWTs natively via WebCrypto (`crypto.subtle`) and never exposes `ghs_...` installation tokens to clients.

## Deployment (Cloudflare Workers Free Tier)

```bash
cd infra/github-bot-broker
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
npx wrangler deploy
```

Then configure `CODEPULSE_BOT_BROKER_URL` in **Settings → Git & Integrations** (automatically bypassed whenever **Strict Air-Gap Mode** is active).
