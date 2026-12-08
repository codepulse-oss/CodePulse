import type { Octokit } from '@octokit/rest';

export interface CiMedicCheckFailure {
  name: string;
  conclusion: string;
  detailsUrl?: string;
  annotations: Array<{ path: string; line: number; level: string; message: string }>;
  excerptLines: string[];
}

export interface CiMedicDiagnosis {
  owner: string;
  repo: string;
  prNumber: number;
  headSha: string;
  failedChecks: CiMedicCheckFailure[];
  rootCauseSummary: string;
  suggestedPatch: string;
}

/**
 * Fetches failing GitHub Check Runs & job log error lines for a PR so developers
 * get an immediate root-cause summary instead of clicking through raw CI logs.
 */
export async function diagnoseFailedPrChecks(options: {
  octokit: Octokit;
  owner: string;
  repo: string;
  prNumber: number;
}): Promise<CiMedicDiagnosis> {
  const { octokit, owner, repo, prNumber } = options;
  const pr = await octokit.rest.pulls.get({ owner, repo, pull_number: prNumber });
  const headSha = pr.data.head.sha;

  const checksRes = await octokit.rest.checks.listForRef({
    owner,
    repo,
    ref: headSha,
    per_page: 50
  });

  const failedRuns = checksRes.data.check_runs.filter(
    (cr) => cr.conclusion && ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(cr.conclusion)
  );

  const failedChecks: CiMedicCheckFailure[] = [];
  for (const run of failedRuns.slice(0, 8)) {
    const annRes = await octokit.rest.checks
      .listAnnotations({ owner, repo, check_run_id: run.id, per_page: 25 })
      .catch(() => ({ data: [] }));
    const annotations = (annRes.data || []).map((a) => ({
      path: String(a.path || ''),
      line: Number(a.start_line || 1),
      level: String(a.annotation_level || 'failure'),
      message: String(a.message || '')
    }));

    const excerptLines: string[] = [];
    if (run.output?.summary) {
      excerptLines.push(...String(run.output.summary).split(/\r?\n/).filter(Boolean).slice(0, 6));
    }
    if (run.output?.text) {
      const errorLike = String(run.output.text)
        .split(/\r?\n/)
        .filter((l) => /error|fail|exception|TS\d+|AssertionError/i.test(l))
        .slice(0, 8);
      excerptLines.push(...errorLike);
    }
    if (annotations.length > 0 && excerptLines.length === 0) {
      for (const a of annotations.slice(0, 4)) {
        excerptLines.push(`${a.path}:${a.line} — ${a.message}`);
      }
    }
    if (excerptLines.length === 0) {
      try {
        const logRes = await octokit.rest.actions.downloadJobLogsForWorkflowRun({
          owner,
          repo,
          job_id: run.id
        });
        const rawLog = typeof logRes.data === 'string' ? logRes.data : String(logRes.data ?? '');
        const lines = rawLog.split(/\r?\n/);
        const errIdx = lines.findIndex((l) => /error[:\s]|failed|fatal|exception/i.test(l));
        const slice = errIdx >= 0
          ? lines.slice(Math.max(0, errIdx - 2), Math.min(lines.length, errIdx + 12))
          : lines.slice(-16);
        for (const line of slice) {
          const clean = line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s*/, '').trim();
          if (clean) excerptLines.push(clean.slice(0, 220));
        }
      } catch {
        // Non-Actions check runs or restricted logs may 404/403
      }
    }

    failedChecks.push({
      name: run.name,
      conclusion: String(run.conclusion || 'failure'),
      ...(run.html_url ? { detailsUrl: run.html_url } : {}),
      annotations,
      excerptLines: Array.from(new Set(excerptLines)).slice(0, 10)
    });
  }

  const rootCauseSummary =
    failedChecks.length === 0
      ? `All checks passed or are still pending on PR #${prNumber} (${headSha.slice(0, 7)}).`
      : `Detected ${failedChecks.length} failing check(s) on PR #${prNumber}: ${failedChecks
          .map((c) => `${c.name}${c.excerptLines[0] ? ` (${c.excerptLines[0].slice(0, 110)})` : ''}`)
          .join('; ')}.`;

  const suggestedPatch =
    failedChecks.length === 0
      ? ''
      : failedChecks
          .flatMap((c) =>
            c.annotations.slice(0, 2).map((a) => `// Check ${a.path}:${a.line} -> ${a.message}`)
          )
          .join('\n') || '// Re-run failed CI command locally after inspecting excerpt lines above.';

  return {
    owner,
    repo,
    prNumber,
    headSha,
    failedChecks,
    rootCauseSummary,
    suggestedPatch
  };
}
