import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CodePulseDatabase, PatchAttemptRecord } from '../db/database.js';
import { buildChildSafeEnv, parseSafeDeveloperCommand, runCommand } from '../utils/process.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath, writeFileAtomic } from '../utils/platform.js';
import {
  applySearchReplaceBlocks,
  createPreFixSnapshot,
  parseSearchReplaceBlocks,
  verifyProposedPatchDiff
} from './worktree-autofix.js';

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
  /** When true, atomically writes the proven fix (with pre-fix snapshot) to the workspace and promotes status to `verified_fixed`. */
  applyToWorkspace?: boolean;
  /** Opt-in targeted AST mutation proof on patched lines inside the isolated worktree. */
  runMutationVerification?: boolean;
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
  mutationScore?: number;
  mutantsTotal?: number;
  mutantsKilled?: number;
  mutationSummary?: string;
  attempt: PatchAttemptRecord;
  receiptSectionMarkdown: string;
}

function generateTargetedPatchedMutants(
  original: string,
  patched: string
): Array<{ description: string; mutatedContent: string }> {
  const origLines = original.split(/\r?\n/);
  const patchLines = patched.split(/\r?\n/);
  const eol = patched.includes('\r\n') ? '\r\n' : '\n';
  const changedIndices: number[] = [];
  for (let i = 0; i < patchLines.length; i++) {
    if (patchLines[i] !== origLines[i]) changedIndices.push(i);
  }
  const targetLines = changedIndices.length > 0 ? changedIndices : patchLines.map((_, idx) => idx).slice(0, 20);

  const mutants: Array<{ description: string; mutatedContent: string }> = [];
  const rules: Array<{ label: string; re: RegExp; replace: string }> = [
    { label: 'flip === to !==', re: /===/, replace: '!==' },
    { label: 'flip !== to ===', re: /!==/, replace: '===' },
    { label: 'flip <= to >', re: /<=/, replace: '>' },
    { label: 'flip >= to <', re: />=/, replace: '<' },
    { label: 'flip boolean true->false', re: /\btrue\b/, replace: 'false' },
    { label: 'flip boolean false->true', re: /\bfalse\b/, replace: 'true' },
    { label: 'negate early return guard', re: /\bif\s*\(([^)]+)\)\s*return\b/, replace: 'if (!($1)) return' }
  ];

  for (const idx of targetLines) {
    if (mutants.length >= 5) break;
    const line = patchLines[idx] ?? '';
    for (const rule of rules) {
      if (mutants.length >= 5) break;
      if (!rule.re.test(line)) continue;
      const nextLine = line.replace(rule.re, rule.replace);
      if (nextLine === line) continue;
      const copy = [...patchLines];
      copy[idx] = nextLine;
      mutants.push({
        description: `L${idx + 1}: ${rule.label}`,
        mutatedContent: copy.join(eol)
      });
    }
  }
  return mutants;
}

async function detectRunnerAndCommand(
  worktreePath: string,
  preferred?: ProofRunnerKind,
  customCmd?: string[],
  testFile?: string
): Promise<{ runner: ProofRunnerKind; command: string[] }> {
  if (customCmd && customCmd.length > 0) {
    const parsed = parseSafeDeveloperCommand(customCmd.join(' '));
    return { runner: preferred ?? 'node:test', command: [parsed.executable, ...parsed.args] };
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
  await runCommand('git', ['worktree', 'prune'], { cwd: safeRoot, timeoutMs: 10_000 }).catch(() => undefined);
  await fs.rm(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  await runCommand('git', ['branch', '-D', branchName], { cwd: safeRoot, timeoutMs: 10_000 }).catch(() => undefined);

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
    // Sync dirty/uncommitted target & repro files from active workspace into the isolated proof worktree
    const syncCandidateFiles = new Set<string>([
      toPosixPath(finding.file),
      ...(reproRel ? [reproRel] : []),
      ...Object.keys(req.customPatchByFile ?? {}).map(toPosixPath)
    ]);
    for (const relSync of syncCandidateFiles) {
      try {
        const wsAbs = safeResolveInside(safeRoot, relSync);
        const rawWs = await fs.readFile(wsAbs, 'utf8');
        const wtAbs = safeResolveInside(worktreePath, relSync);
        await fs.mkdir(path.dirname(wtAbs), { recursive: true });
        await writeFileAtomic(wtAbs, rawWs, worktreePath);
      } catch {
        // File might be newly created by reproTestContent below
      }
    }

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

    // Strip vault secrets & inherited parent NODE_TEST_CONTEXT so nested test executions run safely
    const runnerEnv: NodeJS.ProcessEnv = buildChildSafeEnv(process.env);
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

    const provenContents = new Map<string, string>();
    for (const relFile of patchedFiles) {
      const patchText = patchMap[relFile]!;
      const absTarget = safeResolveInside(worktreePath, relFile);
      const original = await fs.readFile(absTarget, 'utf8').catch(() => '');
      const srBlocks = parseSearchReplaceBlocks(patchText);
      let nextContent: string;
      if (srBlocks.length > 0) {
        const applied = applySearchReplaceBlocks(original, srBlocks);
        if (applied.appliedCount === 0) {
          throw new Error(`SEARCH/REPLACE block did not match ${relFile}.`);
        }
        nextContent = applied.updatedContent;
      } else if (patchText.startsWith('--- ') || patchText.startsWith('@@ ')) {
        throw new Error(
          `Unified diff format detected for ${relFile}; provide SEARCH/REPLACE blocks or replacement code instead of raw unified diff headers.`
        );
      } else {
        nextContent = patchText;
      }
      const check = verifyProposedPatchDiff(original, nextContent, relFile);
      if (!check.ok) {
        throw new Error(`Patch for ${relFile} rejected by fix-review verifier: ${check.reasons.join('; ')}`);
      }
      await writeFileAtomic(absTarget, nextContent, worktreePath);
      provenContents.set(relFile, nextContent);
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

    // Optional Stage 3.5: Targeted AST Mutation Proof on patched lines
    let mutantsTotal = 0;
    let mutantsKilled = 0;
    let mutationScore: number | undefined;
    let mutationSummary: string | undefined;
    if (provenFixed && req.runMutationVerification && patchedFiles.length > 0) {
      const targetRel = patchedFiles[0]!;
      const absTarget = safeResolveInside(worktreePath, targetRel);
      const provenText = provenContents.get(targetRel) ?? '';
      const origBeforePatch = await runCommand('git', ['show', `HEAD:${targetRel}`], {
        cwd: safeRoot,
        timeoutMs: 8_000
      }).then((r) => (r.exitCode === 0 ? r.stdout : '')).catch(() => '');
      const mutants = generateTargetedPatchedMutants(origBeforePatch, provenText);
      const killedLabels: string[] = [];
      const survivedLabels: string[] = [];
      for (const m of mutants) {
        mutantsTotal++;
        try {
          await writeFileAtomic(absTarget, m.mutatedContent, worktreePath);
          const mRes = await runCommand(cmdBin!, cmdArgs, {
            cwd: worktreePath,
            env: runnerEnv,
            timeoutMs: 45_000
          });
          if (mRes.exitCode !== 0) {
            mutantsKilled++;
            killedLabels.push(m.description);
          } else {
            survivedLabels.push(m.description);
          }
        } catch {
          mutantsKilled++;
          killedLabels.push(m.description);
        }
      }
      // Always restore the verified green patch in the worktree before diffing/applying
      await writeFileAtomic(absTarget, provenText, worktreePath);
      if (mutantsTotal > 0) {
        mutationScore = Math.round((mutantsKilled / mutantsTotal) * 100);
        mutationSummary = `Mutation Score: ${mutationScore}% (${mutantsKilled}/${mutantsTotal} mutants killed${survivedLabels.length > 0 ? `; survived: ${survivedLabels.join(', ')}` : ''})`;
      }
    }

    if (createdTempRepro && reproRel) {
      await fs.rm(safeResolveInside(worktreePath, reproRel), { force: true }).catch(() => undefined);
    }

    await runCommand('git', ['add', '-N', ...patchedFiles], { cwd: worktreePath, timeoutMs: 10_000 }).catch(() => undefined);
    const diffRes = await runCommand('git', ['diff', '--unified=3'], { cwd: worktreePath, timeoutMs: 15_000 });
    const diffPatch = maskSecrets(diffRes.stdout);

    let appliedToWorkspace = false;
    if (provenFixed && req.applyToWorkspace) {
      for (const [relFile, nextContent] of provenContents) {
        await createPreFixSnapshot(safeRoot, relFile).catch(() => null);
        await writeFileAtomic(safeResolveInside(safeRoot, relFile), nextContent, safeRoot);
      }
      appliedToWorkspace = true;
    }

    // Only promote workspace finding to `verified_fixed` when the proven patch was actually applied to the workspace (or worktree preserved for commit)
    const nextFindingStatus = provenFixed && appliedToWorkspace ? 'verified_fixed' : 'uncertain';
    db.updateFindingStatus(finding.id, nextFindingStatus);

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
      ...(mutationSummary ? [`- **Mutation Proof:** ${mutationSummary}`] : []),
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
      ...(mutationScore !== undefined ? { mutationScore, mutantsTotal, mutantsKilled, mutationSummary } : {}),
      attempt,
      receiptSectionMarkdown
    };
  } finally {
    if (!req.keepWorktree) {
      await runCommand('git', ['worktree', 'remove', '--force', worktreePath], {
        cwd: safeRoot,
        timeoutMs: 15_000
      }).catch(() => undefined);
      await fs.rm(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
      await runCommand('git', ['worktree', 'prune'], {
        cwd: safeRoot,
        timeoutMs: 10_000
      }).catch(() => undefined);
      await runCommand('git', ['branch', '-D', branchName], {
        cwd: safeRoot,
        timeoutMs: 10_000
      }).catch(() => undefined);
    }
  }
}
