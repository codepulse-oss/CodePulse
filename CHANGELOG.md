# Changelog

All notable changes to **CodePulse** are documented in this file.

## [3.3.2] - 2026-12-08

### Security & Supply-Chain Hardening
- **Zero Dev/Runtime Audit Vulnerabilities (`0` CVEs):** Replaced `exceljs` with a dependency-free OOXML `.xlsx` exporter built on `fflate`, enforcing strict XML 1.0 illegal control-character stripping, XML entity escaping, 32,767-character cell bounds, and spreadsheet formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **SSRF, Passive DAST & Browser Safety:** Enforced DNS-pinning SSRF guards with `undici`, read-only Passive DAST + Playwright accessibility auditing (`@axe-core/playwright`), and `dompurify` HTML sanitization across exported reports and Markdown previews.
- **Air-Gap & Signing Integrity:** Added SPDX license satisfiability (`spdx-satisfies`), Ajv schema validation, Sigstore bundle verification helpers, `isomorphic-git` offline worktree guarantees, and strictly opt-in local WASM/WebLLM execution with zero bundled model weights.

### Engine, Formal Proofs & Analysis Accuracy
- **Real-World Benchmark (`61` Cases):** Reached **100.0% Precision**, **97.4% Recall**, **98.7% F1**, and **0.0% False Positives** on `npm run benchmark:real`.
- **AST-to-Z3 SMT Verification (`z3-solver`):** Translates arithmetic bounds, signed comparisons, authentication guards, and array bounds checks from Tree-sitter ASTs into formal SMT constraints.
- **SQL, API & Static Linting Precision:** Combined `@libpg-query/parser` SQL/RLS AST analysis, `@stoplight/spectral-core` OpenAPI checks, `graphql` schema validation, `oxc-resolver` TS alias resolution, `@ast-grep/napi` structural matching, `oxlint` fast JS/TS checks, `@zxcvbn-ts/core` weak-credential screening, and `magic-string` + `prettier` patch formatting.
- **Graph & Semantic Indexing:** Added `graphology` + Louvain community clustering alongside `sqlite-vec` vector indexing and optional `@huggingface/transformers` local WASM embeddings.

### Desktop, UI & Packaging Reliability
- **Complete Desktop Native/WASM Runtime Staging:** Staged `@ast-grep/napi`, `oxlint` (with platform native binding), `@huggingface/transformers` (with pruned `onnxruntime-web` WASM and strict exclusion of `onnxruntime-node`/`sharp`/`@types`), `oxc-resolver`, `@libpg-query/parser`, `sqlite-vec`, `z3-solver`, `@parcel/watcher`, `@resvg/resvg-js`, and `prettier` (`standalone` + CommonJS/ESM plugins), with ASAR unpacking for native binaries and linters.
- **Desktop Worker V8 Stability:** Aligned Electron `utilityProcess.fork` and test workers on `--liftoff-only` to eliminate TurboFan WASM Zone memory pressure on Windows.
- **Cockpit Analytics & Visual Exporters:** Added Apache ECharts Treemap, Sunburst, and Sankey views, fuzzy diff/trend search (`@leeoniya/ufuzzy`, `diff`, `microdiff`), OKLCH color contrast telemetry (`culori`), Satori + `@resvg/resvg-js` Scorecard PNG exports (LTR & Arabic RTL), and SHA-256 Compliance Evidence `.zip` packs.
- **Monorepo Alignment:** Aligned workspace packages, extensions, and Cloudflare worker (`@codepulse/telemetry-worker`) to `3.3.2`.

## [3.3.1] - 2026-12-01

### Added
- Pre-Edit AI Guardrail (`<185ms` warm), `.codepulse/constitution.yml` compiler, and 1-click agent hooks (`Claude Code`, `Cursor`, `Windsurf`, `Antigravity`).
- TypeScript Compiler API path alias resolution, 4-hop parameter-aware cross-file taint tracking, Graph Delta broken-caller detection, SQL/Prisma/Drizzle migration replay, and `.env` parity verification.
- Adversarial `Red -> Green` worktree proof, Anti-Slopsquatting Shield, SQLite FTS5 Project Brain, `<15ms` file watch daemon, 52 full-parity MCP tools, and SHA-256-verified unsigned Windows auto-updater downloads.

## [3.3.0] - 2026-11-24

### Added
- Reorganized 9-section Studio Settings, genuine sidebar alert badges, persistent `Auto-Review PRs` toggle, smooth Cockpit drawer/modal transitions, real CC0 studio `.mp3` notification sounds, and 9 complete languages (`EN, AR RTL, ES, FR, DE, ZH, JA, PT, KO`).
