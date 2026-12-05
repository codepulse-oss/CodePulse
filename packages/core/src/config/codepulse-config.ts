import fs from 'node:fs/promises';
import { resolveSafeDirectory, safeResolveInside } from '../utils/platform.js';

export interface AttributionConfig {
  enabled: boolean;
  showTokenSavings: boolean;
  repoUrl: string;
}

export interface CodePulseRepoConfig {
  attribution: AttributionConfig;
}

export const DEFAULT_CODEPULSE_REPO_CONFIG: CodePulseRepoConfig = {
  attribution: {
    enabled: true,
    showTokenSavings: true,
    repoUrl: 'https://github.com/ymorningstar/CodePulse'
  }
};

/**
 * Lightweight zero-dependency `.codepulse.yml` parser for repository-level settings
 * (`attribution.enabled`, `attribution.show_token_savings`, `attribution.repo_url`).
 */
export function parseCodePulseYamlConfig(rawYaml: string): CodePulseRepoConfig {
  const cfg: CodePulseRepoConfig = {
    attribution: { ...DEFAULT_CODEPULSE_REPO_CONFIG.attribution }
  };

  let inAttribution = false;
  for (const rawLine of rawYaml.split(/\r?\n/)) {
    const hashIdx = rawLine.indexOf('#');
    const line = hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine;
    if (!line.trim()) continue;

    if (/^\s*attribution\s*:\s*$/.test(line)) {
      inAttribution = true;
      continue;
    }
    if (/^[A-Za-z0-9_-]+\s*:/.test(line)) {
      inAttribution = false;
      continue;
    }

    if (inAttribution) {
      const trimmed = line.trim();
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0 || line === trimmed) continue;
      const key = trimmed.slice(0, colonIdx).trim();
      if (key !== 'enabled' && key !== 'show_token_savings' && key !== 'repo_url') continue;
      const val = trimmed.slice(colonIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key === 'enabled') cfg.attribution.enabled = val !== 'false';
      if (key === 'show_token_savings') cfg.attribution.showTokenSavings = val !== 'false';
      if (key === 'repo_url' && val) cfg.attribution.repoUrl = val;
    }
  }

  return cfg;
}

export async function loadCodePulseRepoConfig(repoPath: string): Promise<CodePulseRepoConfig> {
  const safeRoot = resolveSafeDirectory(repoPath);
  for (const filename of ['.codepulse.yml', '.codepulse.yaml']) {
    try {
      const cfgPath = safeResolveInside(safeRoot, filename);
      const content = await fs.readFile(cfgPath, 'utf8');
      return parseCodePulseYamlConfig(content);
    } catch {
      // try next
    }
  }
  return { attribution: { ...DEFAULT_CODEPULSE_REPO_CONFIG.attribution } };
}
