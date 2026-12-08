import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_CODEPULSE_REPO_CONFIG,
  createEmptyBaseline,
  loadTeamBaseline,
  resolveSafeDirectory,
  safeResolveInside,
  saveTeamBaseline
} from '@codepulse-oss/core';
import { installGitHooks } from './hooks.js';

export interface InitOptions {
  repoPath: string;
  withWorkflow?: boolean;
  withHooks?: boolean;
  prBot?: boolean;
  force?: boolean;
  aiProvider?: string;
}

export interface InitResult {
  repoPath: string;
  detectedStacks: string[];
  createdFiles: string[];
  skippedFiles: string[];
  hooksInstalled: string[];
}

export async function detectRepositoryStack(repoPath: string): Promise<string[]> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const stacks: string[] = [];
  const has = async (rel: string) => {
    try {
      await fs.access(safeResolveInside(safeRoot, rel));
      return true;
    } catch {
      return false;
    }
  };

  if (await has('package.json')) {
    stacks.push('nodejs');
    try {
      const pkg = await fs.readFile(safeResolveInside(safeRoot, 'package.json'), 'utf8');
      if (pkg.includes('"next"')) stacks.push('nextjs');
      if (pkg.includes('"react"')) stacks.push('react');
      if (pkg.includes('"typescript"') || (await has('tsconfig.json'))) stacks.push('typescript');
    } catch {
      // ignore
    }
  }
  if ((await has('pyproject.toml')) || (await has('requirements.txt'))) stacks.push('python');
  if (await has('go.mod')) stacks.push('go');
  if (await has('Cargo.toml')) stacks.push('rust');
  if (await has('composer.json')) stacks.push('php');
  if ((await has('pubspec.yaml')) || (await has('Package.swift')) || (await has('build.gradle.kts'))) {
    stacks.push('mobile');
  }

  return stacks.length > 0 ? Array.from(new Set(stacks)) : ['generic'];
}

function buildWorkflowYaml(provider: string): string {
  const secretKey =
    provider === 'openai'
      ? 'OPENAI_API_KEY'
      : provider === 'anthropic'
        ? 'ANTHROPIC_API_KEY'
        : provider === 'openrouter'
          ? 'OPENROUTER_API_KEY'
          : 'GEMINI_API_KEY';

  return `name: CodePulse Security, Audit & SARIF Gate

on:
  pull_request:
    types: [opened, synchronize, reopened]
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write
  checks: write
  security-events: write

jobs:
  codepulse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - shell: bash
        run: |
          if [ "\${{ github.event_name }}" = "pull_request" ]; then
            npx -y @codepulse-oss/cli@latest review --from "origin/\${{ github.base_ref || 'main' }}" --to HEAD --mode debate --format sarif --out codepulse.sarif --wait
          else
            npx -y @codepulse-oss/cli@latest review --repo . --mode debate --format sarif --out codepulse.sarif --wait
          fi
        env:
          CODEPULSE_AI_PROVIDER: ${provider}
          ${secretKey}: \${{ secrets.${secretKey} }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
      - name: Upload SARIF to GitHub Code Scanning
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: codepulse.sarif
          category: codepulse-security
`;
}

function buildPrBotWorkflowYaml(provider: string): string {
  const secretKey =
    provider === 'openai'
      ? 'OPENAI_API_KEY'
      : provider === 'anthropic'
        ? 'ANTHROPIC_API_KEY'
        : provider === 'openrouter'
          ? 'OPENROUTER_API_KEY'
          : 'GEMINI_API_KEY';

  return `name: CodePulse PR Review Bot

on:
  pull_request:
    types: [opened, synchronize, reopened]
  issue_comment:
    types: [created]

permissions:
  contents: read
  pull-requests: write
  issues: write
  checks: write

jobs:
  pr-review:
    if: github.event_name == 'pull_request' || (github.event.issue.pull_request && startsWith(github.event.comment.body, '/codepulse') && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association))
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Run CodePulse PR Review (Posts as github-actions[bot])
        run: |
          PR_NUM="\${{ github.event.pull_request.number || github.event.issue.number }}"
          npx -y @codepulse-oss/cli@3 review "https://github.com/\${{ github.repository }}/pull/\${PR_NUM}" --mode debate --post-pr --wait
        env:
          CODEPULSE_AI_PROVIDER: \${{ secrets.${secretKey} != '' && '${provider}' || 'pollinations-free' }}
          ${secretKey}: \${{ secrets.${secretKey} }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}

export async function runCodePulseInit(options: InitOptions): Promise<InitResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const detectedStacks = await detectRepositoryStack(safeRoot);
  const createdFiles: string[] = [];
  const skippedFiles: string[] = [];

  // 1. Write tailored .codepulse.yml
  const cfgPath = safeResolveInside(safeRoot, '.codepulse.yml');
  const writeCfg = async () => {
    const yamlContent = [
      '# CodePulse Repository Configuration (https://github.com/codepulse-oss/CodePulse)',
      `# Auto-detected stack: ${detectedStacks.join(', ')}`,
      'privacy_firewall: true',
      '',
      'pr_review:',
      '  inlineLimit: 25',
      '  incremental: true',
      '',
      'attribution:',
      `  enabled: ${DEFAULT_CODEPULSE_REPO_CONFIG.attribution.enabled}`,
      `  show_token_savings: ${DEFAULT_CODEPULSE_REPO_CONFIG.attribution.showTokenSavings}`,
      `  repo_url: "${DEFAULT_CODEPULSE_REPO_CONFIG.attribution.repoUrl}"`,
      ''
    ].join('\n');
    await fs.writeFile(cfgPath, yamlContent, 'utf8');
  };

  try {
    await fs.access(cfgPath);
    if (options.force) {
      await writeCfg();
      createdFiles.push('.codepulse.yml');
    } else {
      skippedFiles.push('.codepulse.yml');
    }
  } catch {
    await writeCfg();
    createdFiles.push('.codepulse.yml');
  }

  // 2. Initialize signed .codepulse/baseline.json
  const existingBaseline = await loadTeamBaseline(safeRoot);
  if (!existingBaseline || options.force) {
    const empty = existingBaseline ?? createEmptyBaseline();
    await saveTeamBaseline(safeRoot, empty.entries);
    createdFiles.push('.codepulse/baseline.json');
  } else {
    skippedFiles.push('.codepulse/baseline.json');
  }

  // 3. Scaffold .github/workflows/codepulse.yml or .github/workflows/codepulse-pr.yml (--pr-bot)
  if (options.prBot) {
    const prWfRel = path.join('.github', 'workflows', 'codepulse-pr.yml');
    const prWfPath = safeResolveInside(safeRoot, prWfRel);
    await fs.mkdir(path.dirname(prWfPath), { recursive: true });
    const prContent = buildPrBotWorkflowYaml(options.aiProvider ?? 'gemini');
    try {
      await fs.access(prWfPath);
      if (options.force) {
        await fs.writeFile(prWfPath, prContent, 'utf8');
        createdFiles.push('.github/workflows/codepulse-pr.yml');
      } else {
        skippedFiles.push('.github/workflows/codepulse-pr.yml');
      }
    } catch {
      await fs.writeFile(prWfPath, prContent, 'utf8');
      createdFiles.push('.github/workflows/codepulse-pr.yml');
    }
  } else if (options.withWorkflow !== false) {
    const wfRel = path.join('.github', 'workflows', 'codepulse.yml');
    const wfPath = safeResolveInside(safeRoot, wfRel);
    await fs.mkdir(path.dirname(wfPath), { recursive: true });
    const content = buildWorkflowYaml(options.aiProvider ?? 'gemini');
    try {
      await fs.access(wfPath);
      if (options.force) {
        await fs.writeFile(wfPath, content, 'utf8');
        createdFiles.push('.github/workflows/codepulse.yml');
      } else {
        skippedFiles.push('.github/workflows/codepulse.yml');
      }
    } catch {
      await fs.writeFile(wfPath, content, 'utf8');
      createdFiles.push('.github/workflows/codepulse.yml');
    }
  }

  // 4. Install 0-token pre-commit git hook if inside git repo
  let hooksInstalled: string[] = [];
  if (options.withHooks !== false) {
    hooksInstalled = await installGitHooks(safeRoot, 'pre-commit');
  }

  return {
    repoPath: safeRoot,
    detectedStacks,
    createdFiles,
    skippedFiles,
    hooksInstalled
  };
}
