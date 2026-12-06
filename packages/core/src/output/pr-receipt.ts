import crypto from 'node:crypto';
import type { ReviewOutput } from '../types/review.js';

export interface PrGuaranteeReceipt {
  receiptId: string;
  generatedAt: string;
  repoName: string;
  headRef: string;
  baseRef?: string;
  verdict: 'approve' | 'needs-attention';
  mergeGatePassed: boolean;
  severityCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  verifiedFixedCount: number;
  patchCoveragePercent?: number;
  selectiveTestsPassed?: boolean;
  passiveDastChecked?: boolean;
  digestSha256: string;
  markdown: string;
}

/**
 * Generate a verifiable, tamper-evident `PR Guarantee Receipt` summarizing merge-gate status,
 * verified findings, test coverage, and runtime checks for attaching to Pull Requests.
 */
export function generatePrGuaranteeReceipt(options: {
  repoName: string;
  headRef: string;
  baseRef?: string;
  output: ReviewOutput;
  selectiveTestsPassed?: boolean;
  passiveDastChecked?: boolean;
}): PrGuaranteeReceipt {
  const { repoName, headRef, baseRef, output, selectiveTestsPassed, passiveDastChecked } = options;
  const generatedAt = new Date().toISOString();
  const severityCounts = {
    critical: output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed' && f.severity === 'critical').length,
    high: output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed' && f.severity === 'high').length,
    medium: output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed' && f.severity === 'medium').length,
    low: output.findings.filter((f) => f.status !== 'dismissed' && f.status !== 'verified_fixed' && f.severity === 'low').length
  };
  const verifiedFixedCount = output.findings.filter((f) => f.status === 'verified_fixed').length;
  const canonicalPayload = JSON.stringify({
    repoName,
    headRef,
    baseRef,
    verdict: output.verdict,
    mergeGatePassed: output.merge_gate.passed,
    severityCounts,
    verifiedFixedCount,
    patchCoveragePercent: output.patchCoveragePercent,
    selectiveTestsPassed,
    passiveDastChecked
  });
  const digestSha256 = crypto.createHash('sha256').update(canonicalPayload).digest('hex');
  const receiptId = `cpr-${digestSha256.slice(0, 12)}`;

  const lines = [
    `### 🛡️ CodePulse PR Guarantee Receipt (\`${receiptId}\`)`,
    '',
    `| Signal | Verified Value |`,
    `| --- | --- |`,
    `| **Repository / Ref** | \`${repoName}\` (${baseRef ? `\`${baseRef}\` ← ` : ''}\`${headRef}\`) |`,
    `| **Verdict / Merge Gate** | **${output.verdict.toUpperCase()}** · ${output.merge_gate.passed ? '✅ PASSED' : '⚠️ NEEDS ATTENTION'} |`,
    `| **Open Severity Counts** | Critical: \`${severityCounts.critical}\` · High: \`${severityCounts.high}\` · Medium: \`${severityCounts.medium}\` · Low: \`${severityCounts.low}\` |`,
    `| **Verified Fixed** | \`${verifiedFixedCount}\` finding(s) re-validated clean |`,
    ...(output.patchCoveragePercent !== undefined ? [`| **Diff Patch Coverage** | \`${output.patchCoveragePercent}%\` |`] : []),
    ...(selectiveTestsPassed !== undefined ? [`| **Selective Retest** | ${selectiveTestsPassed ? '✅ Passed' : '❌ Failed'} |`] : []),
    ...(passiveDastChecked !== undefined ? [`| **Passive DAST** | ${passiveDastChecked ? '✅ Checked' : 'Not run'} |`] : []),
    `| **Receipt SHA-256** | \`${digestSha256.slice(0, 24)}…\` |`,
    `| **Timestamp** | \`${generatedAt}\` |`
  ];

  return {
    receiptId,
    generatedAt,
    repoName,
    headRef,
    ...(baseRef ? { baseRef } : {}),
    verdict: output.verdict,
    mergeGatePassed: output.merge_gate.passed,
    severityCounts,
    verifiedFixedCount,
    ...(output.patchCoveragePercent !== undefined ? { patchCoveragePercent: output.patchCoveragePercent } : {}),
    ...(selectiveTestsPassed !== undefined ? { selectiveTestsPassed } : {}),
    ...(passiveDastChecked !== undefined ? { passiveDastChecked } : {}),
    digestSha256,
    markdown: lines.join('\n')
  };
}
