# Universal Git Forges, GitLab, Bitbucket, Azure DevOps, Gitea & Multi-Repo Workspaces

## 1. Unified 6-Forge Registry (`GitForgeProvider` · `v3.2.3`)
In **Settings → GitHub & Scan Policies → Universal Git Forges** (or via `.env`), connect any forge using your own PAT / Project Bot Token with zero central servers:
- **GitHub (Cloud & Enterprise Server):** `GITHUB_TOKEN`, Device Flow, or CodePulsebot App Manifest (`/api/forges`)
- **GitLab Cloud & Self-Hosted Enterprise:** `GITLAB_TOKEN` + `GITLAB_BASE_URL` (default `https://gitlab.com`) — posts MR Discussions (`/discussions`) & Commit Status (`/statuses/:sha`)
- **Bitbucket Cloud & Data Center:** `BITBUCKET_TOKEN` (+ `BITBUCKET_USERNAME`, `BITBUCKET_BASE_URL` for Data Center `rest/api/1.0`) — posts PR inline comments & build statuses
- **Azure DevOps Cloud & Server (`v3.2.3`):** `AZURE_DEVOPS_TOKEN` + `AZURE_DEVOPS_BASE_URL` (`https://dev.azure.com/{org}`) — posts Pull Request Threads (`api-version=7.1`) & PR Policy Statuses
- **Gitea / Forgejo / Codeberg (`v3.2.3`):** `GITEA_TOKEN` + `GITEA_BASE_URL` (default `https://codeberg.org`) — posts PR Reviews & Commit Statuses
- **Generic Private HTTPS / Local Git:** Works offline with working trees or private HTTPS remotes.
- **Universal Webhooks:** `POST /api/webhooks/forge/:provider` (timing-safe HMAC-SHA256 / secret verification across GitHub, GitLab, Bitbucket, Azure DevOps, & Gitea/Forgejo).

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

---

## 5. 1-Click Public Repository & PR URL Scanning (`+ Git URL` & `codepulse scan <url>`)
Analyze any public repository or Pull/Merge Request across **GitHub**, **GitLab**, or **Bitbucket** (or shorthand `owner/repo`) **without manually cloning or even connecting a GitHub account first**:
- **Cockpit UI:** Click **`+ Git URL`** in the left Repositories rail (or paste in Onboarding Step 3), preview the parsed provider/PR slug + pre-flight token estimate, choose your mode, and click **Clone & Scan**.
- **CLI One-Liner:**
  ```bash
  npx -y @codepulse-oss/cli scan https://github.com/owner/repo --mode fast
  npx -y @codepulse-oss/cli scan https://github.com/owner/repo --mode comprehensive --format sarif --out report.sarif
  npx -y @codepulse-oss/cli review https://github.com/owner/repo/pull/123 --mode ultrareview
  ```
- **Strict Security Guardrails:** `parsePublicRepoInput` blocks `file://`, `ext::`, `ssh://`, `git://`, `--upload-pack` flag injection, embedded credentials, query strings, `..` traversal, and insecure `http://` hosts (allowing `http://` only for loopback or configured self-hosted GitLab).

---

## 6. Responsible Open-Source Contributor Mode ("Help Others Safely — Zero AI Spam!")
External public repositories are tagged `External Public · Fork PR` so engineers never accidentally push to upstream `main` and every outbound action requires explicit human verification:
1. **Draft & Submit Human-Reviewed PR Feedback (`POST /api/github/draft-pr-feedback` & `POST /api/github/submit-pr-feedback`):**
   - Select verified findings via checkboxes and click **Draft PR Feedback**.
   - Edit every line of the Markdown summary and inline `suggestion` blocks inside the preview modal.
   - Click **Copy Markdown Review** (zero GitHub auth needed) or **Post Review via My GitHub Account** (`event: 'COMMENT'`, requiring explicit human confirmation).
2. **Fork, Fix & Open Contribution PR (`POST /api/github/contribute-pr`):**
   - Generate a patch via Worktree Auto-Fix or Monaco Diff Editor, verify tests in `xterm.js` / Revalidate, then click **Contribute Fix via PR**.
   - Confirm only selected verified files, title, description, and the explicit fork disclosure before CodePulse forks the repo (`octokit.repos.createFork`), pushes feature branch `codepulse/fix-...` transiently to your fork, and opens the upstream Pull Request.
