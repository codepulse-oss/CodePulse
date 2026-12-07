import type { DiffFile } from '../git/git-adapter.js';
import { toPosixPath } from '../utils/platform.js';

export interface FileBehavioralDelta {
  file: string;
  deltas: string[];
  complexityMultiplier: number;
  guardRemoved: boolean;
  newSideEffects: string[];
}

export interface BehavioralDiffResult {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  bullets: string[];
  perFile: FileBehavioralDelta[];
}

const AUTH_GUARD_RE = /\b(requireAdmin|requireRole|requireAuth|verifyAuthToken|checkPermission|super_admin|isAdmin|verifyCsrf|csrfHeaders)\b/;
const SIDE_EFFECT_RE = /\b(fetch|axios\.\w+|child_process|execSync|execFile|spawnSync|fs\.writeFile|fs\.rm|fs\.unlink|db\.(?:query|exec|run)|INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+[a-z0-9_]+\s+SET)\b/gi;
const BRANCH_TOKEN_RE = /\b(if|else\s+if|switch|case|catch|for|while|\?\?|\?\.)\b|&&|\|\|/g;

/**
 * Pillar 6: Semantic Behavioral Diff Analyzer.
 * Summarizes real behavioral deltas ("auth guard removed", "external fetch added",
 * "branch complexity increased Nx", "required fields changed") alongside syntactic diffs.
 */
export function analyzeBehavioralDiff(diffFiles: DiffFile[]): BehavioralDiffResult {
  const bullets: string[] = [];
  const perFile: FileBehavioralDelta[] = [];
  let maxRiskScore = 0;

  for (const df of diffFiles) {
    const file = toPosixPath(df.newPath);
    const rawLines = df.rawDiff.split(/\r?\n/);
    const removedLines = rawLines.filter((l) => l.startsWith('-') && !l.startsWith('---')).map((l) => l.slice(1));
    const addedLines = rawLines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));

    const removedText = removedLines.join('\n');
    const addedText = addedLines.join('\n');
    const deltas: string[] = [];

    // 1. Auth / CSRF guard removed without replacement
    const guardRemoved = AUTH_GUARD_RE.test(removedText) && !AUTH_GUARD_RE.test(addedText);
    if (guardRemoved) {
      const m = AUTH_GUARD_RE.exec(removedText);
      const msg = `Authorization / CSRF guard (\`${m?.[1] ?? 'guard'}\`) removed in \`${file}\`.`;
      deltas.push(msg);
      bullets.push(msg);
      maxRiskScore = Math.max(maxRiskScore, 90);
    }

    // 2. Newly introduced side-effects (network, shell, file deletion, SQL mutations)
    const oldEffects = new Set(Array.from(removedText.matchAll(SIDE_EFFECT_RE)).map((m) => m[1]!.toLowerCase()));
    const newEffectsSet = new Set<string>();
    for (const m of addedText.matchAll(SIDE_EFFECT_RE)) {
      const eff = m[1]!;
      if (!oldEffects.has(eff.toLowerCase())) {
        newEffectsSet.add(eff);
      }
    }
    const newSideEffects = Array.from(newEffectsSet);
    if (newSideEffects.length > 0) {
      const msg = `\`${file}\` introduces external side-effect(s): ${newSideEffects.slice(0, 4).join(', ')}.`;
      deltas.push(msg);
      bullets.push(msg);
      maxRiskScore = Math.max(maxRiskScore, 60);
    }

    // 3. Branch complexity growth
    const oldBranches = Math.max(1, (removedText.match(BRANCH_TOKEN_RE) ?? []).length + 1);
    const newBranches = Math.max(1, (addedText.match(BRANCH_TOKEN_RE) ?? []).length + 1);
    const complexityMultiplier = Number((newBranches / oldBranches).toFixed(1));
    if (newBranches >= 5 && complexityMultiplier >= 2.0) {
      const msg = `Cyclomatic branch density in \`${file}\` jumped ${complexityMultiplier}x (${newBranches} added branches).`;
      deltas.push(msg);
      bullets.push(msg);
      maxRiskScore = Math.max(maxRiskScore, 55);
    }

    // 4. Schema / Type interface field requirement shifts (e.g. `field?: T` -> `field: T`)
    for (const rl of removedLines) {
      const optMatch = /^\s*([A-Za-z0-9_]+)\?:\s*[^;]+/.exec(rl);
      if (optMatch?.[1]) {
        const madeReq = addedLines.some((al) => new RegExp(`^\\s*${optMatch[1]}:\\s*`).test(al));
        if (madeReq) {
          const msg = `Field \`${optMatch[1]}\` in \`${file}\` changed from optional (\`?:\`) to required — check callers.`;
          deltas.push(msg);
          bullets.push(msg);
          maxRiskScore = Math.max(maxRiskScore, 70);
        }
      }
    }

    if (deltas.length > 0) {
      perFile.push({
        file,
        deltas,
        complexityMultiplier,
        guardRemoved,
        newSideEffects
      });
    }
  }

  const riskLevel: BehavioralDiffResult['riskLevel'] =
    maxRiskScore >= 80 ? 'high' : maxRiskScore >= 50 ? 'medium' : 'low';

  return {
    summary:
      bullets.length === 0
        ? `Analyzed ${diffFiles.length} file(s): no guard removals or major behavioral shifts detected.`
        : `${bullets.length} behavioral shift(s) across ${perFile.length} file(s): ${bullets.slice(0, 3).join(' · ')}`,
    riskLevel,
    bullets,
    perFile
  };
}
