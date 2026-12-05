# CodePulse Privacy Policy

_Effective Date: December 5, 2026_

CodePulse ("we", "our", or "the Software") is built as a **local-first, self-hostable developer tool**. Protecting your source code, intellectual property, and credentials is the core design principle of CodePulse.

## 1. Your Source Code & Credentials Never Touch Our Servers
- **Local Execution:** Tree-sitter AST indexing, SAST analysis, SEO & GEO auditing, SQLite storage, and git worktree isolation execute locally on your workstation or your own self-hosted server/Docker container.
- **BYOK (Bring Your Own Key):** When you configure an AI provider API key (`Gemini`, `OpenAI`, `Anthropic`, `OpenRouter`, `Ollama`, or custom endpoint), CodePulse sends requests **directly** from your machine/container to your chosen AI provider endpoint. We never proxy, inspect, log, or store your API keys or prompts.
- **Encrypted Local Storage:** In the Desktop App (Windows, macOS, and Linux), secrets are encrypted locally using OS-backed Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) and/or stored in your local `.env` file with strict `0600` permissions. GitHub OAuth Device Flow (`CodePulsebot`) tokens stay exclusively on your device.
- **External Vulnerability Lookups (Optional/Disableable):** Zero-token dependency CVE checks query `api.osv.dev` with dependency package names and version numbers only (never source code). You can disable OSV scanning anytime in Settings.

## 2. Optional Opt-In Telemetry (Disabled by Default)
By default, CodePulse sends **zero** telemetry (`telemetryOptIn = false`). You may voluntarily opt in during onboarding or under **Settings → Privacy & Telemetry**.

If — and only if — you opt in, CodePulse sends strictly aggregate, anonymized product statistics containing:
- Random installation UUID (to count unique active installations without tracking identity)
- App version, OS platform (`win32`/`linux`/`darwin`), UI language, and configured AI provider name (never the key)
- Scan target (`pr`/`main_full`/`local_uncommitted`), scan mode (`debate`/`seo-geo`/etc.), duration, token savings %, and aggregate counts by severity/category
- Anonymized dismissed SAST rule IDs (to improve false-positive accuracy) and generic error codes

**What we NEVER collect under any circumstances:**
- Zero source code, diffs, comments, or file contents
- Zero file paths, repository names, GitHub owners, or git URLs
- Zero API keys, tokens, passwords, or environment variables
- Zero email addresses, usernames, or IP logs retained beyond transport headers

You can preview the exact JSON payload in **Settings → Privacy & Telemetry** and opt out at any time with immediate effect.

## 3. GitHub App (`CodePulsebot`) Data Handling
When installed on repositories, `CodePulsebot` reads pull request metadata, diffs, and PR comments solely to post requested reviews, check run annotations, and automated documentation replies.

## 4. Contact
Privacy questions or data inquiries: open an issue at https://github.com/ymorningstar/CodePulse/issues or review [`SECURITY.md`](./SECURITY.md).
