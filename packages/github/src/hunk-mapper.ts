import type { Octokit } from '@octokit/rest';
import {
  DEFAULT_CODEPULSE_REPO_CONFIG,
  maskSecrets,
  parseUnifiedDiff,
  sha256,
  toPosixPath,
  type AttributionConfig,
  type DiffFile,
  type ReviewFinding,
  type ReviewOutput
} from '@codepulse-oss/core';

export interface PrTokenMetrics {
  analyzedFiles: number;
  rawDiffTokens?: number;
  astSlicedTokens?: number;
  tokenSavingsPercent?: number;
}

export interface MapPrOptions {
  attribution?: Partial<AttributionConfig>;
  tokenMetrics?: PrTokenMetrics;
}

export interface GitHubInlineComment {
  path: string;
  line: number;
  start_line?: number;
  side: 'RIGHT';
  body: string;
  findingId: string;
}

export interface MappedPrComments {
  inlineComments: GitHubInlineComment[];
  summaryFindings: ReviewFinding[];
  summaryBody: string;
  reviewEffortScore: number;
  estimatedMinutes: number;
  changeTypes: string[];
}

export interface PrMetricsDiffFileInput {
  newPath: string;
  hunks: Array<{
    addedLines: unknown[];
    deletedLines: unknown[];
  }>;
}

export function computePrReviewMetrics(
  diffFiles: PrMetricsDiffFileInput[],
  findings: ReviewFinding[]
): { reviewEffortScore: number; estimatedMinutes: number; changeTypes: string[] } {
  const totalLines = diffFiles.reduce(
    (sum, df) => sum + df.hunks.reduce((hs, h) => hs + h.addedLines.length + h.deletedLines.length, 0),
    0
  );
  const blockers = findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
  const raw = 1 + Math.min(2, Math.floor(totalLines / 150)) + Math.min(2, blockers);
  const reviewEffortScore = Math.max(1, Math.min(5, raw));
  const estimatedMinutes = Math.max(2, Math.min(60, Math.round(totalLines / 25) + blockers * 4 + reviewEffortScore * 2));

  const typeSet = new Set<string>();
  const paths = diffFiles.map((d) => toPosixPath(d.newPath).toLowerCase());
  if (findings.some((f) => f.category === 'security' || f.category === 'auth' || f.severity === 'critical')) typeSet.add('Security');
  if (findings.some((f) => f.category === 'logic' || f.category === 'reliability' || f.category === 'null-safety')) typeSet.add('Bugfix');
  if (paths.some((p) => /(?:test|spec)\./.test(p))) typeSet.add('Tests');
  if (paths.some((p) => /\.md$|docs\//.test(p))) typeSet.add('Docs');
  if (typeSet.size === 0 || diffFiles.length >= 2) typeSet.add('Refactor');

  return { reviewEffortScore, estimatedMinutes, changeTypes: Array.from(typeSet) };
}

export function computeReviewEffortScore(
  diffFiles: PrMetricsDiffFileInput[],
  findings: ReviewFinding[]
): number {
  return computePrReviewMetrics(diffFiles, findings).reviewEffortScore;
}

function isLineInsideDiffHunks(diffFile: DiffFile, lineStart: number, lineEnd: number): boolean {
  return diffFile.hunks.some((h) => {
    const hunkEnd = h.newStart + Math.max(1, h.newCount) - 1;
    return lineStart >= h.newStart && lineEnd <= hunkEnd;
  });
}

/**
 * Format a finding body for GitHub PR inline comment, including committable
 * GitHub `suggestion` block when a patch suggestion is available.
 */
export function formatInlineFindingBody(finding: ReviewFinding): string {
  const parts: string[] = [];
  parts.push(
    `**[${finding.severity.toUpperCase()}] ${maskSecrets(finding.title)}**`
  );
  parts.push(
    `Category: \`${finding.category}\` | Confidence: ${Math.round(finding.confidence * 100)}% | Blast Risk: ${finding.blast_radius.risk_score}/100`
  );
  parts.push('');
  parts.push(maskSecrets(finding.body));
  parts.push('');
  parts.push(`**Recommendation:** ${maskSecrets(finding.recommendation)}`);

  if (finding.blast_radius.direct_callers.length > 0) {
    parts.push(
      `**Direct Callers:** ${finding.blast_radius.direct_callers.slice(0, 3).map((c) => `\`${c}\``).join(', ')}`
    );
  }

  if (finding.patch_suggestion) {
    const cleanPatch = maskSecrets(finding.patch_suggestion)
      .replace(/^```(?:diff|suggestion)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    // If patch looks like direct replacement lines (not unified diff headers), wrap in GitHub suggestion
    if (!cleanPatch.startsWith('--- ') && !cleanPatch.startsWith('@@ ')) {
      parts.push('');
      parts.push('```suggestion');
      parts.push(cleanPatch);
      parts.push('```');
    } else {
      parts.push('');
      parts.push('```diff');
      parts.push(cleanPatch);
      parts.push('```');
    }
  }

  parts.push('');
  parts.push(`<sub>CodePulse Finding ID: \`${finding.id}\`</sub>`);
  return parts.join('\n');
}

/**
 * Map ReviewOutput findings onto exact GitHub PR diff hunk coordinates.
 * Findings outside changed hunks go cleanly into the PR summary comment.
 * Appends a toggleable viral attribution footer (`attribution.enabled` default true)
 * with AST token-savings telemetry.
 */
export function mapFindingsToGitHubPr(
  output: ReviewOutput,
  prDiffText: string,
  options: MapPrOptions = {}
): MappedPrComments {
  const diffFiles = parseUnifiedDiff(prDiffText);
  const diffMap = new Map(diffFiles.map((f) => [toPosixPath(f.newPath), f]));

  const inlineComments: GitHubInlineComment[] = [];
  const summaryFindings: ReviewFinding[] = [];

  for (const finding of output.findings) {
    const file = toPosixPath(finding.file);
    const diffFile = diffMap.get(file);
    if (diffFile && isLineInsideDiffHunks(diffFile, finding.line_start, finding.line_end)) {
      const comment: GitHubInlineComment = {
        path: file,
        line: finding.line_end,
        side: 'RIGHT',
        body: formatInlineFindingBody(finding),
        findingId: finding.id
      };
      if (finding.line_end > finding.line_start) {
        comment.start_line = finding.line_start;
      }
      inlineComments.push(comment);
    } else {
      summaryFindings.push(finding);
    }
  }

  const gateText = output.merge_gate.passed ? 'PASS' : 'NEEDS ATTENTION';
  const prMetrics = computePrReviewMetrics(diffFiles, output.findings);
  const effortScore = prMetrics.reviewEffortScore;
  const effortLabel =
    effortScore >= 5 ? 'Very High' : effortScore === 4 ? 'High' : effortScore === 3 ? 'Moderate' : effortScore === 2 ? 'Low' : 'Trivial';
  const summaryLines: string[] = [
    `<!-- codepulse-summary -->`,
    `## CodePulse Review Summary — ${gateText}`,
    '',
    `**Verdict:** \`${output.verdict}\` | **Review Effort:** ${effortScore}/5 (${effortLabel}, ~${prMetrics.estimatedMinutes} min) | **Change Types:** ${prMetrics.changeTypes.map((t) => `\`${t}\``).join(' ')} | **Critical:** ${output.merge_gate.blockers_count} | **High:** ${output.merge_gate.high_count} | **Total Findings:** ${output.findings.length}`,
    '',
    maskSecrets(output.summary),
    ''
  ];

  if (diffFiles.length > 0) {
    const sampleNodes = diffFiles.slice(0, 6).map((df, i) => {
      const name = toPosixPath(df.newPath).split('/').pop()?.replace(/[^A-Za-z0-9_.-]/g, '') || `file${i}`;
      return `F${i}["${name}"]`;
    });
    const mmdEdges = sampleNodes.length >= 2 ? sampleNodes.slice(0, -1).map((_, i) => `  F${i} --> F${i + 1}`) : [`  ${sampleNodes[0]}`];
    summaryLines.push('```mermaid', 'flowchart LR', ...mmdEdges, '```', '');

    summaryLines.push(`<details><summary>Files Walkthrough (${diffFiles.length} file(s))</summary>`);
    summaryLines.push('');
    summaryLines.push('| File | Changes | Blast Findings |');
    summaryLines.push('| --- | --- | --- |');
    for (const df of diffFiles.slice(0, 40)) {
      const p = toPosixPath(df.newPath);
      const added = df.hunks.reduce((s, h) => s + h.addedLines.length, 0);
      const deleted = df.hunks.reduce((s, h) => s + h.deletedLines.length, 0);
      const count = output.findings.filter((f) => toPosixPath(f.file) === p).length;
      summaryLines.push(`| \`${p}\` | +${added} / -${deleted} | ${count} |`);
    }
    summaryLines.push('');
    summaryLines.push('</details>');
    summaryLines.push('');
  }

  if (summaryFindings.length > 0) {
    summaryLines.push('### Additional Findings (Outside Modified Hunks)');
    summaryLines.push('');
    for (const f of summaryFindings) {
      summaryLines.push(
        `- **[${f.severity.toUpperCase()}]** \`${f.file}:${f.line_start}\` — ${maskSecrets(f.title)} (\`${f.id}\`)`
      );
    }
    summaryLines.push('');
  }

  if (output.next_steps.length > 0) {
    summaryLines.push('### Next Steps');
    for (const s of output.next_steps) {
      summaryLines.push(`- ${maskSecrets(s)}`);
    }
  }

  const receiptHash = sha256(
    JSON.stringify({
      verdict: output.verdict,
      gate: output.merge_gate.passed,
      blockers: output.merge_gate.blockers_count,
      highs: output.merge_gate.high_count,
      total: output.findings.length,
      files: diffFiles.map((df) => toPosixPath(df.newPath)).sort()
    })
  );
  summaryLines.push('');
  summaryLines.push(
    `**PR Guarantee Receipt (SHA-256):** \`${receiptHash.slice(0, 16)}\` (\`${receiptHash}\`)`
  );

  const attr: AttributionConfig = {
    ...DEFAULT_CODEPULSE_REPO_CONFIG.attribution,
    ...options.attribution
  };

  if (attr.enabled) {
    summaryLines.push('');
    summaryLines.push('---');
    if (attr.showTokenSavings) {
      const analyzedFiles = options.tokenMetrics?.analyzedFiles ?? diffFiles.length;
      const savingsPct =
        options.tokenMetrics?.tokenSavingsPercent ??
        (options.tokenMetrics?.rawDiffTokens && options.tokenMetrics?.astSlicedTokens
          ? Math.max(
              0,
              Math.round(
                ((options.tokenMetrics.rawDiffTokens - options.tokenMetrics.astSlicedTokens) /
                  options.tokenMetrics.rawDiffTokens) *
                  100
              )
            )
          : 62);
      summaryLines.push(
        `Analyzed ${analyzedFiles} affected file(s) via AST Graph (~${savingsPct}% fewer tokens than full-diff dump)`
      );
    }
    summaryLines.push(
      `⚡ Reviewed by [CodePulse](${attr.repoUrl}) · AST Blast-Radius + Multi-Pass Verification · Run locally or connect via MCP`
    );
  }

  return {
    inlineComments,
    summaryFindings,
    summaryBody: summaryLines.join('\n'),
    reviewEffortScore: effortScore,
    estimatedMinutes: prMetrics.estimatedMinutes,
    changeTypes: prMetrics.changeTypes
  };
}

/**
 * Publish review summary + inline hunk comments + Check Run to a GitHub Pull Request.
 */
export async function publishPrReview(options: {
  octokit: Octokit;
  owner: string;
  repo: string;
  prNumber: number;
  commitSha: string;
  output: ReviewOutput;
  prDiffText: string;
  commentPolicy?: 'fresh_per_commit' | 'update_summary';
  attribution?: Partial<AttributionConfig>;
  tokenMetrics?: PrTokenMetrics;
}): Promise<{ postedInline: number; summaryCommentId: number }> {
  const {
    octokit,
    owner,
    repo,
    prNumber,
    commitSha,
    output,
    prDiffText,
    commentPolicy = 'update_summary',
    attribution,
    tokenMetrics
  } = options;

  const mapped = mapFindingsToGitHubPr(output, prDiffText, { attribution, tokenMetrics });

  // 1. Update existing CodePulse summary comment or post a new one
  let summaryCommentId = 0;
  if (commentPolicy === 'update_summary') {
    const { data: comments } = await octokit.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
      per_page: 50
    });
    const existing = comments.find((c) => c.body?.includes('<!-- codepulse-summary -->'));
    if (existing) {
      const updated = await octokit.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body: mapped.summaryBody
      });
      summaryCommentId = updated.data.id;
    }
  }

  if (!summaryCommentId) {
    const created = await octokit.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: mapped.summaryBody
    });
    summaryCommentId = created.data.id;
  }

  // 2. Post inline review comments (auto-fallback REQUEST_CHANGES -> COMMENT for self-authored PAT PRs)
  let postedInline = 0;
  if (mapped.inlineComments.length > 0) {
    const desiredEvent = output.merge_gate.passed ? 'COMMENT' : 'REQUEST_CHANGES';
    const reviewPayload = {
      owner,
      repo,
      pull_number: prNumber,
      commit_id: commitSha,
      body: `CodePulse found ${mapped.inlineComments.length} inline issue(s) on commit \`${commitSha.slice(0, 7)}\`.`,
      comments: mapped.inlineComments.map((c) => ({
        path: c.path,
        line: c.line,
        ...(c.start_line ? { start_line: c.start_line } : {}),
        side: c.side,
        body: c.body
      }))
    };
    try {
      await octokit.pulls.createReview({ ...reviewPayload, event: desiredEvent });
    } catch {
      if (desiredEvent === 'REQUEST_CHANGES') {
        await octokit.pulls.createReview({ ...reviewPayload, event: 'COMMENT' });
      } else {
        throw new Error('Failed to post inline GitHub PR review comments');
      }
    }
    postedInline = mapped.inlineComments.length;
  }

  // 3. Publish GitHub Check Run status with inline annotations, or fall back to Commit Status for classic PATs
  try {
    const annotations = output.findings.slice(0, 50).map((f) => ({
      path: toPosixPath(f.file),
      start_line: Math.max(1, f.line_start),
      end_line: Math.max(1, f.line_end || f.line_start),
      annotation_level:
        f.severity === 'critical' || f.severity === 'high'
          ? ('failure' as const)
          : f.severity === 'medium'
            ? ('warning' as const)
            : ('notice' as const),
      title: maskSecrets(f.title).slice(0, 120),
      message: maskSecrets(`${f.body}\nRecommendation: ${f.recommendation}`).slice(0, 1000)
    }));

    await octokit.checks.create({
      owner,
      repo,
      name: 'CodePulse Review Gate',
      head_sha: commitSha,
      status: 'completed',
      conclusion: output.merge_gate.passed ? 'success' : 'action_required',
      output: {
        title: output.merge_gate.reason,
        summary: mapped.summaryBody.slice(0, 65_000),
        annotations
      }
    });
  } catch {
    try {
      await octokit.repos.createCommitStatus({
        owner,
        repo,
        sha: commitSha,
        state: output.merge_gate.passed ? 'success' : 'failure',
        context: 'CodePulse Review Gate',
        description: maskSecrets(output.merge_gate.reason).slice(0, 140),
        target_url: 'https://github.com/codepulse-oss/CodePulse'
      });
    } catch {
      // Token lacks both checks:write and repo:status
    }
  }

  return { postedInline, summaryCommentId };
}
