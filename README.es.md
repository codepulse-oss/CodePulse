<div align="center">

<h1>CodePulse</h1>

<p><strong>Inteligencia de Código, Seguridad y Visibilidad IA</strong></p>
<p>Grafo AST Local · Seguridad y Fiabilidad Multicapa · Auditoría Integral · SEO y GEO IA · Verificación en Bucle Cerrado</p>

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.es.md"><strong>Español</strong></a> ·
  <a href="./README.ar.md">العربية</a> ·
  <a href="./README.fr.md">Français</a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml"><img src="https://github.com/ymorningstar/CodePulse/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><img src="https://img.shields.io/github/v/release/ymorningstar/CodePulse?display_name=tag" alt="Último Lanzamiento" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="Licencia: AGPL-3.0" /></a>
  <a href="./templates/LICENSE"><img src="https://img.shields.io/badge/SDK%20%26%20Skills-MIT-emerald.svg" alt="SDK y Skills: MIT" /></a>
</p>

<p>
  <a href="https://github.com/ymorningstar/CodePulse/releases/latest"><strong>Descargar App de Escritorio</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/wiki"><strong>Wiki de Documentación</strong></a> ·
  <a href="https://github.com/apps/codepulsebot"><strong>GitHub App</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md"><strong>Política de Privacidad</strong></a> ·
  <a href="https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md"><strong>Términos de Uso</strong></a>
</p>

</div>

---

## ¿Por qué CodePulse?

CodePulse combina **Grafos de Dependencia AST (Tree-sitter WASM)**, **Análisis SAST + 7 Familias de Detectores Extendidos**, **Escaneo CVE OSV**, **Radar de Contrato Multicapa (DB ↔ API ↔ UI)**, **Auditoría SEO y Visibilidad GEO IA** y **Debate Adversarial BYOK de Dos Personas** en una aplicación de escritorio nativa, CLI, servidor Docker e integración GitHub.

- **Ejecución Local y Privada:** Tu código fuente y claves cifradas localmente (`safeStorage`) nunca salen hacia servidores de CodePulse.
- **Un Solo Proveedor BYOK:** Google Gemini, OpenAI, Anthropic Claude, OpenRouter, Ollama local o endpoints compatibles con OpenAI.
- **95% Ahorro de Tokens y 100% Precisión en Benchmark:** `258` tokens frente a `4,892` en [AACR-Bench](benchmarks/run-eval.ts).
- **Poller de GitHub Bajo Control:** `autoScanOpenPrsOnPoll` viene **desactivado por defecto**; detecta actualizaciones en PRs y espera tu confirmación **Review Now** para evitar consumo inesperado de tu clave API.

---

## Modos de Auditoría y Cobertura Completa

| Modo | Propósito | Tokens AI | Motores Ejecutados |
| --- | --- | --- | --- |
| **`comprehensive`** *(Insignia)* | **Auditoría Integral** completa | Adaptativo | AST + SAST + 7 Familias Extendidas + OSV CVE + Radar Multicapa + SEO y GEO + Debate Adversarial |
| **`debate`** *(PR por defecto)* | Máxima precisión con defensa contra falsos positivos | Medio | AST + SAST + Detectores Extendidos + Debate (`Finder` vs `Skeptic`) + Validador de Coordenadas |
| **`adversarial`** | Pruebas de estrés de seguridad y concurrencia | Medio–Alto | Auditoría hostil de exploits, condiciones de carrera TOCTOU y precisión financiera |
| **`security`** | Seguridad OWASP, secretos y CVEs | Bajo–Medio | SAST + Semgrep/Gitleaks (opcional) + OSV + Config/CI + Radar |
| **`seo-geo`** | Auditoría SEO técnico y visibilidad GEO IA | 0–Bajo | Checks `CP-SEO-*` y `CP-GEO-*` (`llms.txt`, JSON-LD, rastreadores IA) |
| **`deep`** | Revisión arquitectónica multipasada | Alto | Análisis por paquetes AST + Radar Multicapa + OSV |
| **`fast`** | Puerta rápida sin consumo de tokens | **0** | Tree-sitter AST + SAST determinista |
| **`docs`** | Generador vivo de documentación AST | Bajo | `ARCHITECTURE.md`, `API_CATALOG.md`, `DATABASE_ERD.md`, `RBAC_MATRIX.md` + Mermaid |

### Categorías de Detectores (`v1.3.0`)
- **Seguridad y Autenticación:** Claves expuestas, SQLi, PostgREST `.or()`, XSS/RCE, autenticación abierta (`jwt.decode`), inyección de comandos.
- **Finanzas y Concurrencia:** Aritmética flotante en moneda (`parseFloat`), estado mutable no atómico, operadores `!` sobre JSON/requests.
- **Dependencias CVE (`osv.dev`):** Análisis en `package.json`, `requirements.txt`, `Cargo.toml` y `go.mod`.
- **Radar Multicapa:** Desfase entre tablas SQL/Prisma y tipos TypeScript, rutas `/admin`/`/billing` sin guardias, llamadas API rotas entre frontend y backend.
- **Rendimiento y N+1:** `await` dentro de `.map()`/bucles, `SELECT *` sin `WHERE`/`LIMIT`, `useEffect` sin limpieza, `fetch()` en servidor sin `AbortSignal`.
- **Fiabilidad:** Bloques `catch {}` vacíos, guardias permisivas `|| true`, comparaciones de secretos con `===` en lugar de `timingSafeEqual`.
- **Accesibilidad (`a11y`):** `<img>` sin `alt`, `<div>`/`<span>` clicables sin teclado/rol, `<input>` sin etiqueta, `<html>` sin `lang`.
- **Entorno, Docker y CI:** Variables `NEXT_PUBLIC_*`/`VITE_*` con nombres secretos, CORS `*` con credenciales, Dockerfiles con `root` o `:latest`, `curl | bash`, workflows con `write-all` o interpolación insegura.
- **Código Muerto e i18n/RTL:** Imports relativos rotos, `debugger;`, código inalcanzable tras `return`, propiedades CSS direccionales en hojas RTL y claves de idioma faltantes.

---

## Instalación (`v1.3.0`)

Descarga los instaladores desde [**GitHub Releases (`v1.3.0`)**](https://github.com/ymorningstar/CodePulse/releases/tag/v1.3.0):

- **Windows (`x64`):** `CodePulse-Setup-1.3.0-x64.exe` (incluye diálogo en el desinstalador para conservar o eliminar datos en `%APPDATA%\CodePulse`), `CodePulse-Portable-1.3.0-x64.exe`, **Scoop** (`scoop install https://raw.githubusercontent.com/ymorningstar/CodePulse/main/packaging/scoop/codepulse.json`) y **WinGet** (`winget install CodePulse.CodePulse`).
- **macOS (`arm64` Apple Silicon y `x64` Intel):** `CodePulse-1.3.0-arm64.dmg` / `.zip` y `CodePulse-1.3.0-x64.dmg` / `.zip` (consulta la [guía macOS en la Wiki](https://github.com/ymorningstar/CodePulse/wiki/Installation-and-Setup#macos-troubleshooting) para el primer inicio).
- **Linux (`x64`):** `CodePulse-1.3.0-amd64.deb`, `CodePulse-1.3.0-x86_64.rpm`, `CodePulse-1.3.0-x86_64.AppImage` y `CodePulse-1.3.0-x64.tar.gz`.

```bash
npx codepulse install     # Conecta Antigravity, Cursor, Claude Code, Codex, Windsurf, OpenCode
npx codepulse ui          # Abre el panel local en http://127.0.0.1:4310
docker compose up -d      # Servidor Docker con endpoint MCP HTTP (/mcp)
```

---

## Privacidad, Términos y Licencias
- [**Política de Privacidad (`PRIVACY.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/PRIVACY.md) · [**Términos de Uso (`TERMS.md`)**](https://github.com/ymorningstar/CodePulse/blob/main/TERMS.md) · [**Configuración de Telemetría Opcional**](./docs/TELEMETRY_SETUP.md)
- Núcleo bajo [`AGPL-3.0-only`](./LICENSE); `@codepulse/mcp-client-sdk`, `action.yml` y plantillas de skills bajo [`MIT`](./templates/LICENSE).
