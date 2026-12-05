import fs from 'node:fs/promises';
import path from 'node:path';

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
    const line = rawLine.replace(/#.*$/, '');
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
      const m = /^\s+(enabled|show_token_savings|repo_url)\s*:\s*(.+?)\s*$/.exec(line);
      if (!m) continue;
      const key = m[1];
      const val = m[2]!.replace(/^['"]|['"]$/g, '');
      if (key === 'enabled') cfg.attribution.enabled = val !== 'false';
      if (key === 'show_token_savings') cfg.attribution.showTokenSavings = val !== 'false';
      if (key === 'repo_url' && val) cfg.attribution.repoUrl = val;
    }
  }

  return cfg;
}

export async function loadCodePulseRepoConfig(repoPath: string): Promise<CodePulseRepoConfig> {
  for (const filename of ['.codepulse.yml', '.codepulse.yaml']) {
    try {
      const content = await fs.readFile(path.join(repoPath, filename), 'utf8');
      return parseCodePulseYamlConfig(content);
    } catch {
      // try next
    }
  }
  return { attribution: { ...DEFAULT_CODEPULSE_REPO_CONFIG.attribution } };
}
