---
name: codepulse
description: Closed-loop AI code review, Tree-sitter AST blast-radius analysis, SAST verification, and main-branch auditing via CodePulse MCP.
---

# CodePulse Closed-Loop Agent Skill

Use this skill whenever reviewing uncommitted work, verifying bug fixes, auditing `main`, or generating architecture docs:

1. Call `start_scan` (`target: "local_uncommitted"`, `mode: "debate"` or `"security"`).
2. Call `wait_for_scan(jobId)` — wait cleanly without polling.
3. Call `get_scan_result(jobId, { onlyOpen: true })` to inspect verified `file:line`, `blast_radius`, and `patch_suggestion`.
4. Fix all `critical` and `high` blockers in the workspace.
5. Call `revalidate_findings({ target: "local_uncommitted", baseScanId: jobId })` until `merge_gate.passed === true`.
