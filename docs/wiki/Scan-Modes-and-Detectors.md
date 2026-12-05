# Scan Modes & Exact Vulnerability Detectors

## Scan Modes

| Mode | Purpose | AI Tokens | Pipelines Executed |
| --- | --- | --- | --- |
| **`fast`** | Instant PR & pre-commit safety gate | **0** | Tree-sitter AST Blast Radius + Built-in Multi-Language SAST + OSV CVEs + Team Memory Filter |
| **`security`** | Deep OWASP, auth, secrets & CVE hunting | Low–Med | Fast + External Semgrep/Gitleaks/tsc + Cross-Layer Contract Radar + AI Security Verification |
| **`debate`** *(Default)* | Balanced precision with false-positive defense | Medium | Fast + Smart Cohesive Bundles + Two-Persona Debate (`Finder` vs `Skeptic` + Judge) + Position-Drift Validator |
| **`adversarial`** | Exploits, race conditions & financial edge cases | Med–High | Red-team hostile payload & TOCTOU concurrency passes across caller slices |
| **`deep`** | Thorough architectural & cross-module pass | High | Multi-pass AST bundle analysis + Cross-Layer Drift Radar + OSV + Position Validation |
| **`main_full`** | Whole-repository default branch audit | Scalable | SHA-cached Semantic Feature Slices + Cross-Layer Radar + OSV + optional SEO & GEO + Project Pulse Score |
| **`seo-geo`** | Web search & AI visibility visibility audit | 0–Low | Technical SEO (`CP-SEO-*`) + GEO AI Search Visibility (`CP-GEO-*`) + `seoScore` & `geoScore` |
| **`docs`** | Architectural documentation generator | Low | AST-grounded `ARCHITECTURE.md`, `API_CATALOG.md`, `DATABASE_ERD.md`, `RBAC_MATRIX.md` + offline Mermaid diagrams |

---

## Every Bug & Vulnerability CodePulse Catches

1. **Multi-Language Deterministic SAST (`CP-SEC-*`, `CP-SQL-*`, `CP-XSS-*`, `CP-AUTH-*`, `CP-FIN-*`, `CP-CONC-*`, `CP-NPE-*`):**
   - Exposed API keys, Gemini/OpenAI/Anthropic/GitHub/AWS secrets, hardcoded DB passwords (`CP-SEC-001`, `CP-SEC-002`).
   - SQL injection via interpolated template literals (`CP-SQL-001`) and Supabase/PostgREST `.or()` filter injection (`CP-SQL-002`).
   - XSS / RCE sinks (`dangerouslySetInnerHTML`, `.innerHTML`, `eval`, `new Function`) (`CP-XSS-001`).
   - Fail-open authentication, hardcoded `return true`, `rejectUnauthorized: false`, unverified `jwt.decode()` (`CP-AUTH-001`).
   - Floating-point currency math drift (`parseFloat(amount) * 0.14`) (`CP-FIN-001`).
   - Shared mutable state / non-atomic financial increments (`CP-CONC-001`).
2. **Zero-Token Dependency CVE Scanner (`osv.dev`):**
   - Parses `package.json`, `requirements.txt`, `Cargo.toml`, and `go.mod` and reports CVSS severity + patched guidance offline-safely.
3. **Cross-Layer Contract & Drift Radar:**
   - Compares SQL/Prisma schemas against TypeScript models (`amount_cents` vs `amount_dollars`, missing/ghost columns).
   - Flags unguarded `/admin`, `/billing`, `/refund` routes lacking RBAC checks and cookie-mutating endpoints missing CSRF/Origin checks.
   - Detects frontend `fetch('/api/...')` / `api('/api/...')` calls targeting non-existent or wrong-method backend routes.
4. **Technical SEO & GEO AI Visibility (`CP-SEO-*`, `CP-GEO-*`):**
   - See [SEO & GEO Auditing](./SEO-and-GEO-Auditing).
5. **External Pluggable SAST & Position-Drift Validator:**
   - Normalizes RDFormat / SARIF / errorformat outputs from Semgrep, Gitleaks, TypeScript `tsc`, Ruff, Bandit, or Custom Rule Packs, then drops hallucinated file paths/lines deterministically.
