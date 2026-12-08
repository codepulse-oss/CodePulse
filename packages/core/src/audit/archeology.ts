import fsSync from 'node:fs';
import path from 'node:path';
import type { AstNodeRecord, ReviewFinding } from '../types/review.js';
import { toPosixPath } from '../utils/platform.js';
import { commandExists, runCommand } from '../utils/process.js';

export interface FindingArcheology {
  commitSha: string;
  ageDays: number;
  author: string;
  summary: string;
}

export interface HotspotMetric {
  file: string;
  churn30d: number;
  complexity: number;
  busFactor: number;
  hotspotScore: number;
}

export interface WalkthroughGroup {
  step: number;
  layer: 'schema' | 'core' | 'api' | 'ui' | 'tests-config';
  title: string;
  summary: string;
  files: string[];
}

/**
 * Commit Archeology: inspect git blame for each finding line to determine when and why the code landed.
 */
export async function enrichFindingsArcheology(
  repoPath: string,
  findings: ReviewFinding[],
  limit = 60
): Promise<ReviewFinding[]> {
  if (findings.length === 0) return findings;
  const checkGit = await runCommand('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repoPath, timeoutMs: 3000 });
  if (checkGit.exitCode !== 0 || checkGit.stdout.trim() !== 'true') {
    return findings;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const blameCache = new Map<string, FindingArcheology | null>();

  const targets = findings.slice(0, limit);
  for (const f of targets) {
    const rel = toPosixPath(f.file);
    const cacheKey = `${rel}:${f.line_start}`;
    if (blameCache.has(cacheKey)) {
      const cached = blameCache.get(cacheKey);
      if (cached) f.archeology = cached;
      continue;
    }

    const res = await runCommand(
      'git',
      ['blame', '-L', `${f.line_start},${f.line_start}`, '--porcelain', '--', rel],
      { cwd: repoPath, timeoutMs: 4000 }
    );
    if (res.exitCode !== 0 || !res.stdout.trim()) {
      blameCache.set(cacheKey, null);
      continue;
    }

    const lines = res.stdout.split(/\r?\n/);
    const firstSha = lines[0]?.split(/\s+/)[0] ?? '';
    if (!firstSha || /^0+$/.test(firstSha)) {
      blameCache.set(cacheKey, {
        commitSha: 'uncommitted',
        ageDays: 0,
        author: 'Working Tree',
        summary: 'Uncommitted local change'
      });
      f.archeology = blameCache.get(cacheKey)!;
      continue;
    }

    let author = 'Unknown';
    let authorTime = nowSec;
    let summary = 'Initial commit';
    for (const ln of lines) {
      if (ln.startsWith('author ')) author = ln.slice(7).trim();
      else if (ln.startsWith('author-time ')) authorTime = Number(ln.slice(12).trim()) || nowSec;
      else if (ln.startsWith('summary ')) summary = ln.slice(8).trim();
    }

    const arch: FindingArcheology = {
      commitSha: firstSha.slice(0, 8),
      ageDays: Math.max(0, Math.floor((nowSec - authorTime) / 86_400)),
      author,
      summary: summary.slice(0, 120)
    };
    blameCache.set(cacheKey, arch);
    f.archeology = arch;
  }

  return findings;
}

/**
 * Compute 30-day Churn × Complexity × Bus-Factor Hotspot Risk Matrix across repository files.
 */
export async function computeHotspotMatrix(
  repoPath: string,
  astNodes: AstNodeRecord[],
  topN = 15
): Promise<HotspotMetric[]> {
  const churnMap = new Map<string, number>();
  const authorsByFile = new Map<string, Set<string>>();

  const logRes = await runCommand(
    'git',
    ['log', '--since=30 days ago', '--format=AUTHOR:%ae', '--name-only'],
    { cwd: repoPath, timeoutMs: 6000 }
  );

  if (logRes.exitCode === 0 && logRes.stdout.trim()) {
    let curAuthor = 'unknown';
    for (const raw of logRes.stdout.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('AUTHOR:')) {
        curAuthor = line.slice(7) || 'unknown';
        continue;
      }
      const rel = toPosixPath(line);
      churnMap.set(rel, (churnMap.get(rel) ?? 0) + 1);
      const set = authorsByFile.get(rel) ?? new Set<string>();
      set.add(curAuthor);
      authorsByFile.set(rel, set);
    }
  } else if (!(await commandExists('git')) && fsSync.existsSync(path.join(repoPath, '.git'))) {
    // Pure-JS isomorphic-git commit history fallback when git CLI binary is unavailable
    try {
      const ig = await import('isomorphic-git');
      const commits = await ig.log({ fs: fsSync, dir: repoPath, depth: 30 });
      const cutoffSec = Math.floor(Date.now() / 1000) - 30 * 86_400;
      for (const c of commits) {
        if ((c.commit.author?.timestamp ?? 0) < cutoffSec) continue;
        const author = c.commit.author?.email || c.commit.author?.name || 'unknown';
        const tracked = await ig.listFiles({ fs: fsSync, dir: repoPath, ref: c.oid }).catch(() => []);
        for (const rel of tracked.slice(0, 100)) {
          const p = toPosixPath(rel);
          churnMap.set(p, (churnMap.get(p) ?? 0) + 1);
          const set = authorsByFile.get(p) ?? new Set<string>();
          set.add(author);
          authorsByFile.set(p, set);
        }
      }
    } catch {
      // ignore invalid or unborn .git repo
    }
  }

  const complexityByFile = new Map<string, number>();
  for (const node of astNodes) {
    if (node.kind === 'module') continue;
    const spanScore = Math.max(1, Math.round((node.lineEnd - node.lineStart) / 12));
    complexityByFile.set(node.file, (complexityByFile.get(node.file) ?? 0) + spanScore + 1);
  }

  const allFiles = new Set<string>([...churnMap.keys(), ...complexityByFile.keys()]);
  const metrics: HotspotMetric[] = [];
  for (const file of allFiles) {
    const churn30d = churnMap.get(file) ?? 0;
    const complexity = complexityByFile.get(file) ?? 1;
    const busFactor = authorsByFile.get(file)?.size ?? 1;
    const riskFactor = busFactor <= 1 ? 1.35 : 1;
    const hotspotScore = Math.round((churn30d * 3 + complexity * 2) * riskFactor);
    metrics.push({ file, churn30d, complexity, busFactor, hotspotScore });
  }

  metrics.sort((a, b) => b.hotspotScore - a.hotspotScore);
  return metrics.slice(0, topN);
}

/**
 * Order changed files into logical Architectural Story Order for 30-Second PR Walkthroughs.
 */
export function buildGuidedWalkthrough(files: string[]): WalkthroughGroup[] {
  const buckets: Record<WalkthroughGroup['layer'], string[]> = {
    schema: [],
    core: [],
    api: [],
    ui: [],
    'tests-config': []
  };

  for (const raw of files) {
    const f = toPosixPath(raw);
    if (/(?:migration|schema|\.sql$|\.prisma$|models?\/|entities?\/)/i.test(f)) {
      buckets.schema.push(f);
    } else if (/(?:__tests__|tests?|spec|\.test\.|\.spec\.|vitest|jest|playwright|\.ya?ml$|package\.json$|dockerfile)/i.test(f)) {
      buckets['tests-config'].push(f);
    } else if (/(?:routes?|controllers?|endpoints?|handlers?|server\.|api\/|pages\/api)/i.test(f)) {
      buckets.api.push(f);
    } else if (/(?:\.tsx$|\.jsx$|\.vue$|\.css$|\.html$|public\/|ui\/|components?\/|styles?)/i.test(f)) {
      buckets.ui.push(f);
    } else {
      buckets.core.push(f);
    }
  }

  const meta: Array<{ layer: WalkthroughGroup['layer']; title: string; summaryPrefix: string }> = [
    { layer: 'schema', title: '1. Schema, Models & Migrations', summaryPrefix: 'Data model & database contract changes' },
    { layer: 'core', title: '2. Core Business Logic & Engines', summaryPrefix: 'Core domain modules, utilities & analyzers' },
    { layer: 'api', title: '3. API Routes, Controllers & Auth', summaryPrefix: 'HTTP endpoints, authentication & request handling' },
    { layer: 'ui', title: '4. Frontend UI & Components', summaryPrefix: 'Client views, styles & interactive components' },
    { layer: 'tests-config', title: '5. Tests, Packaging & Configuration', summaryPrefix: 'Verification suites, manifests & CI workflows' }
  ];

  const groups: WalkthroughGroup[] = [];
  let step = 1;
  for (const m of meta) {
    const list = buckets[m.layer];
    if (list.length === 0) continue;
    const sampleNames = list.slice(0, 3).map((f) => path.posix.basename(f)).join(', ');
    groups.push({
      step: step++,
      layer: m.layer,
      title: m.title,
      summary: `${m.summaryPrefix} across ${list.length} file(s) (${sampleNames}${list.length > 3 ? ', ...' : ''}).`,
      files: list
    });
  }
  return groups;
}
