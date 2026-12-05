---
name: codepulse-architecture
description: Generate living ARCHITECTURE.md docs, offline Mermaid diagrams, semantic feature slices, and AST blast-radius maps via CodePulse MCP.
---

# CodePulse Architecture & Blast-Radius Skill

Use this skill when exploring an unfamiliar repository, planning large refactors, analyzing blast radius, or regenerating documentation:

1. Call `get_blast_radius({ files: [...] })` before modifying shared modules to list direct callers, dependent files, and impacted test suites.
2. Call `generate_docs({ repoPath })` to produce or refresh `ARCHITECTURE.md` alongside AST-grounded Mermaid component, ERD, API contract, and RBAC flowcharts.
3. Run `start_scan({ target: "main_full", mode: "deep" })` + `wait_for_scan(jobId)` when auditing an entire codebase slice-by-slice with SHA-cached semantic domains.
4. Export structured audit reports via `export_markdown({ jobId, exportDir })` when persisting deliverables in the repository.
