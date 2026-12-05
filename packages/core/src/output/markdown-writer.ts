import path from 'node:path';
import type { ReviewFinding, ReviewOutput } from '../types/review.js';
import { maskSecrets, safeResolveInside, writeFileAtomic } from '../utils/platform.js';

export interface MarkdownRenderContext {
  repoName: string;
  branch?: string;
  prNumber?: number;
  mode: string;
  target: string;
  createdAt?: string;
}

function sanitizeToken(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'default';
}

/**
 * Expand filename template variables (`{repo}`, `{branch}`, `{pr}`, `{date}`, `{mode}`)
 * safely, preventing directory escapes inside the filename segment.
 */
export function renderExportFilename(
  template: string,
  ctx: MarkdownRenderContext
): string {
  const dateStr = (ctx.createdAt ?? new Date().toISOString()).slice(0, 10);
  const replaced = template
    .replace(/\{repo\}/g, sanitizeToken(ctx.repoName))
    .replace(/\{branch\}/g, sanitizeToken(ctx.branch ?? 'local'))
    .replace(/\{pr\}/g, ctx.prNumber ? `pr-${ctx.prNumber}` : 'local')
    .replace(/\{date\}/g, dateStr)
    .replace(/\{mode\}/g, sanitizeToken(ctx.mode));

  const clean = replaced.endsWith('.md') ? replaced : `${replaced}.md`;
  return clean;
}

/**
 * Render a complete CodePulse ReviewOutput into clean, human-readable Markdown
 * with Feedback Ladders, Blast Radius details, Debate arguments, and Mermaid graph.
 */
export function renderReviewMarkdown(
  output: ReviewOutput,
  ctx: MarkdownRenderContext
): string {
  const lines: string[] = [];
  const gateBadge = output.merge_gate.passed ? 'PASS' : 'BLOCKED';

  lines.push(`# CodePulse Review Report — ${ctx.repoName}`);
  lines.push('');
  lines.push(`- **Target:** \`${ctx.target}\` | **Mode:** \`${ctx.mode}\` | **Branch:** \`${ctx.branch ?? 'HEAD'}\`${ctx.prNumber ? ` | **PR:** #${ctx.prNumber}` : ''}`);
  lines.push(`- **Verdict:** \`${output.verdict.toUpperCase()}\` | **Merge Gate:** \`${gateBadge}\` (${output.merge_gate.blockers_count} Critical, ${output.merge_gate.high_count} High)`);
  lines.push(`- **Generated:** ${ctx.createdAt ?? new Date().toISOString()}`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(output.summary);
  lines.push('');

  if (output.findings.length === 0) {
    lines.push('## Findings');
    lines.push('');
    lines.push('No issues found matching the configured thresholds.');
  } else {
    const groups: Array<{ label: string; items: ReviewFinding[] }> = [
      { label: 'Blocker / Critical', items: output.findings.filter((f) => f.severity === 'critical') },
      { label: 'Important / Major', items: output.findings.filter((f) => f.severity === 'high') },
      { label: 'Minor', items: output.findings.filter((f) => f.severity === 'medium') },
      { label: 'Nit / Optional', items: output.findings.filter((f) => f.severity === 'low') }
    ];

    lines.push('## Findings');
    lines.push('');
    for (const group of groups) {
      if (group.items.length === 0) continue;
      lines.push(`### ${group.label} (${group.items.length})`);
      lines.push('');
      for (const f of group.items) {
        lines.push(`#### [${f.severity.toUpperCase()}] ${f.title}`);
        lines.push(`- **Location:** \`${f.file}:${f.line_start}${f.line_end !== f.line_start ? `-${f.line_end}` : ''}\`${f.symbol ? ` (\`${f.symbol}\`)` : ''}`);
        lines.push(`- **Category:** \`${f.category}\` | **Confidence:** ${Math.round(f.confidence * 100)}% | **Status:** \`${f.status}\` | **Source:** \`${f.source}\``);
        lines.push(`- **Blast Radius Risk:** ${f.blast_radius.risk_score}/100${f.blast_radius.direct_callers.length ? ` | Callers: ${f.blast_radius.direct_callers.slice(0, 4).join(', ')}` : ''}`);
        lines.push('');
        lines.push(f.body);
        lines.push('');
        lines.push(`**Recommendation:** ${f.recommendation}`);
        if (f.debate && (f.debate.reviewer_argument || f.debate.skeptic_argument)) {
          lines.push('');
          lines.push(`> **Debate (${f.debate.status}):**`);
          if (f.debate.reviewer_argument) lines.push(`> - Reviewer: ${f.debate.reviewer_argument}`);
          if (f.debate.skeptic_argument) lines.push(`> - Skeptic: ${f.debate.skeptic_argument}`);
          if (f.debate.resolution_note) lines.push(`> - Resolution: ${f.debate.resolution_note}`);
        }
        if (f.patch_suggestion) {
          lines.push('');
          lines.push('```diff');
          lines.push(f.patch_suggestion);
          lines.push('```');
        }
        lines.push('');
      }
    }
  }

  // Mermaid impact graph if impacted files exist
  const impactedEdges = output.findings
    .filter((f) => f.blast_radius.impacted_files.length > 0)
    .slice(0, 8);
  if (impactedEdges.length > 0) {
    lines.push('## Blast Radius Map');
    lines.push('');
    lines.push('```mermaid');
    lines.push('flowchart LR');
    impactedEdges.forEach((f, idx) => {
      const srcId = `F${idx}`;
      lines.push(`  ${srcId}["${f.file}"]`);
      f.blast_radius.impacted_files.slice(0, 3).forEach((imp, j) => {
        lines.push(`  ${srcId} --> D${idx}_${j}["${imp}"]`);
      });
    });
    lines.push('```');
    lines.push('');
  }

  lines.push('## Next Steps');
  lines.push('');
  for (const step of output.next_steps) {
    lines.push(`- ${step}`);
  }

  return maskSecrets(lines.join('\n') + '\n');
}

/**
 * Safely save a Markdown report strictly inside `exportRoot` (enforcing path traversal checks).
 */
export async function saveMarkdownReport(options: {
  exportRoot: string;
  relativeTarget?: string;
  filenameTemplate?: string;
  output: ReviewOutput;
  context: MarkdownRenderContext;
}): Promise<string> {
  const {
    exportRoot,
    relativeTarget,
    filenameTemplate = '{repo}-{branch}-{date}-{mode}.md',
    output,
    context
  } = options;

  const targetName = relativeTarget ?? renderExportFilename(filenameTemplate, context);
  const absTarget = safeResolveInside(path.resolve(exportRoot), targetName);
  const markdown = renderReviewMarkdown(output, context);
  await writeFileAtomic(absTarget, markdown);
  return absTarget;
}
