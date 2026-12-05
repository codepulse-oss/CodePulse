# SBOM, Cloud IaC & Sensitive Data Compliance (`v3.1.3`)

## 1. Native CycloneDX v1.5 & SPDX SBOM Generator
CodePulse generates standard Software Bills of Materials (`sbom.cdx.json` and SPDX `v2.3`) natively from repository lockfiles (`package-lock.json`, `requirements.txt`, `go.sum`, `Cargo.lock`) with package URLs (`purl`):

```bash
# CLI generation
npx -y @codepulse-oss/cli sbom --format cyclonedx --out ./sbom.cdx.json
npx -y @codepulse-oss/cli sbom --format spdx --out ./sbom.spdx.json
```

Inside **Cockpit → Security Trends**, click **Export CycloneDX SBOM**, or ask any connected AI agent to call MCP tool `generate_sbom`.

---

## 2. Deep Cloud, Container, Kubernetes, Terraform & GitHub Actions IaC Scanner (`CP-IAC-*`)
Deterministic YAML/HCL/Dockerfile inspection checks:
- **Dockerfiles (`CP-IAC-DOCKER-*`):** Missing non-root `USER`, unpinned `:latest` base tags, and remote `curl ... | sh` shell piping.
- **Docker Compose (`CP-IAC-COMP-*`):** `privileged: true` services and host `/var/run/docker.sock` mounts.
- **GitHub Actions (`CP-IAC-GHA-*`):** `pull_request_target` script injection (`${{ github.event.pull_request.* }}`), `permissions: write-all`, and unpinned third-party `@main`/`@master` Actions.
- **Terraform `.tf` (`CP-IAC-TF-*`):** Public S3 ACLs, wide-open `0.0.0.0/0` ingress rules on SSH/DB ports, and `encrypted = false` / `storage_encrypted = false`.
- **Kubernetes Manifests (`CP-IAC-K8S-*`):** `privileged: true`, `runAsUser: 0`, and host filesystem `hostPath:` mounts.

### Optional User-Installed External SARIF Scanners
When installed locally in user environments (`trivy`, `checkov`, `opengrep`, `semgrep`, `gitleaks`), CodePulse ingests their SARIF outputs automatically during external SAST passes without bundling copyleft/FSL code inside CodePulse.

---

## 3. Sensitive Data-Flow Classification (`PII`, `PCI`, `PHI`, `CREDENTIAL`)
Every reachability-annotated finding is automatically classified by sensitive data category (`data_class` & `data_classification_reasons`), mapped to `OWASP ASVS`, `PCI-DSS v4.0`, `HIPAA`, and `Saudi NCA ECC / GDPR`, and summarized inside **Sensitive Data Exposure Maps** in Executive Audit PDF reports (`/api/jobs/:id/print` & `/api/jobs/:id/export-pdf`).
