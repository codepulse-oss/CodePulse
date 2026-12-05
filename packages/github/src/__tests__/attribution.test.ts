import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReviewOutput } from '@codepulse-oss/core';
import { mapFindingsToGitHubPr } from '../index.js';

const SAMPLE_OUTPUT: ReviewOutput = {
  verdict: 'approve',
  summary: 'All checks passed.',
  merge_gate: { passed: true, blockers_count: 0, high_count: 0, reason: 'Clean' },
  findings: [],
  next_steps: []
};

const SAMPLE_DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,1 +1,2 @@
 export const a = 1;
+export const b = 2;`;

test('PR attribution footer is included with token savings by default and completely hidden when attribution.enabled = false', () => {
  const withFooter = mapFindingsToGitHubPr(SAMPLE_OUTPUT, SAMPLE_DIFF, {
    tokenMetrics: {
      analyzedFiles: 14,
      rawDiffTokens: 10_000,
      astSlicedTokens: 3_800
    }
  });
  assert.ok(withFooter.summaryBody.includes('Reviewed by [CodePulse]'));
  assert.ok(withFooter.summaryBody.includes('Analyzed 14 affected file(s) via AST Graph (~62% fewer tokens than full-diff dump)'));

  const withoutFooter = mapFindingsToGitHubPr(SAMPLE_OUTPUT, SAMPLE_DIFF, {
    attribution: { enabled: false },
    tokenMetrics: { analyzedFiles: 14, tokenSavingsPercent: 62 }
  });
  assert.ok(!withoutFooter.summaryBody.includes('Reviewed by [CodePulse]'));
  assert.ok(!withoutFooter.summaryBody.includes('fewer tokens than full-diff dump'));
});
