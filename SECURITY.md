# Security Policy

## Supported Versions
| Version | Supported |
| --- | --- |
| `2.x` | Yes |
| `1.x` | Security fixes only |

## Dependency Audit Status
- **Production runtime (`npm audit --omit=dev`):** **0 vulnerabilities** (`critical: 0`, `high: 0`, `moderate: 0`).
- **Build-only Electron packaging (`apps/desktop` devDependencies):** `electron-builder@26.x` pulls `app-builder-lib` -> `tar@7.5.24` / `glob` / `minimatch` strictly as **dev-only installer packagers** in CI (never shipped in user-facing runtime scanning or archive parsing). Replacing `tar@7.x` cleanly awaits upstream `electron-builder` / `app-builder-lib` v27+.

## Secret-Handling & Safety Guarantees
CodePulse is designed with strict local-first security guarantees:
- **Zero Secret Persistence:** `maskSecrets()` scrubs API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`), GitHub PATs, AWS keys, PEM private keys, Bearer tokens, and database connection passwords before saving to SQLite, exporting Markdown, sending prompts to AI providers, or posting GitHub PR comments.
- **Path-Traversal Guard:** All Markdown exports and isolated `git worktree` paths are enforced through `safeResolveInside()`.
- **Opt-In Auto-Fix Safety:** Auto-fix is **disabled by default**, runs only inside an isolated `git worktree`, never pushes directly to `main`/`master`, and never marks findings `verified_fixed` without explicit `revalidate`.

## Reporting a Vulnerability
Please **do not** open a public GitHub Issue for security vulnerabilities.
Report vulnerabilities privately via GitHub Security Advisories (`Security -> Advisories -> Report a vulnerability`) or email `security@codepulse.dev` with reproduction steps. We aim to acknowledge reports within 48 hours.
