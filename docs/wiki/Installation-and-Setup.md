# Installation & Setup (`v1.2.0`)

## 1. Desktop Installers (Windows, macOS & Linux — Zero Node.js Needed)
Download directly from [**GitHub Releases**](https://github.com/ymorningstar/CodePulse/releases/latest):

- **Windows 10/11 (`x64`):**
  - `CodePulse-Setup-1.2.0-x64.exe` (Full installer, System Tray, Auto-Updater via `latest.yml`)
  - `CodePulse-Portable-1.2.0-x64.exe`
  ```powershell
  scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
  winget install CodePulse.CodePulse
  ```
- **macOS (`arm64` Apple Silicon & `x64` Intel — Free Unsigned Open-Source Build):**
  - `CodePulse-1.2.0-arm64.dmg` / `CodePulse-1.2.0-x64.dmg` / `.zip`
  - First launch: **Right-Click `CodePulse.app` → Open**, or run:
    ```bash
    xattr -cr /Applications/CodePulse.app
    ```
  - Updates on macOS notify you with a **Download .dmg Release** link instead of in-place Squirrel replacement.
- **Linux (`x64` All Major Distros):**
  - Debian / Ubuntu / Mint: `sudo apt install ./CodePulse-1.2.0-x64.deb`
  - Fedora / RHEL / openSUSE: `sudo dnf install ./CodePulse-1.2.0-x64.rpm`
  - Portable / Arch / Universal: `CodePulse-1.2.0-x64.AppImage` or `CodePulse-1.2.0-x64.tar.gz`

## 2. 4-Step First-Run Setup & Settings Center (`Ctrl+,`)
Configure AI Provider & Single Key (`safeStorage` encrypted), GitHub Device Flow, Target Repository, and Terms/Privacy Consent (with optional unchecked-by-default Telemetry). Customize **Obsidian Dark / Midnight Slate / Clean Light** themes, **EN / ES / AR RTL / FR** languages, Close-to-Tray vs Quit, and `1–16` parallel workers inside Settings.

## 3. CLI & Docker Server
```bash
npx codepulse install     # Connect Antigravity / Cursor / Claude Code / Codex / Windsurf / OpenCode
npx codepulse ui          # Launch Cockpit Web Workbench on http://127.0.0.1:4310
docker compose up -d      # Self-host Docker container with /mcp Streamable HTTP endpoint
```
