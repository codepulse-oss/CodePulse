# 15-Second Demo GIF Recording Script

Use this step-by-step script (e.g. with ScreenToGif on Windows or VHS/asciinema) to record the hero demo for `README.md`:

1. **Setup (0s - 2s):** Open a split pane: Left side = AI Coding Agent (Cursor / Claude Code / Antigravity); Right side = CodePulse Cockpit (`http://127.0.0.1:4310`).
2. **Trigger Closed Loop (2s - 5s):** Prompt the agent to add a billing endpoint with an intentional SQL interpolation + float currency bug; agent calls `start_scan` -> `wait_for_scan`.
3. **Blocker Caught (5s - 9s):** CodePulse Cockpit highlights `[CRITICAL] CP-SQL-001` and `[HIGH] CP-FIN-001` with AST Blast Radius callers (`merge_gate.passed = false`).
4. **Autonomous Fix & Revalidate (9s - 13s):** Agent reads `get_scan_result`, parameterizes the SQL query and converts math to integer cents, then calls `revalidate_findings`.
5. **Verified Pass (13s - 15s):** Findings flip from `open` -> `verified_fixed` and Merge Gate turns green (`ALLOW` / `PASS`).
