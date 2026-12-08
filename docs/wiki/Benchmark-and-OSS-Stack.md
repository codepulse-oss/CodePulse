# Reproducible Benchmarks, 39-Item Audit & Permissive OSS Stack (`v3.3.2`)

## 1. Reproducible Benchmarks (`Real-World Corpus` + `Public CVEs` + `AACR`)
Run all benchmark suites locally after `npm run build`:
```bash
npm run benchmark          # 18-case AACR Evaluation
npm run benchmark:public   # 28-case Public CVEs + OWASP Juice Shop patterns across 3 modes
npm run benchmark:real     # Honest multi-engine real-world corpus (SQL/RLS, Taint, LLM, Race/IDOR, ReDoS, Integrity)
npm run benchmark:report   # Regenerate docs/BENCHMARK_REPORT.md artifact
```

Latest verified report ([`docs/BENCHMARK_REPORT.md`](../BENCHMARK_REPORT.md)):

| Mode / Suite | Precision | Recall | F1 Score | Wall-Clock | Token Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| `Real-World Multi-Engine Corpus` (`npm run benchmark:real`, 61 cases) | **100.0%** | **97.4%** | **98.7%** | 18,177 ms | 0 deterministic base (`0.0% FP`) |
| `Fast` (28-case Public CVE + Juice Shop, 0-token) | 100.0% | 86.4% | 92.7% | 9,229 ms | 0 (`89%` token savings via AST) |
| `Full Spectrum Audit` (28-case Public CVE + Juice Shop) | 100.0% | 95.5% | 97.7% | 11,483 ms | 0 deterministic base (`0.0% FP`) |
| `Ultrareview` (agentic loop base) | 100.0% | 100.0% | 100.0% | 6,655 ms | 2 avg/turn |
| `AACR Benchmark` (`npm run benchmark`, 18 cases) | 91.7% | 100.0% | 95.7% | 6,393 ms | 94% AST savings (`556` vs `9,563`) |

*Dataset covers CWE-22, CWE-78, CWE-79, CWE-89, CWE-95, CWE-208, CWE-347, CWE-502, CWE-601, CWE-682, CWE-798, CWE-918, CWE-1321 + hardened negative controls.*

---

## 2. Permissive Open-Source Ecosystem & License Hygiene
CodePulse (`AGPL-3.0-only` + `MIT` SDK/Templates) strictly embeds ONLY **MIT**, **Apache-2.0**, **ISC**, and **BSD** dependencies in distributed code (full attributions documented in [`NOTICE`](../../NOTICE)):
- **Diffs, File Trees & Syntax:** `@pierre/diffs` (`Apache-2.0`), `@pierre/trees` (`Apache-2.0`), `Shiki` (`MIT`), `Monaco Editor` (`MIT` lazy-loaded).
- **Analytics, Diagrams & Graphs:** `Apache ECharts` (`Apache-2.0`), `@xyflow/system` (`MIT`), `Mermaid` (`MIT`), `@tanstack/virtual-core` (`MIT`).
- **UI & Terminal:** `Lucide` (`ISC`), `@xterm/xterm` & `@xterm/addon-fit` (`MIT`).
- **AST & Linting:** `web-tree-sitter` + `tree-sitter-wasms` (`MIT`), `@ast-grep/napi` (`MIT`), `oxlint` (`MIT`), `yaml` (`ISC`).

---

## 3. Verified 39-Item OSS Intelligence & Capability Matrix (`v3.1.4`)

| # | Stack / Inspiration | License Model | Verified UI / CLI / MCP Integration (`v3.1.4`) |
| --- | --- | --- | --- |
| 1 | `web-tree-sitter` & 36 `.wasm` grammars | MIT (Bundled) | 36 languages + SQL AST indexing + Cyclomatic & Cognitive `[High Complexity]` hotspot ranking in **Main Audit** & `find_hotspots` MCP tool |
| 2 | `Octokit` (`@octokit/rest`) | MIT (Bundled) | GitHub App `codepulsebot`, inline PR reviews, PR effort (`1-5` + time + change types), thread auto-resolve after `/revalidate`, Contributor Fork PR |
| 3 | `@modelcontextprotocol/sdk` | MIT (Bundled) | **18 MCP Tools** (+`verify_runtime_and_tests`), **3 MCP Resources** (`findings`, `pagerank`, `sbom`), **3 MCP Prompts** (`review-pr`, `security-audit`, `explain-blast-radius`), Stdio + `/mcp` HTTP |
| 4 | `Fastify` + WebSocket + SSE | MIT (Bundled) | Live `terminal_output`, `trends_updated`, `queue_update` WS broadcasts + SSE scan & chat streaming + auth token guard |
| 5 | `Mermaid` | MIT (Bundled) | Interactive **Project Docs** (`ARCHITECTURE`, `SEQUENCE_FLOW`, `API_CATALOG`, `DATABASE_ERD`, `RBAC_MATRIX`), click-to-filter nodes, `+`/`-`/`Reset`, Lightbox modal, `SVG`/`PNG`/`.mmd` |
| 6 | `Electron` (`electron-updater`) | MIT (Bundled) | Offline bundle (zero CDN), `safeStorage` DPAPI/Keychain, `codepulse://` deep links, Tray, `webUtils.getPathForFile` **Drag-and-Drop folder connect**, native `nsDialogs` uninstaller |
| 7 | `OSV.dev` Vulnerability API | Apache-2.0 Data | Zero-token CVE scan across ecosystems, 1-click fix commands (`npm install pkg@ver`), copyleft license conflict audit (`CP-LIC-CONFLICT`) |
| 8 | `esbuild` + `Playwright` | MIT / Apache-2.0 | Sub-second offline bundle build + lazy Monaco chunk + automated Cockpit E2E UI verification |
| 9 | `@pierre/diffs` | Apache-2.0 (Bundled) | Theme-synced Split/Unified diff + `collapseUnchanged` toggle |
| 10 | `@pierre/trees` | Apache-2.0 (Bundled) | Walkthrough file tree with inline Red/Amber severity count pills per file |
| 11 | `Monaco Editor` | MIT (Lazy-Bundled) | Offline split diff editor + red/amber model markers via `monaco.editor.setModelMarkers` + Undo |
| 12 | `Shiki` | MIT (Bundled) | 10-theme synchronized diff highlighting + CSP-safe theme-synchronized fenced code token highlighting |
| 13 | `Lucide` | ISC (Bundled) | Crisp SVG iconography in Topbar & Status Bar |
| 14 | `Apache ECharts` | Apache-2.0 (Bundled) | Pulse Velocity time-series, Detector bars, clickable Churn × Complexity bubble matrix + `Export PNG` + Dependency License Breakdown card |
| 15 | `@xyflow/system` | MIT (Bundled) | Interactive Bezier blast-radius graph, Edge Filters (`All` / `Callers` / `Callees` / `Tests`), Red dashed circular cycle edges, `Export Flow SVG`/`PNG` |
| 16 | `@xterm/xterm` + `addon-fit` | MIT (Bundled) | Live Runner Console drawer + `Re-run Last` + `Copy Log` + `Clear` wired to `terminal_output` WebSocket events |
| 17 | `@tanstack/virtual-core` | MIT (Bundled) | 60fps virtualized findings table (`>80` rows) synced cleanly with `j`/`k` navigation (`scrollToIndex`) |
| 18 | Toast Notifications | Original AGPL UI | Stacked notifications with actionable `Undo Fix` / GitHub star triggers |
| 19 | `Ctrl+K` Command Palette | Original AGPL UI | Instant search across scans, tabs, repos, findings, themes + persisted **Recent 5** command history |
| 20 | `@ast-grep/napi` | MIT (Bundled) | `.codepulse/ast-rules/*.yml` structural scanner, **Apply 0-Token AST Auto-Fixes**, & interactive **Live AST Rule Playground** in **Rules** |
| 21 | `oxlint` | MIT (Bundled) | Ultra-fast JS/TS Rust static lint pass with file count & latency telemetry (`oxlintSummary`) |
| 22 | Secret Scanning (`155+` Rules + Entropy) | Original TS / Public Conventions | Live staged guard + **Secret Time-Machine** (`codepulse secrets --history` & Rules tab commit history scanner) |
| 23 | Cloud / K8s / Terraform / Docker IaC | Original TS Rules | CIS/CKV checks + `CP-IAC-DOCKER-004` (`pip --require-hashes`) & `CP-IAC-DOCKER-005` (`npm ci`) |
| 24 | Supply-Chain SBOM (`CycloneDX v1.5` & `SPDX-2.3`) | CycloneDX / SPDX Spec | Side-by-side **Trends** export + CLI/MCP + `licenseBreakdown` & `licenseConflicts` |
| 25 | Sensitive Data Discovery (`PII/PCI/PHI`) | Original TS Dataflow | Privacy dataflow scanner + **Sensitive Data Exposure Matrix** linking DB columns -> API routes in `RBAC_MATRIX.md` |
| 26 | Dead Code & Unused Exports / Deps | Original TS AST Graph | Grouped `Unused Files` / `Dead Exports` / `Unused Deps` UI card in **Main Audit** + `/api/repos/:repoId/dead-code` |
| 27 | Architecture Layer Guard & Cycles | Original TS + `yaml` (ISC) | Interactive `.codepulse.yml` editor, cycle detection & red cycle overlay in **Blast Radius Graph** |
| 28 | Smart Context Compression & PageRank Map | Original TS (`Aider`/`Repomix` concepts) | **Main Audit** PageRank card + **Copy AI Context** (`86–94%` token savings) |
| 29 | SEARCH/REPLACE AI Patching | Original TS | Tolerant whitespace SEARCH/REPLACE repair + diff hunk validation |
| 30 | PR Agent Metrics & Diagrams | Original TS | PR Effort (`1-5` + estimated minutes), change-type pills, Mermaid sequence diagram in PR summary |
| 31 | Selective Hunks & Pre-Fix Snapshot Undo | Original TS | Worktree sandbox patches, Category Filter Pills (`All` / `Security` / `Refactor`), `Undo Fix` restore |
| 32 | Interactive Chat `@mentions` & SSE Streaming | Original TS | `@diff`, `@finding`, `@graph`, `@blast-radius`, `@trends`, `@symbol:<name>`, `@cve:`, `@file:` + dynamic AST symbols |
| 33 | Custom Rule Packs & Closed-Loop Babysitter | Original TS / `Octokit` | Pluggable rules + automatic GitHub review thread resolution after `/api/revalidate` |
| 34 | Live Runtime WCAG / SEO / GEO & Perf | Original TS / Optional Local Playwright | Live console/network errors, `axe-core` optional integration, broken link check (`CP-SEO-BROKEN-LINK`), LCP check (`CP-PERF-LIVE-LCP`) |
| 35 | Desktop Tray, Deep Links & Drag-and-Drop | Original Electron | `codepulse://` deep links, `latest.yml` updater, OS `webUtils.getPathForFile` drag-and-drop connect |
| 36 | Reproducible Public CVE + Juice Shop Suite | Benchmark Harness | `npm run benchmark`, `npm run benchmark:public`, `npm run benchmark:report` (`100.0%` F1 on 28-case corpus) |
| 37 | Multi-Language Cockpit & Documentation | Original i18n | Complete `EN` / `ES` / `AR` (RTL Cairo) / `FR` UI + READMEs |
| 38 | Compliance Packs & Executive PDF | Original TS | SOC2, HIPAA, PCI-DSS, ISO 27001 tagging + printable Executive PDF export |
| 39 | Responsible Open-Source Contributor Mode | Original TS + `Octokit` | 1-click `+ Git URL`, human-reviewed `Draft PR Feedback`, fork + cherry-picked verified fix PRs |
