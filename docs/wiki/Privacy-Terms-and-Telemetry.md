# Privacy, Terms & Opt-In Telemetry

- **[TERMS.md](https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md)**
- **[PRIVACY.md](https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md)**
- **[TELEMETRY_SETUP.md](https://github.com/ymorningstar/CodePulse/blob/main/docs/TELEMETRY_SETUP.md)** (Cloudflare Worker + D1 + PostHog deployment)

## Strict Zero-Code Guarantee
1. **Default Off:** Anonymous telemetry starts disabled (`telemetryOptIn = false`).
2. **Never Transmitted:** Zero source code, diffs, file paths, repository names, GitHub owners, API keys, or usernames ever leave your device via CodePulse telemetry.
3. **Full Inspection:** Open **Settings → Privacy & Telemetry → Preview Exact Telemetry Payload** at any time to inspect the exact JSON schema before enabling or disabling telemetry.
