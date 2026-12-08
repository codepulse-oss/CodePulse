import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  mapSeverityToTier,
  type BlastRadiusQueryResult,
  type FindingSeverity,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface LlmSecurityScanOptions {
  repoPath: string;
  files: string[];
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
}

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

interface LlmRuleSpec {
  id: string;
  owaspTag: string;
  severity: FindingSeverity;
  cwe: string;
  regex: RegExp;
  title: string;
  body: string;
  recommendation: string;
}

const LLM_RULES: LlmRuleSpec[] = [
  {
    id: 'CP-LLM-01',
    owaspTag: 'OWASP-LLM01-2025',
    severity: 'high',
    cwe: 'CWE-74',
    regex: /(?:systemPrompt|system_prompt|role:\s*['"]system['"][\s\S]{0,120}?content)\s*[:=]\s*(?:`[^`]*\$\{[^}]*(?:req\.|body\.|query\.|user|input|prompt|message)[^}]*\}[^`]*`|['"][^'"\n]+['"]\s*\+\s*(?:req\.|body\.|query\.|user|input|prompt|message))/gi,
    title: 'Prompt Injection: Unsanitized user input interpolated into system prompt',
    body: 'User-controlled data is template-interpolated directly inside the privileged LLM `system` prompt boundary without role separation or delimiter escaping.',
    recommendation: 'Keep system instructions static; pass untrusted user inputs strictly in isolated `user` messages or wrapped structured delimiters.'
  },
  {
    id: 'CP-LLM-02',
    owaspTag: 'OWASP-LLM02-2025',
    severity: 'high',
    cwe: 'CWE-200',
    regex: /(?:openai|anthropic|gemini|messages\.create|chat\.completions\.create|aiClient\.complete)[\s\S]{0,240}?(?:process\.env\.[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)|\.password\b|\.ssn\b|\.creditCard\b)/gi,
    title: 'Sensitive Information Disclosure in outbound LLM payload',
    body: 'Code references credential/PII fields or raw secret env vars inside an LLM SDK invocation without a Privacy Firewall or redaction step.',
    recommendation: 'Redact secrets and PII (`PrivacyFirewall` / `maskSecrets`) prior to serializing context to external model APIs.'
  },
  {
    id: 'CP-LLM-05',
    owaspTag: 'OWASP-LLM05-2025',
    severity: 'critical',
    cwe: 'CWE-94',
    regex: /(?:eval|new\s+Function|dangerouslySetInnerHTML|innerHTML\s*=|execSync|exec)\s*[\(=]\s*[^\n;]*(?:llm|aiRes|completion|choices\[0\]|generatedCode|modelOutput)/gi,
    title: 'Improper Output Handling: LLM output passed to code/DOM/shell execution sink',
    body: 'Raw LLM completion text flows directly into `eval`, `innerHTML`/`dangerouslySetInnerHTML`, or `exec`/`execSync` without schema validation, escaping, or human approval.',
    recommendation: 'Validate structured JSON outputs with Zod, sanitize HTML with DOMPurify, and never `eval` or execute raw LLM strings.'
  },
  {
    id: 'CP-LLM-06',
    owaspTag: 'OWASP-LLM06-2025',
    severity: 'high',
    cwe: 'CWE-269',
    regex: /(?:tools|functionDeclarations|toolConfig)[\s\S]{0,360}?(?:shell|exec|rm\s+-rf|DROP\s+TABLE|deleteFile|writeFile)[\s\S]{0,180}?(?:autoApprove|confirm\s*:\s*false|bypass|unrestricted)/gi,
    title: 'Excessive Agency: Auto-approved destructive tool bound to LLM agent',
    body: 'Destructive filesystem/shell/DB tool actions are bound to an autonomous LLM agent with confirmation disabled (`confirm: false` / `autoApprove`).',
    recommendation: 'Require explicit user confirmation, strict path/command allowlists, and least-privilege read-only defaults for AI tools.'
  },
  {
    id: 'CP-LLM-07',
    owaspTag: 'OWASP-LLM07-2025',
    severity: 'medium',
    cwe: 'CWE-200',
    regex: /res\.(?:json|send)\s*\([^)]*(?:systemPrompt|SYSTEM_PROMPT|agentInstructions|internalPrompt)/g,
    title: 'System Prompt Leakage: Internal agent instructions serialized in API response',
    body: 'Server HTTP response directly serializes internal `systemPrompt` / `agentInstructions` variables back to callers.',
    recommendation: 'Strip privileged prompt templates and internal chain-of-thought directives from API payloads.'
  }
];

/**
 * Deterministic OWASP LLM Top 10 (2025) Static Security Auditor (`CP-LLM-01/02/05/06/07`).
 */
export async function runLlmSecurityScanner(options: LlmSecurityScanOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const findings: ReviewFinding[] = [];
  const seen = new Set<string>();

  for (const rel of options.files) {
    const posix = toPosixPath(rel);
    if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|e2e|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
    const ext = path.posix.extname(posix).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.py'].includes(ext)) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 350_000) continue;
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const blast = options.blastLookup?.(posix);

    for (const rule of LLM_RULES) {
      rule.regex.lastIndex = 0;
      for (const m of content.matchAll(rule.regex)) {
        const line = lineNumberAt(content, m.index ?? 0);
        const key = `${rule.id}:${posix}:${line}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `llm-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 10)}`,
          severity: rule.severity,
          tier: mapSeverityToTier(rule.severity),
          confidence: 0.88,
          category: 'llm-security',
          title: `[${rule.id}] ${rule.title}`,
          body: rule.body,
          file: posix,
          line_start: line,
          line_end: line,
          source: 'sast',
          rule_id: rule.id,
          cwe: rule.cwe,
          compliance_tags: [rule.owaspTag, 'OWASP-LLM-TOP10'],
          blast_radius: {
            risk_score: blast?.riskScore ?? (rule.severity === 'critical' ? 88 : 70),
            direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
            affected_tests: blast?.affectedTests ?? [],
            impacted_files: blast?.dependents ?? []
          },
          recommendation: rule.recommendation,
          evidence: maskSecrets((m[0] ?? '').trim().slice(0, 220)),
          status: 'open'
        });
      }
    }
  }

  return findings;
}
