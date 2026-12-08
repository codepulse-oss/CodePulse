import { SECRET_SIGNATURE_RULES, shannonEntropy } from '../sast/secret-registry.js';

export type RedactedKind = 'SECRET' | 'PEM_KEY' | 'JWT' | 'DB_URI' | 'EMAIL' | 'INTERNAL_IP';

export interface RedactionEntry {
  placeholder: string;
  kind: RedactedKind;
  original: string;
  isSecret: boolean;
}

export interface PrivacyFirewallResult {
  redacted: string;
  entries: RedactionEntry[];
  counts: Record<RedactedKind, number>;
}

const RULES: Array<{ kind: RedactedKind; isSecret: boolean; regex: RegExp }> = [
  {
    kind: 'PEM_KEY',
    isSecret: true,
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g
  },
  {
    kind: 'DB_URI',
    isSecret: true,
    regex: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/[^\s'"`<>]+/gi
  },
  {
    kind: 'JWT',
    isSecret: true,
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g
  },
  {
    kind: 'SECRET',
    isSecret: true,
    regex: /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{18,}|xox[baprs]-[A-Za-z0-9-]{15,}|AKIA[0-9A-Z]{16})\b/g
  },
  {
    kind: 'SECRET',
    isSecret: true,
    regex: /((?:api[_-]?key|secret[_-]?key|password|passwd|auth[_-]?token|private[_-]?key)\s*[:=]\s*['"])([^'"\r\n]{12,})(['"])/gi
  },
  {
    kind: 'INTERNAL_IP',
    isSecret: false,
    regex: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/g
  },
  {
    kind: 'EMAIL',
    isSecret: false,
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
  }
];

/**
 * Zero-Leak Deterministic Local Privacy Firewall.
 * Tokenizes raw credentials, tokens, private keys, database URIs, internal RFC1918 IPs,
 * and email addresses before any prompt or code snippet leaves localhost to external LLMs.
 */
export class PrivacyFirewall {
  private counter = 0;
  private readonly valueToPlaceholder = new Map<string, RedactionEntry>();
  private readonly totalCounts: Record<RedactedKind, number> = {
    SECRET: 0,
    PEM_KEY: 0,
    JWT: 0,
    DB_URI: 0,
    EMAIL: 0,
    INTERNAL_IP: 0
  };

  redact(input: string): PrivacyFirewallResult {
    if (!input) {
      return {
        redacted: input,
        entries: [],
        counts: { ...this.totalCounts }
      };
    }

    const entries: RedactionEntry[] = [];
    const runCounts: Record<RedactedKind, number> = {
      SECRET: 0,
      PEM_KEY: 0,
      JWT: 0,
      DB_URI: 0,
      EMAIL: 0,
      INTERNAL_IP: 0
    };

    const registerToken = (original: string, kind: RedactedKind, isSecret: boolean): string => {
      const existing = this.valueToPlaceholder.get(original);
      if (existing) {
        entries.push(existing);
        return existing.placeholder;
      }
      this.counter += 1;
      const placeholder = `[REDACTED_${kind}_${this.counter}]`;
      const entry: RedactionEntry = { placeholder, kind, original, isSecret };
      this.valueToPlaceholder.set(original, entry);
      this.totalCounts[kind] += 1;
      runCounts[kind] += 1;
      entries.push(entry);
      return placeholder;
    };

    let output = input;
    for (const rule of RULES) {
      output = output.replace(rule.regex, (...args) => {
        // Assignment-group match (`key = "secret"`)
        if (args.length >= 6 && typeof args[1] === 'string' && typeof args[2] === 'string' && typeof args[3] === 'string') {
          const prefix = args[1];
          const secretVal = args[2];
          const quote = args[3];
          if (secretVal.startsWith('[REDACTED_')) return args[0] as string;
          return `${prefix}${registerToken(secretVal, rule.kind, rule.isSecret)}${quote}`;
        }
        const match = String(args[0]);
        if (match.startsWith('[REDACTED_')) return match;
        return registerToken(match, rule.kind, rule.isSecret);
      });
    }

    // Apply all 155+ registry secret signatures with entropy check
    for (const sig of SECRET_SIGNATURE_RULES) {
      const globalRe = new RegExp(
        sig.pattern.source,
        sig.pattern.flags.includes('g') ? sig.pattern.flags : `${sig.pattern.flags}g`
      );
      output = output.replace(globalRe, (...args) => {
        const captured = typeof args[1] === 'string' && args[1].length > 0 ? args[1] : String(args[0]);
        if (captured.startsWith('[REDACTED_')) return String(args[0]);
        if (sig.minEntropy !== undefined && shannonEntropy(captured) < sig.minEntropy) return String(args[0]);
        const token = registerToken(captured, 'SECRET', true);
        return typeof args[1] === 'string' && args[1] !== String(args[0])
          ? String(args[0]).replace(captured, token)
          : token;
      });
    }

    return {
      redacted: output,
      entries,
      counts: runCounts
    };
  }

  /**
   * Restores only non-secret context tokens (emails/internal IPs) locally while keeping secrets redacted.
   */
  restoreNonSecrets(text: string): string {
    let out = text;
    for (const entry of this.valueToPlaceholder.values()) {
      if (!entry.isSecret && entry.placeholder) {
        out = out.split(entry.placeholder).join(entry.original);
      }
    }
    return out;
  }

  getSummary(): { totalRedacted: number; counts: Record<RedactedKind, number> } {
    const totalRedacted = Object.values(this.totalCounts).reduce((sum, n) => sum + n, 0);
    return { totalRedacted, counts: { ...this.totalCounts } };
  }
}
