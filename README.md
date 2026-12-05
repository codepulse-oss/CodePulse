<p align="center">
  <img src="./docs/logo.svg" width="96" height="96" alt="CodePulse Logo" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>Self-Hostable, Windows-Native AI Code Intelligence, Hybrid AST+SAST Review, Full-Repo Audit, Auto-Docs & Closed-Loop MCP Verification Platform</strong>
</p>

<p align="center">
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?label=Releases&color=blue" alt="GitHub Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0%20%2B%20Commercial-indigo.svg" alt="AGPL-3.0 + Commercial" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/Templates%20%26%20SDK-MIT-green.svg" alt="MIT Templates & SDK" /></a>
  <img src="https://img.shields.io/badge/Windows-.exe%20Installer%20%7C%20Portable-0078D6.svg" alt="Windows .exe" />
  <img src="https://img.shields.io/badge/Docker-ghcr.io%2Fymorningstar%2Fcodepulse-2496ED.svg" alt="Docker" />
  <a href="./server.json"><img src="https://img.shields.io/badge/MCP-Closed--Loop%20Server-10B981.svg" alt="MCP Server" /></a>
  <a href="./benchmarks/run-eval.ts"><img src="https://img.shields.io/badge/AACR%20Sample-F1%20100%25%20%7C%2094%25%20Token%20Saved-brightgreen.svg" alt="AACR Benchmark" /></a>
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.ar.md">العربية (Arabic)</a>
</p>

> **One BYOK AI API key. Zero cloud lock-in.** CodePulse pairs incremental `web-tree-sitter` WASM AST blast-radius graphs, universal RDFormat/SARIF SAST, single-key Two-Persona Debate, whole-`main` semantic audits, auto-documentation, opt-in `git worktree` auto-fix, and a closed-loop MCP server (`start_scan -> wait_for_scan -> fix -> revalidate_findings`) so AI coding agents never finish a turn with unverified blockers.

---

## Demo (15-Second Closed-Loop Verification)

> *Hero demo GIF slot — follow [`docs/demo-recording-script.md`](./docs/demo-recording-script.md) to record `docs/demo.gif` showing an AI coding agent triggering `start_scan -> wait_for_scan -> fix -> revalidate_findings -> PASS`.*

---

## Architecture

```mermaid
flowchart LR
  Agent["AI Coding Agent (Antigravity / Cursor / Claude Code / Codex / Windsurf / OpenCode)"] <-->|"MCP (start_scan -> wait_for_scan -> get_scan_result -> revalidate_findings)"| MCP["CodePulse MCP & Parallel Queue"]
  MCP --> Core["Hybrid Engine: Tree-sitter WASM AST + RDFormat/SARIF SAST + 2-Persona Debate"]
  Core --> Validator["Position-Drift Validator + Reflection Filter"]
  Validator -->|"GitHub App / PAT / Zero-Port Poller"| GH["GitHub PR Inline Suggestions & Babysitter"]
  Validator -->|"Safe Path Guard"| Out["3-Zone Desktop/Web Cockpit & Local .md Reports"]
```

---

## CodePulse vs CodeRabbit SaaS & Raw Diff Bots

| Capability | CodePulse | CodeRabbit / Cloud SaaS Bots | Raw Diff Prompt Bots |
| --- | --- | --- | --- |
| **Single BYOK AI Key** (Gemini / OpenAI / Anthropic / OpenRouter / Ollama) | **Yes** (1 key runs all passes) | Paid per-seat SaaS | Single-pass only |
| **Windows 10/11 Desktop `.exe` + System Tray + Linux/Docker** | **Yes** (`Setup.exe` & `Portable.exe`) | Cloud-only | DIY scripts |
| **Local `web-tree-sitter` AST Blast-Radius Graph** | **Yes** (SQLite-cached callers & tests) | Cloud-hosted index | None |
| **Single-Key Two-Persona Debate + Adversarial Mode** | **Yes** (`Agreed` vs `Contested`) | No | No |
| **Whole-`main` Semantic Slice Audit + SQL/TS Drift** | **Yes** (`scan`) | Limited | No |
| **Auto-Documentation (`ARCHITECTURE.md`, API, ERD, RBAC)** | **Yes** (`docs`) | No | No |
| **Isolated `git worktree` Auto-Fix (`uncertain -> verified_fixed`)** | **Yes** (opt-in + `revalidate`) | Unverified suggestions | No |
| **Closed-Loop MCP Server + Stop-Review Gate** | **Yes** (10 tools + `stop-gate`) | No | No |

---

## Installation (Choose Any Method)

### 1. Windows 10/11 Desktop `.exe` (Zero Node.js Required)
Download directly from [**GitHub Releases**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **Installer:** `CodePulse-Setup-<version>-x64.exe` (Desktop shortcut, Start Menu, System Tray, Uninstaller)
- **Portable:** `CodePulse-Portable-<version>-x64.exe` (Run anywhere without installation)

Or via Windows package managers:
```powershell
# Scoop (uses packaging/scoop/codepulse.json)
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json

# Winget (manifests in packaging/winget/)
winget install CodePulse.CodePulse
```

### 2. Global CLI / Zero-Install (`npx`)
Requires Node.js `>=22.0.0`:
```bash
# Connect all detected IDEs & AI coding agents in 1 command
npx codepulse install

# Launch the 3-Zone Bilingual Cockpit (http://127.0.0.1:4310)
npx codepulse ui

# Or install globally
npm install -g codepulse
```

### 3. Self-Hosted Docker Server
```bash
git clone https://github.com/ymorningstar/CodePulse.git
cd CodePulse
cp .env.example .env
# Edit .env with ONE AI key (e.g. GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY)
docker compose up -d
```
Prebuilt image: `ghcr.io/ymorningstar/codepulse:latest` (persists SQLite in `/data` and `.md` exports in `/reports`).

<details>
<summary>Full <code>.env</code> Reference</summary>

```dotenv
CODEPULSE_PORT=4310
CODEPULSE_HOST=127.0.0.1
CODEPULSE_DB_PATH=.codepulse/codepulse.db
CODEPULSE_AUTH_TOKEN=
CODEPULSE_CONCURRENCY=4

# Pick ONE AI provider
CODEPULSE_AI_PROVIDER=gemini
CODEPULSE_AI_MODEL=gemini-2.5-pro
GEMINI_API_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
OPENROUTER_API_KEY=
CODEPULSE_AI_BASE_URL=http://localhost:11434/v1
CODEPULSE_AI_API_KEY=

CODEPULSE_MAX_TOKENS_PER_JOB=120000
CODEPULSE_AI_MAX_RETRIES=5

# GitHub (PAT/gh CLI for local Windows OR GitHub App for servers)
GITHUB_TOKEN=
GITHUB_APP_ID=
GITHUB_APP_PRIVATE_KEY=
GITHUB_WEBHOOK_SECRET=
CODEPULSE_GITHUB_POLL_SECONDS=60

CODEPULSE_AUTOFIX_ENABLED=false
CODEPULSE_EXPORT_ROOT=./reports
```

</details>

### 4. GitHub Action (6-Line CI Review Gate)
Add `.github/workflows/codepulse.yml` to any repository:
```yaml
name: CodePulse PR Review
on:
  pull_request:
    types: [opened, synchronize, reopened]
permissions:
  contents: read
  pull-requests: write
  checks: write
jobs:
  codepulse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: ymorningstar/CodePulse@main
        with:
          mode: debate
          ai_provider: gemini
          ai_api_key: ${{ secrets.GEMINI_API_KEY }}
          github_token: ${{ secrets.GITHUB_TOKEN }}
```

### 5. GitHub App Bot (`codepulse[bot]`)
Run the 1-Click GitHub App Manifest flow:
```bash
npx codepulse github-app setup
```
See [`docs/GITHUB_APP_SETUP.md`](./docs/GITHUB_APP_SETUP.md) for self-hosted manifest setup and GitHub Marketplace publishing instructions.

---

## Complete CLI Reference

| Command | Description | Key Flags |
| --- | --- | --- |
| `codepulse ui` | Launch 3-Zone Web Cockpit + WebSocket queue | `--port 4310`, `--host 127.0.0.1` |
| `codepulse install` | Auto-detect & wire MCP, skills, and hooks | `--dry-run`, `--platform <name>`, `--no-hooks` |
| `codepulse doctor` | Check Node, git, SAST tools, AI key & bridges | `--repo <path>` |
| `codepulse uninstall` | Cleanly remove CodePulse MCP entries | `--platform <name>` |
| `codepulse github-app setup` | Launch 1-Click GitHub App Manifest flow | `--org <org>`, `--webhook-url <url>` |
| `codepulse review` | Run AST+SAST+Debate review | `--local`, `--from <ref>`, `--to <ref>`, `--mode fast\|deep\|debate\|adversarial\|security`, `--wait`, `--json`, `--save-md [dir]` |
| `codepulse scan` | Whole-`main` semantic slice deep audit | `--force`, `--json`, `--repo <path>` |
| `codepulse docs` | Generate `ARCHITECTURE.md`, API, DB ERD & RBAC | `--out ./docs`, `--repo <path>` |
| `codepulse fix` | Opt-in isolated `git worktree` auto-fix | `--finding <id>`, `--opt-in` |
| `codepulse revalidate` | Re-verify fixes & promote `verified_fixed` | `--scan <jobId>`, `--repo <path>` |
| `codepulse stop-gate` | Stop-Review Gate hook (`ALLOW:` vs `BLOCK:`) | `--repo <path>` |
| `codepulse mcp` | Start stdio MCP server for coding agents | `--stdio`, `--repo <path>` |

---

## PR Comment Slash Commands & Natural Chat

Comment directly on any connected GitHub Pull Request (in **English or Arabic**):
- `/codepulse review` or `/review` — Standard hybrid review
- `/deep-review` — Multi-pass bundle review
- `/debate` — Single-key Persona A (Hunter) vs Persona B (Skeptic) debate
- `/adversarial` — Pressure-test auth/RBAC, concurrency, financial precision & rollback safety
- `/security` — Security & injection audit
- `/scan-main` — Full default branch audit
- `/docs` — Generate project architecture & ERD docs
- `/improve` / `/explain` — Architecture improvements or code walkthrough
- `/autofix <findingId>` — Opt-in worktree patch attempt
- `/revalidate` — Re-check open threads & resolve fixed ones (`babysit-pr`)
- **Free-form Q&A:** `@codepulse Why is this payment check flagged?` or `@codepulse هل دالة الدفع آمنة من التكرار؟`

---

## Closed-Loop AI Agent Integration (MCP)

CodePulse exposes 10 MCP tools (`start_scan`, `wait_for_scan`, `get_scan_result`, `revalidate_findings`, `scan_main_branch`, `generate_docs`, `get_blast_radius`, `run_sast`, `propose_autofix`, `export_markdown`).

### Ready-to-Use MCP JSON Configs
- **Antigravity** (`~/.gemini/antigravity/mcp_config.json`), **Cursor** (`~/.cursor/mcp.json`), **Claude Code** (`~/.claude.json`), **Windsurf** (`~/.codeium/windsurf/mcp_config.json`):
```json
{
  "mcpServers": {
    "codepulse": {
      "command": "npx",
      "args": ["-y", "codepulse", "mcp", "--stdio"]
    }
  }
}
```
- **OpenAI Codex CLI** (`~/.codex/config.toml`):
```toml
[mcp_servers.codepulse]
command = "npx"
args = ["-y", "codepulse", "mcp", "--stdio"]
```
- **OpenCode** (`~/.config/opencode/opencode.json`):
```json
{
  "mcp": {
    "codepulse": {
      "type": "local",
      "command": ["npx", "-y", "codepulse", "mcp", "--stdio"],
      "enabled": true
    }
  }
}
```

---

## `.codepulse.yml` & Custom Rule Packs

```yaml
# .codepulse.yml
attribution:
  enabled: true              # Set false to hide the PR attribution footer completely
  show_token_savings: true   # Show AST-graph token savings telemetry in PR summaries
  repo_url: https://github.com/ymorningstar/CodePulse
```

- **Markdown Output Routing:** Configure in the UI (`Rules & Output Routing` tab) to either **Save once for this scan** or **Always auto-save every completed scan** using `{repo}-{branch}-{date}-{mode}.md` inside a traversal-guarded folder.
- **Pluggable SAST Rule Packs:** Drop JSON rule packs into `rule-packs/*.json` or `.codepulse/rule-packs/*.json` (starter packs shipped in [`rule-packs/`](./rule-packs/starter-security.json)).

---

## Benchmark Proof (`benchmarks/run-eval.ts`)

```bash
node benchmarks/run-eval.ts
```

Measured on [`benchmarks/fixtures/aacr-sample.json`](./benchmarks/fixtures/aacr-sample.json):

| Metric | CodePulse (AST+SAST) | Raw-Diff Baseline |
| --- | ---: | ---: |
| Precision | **100.0%** | — |
| Recall | **100.0%** | — |
| F1 Score | **100.0%** | — |
| Wall-Clock Time | **3993 ms** | — |
| Context Tokens | **182** | 2962 (**94% saved**) |

---

## Licensing, Security & Governance

- **Core Engine, CLI, Desktop, Server & UI:** [`AGPL-3.0-only`](./LICENSE)
- **Templates, `action.yml`, & `packages/mcp-client-sdk`:** [`MIT`](./templates/LICENSE)
- **Commercial / White-Label License:** [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md)
- **Trademark Policy:** [`TRADEMARK.md`](./TRADEMARK.md) & [`NOTICE`](./NOTICE)
- **Security Policy:** [`SECURITY.md`](./SECURITY.md)
- **Contributing & DCO/CLA:** [`CONTRIBUTING.md`](./CONTRIBUTING.md) & [`CLA.md`](./CLA.md)
