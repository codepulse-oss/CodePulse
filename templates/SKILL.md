---
name: codepulse-closed-loop
description: Autonomous closed-loop code verification with CodePulse MCP & CLI.
---

# CodePulse Closed-Loop Agent Workflow

1. Run `start_scan` (`target: "local_uncommitted"`, `mode: "debate"`).
2. Run `wait_for_scan(jobId)` — wait cleanly without polling loops.
3. Run `get_scan_result(jobId, { onlyOpen: true })`.
4. Fix all `critical` and `high` blockers using `blast_radius` callers and tests.
5. Run `revalidate_findings({ target: "local_uncommitted", baseScanId: jobId })` until `merge_gate.passed === true`.
