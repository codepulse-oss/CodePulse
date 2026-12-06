# CodePulse 100% Free (`$0`) Distribution & Marketplaces Launch Playbook

CodePulse leverages **100% Free (`$0`)** open-source ecosystems and automated CI releases.

---

## Automated & Live Now

- **Official CodePulse GitHub Pages Site:** [`https://codepulse-oss.github.io/CodePulse/`](https://codepulse-oss.github.io/CodePulse/) (deployed from `main:/docs`, serving the interactive workbench preview and standalone [`sample-report/index.html`](https://codepulse-oss.github.io/CodePulse/sample-report/index.html)).
- **Personal Portfolio (`@ymorningstar`):** [`https://ymorningstar.github.io/`](https://ymorningstar.github.io/) (deployed to `ymorningstar/ymorningstar.github.io`, EN/AR RTL toggle).
- **npm Packages (`@codepulse-oss/*`):** Published automatically on tag releases (`core`, `mcp-client-sdk`, `github`, `mcp`, `web`, `cli`).
- **GitHub Releases + SLSA Provenance + VirusTotal API v3:** Published automatically on `v*.*.*` tags with `SHA256SUMS.txt` and live VirusTotal hash links.
- **Containers:** `ghcr.io/codepulse-oss/codepulse` (+ Docker Hub when configured).
- **Homebrew Tap Repo:** [`codepulse-oss/homebrew-codepulse`](https://github.com/codepulse-oss/homebrew-codepulse) populated (`Casks/codepulse.rb`, `Formula/codepulse-cli.rb`).
- **Scoop Bucket Repo:** [`codepulse-oss/scoop-codepulse`](https://github.com/codepulse-oss/scoop-codepulse) populated (`bucket/codepulse.json`).
- **Staged Domain Registration Forks (`is-a.bot` & `is-a-dev`):**
  - `codepulse.is-a.bot` staged at `ymorningstar/is-a.bot:add-codepulse`
  - `youssif.is-a.dev` staged at `ymorningstar/register:add-youssif`

---

## Distribution Matrix (`$0`)

| Channel / Marketplace | Manifest / Package Location | Cost | Submission / Auto-Sync Flow |
| --- | --- | --- | --- |
| **npm (`@codepulse-oss/*`)** | `packages/*`, `apps/web` | `$0` | `.github/workflows/release.yml` (`NPM_TOKEN`) |
| **GHCR & Docker Hub** | `Dockerfile` | `$0` | Pushes `ghcr.io/codepulse-oss/codepulse` + Docker Hub (`DOCKERHUB_TOKEN`) |
| **VS Code Marketplace** | `extensions/vscode-codepulse` | `$0` | Azure DevOps PAT (`VSCE_PAT`) -> auto `.vsix` publish |
| **Open VSX Registry** | `extensions/vscode-codepulse` | `$0` | Eclipse Open VSX (`OVSX_PAT`) -> auto `.vsix` publish |
| **JetBrains Marketplace** | `extensions/jetbrains-codepulse` | `$0` | Free JetBrains Marketplace vendor account -> upload ZIP |
| **Official MCP Registry** | `server.json` | `$0` | `mcp-publisher publish` via GitHub OAuth |
| **Smithery.ai & Glama.ai** | `smithery.yaml`, `glama.json` | `$0` | Connect `codepulse-oss/CodePulse` once |
| **Windows `winget` & `scoop`** | `packaging/winget/`, `codepulse-oss/scoop-codepulse` | `$0` | `winget-releaser` (`WINGET_TOKEN`) + auto Scoop sync |
| **macOS Homebrew Tap** | `codepulse-oss/homebrew-codepulse` | `$0` | `brew tap codepulse-oss/codepulse && brew install --cask codepulse` |
| **Linux AppStream / AUR / Snap** | `packaging/linux/` | `$0` | `.metainfo.xml`, `.desktop`, `PKGBUILD`, `snapcraft.yaml` |
| **GitHub Actions Marketplace** | `action.yml` | `$0` | Tag release -> enable Marketplace listing |
| **Azure DevOps Marketplace** | `extensions/azure-devops-codepulse` | `$0` | `tfx extension publish` (Free VS Marketplace publisher) |

---

## Final Web-Browser Actions Requiring Owner Account Confirmation

1. **`codepulse.is-a.bot` PR (check TOS checkboxes & attach live screenshot):**
   Open [Compare & Create PR](https://github.com/free-domains/is-a.bot/compare/main...ymorningstar:is-a.bot:add-codepulse?expand=1)
2. **`youssif.is-a.dev` PR (check TOS checkboxes & attach live screenshot):**
   Open [Compare & Create PR](https://github.com/is-a-dev/register/compare/main...ymorningstar:register:add-youssif?expand=1)
3. **Interactive Marketplaces (first-time OAuth / portal toggle):** VS Code Marketplace / Smithery.ai / Glama.ai / JetBrains Marketplace upload.

### Sync Versions

```bash
node scripts/sync-marketplaces.mjs --bump 3.2.3
node scripts/sync-marketplaces.mjs --verify
```
