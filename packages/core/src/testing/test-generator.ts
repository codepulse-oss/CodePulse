import fs from 'node:fs/promises';
import path from 'node:path';
import type { ByokAiClient } from '../ai/provider.js';
import type { AstNodeRecord, ReviewFinding } from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath, writeFileAtomic } from '../utils/platform.js';

export type TestFrameworkKind = 'vitest' | 'jest' | 'node-test' | 'pytest' | 'go-test';

export interface GenerateUnitTestOptions {
  repoPath: string;
  targetFile: string;
  finding?: ReviewFinding;
  astNodes?: AstNodeRecord[];
  aiClient?: ByokAiClient;
  writeToDisk?: boolean;
  framework?: TestFrameworkKind;
}

export interface GeneratedUnitTestResult {
  framework: TestFrameworkKind;
  suggestedTestPath: string;
  testCode: string;
  writtenPath?: string;
  usedAi: boolean;
}

export async function detectTestFramework(repoPath: string, targetFile: string): Promise<TestFrameworkKind> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const ext = path.extname(targetFile).toLowerCase();
  if (ext === '.py') return 'pytest';
  if (ext === '.go') return 'go-test';

  try {
    const pkgPath = safeResolveInside(safeRoot, 'package.json');
    const pkgRaw = await fs.readFile(pkgPath, 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (deps.vitest || pkg.scripts?.test?.includes('vitest')) return 'vitest';
    if (deps.jest || pkg.scripts?.test?.includes('jest')) return 'jest';
  } catch {
    // default cleanly
  }
  return 'node-test';
}

function buildSuggestedTestPath(targetFile: string, framework: TestFrameworkKind): string {
  const posix = toPosixPath(targetFile);
  const dir = path.posix.dirname(posix);
  const ext = path.posix.extname(posix);
  const base = path.posix.basename(posix, ext);

  if (framework === 'pytest') {
    return dir === '.' ? `tests/test_${base}.py` : `${dir}/tests/test_${base}.py`;
  }
  if (framework === 'go-test') {
    return dir === '.' ? `${base}_test.go` : `${dir}/${base}_test.go`;
  }
  const testExt = ext === '.tsx' || ext === '.ts' ? '.ts' : '.js';
  return dir === '.' ? `__tests__/${base}.test${testExt}` : `${dir}/__tests__/${base}.test${testExt}`;
}

function buildDeterministicTestScaffold(
  targetFile: string,
  framework: TestFrameworkKind,
  symbols: string[],
  finding?: ReviewFinding
): string {
  const posix = toPosixPath(targetFile);
  const base = path.posix.basename(posix, path.posix.extname(posix));
  const primarySym = finding?.symbol || symbols[0] || base;
  const focusNote = finding ? `Regression guard for ${finding.rule_id || finding.category}: ${finding.title}` : `Unit tests for ${base}`;

  if (framework === 'pytest') {
    return [
      `# ${focusNote}`,
      `import pytest`,
      ``,
      `def test_${primarySym.replace(/[^a-zA-Z0-9_]/g, '_')}_boundary_cases():`,
      `    # TODO: wire exact fixture inputs for ${posix}`,
      `    assert True  # replace with behavior & negative-input assertion`,
      ``
    ].join('\n');
  }

  if (framework === 'go-test') {
    const pkgDir = path.posix.basename(path.posix.dirname(posix));
    const pkgName = pkgDir && pkgDir !== '.' ? pkgDir.replace(/[^a-zA-Z0-9_]/g, '') : 'main';
    return [
      `package ${pkgName}`,
      ``,
      `import "testing"`,
      ``,
      `// ${focusNote}`,
      `func Test${primarySym.replace(/[^a-zA-Z0-9]/g, '')}Boundary(t *testing.T) {`,
      `\t// Arrange valid & adversarial inputs`,
      `\t// Assert invariant`,
      `}`,
      ``
    ].join('\n');
  }

  const importHeader =
    framework === 'vitest'
      ? `import { describe, it, expect } from 'vitest';`
      : framework === 'jest'
        ? `// Jest globals: describe, it, expect`
        : `import test from 'node:test';\nimport assert from 'node:assert/strict';`;

  const relImport = `../${path.posix.basename(posix).replace(/\.tsx?$/i, '.js')}`;
  const assertCall =
    framework === 'node-test'
      ? `  assert.ok(targetModule, '${focusNote.replace(/'/g, "\\'")}');`
      : `  expect(targetModule).toBeDefined();`;

  if (framework === 'node-test') {
    return [
      importHeader,
      `import * as targetModule from '${relImport}';`,
      ``,
      `// ${focusNote}`,
      `test('${base}: ${primarySym} handles happy path & invalid input', async () => {`,
      assertCall,
      `  // Verify symbol behavior & boundary failure handling`,
      `});`,
      ``
    ].join('\n');
  }

  return [
    importHeader,
    `import * as targetModule from '${relImport}';`,
    ``,
    `// ${focusNote}`,
    `describe('${base}', () => {`,
    `  it('handles happy path and adversarial inputs for ${primarySym}', async () => {`,
    `  ${assertCall}`,
    `  });`,
    `});`,
    ``
  ].join('\n');
}

/**
 * Generate a runnable unit test file (AI-assisted when BYOK is configured, deterministic AST fallback otherwise).
 */
export async function generateUnitTestsForTarget(
  options: GenerateUnitTestOptions
): Promise<GeneratedUnitTestResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const relTarget = toPosixPath(options.targetFile);
  const absTarget = safeResolveInside(safeRoot, relTarget);
  const framework = options.framework ?? (await detectTestFramework(safeRoot, relTarget));
  const suggestedTestPath = buildSuggestedTestPath(relTarget, framework);

  const sourceCode = await fs.readFile(absTarget, 'utf8').catch(() => '');
  let fileSymbols = (options.astNodes ?? [])
    .filter((n) => n.file === relTarget && (n.kind === 'function' || n.kind === 'method' || n.kind === 'class'))
    .map((n) => n.name);
  if (fileSymbols.length === 0 && sourceCode) {
    fileSymbols = Array.from(
      sourceCode.matchAll(/(?:export\s+(?:async\s+)?function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)/g)
    ).map((m) => m[1]!);
  }

  let testCode = buildDeterministicTestScaffold(relTarget, framework, fileSymbols, options.finding);
  let usedAi = false;

  if (options.aiClient?.isConfigured() && sourceCode.trim()) {
    try {
      const prompt = [
        `Target file: ${relTarget}`,
        `Framework: ${framework}`,
        `Suggested output file: ${suggestedTestPath}`,
        fileSymbols.length > 0 ? `AST symbols: ${fileSymbols.join(', ')}` : '',
        options.finding
          ? `Regression finding to lock down: [${options.finding.severity}] ${options.finding.title}\nRecommendation: ${options.finding.recommendation}`
          : '',
        `\nSOURCE:\n${maskSecrets(sourceCode.slice(0, 8000))}`
      ]
        .filter(Boolean)
        .join('\n');

      const res = await options.aiClient.complete({
        systemPrompt: `You are a Principal Test Engineer. Write a clean, runnable unit test file using ${framework}.
Include happy-path assertions, null/edge-case tests, and regression tests for any cited bug/security finding.
Return ONLY valid raw code (no markdown fences).`,
        userPrompt: prompt,
        temperature: 0.15
      });
      const cleaned = res.text.trim().replace(/^```[a-zA-Z]*\s*/i, '').replace(/```\s*$/i, '').trim();
      if (cleaned.length > 40) {
        testCode = maskSecrets(cleaned) + '\n';
        usedAi = true;
      }
    } catch {
      // Keep deterministic AST scaffold on AI fallback
    }
  }

  let writtenPath: string | undefined;
  if (options.writeToDisk) {
    const absOut = safeResolveInside(safeRoot, suggestedTestPath);
    await writeFileAtomic(absOut, testCode, safeRoot);
    writtenPath = suggestedTestPath;
  }

  return {
    framework,
    suggestedTestPath,
    testCode,
    ...(writtenPath ? { writtenPath } : {}),
    usedAi
  };
}
