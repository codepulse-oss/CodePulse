import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { commandExists, runCommand } from '../utils/process.js';
import { resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

async function loadIsomorphicGit() {
  return await import('isomorphic-git');
}

export const EMPTY_GIT_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  addedLines: number[];
  deletedLines: number[];
  content: string;
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  hunks: DiffHunk[];
  addedLineSet: Set<number>;
  rawDiff: string;
}

/**
 * Parse a unified git diff string into structured DiffFile records with exact
 * 1-based new-file line numbers for every added/modified line.
 */
export function parseUnifiedDiff(diffText: string): DiffFile[] {
  if (!diffText.trim()) return [];
  const files: DiffFile[] = [];
  const lines = diffText.split(/\r?\n/);

  let current: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let newLineCursor = 0;
  let oldLineCursor = 0;
  let rawLines: string[] = [];

  const flushFile = () => {
    if (current) {
      if (currentHunk) {
        current.hunks.push(currentHunk);
        currentHunk = null;
      }
      current.rawDiff = rawLines.join('\n');
      files.push(current);
      current = null;
      rawLines = [];
    }
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flushFile();
      const rest = line.startsWith('diff --git a/') ? line.slice('diff --git a/'.length) : '';
      const sepIdx = rest.indexOf(' b/');
      const oldPath = toPosixPath(sepIdx >= 0 ? rest.slice(0, sepIdx) : '');
      const newPath = toPosixPath(sepIdx >= 0 ? rest.slice(sepIdx + 3) : '');
      current = {
        oldPath,
        newPath,
        status: 'modified',
        hunks: [],
        addedLineSet: new Set<number>(),
        rawDiff: ''
      };
      rawLines.push(line);
      continue;
    }

    if (!current) continue;
    rawLines.push(line);

    if (line.startsWith('new file mode')) {
      current.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      current.status = 'deleted';
      continue;
    }
    if (line.startsWith('rename from ')) {
      current.status = 'renamed';
      current.oldPath = toPosixPath(line.slice('rename from '.length).trim());
      continue;
    }
    if (line.startsWith('rename to ')) {
      current.newPath = toPosixPath(line.slice('rename to '.length).trim());
      continue;
    }
    if (line.startsWith('--- ')) {
      const p = line.slice(4).trim();
      if (p !== '/dev/null' && p.startsWith('a/')) {
        current.oldPath = toPosixPath(p.slice(2));
      }
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = line.slice(4).trim();
      if (p !== '/dev/null' && p.startsWith('b/')) {
        current.newPath = toPosixPath(p.slice(2));
      }
      continue;
    }

    const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hunkHeader) {
      if (currentHunk) current.hunks.push(currentHunk);
      const oldStart = Number(hunkHeader[1]);
      const oldCount = hunkHeader[2] !== undefined ? Number(hunkHeader[2]) : 1;
      const newStart = Number(hunkHeader[3]);
      const newCount = hunkHeader[4] !== undefined ? Number(hunkHeader[4]) : 1;
      currentHunk = {
        oldStart,
        oldCount,
        newStart,
        newCount,
        header: line,
        addedLines: [],
        deletedLines: [],
        content: line
      };
      oldLineCursor = oldStart;
      newLineCursor = newStart;
      continue;
    }

    if (!currentHunk) continue;
    currentHunk.content += '\n' + line;

    if (line.startsWith('+') && !line.startsWith('+++')) {
      currentHunk.addedLines.push(newLineCursor);
      current.addedLineSet.add(newLineCursor);
      newLineCursor++;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      currentHunk.deletedLines.push(oldLineCursor);
      oldLineCursor++;
    } else if (line.startsWith(' ')) {
      oldLineCursor++;
      newLineCursor++;
    }
  }

  flushFile();
  return files;
}

export class GitAdapter {
  constructor(public readonly repoPath: string) {}

  private async git(args: string[], timeoutMs = 30_000): Promise<string> {
    const res = await runCommand('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: this.repoPath,
      timeoutMs
    });
    if (res.exitCode !== 0) {
      throw new Error(`git ${args[0]} failed (${res.exitCode}): ${res.stderr.trim() || res.stdout.trim()}`);
    }
    return res.stdout;
  }

  async isGitRepo(): Promise<boolean> {
    try {
      const out = await this.git(['rev-parse', '--is-inside-work-tree']);
      return out.trim() === 'true';
    } catch {
      if (await commandExists('git')) return false;
      try {
        const ig = await loadIsomorphicGit();
        const oid = await ig.resolveRef({ fs: fsSync, dir: this.repoPath, ref: 'HEAD' });
        return Boolean(oid);
      } catch {
        return fsSync.existsSync(path.join(this.repoPath, '.git', 'HEAD'));
      }
    }
  }

  async getHeadSha(): Promise<string> {
    try {
      return (await this.git(['rev-parse', 'HEAD'])).trim();
    } catch {
      try {
        const ig = await loadIsomorphicGit();
        return await ig.resolveRef({ fs: fsSync, dir: this.repoPath, ref: 'HEAD' });
      } catch {
        return 'UNBORN';
      }
    }
  }

  async getCurrentBranch(): Promise<string> {
    try {
      const branch = (await this.git(['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
      return branch || 'main';
    } catch {
      try {
        const ig = await loadIsomorphicGit();
        return (await ig.currentBranch({ fs: fsSync, dir: this.repoPath, fullname: false })) || 'main';
      } catch {
        return 'main';
      }
    }
  }

  async getDefaultBranch(): Promise<string> {
    try {
      const ref = (await this.git(['symbolic-ref', 'refs/remotes/origin/HEAD'])).trim();
      const parts = ref.split('/');
      return parts[parts.length - 1] ?? 'main';
    } catch {
      for (const candidate of ['main', 'master']) {
        try {
          await this.git(['rev-parse', '--verify', candidate]);
          return candidate;
        } catch {
          try {
            const ig = await loadIsomorphicGit();
            await ig.resolveRef({ fs: fsSync, dir: this.repoPath, ref: candidate });
            return candidate;
          } catch {
            // continue
          }
        }
      }
      return await this.getCurrentBranch();
    }
  }

  async listTrackedFiles(): Promise<string[]> {
    try {
      const out = await this.git(['ls-files']);
      return out
        .split(/\r?\n/)
        .map((l) => toPosixPath(l.trim()))
        .filter(Boolean);
    } catch {
      if (!(await commandExists('git'))) {
        try {
          const ig = await loadIsomorphicGit();
          const files = await ig.listFiles({ fs: fsSync, dir: this.repoPath });
          return files.map((f) => toPosixPath(f)).filter(Boolean);
        } catch {
          return [];
        }
      }
      return [];
    }
  }

  async listUntrackedFiles(): Promise<string[]> {
    const out = await this.git(['ls-files', '--others', '--exclude-standard']);
    return out
      .split(/\r?\n/)
      .map((l) => toPosixPath(l.trim()))
      .filter(Boolean);
  }

  async getLocalUncommittedDiff(): Promise<DiffFile[]> {
    const [unstaged, staged, untracked] = await Promise.all([
      this.git(['diff', '--unified=3']),
      this.git(['diff', '--cached', '--unified=3']),
      this.listUntrackedFiles()
    ]);

    const merged = [staged, unstaged].filter(Boolean).join('\n');
    const parsed = parseUnifiedDiff(merged);
    const seen = new Set(parsed.map((f) => f.newPath));

    const safeRoot = resolveSafeDirectory(this.repoPath);
    for (const relPath of untracked) {
      if (seen.has(relPath)) continue;
      try {
        const absPath = safeResolveInside(safeRoot, relPath);
        const stat = await fs.stat(absPath);
        if (!stat.isFile() || stat.size > 512_000) continue;
        const text = await fs.readFile(absPath, 'utf8');
        if (text.includes('\0')) continue; // skip binary
        const lineCount = text.split(/\r?\n/).length;
        const addedLines = Array.from({ length: lineCount }, (_, i) => i + 1);
        parsed.push({
          oldPath: relPath,
          newPath: relPath,
          status: 'added',
          hunks: [
            {
              oldStart: 0,
              oldCount: 0,
              newStart: 1,
              newCount: lineCount,
              header: `@@ -0,0 +1,${lineCount} @@`,
              addedLines,
              deletedLines: [],
              content: text
                .split(/\r?\n/)
                .map((l) => `+${l}`)
                .join('\n')
            }
          ],
          addedLineSet: new Set(addedLines),
          rawDiff: `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n`
        });
      } catch {
        // Ignore unreadable file
      }
    }

    return parsed;
  }

  async getBranchDiff(baseRef?: string, headRef = 'HEAD'): Promise<DiffFile[]> {
    const base = baseRef ?? (await this.getDefaultBranch());
    let diffOut = '';
    try {
      diffOut = await this.git(['diff', '--unified=3', `${base}...${headRef}`]);
    } catch {
      diffOut = await this.git(['diff', '--unified=3', base, headRef]);
    }
    return parseUnifiedDiff(diffOut);
  }

  async resolveCommitSha(ref: string): Promise<string | null> {
    try {
      const out = (await this.git(['rev-parse', '--verify', `${ref}^{commit}`])).trim();
      return out || null;
    } catch {
      try {
        const ig = await loadIsomorphicGit();
        return await ig.resolveRef({ fs: fsSync, dir: this.repoPath, ref });
      } catch {
        return null;
      }
    }
  }

  async hasCommitObject(ref: string): Promise<boolean> {
    const res = await runCommand('git', ['-c', 'core.quotePath=false', 'cat-file', '-e', `${ref}^{commit}`], {
      cwd: this.repoPath,
      timeoutMs: 10_000
    });
    if (res.exitCode === 0) return true;
    if (!(await commandExists('git'))) {
      try {
        const ig = await loadIsomorphicGit();
        const oid = await ig.resolveRef({ fs: fsSync, dir: this.repoPath, ref });
        await ig.readCommit({ fs: fsSync, dir: this.repoPath, oid });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async isAncestor(ancestorRef: string, descendantRef: string): Promise<boolean> {
    const res = await runCommand(
      'git',
      ['-c', 'core.quotePath=false', 'merge-base', '--is-ancestor', ancestorRef, descendantRef],
      { cwd: this.repoPath, timeoutMs: 10_000 }
    );
    return res.exitCode === 0;
  }

  async getSingleCommitDiff(commitSha: string): Promise<DiffFile[]> {
    const cleanSha = commitSha.trim();
    if (!cleanSha) return [];
    const hasParent = await this.hasCommitObject(`${cleanSha}^`);
    const base = hasParent ? `${cleanSha}^` : EMPTY_GIT_TREE_SHA;
    const diffOut = await this.git(['diff', '--unified=3', base, cleanSha]);
    return parseUnifiedDiff(diffOut);
  }

  async resolveSmartPrDiff(options: {
    prScope?: 'auto_incremental' | 'full_pr' | 'single_commit';
    baseRef?: string;
    headRef?: string;
    lastReviewedHeadSha?: string | null;
    targetCommitSha?: string;
    onDeepenNeeded?: (missingSha: string) => Promise<void>;
  }): Promise<{
    diffFiles: DiffFile[];
    effectiveScope: 'incremental_delta' | 'full_pr' | 'single_commit';
    effectiveHeadSha: string | null;
    scopeNote?: string;
  }> {
    const scope = options.prScope ?? 'full_pr';
    const headRef = options.headRef ?? 'HEAD';
    const headSha = await this.resolveCommitSha(headRef);

    if (scope === 'single_commit' && options.targetCommitSha) {
      const targetSha = options.targetCommitSha.trim();
      if (!(await this.hasCommitObject(targetSha)) && options.onDeepenNeeded) {
        await options.onDeepenNeeded(targetSha);
      }
      const diffFiles = await this.getSingleCommitDiff(targetSha);
      const hasParent = await this.hasCommitObject(`${targetSha}^`);
      return {
        diffFiles,
        effectiveScope: 'single_commit',
        effectiveHeadSha: targetSha,
        scopeNote: hasParent
          ? `Audited specific commit ${targetSha.slice(0, 7)} (${targetSha.slice(0, 7)}^..${targetSha.slice(0, 7)}).`
          : `Audited initial root commit ${targetSha.slice(0, 7)} against empty git tree.`
      };
    }

    if (scope === 'auto_incremental' && options.lastReviewedHeadSha) {
      const priorSha = options.lastReviewedHeadSha.trim();
      if (!(await this.hasCommitObject(priorSha)) && options.onDeepenNeeded) {
        await options.onDeepenNeeded(priorSha);
      }
      if (headSha && priorSha === headSha) {
        const diffFiles = await this.getBranchDiff(options.baseRef, headRef);
        return {
          diffFiles,
          effectiveScope: 'full_pr',
          effectiveHeadSha: headSha,
          scopeNote: `Checkpoint already at ${headSha.slice(0, 7)} — re-audited Full PR diff.`
        };
      }
      if (headSha && (await this.hasCommitObject(priorSha)) && (await this.isAncestor(priorSha, headSha))) {
        const diffOut = await this.git(['diff', '--unified=3', priorSha, headSha]);
        return {
          diffFiles: parseUnifiedDiff(diffOut),
          effectiveScope: 'incremental_delta',
          effectiveHeadSha: headSha,
          scopeNote: `Incremental delta review (${priorSha.slice(0, 7)}..${headSha.slice(0, 7)}).`
        };
      }
      // Force-pushed or rebased history: fall back safely to Full PR without crashing
      const diffFiles = await this.getBranchDiff(options.baseRef, headRef);
      return {
        diffFiles,
        effectiveScope: 'full_pr',
        effectiveHeadSha: headSha,
        scopeNote: 'Rebased/force-pushed branch detected — ran Full PR diff cleanly.'
      };
    }

    const diffFiles = await this.getBranchDiff(options.baseRef, headRef);
    return {
      diffFiles,
      effectiveScope: 'full_pr',
      effectiveHeadSha: headSha
    };
  }
}
