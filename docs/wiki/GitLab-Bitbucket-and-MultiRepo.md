# GitLab, Bitbucket, Stacked PRs & Linked Multi-Repo Workspaces

## 1. GitLab & Bitbucket Providers
In **Settings → GitHub & Scan Policies → GitLab & Bitbucket** (or via `.env`), connect:
- **GitLab Cloud & Self-Hosted Enterprise:** `GITLAB_TOKEN` + `GITLAB_BASE_URL` (default `https://gitlab.com`)
  - Endpoints: `GET /api/providers/gitlab/repos`
  - Posts Markdown review summaries onto Merge Requests cleanly with `maskSecrets()`.
- **Bitbucket Cloud:** `BITBUCKET_TOKEN` (+ optional `BITBUCKET_USERNAME` for App Passwords)
  - Endpoints: `GET /api/providers/bitbucket/repos`
  - Lists open PRs and posts summary comments via Bitbucket REST API v2.0.

---

## 2. Stacked PR Chains (`/api/github/stacked-prs`)
When PR `#102` targets PR `#101`'s branch (`feat/billing -> feat/auth`) instead of `main`, CodePulse automatically identifies the stacked parent chain (`detectStackedPrChains`) and diffs incrementally so reviewers never wade through parent-PR changes twice.

---

## 3. Guarded `/commit-fix` on Active PR Branches
Commenting `/commit-fix` (or calling `POST /api/findings/:id/commit-fix` with `{ optInPush: true }`):
1. Verifies the target branch is **NOT** `main`, `master`, `production`, `prod`, or `release`.
2. Requires explicit opt-in (`optInPush: true`).
3. Commits & pushes ONLY to the active PR head branch.

---

## 4. Linked Multi-Repo Workspace Groups
Frontend SPAs, backend microservices, and mobile clients often drift across separate repositories.
In **Main Audit → Linked Multi-Repo Workspace Groups** (`POST /api/repos/groups`), link multiple repositories together and run **Cross-Repo Drift Radar** (`POST /api/repos/groups/:id/radar`) to detect API route, schema, and contract mismatches across repo boundaries.
