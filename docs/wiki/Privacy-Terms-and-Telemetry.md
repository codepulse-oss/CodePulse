# Privacy, Terms & Opt-In Telemetry

- **[TERMS.md](https://github.com/codepulse-oss/CodePulse/blob/main/TERMS.md)**
- **[PRIVACY.md](https://github.com/codepulse-oss/CodePulse/blob/main/PRIVACY.md)**
- **[TELEMETRY_SETUP.md](https://github.com/codepulse-oss/CodePulse/blob/main/docs/TELEMETRY_SETUP.md)** (Cloudflare Worker + D1 + PostHog deployment)

## Strict Zero-Code Guarantee, Air-Gap Mode & Crash Intelligence (`v3.2.4`)
1. **Default Off:** Anonymous telemetry starts disabled (`telemetryOptIn = false`).
2. **Never Transmitted:** Zero source code, diffs, file paths, repository names, GitHub owners, API keys, scanned URLs, or usernames ever leave your device via CodePulse telemetry (PostHog capture sets `$ip: null`).
3. **15 AI Providers, `Pollinations.ai` & Strict Air-Gap Mode:** Named Multi-Profile Vault isolates keys in OS `safeStorage`; choosing keyless `Pollinations.ai` locks PrivacyFirewall + path anonymization ON after explicit consent; toggling **Strict Air-Gap Mode** halts all cloud AI & 7 public threat/DNS/RDAP API lookups immediately.
3. **Privacy-First Crash Diagnostics (`crash_report` + `~/.codepulse/crash.log`):** Unhandled errors across Electron Main/Renderer, API Queue, and Web UI write masked diagnostics locally (`2 MB` rotation), and when opted in send ONLY sanitized `errorComponent`, `errorCode`, and 16-char `errorFingerprint` — Worker validates & rejects raw paths/URLs with HTTP `400`.
4. **Full Inspection, Live Health & Maintainer Dashboard:** Click **Test Live Connection** or **Preview Exact Telemetry Payload** in **Settings → Privacy & Telemetry**, run `codepulse doctor`, and maintainers can view Bearer-protected D1 charts at `/stats` and `/dashboard`.
5. **Windows Uninstaller Data Choice & Contributor Safeguards:** Uninstall cleanly with optional local data retention (checkbox unchecked by default), and review anti-spam rules for Public URL scanning & Fork/PR contributions in `TERMS.md`.
