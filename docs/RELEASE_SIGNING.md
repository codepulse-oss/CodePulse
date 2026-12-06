# CodePulse Release Signing, SmartScreen Verification & Supply-Chain Provenance

CodePulse builds 100% deterministically inside GitHub Actions (`windows-latest`, `ubuntu-latest`, `macos-latest`) directly from signed open-source git commits in `codepulse-oss/CodePulse`.

---

## 1. Why Windows SmartScreen Appears on Unsigned Open-Source Installers

Microsoft Defender SmartScreen warns on **any newly compiled `.exe` binary that lacks an Extended Validation (EV) / Azure Trusted Signing commercial certificate or high download reputation**. This is standard across open-source Electron desktop apps distributed independently without a commercial publisher key.

- **Clean PE Metadata (`electron-builder.yml`):** CodePulse sets `requestedExecutionLevel: asInvoker` (no UAC escalation needed for per-user installs), `publisherName: "ymorningstar (CodePulse Open-Source)"`, standard ASAR packaging (`asar: true`), and zero obfuscation or executable packers.
- **Process Hardening:** Every `BrowserWindow` enforces `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

---

## 2. How to Verify Downloads Cryptographically Before Running

Every GitHub Release includes:

1. **`SHA256SUMS.txt`:** Full SHA-256 digests for all Windows, macOS, Linux, and CLI binaries.

   **PowerShell (Windows):**
   ```powershell
   Get-FileHash .\CodePulse-Setup-3.2.1-x64.exe -Algorithm SHA256
   ```

   **macOS / Linux:**
   ```bash
   sha256sum -c SHA256SUMS.txt --ignore-missing
   ```

2. **SLSA Build Provenance Attestation (`actions/attest-build-provenance@v2`):**
   Every `.exe`, `.dmg`, `.AppImage`, `.deb`, `.rpm`, `.tar.gz`, and `SHA256SUMS.txt` is cryptographically attested by GitHub OIDC. Verify via GitHub CLI:
   ```bash
   gh attestation verify .\CodePulse-Setup-3.2.1-x64.exe --owner codepulse-oss
   ```

3. **Automated VirusTotal API v3 Scanner:**
   When `VT_API_KEY` (or `VIRUSTOTAL_API_KEY`) is configured in GitHub Repository Secrets, the release pipeline uploads both `CodePulse-Setup-*.exe` and `CodePulse-Portable-*.exe` to VirusTotal API v3, embeds clickable direct VirusTotal analysis links in the GitHub Release notes, and updates [`docs/badges/virustotal.json`](file:///C:/Users/youss/Downloads/CodePulse/docs/badges/virustotal.json).

---

## 3. Optional Maintainer Setup for Commercial Windows Signing

To eliminate the SmartScreen prompt cleanly in future releases, set **either** of these repository secrets in GitHub **Settings → Secrets and variables → Actions**:

| Method | Required Secrets / Variables |
| --- | --- |
| **Standard Authenticode `.pfx` / EV Token** | `WIN_CSC_LINK` (base64 `.pfx`), `WIN_CSC_KEY_PASSWORD` |
| **Microsoft Azure Trusted Signing (~$9.99/mo)** | Secrets: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`<br>Variables: `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT`, `AZURE_TRUSTED_SIGNING_PROFILE` |
| **VirusTotal Automated Release Check** | Secret: `VT_API_KEY` (or `VIRUSTOTAL_API_KEY`) |
