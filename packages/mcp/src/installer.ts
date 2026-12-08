import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandExists, resolveSafeDirectory, safeResolveInside, writeFileAtomic, writeJsonAtomic } from '@codepulse-oss/core';

export type AgentPlatform =
  | 'antigravity'
  | 'claude-code'
  | 'cursor'
  | 'codex'
  | 'windsurf'
  | 'vscode'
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
  forceAbsoluteCommandFallback?: boolean;
}

export interface ResolvedMcpInvocation {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/**
 * Resolve the MCP launch command safely for Windows & POSIX:
 * - If `codepulse` exists on PATH (unless forced fallback), use `codepulse mcp --stdio`.
 * - Otherwise fall back to `[process.execPath, <absolute cli/dist/index.js>, "mcp", "--stdio"]`
 *   so agents connect immediately on Windows without requiring `npm link`.
 */
export async function resolveMcpInvocation(options: {
  codepulseCommand?: string;
  forceAbsoluteFallback?: boolean;
} = {}): Promise<ResolvedMcpInvocation> {
  if (options.codepulseCommand && !options.forceAbsoluteFallback) {
    return { command: options.codepulseCommand, args: ['mcp', '--stdio'] };
  }

  if (!options.forceAbsoluteFallback && (await commandExists('codepulse'))) {
    return { command: 'codepulse', args: ['mcp', '--stdio'] };
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '../../cli/dist/index.js'),
    path.resolve(__dirname, '../../../packages/cli/dist/index.js'),
    path.resolve(process.cwd(), 'packages/cli/dist/index.js')
  ];

  let cliEntry: string | null = null;
  for (const cand of candidates) {
    try {
      await fs.access(cand);
      cliEntry = cand;
      break;
    } catch {
      // try next
    }
  }

  const isElectron = Boolean((process.versions as Record<string, string | undefined>).electron);
  if (cliEntry) {
    return {
      command: process.execPath,
      args: [cliEntry, 'mcp', '--stdio'],
      ...(isElectron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {})
    };
  }

  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    const standaloneStdio = path.join(resourcesPath, 'mcp-stdio.cjs');
    try {
      await fs.access(standaloneStdio);
      return {
        command: process.execPath,
        args: [standaloneStdio],
        ...(isElectron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {})
      };
    } catch {
      // fallback below
    }
  }

  return {
    command: 'npx',
    args: ['-y', '@codepulse-oss/mcp', '--stdio']
  };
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
  format: 'mcpServers' | 'vscode_mcp' | 'opencode' | 'zed' | 'codex_toml';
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
      platform: 'vscode',
      displayName: 'VS Code (Native MCP)',
      detectPaths: [path.join(workspacePath, '.vscode'), path.join(appData, 'Code'), path.join(home, '.vscode')],
      configPath: path.join(workspacePath, '.vscode', 'mcp.json'),
      format: 'vscode_mcp'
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

function resolveAllowedBridgePath(targetPath: string, workspacePath: string): { root: string; path: string } {
  const candidates = [
    resolveSafeDirectory(workspacePath),
    os.homedir(),
    process.env.APPDATA,
    process.env.XDG_CONFIG_HOME
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => path.resolve(v));

  const resolvedTarget = path.resolve(targetPath);
  for (const base of candidates) {
    try {
      const checked = safeResolveInside(base, resolvedTarget);
      return { root: base, path: checked };
    } catch {
      // try next allowed root
    }
  }
  throw new Error(`Refusing to access bridge path outside user/workspace boundaries: "${resolvedTarget}"`);
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function stripJsonc(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const next = raw[i + 1] ?? '';
    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      } else if (ch === '\n') {
        out += ch;
      }
      continue;
    }
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

async function readJsonSafe(p: string, workspacePath = process.cwd()): Promise<Record<string, unknown>> {
  const safe = resolveAllowedBridgePath(p, workspacePath);
  let raw = '';
  try {
    raw = await fs.readFile(safe.path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    try {
      const parsed = JSON.parse(stripJsonc(raw));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch (err) {
      throw new Error(`Refusing to overwrite non-empty invalid JSON config at "${safe.path}": ${(err as Error).message}`);
    }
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
  const invocation = await resolveMcpInvocation({
    codepulseCommand: options.codepulseCommand,
    forceAbsoluteFallback: options.forceAbsoluteCommandFallback
  });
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
      const safeConfig = resolveAllowedBridgePath(desc.configPath, workspacePath);
      if (desc.format === 'codex_toml') {
        const existing = await fs.readFile(safeConfig.path, 'utf8').catch(() => '');
        const tomlArgs = invocation.args.map((a) => JSON.stringify(a)).join(', ');
        const tomlBlock = `\n[mcp_servers.codepulse]\ncommand = ${JSON.stringify(invocation.command)}\nargs = [${tomlArgs}]\n`;
        if (!existing.includes('[mcp_servers.codepulse]')) {
          await writeFileAtomic(safeConfig.path, existing + tomlBlock, safeConfig.root);
        } else {
          const updated = existing.replace(/\n?\[mcp_servers\.codepulse\][\s\S]*?(?=\n\[|$)/g, tomlBlock);
          await writeFileAtomic(safeConfig.path, updated, safeConfig.root);
        }
        filesWritten.push(safeConfig.path);
      } else {
        const json = await readJsonSafe(safeConfig.path, workspacePath);
        if (desc.format === 'mcpServers') {
          const servers = (json.mcpServers as Record<string, unknown>) ?? {};
          servers.codepulse = {
            command: invocation.command,
            args: invocation.args,
            ...(invocation.env ? { env: invocation.env } : {})
          };
          json.mcpServers = servers;
        } else if (desc.format === 'vscode_mcp') {
          const servers = (json.servers as Record<string, unknown>) ?? {};
          servers.codepulse = {
            type: 'stdio',
            command: invocation.command,
            args: invocation.args,
            ...(invocation.env ? { env: invocation.env } : {})
          };
          json.servers = servers;
        } else if (desc.format === 'opencode') {
          const mcp = (json.mcp as Record<string, unknown>) ?? {};
          mcp.codepulse = {
            type: 'local',
            command: [invocation.command, ...invocation.args],
            enabled: true
          };
          json.mcp = mcp;
        } else if (desc.format === 'zed') {
          const ctx = (json.context_servers as Record<string, unknown>) ?? {};
          ctx.codepulse = { command: { path: invocation.command, args: invocation.args } };
          json.context_servers = ctx;
        }
        await writeJsonAtomic(safeConfig.path, json, safeConfig.root);
        filesWritten.push(safeConfig.path);
      }

      if (desc.skillPath) {
        const safeSkill = resolveAllowedBridgePath(desc.skillPath, workspacePath);
        if (safeSkill.path.endsWith('AGENTS.md')) {
          const existingAgents = await fs.readFile(safeSkill.path, 'utf8').catch(() => '');
          if (!existingAgents.includes('CodePulse Closed-Loop')) {
            await writeFileAtomic(
              safeSkill.path,
              `${existingAgents}\n\n${CODEPULSE_SKILL_MD}`.trim() + '\n',
              safeSkill.root
            );
            filesWritten.push(safeSkill.path);
          }
        } else {
          await writeFileAtomic(safeSkill.path, CODEPULSE_SKILL_MD, safeSkill.root);
          filesWritten.push(safeSkill.path);
        }
      }

      if (includeHooks && desc.hookPath && desc.platform === 'claude-code') {
        const safeHook = resolveAllowedBridgePath(desc.hookPath, workspacePath);
        const hookJson = await readJsonSafe(safeHook.path, workspacePath);
        const hooks = (hookJson.hooks as Record<string, unknown>) ?? {};
        const gateCmdPrefix =
          invocation.args.length === 3
            ? `"${invocation.command}" "${invocation.args[0]}"`
            : `"${invocation.command}"`;
        const existingStop = Array.isArray(hooks.Stop) ? hooks.Stop : [];
        const filteredStop = existingStop.filter((item) => !JSON.stringify(item).includes('stop-gate'));
        hooks.Stop = [
          ...filteredStop,
          {
            matcher: '',
            hooks: [
              {
                type: 'command',
                command: `${gateCmdPrefix} stop-gate --repo "${workspacePath}"`
              }
            ]
          }
        ];
        hookJson.hooks = hooks;
        await writeJsonAtomic(safeHook.path, hookJson, safeHook.root);
        filesWritten.push(safeHook.path);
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
    const safeCfg = resolveAllowedBridgePath(desc.configPath, workspacePath);
    if (desc.format === 'codex_toml') {
      const text = await fs.readFile(safeCfg.path, 'utf8');
      const cleaned = text.replace(/\n?\[mcp_servers\.codepulse\][\s\S]*?(?=\n\[|$)/g, '');
      if (cleaned !== text) {
        await writeFileAtomic(safeCfg.path, cleaned, safeCfg.root);
        filesModified.push(safeCfg.path);
      }
    } else {
      const json = await readJsonSafe(safeCfg.path, workspacePath);
      let changed = false;
      for (const key of ['mcpServers', 'servers', 'mcp', 'context_servers']) {
        const obj = json[key] as Record<string, unknown> | undefined;
        if (obj && 'codepulse' in obj) {
          delete obj.codepulse;
          changed = true;
        }
      }
      if (changed) {
        await writeJsonAtomic(safeCfg.path, json, safeCfg.root);
        filesModified.push(safeCfg.path);
      }
    }

    if (desc.skillPath && !desc.skillPath.endsWith('AGENTS.md') && (await exists(desc.skillPath))) {
      const safeSkill = resolveAllowedBridgePath(desc.skillPath, workspacePath);
      await fs.rm(safeSkill.path, { force: true });
      filesModified.push(safeSkill.path);
    }
    if (desc.hookPath && desc.platform === 'claude-code' && (await exists(desc.hookPath))) {
      const safeHook = resolveAllowedBridgePath(desc.hookPath, workspacePath);
      const hookJson = await readJsonSafe(safeHook.path, workspacePath);
      const hooks = hookJson.hooks as Record<string, unknown> | undefined;
      if (hooks && Array.isArray(hooks.Stop)) {
        const cleanedStop = hooks.Stop.filter((item) => !JSON.stringify(item).includes('stop-gate'));
        if (cleanedStop.length !== hooks.Stop.length) {
          hooks.Stop = cleanedStop;
          await writeJsonAtomic(safeHook.path, hookJson, safeHook.root);
          filesModified.push(safeHook.path);
        }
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
