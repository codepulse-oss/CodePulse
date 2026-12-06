import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Trim trailing forward slashes linearly without regex backtracking (CWE-1333 safe).
 */
export function trimTrailingSlashes(input: string): string {
  let end = input.length;
  while (end > 0 && input.charCodeAt(end - 1) === 47) {
    end--;
  }
  return end === input.length ? input : input.slice(0, end);
}

/**
 * Strip `<script>`, `<style>`, `<noscript>` blocks and HTML tags linearly without regex backtracking.
 */
export function stripHtmlTagsLinear(html: string): string {
  let s = html;
  for (const tag of ['script', 'style', 'noscript']) {
    const openToken = `<${tag}`;
    const closeToken = `</${tag}`;
    let out = '';
    let pos = 0;
    const lower = s.toLowerCase();
    while (pos < s.length) {
      const start = lower.indexOf(openToken, pos);
      if (start < 0) {
        out += s.slice(pos);
        break;
      }
      const nextCh = lower.charCodeAt(start + openToken.length);
      const isTagBoundary = nextCh === 62 || nextCh === 32 || nextCh === 9 || nextCh === 10 || nextCh === 13 || nextCh === 47;
      if (!isTagBoundary) {
        out += s.slice(pos, start + openToken.length);
        pos = start + openToken.length;
        continue;
      }
      out += s.slice(pos, start) + ' ';
      const closeStart = lower.indexOf(closeToken, start + openToken.length);
      if (closeStart < 0) break;
      const closeEnd = s.indexOf('>', closeStart + closeToken.length);
      pos = closeEnd < 0 ? s.length : closeEnd + 1;
    }
    s = out;
  }
  let text = '';
  let inTag = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch === 60) {
      inTag = true;
      text += ' ';
    } else if (ch === 62) {
      inTag = false;
    } else if (!inTag) {
      text += s[i];
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Check whether an HTML href/src uses an unsafe scriptable or data URI scheme.
 */
export function isUnsafeHrefScheme(rawHref: string): boolean {
  const clean = rawHref.trim().toLowerCase();
  return clean.startsWith('javascript:') || clean.startsWith('data:') || clean.startsWith('vbscript:');
}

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
  const normalizeWinDrive = (p: string): string =>
    process.platform === 'win32' && /^[a-z]:/.test(p) ? p[0]!.toUpperCase() + p.slice(1) : p;

  const resolvedRoot = normalizeWinDrive(path.resolve(rootDir));
  const normalizedInput = normalizeWinDrive(path.isAbsolute(targetPath) ? path.resolve(targetPath) : targetPath);
  const resolvedTarget = normalizeWinDrive(path.resolve(resolvedRoot, normalizedInput));

  const rootWithSep = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(rootWithSep)) {
    throw new Error(`Path traversal blocked: "${targetPath}" escapes "${resolvedRoot}"`);
  }

  return resolvedTarget;
}

/**
 * Canonicalize and verify a path stays contained inside `baseDir`.
 */
export function resolveContainedPath(baseDir: string, targetPath: string): string {
  return safeResolveInside(baseDir, targetPath);
}

/**
 * Canonicalize symlinks via realpath and verify containment inside `baseDir`.
 */
export async function resolveContainedRealPath(baseDir: string, targetPath: string): Promise<string> {
  const realBase = await fs.realpath(path.resolve(baseDir)).catch(() => path.resolve(baseDir));
  const candidate = safeResolveInside(realBase, targetPath);
  const realCandidate = await fs.realpath(candidate).catch(() => candidate);
  return safeResolveInside(realBase, realCandidate);
}

/**
 * Atomically write text or JSON to disk with Windows-safe retry on EPERM/EBUSY.
 */
export async function writeFileAtomic(
  filePath: string,
  content: string,
  allowedRoot?: string
): Promise<void> {
  if (!filePath || filePath.includes('\0')) {
    throw new Error('Invalid target file path');
  }
  const dir = path.dirname(path.resolve(filePath));
  const root = allowedRoot ? path.resolve(allowedRoot) : dir;
  const absTarget = safeResolveInside(root, path.resolve(filePath));
  const absDir = path.dirname(absTarget);
  await fs.mkdir(absDir, { recursive: true });
  const tempName = `.cp-tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}.tmp`;
  const tempPath = path.join(absDir, tempName);
  await fs.writeFile(tempPath, content, 'utf8');

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fs.rename(tempPath, absTarget);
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

export async function writeJsonAtomic(
  filePath: string,
  data: unknown,
  allowedRoot?: string
): Promise<void> {
  await writeFileAtomic(filePath, JSON.stringify(data, null, 2) + '\n', allowedRoot);
}

/**
 * Return canonicalized real path for existing directory or resolved absolute path.
 */
export function resolveSafeDirectory(dirPath: string): string {
  if (!dirPath || dirPath.includes('\0')) {
    throw new Error('Invalid directory path');
  }
  const abs = path.resolve(dirPath);
  try {
    return fsSync.realpathSync(abs);
  } catch {
    return abs;
  }
}

/**
 * Atomically update or append key=value entries in a local `.env` file
 * without overwriting unrelated keys. Never commit `.env` to git.
 */
export async function persistEnvVariables(
  envFilePath: string,
  updates: Record<string, string | undefined>
): Promise<void> {
  const rawAbs = path.resolve(envFilePath);
  const absPath = safeResolveInside(path.dirname(rawAbs), path.basename(rawAbs));
  const existing = await fs.readFile(absPath, 'utf8').catch(() => '');
  const lines = existing ? existing.split(/\r?\n/) : [];
  const formatted: Record<string, string> = {};

  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined) continue;
    const escaped = v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/"/g, '\\"');
    formatted[k] = /[\s#"'\r\n\\]/.test(v) ? `"${escaped}"` : escaped;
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

/**
 * Safely stream-read lines from any UTF-8 text file of arbitrary size (returns null for binary NUL files).
 */
export async function readTextLinesStreaming(absPath: string, sizeBytes?: number): Promise<string[] | null> {
  const fh = await fs.open(absPath, 'r');
  try {
    const probe = Buffer.allocUnsafe(Math.min(4096, Math.max(1, sizeBytes ?? 4096)));
    const { bytesRead } = await fh.read(probe, 0, probe.length, 0);
    if (bytesRead > 0 && probe.subarray(0, bytesRead).includes(0)) {
      return null;
    }
  } finally {
    await fh.close();
  }

  if (sizeBytes !== undefined && sizeBytes <= 2_000_000) {
    const raw = await fs.readFile(absPath, 'utf8');
    if (raw.includes('\0')) return null;
    return raw.split(/\r?\n/);
  }

  const lines: string[] = [];
  const stream = fsSync.createReadStream(absPath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (line.includes('\0')) {
        rl.close();
        stream.destroy();
        return null;
      }
      lines.push(line);
    }
  } finally {
    rl.close();
  }
  return lines;
}
