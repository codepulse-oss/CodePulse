import path from 'node:path';
import { GitAdapter } from '../git/git-adapter.js';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, toPosixPath } from '../utils/platform.js';
import { runCommand } from '../utils/process.js';
import { detectRepoTestSuiteCommand } from './test-suite-runner.js';

export interface SelectiveRetestOptions {
  repoPath: string;
  nodes: AstNodeRecord[];
  edges: AstEdgeRecord[];
  changedFiles?: string[];
  baseRef?: string;
  execute?: boolean;
  timeoutMs?: number;
}

export interface SelectiveRetestResult {
  changedFiles: string[];
  impactedFiles: string[];
  affectedTests: string[];
  command: string;
  args: string[];
  executed: boolean;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
}

const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?|spec|e2e)\/|(?:\.test\.|\.spec\.|_test\.(?:py|go|rs)$)/i;

/**
 * Diff-Aware Selective Retest: maps git-changed files -> transitive AST dependents -> matching test files,
 * and safely runs ONLY affected tests (`vitest run <files...>`, `jest <files...>`, `pytest <files...>`, `node --test <files...>`).
 */
export async function runDiffAwareSelectiveRetest(options: SelectiveRetestOptions): Promise<SelectiveRetestResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const git = new GitAdapter(safeRoot);
  const isGit = await git.isGitRepo();

  let changedFiles = (options.changedFiles ?? []).map(toPosixPath);
  if (changedFiles.length === 0 && isGit) {
    const diffs = options.baseRef
      ? await git.getBranchDiff(options.baseRef, 'HEAD').catch(() => [])
      : await git.getLocalUncommittedDiff().catch(() => []);
    changedFiles = diffs.map((d) => toPosixPath(d.newPath));
  }

  const allTracked = isGit
    ? (await git.listTrackedFiles()).map(toPosixPath)
    : Array.from(new Set(options.nodes.map((n) => toPosixPath(n.file))));
  const allTestFiles = allTracked.filter((f) => TEST_FILE_RE.test(f));

  // Reverse import graph traversal (2-hop transitive dependents)
  const reverseImports = new Map<string, Set<string>>();
  for (const edge of options.edges) {
    if (edge.kind !== 'imports') continue;
    const from = toPosixPath(edge.file);
    const targetClean = toPosixPath(edge.targetName).replace(/\.(?:js|mjs|ts|tsx)$/, '');
    for (const candidate of allTracked) {
      const noExt = candidate.replace(/\.[^.]+$/, '');
      if (noExt === targetClean || noExt.endsWith(`/${targetClean.replace(/^@\//, '').replace(/^\.\//, '')}`)) {
        const set = reverseImports.get(candidate) ?? new Set<string>();
        set.add(from);
        reverseImports.set(candidate, set);
      }
    }
  }

  const impactedSet = new Set<string>(changedFiles);
  let frontier = [...changedFiles];
  for (let hop = 0; hop < 2; hop++) {
    const nextFrontier: string[] = [];
    for (const f of frontier) {
      for (const dep of reverseImports.get(f) ?? []) {
        if (!impactedSet.has(dep)) {
          impactedSet.add(dep);
          nextFrontier.push(dep);
        }
      }
    }
    frontier = nextFrontier;
  }

  const impactedFiles = Array.from(impactedSet);
  const affectedTestSet = new Set<string>();
  for (const f of impactedFiles) {
    if (TEST_FILE_RE.test(f)) {
      affectedTestSet.add(f);
      continue;
    }
    const stem = path.posix.basename(f, path.posix.extname(f)).toLowerCase();
    for (const tf of allTestFiles) {
      if (tf.toLowerCase().includes(stem)) affectedTestSet.add(tf);
    }
  }

  const affectedTests = Array.from(affectedTestSet).slice(0, 40);
  const det = await detectRepoTestSuiteCommand(safeRoot);
  let command = det.command;
  let args = [...det.args];

  if (affectedTests.length > 0 && det.framework !== 'none') {
    if (det.framework === 'vitest') {
      command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
      args = ['vitest', 'run', ...affectedTests];
    } else if (det.framework === 'jest') {
      command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
      args = ['jest', ...affectedTests];
    } else if (det.framework === 'pytest') {
      command = 'pytest';
      args = ['-q', ...affectedTests];
    } else if (det.framework === 'npm-test') {
      args = ['test', '--', ...affectedTests];
    }
  }

  let executed = false;
  let passed = true;
  let exitCode = 0;
  let durationMs = 0;
  let output = '';

  if (options.execute !== false && affectedTests.length > 0 && command) {
    const t0 = Date.now();
    const res = await runCommand(command, args, {
      cwd: safeRoot,
      timeoutMs: options.timeoutMs ?? 90_000
    }).catch((err: Error) => ({ exitCode: 1, stdout: '', stderr: err.message }));
    durationMs = Date.now() - t0;
    executed = true;
    exitCode = res.exitCode;
    passed = res.exitCode === 0;
    output = maskSecrets(`${res.stdout}\n${res.stderr}`.trim().slice(0, 12_000));
  } else if (affectedTests.length === 0) {
    output = 'No affected test files matched changed modules.';
  }

  return {
    changedFiles,
    impactedFiles,
    affectedTests,
    command,
    args,
    executed,
    passed,
    exitCode,
    durationMs,
    output
  };
}
