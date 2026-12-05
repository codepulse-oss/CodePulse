# `codepulse init`, 0-Token Git Hooks & Signed Team Baseline

## 1. Zero-Friction Repository Setup (`codepulse init`)

```bash
npx -y @codepulse-oss/cli@3 init
```

Auto-detects Node.js, Next.js, React, TypeScript, Python, Go, Rust, PHP, or Mobile stacks and configures:
1. `.codepulse.yml` with `privacy_firewall: true` and attribution controls.
2. `.github/workflows/codepulse.yml` with SARIF v2.1.0 upload.
3. Signed `.codepulse/baseline.json` team suppression manifest.
4. Sub-second `0-token` `pre-commit` git hook calling `codepulse hook run --staged`.

## 2. Sub-Second `0-Token` Staged Git Hooks

`codepulse hook run --staged` inspects only staged index changes (`git show :file`) deterministically with **0 AI tokens**:
- Local Privacy Firewall secret detection (`CP-HOOK-SECRET`)
- Structural Tree-sitter `.scm` AST vulnerability rules
- Multi-language SAST + AI Slop detector
- Team baseline suppression filtering

If an exposed credential or critical vulnerability is staged, the commit is blocked locally before reaching git history.

## 3. Signed Team Baseline Governance (`.codepulse/baseline.json`)

Unlike local-only dismiss lists, `.codepulse/baseline.json` is version-controlled and protected by a canonical SHA-256 `integritySha256` checksum:
- Records finding fingerprint, rule ID, file, reason, reviewer identity, timestamp, and optional `expiryDate`.
- Manage via Cockpit (`Baseline Suppress` / Trends tab) or CLI:

```bash
codepulse baseline verify
codepulse baseline update --finding <id> --reason "Mitigated at WAF" --reviewer "sec-lead"
```
