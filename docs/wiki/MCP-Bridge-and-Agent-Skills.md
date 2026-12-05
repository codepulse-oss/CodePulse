# MCP Bridge & Modular Agent Skills

CodePulse pairs bi-directionally with Antigravity, Claude Code, Codex, Cursor, Windsurf, OpenCode, and Gemini CLI so coding agents wait cleanly for scan results, inspect Blast Radius callers, fix issues, and verify patches until `merge_gate.passed === true`.

## 11 MCP Tools Exposed
- `start_scan` (supports `local_uncommitted`, `branch_diff`, `pr`, `main_full`, `directory` and all 9 modes including `comprehensive` and `ultrareview`)
- `wait_for_scan` (event-driven blocker — zero polling!)
- `get_scan_result` (returns verified findings with `file:line`, `blast_radius`, `reachability`, `call_path`, `compliance_tags`, and `patch_suggestion`)
- `revalidate_findings` (promotes fixes from `open`/`still_open` -> `verified_fixed`)
- `scan_main_branch`
- `generate_docs`
- `get_blast_radius`
- `run_sast`
- `propose_autofix` (opt-in isolated git worktree fix)
- `export_markdown`
- `generate_unit_tests` (Vitest, Jest, Node `node:test`, Pytest, Go `testing` scaffold + optional write to disk)

## Local Desktop (`--stdio`) vs Docker/Cloud (`/mcp`)
- **Local Workstation (`npx -y @codepulse-oss/cli install`):**
  ```json
  { "mcpServers": { "codepulse": { "command": "npx", "args": ["-y", "@codepulse-oss/cli", "mcp", "--stdio"] } } }
  ```
- **Docker / Remote Server (Streamable HTTP `/mcp`):**
  Open **Agent Bridge (MCP) → Copy /mcp HTTP Config** or point any HTTP MCP client to `https://your-host/mcp` with `Authorization: Bearer <CODEPULSE_AUTH_TOKEN>`.

## 3 Modular Skills
- `skills/codepulse/SKILL.md`: Closed-loop scan → fix → revalidate gate workflow
- `skills/codepulse-security/SKILL.md`: Deep OWASP, OSV CVE, RBAC/CSRF & Cross-Layer Radar audit playbooks
- `skills/codepulse-architecture/SKILL.md`: Blast-radius analysis, `ARCHITECTURE.md` & offline Mermaid diagrams
