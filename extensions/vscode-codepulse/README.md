# CodePulse Companion for VS Code, Cursor & Windsurf

Connects **VS Code**, **Cursor**, **Windsurf**, **VSCodium**, and **Antigravity IDE** directly to your local **CodePulse Cockpit / Desktop Engine (`http://127.0.0.1:4310`)**:

- Live inline squiggle diagnostics with severity, taint reachability (`external_reachable` / `internal_callable`), and fix guidance
- One-click **Comprehensive Workspace Scan** & **Test Suite / Coverage Audit**
- **AST Blast Radius Inspector** (`codepulse.inspectBlastRadius`) for the active symbol & file
- **Explain Active Finding** quick picker & **AI + AST Unit Test Generation** directly into your workspace test directory
- **Integrated CLI Terminal** & one-click **Open Cockpit UI** launcher

## Install (100% Free)

- **VS Code Marketplace / Open VSX:** Search `CodePulse` (`codepulse-oss.codepulse-companion`)
- **Offline `.vsix` Sideload:** Download `codepulse-companion-3.2.1.vsix` from [GitHub Releases](https://github.com/codepulse-oss/CodePulse/releases/latest) and run:
  ```bash
  code --install-extension codepulse-companion-3.2.1.vsix
  ```

## Build & Package Locally

```bash
cd extensions/vscode-codepulse
npm install
npm run build
npm run package
```

## License

Licensed under **AGPL-3.0-only** — see [`LICENSE`](./LICENSE).
