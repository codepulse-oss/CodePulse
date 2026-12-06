# CodePulse Companion for JetBrains IDEs

Compatible with **IntelliJ IDEA**, **WebStorm**, **PyCharm**, **GoLand**, **Rider**, **CLion**, and **Android Studio** (`2024.1+`).

## Features
- **Tools -> CodePulse -> Scan Workspace (Comprehensive)**
- **Tools -> CodePulse -> Test Suite & Coverage Audit**
- **Tools -> CodePulse -> Open CodePulse Cockpit**

Connects to your local CodePulse Engine (`http://127.0.0.1:4310`, override via `CODEPULSE_SERVER_URL`).

## Build Plugin Zip (`100% Free` JetBrains Marketplace Ready)

```bash
cd extensions/jetbrains-codepulse
gradle buildPlugin
```

Upload `build/distributions/jetbrains-codepulse-3.2.1.zip` cleanly at [JetBrains Marketplace](https://plugins.jetbrains.com/) (free account for AGPL-3.0 open-source plugins).
