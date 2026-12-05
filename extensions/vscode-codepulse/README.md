# CodePulse Companion for VS Code & Cursor

Connects VS Code, Cursor, or Windsurf directly to your local **CodePulse Cockpit / Desktop Engine (`http://127.0.0.1:4310`)** for:
- Live inline squiggle diagnostics with severity, reachability (`external_reachable` / `internal_callable`), and fix guidance
- One-click **Comprehensive Workspace Scan**
- **AI + AST Unit Test Generation** directly into your workspace test directory

## Build & Sideload Locally
```bash
cd extensions/vscode-codepulse
npm install
npm run build
```
Then press `F5` in VS Code or run `code --install-extension` after packaging with `npx @vscode/vsce package`.
