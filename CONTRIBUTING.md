# Contributing to CodePulse

We welcome bug reports, SAST rules, language AST extractors, IDE bridges, and documentation improvements!

## Quick Setup
```bash
npm install
npm run build
npm run typecheck
npm test
```

## Contribution Rules
1. **Sign-off every commit (DCO + CLA):**
   Use `git commit -s` so every commit carries `Signed-off-by: Name <email>`. See [CLA.md](./CLA.md).
2. **Windows & Linux Compatibility:**
   Never introduce POSIX-only shell assumptions (`rm -rf`, `bash -c`, hardcoded `/tmp`). Use `node:path`, `node:fs/promises`, and `runCommand` from `@codepulse-oss/core`.
3. **Never leak secrets or bypass path guards:**
   All file exports must use `safeResolveInside`, and all outputs/logs must pass through `maskSecrets`.
4. **Tests Required:**
   Add or update unit tests in the relevant workspace `src/__tests__/*.test.ts` and ensure `npm run typecheck` and `npm test` pass cleanly.
5. **9-Language i18n Parity (`en, ar, es, fr, de, zh, ja, pt, ko`):**
   Any new UI text key must be added across all 9 files in `apps/web/public/i18n/*.js` and verified via `apps/web/src/__tests__/i18n.test.ts` (zero missing keys; `dir="rtl"` for `ar` only).
6. **Chronological Credits Registry:**
   Deduped contributor identities live in `.mailmap` and auto-sync into `CONTRIBUTORS.json`, `CONTRIBUTORS.md`, and **Settings → Credits & Contributors** (`Oldest -> Newest`) via `npm run sync:contributors`.

## Welcoming Good First Issues

Looking to make your first contribution to CodePulse? Pick one of these cleanly scoped starter tasks:

1. **`good first issue` — Add `.codepulse/output-rules` SARIF custom severity mapping preset (`packages/core/src/output/sarif-writer.ts`):**
   Allow `.codepulse.yml` to map custom CWE rule prefixes to SARIF `security-severity` levels (`error`, `warning`, `note`), complete with unit test coverage in `packages/core/src/__tests__/`.
2. **`good first issue` — Expand `Passive DAST` cookie attribute & CSP directive advisories (`packages/core/src/audit/passive-dast.ts`):**
   Add read-only `GET`/`HEAD` header checks for `Referrer-Policy` and `Permissions-Policy` in `runPassiveDastAndClientLibAudit`, with corresponding unit tests and translations across all 9 UI locales.
