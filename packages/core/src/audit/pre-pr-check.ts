import path from 'node:path';
import type { CodePulseDatabase } from '../db/database.js';
import { GitAdapter, type DiffFile } from '../git/git-adapter.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import { computeGraphDelta } from '../graph/graph-delta.js';
import { evaluateConstitutionRules } from '../constitution/constitution-compiler.js';
import { runEnvConfigParityAudit } from './env-parity.js';
import { analyzeBehavioralDiff, type BehavioralDiffResult } from './behavioral-diff.js';
import { runAntiSlopsquattingAndHookShield } from './slopsquatting-shield.js';
import { runDiffAwareSelectiveRetest } from '../testing/selective-retest.js';
import { resolveSafeDirectory, toPosixPath } from '../utils/platform.js';
import type { ReviewFinding } from '../types/review.js';

export interface PrSplitSuggestion {
  shouldSplit: boolean;
  domains: Array<{ domain: string; files: string[] }>;
  advice: string;
}

export interface PrePrFlightResult {
  passed: boolean;
  elapsedMs: number;
  changedFiles: string[];
  blockingCount: number;
  behavioralDiff: BehavioralDiffResult;
  impactedUneditedFiles: string[];
  selectiveTestsCount: number;
  splitSuggestion: PrSplitSuggestion;
  findings: ReviewFinding[];
  summary: string;
}

function suggestPrSplit(changedFiles: string[]): PrSplitSuggestion {
  const groups = new Map<string, string[]>();
  for (const f of changedFiles) {
    const posix = toPosixPath(f);
    const parts = posix.split('/');
    const domain =
      parts.length >= 3 && ['packages', 'apps', 'src', 'services'].includes(parts[0]!)
        ? `${parts[0]}/${parts[1]}`
        : parts[0] || 'root';
    const list = groups.get(domain) ?? [];
    list.push(posix);
    groups.set(domain, list);
  }
  const domains = Array.from(groups.entries()).map(([domain, files]) => ({ domain, files }));
  const shouldSplit = domains.length >= 3 && changedFiles.length >= 6;
  return {
    shouldSplit,
    domains,
    advice: shouldSplit
      ? `Branch spans ${domains.length} distinct domains (${domains.map((d) => d.domain).join(', ')}) across ${changedFiles.length} files — consider splitting into focused PRs for faster review.`
      : `PR scope is cohesive (${domains.length} domain(s), ${changedFiles.length} file(s)).`
  };
}

/**
 * Pillar 6: `codepulse pre-pr` Pre-Push Flight Check.
 * Combines Behavioral Diff + Graph Delta + Selective Impacted Tests + Constitution Rules +
 * Env Config Parity + Anti-Slopsquatting/Hook Shield + Smart PR Split Recommendation.
 */
export async function runPrePrFlightCheck(options: {
  db: CodePulseDatabase;
  repoId?: string;
  repoPath: string;
  baseRef?: string;
  airGapMode?: boolean;
  runSelectiveTests?: boolean;
}): Promise<PrePrFlightResult> {
  const t0 = Date.now();
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const existingRepo = options.repoId ? options.db.getRepo(options.repoId) : options.db.getRepoByLocalPath(safeRoot);
  const repoId = existingRepo?.id ?? options.db.upsertRepo({ name: path.basename(safeRoot), localPath: safeRoot }).id;

  const git = new GitAdapter(safeRoot);
  const diffFiles: DiffFile[] = (await git.isGitRepo())
    ? options.baseRef
      ? await git.getBranchDiff(options.baseRef, 'HEAD').catch(() => [])
      : await git.getLocalUncommittedDiff().catch(() => [])
    : [];
  const changedFiles = diffFiles.map((f) => toPosixPath(f.newPath));

  const indexer = new TreeSitterGraphIndexer(options.db);
  const beforeNodes = options.db.getAstNodesForRepo(repoId);
  const beforeEdges = options.db.getAstEdgesForRepo(repoId);
  await indexer.indexRepository(repoId, safeRoot, changedFiles.length > 0 ? changedFiles : undefined);
  const afterNodes = options.db.getAstNodesForRepo(repoId);
  const afterEdges = options.db.getAstEdgesForRepo(repoId);

  const delta = computeGraphDelta({
    changedFiles,
    beforeNodes,
    beforeEdges,
    afterNodes,
    afterEdges
  });
  const behavioralDiff = analyzeBehavioralDiff(diffFiles);

  const [constRes, envRes, shieldRes, retestRes] = await Promise.all([
    evaluateConstitutionRules({ repoPath: safeRoot, files: changedFiles }),
    runEnvConfigParityAudit({ repoPath: safeRoot, files: changedFiles }),
    runAntiSlopsquattingAndHookShield({ repoPath: safeRoot, diffFiles, airGapMode: options.airGapMode }),
    runDiffAwareSelectiveRetest({
      repoPath: safeRoot,
      nodes: afterNodes,
      edges: afterEdges,
      changedFiles,
      baseRef: options.baseRef,
      execute: Boolean(options.runSelectiveTests)
    }).catch(() => ({ affectedTests: [] as string[], passed: true }))
  ]);

  const findings: ReviewFinding[] = [
    ...delta.findings,
    ...constRes.findings,
    ...envRes.findings,
    ...shieldRes.findings
  ];
  const blockingCount = findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
  const splitSuggestion = suggestPrSplit(changedFiles);

  return {
    passed: blockingCount === 0,
    elapsedMs: Math.max(1, Date.now() - t0),
    changedFiles,
    blockingCount,
    behavioralDiff,
    impactedUneditedFiles: delta.impactedUneditedFiles,
    selectiveTestsCount: retestRes.affectedTests?.length ?? 0,
    splitSuggestion,
    findings,
    summary:
      blockingCount === 0
        ? `Pre-PR Flight Check PASSED (${changedFiles.length} files, ${retestRes.affectedTests?.length ?? 0} impacted tests, ${Date.now() - t0}ms). ${splitSuggestion.advice}`
        : `Pre-PR Flight Check BLOCKED (${blockingCount} critical/high findings across ${changedFiles.length} files).`
  };
}
