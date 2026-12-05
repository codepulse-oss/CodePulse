import { maskSecrets, toPosixPath, type ReviewFinding, type ReviewOutput } from '@codepulse-oss/core';

export interface CheckRunPolicy {
  failOnReachableCritical?: boolean;
  failOnSecrets?: boolean;
  minPatchCoverage?: number;
  failOnBlockers?: boolean;
}

export interface PostCheckRunOptions {
  owner: string;
  repo: string;
  headSha: string;
  token: string;
  output: ReviewOutput;
  name?: string;
  detailsUrl?: string;
  policy?: CheckRunPolicy;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface GitHubCheckRunAnnotation {
  path: string;
  start_line: number;
  end_line: number;
  annotation_level: 'failure' | 'warning' | 'notice';
  title: string;
  message: string;
}

export interface PostCheckRunResult {
  checkRunId?: number;
  htmlUrl?: string;
  conclusion: 'success' | 'failure' | 'neutral';
  reason: string;
  annotationsPosted: number;
}

export function evaluateMergeGatePolicy(
  output: ReviewOutput,
  policy: CheckRunPolicy = {}
): { passed: boolean; reason: string } {
  const active = output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed');

  if (policy.failOnReachableCritical !== false) {
    const reachableCrit = active.filter(
      (f) => f.severity === 'critical' && (f.reachability === 'external_reachable' || !f.reachability)
    );
    if (reachableCrit.length > 0) {
      return {
        passed: false,
        reason: `${reachableCrit.length} critical/reachable vulnerability finding(s) violate failOnReachableCritical gate.`
      };
    }
  }

  if (policy.failOnSecrets !== false) {
    const secrets = active.filter(
      (f) => /secret|key|credential|token/i.test(`${f.rule_id ?? ''} ${f.title}`) && f.severity !== 'low'
    );
    if (secrets.length > 0) {
      return {
        passed: false,
        reason: `${secrets.length} exposed secret finding(s) violate failOnSecrets gate.`
      };
    }
  }

  if (typeof policy.minPatchCoverage === 'number' && output.coverageSummary?.detected) {
    if (output.coverageSummary.patchCoveragePercent < policy.minPatchCoverage) {
      return {
        passed: false,
        reason: `Patch test coverage ${output.coverageSummary.patchCoveragePercent}% is below required ${policy.minPatchCoverage}% minimum.`
      };
    }
  }

  if (policy.failOnBlockers && !output.merge_gate.passed) {
    return {
      passed: false,
      reason: output.merge_gate.reason
    };
  }

  return {
    passed: true,
    reason: 'All CodePulse merge gate checks passed.'
  };
}

function findingToAnnotationLevel(f: ReviewFinding): 'failure' | 'warning' | 'notice' {
  if (f.severity === 'critical' || f.severity === 'high') return 'failure';
  if (f.severity === 'medium') return 'warning';
  return 'notice';
}

/**
 * Post a real GitHub Check Run (`CodePulse Security & Audit Gate`) with line-level inline annotations
 * directly into GitHub's Files Changed tab and enforce configurable merge policy gates.
 */
export async function postGitHubCheckRun(options: PostCheckRunOptions): Promise<PostCheckRunResult> {
  const {
    owner,
    repo,
    headSha,
    token,
    output,
    name = 'CodePulse Security & Audit Gate',
    detailsUrl,
    policy = {},
    apiBaseUrl = 'https://api.github.com',
    fetchImpl = globalThis.fetch
  } = options;

  const gate = evaluateMergeGatePolicy(output, policy);
  const conclusion: 'success' | 'failure' = gate.passed ? 'success' : 'failure';

  const active = output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed');
  const annotations: GitHubCheckRunAnnotation[] = active.slice(0, 50).map((f) => {
    const start = Math.max(1, f.line_start);
    const end = Math.max(start, f.line_end);
    return {
      path: toPosixPath(f.file).replace(/^\/+/, ''),
      start_line: start,
      end_line: end,
      annotation_level: findingToAnnotationLevel(f),
      title: maskSecrets(`[${f.severity.toUpperCase()}] ${f.title}`).slice(0, 250),
      message: maskSecrets(`${f.body}\n\nFix: ${f.recommendation}`).slice(0, 2000)
    };
  });

  const url = `${apiBaseUrl.replace(/\/$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/check-runs`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'CodePulse-CheckRuns/3.0'
    },
    body: JSON.stringify({
      name,
      head_sha: headSha,
      status: 'completed',
      conclusion,
      ...(detailsUrl ? { details_url: detailsUrl } : {}),
      output: {
        title: gate.passed ? `CodePulse Gate Passed (${active.length} info/open)` : `CodePulse Gate Blocked: ${gate.reason}`,
        summary: `${output.summary}\n\n**Gate Decision:** ${gate.passed ? 'PASS ✅' : 'BLOCK ❌'} — ${gate.reason}`,
        annotations
      }
    })
  });

  if (!res.ok) {
    const body = maskSecrets(await res.text().catch(() => ''));
    throw new Error(`GitHub Check Run API error (${res.status}): ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as { id?: number; html_url?: string };
  return {
    checkRunId: json.id,
    htmlUrl: json.html_url,
    conclusion,
    reason: gate.reason,
    annotationsPosted: annotations.length
  };
}
