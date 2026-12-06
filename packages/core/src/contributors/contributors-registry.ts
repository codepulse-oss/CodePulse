import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafeDirectory, safeResolveInside } from '../utils/platform.js';
import { runCommand } from '../utils/process.js';

export interface ContributorCreditEntry {
  canonicalHandle: string;
  displayName: string;
  role: 'Creator & Lead Architect' | 'Core Maintainer' | 'Contributor' | 'Automated Agent';
  firstCommitAt: string;
  lastCommitAt: string;
  commitCount: number;
  profileUrl?: string;
}

export interface OpenSourceAttribution {
  name: string;
  license: string;
  purpose: string;
  url: string;
}

export interface CreditsRegistryPayload {
  generatedAt: string;
  sortOrder: 'oldest_to_newest';
  creator: string;
  contributors: ContributorCreditEntry[];
  ecosystems: OpenSourceAttribution[];
}

export const CORE_ECOSYSTEM_ATTRIBUTIONS: OpenSourceAttribution[] = [
  { name: 'web-tree-sitter', license: 'MIT', purpose: 'Multi-language 36-grammar WASM AST indexing & call graphs', url: 'https://github.com/tree-sitter/tree-sitter' },
  { name: '@octokit/rest', license: 'MIT', purpose: 'GitHub PR reviews, Device Flow OAuth & fork/PR contributor workflow', url: 'https://github.com/octokit/rest.js' },
  { name: '@modelcontextprotocol/sdk', license: 'MIT', purpose: 'Closed-loop stdio & Streamable HTTP MCP server/client', url: 'https://github.com/modelcontextprotocol/typescript-sdk' },
  { name: 'Fastify', license: 'MIT', purpose: 'Local Cockpit HTTP + SSE backend engine', url: 'https://github.com/fastify/fastify' },
  { name: 'Electron', license: 'MIT', purpose: '100% offline cross-platform desktop application shell', url: 'https://github.com/electron/electron' },
  { name: '@pierre/diffs & Monaco & Shiki', license: 'MIT', purpose: 'Syntax-highlighted split/unified diffs & IDE code viewer', url: 'https://shiki.style' },
  { name: '@xyflow/react & Apache ECharts & Mermaid', license: 'MIT / Apache-2.0', purpose: 'Interactive dependency graphs, blast radius charts & diagrams', url: 'https://echarts.apache.org' },
  { name: '@xterm/xterm & Lucide & cmdk & TanStack Virtual', license: 'MIT / ISC', purpose: 'Interactive terminal, icons, command palette & virtualized tables', url: 'https://xtermjs.org' },
  { name: 'Playwright & axe-core', license: 'Apache-2.0 / MPL-2.0', purpose: 'Live headless browser Core Web Vitals, accessibility & E2E suites', url: 'https://playwright.dev' },
  { name: 'OSV.dev / CISA KEV / FIRST EPSS', license: 'Apache-2.0 / Public Domain', purpose: 'Zero-key live dependency vulnerability, exploit & EPSS prioritization', url: 'https://osv.dev' }
];

const KNOWN_HANDLE_ALIASES: Record<string, { handle: string; displayName: string; isCreator?: boolean }> = {
  ymorningstar: { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', isCreator: true },
  youssifabdo: { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', isCreator: true },
  'youssifabdo902@gmail.com': { handle: 'ymorningstar', displayName: 'Youssif Abdo (@ymorningstar)', isCreator: true }
};

function normalizeHandle(rawName: string, rawEmail: string): { handle: string; displayName: string; isBot: boolean; isCreator: boolean } {
  const emailLow = rawEmail.trim().toLowerCase();
  const nameLow = rawName.trim().toLowerCase();

  // Handle GitHub noreply email pattern: 12345+username@users.noreply.github.com
  const noreplyMatch = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(emailLow);
  const handleFromEmail = noreplyMatch?.[1]?.toLowerCase() ?? '';

  const alias =
    KNOWN_HANDLE_ALIASES[emailLow] ??
    KNOWN_HANDLE_ALIASES[handleFromEmail] ??
    KNOWN_HANDLE_ALIASES[nameLow];

  if (alias) {
    return {
      handle: alias.handle,
      displayName: alias.displayName,
      isBot: false,
      isCreator: Boolean(alias.isCreator)
    };
  }

  const isBot = /\[bot\]$|dependabot|github-actions|renovate/i.test(nameLow) || /noreply@github\.com/.test(emailLow);
  const candidate = (handleFromEmail || nameLow.replace(/[^a-z0-9_-]/g, '') || crypto.createHash('sha1').update(emailLow).digest('hex').slice(0, 8));
  return {
    handle: candidate,
    displayName: rawName.trim() || candidate,
    isBot,
    isCreator: false
  };
}

/**
 * Build a strictly deduplicated, chronologically sorted (**Oldest -> Newest**) Contributors & Credits registry
 * from git history (respecting `.mailmap` and never exposing raw personal email addresses).
 */
export async function buildContributorsRegistryFromGit(repoPath: string): Promise<CreditsRegistryPayload> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const res = await runCommand(
    'git',
    ['log', '--reverse', '--use-mailmap', '--format=%aI|%aN|%aE'],
    { cwd: safeRoot, timeoutMs: 15_000 }
  ).catch(() => ({ exitCode: 1, stdout: '', stderr: '' }));

  const byHandle = new Map<string, ContributorCreditEntry>();
  if (res.exitCode === 0 && res.stdout.trim()) {
    for (const line of res.stdout.split(/\r?\n/)) {
      const parts = line.split('|');
      if (parts.length < 3) continue;
      const dateIso = parts[0]!.trim();
      const name = parts[1]!.trim();
      const email = parts.slice(2).join('|').trim();
      if (!dateIso || Number.isNaN(Date.parse(dateIso))) continue;

      const norm = normalizeHandle(name, email);
      const existing = byHandle.get(norm.handle);
      if (!existing) {
        byHandle.set(norm.handle, {
          canonicalHandle: norm.handle,
          displayName: norm.displayName,
          role: norm.isCreator
            ? 'Creator & Lead Architect'
            : norm.isBot
              ? 'Automated Agent'
              : 'Contributor',
          firstCommitAt: dateIso,
          lastCommitAt: dateIso,
          commitCount: 1,
          ...(!norm.isBot ? { profileUrl: `https://github.com/${encodeURIComponent(norm.handle)}` } : {})
        });
      } else {
        existing.commitCount += 1;
        if (new Date(dateIso).getTime() < new Date(existing.firstCommitAt).getTime()) {
          existing.firstCommitAt = dateIso;
        }
        if (new Date(dateIso).getTime() > new Date(existing.lastCommitAt).getTime()) {
          existing.lastCommitAt = dateIso;
        }
      }
    }
  }

  if (byHandle.size === 0) {
    const now = new Date().toISOString();
    byHandle.set('ymorningstar', {
      canonicalHandle: 'ymorningstar',
      displayName: 'Youssif Abdo (@ymorningstar)',
      role: 'Creator & Lead Architect',
      firstCommitAt: now,
      lastCommitAt: now,
      commitCount: 1,
      profileUrl: 'https://github.com/ymorningstar'
    });
  }

  // Sort strictly Oldest -> Newest by firstCommitAt
  const contributors = Array.from(byHandle.values()).sort((a, b) => {
    const diff = new Date(a.firstCommitAt).getTime() - new Date(b.firstCommitAt).getTime();
    if (diff !== 0) return diff;
    return a.canonicalHandle.localeCompare(b.canonicalHandle);
  });

  // Upgrade role for multi-commit human contributors after creator
  for (const c of contributors) {
    if (c.role === 'Contributor' && c.commitCount >= 10) {
      c.role = 'Core Maintainer';
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    sortOrder: 'oldest_to_newest',
    creator: 'ymorningstar',
    contributors,
    ecosystems: CORE_ECOSYSTEM_ATTRIBUTIONS
  };
}

/**
 * Load persisted `CONTRIBUTORS.json` if present, or synthesize live from git history.
 */
export async function loadCreditsRegistry(repoPath: string): Promise<CreditsRegistryPayload> {
  try {
    const safeRoot = resolveSafeDirectory(repoPath);
    const jsonPath = safeResolveInside(safeRoot, 'CONTRIBUTORS.json');
    const raw = await fs.readFile(jsonPath, 'utf8');
    const parsed = JSON.parse(raw) as CreditsRegistryPayload;
    if (Array.isArray(parsed.contributors) && parsed.contributors.length > 0) {
      // Ensure strict dedupe + oldest->newest invariant even on hand-edited JSON
      const seen = new Set<string>();
      const unique = parsed.contributors
        .filter((c) => {
          const k = c.canonicalHandle.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => new Date(a.firstCommitAt).getTime() - new Date(b.firstCommitAt).getTime());
      return {
        ...parsed,
        sortOrder: 'oldest_to_newest',
        contributors: unique,
        ecosystems: parsed.ecosystems?.length ? parsed.ecosystems : CORE_ECOSYSTEM_ATTRIBUTIONS
      };
    }
  } catch {
    // Fallback to live git query
  }
  return buildContributorsRegistryFromGit(repoPath);
}

/**
 * Render `CONTRIBUTORS.md` ordered chronologically Oldest -> Newest with zero duplicate handles.
 */
export function renderContributorsMarkdown(payload: CreditsRegistryPayload): string {
  const lines = [
    '# 🏆 CodePulse Contributors & Credits',
    '',
    'This registry is automatically synchronized from Git commit history (via `.mailmap`), strictly **deduplicated** by canonical handle, and strictly ordered **chronologically from Oldest → Newest**.',
    '',
    '## Core Creator & Contributors (Oldest → Newest)',
    '',
    '| # | Contributor | Role | First Contribution | Commits |',
    '| --- | --- | --- | --- | ---: |',
    ...payload.contributors.map((c, idx) => {
      const link = c.profileUrl ? `[@${c.canonicalHandle}](${c.profileUrl})` : `@${c.canonicalHandle}`;
      return `| ${idx + 1} | **${c.displayName}** (${link}) | ${c.role} | \`${c.firstCommitAt.slice(0, 10)}\` | ${c.commitCount} |`;
    }),
    '',
    '## Permissive Open-Source Ecosystems (`MIT` / `Apache-2.0` / `ISC` / `BSD`)',
    '',
    '| Project / Library | License | Role in CodePulse |',
    '| --- | --- | --- |',
    ...payload.ecosystems.map((e) => `| [${e.name}](${e.url}) | \`${e.license}\` | ${e.purpose} |`),
    ''
  ];
  return lines.join('\n');
}
