import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { LOCALES } from './i18n_readme_data.mjs';
import { SECTION_COPY } from './i18n_readme_sections.mjs';

const require = createRequire(import.meta.url);
let yamlPkg = null;
try {
  yamlPkg = require('yaml');
} catch {
  try {
    yamlPkg = require(path.resolve('packages/core/node_modules/yaml'));
  } catch {
    yamlPkg = null;
  }
}

const ROOT = process.cwd();
const FILE_BY_LANG = {
  en: 'README.md',
  ar: 'README.ar.md',
  es: 'README.es.md',
  fr: 'README.fr.md',
  de: 'README.de.md',
  zh: 'README.zh.md',
  ja: 'README.ja.md',
  pt: 'README.pt.md',
  ko: 'README.ko.md'
};

function githubSlug(heading) {
  return heading
    .replace(/[`*_~]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

function langNavBar(currentLang) {
  return Object.entries(FILE_BY_LANG)
    .map(([code, file]) => {
      const label = LOCALES[code].langName;
      return code === currentLang ? `<a href="./${file}"><strong>${label}</strong></a>` : `<a href="./${file}">${label}</a>`;
    })
    .join(' ·\n  ');
}

function buildReadme(lang) {
  const L = LOCALES[lang];
  const S = SECTION_COPY[lang];
  const lines = [];
  const push = (...items) => {
    for (const item of items) {
      if (item === undefined || item === null) continue;
      lines.push(String(item));
    }
  };

  // --- HERO ---
  push('<div align="center">', '');
  push('<img src="./docs/logo.svg" width="92" alt="CodePulse Logo" />', '');
  push(`<h1>CodePulse <code>v3.2.5</code></h1>`, '');
  push(`<p><strong>${L.tagline}</strong></p>`);
  push(`<p>${L.subTagline}</p>`, '');
  push('<p>', '  ' + langNavBar(lang), '</p>', '');

  push('<p>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CodePulse CI" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/release.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/release.yml/badge.svg?event=push" alt="Release Workflow" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/actions/workflows/codeql.yml"><img src="https://github.com/codepulse-oss/CodePulse/actions/workflows/codeql.yml/badge.svg" alt="CodeQL Security" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/codepulse-oss/CodePulse?display_name=tag&logo=github" alt="Latest Release" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases"><img src="https://img.shields.io/github/downloads/codepulse-oss/CodePulse/total?color=22c55e&logo=github" alt="GitHub Downloads" /></a>');
  push('  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/v/@codepulse-oss/cli?label=npm&logo=npm" alt="npm Version" /></a>');
  push('  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/badge/npx-%40codepulse--oss%2Fcli-0284c7?logo=npm&logoColor=white" alt="npx @codepulse-oss/cli" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/pkgs/container/codepulse"><img src="https://img.shields.io/badge/Docker-ghcr.io%2Fcodepulse--oss%2Fcodepulse-2496ED?logo=docker&logoColor=white" alt="Docker GHCR" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse"><img src="https://img.shields.io/github/stars/codepulse-oss/CodePulse?style=flat&logo=github&color=f59e0b" alt="GitHub Stars" /></a>');
  push('</p>');

  push('<p>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Windows-NSIS%20%7C%20Portable-0078D6?logo=windows&logoColor=white" alt="Windows" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x64%20DMG-000000?logo=apple&logoColor=white" alt="macOS" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/badge/Linux-AppImage%20%7C%20deb%20%7C%20rpm-FCC624?logo=linux&logoColor=black" alt="Linux" /></a>');
  push('  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code%20%2F%20Cursor-Extension%203.2.5-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code Extension" /></a>');
  push('  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-18%20Tools%20(Stdio%20%2B%20HTTP)-0ea5e9" alt="18 MCP Tools" /></a>');
  push('  <img src="https://img.shields.io/badge/9%20Languages-EN%20%7C%20AR%20%7C%20ES%20%7C%20FR%20%7C%20DE%20%7C%20ZH%20%7C%20JA%20%7C%20PT%20%7C%20KO-7c3aed" alt="9 Languages" />');
  push('</p>');

  push('<p>');
  push('  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.0-339933?logo=nodedotjs&logoColor=white" alt="Node >=22" />');
  push('  <a href="./benchmarks/run-real-world-bench.ts"><img src="https://img.shields.io/badge/Real--World%20Bench-85.7%25%20F1-10b981" alt="Honest Real-World Corpus Benchmark 85.7% F1" /></a>');
  push('  <a href="https://github.com/codepulse-oss/CodePulse/releases/latest"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/codepulse-oss/CodePulse/main/docs/badges/virustotal.json" alt="VirusTotal Windows Verification" /></a>');
  push('  <a href="./docs/RELEASE_SIGNING.md"><img src="https://img.shields.io/badge/SLSA-Build%20Provenance-16a34a?logo=github&logoColor=white" alt="SLSA Build Provenance" /></a>');
  push('  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" /></a>');
  push('  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Templates-MIT-10b981.svg" alt="SDK & Templates: MIT" /></a>');
  push('</p>');

  push('<p>');
  const urls = [
    'https://github.com/codepulse-oss/CodePulse/releases/latest',
    './docs/sample-report/index.html',
    'https://github.com/codepulse-oss/CodePulse/wiki',
    'https://github.com/apps/codepulsebot',
    'https://github.com/codepulse-oss/CodePulse/blob/main/PRIVACY.md',
    'https://github.com/codepulse-oss/CodePulse/blob/main/TERMS.md',
    'https://github.com/codepulse-oss/CodePulse'
  ];
  push('  ' + L.heroQuickLinks.map((lbl, idx) => `<a href="${urls[idx]}"><strong>${lbl}</strong></a>`).join(' ·\n  ') + ' ·\n  <a href="https://codepulse-oss.github.io/CodePulse/"><strong>Live Site</strong></a>');
  push('</p>', '<br />');
  push('<img src="./docs/demo.gif" width="92%" alt="CodePulse v3.2.5 Live Walkthrough" />');
  push(`<p><em>${L.demoCaption}</em> · <a href="./docs/sample-report/index.html"><strong>${L.sampleReportLabel}</strong></a></p>`);
  push('</div>', '', '---', '');

  // --- WHAT'S NEW IN v3.2.5 ---
  push(`## ${L.whatsNewTitle}`, '', L.whatsNewLead, '');
  push('1. **Permanent Zero-Loop Windows Auto-Updater (`disableDifferentialDownload` + Fallback & Cancel):**');
  push('   Disables broken `.blockmap` CDN range restarts, stops `versionPill` / background checks from clobbering active downloads, inspects `GITHUB_RELEASES_API` when `latest.yml` returns `404` mid-upload instead of falsely reporting `up-to-date`, purges stale `temp-*` partials cleanly, enforces failed-download cooldown, and adds in-banner `Cancel` control.', '');
  push('2. **Studio UI Polish: Standalone Onboarding Tour CTA, Theme-Matched Search Boxes & Refined Badges:**');
  push('   Removes the Settings header `All changes saved` pill while keeping silent background auto-save, makes `Interactive Button Tour (9 Steps)` Step 5\'s sole primary CTA, themes all `type="search"`/`url`/`email` inputs cleanly across all 20 dark & light themes (`::-webkit-search-cancel-button` hidden + leading search SVG), and refines `.tab-count-badge` pills (`999+` support + sleek dot indicator).', '');
  push('3. **10/10 Sequential Flagship READMEs Across All 9 Languages:**');
  push('   Renumbers sections strictly `1..15` with zero gaps, aligns every `Table of Contents` `#anchor` with GitHub\'s exact slug rules (preserving `_` and `--`), closes all YAML fences cleanly with explicit `sarif_file`, and enforces automated fence & TOC link gates in tests.', '');
  L.whatsNewItems.slice(0, 2).forEach(([title, desc], idx) => {
    push(`${idx + 4}. **${title}:**`, `   ${desc}`, '');
  });

  const sections = [
    L.sec1Title,
    L.sec2Title,
    L.sec3Title,
    L.sec4Title,
    L.sec5Title,
    L.sec6Title,
    L.sec7Title,
    L.sec8Title,
    L.sec9Title,
    L.sec10Title,
    L.sec12Title,
    L.sec13Title,
    L.sec17Title,
    L.sec18Title,
    L.sec19Title
  ];
  push('---', '', `## ${L.tocTitle}`, '');
  sections.forEach((secTitle) => push(`- [${secTitle}](#${githubSlug(secTitle)})`));
  push('', '---', '');

  // --- SECTION 1: WHY & QUICKSTART ---
  push(`## ${L.sec1Title}`, '', L.sec1Body, '');
  push('```bash');
  push('# 1. Initialize .codepulse.yml, GitHub SARIF gate, signed baseline & staged git hook');
  push('npx -y @codepulse-oss/cli@3 init');
  push('');
  push('# 2. Zero-token local deterministic SAST + AST check on uncommitted changes');
  push('npx -y @codepulse-oss/cli@3 scan --target local_uncommitted --mode fast');
  push('');
  push('# 3. Unlimited 7-Stage Exhaustive Fortress audit with resumable SQLite checkpoints');
  push('npx -y @codepulse-oss/cli@3 scan --target main_full --mode comprehensive --depth exhaustive_fortress');
  push('');
  push('# 4. Audit any public PR/MR across GitHub, GitLab, or Bitbucket without cloning manually');
  push('npx -y @codepulse-oss/cli@3 scan https://github.com/owner/repo/pull/123 --mode debate');
  push('');
  push('# 5. Diff-Aware Selective Retest, Ephemeral Runtime Loop & Interactive Cockpit UI');
  push('npx -y @codepulse-oss/cli@3 retest');
  push('npx -y @codepulse-oss/cli@3 verify-runtime --url http://127.0.0.1:4310');
  push('npx -y @codepulse-oss/cli@3 ui');
  push('```', '');

  push('### Release Timeline (`v1.0.0` -> `v3.2.5`)', '');
  push('| Release | Key Engineering Milestones |');
  push('| --- | --- |');
  push('| `v3.2.5` | Permanent zero-loop Windows Auto-Updater (`disableDifferentialDownload`, `404 latest.yml` API fallback, download `Cancel` + partial cleanup), standalone Onboarding Tour CTA, theme-matched search inputs across 20 themes, crisp `1..15` sequential 9-language READMEs with fixed YAML fences & exact TOC anchors, and live running-PC acceptance |');
  push('| `v3.2.4` | Truly Unlimited `∞`-Scale streaming (`>2MB` files + paginated `120`-item cross-module synthesis), PR diff-scoping fix, 2-row Desktop Studio Header, inline `#findingsToolbar` select pills, accessible `Shortcuts (?)` trigger, live GitHub PR `#4` Bot Review + Closed-Loop Auto-Fix acceptance, & `0` open CodeQL alerts |');
  push('| `v3.2.3` | Green `release.yml` & cobalt `npx` badges, `180s` VirusTotal polling + auto hash linking, Gradle `8.12` + `.github/workflows/codeql.yml` hardening, automated Pages/Homebrew/Scoop deployment, 8-tab notification badges, physical-modeled acoustic Sound FX + instant audition, global Settings Auto-Save, `Keyboard Shortcuts` pane, Cache/Factory Reset, and concise 9-language flagship READMEs |');
  push('| `v3.2.2` | Obsidian Studio 10/10 polish, Unified Frameless Desktop Chrome, Windows auto-updater failure loop guard (`updater-state.json` & Portable fallback), 7-Stage Unlimited telemetry (`Stages: 7/7`), pre-flight `11,000`B `pollinations-free` bisector, 9 new security/supply-chain rules, self-dogfooding calibration (`0` critical), and `codepulse-oss/CodePulse` migration |');
  push('| `v3.2.1` | Universal 6 Git Forges (GitHub, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo/Codeberg, Generic Git), Smart Hybrid AI Stage Routing + `fallbackChain`, Web Audio Sound FX Studio, 9-Step Spotlight Tour, live Electron zoom & `$0` IDE/MCP/OS/CI manifests |');
  push('| `v3.2.0` | Exhaustive Fortress (zero `10k`/`30`-cap cutoffs), SQL/RLS & blind-spot security scanners, `test-suite` mode (`CP-TEST-GAP`), Ephemeral Runtime Loop, SHA-256 `PR Guarantee Receipt`, `@xterm/xterm` allowlisted terminal, `#authModal` fix, 18 MCP tools, 9 languages & `Oldest -> Newest` Credits registry |');
  push('| `v3.1.0` – `v3.1.7` | Calm 2-Column Studio, 20 themes (`Sakura Pink` & `Blush Rose Light`), Dual SEO/GEO/Desktop+Mobile Vitals + Passive DAST, 15-provider Vault + keyless `Pollinations.ai`, 7 zero-key threat/web APIs, SLSA Provenance, PageRank RepoMap & 6-stage Onboarding |');
  push('| `v1.0.0` – `v3.0.0` | 36-grammar `web-tree-sitter` AST Blast Radius, `@pierre/diffs`, lazy Monaco, Apache ECharts, SARIF v2.1.0, Privacy Firewall, Compliance packs (`OWASP ASVS`, `PCI-DSS`, `HIPAA`) & Electron Desktop |');
  push('', '---', '');

  // --- SECTION 2: 7-STAGE PIPELINE + ARCHITECTURE DIAGRAM #1 ---
  push(`## ${L.sec2Title}`, '', S.archIntro, '', L.sec2Body, '');
  push('```mermaid');
  push('flowchart LR');
  push('  subgraph IN["1. Input Surfaces"]');
  push('    direction TB');
  push('    I1["Frameless Desktop & Web Cockpit"]');
  push('    I2["CLI npx & Staged Git Hooks"]');
  push('    I3["6 Git Forges: GH / GL / BB / AZDO / Gitea"]');
  push('    I4["18 MCP Tools (Stdio + Streamable HTTP)"]');
  push('  end');
  push('  subgraph IDX["2. Ingestion & Graph Indexer"]');
  push('    direction TB');
  push('    G1["Shallow Cloner (--depth 1, 480s)"]');
  push('    G2["36 Tree-sitter WASM + SQL Extractor"]');
  push('    G3["Weighted PageRank & 4-Hop Reachability"]');
  push('    G4["SQLite scan_checkpoints (Resumable)"]');
  push('  end');
  push('  subgraph PIPE["3. 7-Stage Unlimited Fortress Pipeline"]');
  push('    direction TB');
  push('    S1["Stage 1-2: Supply Chain (OSV/KEV/EPSS) + SAST, SQL/RLS, Taint & LLM Top 10"]');
  push('    S2["Stage 3: Semantic [Lnnn] Overlapping Chunks (Zero 10k Cap)"]');
  push('    S3["Stage 4-5: Dual-Persona 2A/2B AI + Cross-Module & Git Temporal"]');
  push('    S4["Stage 6-7: Chunked Agent-2 Verifier + Variant Hunter + Runtime/Test Gate"]');
  push('  end');
  push('  subgraph OUT["4. Verified Outcomes & Remediation"]');
  push('    direction TB');
  push('    O1["8-Tab Cockpit + Live Tab Badges"]');
  push('    O2["Inline Forge PR Review + SARIF + HTML"]');
  push('    O3["Worktree Auto-Fix + fix-review + Snapshots"]');
  push('    O4["SHA-256 PR Guarantee Receipt"]');
  push('  end');
  push('  IN --> IDX --> PIPE --> OUT');
  push('```', '');

  push('| Mechanism | Legacy (`<=3.1.x`) | `v3.2.5` Unlimited 7-Stage Engine | Source Module |');
  push('| --- | --- | --- | --- |');
  push('| File & diff chunking | `10,000`-char cutoff | Overlapping `250`-line (`20` overlap, `[Lnnn]`) chunks — zero cutoff | `packages/core/src/review/pipeline-stages.ts` |');
  push('| Pre-flight `Pollinations.ai` sizing | Occasional `HTTP 413` | Pre-flight `<= 11,000`B JSON body ceiling + recursive bisection | `packages/core/src/ai/provider.ts` |');
  push('| Stage-2 & Stage-4 validation | Single prompt / `30`-item cap | Dual-Persona `2A`/`2B` (4 AST turns) + chunked Agent-2 (`25/batch`) | `packages/core/src/review/pipeline-stages.ts` |');
  push('| Recovery & scale telemetry | Full restart on interrupt | SQLite `scan_checkpoints` + `Stages: 7/7`, `filesPerMin`, `stageTimings` | `packages/core/src/audit/main-scanner.ts` |');
  push('', '---', '');

  // --- SECTION 3: EXPLICIT NAMED COMPETITOR MATRIX ---
  push(`## ${L.sec3Title}`, '', S.matrixIntro, '');
  push('| Capability | CodePulse `v3.2.5` | CodeRabbit | SonarQube / SonarCloud | Semgrep | Snyk | GitHub Copilot Code Review |');
  push('| --- | --- | --- | --- | --- | --- | --- |');
  push('| **100% Local-First & Air-Gap** | Yes (Electron/SQLite/Ollama) | No (Cloud SaaS) | Self-hosted Server or Cloud | CLI Local / Cloud Platform | Cloud / Partial CLI | No (Cloud Hosted) |');
  push('| **Zero-Cost Built-In Keyless AI** | Yes (`Pollinations.ai`) + 15 BYOK | Paid SaaS Tiers | Paid AI Add-ons | Paid Assistant Tiers | Paid DeepCode AI | Paid Copilot Seat |');
  push('| **Truly Unlimited `∞`-Scale (`∞` Files · `∞` Lines · Zero Cutoff)** | Yes (`[Lnnn]`, Streaming + Checkpoints) | PR Diff Focus | Whole-Repo SAST | Rule-Based Files | Rule-Based Files | PR Diff Context Window |');
  push('| **36-Grammar WASM + PageRank** | Yes (Offline Bundled) | Cloud AST Context | Multi-Lang Analyzers | Pattern AST Rules | Proprietary Engine | GitHub Graph Only |');
  push('| **SQL/RLS + Cross-File Taint + LLM** | Built-in (`CP-SQL/TAINT/LLM`) | General AI Prompts | Taint in Paid Editions | Pro Engine Rules | Snyk Code Only | Prompt-Dependent |');
  push('| **Dual SEO/GEO + Vitals + DAST** | Built-in (`Ctrl+5`) | No | No | No | Separate Web Tools | No |');
  push('| **Verified Auto-Fix & PR Receipt** | Worktree + `fix-review` + SHA-256 | AI Suggestions | Manual Fixes | Autofix Rules | Upgrade PRs | Patch Suggestions |');
  push('| **Safe In-App Terminal (`@xterm`)** | Yes (Allowlisted `cwd`) | No | No | No | No | IDE Only |');
  push('| **18 MCP Tools (Stdio + HTTP)** | Built-in (18 Tools + SDK) | No | Community Only | MCP Beta | MCP CLI Bridge | Copilot Extensions |');
  push('| **6 Git Forges + 9 Languages** | GH, GL, BB, AZDO, Gitea + 9 UIs | GH, GL, BB, AZDO | GH, GL, BB, AZDO | GH, GL, BB | GH, GL, BB, AZDO | GitHub Only |');
  push('| **Open License & Price** | `AGPL-3.0` Core / `MIT` SDK (`$0`) | Proprietary Paid | LGPL Community / Paid | LGPL / Proprietary Pro | Proprietary Paid | Proprietary Paid |');
  push('', '---', '');

  // --- SECTION 4: INSTALLATION ---
  push(`## ${L.sec4Title}`, '', S.installIntro, '');
  push('| Platform | Recommended Install Command / Artifact | Details |');
  push('| --- | --- | --- |');
  push('| **Zero-Install CLI / UI / MCP** | `npx -y @codepulse-oss/cli@3.2.5 ui` | Launches Cockpit + `/mcp` HTTP + local SQLite Vault |');
  push('| **Windows (`x64`)** | `winget install CodePulse.CodePulse` or `scoop bucket add codepulse https://github.com/codepulse-oss/scoop-codepulse; scoop install codepulse/codepulse` | `CodePulse-Setup-3.2.5-x64.exe` (NSIS + Loop-Guarded Auto-Updater) & `CodePulse-Portable-3.2.5-x64.exe` |');
  push('| **macOS (`arm64` & `x64`)** | `brew tap codepulse-oss/codepulse && brew install --cask codepulse` | Signed/hashed `CodePulse-3.2.5-arm64.dmg` & `CodePulse-3.2.5-x64.dmg` |');
  push('| **Linux (`x64`)** | `sudo apt install ./CodePulse-3.2.5-amd64.deb` / `.rpm` / `.AppImage` | AppStream `.metainfo.xml`, Snap & Arch `PKGBUILD` included |');
  push('| **Docker (`USER node`)** | `docker run -d -p 4310:4310 -v codepulse-data:/data ghcr.io/codepulse-oss/codepulse:v3.2.5` | Multi-arch (`amd64`/`arm64`) non-root hardened image |');
  push('| **IDEs (VS Code / Cursor / JetBrains)** | `extensions/vscode-codepulse` (Open VSX) & `extensions/jetbrains-codepulse` | Inline SAST diagnostics & 1-click scan triggers |');
  push('', '---', '');

  // --- SECTION 5: COCKPIT + RUNTIME DIAGRAM #3 ---
  push(`## ${L.sec5Title}`, '', S.cockpitIntro, '');
  push('- **Unified Frameless Studio Window & Chrome:** Integrated `File / Edit / Scan / View / Window / Help` menubar, desktop Min/Max/Close window buttons, custom theme-aware frosted `<select>` controls (`custom-select.ts`), **20 Designer Themes** (16 Dark incl. `Sakura Pink`, 4 Light incl. `Blush Rose Light`), and **9 Complete Languages** (`EN`, `AR` RTL, `ES`, `FR`, `DE`, `ZH`, `JA`, `PT`, `KO` — `321` parity-checked keys).');
  push('- **8 Auto-Hydrated Tabs + Live Notification Badges:** Dynamic count pills across `Findings & Code`, `Blast Radius Graph`, `Main Audit`, `Security Trends`, `SEO/GEO/Vitals`, `Project Docs`, `Rules & Hooks`, and `Agent Bridge (18)` with unvisited pop highlights.');
  push('- **Natural Acoustic Sound FX Studio + Instant Audition:** Multi-layered low-pass (`1.6–2.8 kHz`) + studio `ConvolverNode` reverb audio cues (`Warm Wood Marimba`, `Soft Raindrop Glass`, `Minimal Tactile Click`, `Warm Analog Chime`), plus Comedy/Cringe (`Clown Wah-Wah`, `Rubber Duck Quack`, `Cringe Boom`) and Creepy/Horror (`Ghost Theremin`, `Horror Sting`, `Alien UFO Warp`) presets with automatic audition on selection.');
  push('- **20 Designer Themes:** `obsidian` (default), `slate`, `nord`, `tokyo`, `emerald`, `rose`, `dracula`, `amber`, `pink` (Sakura Pink), `catppuccin`, `gruvbox`, `synthwave`, `ocean`, `forest`, `crimson`, `solarized`, `contrast`, `light`, `paper`, `blush` (Blush Rose Light).');
  push('- **Silent Settings Auto-Save, Shortcuts & Data Controls:** Background auto-save persistence, searchable `Keyboard Shortcuts` pane (`Shortcuts (?)` toolbar button), in-Settings `Zen Focus` switch, `Reduced Motion` bypass, theme-matched search inputs, and CSRF-guarded `Clear Cache`, `Purge History`, & `Factory Reset`.', '');

  push('```mermaid');
  push('flowchart LR');
  push('  subgraph UI["Cockpit Workbench & UX Studio"]');
  push('    direction TB');
  push('    TABS["8 Auto-Hydrated Tabs + Notification Badges"]');
  push('    SET["Auto-Save Settings · 20 Themes · 9 Languages · Sound FX"]');
  push('    DIFF["@pierre/diffs Split/Unified + Vim Keys (j/k/d/f/t/w)"]');
  push('  end');
  push('  subgraph LOOP["Closed-Loop Local Verification"]');
  push('    direction TB');
  push('    TERM["@xterm/xterm Allowlisted Terminal (shell: false)"]');
  push('    FIX["Worktree Auto-Fix + fix-review + Pre-Fix Snapshots"]');
  push('    RET["codepulse retest (AST Blast-Radius Scope)"]');
  push('    RUN["codepulse verify-runtime + Passive DAST"]');
  push('  end');
  push('  subgraph GATE["Cryptographic Proof"]');
  push('    direction TB');
  push('    VAL["Revalidate -> verified_fixed"]');
  push('    REC["SHA-256 PR Guarantee Receipt & SARIF v2.1.0"]');
  push('  end');
  push('  UI --> LOOP --> GATE');
  push('```', '', '---', '');

  // --- SECTION 6: SCAN MODES & COMMANDS ---
  push(`## ${L.sec6Title}`, '', S.modesIntro, '');
  push('| Mode / Command | Flag / Trigger | Purpose & Engines Executed |');
  push('| --- | --- | --- |');
  push('| `comprehensive` | `--mode comprehensive --depth exhaustive_fortress` | All 7 Fortress stages: 36-grammar AST, SQL/RLS, Taint, LLM Top 10, Race/IDOR, Data Integrity, OSV/KEV/EPSS, Dual-Persona AI, Agent-2 Verifier, Variant Hunter & `test-suite` |');
  push('| `test-suite` & `retest` | `--mode test-suite` / `codepulse retest` | Detects untested risk modules (`CP-TEST-GAP`), weak assertions, & runs only AST-impacted tests on git diffs |');
  push('| `verify-runtime` | `codepulse verify-runtime --url <url>` | Starts ephemeral server check, runs targeted tests + Playwright A11y + Passive DAST |');
  push('| `security` / `adversarial` | `--mode security` / `--mode adversarial` | Deep OWASP, TOCTOU races, IDOR, 155+ secrets + git time-machine, & CISA KEV CVEs |');
  push('| `debate` / `ultrareview` | `--mode debate` / `--mode ultrareview` | Two-persona `Finder` vs `Skeptic` + Judge debate or autonomous AST tool-calling agent loop |');
  push('| `seo-geo` | `--mode seo-geo --live-url <url>` | Source SEO/GEO + Desktop (`1440×900`) & Mobile (`390×844`) Vitals + AI Bot Matrix + DoH/RDAP + Passive DAST |');
  push('| `fast` & `hook run` | `--mode fast` / `codepulse hook run` | Zero-token deterministic Tree-sitter `.scm`, `@ast-grep/napi`, `oxlint` & Secrets pre-commit gate |');
  push('| `docs` & `receipt` | `codepulse docs` / `codepulse receipt <jobId>` | AST-grounded architecture docs (5 Mermaid diagrams) + SHA-256 PR Guarantee Receipt |');
  push('', '---', '');

  // --- SECTION 7: 36 TREE-SITTER GRAMMARS & BLIND-SPOT DETECTORS ---
  push(`## ${L.sec7Title}`, '', S.grammarsIntro, '');
  push('**Exact 36 Bundled `.wasm` Grammars (`tree-sitter-wasms`):** `bash`, `c`, `c_sharp`, `cpp`, `css` (`.scss`), `dart`, `elisp`, `elixir`, `elm`, `embedded_template` (`.erb`/`.ejs`), `go`, `html`, `java`, `javascript` (`.jsx`/`.mjs`/`.cjs`), `json`, `kotlin`, `lua`, `objc`, `ocaml`, `php`, `python`, `ql`, `rescript`, `ruby`, `rust`, `scala`, `solidity`, `swift`, `systemrdl`, `tlaplus`, `toml`, `tsx`, `typescript` (`.mts`/`.cts`), `vue`, `yaml`, `zig` (+ `.sql` Postgres/Supabase RLS extractor).');
  push('');
  push('| Blind-Spot Engine (`packages/core/src/audit/`) | Rule Prefixes | Key Detections |');
  push('| --- | --- | --- |');
  push('| `sql-rls-auditor.ts` | `CP-SQL-*`, `CP-RLS-*` | Tables without `ENABLE ROW LEVEL SECURITY`, `USING (true)` policies, `SECURITY DEFINER` RPCs missing `search_path` |');
  push('| `data-integrity-scanner.ts` | `CP-INT-*`, `CP-TX-*` | Multi-write mutations lacking DB transactions, `.limit()` aggregation under-counting, uninvalidated caches |');
  push('| `taint-tracker.ts` | `CP-TAINT-*` | Cross-file Source-to-Sink flow (`req.*` -> SQLi / `exec` / SSRF / Path Traversal) |');
  push('| `llm-security-scanner.ts` | `CP-LLM-*` | OWASP LLM Top 10 (2025): prompt injection, unescaped LLM output HTML, unapproved tool execution |');
  push('| `logic-race-idor-scanner.ts` | `CP-RACE-*`, `CP-IDOR-*` | TOCTOU wallet/quota races missing atomic locks & route lookups lacking ownership checks |');
  push('| `extended-detectors.ts` | `CP-SEC-*`, `CP-SUPPLY-*`, `CP-PERF-*` | Tracked `.env` files, suspicious `package.json` install scripts, WS auth gaps, GraphQL depth/introspection, SSRF redirect follow, Prototype Pollution, N+1 loops, EventEmitter leaks & ReDoS |');
  push('');
  push('<details><summary><strong>Expand Full 36 Bundled Tree-sitter Grammar Extension Table</strong></summary>', '');
  push('| # | Grammar ID | Extensions | # | Grammar ID | Extensions |');
  push('| ---: | --- | --- | ---: | --- | --- |');
  const gRows = [
    ['1', '`bash`', '`.sh`, `.bash`', '19', '`ocaml`', '`.ml`, `.mli`'],
    ['2', '`c`', '`.c`, `.h`', '20', '`php`', '`.php`'],
    ['3', '`c_sharp`', '`.cs`', '21', '`python`', '`.py`'],
    ['4', '`cpp`', '`.cpp`, `.cc`, `.hpp`, `.cxx`', '22', '`ql`', '`.ql`, `.qll`'],
    ['5', '`css`', '`.css`, `.scss`', '23', '`rescript`', '`.res`, `.resi`'],
    ['6', '`dart`', '`.dart`', '24', '`ruby`', '`.rb`'],
    ['7', '`elisp`', '`.el`', '25', '`rust`', '`.rs`'],
    ['8', '`elixir`', '`.ex`, `.exs`', '26', '`scala`', '`.scala`'],
    ['9', '`elm`', '`.elm`', '27', '`solidity`', '`.sol`'],
    ['10', '`embedded_template`', '`.erb`, `.ejs`', '28', '`swift`', '`.swift`'],
    ['11', '`go`', '`.go`', '29', '`systemrdl`', '`.rdl`'],
    ['12', '`html`', '`.html`, `.htm`', '30', '`tlaplus`', '`.tla`'],
    ['13', '`java`', '`.java`', '31', '`toml`', '`.toml`'],
    ['14', '`javascript`', '`.js`, `.mjs`, `.cjs`, `.jsx`', '32', '`tsx`', '`.tsx`'],
    ['15', '`json`', '`.json`', '33', '`typescript`', '`.ts`, `.mts`, `.cts`'],
    ['16', '`kotlin`', '`.kt`, `.kts`', '34', '`vue`', '`.vue`'],
    ['17', '`lua`', '`.lua`', '35', '`yaml`', '`.yml`, `.yaml`'],
    ['18', '`objc`', '`.m`, `.mm`', '36', '`zig`', '`.zig`']
  ];
  gRows.forEach((r) => push(`| ${r.join(' | ')} |`));
  push('', '</details>', '', '---', '');

  // --- SECTION 8: DUAL SEO/GEO/PASSIVE DAST ---
  push(`## ${L.sec8Title}`, '', S.seoIntro, '');
  push('- **Desktop (`1440×900`) & Mobile (`390×844`) Vitals:** `LCP` (exact element & URL), `CLS`, `INP/TBT`, `FCP`, `TTFB`, render-blocking tags & oversized images.');
  push('- **GEO & AI Crawlers:** Inspects `/llms.txt`, `/llms-full.txt`, Schema.org JSON-LD `@graph`, CSR delta, and 8 bots (`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `Claude-Web`, `PerplexityBot`, `Google-Extended`, `CCBot`, `Applebot-Extended`).');
  push('- **Read-Only Passive DAST & Public Web Intel:** Checks `CSP`, `HSTS`, wildcard CORS, insecure cookies, exposed `.env`/`.git`, vulnerable JS libs (`jQuery`/`Lodash`/`Bootstrap`/`React`), Google DoH (`SPF`/`DMARC`/`CAA`), `RDAP.org` expiry, and W3C Nu.', '', '---', '');

  // --- SECTION 9: CLI, 18 MCP TOOLS, 6 GIT FORGES & SDK ---
  push(`## ${L.sec9Title}`, '', S.cliMcpIntro, '');
  push('```json');
  push(JSON.stringify({ mcpServers: { codepulse: { command: 'npx', args: ['-y', '@codepulse-oss/cli@3.2.5', 'mcp', '--stdio'] } } }, null, 2));
  push('```', '');
  push('- **Universal 6 Git Forges:** GitHub Cloud/Enterprise (`@codepulsebot`), GitLab Cloud/Self-Hosted, Bitbucket Cloud/Data Center, Azure DevOps (`api-version=7.1`), Gitea / Forgejo / Codeberg, and Private SSH/HTTPS Git.');
  push('- **Programmatic MIT SDK:** `import { CodePulseHttpClient } from "@codepulse-oss/mcp-client-sdk";`');
  push('');
  push('<details><summary><strong>Expand All 18 Closed-Loop MCP Tools</strong></summary>', '');
  push('| # | Tool Name | Purpose |');
  push('| ---: | --- | --- |');
  const mcpSummary = [
    ['1', '`start_scan`', 'Start queue scan (`target`, `mode`, `auditDepth`: `standard`\\|`exhaustive_fortress`)'],
    ['2', '`wait_for_scan`', 'Event-driven completion await without polling loops'],
    ['3', '`get_scan_result`', 'Fetch verified findings, taint trails, `architectureSplitPlan` & telemetry'],
    ['4', '`revalidate_findings`', 'Verify patches & promote fixed findings to `verified_fixed`'],
    ['5', '`scan_main_branch`', 'Full-repo resumable audit backed by SQLite `scan_checkpoints`'],
    ['6', '`generate_docs`', 'AST-grounded docs + 5 Mermaid architecture diagrams'],
    ['7', '`get_blast_radius`', 'Callers, affected tests & impacted modules risk score'],
    ['8', '`run_sast`', 'Zero-token Tree-sitter `.scm`, `@ast-grep/napi`, `oxlint` & Secret scan'],
    ['9', '`propose_autofix`', 'Isolated git worktree patch verified by `verifyProposedPatchDiff`'],
    ['10', '`export_markdown`', 'Secret-masked report export via `safeResolveInside`'],
    ['11', '`generate_unit_tests`', 'Framework-matched unit & negative regression test generator'],
    ['12', '`find_circular_deps`', 'Import cycle detection + suggested break edges'],
    ['13', '`detect_layer_violations`', 'Architecture boundaries & Coupling Instability `Auto-Split Plans`'],
    ['14', '`get_symbol_call_hierarchy`', 'Incoming callers & outgoing callees for any AST symbol'],
    ['15', '`generate_sbom`', 'CycloneDX v1.5 / SPDX SBOM + OSV CVEs + copyleft check'],
    ['16', '`get_repo_pagerank_map`', 'Weighted PageRank architectural hubs for token optimization'],
    ['17', '`find_hotspots`', 'Cyclomatic & Cognitive complexity hotspots + churn score'],
    ['18', '`verify_runtime_and_tests`', 'Ephemeral Runtime Verification Loop, Selective Retest, Passive DAST & PR Receipt']
  ];
  mcpSummary.forEach((r) => push(`| ${r.join(' | ')} |`));
  push('', '</details>', '', '---', '');

  // --- SECTION 10: 15 AI PROVIDERS, PRIVACY FIREWALL & DIAGRAM #2 ---
  push(`## ${L.sec10Title}`, '', S.vaultIntro, '');
  push('```mermaid');
  push('flowchart LR');
  push('  subgraph FW["Zero-Leak Privacy & Sizing"]');
  push('    direction TB');
  push('    A1["155+ Secret Tokens, JWTs, PEM & IPs -> Redacted"]');
  push('    A2["Pre-Flight Body Sizer (<=11,000 B + Recursive Bisection)"]');
  push('  end');
  push('  subgraph RT["Hybrid Stage Router"]');
  push('    direction TB');
  push('    R1["Discovery / Debate Profile"]');
  push('    R2["Agent-2 Verifier Profile"]');
  push('    R3["Ordered fallbackChain Failover"]');
  push('  end');
  push('  subgraph AI["15 Supported Runtimes"]');
  push('    direction TB');
  push('    P1["Free Keyless: Pollinations.ai"]');
  push('    P2["OS-Encrypted BYOK: Gemini, OpenAI, Claude, Groq, DeepSeek, etc."]');
  push('    P3["Strict Air-Gap Offline: Ollama, LM Studio, llama.cpp, Jan.ai"]');
  push('  end');
  push('  subgraph SEC["7 Zero-Key Public Threat APIs (Zero Source Uploaded)"]');
  push('    direction TB');
  push('    Z1["OSV.dev + FIRST EPSS + CISA KEV + CVE.org"]');
  push('    Z2["Google deps.dev + OpenSSF Scorecard + DoH/RDAP/W3C"]');
  push('  end');
  push('  FW --> RT --> AI');
  push('  SEC --> RT');
  push('```', '', '---', '');

  // --- SECTION 11: CONFIGURATION (.codepulse.yml & RULES) ---
  push(`## ${L.sec12Title}`, '', S.configIntro, '');
  push('```yaml');
  push('version: 1');
  push('audit:');
  push('  default_mode: comprehensive');
  push('  audit_depth: exhaustive_fortress');
  push('  max_tokens_per_job: 0');
  push('  max_file_size_kb: 512');
  push('  fail_on_severity: high');
  push('  exclude:');
  push('    - dist/**');
  push('    - node_modules/**');
  push('architecture:');
  push('  fail_on_cycles: true');
  push('  rules:');
  push('    - from: "apps/web/src/ui/**"');
  push('      disallow_import: "packages/core/src/db/**"');
  push('pr_review:');
  push('  auto_post_comments: false');
  push('  enable_pr_guarantee_receipt: true');
  push('  attribution: "Reviewed by CodePulse v3.2.5"');
  push('```', '');
  push('```yaml');
  push('# Custom zero-token .ast-rules/no-raw-innerhtml.yml');
  push('id: cp-custom-no-innerhtml-assignment');
  push('language: typescript');
  push('severity: high');
  push('category: security');
  push('message: "Avoid raw .innerHTML assignments; use textContent or sanitized helpers."');
  push('rule:');
  push('  pattern: "$EL.innerHTML = $VAL"');
  push('fix: "$EL.textContent = String($VAL)"');
  push('```', '', '---', '');

  // --- SECTION 12: CI/CD COOKBOOK ---
  push(`## ${L.sec13Title}`, '', S.cicdIntro, '');
  push('```yaml');
  push('# .github/workflows/codepulse.yml — GitHub Actions PR Gate + SARIF');
  push('name: CodePulse Security Gate');
  push('on:');
  push('  pull_request:');
  push('    branches: [main]');
  push('permissions:');
  push('  contents: read');
  push('  security-events: write');
  push('jobs:');
  push('  codepulse-audit:');
  push('    runs-on: ubuntu-latest');
  push('    steps:');
  push('      - uses: actions/checkout@v4');
  push('        with:');
  push('          fetch-depth: 0');
  push('      - uses: actions/setup-node@v4');
  push('        with:');
  push('          node-version: "22"');
  push('      - name: Run CodePulse Hybrid AST + SAST + SARIF');
  push('        run: npx -y @codepulse-oss/cli@3.2.5 scan --target branch_diff --mode comprehensive --format sarif --out codepulse.sarif --fail-on-blocker');
  push('        env:');
  push('          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
  push('      - name: Upload SARIF');
  push('        if: always()');
  push('        uses: github/codeql-action/upload-sarif@v3');
  push('        with:');
  push('          sarif_file: codepulse.sarif');
  push('```', '');
  push('```yaml');
  push('# GitLab CI Merge Request Gate (.gitlab-ci.yml)');
  push('codepulse_mr_audit:');
  push('  image: node:22-alpine');
  push('  stage: test');
  push('  script:');
  push('    - npx -y @codepulse-oss/cli@3.2.5 scan --target branch_diff --mode security --fail-on-blocker');
  push('    - npx -y @codepulse-oss/cli@3.2.5 retest');
  push('  rules:');
  push('    - if: $CI_PIPELINE_SOURCE == "merge_request_event"');
  push('```', '');
  push('```yaml');
  push('# Self-Hosted Docker Compose Workbench (compose.yml)');
  push('services:');
  push('  codepulse:');
  push('    image: ghcr.io/codepulse-oss/codepulse:v3.2.5');
  push('    restart: unless-stopped');
  push('    ports:');
  push('      - "127.0.0.1:4310:4310"');
  push('    environment:');
  push('      CODEPULSE_HOST: 0.0.0.0');
  push('      CODEPULSE_PORT: 4310');
  push('      CODEPULSE_AUTH_TOKEN: "${CODEPULSE_AUTH_TOKEN}"');
  push('    volumes:');
  push('      - codepulse_data:/data');
  push('      - ./:/workspace:ro');
  push('volumes:');
  push('  codepulse_data:');
  push('```', '', '---', '');

  // --- SECTION 13: BENCHMARKS & SELF-DOGFOODING ---
  push(`## ${L.sec17Title}`, '', S.benchIntro, '');
  push('| Suite | Command | Precision | Recall | F1 Score | Notes |');
  push('| --- | --- | ---: | ---: | ---: | --- |');
  push('| **Real-World Multi-Engine Corpus (10 Scenarios)** | `npm run benchmark:real` | **85.7%** | **85.7%** | **85.7%** | SQL/RLS, Taint, OWASP LLM, Race/IDOR, ReDoS, N+1, Secrets + safe negative controls |');
  push('| **Public CVE & OWASP Juice Shop (28 Cases)** | `npm run benchmark:public` | 100.0% | 100.0% | 100.0% | CWE-22/78/79/89/95/208/347/502/601/682/798/918/1321 across `fast`, `comprehensive`, `ultrareview` |');
  push('| **AACR Context Evaluation (18 Cases)** | `npm run benchmark` | 91.7% | 100.0% | 95.7% | AST Blast Radius saves **94%** context tokens (`556` vs `9,563`) |');
  push('');
  push('Running CodePulse across its own monorepo (`CodePulse Fixes CodePulse`) resolved critical/high self-findings cleanly (`0` critical findings open, `timingSafeEqual` in `entitlements.ts`, linear ReDoS/URL/HTML hardening, and non-root `USER node` / `USER codepulse` Docker images).', '', '---', '');

  // --- SECTION 14: TROUBLESHOOTING, SHORTCUTS & SOURCE BUILD ---
  push(`## ${L.sec18Title}`, '', S.faqIntro, '');
  push('| Issue / Shortcut | Solution / Behavior |');
  push('| --- | --- |');
  push('| `#authModal` / GitHub `401` | Local Bearer auth (`CODEPULSE_AUTH_REQUIRED`) is isolated from upstream Git `401` (`GITHUB_AUTH_REQUIRED`); click **Close** safely. |');
  push('| Corporate/Proxy TLS (`git push`) | Set `GIT_SSL_CAINFO` / `-c http.sslBackend=openssl` cleanly so Git validates against your CA bundle. |');
  push('| Playwright live Vitals skipped | Run `npm exec --workspace=apps/web -- playwright install chromium` or `npx @codepulse-oss/cli doctor`. |');
  push('| Air-Gap + Local Ollama | Keep `http://127.0.0.1:11434` (`ollama` / `lmstudio`); Strict Air-Gap allows loopback & RFC1918 LAN models. |');
  push('| Core Shortcuts | `Ctrl+K` Palette · `Ctrl+,` Settings · `Ctrl+1..8` Tabs · `Ctrl+Shift+Z` Zen · ``Ctrl+` `` Terminal · `j/k/d/f/t/w` Diff Nav |');
  push('');
  push('Full REST/SSE/WS endpoints, SQLite table schemas & deep CI guides live in the [**CodePulse Wiki**](https://github.com/codepulse-oss/CodePulse/wiki).', '', '---', '');

  // --- SECTION 15: MONOREPO, CONTRIBUTORS & GOVERNANCE ---
  push(`## ${L.sec19Title}`, '', S.contribIntro, '');
  push('| Workspace | License | Role |');
  push('| --- | --- | --- |');
  push('| `@codepulse-oss/core` | `AGPL-3.0-only` | 36-grammar WASM AST, PageRank, SAST, SQL/RLS, Taint, LLM Top 10, Race/IDOR, SEO/GEO, Passive DAST, Checkpoints & Receipts |');
  push('| `@codepulse-oss/github` | `AGPL-3.0-only` | 6 Git Forges adapters, Device Flow, PR comments, Check Runs & shallow public cloner |');
  push('| `@codepulse-oss/mcp` & `@codepulse-oss/cli` | `AGPL-3.0-only` | 18-tool closed-loop MCP Server (`Stdio`/`HTTP`) & CLI |');
  push('| `@codepulse-oss/mcp-client-sdk` | `MIT` | Lightweight programmatic TypeScript client SDK |');
  push('| `@codepulse-oss/web` & `@codepulse-oss/desktop` | `AGPL-3.0-only` | Fastify SSE/WS Workbench (`321` i18n keys × 9 locales, 20 themes) & sandboxed Electron Desktop app |');
  push('| `extensions/*` & `infra/telemetry-worker` | `AGPL-3.0-only` | VS Code / Open VSX & JetBrains extensions + opt-in Cloudflare D1 telemetry |');
  push('');
  push('- **Contributors (`Oldest -> Newest` via `.mailmap`):** View live in **Settings -> Credits & Contributors** or [`CONTRIBUTORS.md`](./CONTRIBUTORS.md) (`#1 @ymorningstar` — Creator & Lead Architect).');
  push('- **Permissive OSS Attributions:** Audited cleanly in [`NOTICE`](./NOTICE). Security vulnerabilities: see [`SECURITY.md`](./SECURITY.md). Commercial licensing: [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).');

  return lines.join('\n');
}

const stats = [];
for (const [lang, filename] of Object.entries(FILE_BY_LANG)) {
  const out = buildReadme(lang);
  fs.writeFileSync(path.join(ROOT, filename), out + '\n', 'utf8');
  const fileLines = out.split('\n');
  const headings = fileLines.filter((l) => /^#{2,3}\s+/.test(l));
  const dupHeadings = headings.length - new Set(headings).size;

  const yamlBlocks = [...out.matchAll(/```ya?ml\r?\n([\s\S]*?)```/g)];
  for (let i = 0; i < yamlBlocks.length; i++) {
    yamlPkg?.parse(yamlBlocks[i][1]);
  }

  const mermaidGraphs = [...out.matchAll(/```mermaid\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const badMermaid = mermaidGraphs.length !== 3 || mermaidGraphs.some((g) => !/^flowchart LR\b/m.test(g) || /flowchart TD\b/i.test(g));
  const hasCompetitors = ['CodeRabbit', 'SonarQube', 'Semgrep', 'Snyk', 'GitHub Copilot'].every((c) => out.includes(c));
  const hasVoidex = /voidex/i.test(out);
  const hasReleasePushBadge = out.includes('release.yml/badge.svg?event=push');
  const hasCobaltNpxBadge = out.includes('npx-%40codepulse--oss%2Fcli-0284c7');
  const has700k = /700k/i.test(out);

  const numberedHeadings = fileLines
    .map((l) => l.match(/^##\s+(\d+)\.\s+(.*)$/))
    .filter(Boolean);
  const seqOk =
    numberedHeadings.length === 15 &&
    numberedHeadings.every((m, idx) => Number(m[1]) === idx + 1);
  const headingSlugs = new Set(fileLines.filter((l) => /^##\s+/.test(l)).map((l) => githubSlug(l.replace(/^##\s+/, ''))));
  const tocLinks = [...out.matchAll(/^- \[[^\]]+\]\(#([^)]+)\)/gm)].map((m) => m[1]);
  const badToc = tocLinks.length !== 15 || tocLinks.some((a) => !headingSlugs.has(a));
  let inFence = false;
  let badFence = false;
  for (const line of fileLines) {
    const tr = line.trim();
    if (tr.startsWith('```')) {
      if (!inFence) inFence = true;
      else if (tr !== '```') { badFence = true; break; }
      else inFence = false;
    }
  }
  if (inFence) badFence = true;

  if (
    fileLines.length < 450 ||
    fileLines.length > 1050 ||
    dupHeadings > 0 ||
    badMermaid ||
    !seqOk ||
    badToc ||
    badFence ||
    !hasCompetitors ||
    hasVoidex ||
    has700k ||
    !hasReleasePushBadge ||
    !hasCobaltNpxBadge
  ) {
    throw new Error(
      `README validation failed for ${filename}: ${JSON.stringify({
        lines: fileLines.length,
        dupHeadings,
        mermaidCount: mermaidGraphs.length,
        seqOk,
        badToc,
        badFence,
        hasCompetitors,
        hasVoidex,
        hasReleasePushBadge,
        hasCobaltNpxBadge
      })}`
    );
  }
  stats.push({ lang, filename, lines: fileLines.length, yamlBlocks: yamlBlocks.length, mermaidGraphs: mermaidGraphs.length });
}
console.log(JSON.stringify(stats, null, 2));
