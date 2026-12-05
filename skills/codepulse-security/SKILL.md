---
name: codepulse-security
description: Deep OWASP, OSV dependency CVE, IDOR, auth/RBAC fail-open, and cross-layer contract security auditing via CodePulse MCP.
---

# CodePulse Security Audit & Hardening Skill

Use this skill for security audits, vulnerability hunting, PR threat reviews, or compliance hardening:

1. Call `start_scan` with `mode: "security"` (on `local_uncommitted`, `branch_diff`, or `main_full`) to trigger:
   - Deterministic SAST + secret detection
   - Zero-token OSV dependency CVE scanning (`package.json`, `requirements.txt`, `Cargo.toml`, `go.mod`)
   - Cross-Layer Contract & Drift Radar (DB schema ↔ TS interfaces ↔ unguarded `/admin` or cookie/CSRF routes ↔ frontend `fetch` mismatches)
2. Call `wait_for_scan(jobId)` and `get_scan_result(jobId, { severityMin: "high", onlyOpen: true })`.
3. For each critical/high finding, trace `blast_radius.direct_callers` to ensure every ingress route enforces strict authentication, RBAC role guards, and parameterized queries.
4. Apply minimal patches or invoke `propose_autofix({ findingId, optIn: true })` in an isolated worktree.
5. Re-verify with `revalidate_findings` until `merge_gate.passed === true`.
