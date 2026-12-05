export interface PullRequestBranchInfo {
  number: number;
  title: string;
  headRef: string;
  baseRef: string;
}

export interface StackedPrNode extends PullRequestBranchInfo {
  parentPrNumber?: number;
  isStacked: boolean;
  incrementalBaseRef: string;
}

/**
 * Detect stacked PR chains (Graphite / Stacked PR workflow):
 * When PR #B targets PR #A's headRef as its baseRef, diffing PR #B against `baseRef`
 * automatically reviews ONLY PR #B's incremental layer cleanly.
 */
export function detectStackedPrChains(pulls: PullRequestBranchInfo[]): StackedPrNode[] {
  const byHead = new Map<string, PullRequestBranchInfo>();
  for (const pr of pulls) {
    byHead.set(pr.headRef, pr);
  }

  return pulls.map((pr) => {
    const parent = byHead.get(pr.baseRef);
    const isStacked = Boolean(parent && parent.number !== pr.number);
    return {
      ...pr,
      ...(isStacked ? { parentPrNumber: parent!.number } : {}),
      isStacked,
      incrementalBaseRef: pr.baseRef
    };
  });
}
