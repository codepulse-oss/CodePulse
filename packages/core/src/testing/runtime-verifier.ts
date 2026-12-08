import spawn from 'cross-spawn';
import { runLiveRuntimeAccessibilityAndSeoAudit, type LiveAccessibilityResult } from '../audit/live-accessibility.js';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory } from '../utils/platform.js';
import { buildChildSafeEnv, killProcessTree } from '../utils/process.js';
import { runDiffAwareSelectiveRetest, type SelectiveRetestResult } from './selective-retest.js';

export interface RuntimeVerificationOptions {
  repoPath: string;
  nodes: AstNodeRecord[];
  edges: AstEdgeRecord[];
  targetUrl?: string;
  serverCommand?: [string, ...string[]];
  waitForReadyMs?: number;
  changedFiles?: string[];
  passiveDast?: boolean;
  airGapMode?: boolean;
}

export interface RuntimeVerificationResult {
  passed: boolean;
  serverStarted: boolean;
  targetUrl?: string;
  selectiveRetest: SelectiveRetestResult;
  liveAudit?: LiveAccessibilityResult;
  serverLogs: string;
  durationMs: number;
  summary: string;
}

async function waitForHttpReady(url: string, maxWaitMs: number): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(2000) });
      if (r.status < 600) return true;
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

/**
 * Ephemeral Runtime Verification Loop:
 * 1) Optionally launches a local app server cleanly with arg array (`shell: false`),
 * 2) runs Live Accessibility + Passive DAST probe against `targetUrl`,
 * 3) executes Diff-Aware Selective Retest, and
 * 4) guarantees clean teardown of the child server in `finally`.
 */
export async function verifyRuntimeAndTests(options: RuntimeVerificationOptions): Promise<RuntimeVerificationResult> {
  const t0 = Date.now();
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const logs: string[] = [];
  let serverStarted = false;
  let liveAudit: LiveAccessibilityResult | undefined;

  let child: ReturnType<typeof spawn> | null = null;
  try {
    if (options.serverCommand && options.serverCommand[0]) {
      const [bin, ...args] = options.serverCommand;
      child = spawn(bin, args, {
        cwd: safeRoot,
        env: buildChildSafeEnv(process.env),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      serverStarted = Boolean(child.pid);
      child.on('error', (err) => {
        serverStarted = false;
        if (logs.length < 40) logs.push(`Server spawn error: ${maskSecrets(err.message)}`);
      });
      child.stdout?.on('data', (d: Buffer) => {
        if (logs.length < 40) logs.push(maskSecrets(d.toString('utf8')));
      });
      child.stderr?.on('data', (d: Buffer) => {
        if (logs.length < 40) logs.push(maskSecrets(d.toString('utf8')));
      });
      if (options.targetUrl) {
        await waitForHttpReady(options.targetUrl, options.waitForReadyMs ?? 10_000);
      }
    }

    if (options.targetUrl) {
      liveAudit = await runLiveRuntimeAccessibilityAndSeoAudit({
        url: options.targetUrl,
        passiveDast: options.passiveDast !== false,
        airGapMode: options.airGapMode,
        timeoutMs: 12_000
      });
    }

    const selectiveRetest = await runDiffAwareSelectiveRetest({
      repoPath: safeRoot,
      nodes: options.nodes,
      edges: options.edges,
      changedFiles: options.changedFiles,
      execute: true
    });

    const criticalLive = liveAudit?.findings.filter((f) => f.severity === 'critical').length ?? 0;
    const passed = (!selectiveRetest.executed || selectiveRetest.passed) && criticalLive === 0;
    const durationMs = Date.now() - t0;

    return {
      passed,
      serverStarted,
      targetUrl: options.targetUrl,
      selectiveRetest,
      ...(liveAudit ? { liveAudit } : {}),
      serverLogs: logs.join('').slice(0, 6000),
      durationMs,
      summary: `Runtime loop ${passed ? 'PASSED' : 'ATTENTION REQUIRED'} in ${durationMs}ms (Tests: ${selectiveRetest.affectedTests.length} affected / ${selectiveRetest.executed ? (selectiveRetest.passed ? 'passed' : 'failed') : 'skipped'}; Live Criticals: ${criticalLive}).`
    };
  } finally {
    if (child?.pid) {
      await killProcessTree(child.pid);
    }
  }
}
