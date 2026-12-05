# CodePulse Terms of Service

_Effective Date: December 5, 2026_

Welcome to **CodePulse**. By downloading, installing, or running the CodePulse Desktop App, CLI, Server, Docker image, or GitHub App (`CodePulsebot`), you agree to these Terms.

## 1. Open-Source & Dual Licensing
- Core CodePulse engine, server, desktop app, CLI, and web UI are licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [`LICENSE`](./LICENSE).
- Client SDKs (`packages/mcp-client-sdk`), IDE skill templates (`templates/`), and workflow definitions (`action.yml`) are licensed under **MIT** — see [`templates/LICENSE`](./templates/LICENSE).
- Organizations wishing to run CodePulse as proprietary private SaaS or white-label commercial software without AGPL obligations may acquire a commercial license — see [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

## 2. Bring Your Own AI Key & Third-Party Providers
- You are solely responsible for complying with the terms, rate limits, and billing policies of your chosen AI provider (Google Gemini, OpenAI, Anthropic, OpenRouter, Ollama, or self-hosted endpoints) and GitHub API usage limits.
- CodePulse provides AI-assisted findings, blast-radius analysis, SEO/GEO suggestions, and optional isolated git worktree auto-fix patches as developer engineering aids.

## 3. Acceptable Use & Developer Verification Responsibility
- **Always review automated patches and SAST/AI recommendations before merging into production.** CodePulse enforces `revalidate` verification before promoting findings to `verified_fixed`, but final merge approval and deployment responsibility rest with your engineering team.
- You agree not to use `CodePulsebot` or CodePulse automation to abuse third-party repositories or automate unauthorized spam/scraping.

## 4. Disclaimer of Warranties & Limitation of Liability
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THE USE OF THE SOFTWARE.

## 5. Trademark
`CodePulse` and associated branding remain protected trademarks — see [`TRADEMARK.md`](./TRADEMARK.md).
