# Test Suite Mode, Selective Retest, Runtime Loop & Reachability (`v3.2.1`)

## 0. Unified `Test Suite` Mode & Ephemeral Runtime Loop (`v3.2.1`)
- **`test-suite` Scan Mode (`codepulse scan --mode test-suite`):** Discovers unit/integration suites across Node/Vitest/Jest/Pytest/Go, detects untested risky modules (`CP-TEST-GAP`), verifies assertions/flaky anti-patterns, and optionally executes tests directly. Also included automatically as a core phase inside `comprehensive` Full Spectrum Audit.
- **Diff-Aware Selective Retest (`codepulse retest`):** Computes git diff -> maps AST blast radius dependents -> executes ONLY impacted test files inside a single fast feedback loop.
- **Ephemeral Runtime Verification Loop (`codepulse verify-runtime` & MCP `verify_runtime_and_tests`):** Runs tests + runtime health / Passive DAST probe in sequence and emits a deterministic **`PR Guarantee Receipt`** (`codepulse receipt <jobId>`) with SHA-256 verification digest.

## 1. Diff & Patch Test Coverage (`coverage-analyzer.ts`)
CodePulse automatically inspects coverage reports in your repository root with **zero tokens**:
- `coverage/lcov.info` / `lcov.info` (Vitest, Jest, c8, NYC)
- `coverage/coverage-final.json` & `coverage/coverage-summary.json` (Istanbul)
- `coverage/cobertura-coverage.xml` / `cobertura.xml` (Python `pytest-cov`, .NET, Java)
- `cover.out` (Go `go test -coverprofile=cover.out`)

Every changed source file in a PR or local diff is measured line-by-line, surfaced as `Patch Cov: XX%` in the Cockpit banner, and raises `CP-COV-001` when modified branches lack tests.

---

## 2. AI + AST Unit Test Generation (`test-generator.ts`)
Click **Generate Tests** inside any finding card, comment `/test` or `/add_tests` on a PR, or call MCP tool `generate_unit_tests`:
- Auto-detects **Vitest, Jest, Node `node:test`, `pytest`, or `go test`**.
- Uses your BYOK AI model when configured to generate domain + negative-case regression tests, with a deterministic AST scaffold fallback offline.
- Supports safe preview or writing directly into your project test folder via `safeResolveInside()`.

---

## 3. Exploit Reachability & Data-Flow Call Paths (`reachability.ts`)
Every finding is walked backwards across the Tree-sitter AST call graph up to 4 hops to determine whether it is:
- **`external_reachable`** — reachable from HTTP routes, webhook handlers, CLI commands, or public API entrypoints (includes exact `call_path`).
- **`internal_callable`** — invoked inside internal services/modules without an exposed entrypoint.
- **`isolated_unreachable`** — unreferenced or dead-code candidate.
