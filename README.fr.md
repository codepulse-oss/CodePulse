<div align="center">

<h1>CodePulse</h1>

<p><strong>Intelligence Code, Sécurité et Visibilité IA</strong></p>
<p>Graphe AST Local · Sécurité &amp; Fiabilité Multi-Couches · Audit Spectre Complet · SEO &amp; GEO IA · Vérification en Boucle Fermée</p>

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.ar.md">العربية</a> ·
  <a href="./README.fr.md"><strong>Français</strong></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag" alt="Dernière Version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="Licence : AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-emerald.svg" alt="SDK & Skills : MIT" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>Télécharger l’App Bureau</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>Wiki Documentation</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>GitHub App</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>Confidentialité</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>Conditions</strong></a>
</p>

</div>

---

## Pourquoi CodePulse ?

CodePulse combine **Graphes AST Tree-sitter WASM**, **SAST + 7 Familles de Détecteurs Étendus**, **Scanner CVE OSV**, **Radar de Dérive Multicouche (DB ↔ API ↔ UI)**, **Audit SEO & GEO IA** et **Débat Adversarial BYOK à Deux Personas** dans une interface bureau épurée, une CLI, un conteneur Docker et une intégration GitHub.

- **100% Local & Sécurisé :** Votre code source et vos clés API chiffrées localement (`safeStorage`) ne quittent jamais votre poste vers nos serveurs.
- **Clé Unique BYOK :** Google Gemini, OpenAI, Anthropic Claude, OpenRouter, Ollama local ou endpoint compatible OpenAI.
- **95% d’Économie de Jetons & 100% Précision :** `258` jetons contre `4 892` avec `1.00` F1 sur [AACR-Bench](benchmarks/run-eval.ts).
- **Poller GitHub Opt-In :** `autoScanOpenPrsOnPoll` est **désactivé par défaut** ; vous êtes notifié des mises à jour PR et gardez le contrôle avec **Review Now**.

---

## Modes d’Audit et Couverture Complète

| Mode | Usage | Jetons IA | Moteurs Exécutés |
| --- | --- | --- | --- |
| **`comprehensive`** *(Phare)* | **Audit Spectre Complet** unifié | Adaptatif | AST + SAST + 7 Familles Étendues + OSV CVE + Radar + SEO & GEO + Débat Adversarial |
| **`debate`** *(PR défaut)* | Précision maximale sans faux positifs | Moyen | AST + SAST + Détecteurs Étendus + Débat (`Finder` vs `Skeptic`) + Validation Coordonnées |
| **`adversarial`** | Tests de stress sécurité & concurrence | Moyen–Élevé | Payloads hostiles, races TOCTOU, chemins fail-open et calculs financiers |
| **`security`** | OWASP, secrets, auth & CVE | Faible–Moyen | SAST + Semgrep/Gitleaks (optionnel) + OSV + Config/CI + Radar |
| **`seo-geo`** | Visibilité Web SEO & IA GEO | 0–Faible | Règles `CP-SEO-*` et `CP-GEO-*` (`llms.txt`, JSON-LD, bots IA) |
| **`deep`** | Revue architecturale multi-passes | Élevé | Paquets AST cohérents + Radar Multicouche + OSV |
| **`fast`** | Garde rapide sans jetons IA | **0** | Tree-sitter AST + SAST déterministe |
| **`docs`** | Documentation vivante AST | Faible | `ARCHITECTURE.md`, `API_CATALOG.md`, `DATABASE_ERD.md`, `RBAC_MATRIX.md` + Mermaid |

---

## Installation (`v1.3.0`)

Téléchargez les paquets depuis [**GitHub Releases (`v1.3.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v1.3.0) :

- **Windows (`x64`) :** `CodePulse-Setup-1.3.0-x64.exe` (avec option du désinstalleur pour conserver ou supprimer `%APPDATA%\CodePulse`), `CodePulse-Portable-1.3.0-x64.exe`, **Scoop** et **WinGet**.
- **macOS (`arm64` Apple Silicon & `x64` Intel) :** `CodePulse-1.3.0-arm64.dmg` / `.zip` et `CodePulse-1.3.0-x64.dmg` / `.zip` (voir [la rubrique macOS du Wiki](https://github.com/ymorningstar/CodePulse/wiki/Installation-and-Setup#macos-troubleshooting) pour le premier lancement).
- **Linux (`x64`) :** `CodePulse-1.3.0-amd64.deb`, `CodePulse-1.3.0-x86_64.rpm`, `CodePulse-1.3.0-x86_64.AppImage` et `CodePulse-1.3.0-x64.tar.gz`.

```bash
npx codepulse install     # Connecte Antigravity, Cursor, Claude Code, Codex, Windsurf, OpenCode
npx codepulse ui          # Lance l’interface locale sur http://127.0.0.1:4310
docker compose up -d      # Serveur Docker avec endpoint MCP HTTP (/mcp)
```

---

## Confidentialité, Conditions & Licences
- [**Politique de Confidentialité (`PRIVACY.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md) · [**Conditions d’Utilisation (`TERMS.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md) · [**Guide Télémétrie Opt-In**](./docs/TELEMETRY_SETUP.md)
- Noyau sous [`AGPL-3.0-only`](./LICENSE) ; SDK client et modèles sous [`MIT`](./templates/LICENSE).
