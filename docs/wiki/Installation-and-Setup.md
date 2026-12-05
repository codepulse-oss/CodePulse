# Installation & Setup

## 1. Windows 10/11 Native Desktop `.exe` (Zero Node.js Needed)
Download from [**GitHub Releases**](https://github.com/ymorningstar/CodePulse/releases/latest):
- **`CodePulse-Setup-1.1.0-x64.exe`**: Full Windows installer with Start Menu, Desktop shortcut, System Tray (`Minimize to Tray` or `Quit Completely` configurable in Settings), Auto-Launch on Windows Startup, and smart in-app auto-updater (`latest.yml`).
- **`CodePulse-Portable-1.1.0-x64.exe`**: Single-file portable app.

Package managers:
```powershell
scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json
winget install CodePulse.CodePulse
```

## 2. 4-Step First-Run Setup Wizard
1. **AI Provider & Single Key:** Choose `Google Gemini`, `OpenAI`, `Anthropic Claude`, `OpenRouter`, `Ollama (Local)`, or custom OpenAI-compatible URL. Keys are encrypted locally via OS `safeStorage` (DPAPI on Windows).
2. **Connect GitHub (`CodePulsebot` / PAT / `gh` CLI):** Click **Sign in with GitHub (1-Click)** to authorize via GitHub Device Flow — no manual OAuth callback servers or port forwarding needed.
3. **Pick Repository:** Select any public or private GitHub repository (if empty, click **Install CodePulsebot on Your Repos**) or pick a local folder.
4. **Terms, Privacy & Optional Telemetry:** Review `TERMS.md` & `PRIVACY.md`. Opt-in telemetry is **disabled by default**.

## 3. CLI & Docker Server
```bash
npx codepulse install     # Auto-configure local coding agents (MCP + skills + stop-gate)
npx codepulse ui          # Launch Cockpit Web Workbench on http://127.0.0.1:4310
docker compose up -d      # Self-host Docker container with /mcp Streamable HTTP endpoint
```

> **Tip for Org Maintainers:** Transferring the GitHub repository into a dedicated GitHub Organization (e.g., `codepulse-dev/CodePulse`) automatically preserves stars, issues, PRs, releases, and git clone redirects from `ymorningstar/CodePulse`.
