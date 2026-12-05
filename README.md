<div align="center">

<h1>CodePulse</h1>

<p><strong>AI Code Intelligence, Security & Visibility Cockpit</strong></p>
<p>Local-first AST Blast-Radius Analysis · Multi-Engine Security &amp; Reliability · Full-Repo Semantic Audit · SEO &amp; GEO AI Visibility · Closed-Loop Verification</p>

<p>
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md">العربية</a> ·
  <a href="./README.fr.md">Français</a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag" alt="Latest Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-emerald.svg" alt="SDK & Skills: MIT" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>Download Desktop App</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>Documentation Wiki</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>GitHub App</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>Privacy Policy</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>Terms of Use</strong></a>
</p>

</div>

---

## Why CodePulse?

Most code review tools stream raw text diffs directly to an LLM—blind to callers, database schemas, cross-file contracts, accessibility, infrastructure policies, and AI search visibility. **CodePulse** combines **Tree-sitter WASM AST Dependency Graphs**, **Deterministic SAST & Extended Analyzers**, **OSV Dependency CVE Scanning**, **Cross-Layer Contract Radar**, **Technical SEO & GEO Auditing**, and **BYOK Two-Persona Adversarial AI Debate** in a calm desktop workbench, CLI, Docker server, and GitHub integration.

- **Local-First & Zero Server Lock-In:** Runs completely on your machine (Windows, macOS, Linux) or self-hosted Docker container with OS-encrypted local key storage (`safeStorage` DPAPI / Keychain / Secret Service).
- **Single-Key BYOK:** Bring one key for **Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenRouter**, **Ollama** (local), or any **OpenAI-compatible** endpoint.
- **95% Token Savings & 100% Benchmark Precision:** Deterministic AST slicing reduces prompt tokens from `4,892` to `258` while achieving `100.0%` precision and `100.0%` recall (`1.00` F1) on [AACR-Bench](benchmarks/run-eval.ts).
- **Safe Opt-In Background Polling:** GitHub Poller (`autoScanOpenPrsOnPoll` defaults **OFF**) notifies you of open PR updates and waits for your **Review Now** click unless you explicitly opt into automatic background PR reviews.

---

## Flagship Modes & Full Spectrum Audit (`comprehensive`)

| Mode | Purpose | AI Tokens | Engines Included |
| --- | --- | --- | --- |
| **`comprehensive`** *(Flagship)* | Complete **Full Spectrum Audit** across code, security, ops & visibility | Adaptive | AST Blast Radius + Built-in SAST + Extended 7-Family Suite + OSV CVEs + Cross-Layer Drift Radar + SEO & GEO + Two-Persona Debate & Adversarial Pressure-Test |
| **`debate`** *(Default PR)* | Balanced precision with false-positive elimination | Medium | AST Blast Radius + SAST + Extended Suite + Finder vs. Skeptic Debate + Position-Drift Validator |
| **`adversarial`** | Deep exploit & concurrency stress-testing | Med–High | Red-team hostile payload, TOCTOU race, fail-open, and financial rounding audit |
| **`security`** | Security, secrets, auth & supply-chain CVE focus | Low–Med | Multi-language SAST + Semgrep/Gitleaks (optional) + OSV CVEs + Env/CI + Cross-Layer Radar |
| **`seo-geo`** | Search Engine & Generative AI Search Optimization audit | 0–Low | Technical SEO (`CP-SEO-*`) + AI crawler / `llms.txt` / JSON-LD (`CP-GEO-*`) + `seoScore` & `geoScore` |
| **`deep`** | Cross-module architectural review | High | Multi-pass cohesive bundle review + Cross-Layer Drift Radar + OSV CVEs |
| **`fast`** | Zero-token pre-commit & CI safety gate | **0** | Incremental Tree-sitter AST + Built-in Multi-Language SAST |
| **`docs`** | Living architectural documentation suite | Low | AST-backed `ARCHITECTURE.md`, `API_CATALOG.md`, `DATABASE_ERD.md`, `RBAC_MATRIX.md` + Mermaid |

---

## Complete Detector Coverage

| Domain | Rule Prefix | What CodePulse Detects |
| --- | --- | --- |
| **Security & Auth** | `CP-SEC`, `CP-SQL`, `CP-XSS`, `CP-AUTH`, `CP-CMD` | Exposed API keys/tokens, template SQLi, PostgREST `.or()` injection, XSS/RCE sinks (`eval`, `dangerouslySetInnerHTML`), fail-open auth & unverified `jwt.decode()`, shell injection |
| **Finance & Concurrency** | `CP-FIN`, `CP-CONC`, `CP-NPE` | Floating-point currency math (`parseFloat` on money), shared mutable async balances/counters, non-null `!` assertions on untrusted payloads |
| **Dependency CVEs** | `OSV-*` | Offline-resilient vulnerability lookups across `package.json`, `requirements.txt`, `Cargo.toml`, and `go.mod` via `osv.dev` |
| **Cross-Layer Drift** | `CP-DRIFT` | SQL/Prisma table column mismatches vs. TypeScript interfaces, unguarded mutating `/admin`/`/billing` routes, broken frontend → backend API route/method calls |
| **Performance & N+1** | `CP-PERF` | `await` DB/HTTP calls inside `.map()`/loops (N+1), unbounded `SELECT *` without `WHERE`/`LIMIT`, React `useEffect` listeners missing cleanup, server `fetch()` without `AbortSignal` timeout |
| **Reliability & Logic** | `CP-REL` | Empty `catch {}` swallowing errors, fail-open `\|\| true` / `?? true` authorization guards, non-constant-time secret comparisons (`===` vs. `timingSafeEqual`) |
| **Accessibility (`a11y`)** | `CP-A11Y` | `<img>` missing `alt`, clickable `<div>`/`<span>` missing keyboard & ARIA semantics, unlabelled form inputs, `<html>` missing `lang` |
| **Environment & CI / Docker** | `CP-ENV`, `CP-IAC` | `NEXT_PUBLIC_*`/`VITE_*` secret prefixes, `CORS *` + `credentials: true`, undocumented `process.env` keys, Dockerfiles running as `root` or `:latest`, `curl \| bash`, GitHub workflows with `write-all` or unsafe script interpolation |
| **SEO & GEO Visibility** | `CP-SEO`, `CP-GEO` | Missing titles/meta/canonical/H1/OG tags, CSR traps, `robots.txt` blocking GPTBot/ClaudeBot/PerplexityBot, missing `llms.txt` & JSON-LD schema |
| **Dead Code & i18n/RTL** | `CP-DEAD`, `CP-I18N` | Broken relative imports, leftover `debugger;`, unreachable statements after `return`/`throw`, physical CSS direction props in RTL stylesheets, missing locale translation keys |

---

## Installation (`v1.3.0`)

### 1. Desktop App (Windows, macOS & Linux)
Download official installers directly from [**GitHub Releases (`v1.3.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v1.3.0):

| Platform | Artifacts | Notes |
| --- | --- | --- |
| **Windows (`x64`)** | `CodePulse-Setup-1.3.0-x64.exe` (NSIS) · `CodePulse-Portable-1.3.0-x64.exe` | Background System Tray, auto-updater (`latest.yml`), clean uninstaller data-retention prompt (`keep` or `erase` `%APPDATA%\CodePulse`). Also via **Scoop** / **WinGet** below. |
| **macOS (`arm64` & `x64`)** | `CodePulse-1.3.0-arm64.dmg` / `.zip` (Apple Silicon) · `CodePulse-1.3.0-x64.dmg` / `.zip` (Intel) | Native Menu/Tray support and GitHub Releases update alerts. See [macOS Troubleshooting](https://github.com/ymorningstar/CodePulse/wiki/Installation-and-Setup#macos-troubleshooting) for first-launch Gatekeeper approval. |
| **Linux (`x64`)** | `CodePulse-1.3.0-x86_64.AppImage` · `CodePulse-1.3.0-amd64.deb` · `CodePulse-1.3.0-x86_64.rpm` · `CodePulse-1.3.0-x64.tar.gz` | Native packages for Ubuntu/Debian/Mint, Fedora/RHEL/openSUSE, Arch, and universal AppImage (`latest-linux.yml`). |

**Windows Package Managers:**
```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

### 2. CLI, MCP Bridge & Docker Server
```bash
# Connect AI Coding Agents (Antigravity, Cursor, Claude Code, Codex, Windsurf, OpenCode, Gemini CLI)
npx codepulse install

# Launch Local Cockpit Workbench
npx codepulse ui

# Run a Full Spectrum Audit or Fast Gate via CLI
npx codepulse review --local --mode comprehensive --save-md
npx codepulse stop-gate --repo .

# Self-Host via Docker (Streamable HTTP /mcp + Cockpit)
docker compose up -d
```

---

## Cockpit UI, Preferences & Multi-Language Support
- **Calm Workspace:** Minimalist header (Command Palette `Ctrl+K`, Version Status, Preferences `Ctrl+,`) paired with a low-contrast status footer (`Pulse`, `AI`, `GitHub`, `Queue`, clickable GitHub `Privacy Policy` & `Terms of Use`).
- **Two-Pane Preferences Window:** Styled toggle controls across **General & Appearance** (`EN` / `ES` / `AR` RTL / `FR`, **Obsidian Dark** / **Midnight Slate** / **Clean Light**, Re-run Guided Onboarding), **Desktop Behavior** (Tray minimize vs. Quit, auto-launch on Windows startup, `1–16` workers), **Updates**, **AI Providers & Cost**, **GitHub & Scan Policies**, **Privacy & Telemetry**, and **About & Legal**.
- **Offline Bundled Fonts:** Includes **`Cairo`** (crisp native Arabic RTL typography), **`Plus Jakarta Sans`**, and **`JetBrains Mono`** locally in `apps/web/public/fonts/` with zero external CDN dependencies.
- **GitHub PR Slash Commands:** `/comprehensive`, `/full-audit`, `/review`, `/adversarial`, `/security`, `/explain`, `/describe`, `/add_docs`, `/revalidate`, plus natural-language `@codepulse` PR questions in English and Arabic.

---

## Privacy, Legal & Telemetry
- **Strict Local-First Execution:** Source code, AST indexes, SQLite databases, and BYOK API keys never touch any CodePulse server. Read the complete [**Privacy Policy (`PRIVACY.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md) and [**Terms of Use (`TERMS.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md).
- **Opt-In Anonymous Telemetry (OFF by Default):** Controlled via **Settings → Privacy & Telemetry** with a live exact JSON payload preview. Even when enabled, zero code, paths, repo names, URLs, or API keys are ever transmitted. Maintainer self-hosting setup: [`docs/TELEMETRY_SETUP.md`](./docs/TELEMETRY_SETUP.md).
- **Licensing:** Core platform licensed under [`AGPL-3.0-only`](./LICENSE); `@codepulse/mcp-client-sdk`, `action.yml`, and skill templates licensed under [`MIT`](./templates/LICENSE). Commercial licensing terms: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).
