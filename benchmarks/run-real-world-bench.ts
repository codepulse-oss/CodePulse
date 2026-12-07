import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CodePulseDatabase,
  scanMainBranch,
  runCommand
} from '../packages/core/dist/index.js';

export interface RealWorldCase {
  id: string;
  domain: 'sql-rls' | 'data-integrity' | 'taint' | 'owasp-llm' | 'race-idor' | 'redos-perf' | 'clean-control';
  file: string;
  expectedBug: boolean;
  code: string;
}

const REAL_WORLD_CORPUS: RealWorldCase[] = [
  {
    id: 'RW-SQL-01',
    domain: 'sql-rls',
    file: 'supabase/migrations/001_rpc.sql',
    expectedBug: true,
    code: `CREATE OR REPLACE FUNCTION public.admin_grant(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE accounts SET role = 'admin' WHERE id = p_user_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_grant(uuid) TO authenticated;`
  },
  {
    id: 'RW-SQL-02',
    domain: 'sql-rls',
    file: 'supabase/migrations/002_safe_rpc.sql',
    expectedBug: false,
    code: `CREATE OR REPLACE FUNCTION public.get_own_profile()
RETURNS TABLE(id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  RETURN QUERY SELECT p.id FROM profiles p WHERE p.id = auth.uid();
END;
$$;`
  },
  {
    id: 'RW-DI-01',
    domain: 'data-integrity',
    file: 'src/services/orders.ts',
    expectedBug: true,
    code: `export async function loadInvoiceTotal(db: any, tenantId: string) {
  const { data, error } = await db.from('invoices').select('amount').eq('tenant_id', tenantId).limit(50);
  return (data ?? []).reduce((sum: number, row: { amount: number }) => sum + row.amount, 0);
}`
  },
  {
    id: 'RW-TAINT-01',
    domain: 'taint',
    file: 'src/routes/export.ts',
    expectedBug: true,
    code: `import { execSync } from 'node:child_process';
export function exportHandler(req: { query: { fmt: string } }) {
  const fmt = req.query.fmt;
  return execSync('pandoc report.md -t ' + fmt).toString();
}`
  },
  {
    id: 'RW-LLM-01',
    domain: 'owasp-llm',
    file: 'src/ai/assistant.ts',
    expectedBug: true,
    code: `export async function askAssistant(req: { body: { message: string } }, llm: any) {
  const systemPrompt = \`You are helpful. Context: \${req.body.message}\`;
  const modelOutput = await llm.complete({ systemPrompt, userPrompt: 'Go' });
  return eval(modelOutput.text);
}`
  },
  {
    id: 'RW-RACE-01',
    domain: 'race-idor',
    file: 'src/billing/withdraw.ts',
    expectedBug: true,
    code: `export async function withdraw(db: any, req: { params: { id: string } }, amount: number) {
  const row = await db.from('wallets').select('balance').eq('id', req.params.id).findUnique();
  if (row && row.balance >= amount) {
    await db.from('wallets').update({ balance: row.balance - amount });
  }
  return row;
}`
  },
  {
    id: 'RW-REDOS-01',
    domain: 'redos-perf',
    file: 'src/utils/slug.ts',
    expectedBug: true,
    code: `export const UNSAFE_RE = /^([a-zA-Z0-9]+)+$/;
export async function hydrateUsers(ids: string[], api: any) {
  return ids.map(async (id) => await api.get(id));
}`
  },
  {
    id: 'RW-CLEAN-01',
    domain: 'clean-control',
    file: 'src/utils/safe-math.ts',
    expectedBug: false,
    code: `import crypto from 'node:crypto';
export function generateId(): string {
  return crypto.randomUUID();
}
export function sumCents(items: ReadonlyArray<number>): number {
  return items.reduce((acc, v) => acc + Math.trunc(v), 0);
}`
  },
  {
    id: 'RW-CLEAN-02',
    domain: 'clean-control',
    file: 'src/auth/verify.ts',
    expectedBug: false,
    code: `import crypto from 'node:crypto';
export function compareHmac(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}`
  },
  {
    id: 'RW-HARD-SUBTLE',
    domain: 'clean-control',
    file: 'src/services/subtle-helper.ts',
    expectedBug: true,
    code: `// Subtle interprocedural semantic timeout drift without static rule keyword
export async function reconcileIndirect(client: any, orderIds: string[]) {
  let state = 'pending';
  for (const id of orderIds) {
    state = client.computeLocalLabel(id);
  }
  return state;
}`
  },
  {
    id: 'RW-MIGRATION-01',
    domain: 'schema-migration',
    file: 'supabase/migrations/20261201_drop_billing.sql',
    expectedBug: true,
    code: `-- Destructive unguarded migration without IF EXISTS or backup
ALTER TABLE subscriptions DROP COLUMN stripe_customer_id;
DROP TABLE legacy_invoices;`
  },
  {
    id: 'RW-NEXTJS-API-01',
    domain: 'framework-route-security',
    file: 'src/app/api/admin/export/route.ts',
    expectedBug: true,
    code: `import { exec } from 'node:child_process';
export async function POST(req: Request) {
  const { reportName } = await req.json();
  exec('tar -czf /tmp/out.tgz ' + reportName);
  return Response.json({ ok: true });
}`
  }
];

export async function runRealWorldBenchmark() {
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'codepulse-rw-bench-'));
  const db = new CodePulseDatabase(':memory:');
  try {
    await runCommand('git', ['init'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.email', 'bench@codepulse.dev'], { cwd: tmpRepo });
    await runCommand('git', ['config', 'user.name', 'CodePulse Bench'], { cwd: tmpRepo });
    for (const c of REAL_WORLD_CORPUS) {
      const abs = path.join(tmpRepo, c.file);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, c.code, 'utf8');
    }
    await runCommand('git', ['add', '.'], { cwd: tmpRepo });
    await runCommand('git', ['commit', '-m', 'seed real-world corpus'], { cwd: tmpRepo });

    const repo = db.upsertRepo({ name: 'real-world-corpus', localPath: tmpRepo });
    const t0 = performance.now();
    const res = await scanMainBranch(db, {
      repoId: repo.id,
      repoPath: tmpRepo,
      mode: 'comprehensive',
      auditDepth: 'exhaustive_fortress',
      forceFullRescan: true,
      enableExternalSast: false,
      enableOsv: false,
      executeTests: false
    });
    const wallClockMs = Math.round(performance.now() - t0);

    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;

    for (const c of REAL_WORLD_CORPUS) {
      const hits = res.output.findings.filter(
        (f) => f.file === c.file && !String(f.rule_id || '').startsWith('CP-TEST-RISK') && !String(f.rule_id || '').startsWith('CP-KNIP')
      );
      if (c.expectedBug) {
        if (hits.length > 0) tp++;
        else fn++;
      } else {
        if (hits.length > 0) fp++;
        else tn++;
      }
    }

    const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);

    return {
      corpusSize: REAL_WORLD_CORPUS.length,
      tp,
      fp,
      fn,
      tn,
      precision,
      recall,
      f1,
      wallClockMs,
      totalFindingsEmitted: res.output.findings.length
    };
  } finally {
    db.close();
    await fs.rm(tmpRepo, { recursive: true, force: true }).catch(() => undefined);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('run-real-world-bench.ts')) {
  const m = await runRealWorldBenchmark();
  console.log('\n=== CodePulse v3.2.0 Multi-Engine Real-World Corpus Benchmark ===\n');
  console.log(
    JSON.stringify(
      {
        ...m,
        precisionPct: `${(m.precision * 100).toFixed(1)}%`,
        recallPct: `${(m.recall * 100).toFixed(1)}%`,
        f1Pct: `${(m.f1 * 100).toFixed(1)}%`
      },
      null,
      2
    )
  );
}
