# Reproducible Benchmarks & Permissive OSS Stack (`v3.1.0`)

## 1. 28-Case Public CVE & OWASP Juice Shop Multi-Mode Benchmark
Run both benchmarks locally after `npm run build`:
```bash
npm run benchmark          # 18-case AACR Evaluation
npm run benchmark:public   # 28-case Public CVEs + OWASP Juice Shop patterns across 3 modes
```

| Mode / Suite | Precision | Recall | F1 Score | Token Cost |
| --- | ---: | ---: | ---: | ---: |
| `Fast` (28-case Public CVE + Juice Shop, 0-token) | 100.0% | 100.0% | 100.0% | 0 (86% AST savings: `968` vs `6,900`) |
| `Full Spectrum Audit` (28-case Public CVE + Juice Shop) | 100.0% | 100.0% | 100.0% | 0 deterministic base |
| `Ultrareview` (28-case Public CVE + Juice Shop base) | 100.0% | 100.0% | 100.0% | Only AI turns when BYOK enabled |
| `AACR Benchmark` (`npm run benchmark`, 18 cases) | 91.7% | 100.0% | 95.7% | 94% AST savings (`556` vs `9,563`) |

*Dataset covers CWE-22, CWE-78, CWE-79, CWE-89, CWE-95, CWE-208, CWE-347, CWE-502, CWE-601, CWE-682, CWE-798, CWE-918, CWE-1321 + hardened negative controls.*

---

## 2. Permissive Open-Source Ecosystem & License Hygiene
CodePulse (`AGPL-3.0-only` + `MIT` SDK/Templates) strictly embeds ONLY **MIT**, **Apache-2.0**, **ISC**, and **BSD** dependencies in distributed code (full attributions documented in [`NOTICE`](../../NOTICE)):
- **Diffs, File Trees & Syntax:** `@pierre/diffs` (`Apache-2.0`), `@pierre/trees` (`Apache-2.0`), `Shiki` (`MIT`), `Monaco Editor` (`MIT` lazy-loaded).
- **Analytics, Diagrams & Graphs:** `Apache ECharts` (`Apache-2.0`), `@xyflow/system` (`MIT`), `Mermaid` (`MIT`), `@tanstack/virtual-core` (`MIT`).
- **UI & Terminal:** `Lucide` (`ISC`), `@xterm/xterm` & `@xterm/addon-fit` (`MIT`).
- **AST & Linting:** `web-tree-sitter` + `tree-sitter-wasms` (`MIT`), `@ast-grep/napi` (`MIT`), `oxlint` (`MIT`), `yaml` (`ISC`).
