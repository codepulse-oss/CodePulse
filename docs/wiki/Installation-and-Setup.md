# Installation & Setup (`v3.2.7`)

## 1. Desktop Installers (Windows, macOS & Linux)
Download official installers directly from [**GitHub Releases (`v3.2.7`)**](https://github.com/codepulse-oss/CodePulse/releases/tag/v3.2.7):

### Windows (`x64`)
- `CodePulse-Setup-3.2.7-x64.exe` (NSIS installer, clean `asInvoker` PE metadata, System Tray, Auto-Updater + Restart & Install CTA via `latest.yml`, native `nsDialogs` Uninstaller checkbox, **SHA256SUMS.txt + SLSA Build Provenance v2 + VirusTotal API v3** verification in [RELEASE_SIGNING.md](https://github.com/codepulse-oss/CodePulse/blob/main/docs/RELEASE_SIGNING.md)).
- `CodePulse-Portable-3.2.7-x64.exe`
```powershell
scoop install https://raw.githubusercontent.com/codepulse-oss/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

### macOS (`arm64` Apple Silicon & `x64` Intel)
- `CodePulse-3.2.7-arm64.dmg` / `CodePulse-3.2.7-arm64.zip` (Apple Silicon)
- `CodePulse-3.2.7-x64.dmg` / `CodePulse-3.2.7-x64.zip` (Intel)
- Homebrew Cask & CLI Formula (`packaging/homebrew/Casks/codepulse.rb` + `packaging/homebrew/Formula/codepulse-cli.rb`):
```bash
brew install --cask ./codepulse.rb --no-quarantine
```
- Updates notify you cleanly with a direct **Download .dmg Release** link.

### Linux (`x64` All Major Distributions)
- **Debian / Ubuntu / Mint / Pop!_OS:** `sudo apt install ./CodePulse-3.2.7-amd64.deb`
- **Fedora / RHEL / openSUSE:** `sudo dnf install ./CodePulse-3.2.7-x86_64.rpm`
- **Universal AppImage / AUR / Snap / Portable:** `CodePulse-3.2.7-x86_64.AppImage`, `packaging/linux/PKGBUILD`, `snapcraft.yaml`, or `CodePulse-3.2.7-x64.tar.gz`

---

## 2. Guided Setup, 20 Themes, 9 Languages, Sound FX, Spotlight Tour & Backup (`Ctrl+,`)
1. First launch guides you through AI Provider & Single Key (`safeStorage` encrypted or 1-click **Detect Local Models** for **Ollama `11434`** / **LM Studio `1234`**), Universal Git Forges (**GitHub, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo**), Repository Selection, and Privacy/Terms Consent, followed by the **Interactive 9-Step Spotlight Tour**.
2. Re-open setup anytime via **Settings → General & Appearance → Re-run Guided Onboarding**, or trigger **Help → Interactive Button Tour** anytime.
3. Customize **9 Complete Languages**, **20 curated swatch themes** (`All / Dark / Light` filter grid incl. **Sakura Pink** & **Blush Rose Light**), live **UI Scale (`setZoomFactor`) & Diff Reading Comfort**, **Web Audio Sound FX Studio**, **Settings → Credits & Contributors**, and **Native File/Edit/Scan/View/Window/Help Menus**.

---

## 3. CLI (`@codepulse-oss/cli`) & Docker Server
```bash
npx -y @codepulse-oss/cli init                                                     # Bootstrap .codepulse.yml + hook + baseline
npx -y @codepulse-oss/cli scan https://github.com/owner/repo --mode fast           # 1-Click scan any public GitHub/GitLab/Bitbucket URL
npx -y @codepulse-oss/cli review https://github.com/owner/repo/pull/123 --mode ultrareview
npx -y @codepulse-oss/cli install                                                  # Connect Antigravity, Cursor, Claude Code, Codex, Windsurf
npx -y @codepulse-oss/cli ui                                                       # Launch Cockpit Web Workbench on http://127.0.0.1:4310
docker compose up -d                                                               # Self-host Docker server with /mcp endpoint
```

---

## macOS Troubleshooting & FAQ
If macOS Gatekeeper warns on first launch because the open-source binary is not notarized with a commercial Apple certificate:
1. **Right-Click `CodePulse.app` → Open** and confirm **Open**, or run once in Terminal:
   ```bash
   xattr -cr /Applications/CodePulse.app
   ```
