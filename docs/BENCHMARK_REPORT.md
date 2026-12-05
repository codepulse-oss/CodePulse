# CodePulse Reproducible Benchmark Report

- **Generated:** `2026-12-05T18:12:59.510Z`
- **Platform:** `win32-x64` (Node `v24.11.0`)

## 1. Public CVE & OWASP Juice Shop Corpus (28 Cases)

| Metric | CodePulse (AST+SAST) | Raw-Diff Baseline |
| --- | ---: | ---: |
| Precision | 100.0% | — |
| Recall | 100.0% | — |
| F1 Score | 100.0% | — |
| Wall-Clock Time | 11422 ms | — |
| Context Tokens | 968 | 6900 (86% saved) |

### Multi-Mode Comparison

| Mode | Precision | Recall | F1 Score | Wall-Clock | AI Tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fast (0-token AST+SAST+oxlint+ast-grep) | 100.0% | 100.0% | 100.0% | 11422 ms | 0 (Free) |
| Full Spectrum Audit (comprehensive) | 100.0% | 100.0% | 100.0% | 15466 ms | 0 deterministic base |
| Ultrareview (agentic loop base) | 100.0% | 100.0% | 100.0% | 10431 ms | 2 avg/turn |

## 2. AACR Evaluation Suite (18 Cases)

| Metric | CodePulse (AST+SAST) | Raw-Diff Baseline |
| --- | ---: | ---: |
| Precision | 91.7% | — |
| Recall | 100.0% | — |
| F1 Score | 95.7% | — |
| Wall-Clock Time | 10155 ms | — |
| Context Tokens | 556 | 9563 (94% saved) |

---

Reproduce cleanly with `npm run benchmark`, `npm run benchmark:public`, or regenerate this artifact with `npm run benchmark:report`.
