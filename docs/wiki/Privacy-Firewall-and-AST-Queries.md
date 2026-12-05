# Privacy Firewall, 36 WASM Grammars & `.scm` AST Queries

## 1. Zero-Leak Deterministic Local Privacy Firewall

Enabled by default (`privacy_firewall: true` in `.codepulse.yml` and Settings → Privacy):
- Deterministically scans every outgoing prompt and code slice **before** leaving localhost to external BYOK LLMs (Gemini, OpenAI, Anthropic, OpenRouter).
- Tokenizes API keys (`AIza...`, `sk-...`, `ghp_...`, `AKIA...`), PEM private keys, JWTs, database URIs (`postgres://`, `mongodb+srv://`), internal RFC1918 IPs, and email addresses into safe placeholders (`[REDACTED_SECRET_1]`, `[REDACTED_DB_URI_2]`, `[REDACTED_EMAIL_3]`).
- Restores only non-secret labels locally when needed — guaranteeing **zero raw credentials** ever leave your machine.

## 2. Pre-Flight Cost Estimation & Automatic Failover

Before launching scans, `estimateScanBudget()` (`POST /api/jobs/estimate` or `--estimate`) previews slice count, AST-reduced tokens, and estimated USD cost (or `$0.00 Free Local` for Ollama / Fast mode). `ByokAiClient` routes heavy reasoning (`Debate Judge`, `Ultrareview`) to `model`, lightweight triage to `fastModel`, and automatically fails over to `fallbackProvider` on `429`/`5xx` outages while streaming SSE responses (`GET /api/jobs/:id/stream`, `POST /api/chat/stream`).

## 3. 36 Tree-Sitter WASM Grammars & Structural `.scm` Queries

- **`EXT_TO_LANGUAGE`** wires **every bundled grammar** in `tree-sitter-wasms` (TypeScript, TSX, JavaScript, Python, Go, Rust, Java, C#, PHP, Kotlin, Swift, Dart, Ruby, C, C++, Objective-C, Zig, Scala, Elixir, Elm, OCaml, Lua, Elisp, ReScript, Solidity, CodeQL, TLA+, SystemRDL, Vue, ERB/EJS, YAML, Bash, HTML, CSS/SCSS, JSON, TOML, plus SQL DDL/DML parsing).
- **`runAstQueryRules()`** executes compiled S-expression `.scm` structural queries across JS/TS/TSX/Python/Go — eliminating false positives inside comments, docstrings, type definitions, and literals.
- **AI Hallucination & Slop Detector (`CP-SLOP-*`)** flags phantom relative/npm imports, non-existent imported symbols, unfinished `TODO: implement` / `NotImplementedError` stubs, and duplicated AI-generated helper clones.
