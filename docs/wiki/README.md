# Publishing the CodePulse GitHub Wiki

Once the GitHub Wiki tab is initialized on `https://github.com/codepulse-oss/CodePulse/wiki` (create the first page or click "Create the first page" in the GitHub UI):

```bash
git clone https://github.com/codepulse-oss/CodePulse.wiki.git
cp docs/wiki/*.md CodePulse.wiki/
cd CodePulse.wiki
rm -f README.md
git add .
git commit -s -m "docs(wiki): publish complete v3.1.2 CodePulse Wiki"
git push origin master
```

Included Wiki pages:
- `_Sidebar.md`
- `Home.md`
- `Installation-and-Setup.md`
- `Scan-Modes-and-Detectors.md`
- `SEO-and-GEO-Auditing.md`
- `MCP-Bridge-and-Agent-Skills.md`
- `GitHub-App-and-Organization-Guide.md`
- `Privacy-Terms-and-Telemetry.md`

Automated sync runs via [`.github/workflows/sync-wiki.yml`](../../.github/workflows/sync-wiki.yml) whenever `docs/wiki/**` updates on `main`.
