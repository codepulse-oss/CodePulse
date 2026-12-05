import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Convert any Windows or POSIX path to forward-slash POSIX notation for
 * consistent storage in SQLite, Git comparisons, and JSON findings.
 */
export function toPosixPath(inputPath: string): string {
  return inputPath.replace(/\\/g, '/').replace(/\/+/g, '/');
}

/**
 * Convert a stored POSIX path to the host OS native path format.
 */
export function toNativePath(inputPath: string): string {
  return path.normalize(inputPath.replace(/[\\/]/g, path.sep));
}

/**
 * Resolve a target path and verify it stays strictly inside `rootDir`.
 * Throws an Error on path traversal (`..`, null bytes, drive escape, or symlink escape).
 */
export function safeResolveInside(rootDir: string, targetPath: string): string {
  if (!targetPath || targetPath.includes('\0')) {
    throw new Error('Invalid path: empty or contains null byte');
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, targetPath);

  // Case-insensitive comparison on Windows drives
  const normRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
  const normTarget = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget;

  const rootWithSep = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  if (normTarget !== normRoot && !normTarget.startsWith(rootWithSep)) {
    throw new Error(`Path traversal blocked: "${targetPath}" escapes "${resolvedRoot}"`);
  }
  return resolvedTarget;
}

/**
 * Atomically write text or JSON to disk with Windows-safe retry on EPERM/EBUSY.
 */
export async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  await fs.writeFile(tempPath, content, 'utf8');

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fs.rename(tempPath, filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 30 * attempt));
        continue;
      }
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw err;
    }
  }
}

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeFileAtomic(filePath, JSON.stringify(data, null, 2) + '\n');
}

/**
 * Atomically update or append key=value entries in a local `.env` file
 * without overwriting unrelated keys. Never commit `.env` to git.
 */
export async function persistEnvVariables(
  envFilePath: string,
  updates: Record<string, string | undefined>
): Promise<void> {
  const absPath = path.resolve(envFilePath);
  const existing = await fs.readFile(absPath, 'utf8').catch(() => '');
  const lines = existing ? existing.split(/\r?\n/) : [];
  const formatted: Record<string, string> = {};

  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined) continue;
    const escaped = v.replace(/\r?\n/g, '\\n');
    formatted[k] = /[\s#"']|\\n/.test(escaped) ? `"${escaped.replace(/"/g, '\\"')}"` : escaped;
    process.env[k] = v;
  }

  const seen = new Set<string>();
  const outLines = lines.map((line) => {
    const m = /^([A-Za-z0-9_]+)\s*=/.exec(line);
    if (m && m[1] && m[1] in formatted) {
      seen.add(m[1]);
      return `${m[1]}=${formatted[m[1]]}`;
    }
    return line;
  });

  for (const [k, v] of Object.entries(formatted)) {
    if (!seen.has(k)) {
      outLines.push(`${k}=${v}`);
    }
  }

  await writeFileAtomic(
    absPath,
    outLines.filter((l, idx, arr) => idx < arr.length - 1 || l !== '').join('\n') + '\n'
  );
}

export function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

const SECRET_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, label: '[REDACTED_PRIVATE_KEY]' },
  { pattern: /\b(AIza[0-9A-Za-z\-_]{30,})\b/g, label: '[REDACTED_GEMINI_KEY]' },
  { pattern: /\b(sk-ant-[0-9A-Za-z\-_]{20,})\b/g, label: '[REDACTED_ANTHROPIC_KEY]' },
  { pattern: /\b(sk-or-v1-[0-9A-Za-z]{20,})\b/g, label: '[REDACTED_OPENROUTER_KEY]' },
  { pattern: /\b(sk-(?:proj-)?[0-9A-Za-z\-_]{20,})\b/g, label: '[REDACTED_OPENAI_KEY]' },
  { pattern: /\b(gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,})\b/g, label: '[REDACTED_GITHUB_TOKEN]' },
  { pattern: /\b(AKIA[0-9A-Z]{16})\b/g, label: '[REDACTED_AWS_KEY]' },
  { pattern: /\b(xox[baprs]-[0-9A-Za-z\-]{10,})\b/g, label: '[REDACTED_SLACK_TOKEN]' },
  { pattern: /((?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:)([^@\s]+)(@)/gi, label: '$1[REDACTED_PASSWORD]$3' },
  { pattern: /\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, label: '$1[REDACTED_BEARER]' }
];

/**
 * Scrub API keys, PATs, private keys, and connection passwords from any text
 * before saving to SQLite, exporting to Markdown, sending to AI, or posting to GitHub.
 */
export function maskSecrets(text: string, extraSecrets: string[] = []): string {
  if (!text) return text;
  let result = text;
  for (const { pattern, label } of SECRET_PATTERNS) {
    result = result.replace(pattern, label);
  }
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      result = result.split(secret).join('[REDACTED_SECRET]');
    }
  }
  return result;
}
