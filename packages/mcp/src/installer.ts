import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomic, writeJsonAtomic } from '@codepulse/core';

export type AgentPlatform =
  | 'antigravity'
  | 'claude-code'
  | 'cursor'
  | 'codex'
  | 'windsurf'
  | 'opencode'
  | 'gemini-cli'
  | 'copilot-cli'
  | 'zed';

export interface DetectedPlatform {
  platform: AgentPlatform;
  displayName: string;
  detected: boolean;
  configPath: string;
  skillPath?: string;
  hookPath?: string;
  configured: boolean;
}

export interface InstallOptions {
  platforms?: AgentPlatform[];
  workspacePath?: string;
  dryRun?: boolean;
  includeHooks?: boolean;
  codepulseCommand?: string;
}

export interface InstallActionResult {
  platform: AgentPlatform;
  action: 'installed' | 'dry_run' | 'skipped' | 'uninstalled';
  filesWritten: string[];
  details: string;
}

export const CODEPULSE_SKILL_MD = `---
name: codepulse-closed-loop
description: Autonomous closed-loop verification workflow with CodePulse MCP & CLI.
---

# CodePulse Closed-Loop Review & Verification Workflow

Before completing any code change or feature:
1. Call \`start_scan\` with \`target: "local_uncommitted"\` and \`mode: "debate"\` (or \`"security"\` / \`"adversarial"\`).
2. Call \`wait_for_scan(jobId)\` — do NOT poll in a loop.
3. Call \`get_scan_result(jobId, { onlyOpen: true })\`.
4. Fix all \`critical\` and \`high\` blockers directly in the workspace, respecting \`blast_radius\` callers and tests.
5. Call \`revalidate_findings({ target: "local_uncommitted", baseScanId: jobId })\` to verify fixes are promoted to \`verified_fixed\`.
6. Repeat until \`merge_gate.passed === true\`.
`;

function getHomeDir(): string {
  return os.homedir();
}

function getPlatformDescriptors(workspacePath = process.cwd()): Array<{
  platform: AgentPlatform;
  displayName: string;
  detectPaths: string[];
  configPath: string;
  format: 'mcpServers' | 'opencode' | 'zed' | 'codex_toml';
  skillPath?: string;
  hookPath?: string;
}> {
  const home = getHomeDir();
  const appData = process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming');

  return [
    {
      platform: 'antigravity',
      displayName: 'Antigravity',
      detectPaths: [path.join(home, '.gemini', 'antigravity')],
      configPath: path.join(home, '.gemini', 'antigravity', 'mcp_config.json'),
      format: 'mcpServers',
      skillPath: path.join(home, '.gemini', 'antigravity', 'skills', 'codepulse', 'SKILL.md')
    },
    {
      platform: 'claude-code',
      displayName: 'Claude Code',
      detectPaths: [path.join(home, '.claude'), path.join(home, '.claude.json')],
      configPath: path.join(home, '.claude.json'),
      format: 'mcpServers',
      skillPath: path.join(workspacePath, '.claude', 'skills', 'codepulse', 'SKILL.md'),
      hookPath: path.join(workspacePath, '.claude', 'settings.local.json')
    },
    {
      platform: 'cursor',
      displayName: 'Cursor',
      detectPaths: [path.join(home, '.cursor'), path.join(appData, 'Cursor')],
      configPath: path.join(home, '.cursor', 'mcp.json'),
      format: 'mcpServers',
      skillPath: path.join(workspacePath, '.cursor', 'rules', 'codepulse.mdc')
    },
    {
      platform: 'codex',
      displayName: 'OpenAI Codex CLI',
      detectPaths: [path.join(home, '.codex')],
      configPath: path.join(home, '.codex', 'config.toml'),
      format: 'codex_toml',
      skillPath: path.join(workspacePath, 'AGENTS.md')
    },
    {
      platform: 'windsurf',
      displayName: 'Windsurf',
      detectPaths: [path.join(home, '.codeium', 'windsurf')],
      configPath: path.join(home, '.codeium', 'windsurf', 'mcp_config.json'),
      format: 'mcpServers'
    },
    {
      platform: 'opencode',
      displayName: 'OpenCode',
      detectPaths: [path.join(home, '.config', 'opencode')],
      configPath: path.join(home, '.config', 'opencode', 'opencode.json'),
      format: 'opencode'
    },
    {
      platform: 'gemini-cli',
      displayName: 'Gemini CLI',
      detectPaths: [path.join(home, '.gemini', 'settings.json'), path.join(home, '.gemini')],
      configPath: path.join(home, '.gemini', 'settings.json'),
      format: 'mcpServers'
    },
    {
      platform: 'copilot-cli',
      displayName: 'GitHub Copilot CLI',
      detectPaths: [path.join(home, '.copilot')],
      configPath: path.join(home, '.copilot', 'mcp-config.json'),
      format: 'mcpServers'
    },
    {
      platform: 'zed',
      displayName: 'Zed Editor',
      detectPaths: [path.join(appData, 'Zed'), path.join(home, '.config', 'zed')],
      configPath:
        process.platform === 'win32'
          ? path.join(appData, 'Zed', 'settings.json')
          : path.join(home, '.config', 'zed', 'settings.json'),
      format: 'zed'
    }
  ];
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(p: string): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(p, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function detectInstalledPlatforms(workspacePath = process.cwd()): Promise<DetectedPlatform[]> {
  const descriptors = getPlatformDescriptors(workspacePath);
  const results: DetectedPlatform[] = [];

  for (const desc of descriptors) {
    let detected = false;
    for (const dp of desc.detectPaths) {
      if (await exists(dp)) {
        detected = true;
        break;
      }
    }

    let configured = false;
    if (await exists(desc.configPath)) {
      const text = await fs.readFile(desc.configPath, 'utf8').catch(() => '');
      configured = text.includes('codepulse');
    }

    results.push({
      platform: desc.platform,
      displayName: desc.displayName,
      detected,
      configPath: desc.configPath,
      skillPath: desc.skillPath,
      hookPath: desc.hookPath,
      configured
    });
  }

  return results;
}

export async function installAgentBridges(options: InstallOptions = {}): Promise<InstallActionResult[]> {
  const workspacePath = options.workspacePath ?? process.cwd();
  const dryRun = options.dryRun ?? false;
  const includeHooks = options.includeHooks ?? true;
  const cmd = options.codepulseCommand ?? 'codepulse';
  const descriptors = getPlatformDescriptors(workspacePath);
  const detected = await detectInstalledPlatforms(workspacePath);

  const selectedSet = options.platforms
    ? new Set(options.platforms)
    : new Set(detected.filter((d) => d.detected).map((d) => d.platform));

  const results: InstallActionResult[] = [];

  for (const desc of descriptors) {
    if (!selectedSet.has(desc.platform)) {
      results.push({
        platform: desc.platform,
        action: 'skipped',
        filesWritten: [],
        details: 'Not detected or not selected'
      });
      continue;
    }

    const filesWritten: string[] = [];

    if (!dryRun) {
      if (desc.format === 'codex_toml') {
        const existing = await fs.readFile(desc.configPath, 'utf8').catch(() => '');
        if (!existing.includes('[mcp_servers.codepulse]')) {
          const snippet = `\n[mcp_servers.codepulse]\ncommand = "${cmd}"\nargs = ["mcp", "--stdio"]\n`;
          await writeFileAtomic(desc.configPath, existing + snippet);
        }
        filesWritten.push(desc.configPath);
      } else {
        const json = await readJsonSafe(desc.configPath);
        if (desc.format === 'mcpServers') {
          const servers = (json.mcpServers as Record<string, unknown>) ?? {};
          servers.codepulse = { command: cmd, args: ['mcp', '--stdio'] };
          json.mcpServers = servers;
        } else if (desc.format === 'opencode') {
          const mcp = (json.mcp as Record<string, unknown>) ?? {};
          mcp.codepulse = { type: 'local', command: [cmd, 'mcp', '--stdio'], enabled: true };
          json.mcp = mcp;
        } else if (desc.format === 'zed') {
          const ctx = (json.context_servers as Record<string, unknown>) ?? {};
          ctx.codepulse = { command: { path: cmd, args: ['mcp', '--stdio'] } };
          json.context_servers = ctx;
        }
        await writeJsonAtomic(desc.configPath, json);
        filesWritten.push(desc.configPath);
      }

      if (desc.skillPath) {
        if (desc.skillPath.endsWith('AGENTS.md')) {
          const existingAgents = await fs.readFile(desc.skillPath, 'utf8').catch(() => '');
          if (!existingAgents.includes('CodePulse Closed-Loop')) {
            await writeFileAtomic(desc.skillPath, `${existingAgents}\n\n${CODEPULSE_SKILL_MD}`.trim() + '\n');
            filesWritten.push(desc.skillPath);
          }
        } else {
          await writeFileAtomic(desc.skillPath, CODEPULSE_SKILL_MD);
          filesWritten.push(desc.skillPath);
        }
      }

      if (includeHooks && desc.hookPath && desc.platform === 'claude-code') {
        const hookJson = await readJsonSafe(desc.hookPath);
        const hooks = (hookJson.hooks as Record<string, unknown>) ?? {};
        hooks.Stop = [
          {
            matcher: '',
            hooks: [
              {
                type: 'command',
                command: `${cmd} stop-gate --repo "${workspacePath}"`
              }
            ]
          }
        ];
        hookJson.hooks = hooks;
        await writeJsonAtomic(desc.hookPath, hookJson);
        filesWritten.push(desc.hookPath);
      }
    }

    results.push({
      platform: desc.platform,
      action: dryRun ? 'dry_run' : 'installed',
      filesWritten: dryRun ? [desc.configPath, ...(desc.skillPath ? [desc.skillPath] : [])] : filesWritten,
      details: dryRun ? 'Would configure CodePulse MCP + closed-loop skill' : 'Configured CodePulse MCP + closed-loop skill'
    });
  }

  return results;
}

export async function uninstallAgentBridges(options: {
  platforms?: AgentPlatform[];
  workspacePath?: string;
} = {}): Promise<InstallActionResult[]> {
  const workspacePath = options.workspacePath ?? process.cwd();
  const descriptors = getPlatformDescriptors(workspacePath);
  const selected = options.platforms ? new Set(options.platforms) : null;
  const results: InstallActionResult[] = [];

  for (const desc of descriptors) {
    if (selected && !selected.has(desc.platform)) continue;
    if (!(await exists(desc.configPath))) continue;

    const filesModified: string[] = [];
    if (desc.format === 'codex_toml') {
      const text = await fs.readFile(desc.configPath, 'utf8');
      const cleaned = text.replace(/\n?\[mcp_servers\.codepulse\][\s\S]*?(?=\n\[|$)/g, '');
      if (cleaned !== text) {
        await writeFileAtomic(desc.configPath, cleaned);
        filesModified.push(desc.configPath);
      }
    } else {
      const json = await readJsonSafe(desc.configPath);
      let changed = false;
      for (const key of ['mcpServers', 'mcp', 'context_servers']) {
        const obj = json[key] as Record<string, unknown> | undefined;
        if (obj && 'codepulse' in obj) {
          delete obj.codepulse;
          changed = true;
        }
      }
      if (changed) {
        await writeJsonAtomic(desc.configPath, json);
        filesModified.push(desc.configPath);
      }
    }

    results.push({
      platform: desc.platform,
      action: 'uninstalled',
      filesWritten: filesModified,
      details: filesModified.length > 0 ? 'Removed CodePulse MCP entry' : 'No CodePulse entry found'
    });
  }

  return results;
}
