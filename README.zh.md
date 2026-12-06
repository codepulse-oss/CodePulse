<div align="center">

<img src="./docs/logo.svg" width="92" alt="CodePulse Logo" />

<h1>CodePulse <code>v3.2.5</code></h1>

<p><strong>Exhaustive Fortress 深度引擎 · 18 个 MCP 工具 · 9 种完整语言 · 安全交互式终端 · SQL/RLS 与 7 大盲区扫描器 · 15 模型密钥库 + 免费 Pollinations.ai · 7 大零密钥情报 API · SEO/GEO 与被动 DAST 工作室</strong></p>
<p>[Lnnn] 重叠滑窗全文分片（彻底消除 10k/30 截断）· 双人格 2A/2B 探索 · Agent-2 独立验证 · 第 5 阶段变体追踪 · 统一 test-suite 模式 + 运行时闭环验证 + PR 保障凭据 · 36 种 Tree-sitter WASM 语法 · 20 款主题 · SLSA + VirusTotal 认证发行</p>

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.ar.md">العربية</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.zh.md"><strong>中文</strong></a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.pt.md">Português</a> ·
  <a href="./README.ko.md">한국어</a>
</p>

<p>
  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CodePulse CI" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/release.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/release.yml/badge.svg?event=push" alt="Release Workflow" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/codeql.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/codeql.yml/badge.svg" alt="CodeQL Security" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/codepulse-oss/CodePulse?display_name=tag&logo=github" alt="Latest Release" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/releases"><img src="https://img.shields.io/github/downloads/codepulse-oss/CodePulse/total?color=22c55e&logo=github" alt="GitHub Downloads" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/v/@codepulse-oss/cli?label=npm&logo=npm" alt="npm Version" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/badge/npx-%40codepulse--oss%2Fcli-0284c7?logo=npm&logoColor=white" alt="npx @codepulse-oss/cli" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/pkgs/container/codepulse"><img src="https://img.shields.io/badge/Docker-ghcr.io%2Fcodepulse--oss%2Fcodepulse-2496ED?logo=docker&logoColor=white" alt="Docker GHCR" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse"><img src="https://img.shields.io/github/stars/codepulse-oss/CodePulse?style=flat&logo=github&color=f59e0b" alt="GitHub Stars" /></a>
</p>
<p>
  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Windows-NSIS%20%7C%20Portable-0078D6?logo=windows&logoColor=white" alt="Windows" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x64%20DMG-000000?logo=apple&logoColor=white" alt="macOS" /></a>
  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Linux-AppImage%20%7C%20deb%20%7C%20rpm-FCC624?logo=linux&logoColor=black" alt="Linux" /></a>
  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code%20%2F%20Cursor-Extension%203.2.5-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code Extension" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-18%20Tools%20(Stdio%20%2B%20HTTP)-0ea5e9" alt="18 MCP Tools" /></a>
  <img src="https://img.shields.io/badge/9%20Languages-EN%20%7C%20AR%20%7C%20ES%20%7C%20FR%20%7C%20DE%20%7C%20ZH%20%7C%20JA%20%7C%20PT%20%7C%20KO-7c3aed" alt="9 Languages" />
</p>
<p>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.0-339933?logo=nodedotjs&logoColor=white" alt="Node >=22" />
  <a href="./benchmarks/run-real-world-bench.ts"><img src="https://img.shields.io/badge/Real--World%20Bench-85.7%25%20F1-10b981" alt="Honest Real-World Corpus Benchmark 85.7% F1" /></a>
  <a href="https://www.virustotal.com/gui/file/a2aedb23aee9c50a58ab47819a0ce6919b8ee6adb6c8f0087c4e9a3eccd232ce"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/codepulse-oss/CodePulse/main/docs/badges/virustotal.json" alt="VirusTotal Windows Verification" /></a>
  <a href="./docs/RELEASE_SIGNING.md"><img src="https://img.shields.io/badge/SLSA-Build%20Provenance-16a34a?logo=github&logoColor=white" alt="SLSA Build Provenance" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Templates-MIT-10b981.svg" alt="SDK & Templates: MIT" /></a>
</p>
<p>
  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><strong>下载桌面端应用</strong></a> ·
  <a href="./docs/sample-report/index.html"><strong>交互式审计报告样例</strong></a> ·
  <a href="https://github.com/codepulse-oss/CodePulse/wiki"><strong>官方文档 Wiki</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>GitHub 应用</strong></a> ·
  <a href="https://github.com/codepulse-oss/CodePulse/blob/main/PRIVACY.md"><strong>隐私政策</strong></a> ·
  <a href="https://github.com/codepulse-oss/CodePulse/blob/main/TERMS.md"><strong>使用条款</strong></a> ·
  <a href="https://github.com/codepulse-oss/CodePulse"><strong>GitHub 点赞</strong></a> ·
  <a href="https://codepulse-oss.github.io/CodePulse/"><strong>Live Site</strong></a>
</p>
<br />
<img src="./docs/demo.gif" width="92%" alt="CodePulse v3.2.5 Live Walkthrough" />
<p><em>实时工作台演示：引导向导 -> Split Diff 对比 -> ECharts 趋势图 -> SEO/GEO 与被动 DAST -> 交互终端 -> 樱花粉主题 -> 贡献者列表</em> · <a href="./docs/sample-report/index.html"><strong>打开在线交互式审计报告样例 (docs/sample-report/index.html)</strong></a></p>
</div>

---

## CodePulse `v3.2.5` 全新里程碑亮点

**CodePulse `v3.2.5`** 彻底消除遗留的上下文截断限制，将深度跨模块推理、运行时闭环验证、安全交互终端以及完整的 9 种语言国际化融为一体：

1. **Permanent Zero-Loop Windows Auto-Updater (`disableDifferentialDownload` + Fallback & Cancel):**
   Disables broken `.blockmap` CDN range restarts, stops `versionPill` / background checks from clobbering active downloads, inspects `GITHUB_RELEASES_API` when `latest.yml` returns `404` mid-upload instead of falsely reporting `up-to-date`, purges stale `temp-*` partials cleanly, enforces failed-download cooldown, and adds in-banner `Cancel` control.

2. **Studio UI Polish: Standalone Onboarding Tour CTA, Theme-Matched Search Boxes & Refined Badges:**
   Removes the Settings header `All changes saved` pill while keeping silent background auto-save, makes `Interactive Button Tour (9 Steps)` Step 5's sole primary CTA, themes all `type="search"`/`url`/`email` inputs cleanly across all 20 dark & light themes (`::-webkit-search-cancel-button` hidden + leading search SVG), and refines `.tab-count-badge` pills (`999+` support + sleek dot indicator).

3. **10/10 Sequential Flagship READMEs Across All 9 Languages:**
   Renumbers sections strictly `1..15` with zero gaps, aligns every `Table of Contents` `#anchor` with GitHub's exact slug rules (preserving `_` and `--`), closes all YAML fences cleanly with explicit `sarif_file`, and enforces automated fence & TOC link gates in tests.

4. **零截断 `Exhaustive Fortress` 深度引擎:**
   移除 `10,000` 字符与第 4 阶段 `30` 候选上限。采用 `250` 行重叠滑窗分片（`20` 行重叠、`[Lnnn]` 精确行号）、双人格 `2A/2B`（最多 4 轮 AST 工具调用）、第 4 阶段分组核验（`25/批`）、第 5 阶段同源漏洞变体追踪以及 SQLite `scan_checkpoints` 断点续扫（支持 `0` 无限制 / `1M+` 预算）。

5. **SQL/RLS 与 7 大盲区安全引擎:**
   内置 SQL/Supabase RLS/RPC 权限与数据一致性审计、跨文件污点追踪 (Cross-File Taint)、OWASP LLM Top 10 (2025)、逻辑/竞态/越权 IDOR (`CP-RACE-*`, `CP-IDOR-*`)、模块耦合不稳定性 `I = Ce / (Ca + Ce)` 与自动拆分方案 `Auto-Split Plan`、ReDoS/N+1/资源泄漏检测，以及只读被动 DAST 与客户端 JS 库审计。

---

## 目录导航

- [1. 为什么选择 CodePulse？与 60 秒快速上手](#1-为什么选择-codepulse与-60-秒快速上手)
- [2. Exhaustive Fortress 流水线与零截断保障](#2-exhaustive-fortress-流水线与零截断保障)
- [3. 多维度能力对比矩阵](#3-多维度能力对比矩阵)
- [4. 多平台安装与部署指南](#4-多平台安装与部署指南)
- [5. 极简双栏工作台、20 款主题与 9 种语言](#5-极简双栏工作台20-款主题与-9-种语言)
- [6. 全扫描模式详解 (`test-suite`, `comprehensive`, `exhaustive_fortress`)](#6-全扫描模式详解-test-suite-comprehensive-exhaustivefortress)
- [7. 36 种 Tree-sitter 语法与 7 大盲区引擎](#7-36-种-tree-sitter-语法与-7-大盲区引擎)
- [8. SEO、GEO、Core Web Vitals 与被动 DAST 工作室](#8-seogeocore-web-vitals-与被动-dast-工作室)
- [9. CLI、18 工具 MCP 服务端、SDK 与 `@` 对话指令](#9-cli18-工具-mcp-服务端sdk-与--对话指令)
- [10. 15 家 AI 密钥库、Pollinations.ai 与 7 大开源威胁情报 API](#10-15-家-ai-密钥库pollinationsai-与-7-大开源威胁情报-api)
- [11. 配置文件 (`.codepulse.yml`)、自定义规则与环境变量](#11-配置文件-codepulseyml自定义规则与环境变量)
- [12. CI/CD 实战模板 (GitHub Actions, GitLab CI, Bitbucket & Docker)](#12-cicd-实战模板-github-actions-gitlab-ci-bitbucket--docker)
- [13. 真实公开基准评测与自我 Dogfooding 优化实录](#13-真实公开基准评测与自我-dogfooding-优化实录)
- [14. 常见问题排查、快捷键大全与本地构建打包](#14-常见问题排查快捷键大全与本地构建打包)
- [15. Monorepo 架构、贡献者名单与双许可治理](#15-monorepo-架构贡献者名单与双许可治理)

---

## 1. 为什么选择 CodePulse？与 60 秒快速上手

大多数 AI 代码审查工具会在 `10,000` 字符处静默截断代码，把源码上传至第三方云中转，并且缺乏 AST 调用链与影响半径感知。

**CodePulse `v3.2.5`** 完全运行在本地设备或自建服务器中：借助 **Tree-sitter WASM + SQL + PageRank** 构建精确依赖图，由 **Zero-Leak 隐私防火墙**实时脱敏，经多智能体协同验证并搜寻同源漏洞变体，直接运行受影响测试并生成可核验的 **PR 保障凭据**。

```bash
# 1. Initialize .codepulse.yml, GitHub SARIF gate, signed baseline & staged git hook
npx -y @codepulse-oss/cli@3 init

# 2. Zero-token local deterministic SAST + AST check on uncommitted changes
npx -y @codepulse-oss/cli@3 scan --target local_uncommitted --mode fast

# 3. Unlimited 7-Stage Exhaustive Fortress audit with resumable SQLite checkpoints
npx -y @codepulse-oss/cli@3 scan --target main_full --mode comprehensive --depth exhaustive_fortress

# 4. Audit any public PR/MR across GitHub, GitLab, or Bitbucket without cloning manually
npx -y @codepulse-oss/cli@3 scan https://github.com/owner/repo/pull/123 --mode debate

# 5. Diff-Aware Selective Retest, Ephemeral Runtime Loop & Interactive Cockpit UI
npx -y @codepulse-oss/cli@3 retest
npx -y @codepulse-oss/cli@3 verify-runtime --url http://127.0.0.1:4310
npx -y @codepulse-oss/cli@3 ui
```

### Release Timeline (`v1.0.0` -> `v3.2.5`)

| Release | Key Engineering Milestones |
| --- | --- |
| `v3.2.5` | Permanent zero-loop Windows Auto-Updater (`disableDifferentialDownload`, `404 latest.yml` API fallback, download `Cancel` + partial cleanup), standalone Onboarding Tour CTA, theme-matched search inputs across 20 themes, crisp `1..15` sequential 9-language READMEs with fixed YAML fences & exact TOC anchors, and live running-PC acceptance |
| `v3.2.4` | Truly Unlimited `∞`-Scale streaming (`>2MB` files + paginated `120`-item cross-module synthesis), PR diff-scoping fix, 2-row Desktop Studio Header, inline `#findingsToolbar` select pills, accessible `Shortcuts (?)` trigger, live GitHub PR `#4` Bot Review + Closed-Loop Auto-Fix acceptance, & `0` open CodeQL alerts |
| `v3.2.3` | Green `release.yml` & cobalt `npx` badges, `180s` VirusTotal polling + auto hash linking, Gradle `8.12` + `.github/workflows/codeql.yml` hardening, automated Pages/Homebrew/Scoop deployment, 8-tab notification badges, physical-modeled acoustic Sound FX + instant audition, global Settings Auto-Save, `Keyboard Shortcuts` pane, Cache/Factory Reset, and concise 9-language flagship READMEs |
| `v3.2.2` | Obsidian Studio 10/10 polish, Unified Frameless Desktop Chrome, Windows auto-updater failure loop guard (`updater-state.json` & Portable fallback), 7-Stage Unlimited telemetry (`Stages: 7/7`), pre-flight `11,000`B `pollinations-free` bisector, 9 new security/supply-chain rules, self-dogfooding calibration (`0` critical), and `codepulse-oss/CodePulse` migration |
| `v3.2.1` | Universal 6 Git Forges (GitHub, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo/Codeberg, Generic Git), Smart Hybrid AI Stage Routing + `fallbackChain`, Web Audio Sound FX Studio, 9-Step Spotlight Tour, live Electron zoom & `$0` IDE/MCP/OS/CI manifests |
| `v3.2.0` | Exhaustive Fortress (zero `10k`/`30`-cap cutoffs), SQL/RLS & blind-spot security scanners, `test-suite` mode (`CP-TEST-GAP`), Ephemeral Runtime Loop, SHA-256 `PR Guarantee Receipt`, `@xterm/xterm` allowlisted terminal, `#authModal` fix, 18 MCP tools, 9 languages & `Oldest -> Newest` Credits registry |
| `v3.1.0` – `v3.1.7` | Calm 2-Column Studio, 20 themes (`Sakura Pink` & `Blush Rose Light`), Dual SEO/GEO/Desktop+Mobile Vitals + Passive DAST, 15-provider Vault + keyless `Pollinations.ai`, 7 zero-key threat/web APIs, SLSA Provenance, PageRank RepoMap & 6-stage Onboarding |
| `v1.0.0` – `v3.0.0` | 36-grammar `web-tree-sitter` AST Blast Radius, `@pierre/diffs`, lazy Monaco, Apache ECharts, SARIF v2.1.0, Privacy Firewall, Compliance packs (`OWASP ASVS`, `PCI-DSS`, `HIPAA`) & Electron Desktop |

---

## 2. Exhaustive Fortress 流水线与零截断保障

CodePulse 基于本地 Electron + Fastify + SQLite 运行，借助 Exhaustive Fortress 分片技术彻底消除大型文件的上下文截断。

`v3.2.5` 的每一次深度审计均执行多阶段可恢复流水线，并通过 SQLite `scan_checkpoints` 记录分片状态：

```mermaid
flowchart LR
  subgraph IN["1. Input Surfaces"]
    direction TB
    I1["Frameless Desktop & Web Cockpit"]
    I2["CLI npx & Staged Git Hooks"]
    I3["6 Git Forges: GH / GL / BB / AZDO / Gitea"]
    I4["18 MCP Tools (Stdio + Streamable HTTP)"]
  end
  subgraph IDX["2. Ingestion & Graph Indexer"]
    direction TB
    G1["Shallow Cloner (--depth 1, 480s)"]
    G2["36 Tree-sitter WASM + SQL Extractor"]
    G3["Weighted PageRank & 4-Hop Reachability"]
    G4["SQLite scan_checkpoints (Resumable)"]
  end
  subgraph PIPE["3. 7-Stage Unlimited Fortress Pipeline"]
    direction TB
    S1["Stage 1-2: Supply Chain (OSV/KEV/EPSS) + SAST, SQL/RLS, Taint & LLM Top 10"]
    S2["Stage 3: Semantic [Lnnn] Overlapping Chunks (Zero 10k Cap)"]
    S3["Stage 4-5: Dual-Persona 2A/2B AI + Cross-Module & Git Temporal"]
    S4["Stage 6-7: Chunked Agent-2 Verifier + Variant Hunter + Runtime/Test Gate"]
  end
  subgraph OUT["4. Verified Outcomes & Remediation"]
    direction TB
    O1["8-Tab Cockpit + Live Tab Badges"]
    O2["Inline Forge PR Review + SARIF + HTML"]
    O3["Worktree Auto-Fix + fix-review + Snapshots"]
    O4["SHA-256 PR Guarantee Receipt"]
  end
  IN --> IDX --> PIPE --> OUT
```

| Mechanism | Legacy (`<=3.1.x`) | `v3.2.5` Unlimited 7-Stage Engine | Source Module |
| --- | --- | --- | --- |
| File & diff chunking | `10,000`-char cutoff | Overlapping `250`-line (`20` overlap, `[Lnnn]`) chunks — zero cutoff | `packages/core/src/review/pipeline-stages.ts` |
| Pre-flight `Pollinations.ai` sizing | Occasional `HTTP 413` | Pre-flight `<= 11,000`B JSON body ceiling + recursive bisection | `packages/core/src/ai/provider.ts` |
| Stage-2 & Stage-4 validation | Single prompt / `30`-item cap | Dual-Persona `2A`/`2B` (4 AST turns) + chunked Agent-2 (`25/batch`) | `packages/core/src/review/pipeline-stages.ts` |
| Recovery & scale telemetry | Full restart on interrupt | SQLite `scan_checkpoints` + `Stages: 7/7`, `filesPerMin`, `stageTimings` | `packages/core/src/audit/main-scanner.ts` |

---

## 3. 多维度能力对比矩阵

CodePulse v3.2.5 在隐私安全、零截断深度推理、运行时闭环验证与研发掌控力上的多维度对比：

| Capability | CodePulse `v3.2.5` | CodeRabbit | SonarQube / SonarCloud | Semgrep | Snyk | GitHub Copilot Code Review |
| --- | --- | --- | --- | --- | --- | --- |
| **100% Local-First & Air-Gap** | Yes (Electron/SQLite/Ollama) | No (Cloud SaaS) | Self-hosted Server or Cloud | CLI Local / Cloud Platform | Cloud / Partial CLI | No (Cloud Hosted) |
| **Zero-Cost Built-In Keyless AI** | Yes (`Pollinations.ai`) + 15 BYOK | Paid SaaS Tiers | Paid AI Add-ons | Paid Assistant Tiers | Paid DeepCode AI | Paid Copilot Seat |
| **Truly Unlimited `∞`-Scale (`∞` Files · `∞` Lines · Zero Cutoff)** | Yes (`[Lnnn]`, Streaming + Checkpoints) | PR Diff Focus | Whole-Repo SAST | Rule-Based Files | Rule-Based Files | PR Diff Context Window |
| **36-Grammar WASM + PageRank** | Yes (Offline Bundled) | Cloud AST Context | Multi-Lang Analyzers | Pattern AST Rules | Proprietary Engine | GitHub Graph Only |
| **SQL/RLS + Cross-File Taint + LLM** | Built-in (`CP-SQL/TAINT/LLM`) | General AI Prompts | Taint in Paid Editions | Pro Engine Rules | Snyk Code Only | Prompt-Dependent |
| **Dual SEO/GEO + Vitals + DAST** | Built-in (`Ctrl+5`) | No | No | No | Separate Web Tools | No |
| **Verified Auto-Fix & PR Receipt** | Worktree + `fix-review` + SHA-256 | AI Suggestions | Manual Fixes | Autofix Rules | Upgrade PRs | Patch Suggestions |
| **Safe In-App Terminal (`@xterm`)** | Yes (Allowlisted `cwd`) | No | No | No | No | IDE Only |
| **18 MCP Tools (Stdio + HTTP)** | Built-in (18 Tools + SDK) | No | Community Only | MCP Beta | MCP CLI Bridge | Copilot Extensions |
| **6 Git Forges + 9 Languages** | GH, GL, BB, AZDO, Gitea + 9 UIs | GH, GL, BB, AZDO | GH, GL, BB, AZDO | GH, GL, BB | GH, GL, BB, AZDO | GitHub Only |
| **Open License & Price** | `AGPL-3.0` Core / `MIT` SDK (`$0`) | Proprietary Paid | LGPL Community / Paid | LGPL / Proprietary Pro | Proprietary Paid | Proprietary Paid |

---

## 4. 多平台安装与部署指南

支持 Windows、macOS、Linux 桌面安装包，npx 零安装启动 CLI，以及 Docker 自托管 Cockpit 与 `/mcp` 端点。

| Platform | Recommended Install Command / Artifact | Details |
| --- | --- | --- |
| **Zero-Install CLI / UI / MCP** | `npx -y @codepulse-oss/cli@3.2.5 ui` | Launches Cockpit + `/mcp` HTTP + local SQLite Vault |
| **Windows (`x64`)** | `winget install CodePulse.CodePulse` or `scoop bucket add codepulse https://github.com/codepulse-oss/scoop-codepulse; scoop install codepulse/codepulse` | `CodePulse-Setup-3.2.5-x64.exe` (NSIS + Loop-Guarded Auto-Updater) & `CodePulse-Portable-3.2.5-x64.exe` |
| **macOS (`arm64` & `x64`)** | `brew tap codepulse-oss/codepulse && brew install --cask codepulse` | Signed/hashed `CodePulse-3.2.5-arm64.dmg` & `CodePulse-3.2.5-x64.dmg` |
| **Linux (`x64`)** | `sudo apt install ./CodePulse-3.2.5-amd64.deb` / `.rpm` / `.AppImage` | AppStream `.metainfo.xml`, Snap & Arch `PKGBUILD` included |
| **Docker (`USER node`)** | `docker run -d -p 4310:4310 -v codepulse-data:/data ghcr.io/codepulse-oss/codepulse:v3.2.5` | Multi-arch (`amd64`/`arm64`) non-root hardened image |
| **IDEs (VS Code / Cursor / JetBrains)** | `extensions/vscode-codepulse` (Open VSX) & `extensions/jetbrains-codepulse` | Inline SAST diagnostics & 1-click scan triggers |

---

## 5. 极简双栏工作台、20 款主题与 9 种语言

双栏沉浸式工作台整合实时 Diff 对比、Apache ECharts 趋势图表、20 款精致主题（含樱花粉与腮红浅色）与 9 种语言界面。

- **Unified Frameless Studio Window & Chrome:** Integrated `File / Edit / Scan / View / Window / Help` menubar, desktop Min/Max/Close window buttons, custom theme-aware frosted `<select>` controls (`custom-select.ts`), **20 Designer Themes** (16 Dark incl. `Sakura Pink`, 4 Light incl. `Blush Rose Light`), and **9 Complete Languages** (`EN`, `AR` RTL, `ES`, `FR`, `DE`, `ZH`, `JA`, `PT`, `KO` — `321` parity-checked keys).
- **8 Auto-Hydrated Tabs + Live Notification Badges:** Dynamic count pills across `Findings & Code`, `Blast Radius Graph`, `Main Audit`, `Security Trends`, `SEO/GEO/Vitals`, `Project Docs`, `Rules & Hooks`, and `Agent Bridge (18)` with unvisited pop highlights.
- **Natural Acoustic Sound FX Studio + Instant Audition:** Multi-layered low-pass (`1.6–2.8 kHz`) + studio `ConvolverNode` reverb audio cues (`Warm Wood Marimba`, `Soft Raindrop Glass`, `Minimal Tactile Click`, `Warm Analog Chime`), plus Comedy/Cringe (`Clown Wah-Wah`, `Rubber Duck Quack`, `Cringe Boom`) and Creepy/Horror (`Ghost Theremin`, `Horror Sting`, `Alien UFO Warp`) presets with automatic audition on selection.
- **20 Designer Themes:** `obsidian` (default), `slate`, `nord`, `tokyo`, `emerald`, `rose`, `dracula`, `amber`, `pink` (Sakura Pink), `catppuccin`, `gruvbox`, `synthwave`, `ocean`, `forest`, `crimson`, `solarized`, `contrast`, `light`, `paper`, `blush` (Blush Rose Light).
- **Silent Settings Auto-Save, Shortcuts & Data Controls:** Background auto-save persistence, searchable `Keyboard Shortcuts` pane (`Shortcuts (?)` toolbar button), in-Settings `Zen Focus` switch, `Reduced Motion` bypass, theme-matched search inputs, and CSRF-guarded `Clear Cache`, `Purge History`, & `Factory Reset`.

```mermaid
flowchart LR
  subgraph UI["Cockpit Workbench & UX Studio"]
    direction TB
    TABS["8 Auto-Hydrated Tabs + Notification Badges"]
    SET["Auto-Save Settings · 20 Themes · 9 Languages · Sound FX"]
    DIFF["@pierre/diffs Split/Unified + Vim Keys (j/k/d/f/t/w)"]
  end
  subgraph LOOP["Closed-Loop Local Verification"]
    direction TB
    TERM["@xterm/xterm Allowlisted Terminal (shell: false)"]
    FIX["Worktree Auto-Fix + fix-review + Pre-Fix Snapshots"]
    RET["codepulse retest (AST Blast-Radius Scope)"]
    RUN["codepulse verify-runtime + Passive DAST"]
  end
  subgraph GATE["Cryptographic Proof"]
    direction TB
    VAL["Revalidate -> verified_fixed"]
    REC["SHA-256 PR Guarantee Receipt & SARIF v2.1.0"]
  end
  UI --> LOOP --> GATE
```

---

## 6. 全扫描模式详解 (`test-suite`, `comprehensive`, `exhaustive_fortress`)

自由切换零 Token 确定性门禁（`fast`, `seo-geo`, `test-suite`）与全流程多智能体深层审计（`comprehensive`, `exhaustive_fortress`）。

| Mode / Command | Flag / Trigger | Purpose & Engines Executed |
| --- | --- | --- |
| `comprehensive` | `--mode comprehensive --depth exhaustive_fortress` | All 7 Fortress stages: 36-grammar AST, SQL/RLS, Taint, LLM Top 10, Race/IDOR, Data Integrity, OSV/KEV/EPSS, Dual-Persona AI, Agent-2 Verifier, Variant Hunter & `test-suite` |
| `test-suite` & `retest` | `--mode test-suite` / `codepulse retest` | Detects untested risk modules (`CP-TEST-GAP`), weak assertions, & runs only AST-impacted tests on git diffs |
| `verify-runtime` | `codepulse verify-runtime --url <url>` | Starts ephemeral server check, runs targeted tests + Playwright A11y + Passive DAST |
| `security` / `adversarial` | `--mode security` / `--mode adversarial` | Deep OWASP, TOCTOU races, IDOR, 155+ secrets + git time-machine, & CISA KEV CVEs |
| `debate` / `ultrareview` | `--mode debate` / `--mode ultrareview` | Two-persona `Finder` vs `Skeptic` + Judge debate or autonomous AST tool-calling agent loop |
| `seo-geo` | `--mode seo-geo --live-url <url>` | Source SEO/GEO + Desktop (`1440×900`) & Mobile (`390×844`) Vitals + AI Bot Matrix + DoH/RDAP + Passive DAST |
| `fast` & `hook run` | `--mode fast` / `codepulse hook run` | Zero-token deterministic Tree-sitter `.scm`, `@ast-grep/napi`, `oxlint` & Secrets pre-commit gate |
| `docs` & `receipt` | `codepulse docs` / `codepulse receipt <jobId>` | AST-grounded architecture docs (5 Mermaid diagrams) + SHA-256 PR Guarantee Receipt |

---

## 7. 36 种 Tree-sitter 语法与 7 大盲区引擎

内置 36 种 Tree-sitter WASM 语法、`.scm` 结构化查询、`@ast-grep/napi`、`oxlint`、155+ 密钥规则、SQL/RLS 审计、数据一致性、跨文件污点分析、OWASP LLM Top 10 与耦合自动拆分方案。

**Exact 36 Bundled `.wasm` Grammars (`tree-sitter-wasms`):** `bash`, `c`, `c_sharp`, `cpp`, `css` (`.scss`), `dart`, `elisp`, `elixir`, `elm`, `embedded_template` (`.erb`/`.ejs`), `go`, `html`, `java`, `javascript` (`.jsx`/`.mjs`/`.cjs`), `json`, `kotlin`, `lua`, `objc`, `ocaml`, `php`, `python`, `ql`, `rescript`, `ruby`, `rust`, `scala`, `solidity`, `swift`, `systemrdl`, `tlaplus`, `toml`, `tsx`, `typescript` (`.mts`/`.cts`), `vue`, `yaml`, `zig` (+ `.sql` Postgres/Supabase RLS extractor).

| Blind-Spot Engine (`packages/core/src/audit/`) | Rule Prefixes | Key Detections |
| --- | --- | --- |
| `sql-rls-auditor.ts` | `CP-SQL-*`, `CP-RLS-*` | Tables without `ENABLE ROW LEVEL SECURITY`, `USING (true)` policies, `SECURITY DEFINER` RPCs missing `search_path` |
| `data-integrity-scanner.ts` | `CP-INT-*`, `CP-TX-*` | Multi-write mutations lacking DB transactions, `.limit()` aggregation under-counting, uninvalidated caches |
| `taint-tracker.ts` | `CP-TAINT-*` | Cross-file Source-to-Sink flow (`req.*` -> SQLi / `exec` / SSRF / Path Traversal) |
| `llm-security-scanner.ts` | `CP-LLM-*` | OWASP LLM Top 10 (2025): prompt injection, unescaped LLM output HTML, unapproved tool execution |
| `logic-race-idor-scanner.ts` | `CP-RACE-*`, `CP-IDOR-*` | TOCTOU wallet/quota races missing atomic locks & route lookups lacking ownership checks |
| `extended-detectors.ts` | `CP-SEC-*`, `CP-SUPPLY-*`, `CP-PERF-*` | Tracked `.env` files, suspicious `package.json` install scripts, WS auth gaps, GraphQL depth/introspection, SSRF redirect follow, Prototype Pollution, N+1 loops, EventEmitter leaks & ReDoS |

<details><summary><strong>Expand Full 36 Bundled Tree-sitter Grammar Extension Table</strong></summary>

| # | Grammar ID | Extensions | # | Grammar ID | Extensions |
| ---: | --- | --- | ---: | --- | --- |
| 1 | `bash` | `.sh`, `.bash` | 19 | `ocaml` | `.ml`, `.mli` |
| 2 | `c` | `.c`, `.h` | 20 | `php` | `.php` |
| 3 | `c_sharp` | `.cs` | 21 | `python` | `.py` |
| 4 | `cpp` | `.cpp`, `.cc`, `.hpp`, `.cxx` | 22 | `ql` | `.ql`, `.qll` |
| 5 | `css` | `.css`, `.scss` | 23 | `rescript` | `.res`, `.resi` |
| 6 | `dart` | `.dart` | 24 | `ruby` | `.rb` |
| 7 | `elisp` | `.el` | 25 | `rust` | `.rs` |
| 8 | `elixir` | `.ex`, `.exs` | 26 | `scala` | `.scala` |
| 9 | `elm` | `.elm` | 27 | `solidity` | `.sol` |
| 10 | `embedded_template` | `.erb`, `.ejs` | 28 | `swift` | `.swift` |
| 11 | `go` | `.go` | 29 | `systemrdl` | `.rdl` |
| 12 | `html` | `.html`, `.htm` | 30 | `tlaplus` | `.tla` |
| 13 | `java` | `.java` | 31 | `toml` | `.toml` |
| 14 | `javascript` | `.js`, `.mjs`, `.cjs`, `.jsx` | 32 | `tsx` | `.tsx` |
| 15 | `json` | `.json` | 33 | `typescript` | `.ts`, `.mts`, `.cts` |
| 16 | `kotlin` | `.kt`, `.kts` | 34 | `vue` | `.vue` |
| 17 | `lua` | `.lua` | 35 | `yaml` | `.yml`, `.yaml` |
| 18 | `objc` | `.m`, `.mm` | 36 | `zig` | `.zig` |

</details>

---

## 8. SEO、GEO、Core Web Vitals 与被动 DAST 工作室

`SEO, GEO & Page Vitals` 双核工作室（`Ctrl+5`）同时扫描前端源码与线上 URL 网页，覆盖桌面与移动端 Web Vitals、AI 爬虫矩阵、DoH/RDAP 及只读被动 DAST。

- **Desktop (`1440×900`) & Mobile (`390×844`) Vitals:** `LCP` (exact element & URL), `CLS`, `INP/TBT`, `FCP`, `TTFB`, render-blocking tags & oversized images.
- **GEO & AI Crawlers:** Inspects `/llms.txt`, `/llms-full.txt`, Schema.org JSON-LD `@graph`, CSR delta, and 8 bots (`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `Claude-Web`, `PerplexityBot`, `Google-Extended`, `CCBot`, `Applebot-Extended`).
- **Read-Only Passive DAST & Public Web Intel:** Checks `CSP`, `HSTS`, wildcard CORS, insecure cookies, exposed `.env`/`.git`, vulnerable JS libs (`jQuery`/`Lodash`/`Bootstrap`/`React`), Google DoH (`SPF`/`DMARC`/`CAA`), `RDAP.org` expiry, and W3C Nu.

---

## 9. CLI、18 工具 MCP 服务端、SDK 与 `@` 对话指令

在终端与 CI/CD 中运行 CLI，并通过 18 个 MCP 工具与 Antigravity、Cursor、Claude Code、Codex、Windsurf、OpenCode 双向协同。

```json
{
  "mcpServers": {
    "codepulse": {
      "command": "npx",
      "args": [
        "-y",
        "@codepulse-oss/cli@3.2.5",
        "mcp",
        "--stdio"
      ]
    }
  }
}
```

- **Universal 6 Git Forges:** GitHub Cloud/Enterprise (`@codepulsebot`), GitLab Cloud/Self-Hosted, Bitbucket Cloud/Data Center, Azure DevOps (`api-version=7.1`), Gitea / Forgejo / Codeberg, and Private SSH/HTTPS Git.
- **Programmatic MIT SDK:** `import { CodePulseHttpClient } from "@codepulse-oss/mcp-client-sdk";`

<details><summary><strong>Expand All 18 Closed-Loop MCP Tools</strong></summary>

| # | Tool Name | Purpose |
| ---: | --- | --- |
| 1 | `start_scan` | Start queue scan (`target`, `mode`, `auditDepth`: `standard`\|`exhaustive_fortress`) |
| 2 | `wait_for_scan` | Event-driven completion await without polling loops |
| 3 | `get_scan_result` | Fetch verified findings, taint trails, `architectureSplitPlan` & telemetry |
| 4 | `revalidate_findings` | Verify patches & promote fixed findings to `verified_fixed` |
| 5 | `scan_main_branch` | Full-repo resumable audit backed by SQLite `scan_checkpoints` |
| 6 | `generate_docs` | AST-grounded docs + 5 Mermaid architecture diagrams |
| 7 | `get_blast_radius` | Callers, affected tests & impacted modules risk score |
| 8 | `run_sast` | Zero-token Tree-sitter `.scm`, `@ast-grep/napi`, `oxlint` & Secret scan |
| 9 | `propose_autofix` | Isolated git worktree patch verified by `verifyProposedPatchDiff` |
| 10 | `export_markdown` | Secret-masked report export via `safeResolveInside` |
| 11 | `generate_unit_tests` | Framework-matched unit & negative regression test generator |
| 12 | `find_circular_deps` | Import cycle detection + suggested break edges |
| 13 | `detect_layer_violations` | Architecture boundaries & Coupling Instability `Auto-Split Plans` |
| 14 | `get_symbol_call_hierarchy` | Incoming callers & outgoing callees for any AST symbol |
| 15 | `generate_sbom` | CycloneDX v1.5 / SPDX SBOM + OSV CVEs + copyleft check |
| 16 | `get_repo_pagerank_map` | Weighted PageRank architectural hubs for token optimization |
| 17 | `find_hotspots` | Cyclomatic & Cognitive complexity hotspots + churn score |
| 18 | `verify_runtime_and_tests` | Ephemeral Runtime Verification Loop, Selective Retest, Passive DAST & PR Receipt |

</details>

---

## 10. 15 家 AI 密钥库、Pollinations.ai 与 7 大开源威胁情报 API

统一管理 15 家 AI 提供商（含免密钥 Pollinations.ai 与本地大模型自动发现）加密配置档，并接入 7 个零密钥公开威胁与供应链情报接口。

```mermaid
flowchart LR
  subgraph FW["Zero-Leak Privacy & Sizing"]
    direction TB
    A1["155+ Secret Tokens, JWTs, PEM & IPs -> Redacted"]
    A2["Pre-Flight Body Sizer (<=11,000 B + Recursive Bisection)"]
  end
  subgraph RT["Hybrid Stage Router"]
    direction TB
    R1["Discovery / Debate Profile"]
    R2["Agent-2 Verifier Profile"]
    R3["Ordered fallbackChain Failover"]
  end
  subgraph AI["15 Supported Runtimes"]
    direction TB
    P1["Free Keyless: Pollinations.ai"]
    P2["OS-Encrypted BYOK: Gemini, OpenAI, Claude, Groq, DeepSeek, etc."]
    P3["Strict Air-Gap Offline: Ollama, LM Studio, llama.cpp, Jan.ai"]
  end
  subgraph SEC["7 Zero-Key Public Threat APIs (Zero Source Uploaded)"]
    direction TB
    Z1["OSV.dev + FIRST EPSS + CISA KEV + CVE.org"]
    Z2["Google deps.dev + OpenSSF Scorecard + DoH/RDAP/W3C"]
  end
  FW --> RT --> AI
  SEC --> RT
```

---

## 11. 配置文件 (`.codepulse.yml`)、自定义规则与环境变量

通过 `.codepulse.yml`、`.ast-rules/*.yml`、签名团队基线与环境变量统一规范架构分层与门禁策略。

```yaml
version: 1
audit:
  default_mode: comprehensive
  audit_depth: exhaustive_fortress
  max_tokens_per_job: 0
  max_file_size_kb: 512
  fail_on_severity: high
  exclude:
    - dist/**
    - node_modules/**
architecture:
  fail_on_cycles: true
  rules:
    - from: "apps/web/src/ui/**"
      disallow_import: "packages/core/src/db/**"
pr_review:
  auto_post_comments: false
  enable_pr_guarantee_receipt: true
  attribution: "Reviewed by CodePulse v3.2.5"
```

```yaml
# Custom zero-token .ast-rules/no-raw-innerhtml.yml
id: cp-custom-no-innerhtml-assignment
language: typescript
severity: high
category: security
message: "Avoid raw .innerHTML assignments; use textContent or sanitized helpers."
rule:
  pattern: "$EL.innerHTML = $VAL"
fix: "$EL.textContent = String($VAL)"
```

---

## 12. CI/CD 实战模板 (GitHub Actions, GitLab CI, Bitbucket & Docker)

提供适用于 GitHub Actions（SARIF + Check Runs）、GitLab CI、Bitbucket Pipelines、Docker Compose（`USER node`）与 Git 钩子的现成 YAML 模板。

```yaml
# .github/workflows/codepulse.yml — GitHub Actions PR Gate + SARIF
name: CodePulse Security Gate
on:
  pull_request:
    branches: [main]
permissions:
  contents: read
  security-events: write
jobs:
  codepulse-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Run CodePulse Hybrid AST + SAST + SARIF
        run: npx -y @codepulse-oss/cli@3.2.5 scan --target branch_diff --mode comprehensive --format sarif --out codepulse.sarif --fail-on-blocker
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - name: Upload SARIF
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: codepulse.sarif
```

```yaml
# GitLab CI Merge Request Gate (.gitlab-ci.yml)
codepulse_mr_audit:
  image: node:22-alpine
  stage: test
  script:
    - npx -y @codepulse-oss/cli@3.2.5 scan --target branch_diff --mode security --fail-on-blocker
    - npx -y @codepulse-oss/cli@3.2.5 retest
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
```

```yaml
# Self-Hosted Docker Compose Workbench (compose.yml)
services:
  codepulse:
    image: ghcr.io/codepulse-oss/codepulse:v3.2.5
    restart: unless-stopped
    ports:
      - "127.0.0.1:4310:4310"
    environment:
      CODEPULSE_HOST: 0.0.0.0
      CODEPULSE_PORT: 4310
      CODEPULSE_AUTH_TOKEN: "${CODEPULSE_AUTH_TOKEN}"
    volumes:
      - codepulse_data:/data
      - ./:/workspace:ro
volumes:
  codepulse_data:
```

---

## 13. 真实公开基准评测与自我 Dogfooding 优化实录

公开透明的可复现基准数据：多引擎真实语料库（`85.7% F1`）、28 例 CVE/OWASP Juice Shop、18 例 AACR 评估与 CodePulse 自我审计成果。

| Suite | Command | Precision | Recall | F1 Score | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| **Real-World Multi-Engine Corpus (10 Scenarios)** | `npm run benchmark:real` | **85.7%** | **85.7%** | **85.7%** | SQL/RLS, Taint, OWASP LLM, Race/IDOR, ReDoS, N+1, Secrets + safe negative controls |
| **Public CVE & OWASP Juice Shop (28 Cases)** | `npm run benchmark:public` | 100.0% | 100.0% | 100.0% | CWE-22/78/79/89/95/208/347/502/601/682/798/918/1321 across `fast`, `comprehensive`, `ultrareview` |
| **AACR Context Evaluation (18 Cases)** | `npm run benchmark` | 91.7% | 100.0% | 95.7% | AST Blast Radius saves **94%** context tokens (`556` vs `9,563`) |

Running CodePulse across its own monorepo (`CodePulse Fixes CodePulse`) resolved critical/high self-findings cleanly (`0` critical findings open, `timingSafeEqual` in `entitlements.ts`, linear ReDoS/URL/HTML hardening, and non-root `USER node` / `USER codepulse` Docker images).

---

## 14. 常见问题排查、快捷键大全与本地构建打包

涵盖 Electron、Playwright、SQLite、认证弹窗及代理问题排查方案、全量快捷键表以及本地安装包构建指南。

| Issue / Shortcut | Solution / Behavior |
| --- | --- |
| `#authModal` / GitHub `401` | Local Bearer auth (`CODEPULSE_AUTH_REQUIRED`) is isolated from upstream Git `401` (`GITHUB_AUTH_REQUIRED`); click **Close** safely. |
| Corporate/Proxy TLS (`git push`) | Set `GIT_SSL_CAINFO` / `-c http.sslBackend=openssl` cleanly so Git validates against your CA bundle. |
| Playwright live Vitals skipped | Run `npm exec --workspace=apps/web -- playwright install chromium` or `npx @codepulse-oss/cli doctor`. |
| Air-Gap + Local Ollama | Keep `http://127.0.0.1:11434` (`ollama` / `lmstudio`); Strict Air-Gap allows loopback & RFC1918 LAN models. |
| Core Shortcuts | `Ctrl+K` Palette · `Ctrl+,` Settings · `Ctrl+1..8` Tabs · `Ctrl+Shift+Z` Zen · ``Ctrl+` `` Terminal · `j/k/d/f/t/w` Diff Nav |

Full REST/SSE/WS endpoints, SQLite table schemas & deep CI guides live in the [**CodePulse Wiki**](https://github.com/codepulse-oss/CodePulse/wiki).

---

## 15. Monorepo 架构、贡献者名单与双许可治理

展示 Monorepo 子包职责、基于 `.mailmap` 的去重贡献者时序榜（`Oldest -> Newest`）、新手友好议题与双许可合规模型。

| Workspace | License | Role |
| --- | --- | --- |
| `@codepulse-oss/core` | `AGPL-3.0-only` | 36-grammar WASM AST, PageRank, SAST, SQL/RLS, Taint, LLM Top 10, Race/IDOR, SEO/GEO, Passive DAST, Checkpoints & Receipts |
| `@codepulse-oss/github` | `AGPL-3.0-only` | 6 Git Forges adapters, Device Flow, PR comments, Check Runs & shallow public cloner |
| `@codepulse-oss/mcp` & `@codepulse-oss/cli` | `AGPL-3.0-only` | 18-tool closed-loop MCP Server (`Stdio`/`HTTP`) & CLI |
| `@codepulse-oss/mcp-client-sdk` | `MIT` | Lightweight programmatic TypeScript client SDK |
| `@codepulse-oss/web` & `@codepulse-oss/desktop` | `AGPL-3.0-only` | Fastify SSE/WS Workbench (`321` i18n keys × 9 locales, 20 themes) & sandboxed Electron Desktop app |
| `extensions/*` & `infra/telemetry-worker` | `AGPL-3.0-only` | VS Code / Open VSX & JetBrains extensions + opt-in Cloudflare D1 telemetry |

- **Contributors (`Oldest -> Newest` via `.mailmap`):** View live in **Settings -> Credits & Contributors** or [`CONTRIBUTORS.md`](./CONTRIBUTORS.md) (`#1 @ymorningstar` — Creator & Lead Architect).
- **Permissive OSS Attributions:** Audited cleanly in [`NOTICE`](./NOTICE). Security vulnerabilities: see [`SECURITY.md`](./SECURITY.md). Commercial licensing: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).
