import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { mapSeverityToTier, type ReviewFinding } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export type CompliancePackId = 'owasp-asvs' | 'pci-dss' | 'hipaa' | 'nca-ecc-gdpr';

export interface CompliancePackInfo {
  id: CompliancePackId;
  name: string;
  description: string;
}

export const COMPLIANCE_PACKS: CompliancePackInfo[] = [
  {
    id: 'owasp-asvs',
    name: 'OWASP ASVS v4.0',
    description: 'Authentication, session, injection, cryptography, and access control verification.'
  },
  {
    id: 'pci-dss',
    name: 'PCI-DSS v4.0',
    description: 'Cardholder PAN masking, TLS enforcement, currency rounding, and payment isolation.'
  },
  {
    id: 'hipaa',
    name: 'HIPAA Security Rule',
    description: 'ePHI redaction in logs, encryption at rest/in transit, and audit trails.'
  },
  {
    id: 'nca-ecc-gdpr',
    name: 'Saudi NCA ECC / GDPR',
    description: 'Essential Cybersecurity Controls, PII minimization, retention, and cross-border telemetry safeguards.'
  }
];

/**
 * Tag verified findings with applicable compliance controls across selected packs.
 */
export function applyCompliancePackTags(
  findings: ReviewFinding[],
  selectedPacks: CompliancePackId[]
): ReviewFinding[] {
  if (!selectedPacks || selectedPacks.length === 0) return findings;
  const packSet = new Set<CompliancePackId>(selectedPacks);

  return findings.map((f) => {
    const tags = new Set<string>(f.compliance_tags ?? []);
    const text = `${f.rule_id ?? ''} ${f.category} ${f.title} ${f.body}`.toLowerCase();

    if (packSet.has('owasp-asvs')) {
      if (f.category === 'auth') tags.add('OWASP ASVS V2/V4 (Auth & Access)');
      if (/sql|xss|cmd|ssrf|path|injection/i.test(text)) tags.add('OWASP ASVS V5 (Validation & Injection)');
      if (/secret|token|hmac|timingsafe|tls|rejectunauthorized/i.test(text)) tags.add('OWASP ASVS V6/V9 (Crypto & Secrets)');
    }
    if (packSet.has('pci-dss')) {
      if (f.category === 'finance' || /payment|billing|card|pan|refund|stripe/i.test(text)) {
        tags.add('PCI-DSS Req 3/6 (Cardholder & Payment Integrity)');
      }
      if (f.category === 'security' || f.category === 'auth') {
        tags.add('PCI-DSS Req 6.2/8 (Secure Coding & Auth)');
      }
    }
    if (packSet.has('hipaa')) {
      if (/secret|pii|phi|patient|medical|log|console\.log|catch|tls|auth/i.test(text)) {
        tags.add('HIPAA §164.312 (ePHI Access, Audit & Transmission)');
      }
    }
    if (packSet.has('nca-ecc-gdpr')) {
      if (f.category === 'security' || f.category === 'auth' || f.category === 'env-config' || /privacy|pii|cookie|csrf|cors/i.test(text)) {
        tags.add('NCA ECC 2-2 / GDPR Art. 32 (Data Protection & Access)');
      }
    }

    return tags.size > 0 ? { ...f, compliance_tags: Array.from(tags) } : f;
  });
}

/**
 * Run additional pack-specific deterministic compliance checks across source files.
 */
export async function runCompliancePackChecks(
  repoPath: string,
  files: string[],
  selectedPacks: CompliancePackId[]
): Promise<ReviewFinding[]> {
  if (!selectedPacks || selectedPacks.length === 0) return [];
  const safeRoot = resolveSafeDirectory(repoPath);
  const packSet = new Set<CompliancePackId>(selectedPacks);
  const findings: ReviewFinding[] = [];

  for (let idx = 0; idx < files.length; idx++) {
    const rel = files[idx]!;
    if (idx > 0 && idx % 100 === 0) {
      await new Promise<void>((r) => setImmediate(r));
    }
    if (!/\.(ts|tsx|js|jsx|py|go|env|yml|yaml)$/i.test(rel)) continue;
    if (/(?:^|\/)(?:__tests__|tests?|spec|benchmarks)\/|(?:\.test\.|\.spec\.)/i.test(rel)) continue;
    let raw = '';
    try {
      raw = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8');
    } catch {
      continue;
    }

    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;

      if (
        (packSet.has('hipaa') || packSet.has('nca-ecc-gdpr') || packSet.has('pci-dss')) &&
        /\bconsole\.(?:log|info|debug)\s*\([^)]*(?:ssn|nationalId|passport|cardNumber|cvv|dob|patientName|email|phone)/i.test(line)
      ) {
        const tags: string[] = [];
        if (packSet.has('pci-dss')) tags.push('PCI-DSS Req 3.3 (No PAN in logs)');
        if (packSet.has('hipaa')) tags.push('HIPAA §164.312(b) (PHI Audit Protection)');
        if (packSet.has('nca-ecc-gdpr')) tags.push('NCA ECC / GDPR Art. 5 (PII Minimization)');
        findings.push({
          id: `comp-${crypto.createHash('sha1').update(`${rel}:${i}:pii-log`).digest('hex').slice(0, 10)}`,
          severity: 'high',
          tier: mapSeverityToTier('high'),
          confidence: 0.9,
          category: 'security',
          title: `[Compliance] Sensitive PII/PHI/PAN identifier logged to console`,
          body: `\`${toPosixPath(rel)}:${i + 1}\` logs sensitive regulated field(s) in plain text.`,
          file: toPosixPath(rel),
          line_start: i + 1,
          line_end: i + 1,
          source: 'sast',
          rule_id: 'CP-COMP-001',
          compliance_tags: tags,
          blast_radius: { risk_score: 72, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Redact or hash PII/PHI/PAN fields before logging.',
          evidence: maskSecrets(trimmed.slice(0, 160)),
          status: 'open'
        });
      }

      if (packSet.has('owasp-asvs') && /\bhttp:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b)[a-zA-Z0-9.-]+/i.test(line) && /(?:fetch|axios|baseUrl|endpoint|api)/i.test(line)) {
        findings.push({
          id: `comp-${crypto.createHash('sha1').update(`${rel}:${i}:http`).digest('hex').slice(0, 10)}`,
          severity: 'medium',
          tier: mapSeverityToTier('medium'),
          confidence: 0.85,
          category: 'security',
          title: `[OWASP ASVS V9] Cleartext HTTP API transport configured`,
          body: `Non-local \`http://\` endpoint used in \`${toPosixPath(rel)}:${i + 1}\` without TLS.`,
          file: toPosixPath(rel),
          line_start: i + 1,
          line_end: i + 1,
          source: 'sast',
          rule_id: 'CP-COMP-002',
          compliance_tags: ['OWASP ASVS V9.1 (TLS Transport)'],
          blast_radius: { risk_score: 54, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: 'Enforce HTTPS (`https://`) for all external service endpoints.',
          evidence: maskSecrets(trimmed.slice(0, 160)),
          status: 'open'
        });
      }
    }
  }

  return findings;
}
