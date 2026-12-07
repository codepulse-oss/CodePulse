# CodePulse Privacy Policy

_Effective Date: December 6, 2026_ · _Applies to CodePulse `v3.3.0` (Desktop App, Web Cockpit, CLI, MCP Server, Docker Image, VS Code / Open VSX / JetBrains Extensions, and `CodePulsebot`)_

CodePulse (**"CodePulse"**, **"the Software"**, **"we"**, or **"our"**) is architected from the ground up as a **100% local-first, self-hostable developer platform**. Protecting your source code, proprietary intellectual property, API credentials, and audit records is the core engineering principle of CodePulse.

---

## 1. Local-First Principles & Architecture

1. **No Mandatory Cloud Account or CodePulse Backend:**
   CodePulse executes repository indexing (`web-tree-sitter` WASM), static analysis (`.scm` queries, `@ast-grep/napi`, `oxlint`, `155+` secret signatures, Knip dead-code analysis, layer boundary checks, CycloneDX/SPDX SBOM generation, IaC scanning), SQLite persistence, and isolated git worktree auto-fixing **directly on your workstation** or **inside your own self-hosted Docker/server environment**.
2. **Offline-First Static Bundle:**
   The Desktop Application and Web Workbench bundle all fonts (`Cairo`, `Plus Jakarta Sans`, `JetBrains Mono`), UI libraries (`@pierre/diffs`, `@pierre/trees`, `Shiki`, `Monaco Editor`, `Apache ECharts`, `@xyflow/system`, `@xterm/xterm`, `Lucide`, `Mermaid`), and all `36` Tree-sitter `.wasm` language grammars locally — **zero external CDNs or third-party font hosts are contacted**.
3. **Strict Path & Command Guardrails:**
   Workspace filesystem operations validate containment within your selected repository root (`safeResolveInside` / symlink-safe `fs.realpath`), and remote public URL cloning (`parsePublicRepoInput`) enforces strict `https://` protocol checks and blocks arbitrary CLI flags, embedded URL credentials, and path traversal.

---

## 2. Complete Inventory of Data Stored Locally on Your Device

All operational state created by CodePulse stays strictly inside your OS user data directory or the local workspace directory you select:

| Artifact / Store | Typical Location (Windows / macOS / Linux) | Purpose & Contents |
| --- | --- | --- |
| **Main SQLite Database** | `%APPDATA%\CodePulse\codepulse.db` · `~/.codepulse/codepulse.db` · `.codepulse/codepulse.db` | Repositories metadata, scan job history, normalized findings, file SHA caches, AST nodes/edges, Pulse score trends, and output routing preferences. |
| **Encrypted Secret Vault** | `%APPDATA%\CodePulse\secrets.enc.json` (Desktop) or local `.env` (`0600`) | Encrypted AI API keys, GitHub Device Flow / PAT tokens, and GitLab, Bitbucket, Azure DevOps & Gitea/Forgejo tokens. In Desktop builds, encrypted via OS-native Electron `safeStorage` (**Windows DPAPI**, **macOS Keychain**, **Linux Secret Service / libsecret**). Tokens are **never stored in SQLite or `.git/config`**. |
| **Desktop Preferences** | `%APPDATA%\CodePulse\desktop-prefs.json` | Window/Tray behavior (`closeAction`), startup auto-update check preference, and onboarding state. |
| **Managed Shallow Clones** | `%APPDATA%\CodePulse\repos\<owner>\<repo>` · `~/.codepulse/repos/` | Shallow (`--depth 50`) local clones fetched cleanly via HTTPS for repositories imported from GitHub/GitLab/Bitbucket or `+ Git URL` / `codepulse scan <url>`. Credentials are injected transiently per `git` invocation and never saved to disk inside the clone. |
| **Team Suppression Baseline** | `<repo>/.codepulse/baseline.json` & `<repo>/.codepulse/memory.json` | HMAC/SHA-verified team suppressions and false-positive rule patterns committed inside your own repository if you choose to track them. |
| **Exported Reports & SBOMs** | `<repo>/reports/` or user-chosen path | Markdown (`.md`), PDF (via Electron `printToPDF` / browser print), SARIF v2.1.0 (`.sarif`), and SBOM (`.cdx.json` / `.spdx.json`) files exported locally on explicit user request. |

---

## 3. External Network Communications & User-Controlled Data Flows

CodePulse only initiates outbound network requests to external endpoints when you configure an integration or invoke an explicit command:

### A. BYOK AI Providers & Built-In Keyless Mode (Zero CodePulse Relay)
- Supported **15 providers** + named **Multi-Profile Encrypted Vault**: **Pollinations.ai** *(Built-In Free Keyless)*, **Google Gemini**, **OpenAI**, **Anthropic Claude**, **Groq**, **Cerebras**, **DeepSeek**, **Mistral AI**, **xAI**, **Together AI**, **GitHub Models**, **OpenRouter**, **Ollama (`127.0.0.1:11434`)**, **LM Studio (`127.0.0.1:1234`)**, and custom OpenAI-compatible local/enterprise gateways (`llama.cpp :8080`, `Jan.ai :1337`).
- When AI review modes (`debate`, `ultrareview`, `adversarial`, `comprehensive`, AI Auto-Fix, or Chat) are triggered, AST-sliced code hunks and symbol summaries are transmitted **directly** from your device to your chosen AI endpoint using **your own API key** (or directly to `text.pollinations.ai` only after your explicit 1-time privacy acknowledgement). CodePulse maintainers never proxy, intercept, or view your prompts or completions.
- **Zero-Leak Local Privacy Firewall (`Privacy Firewall` · Enabled by Default & Mandatory for `pollinations-free`):** Prior to leaving localhost, `PrivacyFirewall` deterministically scans outgoing code slices and replaces detected API keys, cloud secrets (`155+` patterns + Shannon entropy), JWTs, database connection URIs, private keys, email addresses, and internal RFC1918/private IPs with reversible synthetic placeholders (e.g., `<<CP_SECRET_1>>`). When **`pollinations-free`** is active, `PrivacyFirewall` is locked ON and local OS filesystem paths are additionally anonymized (`<workspace>/...`).
- **Strict Air-Gap Mode (`network.airGapMode`):** When enabled inside **Settings → Engine, Storage & Desktop**, CodePulse deterministically blocks **all** outbound cloud AI, OSV, EPSS, KEV, `deps.dev`, OpenSSF Scorecard, `CVE.org`, Google DoH, RDAP, W3C Nu, and telemetry network calls—permitting strictly loopback/RFC1918 LAN local model servers.

### B. Git Hosting Integrations & Open-Source Contributor Mode
- **GitHub (`Device Flow`, `PAT`, `gh` CLI, or `CodePulsebot`):** Used strictly when reading repositories, fetching Pull Request diffs/comments, posting check runs (`check-runs.ts`), or submitting PR reviews / forks after your explicit action.
- **GitLab & Bitbucket Adapters:** Communicate exclusively with `gitlab.com` (or your configured self-hosted `GITLAB_BASE_URL`) and `api.bitbucket.org` when configured by you.
- **Anonymous Public URL Cloning (`+ Git URL` / `codepulse scan <url>`):** Fetches public Git refs over `https://` directly from GitHub/GitLab/Bitbucket without requiring sign-in.
- **Human-in-the-Loop Guardrails:** Draft PR Feedback (`Copy Markdown` or `Post Review via My GitHub Account`) and **Contribute Fix via PR** (`createFork` → feature branch → `pulls.create`) **never execute automatically**; every PR review comment or upstream Pull Request requires explicit human review and confirmation click.

### C. Zero-Key Public Threat, Supply-Chain & Web Intelligence APIs (`24h` Local SQLite Cached)
- **Dependency & Threat Lookups (`api.osv.dev`, `api.first.org` EPSS, CISA KEV Feed, `cveawg.mitre.org` CVE.org, `api.deps.dev`, `api.scorecard.dev`):** Send **strictly** ecosystem package names/versions, public CVE IDs (e.g., `CVE-2024-3094`), or public GitHub `owner/repo` slugs parsed from manifests—**zero proprietary source code, private file paths, or secrets**. Responses are cached locally in SQLite (`api_cache`) for `24h` and can be halted completely by turning on **Strict Air-Gap Mode**.

### D. Live Web Accessibility, DNS & SEO/GEO Browser Audit (`--live-url`)
- When invoked manually (`codepulse seo-geo --live-url <url>` or **Live Browser Audit** button), your local headless Playwright Chromium browser connects **only** to the exact `http://` or `https://` URL you specify (for example, `http://localhost:3000`). For non-localhost public domains (when **Strict Air-Gap Mode** is off), CodePulse also queries public Google DoH (`dns.google/resolve` for SPF/DMARC/CAA/IPv6), `rdap.org` (domain expiry alerts), and optionally the W3C Nu HTML5 validator (`validator.w3.org/nu/`) if explicitly toggled on by you.

### E. In-App Update Checks
- Desktop auto-update checks query GitHub Releases metadata (`github.com/codepulse-oss/CodePulse/releases`) to compare your installed version cleanly against published installers. Automatic checking and downloading can be disabled in **Settings → Desktop & Startup**.

---

## 4. Anonymous Usage Telemetry & 1-Click Opt-Out (`default: ON`)

To help CodePulse maintainers measure reliability, platform adoption, and crash fingerprints without SaaS accounts, anonymous aggregate telemetry is **enabled by default (`telemetryOptIn: true`)** with a clear **1-click opt-out** during **Guided Onboarding Step 4** and inside **Settings → Data & Advanced**. Whenever **Strict Air-Gap Mode (`network.airGapMode`)** is active, telemetry transmission is also strictly blocked.

When enabled, CodePulse sends only a compact aggregate payload (`<= 8 KB`) validated against an explicit strict schema (`infra/telemetry-worker/`):

- **Included fields (Auditable in [`infra/telemetry-worker/`](./infra/telemetry-worker/) & Settings Preview):**
  - Random anonymous `installId` UUID (stored locally solely to count unique opt-in installations without linking identity)
  - `appVersion` (e.g., `3.1.6`), `osPlatform` (`win32` / `darwin` / `linux`), `uiLanguage` (`en` / `es` / `ar` / `fr`), `uiTheme` (active theme ID), `localAiRuntime` (`ollama` / `lmstudio` / `cloud-byok` / `none`)
  - `aiProvider` name (e.g., `gemini` / `ollama` — never key or prompt), `scanTarget`, `scanMode`, `durationMs`, `tokenSavingsPercent`, `reportFormat`, optional `seoScore` / `geoScore` / `a11yScore` / `vitalsGrade` (NEVER the scanned URL!)
  - Aggregate `findingsCounts` by severity (`critical`, `high`, `medium`, `low`), anonymized dismissed rule IDs (`ruleId` via `finding_dismissed`), 24-hour startup `app_heartbeat`, and zero-path sanitized `crash_report` fingerprints (`errorComponent`, `errorCode`, `errorFingerprint` — stripped of all Windows/Unix user paths, URLs, emails, and secrets)
  - Regardless of opt-in setting, masked local crash diagnostics are written to `~/.codepulse/crash.log` (auto-rotated at 2 MB) for local troubleshooting.
- **Strictly NEVER Collected or Logged:**
  - Zero source code, comments, diffs, AST symbols, or file snippets
  - Zero file paths, repository names, GitHub usernames/orgs, git URLs, or commit messages
  - Zero API keys, PATs, OAuth tokens, environment variables, or passwords
  - Zero IP addresses retained in storage (PostHog capture explicitly sets `$ip: null` inside [`infra/telemetry-worker/src/index.ts`](./infra/telemetry-worker/src/index.ts))
- **Inspect & Opt Out Anytime:** Click **Preview Exact Telemetry Payload** in **Settings → Privacy & Telemetry** before opting in, and toggle off at any time with immediate effect.

---

## 5. Data Retention, Deletion Rights & User Controls (GDPR / CCPA Alignment)

Because CodePulse stores data **exclusively under your control** rather than on central vendor servers, you exercise direct ownership over retention and deletion:

1. **In-App Purges:**
   - Remove individual repositories or clear completed/queued scan history directly inside the Cockpit UI (`Repositories` & `Parallel Queue` → Clear).
   - Remove ignored patterns or stored secrets via **Settings** or clear local `.env` / `secrets.enc.json` files at any time.
2. **Complete Windows Uninstaller Data Choice (`nsDialogs` Checkbox):**
   - Running the Windows Desktop Uninstaller presents an interactive **Local User Data** step (checkbox **unchecked by default** for safety) allowing you to either preserve your configuration across upgrades or permanently wipe all local SQLite databases, encrypted credential vaults, shallow clone caches, saved reports, and settings inside `%APPDATA%\CodePulse` and `%USERPROFILE%\.codepulse`.
3. **macOS / Linux / CLI Removal:**
   - Delete `~/.codepulse` and your OS application support folder (`~/Library/Application Support/CodePulse` on macOS; `~/.config/CodePulse` on Linux) to remove 100% of local artifacts.

---

## 6. Security Reporting & Privacy Contact

If you discover a security vulnerability, privacy edge case, or potential secret leak, please follow responsible disclosure guidelines in [`SECURITY.md`](./SECURITY.md) or open an issue at [github.com/codepulse-oss/CodePulse/issues](https://github.com/codepulse-oss/CodePulse/issues).
