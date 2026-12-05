# AST Rewrite Rules, Dead Code & Layer Boundaries (`v3.1.2`)

## 1. Deterministic `@ast-grep/napi` Search & Autofix Rules
CodePulse runs **zero-token** structural AST rules using `@ast-grep/napi` alongside Tree-sitter `.scm` queries. Author custom YAML rules inside `.codepulse/ast-rules/*.yml` with `fix:` structural rewrite templates:

```yaml
id: custom-no-json-clone
language: typescript
severity: medium
category: logic
pattern: JSON.parse(JSON.stringify($OBJ))
fix: structuredClone($OBJ)
message: Use native structuredClone() instead of JSON roundtrip cloning.
```

Matched findings automatically include a deterministic zero-token rewrite patch preview.

---

## 2. Rust-Powered `oxlint` Pass & Formatting Detection
On JS/TS projects, `oxlint` (`MIT`) runs in <100ms with zero LLM tokens, catching syntax, unused variables, hook bugs, and redeclarations. When synthesizing Auto-Fix & `/commit-fix` patches, CodePulse inspects `biome.json` / `.prettierrc` to preserve quotes, semicolons, indentation width, and trailing commas cleanly.

---

## 3. Knip-Style Cross-File Dead Code & Unused Dependencies (`CP-KNIP-*`)
During **Full Spectrum Audit (`comprehensive`)**, CodePulse traces entrypoint roots (`package.json` `main`/`bin`, API routes, tests) and flags:
- `CP-KNIP-001`: Orphaned source files unreachable from any entrypoint or import edge.
- `CP-KNIP-002`: Exported functions/classes/constants never imported or referenced outside their own file.
- `CP-KNIP-003`: Declared `package.json` dependencies unreferenced across source files or npm scripts.

---

## 4. Circular Dependencies & Layer Boundaries (`CP-ARCH-*`)
Configure architecture constraints directly in `.codepulse.yml`:

```yaml
privacy_firewall: true
architecture:
  forbidCircular: true
  rules:
    - name: no-ui-to-db
      from: "^apps/web/src/ui/"
      to: "^packages/core/src/db/"
```

CodePulse detects exact strongly-connected import cycles (`A -> B -> C -> A`) and cross-layer violations across both **Cockpit → Blast Radius Graph**, MCP tools (`find_circular_deps`, `detect_layer_violations`), and Full Spectrum Audits.
