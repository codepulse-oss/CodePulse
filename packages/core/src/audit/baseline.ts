import fs from 'node:fs/promises';
import path from 'node:path';
import type { ReviewFinding } from '../types/review.js';
import { resolveSafeDirectory, safeResolveInside, sha256, toPosixPath } from '../utils/platform.js';

export interface BaselineEntry {
  fingerprint: string;
  ruleId: string;
  file: string;
  title: string;
  reason: string;
  reviewer: string;
  addedAt: string;
  expiryDate?: string;
}

export interface TeamBaselineFile {
  version: 1;
  updatedAt: string;
  entries: BaselineEntry[];
  integritySha256: string;
}

export interface BaselineVerificationResult {
  exists: boolean;
  validIntegrity: boolean;
  activeCount: number;
  expiredCount: number;
  entries: BaselineEntry[];
}

export function computeFindingFingerprint(finding: Pick<ReviewFinding, 'rule_id' | 'file' | 'symbol' | 'title'>): string {
  const key = [
    finding.rule_id ?? 'generic',
    toPosixPath(finding.file),
    finding.symbol ?? '',
    finding.title.replace(/\s+/g, ' ').trim()
  ].join('|');
  return sha256(key).slice(0, 24);
}

export function computeBaselineIntegrity(entries: BaselineEntry[]): string {
  const canonical = JSON.stringify(
    [...entries]
      .map((e) => ({
        fingerprint: e.fingerprint,
        ruleId: e.ruleId,
        file: toPosixPath(e.file),
        title: e.title,
        reason: e.reason,
        reviewer: e.reviewer,
        addedAt: e.addedAt,
        ...(e.expiryDate ? { expiryDate: e.expiryDate } : {})
      }))
      .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint))
  );
  return sha256(`codepulse-baseline-v1:${canonical}`);
}

export function createEmptyBaseline(): TeamBaselineFile {
  const entries: BaselineEntry[] = [];
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries,
    integritySha256: computeBaselineIntegrity(entries)
  };
}

export async function loadTeamBaseline(repoPath: string): Promise<TeamBaselineFile | null> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const target = safeResolveInside(safeRoot, path.join('.codepulse', 'baseline.json'));
  try {
    const raw = await fs.readFile(target, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TeamBaselineFile>;
    if (!Array.isArray(parsed.entries)) return null;
    return {
      version: 1,
      updatedAt: String(parsed.updatedAt ?? new Date().toISOString()),
      entries: parsed.entries,
      integritySha256: String(parsed.integritySha256 ?? '')
    };
  } catch {
    return null;
  }
}

export async function saveTeamBaseline(repoPath: string, entries: BaselineEntry[]): Promise<TeamBaselineFile> {
  const safeRoot = resolveSafeDirectory(repoPath);
  const target = safeResolveInside(safeRoot, path.join('.codepulse', 'baseline.json'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  const normalized = entries.map((e) => ({ ...e, file: toPosixPath(e.file) }));
  const payload: TeamBaselineFile = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: normalized,
    integritySha256: computeBaselineIntegrity(normalized)
  };
  await fs.writeFile(target, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

export async function verifyTeamBaseline(repoPath: string, now = new Date()): Promise<BaselineVerificationResult> {
  const doc = await loadTeamBaseline(repoPath);
  if (!doc) {
    return { exists: false, validIntegrity: true, activeCount: 0, expiredCount: 0, entries: [] };
  }
  const expected = computeBaselineIntegrity(doc.entries);
  const validIntegrity = expected === doc.integritySha256;
  const nowMs = now.getTime();
  let expiredCount = 0;
  const active: BaselineEntry[] = [];

  for (const e of doc.entries) {
    if (e.expiryDate && Date.parse(e.expiryDate) < nowMs) {
      expiredCount++;
    } else {
      active.push(e);
    }
  }

  return {
    exists: true,
    validIntegrity,
    activeCount: active.length,
    expiredCount,
    entries: doc.entries
  };
}

export async function upsertBaselineSuppression(
  repoPath: string,
  input: {
    finding: ReviewFinding;
    reason: string;
    reviewer: string;
    expiryDate?: string;
  }
): Promise<TeamBaselineFile> {
  const existing = (await loadTeamBaseline(repoPath)) ?? createEmptyBaseline();
  const fp = computeFindingFingerprint(input.finding);
  const entry: BaselineEntry = {
    fingerprint: fp,
    ruleId: input.finding.rule_id ?? input.finding.category,
    file: toPosixPath(input.finding.file),
    title: input.finding.title.slice(0, 140),
    reason: input.reason.trim() || 'Accepted risk / confirmed false positive',
    reviewer: input.reviewer.trim() || 'team-engineer',
    addedAt: new Date().toISOString(),
    ...(input.expiryDate ? { expiryDate: input.expiryDate } : {})
  };

  const filtered = existing.entries.filter((e) => e.fingerprint !== fp);
  filtered.push(entry);
  return saveTeamBaseline(repoPath, filtered);
}

export async function removeBaselineSuppression(repoPath: string, fingerprint: string): Promise<TeamBaselineFile> {
  const existing = (await loadTeamBaseline(repoPath)) ?? createEmptyBaseline();
  const filtered = existing.entries.filter((e) => e.fingerprint !== fingerprint);
  return saveTeamBaseline(repoPath, filtered);
}

export async function filterFindingsByBaseline(
  repoPath: string,
  findings: ReviewFinding[],
  now = new Date()
): Promise<{ findings: ReviewFinding[]; suppressedCount: number; validIntegrity: boolean }> {
  const check = await verifyTeamBaseline(repoPath, now);
  if (!check.exists || !check.validIntegrity || check.entries.length === 0) {
    return { findings, suppressedCount: 0, validIntegrity: check.validIntegrity };
  }

  const nowMs = now.getTime();
  const activeSet = new Set(
    check.entries
      .filter((e) => !e.expiryDate || Date.parse(e.expiryDate) >= nowMs)
      .map((e) => e.fingerprint)
  );

  const kept: ReviewFinding[] = [];
  let suppressedCount = 0;
  for (const f of findings) {
    const fp = computeFindingFingerprint(f);
    if (activeSet.has(fp)) {
      suppressedCount++;
    } else {
      kept.push(f);
    }
  }
  return { findings: kept, suppressedCount, validIntegrity: true };
}
