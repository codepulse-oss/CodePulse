<div align="center">

<img src="./docs/logo.svg" width="96" alt="Logo CodePulse" />

<h1>CodePulse <code>v2.0.0</code></h1>

<p><strong>Cockpit d’Intelligence Code, Sécurité, Atteignabilité, Couverture et Vérification en Boucle Fermée</strong></p>
<p>Graphe AST Tree-sitter Local · Chemins d’Atteignabilité (Taint) · Couverture de Patch &amp; Génération de Tests · Ultrareview Agentique Multi-Tours · Conformité &amp; Export PDF · GitHub, GitLab et Bitbucket</p>

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md">العربية</a> ·
  <a href="./README.fr.md"><strong>Français</strong></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/codeql.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/codeql.yml/badge.svg" alt="CodeQL" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag" alt="Dernière Version" /></a>
  <a href="https://www.npmjs.com/package/@codepulse-oss/cli"><img src="https://img.shields.io/npm/v/@codepulse-oss/cli?label=%40codepulse-oss%2Fcli" alt="npm @codepulse-oss/cli" /></a>
</p>
<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/Licence-AGPL--3.0-blue.svg" alt="AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-emerald.svg" alt="MIT" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/pkgs/container/codepulse"><img src="https://img.shields.io/badge/Docker-ghcr.io%2Fymorningstar%2Fcodepulse-2496ED?logo=docker&logoColor=white" alt="Docker" /></a>
  <a href="./extensions/vscode-codepulse"><img src="https://img.shields.io/badge/VS%20Code-Companion%202.0-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>Télécharger Bureau</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>Wiki Officiel</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>GitHub App</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>Confidentialité</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>Conditions</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse"><strong>Étoile sur GitHub ⭐</strong></a>
</p>

<br />

<img src="./docs/screenshots/cockpit-overview.svg" width="92%" alt="Aperçu CodePulse v2.0" />

</div>

---

## Pourquoi CodePulse ?

La plupart des outils envoient des diffs bruts vers un cloud SaaS externe sans voir les appelants AST, les chemins réels d’exploitabilité, la couverture des tests ou les schémas SQL. **CodePulse** réunit **analyse statique déterministe**, **graphes AST Tree-sitter WASM**, **atteignabilité des vulnérabilités**, **couverture de patch + synthèse de tests**, **radar de dérive multicouche & multi-dépôts**, et **Ultrareview Agentique + Débat Adversarial BYOK**.

- **100 % Local-First :** Fonctionne sur Windows, macOS (`arm64` / `x64`), Linux (`.deb`, `.rpm`, `.AppImage`, `.tar.gz`) ou Docker avec chiffrement natif des clés (`safeStorage`).
- **BYOK Clé Unique :** Utilisez une seule clé **Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenRouter**, **Ollama** (local) ou tout proxy compatible OpenAI.
- **94 % d’Économie de Tokens et 100 % F1 :** Réduit le contexte de `8 896` à `556` tokens tout en atteignant **100,0 % de précision** et **100,0 % de rappel** en **`866 ms`** ([AACR-Bench](benchmarks/run-eval.ts)).

---

## Comparatif

| Capacité | **CodePulse `v2.0.0`** | CodeRabbit | Graphite Diamond | SonarQube | Semgrep |
| --- | :---: | :---: | :---: | :---: | :---: |
| **100 % Local + Coffre Chiffré OS** | **Oui** | Non (SaaS) | Non (SaaS) | Auto-hébergé | CLI / SaaS |
| **BYOK Clé Unique (Gemini/OpenAI/Claude/Ollama)** | **Oui** | Enterprise | Non | Non | SaaS IA |
| **AST Blast Radius + Atteignabilité** | **Oui** | Graphe | Stack graph | Limité | Pro |
| **Ultrareview Agentique Multi-Tours + Débat** | **Oui** | Simple | Simple | Non | Non |
| **Couverture de Patch + Générateur de Tests** | **Oui** | Payant | Non | Couverture | Non |
| **Radar Multicouche + Groupes Multi-Dépôts** | **Oui** | Non | Non | Non | Non |
| **Packs Conformité + Export PDF Exécutif** | **Oui** | Partiel | Non | Enterprise | Pro |
| **Audit SEO Technique + Visibilité GEO IA** | **Oui** | Non | Non | Non | Non |
| **Serveur MCP Fermé (11 Outils)** | **Oui** | CLI bêta | Non | Bêta | Bêta |

---

## Architecture (`v2.0.0`)

```mermaid
flowchart LR
  subgraph Entry["Surfaces Développeur"]
    UI["Cockpit Bureau / Web (10 Thèmes · EN/ES/AR/FR)"]
    IDE["Extension VS Code & Cursor"]
    CLI["npx @codepulse-oss/cli / GitHub Action"]
    MCP["MCP Fermé (11 Outils · stdio & /mcp)"]
  end

  subgraph Core["Moteur @codepulse-oss/core"]
    AST["Graphe AST Tree-sitter & Atteignabilité"]
    COV["Couverture (LCOV/Istanbul/Cobertura/Go) & Génération Tests"]
    SAST["15+ Familles : SAST, OSV CVE, Radar, SEO/GEO & Conformité"]
    ULTRA["Ultrareview Agentique (5 Tours) & Débat Dual"]
  end

  subgraph Actions["Vérification & Forges Git"]
    FIX["Auto-Fix en Worktree + Revalidation"]
    HOSTS["GitHub · GitLab · Bitbucket · Stacked PRs · /commit-fix"]
    PDF["Export PDF Exécutif & Rapports Markdown"]
  end

  UI --> Core
  IDE --> Core
  CLI --> Core
  MCP --> Core
  Core --> FIX
  Core --> HOSTS
  Core --> PDF
```

---

## 9 Modes d’Analyse & Détecteurs Complets

- **`comprehensive`** *(Phare)* : **Audit Spectre Complet** combinant AST + Atteignabilité + Couverture + SAST + Détecteurs étendus + OSV CVE + Radar + Conformité + SEO/GEO (`seoScore` / `geoScore`) + Ultrareview & Débat.
- **`ultrareview`** : Boucle agentique jusqu’à 5 tours d’inspection en lecture seule (`read_file_lines`, `get_symbol_definition`, `find_callers`, `inspect_db_schema`).
- Autres modes : `debate`, `adversarial`, `security`, `seo-geo`, `deep`, `main_full`, `fast` (`0` token), `docs`.
- **Conformité (`OWASP ASVS`, `PCI-DSS`, `HIPAA`, `Saudi NCA ECC / GDPR`)**, **Export PDF**, **GitLab + Bitbucket**, **Stacked PRs**, **`/commit-fix` sécurisé**, et **Groupes Multi-Dépôts**.

---

## 10 Thèmes Soignés & 4 Langues

<div align="center">
  <img src="./docs/screenshots/themes-showcase.svg" width="90%" alt="10 Thèmes CodePulse" />
</div>

- **10 Palettes WCAG AA/AAA :** `Obsidian`, `Slate`, `Nord Arctic`, `Tokyo Night`, `Emerald`, `Rosé Pine`, `Dracula`, `Solar Amber`, `Clean Light` et `Warm Paper`.
- **4 Langues :** `English` (défaut), `Español`, `العربية` (`RTL` avec police **`Cairo`** locale) et `Français`.

---

## Installation (`v2.0.0`)

Téléchargez les paquets depuis [**GitHub Releases (`v2.0.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v2.0.0) :
- **Windows (`x64`) :** `CodePulse-Setup-2.0.0-x64.exe`, `CodePulse-Portable-2.0.0-x64.exe`, **Scoop**, **WinGet**.
- **macOS (`arm64` / `x64`) :** `CodePulse-2.0.0-arm64.dmg` / `.zip` et `CodePulse-2.0.0-x64.dmg` / `.zip`.
- **Linux (`x64`) :** `.deb`, `.rpm`, `.AppImage`, `.tar.gz`.

```bash
npx -y @codepulse-oss/cli install
npx -y @codepulse-oss/cli ui
npx -y @codepulse-oss/cli review --local --mode comprehensive --save-md
docker compose up -d
```

---

## Confidentialité, Sécurité & Licences
- **Télémétrie Opt-In (désactivée par défaut) :** Code et clés restent locaux. Consultez [`PRIVACY.md`](./PRIVACY.md), [`TERMS.md`](./TERMS.md) et [`SECURITY.md`](./SECURITY.md) (`0` vulnérabilité en production via `npm audit --omit=dev`).
- **Double Licence :** Cœur sous [`AGPL-3.0-only`](./LICENSE) ; `@codepulse-oss/mcp-client-sdk`, `action.yml` et modèles sous [`MIT`](./templates/LICENSE). Licence commerciale : [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) · Contribution : [`CONTRIBUTING.md`](./CONTRIBUTING.md) · Marques : [`TRADEMARK.md`](./TRADEMARK.md) & [`NOTICE`](./NOTICE).
