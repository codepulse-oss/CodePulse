# SARIF v2.1.0 Export & GitHub Check Runs

## 1. Exporting Spec-Compliant SARIF v2.1.0

Generate SARIF v2.1.0 output cleanly from CLI or the Cockpit **Findings & Code** banner (`SARIF v2.1` button or `GET /api/jobs/:id/sarif`):

```bash
npx -y @codepulse-oss/cli@3 review --from origin/main --to HEAD --mode debate --format sarif --out codepulse.sarif
# Or full main-branch audit:
npx -y @codepulse-oss/cli@3 scan --format sarif --out codepulse.sarif
```

Each SARIF result includes rule metadata, CWE & compliance tags, exact `physicalLocation` line/column `region` spans, reachability call paths, archeology metadata, and inline `fixes` patches.

## 2. GitHub Security → Code Scanning Workflow

Running `npx -y @codepulse-oss/cli@3 init` scaffolds `.github/workflows/codepulse.yml` with `security-events: write` and uploads `codepulse.sarif` directly via `github/codeql-action/upload-sarif@v3`.

## 3. GitHub Check Runs & Configurable Merge Gates

Instead of noisy PR comment walls, CodePulse posts native **GitHub Check Runs** (`CodePulse Security & Audit Gate`) directly to commit SHAs:
- Up to **50 line-level annotations** (`failure`, `warning`, `notice`) shown inline inside GitHub's **Files Changed** tab.
- Configurable Merge Policy (`failOnReachableCritical`, `failOnSecrets`, `minPatchCoverage`, `failOnBlockers`) setting check conclusion cleanly to `success` or `failure`.
