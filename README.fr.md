<p align="center">
  <img src="./docs/logo.svg" width="96" height="96" alt="CodePulse Logo" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>Plateforme Multi-OS & Auto-Hébergeable d’Intelligence Code IA, Revue Hybride AST+SAST, Audit Complet, SEO & GEO et Vérification MCP en Boucle Fermée</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | <a href="./README.es.md">Español</a> | <a href="./README.ar.md">العربية</a> | <strong>Français</strong> · <a href="./docs/wiki/Home.md">Wiki</a>
</p>

> **Une seule clé API IA (BYOK). Zéro serveur VPS ou abonnement cloud requis.** Téléchargez l’application de bureau pour **Windows** (`CodePulse-Setup-1.2.0-x64.exe`), **macOS** (`CodePulse-1.2.0-arm64.dmg` / `x64.dmg`) ou **Linux** (`.deb`, `.rpm`, `.AppImage`, `.tar.gz`), terminez l’assistant en 4 étapes et exécutez revues AST+SAST, radar multicouche, CVE OSV, audit SEO & GEO ou serveur MCP (`/mcp`).

---

## Nouveautés de la version `v1.2.0`

- **Installateurs Multi-Plateformes Complets :**
  - **Windows (`x64`) :** `CodePulse-Setup-1.2.0-x64.exe` (mises à jour automatiques & barre système) et `CodePulse-Portable-1.2.0-x64.exe`.
  - **macOS (`arm64` Apple Silicon & `x64` Intel — Build open-source non signé gratuit) :** `CodePulse-1.2.0-arm64.dmg` / `x64.dmg` & `.zip`. Au premier lancement : **Clic droit → Ouvrir** ou `xattr -cr /Applications/CodePulse.app`.
  - **Linux (`x64` Toutes Distributions) :** `.deb` (Ubuntu/Debian/Mint), `.rpm` (Fedora/RHEL/openSUSE), `.AppImage` et `.tar.gz`.
- **Worker Arrière-Plan Non-Bloquant (`utilityProcess`) + Explorateur Hiérarchique Repliable + Centre de Paramètres (`Ctrl+,`) :** Interface fluide en **4 langues (`EN` par défaut / `ES` / `AR` RTL / `FR`)** et **3 thèmes (`Obsidian Dark`, `Midnight Slate`, `Clean Light`)**, notifications Toast et gestion dynamique de la file (`1–16`).
- **Nouvel Audit SEO Technique & GEO (`seo-geo` — Visibilité ChatGPT, Perplexity, Claude, Gemini) :** Contrôle `<title>`, méta-descriptions, `canonical`/`hreflang`, `robots.txt`/`sitemap.xml`, `public/llms.txt`, Schema.org `JSON-LD`, pièges CSR `"use client"` et blocages de bots IA (`GPTBot`, `PerplexityBot`, `ClaudeBot`), avec scores `seoScore` & `geoScore` (`0–100`).
- **Télémétrie Hybride Opt-In via Cloudflare Worker + D1 + PostHog ([`infra/telemetry-worker/`](./infra/telemetry-worker/)) :** Désactivée par défaut (`telemetryOptIn = false`) ; ne collecte jamais de code source, chemins de fichiers, noms de dépôts ou clés API.

---

## Modes d’Analyse & Détecteurs

| Mode | Portée & Moteurs | Jetons IA |
| --- | --- | --- |
| **`fast`** | Graphe AST Blast-Radius + SAST Multi-Langages + CVE OSV + Mémoire d’Équipe | **0 jeton** |
| **`security`** | OWASP, Auth, Secrets, SQLi, XSS + Radar Multicouche + CVE OSV | Faible–Moy |
| **`debate`** *(Défaut)* | Paquets AST cohésifs + Débat à 2 Personas sur 1 clé + Validateur de Position | Moyen |
| **`adversarial`** | Simulation d’exploits, conditions de course TOCTOU et précision financière | Moy–Élevé |
| **`deep`** | Analyse multi-passes approfondie + Radar de Dérive SQL↔API↔UI + OSV | Élevé |
| **`main_full`** | Audit incrémental par tranches sémantiques de `main` + Score Pulse (`0–100`) | Évolutif |
| **`seo-geo`** | Audit **SEO** technique & visibilité générative IA **GEO** | 0–Faible |
| **`docs`** | Génération `ARCHITECTURE.md`, API, ERD & RBAC avec Mermaid hors-ligne | Faible |

- **Téléchargements :** [**GitHub Releases (`v1.2.0`)**](https://github.com/ymorningstar/CodePulse/releases/latest)
- **CLI & Docker :** `npx codepulse install` · `npx codepulse ui` · `docker compose up -d` (`ghcr.io/ymorningstar/codepulse:latest`)
- **Benchmark AACR (`benchmarks/run-eval.ts`) :** **100.0% Précision · 100.0% Rappel · 100.0% F1 · 95% de jetons économisés**.
- **Légal & Wiki :** [`docs/wiki/`](./docs/wiki/Home.md) · [`PRIVACY.md`](./PRIVACY.md) · [`TERMS.md`](./TERMS.md) · [`LICENSE`](./LICENSE) (`AGPL-3.0-only`) · [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).
