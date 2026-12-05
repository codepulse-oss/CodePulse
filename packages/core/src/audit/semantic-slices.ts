import fs from 'node:fs/promises';
import path from 'node:path';
import type { AstNodeRecord, CodePulseDatabase, SliceRecord } from '../index.js';
import { sha256, toPosixPath } from '../utils/platform.js';

export interface SemanticSliceSpec {
  id: string;
  name: string;
  domain: string;
  files: string[];
  treeSha: string;
  riskScore: number;
}

function classifySliceDomain(filePath: string): { domain: string; riskWeight: number } {
  const p = filePath.toLowerCase();
  if (/(auth|rbac|session|jwt|oauth|permission|login|acl)/.test(p)) {
    return { domain: 'auth', riskWeight: 90 };
  }
  if (/(billing|payment|stripe|wallet|invoice|checkout|ledger|price|tax|payout)/.test(p)) {
    return { domain: 'payments', riskWeight: 95 };
  }
  if (/(migration|schema|prisma|\.sql$|db\/|database)/.test(p)) {
    return { domain: 'db-migrations', riskWeight: 85 };
  }
  if (/(cron|worker|queue|job|webhook|scheduler)/.test(p)) {
    return { domain: 'jobs-crons', riskWeight: 80 };
  }
  if (/(route|controller|api\/|endpoint|handler|server)/.test(p)) {
    return { domain: 'routes', riskWeight: 75 };
  }
  if (/(component|page|app\/|ui\/|\.tsx$|\.jsx$)/.test(p)) {
    return { domain: 'ui', riskWeight: 40 };
  }
  if (/(test|spec|__tests__)/.test(p)) {
    return { domain: 'tests', riskWeight: 20 };
  }
  return { domain: 'core', riskWeight: 60 };
}

/**
 * Partition a repository into resumable semantic feature slices (`clawpatch` pattern),
 * computing deterministic content SHA hashes per slice so incremental `main` audits
 * skip already-audited unchanged slices.
 */
export async function buildAndPersistSemanticSlices(options: {
  db: CodePulseDatabase;
  repoId: string;
  repoPath: string;
  jobId: string | null;
  files: string[];
  astNodes?: AstNodeRecord[];
}): Promise<SliceRecord[]> {
  const { db, repoId, repoPath, jobId, files } = options;
  const groups = new Map<string, { files: string[]; riskWeight: number }>();

  for (const rawFile of files) {
    const file = toPosixPath(rawFile);
    const { domain, riskWeight } = classifySliceDomain(file);
    const existing = groups.get(domain) ?? { files: [], riskWeight };
    existing.files.push(file);
    existing.riskWeight = Math.max(existing.riskWeight, riskWeight);
    groups.set(domain, existing);
  }

  const persisted: SliceRecord[] = [];
  const previousSlices = new Map(db.listSlices(repoId).map((s) => [s.domain, s]));

  for (const [domain, data] of groups.entries()) {
    const sortedFiles = [...data.files].sort();
    const hashes: string[] = [];

    for (const rel of sortedFiles) {
      try {
        const content = await fs.readFile(path.join(repoPath, rel), 'utf8');
        hashes.push(`${rel}:${sha256(content)}`);
      } catch {
        hashes.push(`${rel}:missing`);
      }
    }
    const treeSha = sha256(hashes.join('\n'));
    const prev = previousSlices.get(domain);
    const unchanged = prev && prev.treeSha === treeSha && prev.status === 'completed';

    const sliceId = `${repoId}:slice:${domain}`;
    const record = db.upsertSlice({
      id: sliceId,
      repoId,
      jobId,
      name: `${domain} (${sortedFiles.length} files)`,
      domain,
      files: sortedFiles,
      treeSha,
      status: unchanged ? 'completed' : 'pending',
      riskScore: data.riskWeight,
      summary: unchanged ? prev.summary : null
    });
    persisted.push(record);
  }

  return persisted.sort((a, b) => b.riskScore - a.riskScore);
}
