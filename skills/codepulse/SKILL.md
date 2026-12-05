---
name: codepulse
description: Closed-loop AI code review, Tree-sitter AST blast-radius analysis, Cross-Layer Drift Radar, OSV CVE scanning, and main-branch auditing via CodePulse MCP.
---

# CodePulse Closed-Loop Agent Skill

Use this skill whenever reviewing uncommitted changes, auditing pull requests, verifying bug fixes, auditing `main`, or preventing silent regressions:

1. Call `start_scan` (`target: "local_uncommitted"`, `mode: "debate"` or `"security"`).
2. Call `wait_for_scan(jobId)` — blocks cleanly until finished with zero polling loops.
3. Call `get_scan_result(jobId, { onlyOpen: true })` to inspect verified `file:line`, `blast_radius.direct_callers`, `blast_radius.affected_tests`, and `patch_suggestion`.
4. Fix all `critical` and `high` blockers across callers and affected tests in the workspace.
5. Call `revalidate_findings({ target: "local_uncommitted", baseScanId: jobId })` until `merge_gate.passed === true`.

For deep threat audits, load `codepulse-security`. For system architecture diagrams, context packs, and blast-radius mapping, load `codepulse-architecture`.
