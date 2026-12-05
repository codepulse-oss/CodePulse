<p align="center">
  <img src="./docs/logo.svg" width="96" height="96" alt="CodePulse Logo" />
</p>

<h1 align="center">CodePulse</h1>

<p align="center">
  <strong>Plataforma Nativa de Escritorio y Auto-Hospedable de Inteligencia de Código IA, Revisión Híbrida AST+SAST, Auditoría Completa, SEO y GEO y Verificación MCP en Bucle Cerrado</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>Español</strong> | <a href="./README.ar.md">العربية</a> | <a href="./README.fr.md">Français</a> · <a href="./docs/wiki/Home.md">Wiki</a>
</p>

> **Una sola clave API de IA (BYOK). Cero servidores VPS ni suscripciones en la nube.** Descarga la aplicación nativa para **Windows** (`CodePulse-Setup-1.2.0-x64.exe`), **macOS** (`CodePulse-1.2.0-arm64.dmg` / `x64.dmg`) o **Linux** (`.deb`, `.rpm`, `.AppImage`, `.tar.gz`), completa el asistente de 4 pasos (Clave IA + Device Flow de GitHub + Repositorio + Privacidad/Términos) y audita repositorios públicos y privados o conecta agentes MCP (`/mcp`) desde tu equipo o Docker.

---

## Novedades de la versión `v1.2.0`

- **Instaladores Multiplataforma Completos:**
  - **Windows (`x64`):** `CodePulse-Setup-1.2.0-x64.exe` (con actualizaciones automáticas y Bandeja del Sistema) y `CodePulse-Portable-1.2.0-x64.exe`.
  - **macOS (`arm64` Apple Silicon y `x64` Intel — Compilación gratuita sin firmar):** `CodePulse-1.2.0-arm64.dmg` / `x64.dmg` y `.zip`. Al abrir por primera vez: **Clic derecho → Abrir** o `xattr -cr /Applications/CodePulse.app`.
  - **Linux (`x64`):** `.deb` (Ubuntu/Debian/Mint), `.rpm` (Fedora/RHEL/openSUSE), `.AppImage` y `.tar.gz`.
- **Motor Sin Bloqueos (`utilityProcess`) + Explorador Jerárquico Colapsable + Centro de Ajustes (`Ctrl+,`):** Interfaz rápida a 60fps en **4 idiomas (`EN` por defecto / `ES` / `AR` RTL / `FR`)** y **3 temas (`Obsidian Dark`, `Midnight Slate`, `Clean Light`)**, notificaciones Toast y controles claros de limpieza.
- **Nuevo Auditor de SEO Técnico y GEO (Visibilidad en ChatGPT, Perplexity, Claude y Gemini):** Analiza etiquetas `<title>`, meta descripciones, `canonical`/`hreflang`, `robots.txt`/`sitemap.xml`, `public/llms.txt`, Schema.org `JSON-LD`, trampas CSR `"use client"` y bloqueos a bots de IA (`GPTBot`, `PerplexityBot`, `ClaudeBot`), calculando `seoScore` y `geoScore` (`0–100`).
- **Telemetría Híbrida Opcional con Cloudflare Worker + D1 + PostHog ([`infra/telemetry-worker/`](./infra/telemetry-worker/)):** Desactivada por defecto (`telemetryOptIn = false`); nunca envía código fuente, rutas, nombres de repositorios ni claves API.

---

## Todos los Modos de Análisis y Qué Detecta CodePulse

| Modo | Alcance y Motores | Tokens IA |
| --- | --- | --- |
| **`fast`** | Grafo AST Blast-Radius + SAST Multi-Lenguaje + CVE OSV + Memoria del Equipo | **0 tokens** |
| **`security`** | OWASP, Auth, Secretos, SQLi, XSS + Radar Multicapa + CVE OSV | Bajo–Medio |
| **`debate`** *(Defecto)* | Paquetes cohesivos AST + Debate de Dos Personas con 1 sola clave + Validador de Posición | Medio |
| **`adversarial`** | Simulación hostil de exploits, condiciones de carrera TOCTOU y precisión financiera | Medio–Alto |
| **`deep`** | Análisis multi-pasada profundo + Radar de Contrato SQL↔API↔UI + OSV | Alto |
| **`main_full`** | Auditoría incremental por bloques semánticos de `main` + Pulse Score (`0–100`) | Escalable |
| **`seo-geo`** | Auditoría técnica **SEO** y **GEO** para buscadores y motores generativos IA | 0–Bajo |
| **`docs`** | Genera `ARCHITECTURE.md`, API, ERD de BD y Matriz RBAC con Mermaid sin internet | Bajo |

**Defectos y Vulnerabilidades Detectadas:** Secretos expuestos (`CP-SEC-*`), Inyección SQL/PostgREST (`CP-SQL-*`), XSS/RCE (`CP-XSS-*`), Fallos de Autenticación/RBAC/CSRF (`CP-AUTH-*`), Aritmética flotante monetaria (`CP-FIN-*`), Concurrencia (`CP-CONC-*`), Deriva de contrato DB↔TypeScript↔UI, CVE de dependencias vía `osv.dev`, y errores SEO/GEO (`CP-SEO-*`, `CP-GEO-*`).

---

## Instalación Rápida, CLI, Docker y MCP

- **Descargas de Escritorio:** [**GitHub Releases (`v1.2.0`)**](https://github.com/ymorningstar/CodePulse/releases/latest)
- **CLI Global / Zero-Install (`Node >= 22`):** `npx codepulse install` · `npx codepulse ui` · `npx codepulse scan --seo-geo`
- **Docker con endpoint HTTP `/mcp`:** `docker compose up -d` (`ghcr.io/ymorningstar/codepulse:latest`)
- **Benchmark AACR (`benchmarks/run-eval.ts`):** **100.0% Precisión · 100.0% Recall · 100.0% F1 · 95% ahorro de tokens**.
- **Documentación y Legal:** [`docs/wiki/`](./docs/wiki/Home.md) · [`PRIVACY.md`](./PRIVACY.md) · [`TERMS.md`](./TERMS.md) · [`LICENSE`](./LICENSE) (`AGPL-3.0-only`) · [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).
