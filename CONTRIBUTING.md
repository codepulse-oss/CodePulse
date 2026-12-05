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
