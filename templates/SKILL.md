---
name: codepulse-closed-loop
description: Autonomous closed-loop code verification with CodePulse MCP & CLI (MIT-licensed client template).
---

# CodePulse Closed-Loop Agent Workflow

1. Run `start_scan` (`target: "local_uncommitted"`, `mode: "debate"` or `"security"`).
2. Run `wait_for_scan(jobId)` — blocks cleanly without polling loops.
3. Run `get_scan_result(jobId, { onlyOpen: true })` to inspect AST blast radius and verified findings.
4. Fix all `critical` and `high` blockers across callers and impacted tests.
5. Run `revalidate_findings({ target: "local_uncommitted", baseScanId: jobId })` until `merge_gate.passed === true`.
