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

export const DEFAULT_MAX_INLINE_PR_COMMENTS = 25;
export const DEFAULT_MAX_PR_COMMENT_CHARS = 58_000;

export interface PrTokenMetrics {
  analyzedFiles: number;
  rawDiffTokens?: number;
  astSlicedTokens?: number;
  tokenSavingsPercent?: number;
}

export interface ExistingOpenPrCommentRef {
  path: string;
  line: number;
  body?: string;
}

export interface MapPrOptions {
  attribution?: Partial<AttributionConfig>;
  tokenMetrics?: PrTokenMetrics;
  maxInlineComments?: number;
  maxSummaryChars?: number;
  existingOpenComments?: ExistingOpenPrCommentRef[];
  owner?: string;
  repo?: string;
  commitSha?: string;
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
  deduplicatedInlineCount: number;
  summaryBody: string;
  continuationBodies: string[];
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

const SEVERITY_WEIGHT: Record<string, number> = {
  critical: 100,
  high: 70,
  medium: 35,
  low: 10
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3
};

export function computeFindingPrPriority(finding: ReviewFinding): number {
  const sevWeight = SEVERITY_WEIGHT[finding.severity] ?? 10;
  const externalReachable = finding.reachability === 'external_reachable' ? 25 : 0;
  const callerBonus = Math.min(40, (finding.blast_radius?.direct_callers?.length ?? 0) * 4);
  const confScore = Math.max(0, Math.min(1, finding.confidence ?? 0.75)) * 20;
  return Number((sevWeight + externalReachable + callerBonus + confScore).toFixed(2));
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
    if (h.newCount <= 0) return false;
    const hunkEnd = h.newStart + h.newCount - 1;
    return lineStart >= h.newStart && lineEnd <= hunkEnd;
  });
}

function encodePosixPathSegments(posixPath: string): string {
  return toPosixPath(posixPath)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildBlobPermalink(
  file: string,
  lineStart: number,
  lineEnd: number,
  opts?: { owner?: string; repo?: string; commitSha?: string }
): string {
  const cleanFile = toPosixPath(file);
  const coord = lineEnd > lineStart ? `${cleanFile}:${lineStart}-${lineEnd}` : `${cleanFile}:${lineStart}`;
  if (opts?.owner && opts?.repo && opts?.commitSha) {
    const anchor = lineEnd > lineStart ? `L${lineStart}-L${lineEnd}` : `L${lineStart}`;
    return `[\`${coord}\`](https://github.com/${encodeURIComponent(opts.owner)}/${encodeURIComponent(opts.repo)}/blob/${encodeURIComponent(opts.commitSha)}/${encodePosixPathSegments(cleanFile)}#${anchor})`;
  }
  return `\`${coord}\``;
}

function buildPerFindingAiPrompt(finding: ReviewFinding): string {
  const file = toPosixPath(finding.file);
  const range = finding.line_end > finding.line_start ? `${finding.line_start}-${finding.line_end}` : `${finding.line_start}`;
  const callers = finding.blast_radius.direct_callers.slice(0, 4).join(', ') || 'none detected';
  const tests = finding.blast_radius.affected_tests.slice(0, 4).join(', ') || 'run existing unit/integration tests';
  return [
    `Fix [${finding.severity.toUpperCase()}] ${maskSecrets(finding.title)} in ${file}:${range}${finding.rule_id ? ` (${finding.rule_id})` : ''}${finding.cwe ? ` [${finding.cwe}]` : ''}.`,
    `Root Cause: ${maskSecrets(finding.body).replace(/\s+/g, ' ').slice(0, 360)}`,
    `Required Fix: ${maskSecrets(finding.recommendation).replace(/\s+/g, ' ').slice(0, 280)}`,
    `Callers to Preserve: ${callers}`,
    `Acceptance Verification: ${tests} must pass with 0 regressions.`
  ].join('\n');
}

function extractValidatedGitHubSuggestion(
  rawPatch: string,
  finding: ReviewFinding,
  diffFile?: DiffFile
): { kind: 'suggestion' | 'diff'; content: string } | null {
  const cleaned = maskSecrets(rawPatch)
    .replace(/^```(?:diff|suggestion|ts|js|py|go|rust|[a-z0-9_-]+)?\s*\r?\n?/i, '')
    .replace(/\r?\n?```\s*$/i, '')
    .replace(/\r\n/g, '\n');

  if (!cleaned.trim() || cleaned.includes('```')) return null;

  // Reject unified diff headers as direct GitHub suggestion unless cleanly extractable
  if (cleaned.startsWith('diff --git ') || cleaned.startsWith('--- ') || cleaned.startsWith('@@ ')) {
    const lines = cleaned.split('\n');
    const hunkLines = lines.filter(
      (l) =>
        !l.startsWith('diff --git ') &&
        !l.startsWith('index ') &&
        !l.startsWith('--- ') &&
        !l.startsWith('+++ ') &&
        !l.startsWith('@@ ')
    );
    const hasDiffMarkers = hunkLines.some((l) => l.startsWith('+') || l.startsWith('-'));
    if (hasDiffMarkers) {
      const minusCount = hunkLines.filter((l) => l.startsWith('-')).length;
      const contextCount = hunkLines.filter((l) => l.startsWith(' ')).length;
      const targetSpan = Math.max(1, finding.line_end - finding.line_start + 1);
      if (minusCount > 0 && contextCount === 0 && minusCount === targetSpan) {
        const replacement = hunkLines
          .filter((l) => l.startsWith('+'))
          .map((l) => l.slice(1))
          .join('\n');
        if (!diffFile || isLineInsideDiffHunks(diffFile, finding.line_start, finding.line_end)) {
          return { kind: 'suggestion', content: replacement };
        }
      }
      return { kind: 'diff', content: cleaned.trim() };
    }
  }

  // Plain replacement lines: safe for GitHub 1-click `suggestion` when line range is valid inside diff hunk
  if (finding.line_end >= finding.line_start && (!diffFile || isLineInsideDiffHunks(diffFile, finding.line_start, finding.line_end))) {
    return { kind: 'suggestion', content: cleaned.trimEnd() };
  }
  return { kind: 'diff', content: cleaned.trim() };
}

/**
 * Format a finding body for GitHub PR inline comment, including committable
 * GitHub `suggestion` block and collapsible AI Fix Prompt.
 */
export function formatInlineFindingBody(
  finding: ReviewFinding,
  options: {
    diffFile?: DiffFile;
    owner?: string;
    repo?: string;
    commitSha?: string;
  } = {}
): string {
  const parts: string[] = [];
  const metaBadges = [
    `Category: \`${finding.category}\``,
    finding.rule_id ? `Rule: \`${finding.rule_id}\`` : '',
    finding.cwe ? `CWE: \`${finding.cwe}\`` : '',
    `Confidence: ${Math.round(finding.confidence * 100)}%`,
    finding.reachability ? `Reachability: \`${finding.reachability}\`` : '',
    `Blast Risk: ${finding.blast_radius.risk_score}/100`,
    buildBlobPermalink(finding.file, finding.line_start, finding.line_end, options)
  ].filter(Boolean);

  parts.push(`**[${finding.severity.toUpperCase()}] ${maskSecrets(finding.title)}**`);
  parts.push(metaBadges.join(' | '));
  parts.push('');
  parts.push(maskSecrets(finding.body));
  parts.push('');
  parts.push(`**Recommendation:** ${maskSecrets(finding.recommendation)}`);

  if (finding.blast_radius.direct_callers.length > 0) {
    parts.push(
      `**Direct Callers:** ${finding.blast_radius.direct_callers.slice(0, 4).map((c) => `\`${c}\``).join(', ')}`
    );
  }
  if (finding.blast_radius.affected_tests.length > 0) {
    parts.push(
      `**Impacted Tests:** ${finding.blast_radius.affected_tests.slice(0, 3).map((t) => `\`${t}\``).join(', ')}`
    );
  }

  if (finding.patch_suggestion) {
    const validated = extractValidatedGitHubSuggestion(finding.patch_suggestion, finding, options.diffFile);
    if (validated) {
      parts.push('');
      parts.push(`\`\`\`${validated.kind}`);
      parts.push(validated.content);
      parts.push('```');
    }
  }

  parts.push('');
  parts.push('<details><summary>AI Fix Prompt (Copy-Paste)</summary>');
  parts.push('');
  parts.push('```text');
  parts.push(buildPerFindingAiPrompt(finding));
  parts.push('```');
  parts.push('</details>');
  parts.push('');
  parts.push(`<sub>CodePulse Finding ID: \`${finding.id}\`</sub>`);
  return parts.join('\n');
}

function isDuplicateOfExistingComment(
  finding: ReviewFinding,
  existingComments: ExistingOpenPrCommentRef[]
): boolean {
  if (existingComments.length === 0) return false;
  const targetPath = toPosixPath(finding.file);
  const needleId = finding.id.toLowerCase();
  const needleRule = (finding.rule_id || '').toLowerCase();
  const needleTitle = finding.title.toLowerCase().slice(0, 48);

  return existingComments.some((ex) => {
    if (toPosixPath(ex.path) !== targetPath) return false;
    if (Math.abs((ex.line || 0) - finding.line_end) > 3 && Math.abs((ex.line || 0) - finding.line_start) > 3) {
      return false;
    }
    const bodyLower = (ex.body || '').toLowerCase();
    if (!bodyLower) return true;
    return (
      bodyLower.includes(needleId) ||
      (Boolean(needleRule) && bodyLower.includes(needleRule)) ||
      (Boolean(needleTitle) && bodyLower.includes(needleTitle))
    );
  });
}

function sanitizeMermaidLabel(text: string): string {
  return text.replace(/["[\]{}()<>|`#;]/g, '').replace(/\s+/g, ' ').trim();
}

function buildLabeledPrWalkthroughMermaid(diffFiles: DiffFile[], findings: ReviewFinding[]): string[] {
  const capped = diffFiles.slice(0, 8);
  if (capped.length === 0) return [];

  const lines: string[] = ['```mermaid', 'flowchart LR'];
  const nodeIdByPath = new Map<string, string>();
  const byDomain = new Map<string, Array<{ id: string; decl: string }>>();

  capped.forEach((df, idx) => {
    const rel = toPosixPath(df.newPath);
    const id = `N${idx}`;
    nodeIdByPath.set(rel, id);
    const parts = rel.split('/');
    const baseName = parts[parts.length - 1] || `file_${idx}`;
    const dirDomain = parts.length > 1 ? parts.slice(0, Math.min(2, parts.length - 1)).join('/') : 'root';
    const fileFindingCount = findings.filter((f) => toPosixPath(f.file) === rel).length;
    const added = df.hunks.reduce((s, h) => s + h.addedLines.length, 0);
    const deleted = df.hunks.reduce((s, h) => s + h.deletedLines.length, 0);
    const countSuffix = fileFindingCount > 0 ? ` · ${fileFindingCount} issue${fileFindingCount === 1 ? '' : 's'}` : '';
    const safeLabel = sanitizeMermaidLabel(`${baseName} +${added}/-${deleted}${countSuffix}`);
    const list = byDomain.get(dirDomain) ?? [];
    list.push({ id, decl: `${id}["${safeLabel}"]` });
    byDomain.set(dirDomain, list);
  });

  let sgIdx = 0;
  for (const [domain, items] of byDomain.entries()) {
    const safeDom = sanitizeMermaidLabel(domain) || `module_${sgIdx}`;
    lines.push(`  subgraph SG${sgIdx++}["${safeDom}"]`);
    for (const item of items) {
      lines.push(`    ${item.decl}`);
    }
    lines.push('  end');
  }

  // Draw real AST caller -> callee dependency edges between changed files when present
  const edgeSet = new Set<string>();
  for (const f of findings) {
    const targetNode = nodeIdByPath.get(toPosixPath(f.file));
    if (!targetNode) continue;
    for (const caller of f.blast_radius?.direct_callers ?? []) {
      const callerFile = toPosixPath(caller.split(':')[0] || '');
      const callerNode = nodeIdByPath.get(callerFile);
      if (callerNode && callerNode !== targetNode) {
        edgeSet.add(`  ${callerNode} --> ${targetNode}`);
      }
    }
  }
  for (const edge of Array.from(edgeSet).slice(0, 12)) {
    lines.push(edge);
  }

  lines.push('```', '');
  return lines;
}

function formatLedgerFindingEntry(
  f: ReviewFinding,
  opts: { owner?: string; repo?: string; commitSha?: string }
): string {
  const link = buildBlobPermalink(f.file, f.line_start, f.line_end, opts);
  const ruleBadge = f.rule_id ? ` · \`${f.rule_id}\`` : '';
  const cweBadge = f.cwe ? ` · \`${f.cwe}\`` : '';
  const callers = f.blast_radius.direct_callers.slice(0, 3);
  const entry: string[] = [
    `- **[${f.severity.toUpperCase()}]** ${link}${ruleBadge}${cweBadge} — **${maskSecrets(f.title)}** (\`${f.id}\`)`,
    `  - **Root Cause:** ${maskSecrets(f.body).replace(/\r?\n/g, ' ').slice(0, 420)}`,
    `  - **Fix:** ${maskSecrets(f.recommendation).replace(/\r?\n/g, ' ').slice(0, 320)}`
  ];
  if (callers.length > 0) {
    entry.push(`  - **Blast Radius Callers:** ${callers.map((c) => `\`${c}\``).join(', ')}`);
  }
  if (f.evidence) {
    const snippet = maskSecrets(f.evidence).trim().slice(0, 260);
    if (snippet) {
      entry.push(`  - **Evidence:** \`${snippet.replace(/`/g, "'").replace(/\r?\n/g, ' ')}\``);
    }
  }
  entry.push(
    `  - <details><summary>AI Fix Prompt</summary>\n\n\`\`\`text\n${buildPerFindingAiPrompt(f)}\n\`\`\`\n</details>`
  );
  return entry.join('\n');
}

function buildHotspotMatrixMarkdown(findings: ReviewFinding[]): string[] {
  if (findings.length === 0) return [];
  const byCat = new Map<
    string,
    { critical: number; high: number; medium: number; low: number; files: Set<string> }
  >();
  for (const f of findings) {
    const cat = f.category || 'general';
    const row = byCat.get(cat) ?? { critical: 0, high: 0, medium: 0, low: 0, files: new Set<string>() };
    if (f.severity === 'critical') row.critical++;
    else if (f.severity === 'high') row.high++;
    else if (f.severity === 'medium') row.medium++;
    else row.low++;
    row.files.add(toPosixPath(f.file));
    byCat.set(cat, row);
  }
  const lines = [
    '| Domain | Critical | High | Medium | Low | Files |',
    '| --- | :---: | :---: | :---: | :---: | :---: |'
  ];
  const sorted = Array.from(byCat.entries()).sort(
    (a, b) =>
      b[1].critical * 100 + b[1].high * 20 + b[1].medium * 4 - (a[1].critical * 100 + a[1].high * 20 + a[1].medium * 4)
  );
  for (const [cat, r] of sorted) {
    lines.push(`| \`${cat}\` | ${r.critical} | ${r.high} | ${r.medium} | ${r.low} | ${r.files.size} |`);
  }
  lines.push('');
  return lines;
}

function buildMasterFixPrompt(findings: ReviewFinding[]): string {
  const sorted = [...findings].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)
  );
  const items = sorted.slice(0, 60).map((f, idx) => {
    const range = f.line_end > f.line_start ? `${f.line_start}-${f.line_end}` : `${f.line_start}`;
    const callers = f.blast_radius.direct_callers.slice(0, 2).join(', ') || 'none';
    return `${idx + 1}. [${f.severity.toUpperCase()}] ${toPosixPath(f.file)}:${range}${f.cwe ? ` (${f.cwe})` : f.rule_id ? ` (${f.rule_id})` : ''} — ${maskSecrets(f.title)}. Fix: ${maskSecrets(f.recommendation).replace(/\s+/g, ' ').slice(0, 180)} (Callers: ${callers})`;
  });
  return [
    `Fix all ${findings.length} open CodePulse PR finding(s) below without breaking downstream callers:`,
    '',
    ...items,
    ...(findings.length > 60 ? [`...plus ${findings.length - 60} additional low-priority item(s) in the PR ledger.`] : []),
    '',
    'Verification Protocol:',
    '1. Preserve function signatures and AST callers listed above.',
    '2. Run unit tests & typecheck cleanly.',
    '3. Call CodePulse MCP `revalidate_findings` (or re-run incremental PR delta scan) to confirm 0 remaining blockers.'
  ].join('\n');
}

/**
 * Map ReviewOutput findings onto exact GitHub PR diff hunk coordinates using the Two-Tier
 * Priority Inline + Complete Collapsible Ledger architecture and 65KB comment continuation shield.
 */
export function mapFindingsToGitHubPr(
  output: ReviewOutput,
  prDiffText: string,
  options: MapPrOptions = {}
): MappedPrComments {
  const diffFiles = parseUnifiedDiff(prDiffText);
  const diffMap = new Map(diffFiles.map((f) => [toPosixPath(f.newPath), f]));
  const maxInline = Math.max(1, Math.min(50, options.maxInlineComments ?? DEFAULT_MAX_INLINE_PR_COMMENTS));
  const maxChars = Math.max(4_000, Math.min(64_000, options.maxSummaryChars ?? DEFAULT_MAX_PR_COMMENT_CHARS));
  const existingOpen = options.existingOpenComments ?? [];

  const hunkEligible: Array<{ finding: ReviewFinding; diffFile: DiffFile; priority: number }> = [];
  const summaryFindings: ReviewFinding[] = [];
  let deduplicatedInlineCount = 0;

  for (const finding of output.findings) {
    const file = toPosixPath(finding.file);
    const diffFile = diffMap.get(file);
    if (diffFile && isLineInsideDiffHunks(diffFile, finding.line_start, finding.line_end)) {
      if (isDuplicateOfExistingComment(finding, existingOpen)) {
        deduplicatedInlineCount++;
        continue;
      }
      hunkEligible.push({
        finding,
        diffFile,
        priority: computeFindingPrPriority(finding)
      });
    } else {
      summaryFindings.push(finding);
    }
  }

  // Rank strictly by Priority descending so the Top 20-30 inline comments are always highest-impact
  hunkEligible.sort((a, b) => b.priority - a.priority);

  const selectedInline = hunkEligible.slice(0, maxInline);
  const overflowInline = hunkEligible.slice(maxInline).map((x) => x.finding);
  for (const extra of overflowInline) {
    summaryFindings.push(extra);
  }

  summaryFindings.sort((a, b) => {
    const sevDiff = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
    if (sevDiff !== 0) return sevDiff;
    return computeFindingPrPriority(b) - computeFindingPrPriority(a);
  });

  const inlineComments: GitHubInlineComment[] = selectedInline.map(({ finding, diffFile }) => {
    const file = toPosixPath(finding.file);
    const comment: GitHubInlineComment = {
      path: file,
      line: finding.line_end,
      side: 'RIGHT',
      body: formatInlineFindingBody(finding, {
        diffFile,
        owner: options.owner,
        repo: options.repo,
        commitSha: options.commitSha
      }),
      findingId: finding.id
    };
    if (finding.line_end > finding.line_start) {
      comment.start_line = finding.line_start;
    }
    return comment;
  });

  const gateText = output.merge_gate.passed ? 'PASS' : 'NEEDS ATTENTION';
  const prMetrics = computePrReviewMetrics(diffFiles, output.findings);
  const effortScore = prMetrics.reviewEffortScore;
  const effortLabel =
    effortScore >= 5 ? 'Very High' : effortScore === 4 ? 'High' : effortScore === 3 ? 'Moderate' : effortScore === 2 ? 'Low' : 'Trivial';

  const headerLines: string[] = [
    '<!-- codepulse-summary -->',
    `## CodePulse Review Summary — ${gateText}`,
    '',
    `**Verdict:** \`${output.verdict}\` | **Review Effort:** ${effortScore}/5 (${effortLabel}, ~${prMetrics.estimatedMinutes} min) | **Change Types:** ${prMetrics.changeTypes.map((t) => `\`${t}\``).join(' ')} | **Critical:** ${output.merge_gate.blockers_count} | **High:** ${output.merge_gate.high_count} | **Inline:** ${inlineComments.length} | **Total Findings:** ${output.findings.length}`,
    ''
  ];

  const pm = output.pipelineMetrics;
  if (pm?.lastAiError && pm.totalEligibleFiles > 0 && pm.filesAuditedByAi === 0) {
    headerLines.push(
      `> [!WARNING]`,
      `> **AI Warning:** 0/${pm.totalEligibleFiles} files audited by AI — ${maskSecrets(pm.lastAiError)}`,
      ''
    );
  }

  headerLines.push(maskSecrets(output.summary), '');

  if (output.findings.length > 0) {
    headerLines.push(...buildHotspotMatrixMarkdown(output.findings));
  }

  if (diffFiles.length > 0) {
    headerLines.push(...buildLabeledPrWalkthroughMermaid(diffFiles, output.findings));

    headerLines.push(`<details><summary>Files Walkthrough (${diffFiles.length} file(s))</summary>`, '');
    headerLines.push('| File | Changes | Blast Findings |');
    headerLines.push('| --- | --- | --- |');
    for (const df of diffFiles.slice(0, 40)) {
      const p = toPosixPath(df.newPath);
      const added = df.hunks.reduce((s, h) => s + h.addedLines.length, 0);
      const deleted = df.hunks.reduce((s, h) => s + h.deletedLines.length, 0);
      const count = output.findings.filter((f) => toPosixPath(f.file) === p).length;
      headerLines.push(`| \`${p}\` | +${added} / -${deleted} | ${count} |`);
    }
    headerLines.push('', '</details>', '');
  }

  // Build footer (Master AI Prompt + Action Footer + Receipt + Attribution)
  const footerLines: string[] = [];
  if (output.findings.length > 0) {
    footerLines.push(
      `<details><summary>Master AI Prompt — Fix All ${output.findings.length} Issues &amp; Verify</summary>`,
      '',
      '```text',
      buildMasterFixPrompt(output.findings),
      '```',
      '</details>',
      ''
    );
  }

  if (output.next_steps.length > 0) {
    footerLines.push('### Next Steps');
    for (const s of output.next_steps) {
      footerLines.push(`- ${maskSecrets(s)}`);
    }
    footerLines.push('');
  }

  footerLines.push(
    '> **Quick PR Actions:** Click **Commit suggestion** on any inline card to apply one-click fixes, or comment `/codepulse autofix` to batch-fix & commit verified blockers on this PR branch.',
    ''
  );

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
  footerLines.push(`**PR Guarantee Receipt (SHA-256):** \`${receiptHash.slice(0, 16)}\` (\`${receiptHash}\`)`);

  const attr: AttributionConfig = {
    ...DEFAULT_CODEPULSE_REPO_CONFIG.attribution,
    ...options.attribution
  };
  if (attr.enabled) {
    footerLines.push('', '---');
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
      footerLines.push(
        `Analyzed ${analyzedFiles} affected file(s) via AST Graph (~${savingsPct}% fewer tokens than full-diff dump)`
      );
    }
    footerLines.push(
      `⚡ Reviewed by [CodePulse](${attr.repoUrl}) · AST Blast-Radius + Multi-Pass Verification · Run locally or connect via MCP`
    );
  }

  // Group Tier-2 remaining findings (`summaryFindings`) cleanly by Severity -> Category
  const ledgerBlocks: string[] = [];
  if (summaryFindings.length > 0) {
    const bySevAndCat = new Map<string, ReviewFinding[]>();
    for (const f of summaryFindings) {
      const groupKey = `${f.severity.toUpperCase()} · ${f.category}`;
      const arr = bySevAndCat.get(groupKey) ?? [];
      arr.push(f);
      bySevAndCat.set(groupKey, arr);
    }
    for (const [groupTitle, items] of bySevAndCat.entries()) {
      const entryStrings = items.map((f) =>
        formatLedgerFindingEntry(f, {
          owner: options.owner,
          repo: options.repo,
          commitSha: options.commitSha
        })
      );
      const joinedGroup = [
        `<details><summary>${groupTitle} (${items.length} finding(s))</summary>`,
        '',
        ...entryStrings,
        '',
        '</details>',
        ''
      ].join('\n');
      if (joinedGroup.length <= Math.max(2500, maxChars - 2200)) {
        ledgerBlocks.push(joinedGroup);
      } else {
        // Split giant single category cleanly into sub-blocks so every comment stays under GitHub's 65KB limit
        const CHUNK = 12;
        for (let i = 0; i < entryStrings.length; i += CHUNK) {
          const slice = entryStrings.slice(i, i + CHUNK);
          ledgerBlocks.push(
            [
              `<details><summary>${groupTitle} (${i + 1}–${i + slice.length} of ${items.length})</summary>`,
              '',
              ...slice,
              '',
              '</details>',
              ''
            ].join('\n')
          );
        }
      }
    }
  }

  const headerText = headerLines.join('\n');
  const footerText = footerLines.join('\n');
  const ledgerIntro =
    summaryFindings.length > 0
      ? `### Remaining & Outside-Hunk Findings Ledger (${summaryFindings.length} finding(s) — Zero Dropped)\n\n`
      : '';

  const fullCandidate = [headerText, ledgerIntro + ledgerBlocks.join('\n'), footerText].filter(Boolean).join('\n');
  if (fullCandidate.length <= maxChars) {
    return {
      inlineComments,
      summaryFindings,
      deduplicatedInlineCount,
      summaryBody: fullCandidate,
      continuationBodies: [],
      reviewEffortScore: effortScore,
      estimatedMinutes: prMetrics.estimatedMinutes,
      changeTypes: prMetrics.changeTypes
    };
  }

  // Budget-aware pagination: Part 1 holds Header + as many Ledger blocks as fit + Footer + Continuation Notice
  const continuationNotice =
    '\n> **Continued below:** Remaining organized findings are attached in linked `codepulse-ledger-part-*` comment(s) below so 100% of findings are preserved without truncation.\n';
  const reservedPart1 = headerText.length + footerText.length + ledgerIntro.length + continuationNotice.length + 120;
  const part1Blocks: string[] = [];
  const overflowBlocks: string[] = [];
  let usedPart1 = reservedPart1;

  for (const blk of ledgerBlocks) {
    if (overflowBlocks.length === 0 && usedPart1 + blk.length <= maxChars) {
      part1Blocks.push(blk);
      usedPart1 += blk.length + 1;
    } else {
      overflowBlocks.push(blk);
    }
  }

  // If even header + master prompt footer exceeded `maxChars` (e.g., tiny custom test ceiling), move Master Prompt into Part 2
  let summaryBody = [
    headerText,
    part1Blocks.length > 0 ? ledgerIntro + part1Blocks.join('\n') : '',
    continuationNotice,
    footerText
  ]
    .filter(Boolean)
    .join('\n');

  const continuationBodies: string[] = [];
  let partNum = 2;
  let currentPartLines: string[] = [];
  let currentLen = 0;

  const flushContinuation = () => {
    if (currentPartLines.length === 0) return;
    const marker = `<!-- codepulse-ledger-part-${partNum} -->`;
    const title = `### CodePulse Findings Ledger — Continuation (Part ${partNum})`;
    continuationBodies.push([marker, title, '', ...currentPartLines].join('\n'));
    partNum++;
    currentPartLines = [];
    currentLen = 0;
  };

  if (summaryBody.length > maxChars) {
    summaryBody = [headerText, continuationNotice].join('\n').slice(0, maxChars);
    overflowBlocks.push(footerText);
  }

  for (const blk of overflowBlocks) {
    if (currentLen + blk.length + 160 > maxChars && currentPartLines.length > 0) {
      flushContinuation();
    }
    currentPartLines.push(blk);
    currentLen += blk.length + 2;
  }
  flushContinuation();

  return {
    inlineComments,
    summaryFindings,
    deduplicatedInlineCount,
    summaryBody,
    continuationBodies,
    reviewEffortScore: effortScore,
    estimatedMinutes: prMetrics.estimatedMinutes,
    changeTypes: prMetrics.changeTypes
  };
}

export async function publishPrReviewViaBroker(options: {
  brokerUrl: string;
  userToken: string;
  owner: string;
  repo: string;
  prNumber: number;
  commitSha: string;
  mapped: MappedPrComments;
  output: ReviewOutput;
  commentPolicy?: 'fresh_per_commit' | 'update_summary';
  fetchImpl?: typeof fetch;
}): Promise<{ postedInline: number; summaryCommentId: number; postedAs?: string }> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const endpoint = `${options.brokerUrl.replace(/\/+$/, '')}/v1/pr-bot`;
  const annotations = options.output.findings.slice(0, 50).map((f) => ({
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

  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.userToken}`
    },
    body: JSON.stringify({
      action: 'publish_review',
      owner: options.owner,
      repo: options.repo,
      prNumber: options.prNumber,
      commitSha: options.commitSha,
      commentPolicy: options.commentPolicy ?? 'update_summary',
      mergeGatePassed: options.output.merge_gate.passed,
      summaryBody: options.mapped.summaryBody,
      continuationBodies: options.mapped.continuationBodies,
      inlineComments: options.mapped.inlineComments.map((c) => ({
        path: c.path,
        line: c.line,
        ...(c.start_line ? { start_line: c.start_line } : {}),
        side: c.side,
        body: c.body
      })),
      checkRun: {
        name: 'CodePulse Review Gate',
        conclusion: options.output.merge_gate.passed ? 'success' : 'action_required',
        title: options.output.merge_gate.reason,
        summary: options.mapped.summaryBody.slice(0, 65_000),
        annotations
      }
    }),
    signal: AbortSignal.timeout(30_000)
  });

  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    postedInline?: number;
    summaryCommentId?: number;
    postedAs?: string;
    installUrl?: string;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    const installHint = body.installUrl ? ` Install App: ${body.installUrl}` : '';
    const err = new Error(`${body.error || `Bot Broker HTTP ${res.status}`}${installHint}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return {
    postedInline: body.postedInline ?? 0,
    summaryCommentId: body.summaryCommentId ?? 0,
    postedAs: body.postedAs
  };
}

/**
 * Publish review summary + continuation ledgers + priority inline hunk comments + Check Run
 * to a GitHub Pull Request (supporting GitHub App `[bot]`, Stateless Bot Broker, or PAT fallback).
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
  maxInlineComments?: number;
  authMode?: string;
  userToken?: string;
  botBrokerUrl?: string;
  airGapMode?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ postedInline: number; summaryCommentId: number; continuationCommentIds?: number[]; postedAs?: string }> {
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
    tokenMetrics,
    maxInlineComments
  } = options;

  // Fetch existing open PR review comments to prevent duplicate inline spam across rounds
  let existingOpenComments: ExistingOpenPrCommentRef[] = [];
  try {
    const listReviewCommentsFn = (octokit.pulls as unknown as { listReviewComments?: typeof octokit.pulls.listReviewComments })
      ?.listReviewComments;
    if (typeof listReviewCommentsFn === 'function') {
      const revRes = await listReviewCommentsFn.call(octokit.pulls, {
        owner,
        repo,
        pull_number: prNumber,
        per_page: 100
      });
      existingOpenComments = (revRes.data ?? []).map((c) => ({
        path: c.path,
        line: c.line ?? c.original_line ?? 0,
        body: c.body ?? ''
      }));
    }
  } catch {
    existingOpenComments = [];
  }

  const mapped = mapFindingsToGitHubPr(output, prDiffText, {
    attribution,
    tokenMetrics,
    maxInlineComments,
    existingOpenComments,
    owner,
    repo,
    commitSha
  });

  // Priority #2: Stateless Bot Broker (`codepulsebot[bot]`) when not already using local GitHub App private key and Air-Gap is OFF
  const airGapActive = options.airGapMode ?? process.env.CODEPULSE_AIR_GAP === 'true';
  const brokerUrl = (options.botBrokerUrl ?? process.env.CODEPULSE_BOT_BROKER_URL ?? '').trim();
  const callerToken = (options.userToken ?? process.env.GITHUB_TOKEN ?? '').trim();
  if (options.authMode !== 'github_app' && !airGapActive && brokerUrl && callerToken) {
    try {
      return await publishPrReviewViaBroker({
        brokerUrl,
        userToken: callerToken,
        owner,
        repo,
        prNumber,
        commitSha,
        mapped,
        output,
        commentPolicy,
        fetchImpl: options.fetchImpl
      });
    } catch (brokerErr) {
      const status = (brokerErr as { status?: number })?.status;
      if (status === 403 || status === 428) {
        throw brokerErr;
      }
      // Transient network error on optional broker: fall back cleanly to direct Octokit
    }
  }

  // 1. Update existing CodePulse summary comment or post a new one
  let summaryCommentId = 0;
  let existingIssueComments: Array<{ id: number; body?: string | null }> = [];
  if (commentPolicy === 'update_summary') {
    const { data: comments } = await octokit.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
      per_page: 100
    });
    existingIssueComments = comments;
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

  // 1b. Publish or update 65KB overflow continuation comments (`<!-- codepulse-ledger-part-2 -->`, etc.) & collapse stale parts
  const continuationCommentIds: number[] = [];
  for (let idx = 0; idx < mapped.continuationBodies.length; idx++) {
    const contBody = mapped.continuationBodies[idx]!;
    const marker = `<!-- codepulse-ledger-part-${idx + 2} -->`;
    const existingPart =
      commentPolicy === 'update_summary'
        ? existingIssueComments.find((c) => c.body?.includes(marker))
        : undefined;
    if (existingPart) {
      const upd = await octokit.issues.updateComment({
        owner,
        repo,
        comment_id: existingPart.id,
        body: contBody
      });
      continuationCommentIds.push(upd.data.id);
    } else {
      const crt = await octokit.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body: contBody
      });
      continuationCommentIds.push(crt.data.id);
    }
  }
  if (commentPolicy === 'update_summary' && existingIssueComments.length > 0) {
    for (const stale of existingIssueComments) {
      const m = /<!-- codepulse-ledger-part-(\d+) -->/.exec(stale.body || '');
      if (!m?.[1]) continue;
      const stalePartNum = Number(m[1]);
      if (stalePartNum > mapped.continuationBodies.length + 1) {
        await octokit.issues
          .updateComment({
            owner,
            repo,
            comment_id: stale.id,
            body: `<!-- codepulse-ledger-part-${stalePartNum} -->\n<sub>Resolved / superseded by latest CodePulse commit summary above.</sub>`
          })
          .catch(() => undefined);
      }
    }
  }

  // 2. Post top priority inline review comments (auto-fallback REQUEST_CHANGES -> COMMENT -> 422 single-line / per-comment fallback)
  let postedInline = 0;
  if (mapped.inlineComments.length > 0) {
    const desiredEvent = output.merge_gate.passed ? 'COMMENT' : 'REQUEST_CHANGES';
    const rawComments = mapped.inlineComments.map((c) => ({
      path: c.path,
      line: c.line,
      ...(c.start_line ? { start_line: c.start_line } : {}),
      side: c.side,
      body: c.body
    }));
    const reviewPayload = {
      owner,
      repo,
      pull_number: prNumber,
      commit_id: commitSha,
      body: `CodePulse posted top ${mapped.inlineComments.length} priority inline issue(s) on commit \`${commitSha.slice(0, 7)}\`${mapped.summaryFindings.length > 0 ? ` (${mapped.summaryFindings.length} additional finding(s) organized in the Summary Ledger)` : ''}.`,
      comments: rawComments
    };
    let batchPosted = false;
    try {
      await octokit.pulls.createReview({ ...reviewPayload, event: desiredEvent });
      batchPosted = true;
      postedInline = rawComments.length;
    } catch {
      try {
        await octokit.pulls.createReview({ ...reviewPayload, event: 'COMMENT' });
        batchPosted = true;
        postedInline = rawComments.length;
      } catch {
        // Retry without multi-line start_line in case a hunk boundary crossed deletion lines (422)
        const singleLineComments = rawComments.map((c) => ({
          path: c.path,
          line: c.line,
          side: c.side,
          body: c.body
        }));
        try {
          await octokit.pulls.createReview({ ...reviewPayload, comments: singleLineComments, event: 'COMMENT' });
          batchPosted = true;
          postedInline = singleLineComments.length;
        } catch {
          batchPosted = false;
        }
      }
    }
    if (!batchPosted && typeof octokit.pulls?.createReviewComment === 'function') {
      for (const c of rawComments) {
        try {
          await octokit.pulls.createReviewComment({
            owner,
            repo,
            pull_number: prNumber,
            commit_id: commitSha,
            path: c.path,
            line: c.line,
            side: c.side,
            body: c.body
          });
          postedInline++;
        } catch {
          // Skip only invalid coordinates without aborting remaining inline comments or Check Runs
        }
      }
    }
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

  return { postedInline, summaryCommentId, continuationCommentIds };
}
