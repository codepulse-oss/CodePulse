import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  mapSeverityToTier,
  type FindingSeverity,
  type NormalizedDiagnostic,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

type IacTargetKind = 'dockerfile' | 'compose' | 'gha' | 'terraform' | 'k8s' | 'helm' | 'cloudformation';

interface BundledIacRule {
  id: string;
  target: IacTargetKind;
  severity: FindingSeverity;
  cwe: string;
  pattern: string;
  patternCheck?: string;
  negate?: boolean;
  title: string;
  body: string;
  rec: string;
}

let cachedIacRules: BundledIacRule[] | null = null;

function loadBundledIacRules(): BundledIacRule[] {
  if (cachedIacRules) return cachedIacRules;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    path.resolve(__dirname, '../../data/iac-rules.json'),
    path.resolve(__dirname, '../../../data/iac-rules.json'),
    path.resolve(process.cwd(), 'packages/core/data/iac-rules.json'),
    ...(resourcesPath ? [path.join(resourcesPath, 'data', 'iac-rules.json')] : [])
  ];
  for (const p of candidates) {
    try {
      if (!fsSync.existsSync(p)) continue;
      const parsed = JSON.parse(fsSync.readFileSync(p, 'utf8')) as { rules?: BundledIacRule[] };
      if (Array.isArray(parsed.rules)) {
        cachedIacRules = parsed.rules;
        return cachedIacRules;
      }
    } catch {
      // try next path
    }
  }
  cachedIacRules = [];
  return cachedIacRules;
}

export function getBundledIacRulesCount(): number {
  return loadBundledIacRules().length + 14;
}

export interface IacScanResult {
  findings: ReviewFinding[];
  diagnostics: NormalizedDiagnostic[];
  scannedFiles: string[];
}

function addIacHit(
  hits: Array<{ ruleId: string; severity: FindingSeverity; cwe: string; file: string; line: number; title: string; body: string; rec: string }>,
  item: { ruleId: string; severity: FindingSeverity; cwe: string; file: string; line: number; title: string; body: string; rec: string }
) {
  hits.push(item);
}

/**
 * Deterministic Checkov / Trivy-grade Cloud, Container, Kubernetes, Terraform, and
 * GitHub Actions IaC security scanner (zero tokens, zero external binary required).
 */
export async function runDeepIacScanner(
  repoPath: string,
  files: string[]
): Promise<IacScanResult> {
  const hits: Array<{
    ruleId: string;
    severity: FindingSeverity;
    cwe: string;
    file: string;
    line: number;
    title: string;
    body: string;
    rec: string;
  }> = [];
  const scannedFiles: string[] = [];

  for (const rawFile of files) {
    const file = toPosixPath(rawFile);
    const base = path.posix.basename(file).toLowerCase();
    const isDocker = base === 'dockerfile' || base.startsWith('dockerfile.') || /^docker-compose.*\.ya?ml$/.test(base);
    const isDockerfileOnly = base === 'dockerfile' || base.startsWith('dockerfile.');
    const isComposeOnly = /^docker-compose.*\.ya?ml$/.test(base);
    const isWorkflow = /^\.github\/workflows\/.*\.ya?ml$/.test(file);
    const isTf = /\.tf$/.test(base);
    const isHelm = /(?:^|\/)(?:charts?|helm)\/.*\.ya?ml$/.test(file) || base === 'values.yaml' || base === 'chart.yaml';
    const isK8s = /\.(?:ya?ml)$/.test(base) && /(?:k8s|kubernetes|helm|deploy|manifest|pod|service|ingress|statefulset)/i.test(file);

    let content = '';
    if (!isDocker && !isWorkflow && !isTf && !isK8s && !isHelm && !/\.(?:ya?ml|json)$/.test(base)) continue;

    try {
      content = await fs.readFile(path.join(repoPath, file), 'utf8');
    } catch {
      continue;
    }
    const isCfn = /\.(?:ya?ml|json|template)$/.test(base) && /AWSTemplateFormatVersion|AWS::[A-Za-z0-9]+::/i.test(content);
    if (!isDocker && !isWorkflow && !isTf && !isK8s && !isHelm && !isCfn) continue;

    scannedFiles.push(file);
    const lines = content.split(/\r?\n/);

    // Execute declarative CIS / Checkov-class IaC rules from packages/core/data/iac-rules.json
    const activeTargets = new Set<IacTargetKind>();
    if (isDockerfileOnly) activeTargets.add('dockerfile');
    if (isComposeOnly) activeTargets.add('compose');
    if (isWorkflow) activeTargets.add('gha');
    if (isTf) activeTargets.add('terraform');
    if (isK8s) activeTargets.add('k8s');
    if (isHelm) activeTargets.add('helm');
    if (isCfn) activeTargets.add('cloudformation');

    for (const rule of loadBundledIacRules()) {
      if (!activeTargets.has(rule.target)) continue;
      let re: RegExp;
      try {
        re = new RegExp(rule.pattern, 'im');
      } catch {
        continue;
      }
      if (rule.negate) {
        if (rule.patternCheck) {
          if (/kind\s*:\s*(?:Deployment|StatefulSet|Pod)/i.test(content) && !new RegExp(rule.patternCheck, 'i').test(content)) {
            addIacHit(hits, {
              ruleId: rule.id,
              severity: rule.severity,
              cwe: rule.cwe,
              file,
              line: 1,
              title: rule.title,
              body: rule.body,
              rec: rule.rec
            });
          }
        } else if (!re.test(content)) {
          addIacHit(hits, {
            ruleId: rule.id,
            severity: rule.severity,
            cwe: rule.cwe,
            file,
            line: 1,
            title: rule.title,
            body: rule.body,
            rec: rule.rec
          });
        }
        continue;
      }
      const match = re.exec(content);
      if (match) {
        const line = content.slice(0, match.index).split(/\r?\n/).length;
        addIacHit(hits, {
          ruleId: rule.id,
          severity: rule.severity,
          cwe: rule.cwe,
          file,
          line,
          title: rule.title,
          body: rule.body,
          rec: rule.rec
        });
      }
    }

    // 1. Dockerfile & docker-compose checks
    if (base === 'dockerfile' || base.startsWith('dockerfile.')) {
      if (!lines.some((l) => /^\s*USER\s+(?!root\b)\S+/i.test(l))) {
        addIacHit(hits, {
          ruleId: 'CP-IAC-DOCKER-001',
          severity: 'high',
          cwe: 'CWE-250',
          file,
          line: 1,
          title: 'Container runs as root user without non-root USER instruction',
          body: 'Dockerfile does not switch to an unprivileged USER, increasing container breakout impact.',
          rec: 'Add `RUN addgroup --system app && adduser --system --ingroup app app` and `USER app`.'
        });
      }
      lines.forEach((line, idx) => {
        if (/^\s*FROM\s+\S+:latest\b/i.test(line)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-DOCKER-002',
            severity: 'medium',
            cwe: 'CWE-1104',
            file,
            line: idx + 1,
            title: 'Unpinned `:latest` container base image tag',
            body: 'Using `:latest` breaks build reproducibility and risks silent breaking/compromised pulls.',
            rec: 'Pin a specific immutable image tag and SHA-256 digest.'
          });
        }
        if (/curl\s+[^|\n]+\|\s*(?:sh|bash)/i.test(line)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-DOCKER-003',
            severity: 'high',
            cwe: 'CWE-494',
            file,
            line: idx + 1,
            title: 'Remote script piped directly to shell inside container build',
            body: 'Piping unverified `curl ... | sh` bypasses checksum integrity verification.',
            rec: 'Download release artifacts and verify SHA-256 signatures before execution.'
          });
        }
        if (/(?:pip3?\s+install\b(?![^\n]*--require-hashes)|npm\s+install\b(?![^\n]*package-lock))/i.test(line) && !/--no-cache/i.test(line) && /\b(?:pip|npm)\b/i.test(line)) {
          if (/pip3?\s+install\b/i.test(line) && !/--require-hashes/i.test(line)) {
            addIacHit(hits, {
              ruleId: 'CP-IAC-DOCKER-004',
              severity: 'medium',
              cwe: 'CWE-494',
              file,
              line: idx + 1,
              title: 'Dockerfile pip install lacks `--require-hashes` integrity verification',
              body: 'Unpinned Python installs in container layers skip cryptographic hash verification.',
              rec: 'Use `pip install --require-hashes -r requirements.txt` with locked package hashes.'
            });
          } else if (/\bnpm\s+install\b/i.test(line) && !/\s-g\s/.test(line)) {
            addIacHit(hits, {
              ruleId: 'CP-IAC-DOCKER-005',
              severity: 'low',
              cwe: 'CWE-1104',
              file,
              line: idx + 1,
              title: 'Dockerfile uses `npm install` instead of lockfile-enforced `npm ci`',
              body: '`npm install` can mutate or drift from committed package-lock.json inside container builds.',
              rec: 'Use `npm ci --omit=dev` for deterministic checksum-verified dependency installs.'
            });
          }
        }
      });
    }

    if (/^docker-compose.*\.ya?ml$/.test(base)) {
      lines.forEach((line, idx) => {
        if (/privileged\s*:\s*true/i.test(line)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-COMP-001',
            severity: 'critical',
            cwe: 'CWE-250',
            file,
            line: idx + 1,
            title: 'Docker Compose service runs with `privileged: true`',
            body: 'Privileged containers disable Linux namespace/capability isolation against host takeover.',
            rec: 'Remove `privileged: true` and grant only specific minimal `cap_add` entries.'
          });
        }
        if (/\/var\/run\/docker\.sock/.test(line)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-COMP-002',
            severity: 'high',
            cwe: 'CWE-284',
            file,
            line: idx + 1,
            title: 'Host Docker socket (`/var/run/docker.sock`) mounted inside container',
            body: 'Mounting docker.sock grants root-equivalent control over the host Docker daemon.',
            rec: 'Avoid mounting docker.sock or proxy read-only queries via a constrained socket proxy.'
          });
        }
      });
    }

    // 2. GitHub Actions workflow security checks
    if (isWorkflow) {
      try {
        const wf = YAML.parse(content) as Record<string, unknown> | null;
        const onCfg = wf?.on ?? (wf as Record<string, unknown> | null)?.['true'];
        const hasPrTarget =
          (typeof onCfg === 'object' && onCfg !== null && 'pull_request_target' in (onCfg as object)) ||
          /^\s*pull_request_target\s*:/m.test(content);
        if (hasPrTarget && /\$\{\{\s*github\.event\.pull_request\.(?:title|body|head\.ref|head\.label)/.test(content)) {
          const lineNum = Math.max(1, lines.findIndex((l) => /github\.event\.pull_request\./.test(l)) + 1);
          addIacHit(hits, {
            ruleId: 'CP-IAC-GHA-001',
            severity: 'critical',
            cwe: 'CWE-94',
            file,
            line: lineNum,
            title: 'GitHub Actions `pull_request_target` script injection via untrusted PR metadata',
            body: 'Interpolating `github.event.pull_request.*` directly inside `run:` blocks allows arbitrary shell execution with write repo secrets.',
            rec: 'Bind PR metadata through an explicit `env:` variable instead of `${{ ... }}` inside shell `run:` commands.'
          });
        }
        if (/^\s*permissions\s*:\s*write-all\b/m.test(content)) {
          const lineNum = Math.max(1, lines.findIndex((l) => /permissions\s*:\s*write-all/.test(l)) + 1);
          addIacHit(hits, {
            ruleId: 'CP-IAC-GHA-002',
            severity: 'high',
            cwe: 'CWE-269',
            file,
            line: lineNum,
            title: 'Overly permissive `permissions: write-all` token scope in workflow',
            body: 'Granting write-all violates least privilege and expands blast radius if any third-party step is compromised.',
            rec: 'Declare granular least-privilege permissions (`contents: read`, etc.).'
          });
        }
        lines.forEach((l, idx) => {
          const m = /uses\s*:\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@(main|master)\b/.exec(l);
          if (m && !m[1]!.startsWith('actions/')) {
            addIacHit(hits, {
              ruleId: 'CP-IAC-GHA-003',
              severity: 'medium',
              cwe: 'CWE-829',
              file,
              line: idx + 1,
              title: `Mutable branch reference (@${m[2]}) on third-party Action ${m[1]}`,
              body: 'Third-party GitHub Actions referenced via `@main` or `@master` can silently execute malicious updates.',
              rec: 'Pin external Actions to an immutable full 40-character commit SHA.'
            });
          }
        });
      } catch {
        // skip invalid YAML
      }
    }

    // 3. Terraform (.tf) cloud security checks
    if (isTf) {
      lines.forEach((l, idx) => {
        if (/acl\s*=\s*"public-read(?:-write)?"/i.test(l)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-TF-001',
            severity: 'critical',
            cwe: 'CWE-284',
            file,
            line: idx + 1,
            title: 'Terraform S3 bucket configured with public-read ACL',
            body: 'Exposing an S3 bucket with `public-read` ACL risks unauthorized public data exfiltration.',
            rec: 'Set `acl = "private"` and enable `aws_s3_bucket_public_access_block`.'
          });
        }
        if (/cidr_blocks\s*=\s*\[\s*"0\.0\.0\.0\/0"\s*\]/.test(l) && /(?:from_port\s*=\s*(?:0|22|3389|5432|3306)|ingress)/i.test(content.slice(Math.max(0, content.indexOf(l) - 180), content.indexOf(l) + 180))) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-TF-002',
            severity: 'high',
            cwe: 'CWE-284',
            file,
            line: idx + 1,
            title: 'Terraform ingress rule open to 0.0.0.0/0 on sensitive/broad port range',
            body: 'Wide-open `0.0.0.0/0` ingress allows unrestricted internet access to internal services/SSH/DB ports.',
            rec: 'Restrict `cidr_blocks` to trusted VPC subnets or bastion/VPN CIDR ranges.'
          });
        }
        if (/(?:storage_encrypted|encrypted)\s*=\s*false\b/i.test(l)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-TF-003',
            severity: 'high',
            cwe: 'CWE-311',
            file,
            line: idx + 1,
            title: 'Terraform storage resource encryption explicitly disabled',
            body: 'Unencrypted RDS/EBS/S3 storage fails SOC2, HIPAA, PCI-DSS, and NCA ECC encryption-at-rest controls.',
            rec: 'Set `encrypted = true` / `storage_encrypted = true` with KMS key management.'
          });
        }
      });
    }

    // 4. Kubernetes manifest checks
    if (isK8s) {
      lines.forEach((l, idx) => {
        if (/privileged\s*:\s*true/i.test(l)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-K8S-001',
            severity: 'critical',
            cwe: 'CWE-250',
            file,
            line: idx + 1,
            title: 'Kubernetes Pod/Container runs with `privileged: true`',
            body: 'Privileged Kubernetes containers escape standard seccomp/capability isolation onto the worker node.',
            rec: 'Set `securityContext.privileged: false` and `allowPrivilegeEscalation: false`.'
          });
        }
        if (/runAsUser\s*:\s*0\b/.test(l)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-K8S-002',
            severity: 'high',
            cwe: 'CWE-250',
            file,
            line: idx + 1,
            title: 'Kubernetes container explicitly configured to `runAsUser: 0` (root)',
            body: 'Running workloads as UID 0 violates CIS Kubernetes benchmarks and increases container breakout blast radius.',
            rec: 'Set `runAsNonRoot: true` and a non-zero `runAsUser` (e.g., `10001`).'
          });
        }
        if (/^\s*hostPath\s*:/i.test(l)) {
          addIacHit(hits, {
            ruleId: 'CP-IAC-K8S-003',
            severity: 'high',
            cwe: 'CWE-284',
            file,
            line: idx + 1,
            title: 'Kubernetes Pod mounts sensitive node `hostPath` volume',
            body: 'HostPath volumes expose underlying host node filesystems to pod compromise.',
            rec: 'Use `emptyDir` or a managed `PersistentVolumeClaim` instead of `hostPath`.'
          });
        }
      });
    }
  }

  const findings: ReviewFinding[] = [];
  const diagnostics: NormalizedDiagnostic[] = [];
  const seenKeys = new Set<string>();
  for (const h of hits) {
    const dedupKey = `${h.ruleId}:${h.file}:${h.line}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    const id = `iac-${crypto.createHash('sha1').update(dedupKey).digest('hex').slice(0, 10)}`;
    findings.push({
      id,
      severity: h.severity,
      tier: mapSeverityToTier(h.severity),
      confidence: 0.94,
      category: 'iac-docker',
      title: maskSecrets(h.title),
      body: maskSecrets(h.body),
      file: h.file,
      line_start: h.line,
      line_end: h.line,
      source: 'sast',
      rule_id: h.ruleId,
      cwe: h.cwe,
      blast_radius: {
        risk_score: h.severity === 'critical' ? 88 : h.severity === 'high' ? 72 : 48,
        direct_callers: [],
        affected_tests: [],
        impacted_files: [h.file]
      },
      recommendation: h.rec,
      status: 'open'
    });
    diagnostics.push({
      ruleId: h.ruleId,
      tool: 'codepulse-iac',
      severity: h.severity,
      category: 'iac-docker',
      file: h.file,
      lineStart: h.line,
      lineEnd: h.line,
      message: maskSecrets(h.title),
      cwe: h.cwe,
      suggestion: h.rec
    });
  }

  return { findings, diagnostics, scannedFiles };
}
