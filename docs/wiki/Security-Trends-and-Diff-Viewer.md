# Interactive Split Diff Viewer, Security Trends & Engineering Superpowers

## 1. Interactive Split & Unified Diff Viewer (`d` / `Enter`)

Click **Split Diff Viewer** on any finding (or press `d` / `Enter`):
- Compares **Before (HEAD / Base)** side-by-side against **After (Working Tree / PR)** with syntax highlighting, pinned inline finding callout badges, collapsible context lines, and a **Proposed Auto-Fix** patch tab.
- 1-click actions inside the viewer:
  - **Open in VS Code** (`vscode://file/...:line`) & **Open in Cursor** (`cursor://file/...:line`)
  - **Apply to Worktree** + **Test Fix & Verify** (displays `Before FAIL -> After VERIFIED GREEN` proof)
  - **Generate Unit Test** & **Suppress to Baseline**

## 2. Keyboard-First Findings Explorer & Virtualized Lists

Large Main Audit runs (`2,000+` findings) render smoothly via windowed grouping, while Vim/Linear shortcuts let you triage at speed:
- `j` / `k` — Move active finding cursor up/down
- `Enter` / `d` — Open Split Diff Viewer
- `f` — Apply Worktree Auto-Fix
- `t` — Generate Unit Test
- `w` — Suppress to Signed Team Baseline
- `/` — Focus instant finding search filter
- `Ctrl+K` / `Cmd+K` — Command Palette

## 3. Guided 30s Walkthrough, Commit Archeology & What-If Simulator

- **30s Walkthrough Mode:** Groups changed files into Architectural Story Order (`1. Schema -> 2. Core -> 3. API Routes -> 4. Frontend UI -> 5. Tests & Config`).
- **Commit Archeology (`git blame`):** Shows commit SHA, age in days, and author right on each finding badge.
- **What-If Breakage Simulator:** Click any node in **Blast Radius Graph** → **Simulate Impact** → highlight transitive callers, impacted routes, and click **Run Affected Tests**.
- **Security Trends (`Security Trends` tab):** 30/90-day SVG Pulse Score trend, Open vs Fixed backlog KPIs, MTTR hours, Leaky Categories, Signed Baseline manager, and **Churn × Complexity × Bus-Factor Hotspot Matrix**.
