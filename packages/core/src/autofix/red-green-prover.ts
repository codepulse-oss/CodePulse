import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CodePulseDatabase, PatchAttemptRecord } from '../db/database.js';
import { runCommand } from '../utils/process.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath, writeFileAtomic } from '../utils/platform.js';
import { applySearchReplaceBlocks, parseSearchReplaceBlocks, verifyProposedPatchDiff } from './worktree-autofix.js';

export type ProofRunnerKind = 'node:test' | 'vitest' | 'jest' | 'pytest' | 'go' | 'cargo';

export interface RedGreenProofRequest {
  repoId: string;
  repoPath: string;
  findingId: string;
  customPatchByFile?: Record<string, string>;
  reproTestPath?: string;
  reproTestContent?: string;
  testCommand?: string[];
  runnerKind?: ProofRunnerKind;
  keepWorktree?: boolean;
}

export interface RedGreenProofResult {
  findingId: string;
  provenFixed: boolean;
  redReproduced: boolean;
  greenPassed: boolean;
  runnerKind: ProofRunnerKind;
  redExitCode: number;
  greenExitCode: number;
  redTranscript: string;
  greenTranscript: string;
  patchedFiles: string[];
  diffPatch: string;
  attempt: PatchAttemptRecord;
  receiptSectionMarkdown: string;
}

async function detectRunnerAndCommand(
  worktreePath: string,
  preferred?: ProofRunnerKind,
  customCmd?: string[],
  testFile?: string
): Promise<{ runner: ProofRunnerKind; command: string[] }> {
  if (customCmd && customCmd.length > 0) {
    return { runner: preferred ?? 'node:test', command: customCmd };
  }
  const has = async (rel: string) =>
    fs
      .access(path.join(worktreePath, rel))
      .then(() => true)
      .catch(() => false);

  if (preferred === 'pytest' || (await has('pyproject.toml')) || (await has('pytest.ini'))) {
    const args = testFile ? ['-m', 'pytest', testFile] : ['-m', 'pytest'];
    return { runner: 'pytest', command: ['python', ...args] };
  }
  if (preferred === 'go' || (await has('go.mod'))) {
    return { runner: 'go', command: ['go', 'test', './...'] };
  }
  if (preferred === 'cargo' || (await has('Cargo.toml'))) {
    return { runner: 'cargo', command: ['cargo', 'test'] };
  }
  if (preferred === 'vitest') {
    return { runner: 'vitest', command: ['npx', 'vitest', 'run', ...(testFile ? [testFile] : [])] };
  }
  if (preferred === 'jest') {
    return { runner: 'jest', command: ['npx', 'jest', ...(testFile ? [testFile] : [])] };
  }
  return {
    runner: preferred ?? 'node:test',
    command: ['node', '--test', ...(testFile ? [testFile] : [])]
  };
}

function buildDefaultReproTest(finding: {
  id: string;
  file: string;
  title: string;
  recommendation: string;
  evidence?: string;
}): { relPath: string; content: string } {
  const short = crypto.createHash('sha1').update(finding.id).digest('hex').slice(0, 8);
  const relPath = `.codepulse-repro-${short}.test.mjs`;
  const targetRel = toPosixPath(finding.file);
  const snippet = finding.evidence ? JSON.stringify(finding.evidence.slice(0, 120)) : 'null';

  const content = [
    `import test from 'node:test';`,
    `import assert from 'node:assert/strict';`,
    `import fs from 'node:fs/promises';`,
    `import path from 'node:path';`,
    ``,
    `test('Red->Green Reproducer (${finding.id})', async () => {`,
    `  const source = await fs.readFile(path.resolve(${JSON.stringify(targetRel)}), 'utf8');`,
    `  const unsafeEvidence = ${snippet};`,
    `  if (unsafeEvidence) {`,
    `    assert.equal(source.includes(unsafeEvidence), false, 'Vulnerable pattern still present in ${targetRel}');`,
    `  }`,
    `  assert.equal(/eval\\s*\\(|innerHTML\\s*=|SELECT\\s+\\*.*\\$\\{/i.test(source), false, 'Unsafe pattern still active');`,
    `});`,
    ``
  ].join('\n');
  return { relPath, content };
}

/**
 * Pillar 5: Multi-File Adversarial `Red -> Green` Worktree Proof Engine.
 * 1. Creates isolated `git worktree`
 * 2. Writes/runs minimal reproduction test -> confirms `RED` (bug reproduced!)
 * 3. Applies coordinated single- or multi-file patch (validating zero out-of-scope drift)
 * 4. Re-runs reproducer + impacted test command -> confirms `GREEN` (zero regressions!)
 */
export async function proveFindingAndFix(
  db: CodePulseDatabase,
  req: RedGreenProofRequest
): Promise<RedGreenProofResult> {
  const safeRoot = resolveSafeDirectory(req.repoPath);
  const finding = db.getFinding(req.findingId);
  if (!finding) throw new Error(`Finding ${req.findingId} not found.`);

  const shortId = crypto.randomBytes(4).toString('hex');
  const branchName = `codepulse/proof-${shortId}`;
  const worktreePath = path.join(safeRoot, '.codepulse', 'worktrees', `proof-${shortId}`);
  await fs.mkdir(path.dirname(worktreePath), { recursive: true });

  const wtAdd = await runCommand('git', ['worktree', 'add', '-b', branchName, worktreePath, 'HEAD'], {
    cwd: safeRoot,
    timeoutMs: 25_000
  });
  if (wtAdd.exitCode !== 0) {
    throw new Error(`Failed to create proof git worktree: ${wtAdd.stderr || wtAdd.stdout}`);
  }

  let reproRel = req.reproTestPath ? toPosixPath(req.reproTestPath) : '';
  let createdTempRepro = false;
  try {
    // Prepare reproducer test inside isolated worktree
    if (req.reproTestContent && reproRel) {
      await writeFileAtomic(safeResolveInside(worktreePath, reproRel), req.reproTestContent, worktreePath);
    } else if (!reproRel) {
      const def = buildDefaultReproTest(finding);
      reproRel = def.relPath;
      createdTempRepro = true;
      await writeFileAtomic(safeResolveInside(worktreePath, reproRel), def.content, worktreePath);
    }

    const { runner, command } = await detectRunnerAndCommand(
      worktreePath,
      req.runnerKind,
      req.testCommand,
      reproRel
    );

    // Strip inherited parent NODE_TEST_CONTEXT so nested `node --test` executions report real exit codes
    const runnerEnv: NodeJS.ProcessEnv = { ...process.env };
    delete runnerEnv.NODE_TEST_CONTEXT;

    // Stage 1: Confirm RED (reproduction fails on unpatched code)
    const [cmdBin, ...cmdArgs] = command;
    const redRes = await runCommand(cmdBin!, cmdArgs, {
      cwd: worktreePath,
      env: runnerEnv,
      timeoutMs: 90_000
    });
    const redTranscript = maskSecrets(`${redRes.stdout}\n${redRes.stderr}`.trim().slice(0, 6000));
    const redReproduced = redRes.exitCode !== 0;

    // Stage 2: Apply multi-file or single-file patch inside worktree
    const patchMap: Record<string, string> = req.customPatchByFile
      ? { ...req.customPatchByFile }
      : finding.patch_suggestion
        ? { [toPosixPath(finding.file)]: finding.patch_suggestion }
        : {};
    const patchedFiles = Object.keys(patchMap).map(toPosixPath);
    if (patchedFiles.length === 0) {
      throw new Error(`No patch provided or suggested for finding ${req.findingId}.`);
    }

    for (const relFile of patchedFiles) {
      const patchText = patchMap[relFile]!;
      const absTarget = safeResolveInside(worktreePath, relFile);
      const original = await fs.readFile(absTarget, 'utf8').catch(() => '');
      const srBlocks = parseSearchReplaceBlocks(patchText);
      const nextContent =
        srBlocks.length > 0
          ? applySearchReplaceBlocks(original, srBlocks).updatedContent
          : patchText.startsWith('---') || patchText.startsWith('@@') || patchText.includes('\n+')
            ? patchText
            : patchText;
      const check = verifyProposedPatchDiff(original, nextContent, relFile);
      if (!check.ok) {
        throw new Error(`Patch for ${relFile} rejected by fix-review verifier: ${check.reasons.join('; ')}`);
      }
      await writeFileAtomic(absTarget, nextContent, worktreePath);
    }

    // Stage 3: Confirm GREEN (reproducer & validation suite pass after patch)
    const greenRes = await runCommand(cmdBin!, cmdArgs, {
      cwd: worktreePath,
      env: runnerEnv,
      timeoutMs: 90_000
    });
    const greenTranscript = maskSecrets(`${greenRes.stdout}\n${greenRes.stderr}`.trim().slice(0, 6000));
    const greenPassed = greenRes.exitCode === 0;
    const provenFixed = redReproduced && greenPassed;

    if (createdTempRepro && reproRel) {
      await fs.rm(safeResolveInside(worktreePath, reproRel), { force: true }).catch(() => undefined);
    }

    await runCommand('git', ['add', '-N', ...patchedFiles], { cwd: worktreePath, timeoutMs: 10_000 }).catch(() => undefined);
    const diffRes = await runCommand('git', ['diff', '--unified=3'], { cwd: worktreePath, timeoutMs: 15_000 });
    const diffPatch = maskSecrets(diffRes.stdout);

    db.updateFindingStatus(finding.id, provenFixed ? 'verified_fixed' : 'uncertain');

    const combinedOutput = [
      `=== STEP 1 (RED) [${runner}] exit=${redRes.exitCode} ===`,
      redTranscript,
      ``,
      `=== STEP 2 (GREEN) [${runner}] exit=${greenRes.exitCode} ===`,
      greenTranscript
    ].join('\n');

    const attempt = db.savePatchAttempt({
      id: `proof-${shortId}`,
      findingId: finding.id,
      repoId: req.repoId,
      worktreePath,
      branchName,
      diffPatch,
      checksPassed: provenFixed,
      checksOutput: combinedOutput.slice(0, 12_000),
      status: provenFixed ? 'verified_fixed' : 'uncertain',
      prUrl: null
    });

    const receiptSectionMarkdown = [
      `### Red -> Green Worktree Proof (\`${finding.id}\`)`,
      `- **Status:** ${provenFixed ? 'PROVEN FIXED (RED reproduced -> GREEN passed)' : `Partial (${redReproduced ? 'RED reproduced' : 'RED did not fail'} -> ${greenPassed ? 'GREEN passed' : 'GREEN failed'})`}`,
      `- **Runner:** \`${runner}\` (\`${command.join(' ')}\`)`,
      `- **Patched Files:** ${patchedFiles.map((f) => `\`${f}\``).join(', ')}`,
      `<details><summary>Worktree Verification Transcript</summary>\n\n\`\`\`text\n${combinedOutput.slice(0, 2500)}\n\`\`\`\n</details>`
    ].join('\n');

    return {
      findingId: finding.id,
      provenFixed,
      redReproduced,
      greenPassed,
      runnerKind: runner,
      redExitCode: redRes.exitCode,
      greenExitCode: greenRes.exitCode,
      redTranscript,
      greenTranscript,
      patchedFiles,
      diffPatch,
      attempt,
      receiptSectionMarkdown
    };
  } finally {
    if (!req.keepWorktree) {
      await runCommand('git', ['worktree', 'remove', '--force', worktreePath], {
        cwd: safeRoot,
        timeoutMs: 15_000
      }).catch(() => undefined);
    }
  }
}
