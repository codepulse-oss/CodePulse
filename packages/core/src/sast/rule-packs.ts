import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  FindingCategorySchema,
  FindingSeveritySchema,
  type NormalizedDiagnostic
} from '../types/review.js';
import { maskSecrets, toPosixPath } from '../utils/platform.js';

export const DomainRuleSchema = z.object({
  id: z.string().min(1),
  severity: FindingSeveritySchema,
  category: FindingCategorySchema,
  extensions: z.array(z.string()).optional(),
  pattern: z.string().min(1),
  excludePattern: z.string().optional(),
  message: z.string().min(1),
  suggestion: z.string().optional()
});

export const DomainRulePackSchema = z.object({
  name: z.string().min(1),
  version: z.string().default('1.0.0'),
  tier: z.enum(['community', 'enterprise']).default('community'),
  description: z.string().optional(),
  rules: z.array(DomainRuleSchema)
});

export type DomainRulePack = z.infer<typeof DomainRulePackSchema>;

/**
 * Load pluggable JSON rule packs from `<repoPath>/.codepulse/rule-packs/*.json`
 * and `<repoPath>/rule-packs/*.json`.
 */
export async function loadRulePacks(repoPath: string): Promise<DomainRulePack[]> {
  const dirs = [
    path.join(repoPath, '.codepulse', 'rule-packs'),
    path.join(repoPath, 'rule-packs')
  ];
  const packs: DomainRulePack[] = [];
  const seenNames = new Set<string>();

  for (const dir of dirs) {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(dir, entry), 'utf8');
        const parsed = DomainRulePackSchema.parse(JSON.parse(raw));
        if (!seenNames.has(parsed.name)) {
          seenNames.add(parsed.name);
          packs.push(parsed);
        }
      } catch {
        // Skip malformed pack rather than crashing scan
      }
    }
  }

  return packs;
}

/**
 * Execute loaded domain rule packs against file contents.
 */
export function runRulePacksOnContent(
  filePath: string,
  content: string,
  packs: DomainRulePack[]
): NormalizedDiagnostic[] {
  if (packs.length === 0) return [];
  const posixPath = toPosixPath(filePath);
  const dotIdx = posixPath.lastIndexOf('.');
  const ext = dotIdx >= 0 ? posixPath.slice(dotIdx).toLowerCase() : '';
  const lines = content.split(/\r?\n/);
  const diagnostics: NormalizedDiagnostic[] = [];

  for (const pack of packs) {
    for (const rule of pack.rules) {
      if (rule.extensions && rule.extensions.length > 0 && !rule.extensions.includes(ext)) {
        continue;
      }
      let regex: RegExp;
      let excludeRegex: RegExp | null = null;
      try {
        regex = new RegExp(rule.pattern, 'i');
        if (rule.excludePattern) excludeRegex = new RegExp(rule.excludePattern, 'i');
      } catch {
        continue;
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
        if (!regex.test(line)) continue;
        if (excludeRegex && excludeRegex.test(line)) continue;

        diagnostics.push({
          ruleId: rule.id,
          tool: `pack:${pack.name}`,
          severity: rule.severity,
          category: rule.category,
          file: posixPath,
          lineStart: i + 1,
          lineEnd: i + 1,
          message: rule.message,
          suggestion: rule.suggestion,
          snippet: maskSecrets(trimmed.slice(0, 200))
        });
      }
    }
  }

  return diagnostics;
}
