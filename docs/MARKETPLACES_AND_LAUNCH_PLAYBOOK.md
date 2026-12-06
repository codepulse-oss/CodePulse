# CodePulse 100% Free (`$0`) Distribution & Marketplaces Launch Playbook

CodePulse avoids all paid app-store tolls where possible by leveraging **100% Free (`$0`) open-source & developer ecosystems**:

| Channel / Marketplace | Manifest / Package Location | Cost | Auto-Sync / Submit Flow |
| --- | --- | --- | --- |
| **npm (`@codepulse-oss/*`)** | `packages/*`, `apps/web` | `$0` | `.github/workflows/release.yml` (`NPM_TOKEN`) |
| **GitHub Container Registry & Docker Hub** | `Dockerfile` | `$0` | Pushes `ghcr.io/codepulse-oss/codepulse` + Docker Hub (`DOCKERHUB_TOKEN`) |
| **VS Code Marketplace** | `extensions/vscode-codepulse` | `$0` | Azure DevOps PAT (`VSCE_PAT`) -> auto `.vsix` publish |
| **Open VSX Registry (Cursor / Windsurf / VSCodium)** | `extensions/vscode-codepulse` | `$0` | Eclipse Open VSX (`OVSX_PAT`) -> auto `.vsix` publish |
| **JetBrains Marketplace (IDEA / WebStorm / PyCharm)** | `extensions/jetbrains-codepulse` | `$0` | Free JetBrains Marketplace vendor account -> upload ZIP |
| **Official MCP Registry** | `server.json` | `$0` | `mcp-publisher publish` via GitHub OAuth |
| **Smithery.ai & Glama.ai** | `smithery.yaml`, `glama.json` | `$0` | Connect `codepulse-oss/CodePulse` once |
| **Windows `winget` & `scoop`** | `packaging/winget/`, `packaging/scoop/` | `$0` | `winget-releaser` (`WINGET_TOKEN`) + Scoop bucket JSON |
| **macOS Homebrew Tap & Cask/Formula** | `packaging/homebrew/Casks/` & `Formula/` | `$0` | `brew install --cask codepulse` / `brew install codepulse-cli` |
| **Linux Flathub / AppStream / AUR / Snap** | `packaging/linux/` | `$0` | `.metainfo.xml`, `.desktop`, `PKGBUILD`, `snapcraft.yaml` |
| **GitHub Actions Marketplace** | `action.yml` | `$0` | Publish tag -> "Publish this Action to Marketplace" |
| **GitLab CI/CD Catalog** | `templates/codepulse.yml` | `$0` | GitLab CI Component release on mirror repo |
| **Azure DevOps Marketplace** | `extensions/azure-devops-codepulse` | `$0` | `tfx extension publish` (Free Visual Studio Marketplace publisher) |
| **Bitbucket Pipes & Codeberg/Gitea** | `templates/bitbucket-pipe/`, `packages/github` | `$0` | Public container image `ghcr.io/codepulse-oss/codepulse` |

### Keeping Versions Synced

```bash
node scripts/sync-marketplaces.mjs --bump 3.2.1
node scripts/sync-marketplaces.mjs --verify
```
