import fs from 'node:fs/promises';
import path from 'node:path';
import { safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface CodePulseIgnoreSummary {
  repoPath: string;
  ignoreFilePath: string;
  patterns: string[];
  excludedFilesCount: number;
  scannedFilesCount: number;
}

const SKIP_SYS_DIRS = new Set(['.git', 'node_modules']);

function compileGlobRegex(pattern: string): RegExp {
  const clean = toPosixPath(pattern.trim()).replace(/^\//, '').replace(/\/$/, '');
  const escaped = clean
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::GLOBSTAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::GLOBSTAR::/g, '.*');
  return new RegExp(`(^|/)${escaped}(/|$)`, 'i');
}

async function countRepoMatches(repoPath: string, patterns: string[]): Promise<{ excluded: number; scanned: number }> {
  const matchers = patterns.filter((p) => p.trim() && !p.trim().startsWith('#')).map(compileGlobRegex);
  let excluded = 0;
  let scanned = 0;
  const maxWalk = 4000;
  let seen = 0;

  async function walk(dir: string) {
    if (seen >= maxWalk) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (seen >= maxWalk) break;
      if (SKIP_SYS_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        seen++;
        const rel = toPosixPath(path.relative(repoPath, full));
        if (matchers.some((re) => re.test(rel))) excluded++;
        else scanned++;
      }
    }
  }

  await walk(repoPath);
  return { excluded, scanned };
}

export async function readCodePulseIgnore(repoPath: string): Promise<CodePulseIgnoreSummary> {
  const absRoot = path.resolve(repoPath);
  const ignoreFilePath = safeResolveInside(absRoot, '.codepulseignore');
  let raw = '';
  try {
    raw = await fs.readFile(ignoreFilePath, 'utf8');
  } catch {
    raw = '';
  }
  const patterns = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const counts = await countRepoMatches(absRoot, patterns);
  return {
    repoPath: absRoot,
    ignoreFilePath,
    patterns,
    excludedFilesCount: counts.excluded,
    scannedFilesCount: counts.scanned
  };
}

export async function writeCodePulseIgnore(repoPath: string, patterns: string[]): Promise<CodePulseIgnoreSummary> {
  const absRoot = path.resolve(repoPath);
  const ignoreFilePath = safeResolveInside(absRoot, '.codepulseignore');
  const clean = Array.from(
    new Set(
      patterns
        .map((p) => p.trim())
        .filter((p) => p && !p.includes('..') && !p.startsWith('#'))
    )
  );
  const header = '# CodePulse Ignore Patterns (auto-managed safely)\n';
  await fs.writeFile(ignoreFilePath, header + (clean.length > 0 ? `${clean.join('\n')}\n` : ''), 'utf8');
  const counts = await countRepoMatches(absRoot, clean);
  return {
    repoPath: absRoot,
    ignoreFilePath,
    patterns: clean,
    excludedFilesCount: counts.excluded,
    scannedFilesCount: counts.scanned
  };
}
