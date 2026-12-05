# Compliance Packs, Executive PDF Export & VS Code Companion

## 1. Selectable Compliance Packs (`rule-packs/`)
Enable one or more compliance frameworks in **Settings → GitHub & Scan Policies → Compliance Audit Packs**:
- **`owasp-asvs`** — OWASP ASVS v4.0 (Authentication, Injection, Cryptography, Cleartext Transport `CP-COMP-002`)
- **`pci-dss`** — PCI-DSS v4.0 (Cardholder PAN console logging `CP-COMP-001`, Currency Math, Access Controls)
- **`hipaa`** — HIPAA Security Rule (ePHI log redaction, audit trails, TLS)
- **`nca-ecc-gdpr`** — Saudi NCA ECC / GDPR (PII minimization, cross-border telemetry safeguards)

Matching findings receive explicit `compliance_tags` badges in the UI, Markdown exports, and Executive PDF reports.

---

## 2. One-Click Executive PDF Audit Export
Click **Export PDF** on any completed job in the Cockpit:
- **CodePulse Desktop:** Uses native Electron `webContents.printToPDF()` + OS Save dialog to generate a crisp A4 Executive Security & Quality Audit PDF with Pulse Score, Severity Matrix, Patch Coverage, Reachability, and Compliance Tags.
- **Web / Docker CLI:** Opens `/api/jobs/:id/print` in clean Print-Ready HTML so `Ctrl+P` / **Save as PDF** works everywhere.

---

## 3. VS Code / Cursor Companion Extension (`extensions/vscode-codepulse`)
Connects VS Code or Cursor directly to `http://127.0.0.1:4310`:
- Live inline diagnostic squiggles with severity, reachability, and fix recommendations
- **CodePulse: Scan Workspace (`comprehensive`)**
- **CodePulse: Generate Unit Tests for Active File**

Build & install locally:
```bash
cd extensions/vscode-codepulse
npm install && npm run build
```
