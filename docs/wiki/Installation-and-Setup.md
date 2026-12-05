# Installation & Setup (`v1.3.0`)

## 1. Desktop Installers (Windows, macOS & Linux)
Download official installers directly from [**GitHub Releases (`v1.3.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v1.3.0):

### Windows (`x64`)
- `CodePulse-Setup-1.3.0-x64.exe` (NSIS installer, System Tray, Auto-Updater via `latest.yml`, and interactive Uninstaller prompt allowing you to **keep or remove** local data under `%APPDATA%\CodePulse`).
- `CodePulse-Portable-1.3.0-x64.exe`
```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

### macOS (`arm64` Apple Silicon & `x64` Intel)
- `CodePulse-1.3.0-arm64.dmg` / `CodePulse-1.3.0-arm64.zip` (Apple Silicon)
- `CodePulse-1.3.0-x64.dmg` / `CodePulse-1.3.0-x64.zip` (Intel)
- Updates notify you cleanly with a direct **Download .dmg Release** link.

### Linux (`x64` All Major Distributions)
- **Debian / Ubuntu / Mint / Pop!_OS:** `sudo apt install ./CodePulse-1.3.0-amd64.deb`
- **Fedora / RHEL / openSUSE:** `sudo dnf install ./CodePulse-1.3.0-x86_64.rpm`
- **Universal AppImage / Arch / Portable:** `CodePulse-1.3.0-x86_64.AppImage` (`latest-linux.yml`) or `CodePulse-1.3.0-x64.tar.gz`

---

## 2. Guided Setup & Preferences (`Ctrl+,`)
1. First launch guides you through AI Provider & Single Key (`safeStorage` encrypted), GitHub Device Flow (`CodePulsebot`), Repository Selection, and Privacy/Terms Consent (with strictly opt-in Telemetry disabled by default).
2. Re-open setup anytime via **Settings → General & Appearance → Re-run Guided Onboarding**.
3. Customize **English / Español / العربية (Cairo RTL) / Français**, **Obsidian Dark / Midnight Slate / Clean Light**, Close-to-Tray vs. Quit, `1–16` parallel workers, and opt-in background PR polling (`autoScanOpenPrsOnPoll`, OFF by default).

---

## 3. CLI & Docker Server
```bash
npx codepulse install     # Connect Antigravity, Cursor, Claude Code, Codex, Windsurf, OpenCode
npx codepulse ui          # Launch Cockpit Web Workbench on http://127.0.0.1:4310
docker compose up -d      # Self-host Docker container with /mcp Streamable HTTP endpoint
```

---

## macOS Troubleshooting & FAQ
If macOS Gatekeeper warns on first launch because the open-source binary is not notarized with a commercial Apple certificate:
1. **Right-Click `CodePulse.app` → Open** and confirm **Open**, or run once in Terminal:
   ```bash
   xattr -cr /Applications/CodePulse.app
   ```
