import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mapSeverityToTier, type ReviewFinding } from '../types/review.js';
import { resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface MigrationTableState {
  table: string;
  columns: Map<string, string>; // colName -> type hint
  rlsEnabled: boolean;
  policyCount: number;
  droppedColumns: Set<string>;
  lastModifiedFile: string;
  lastModifiedLine: number;
}

export interface MigrationReplayResult {
  migrationsReplayed: number;
  tables: Record<string, { columns: string[]; rlsEnabled: boolean; policyCount: number; droppedColumns: string[] }>;
  findings: ReviewFinding[];
}

function makeMigrationId(seed: string): string {
  return `mig-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 10)}`;
}

/**
 * Pillar 4: Sequential Migration Replay Schema Builder.
 * Chronologically replays SQL migrations (`CREATE TABLE`, `ALTER TABLE ADD/DROP/RENAME COLUMN`,
 * `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`), Prisma schemas & Drizzle pgTable definitions,
 * catching nonexistent column references (`profile.phone_number` vs `phone`) and unprotected RLS tables.
 */
export async function runMigrationReplayAudit(options: {
  repoPath: string;
  files: string[];
}): Promise<MigrationReplayResult> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const findings: ReviewFinding[] = [];
  const tableMap = new Map<string, MigrationTableState>();

  const migrationFiles = options.files
    .map(toPosixPath)
    .filter((f) => /\.(sql|prisma)$/i.test(f) || /(?:^|\/)(?:schema|drizzle)[^/]*\.ts$/i.test(f))
    .sort((a, b) => a.localeCompare(b));

  let migrationsReplayed = 0;

  const ensureTable = (table: string, file: string, line: number): MigrationTableState => {
    const clean = table.replace(/^public\./i, '').toLowerCase();
    let t = tableMap.get(clean);
    if (!t) {
      t = {
        table: clean,
        columns: new Map(),
        rlsEnabled: false,
        policyCount: 0,
        droppedColumns: new Set(),
        lastModifiedFile: file,
        lastModifiedLine: line
      };
      tableMap.set(clean, t);
    } else {
      t.lastModifiedFile = file;
      t.lastModifiedLine = line;
    }
    return t;
  };

  for (const rel of migrationFiles) {
    const content = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8').catch(() => '');
    if (!content) continue;
    migrationsReplayed++;

    if (rel.endsWith('.sql')) {
      // CREATE TABLE
      const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([A-Za-z0-9_.]+)["`\]]?\s*\(([\s\S]*?)\);/gi;
      for (const m of content.matchAll(createRe)) {
        const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
        const tbl = ensureTable(m[1]!, rel, line);
        const bodyLines = (m[2] ?? '').split(/\r?\n/);
        for (const bl of bodyLines) {
          const tr = bl.trim();
          if (!tr || /^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|CHECK|--)/i.test(tr)) continue;
          const parts = tr.split(/\s+/);
          const col = parts[0]?.replace(/["`,]/g, '');
          const colType = parts[1]?.replace(/[,;]/g, '') ?? 'unknown';
          if (col && /^[A-Za-z_][A-Za-z0-9_]*$/.test(col)) {
            tbl.columns.set(col, colType);
            tbl.droppedColumns.delete(col);
          }
        }
      }

      // DROP TABLE
      const dropTblRe = /DROP\s+TABLE\s+(IF\s+EXISTS\s+)?["`[]?([A-Za-z0-9_.]+)["`\]]?/gi;
      for (const m of content.matchAll(dropTblRe)) {
        const hasIfExists = Boolean(m[1]);
        const tblName = m[2]!.replace(/^public\./i, '').toLowerCase();
        tableMap.delete(tblName);
        if (!hasIfExists && !/(?:down|rollback)/i.test(rel)) {
          const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
          findings.push({
            id: makeMigrationId(`drop-tbl:${rel}:${line}:${tblName}`),
            severity: 'high',
            tier: mapSeverityToTier('high'),
            confidence: 0.9,
            category: 'migration-drift',
            title: `[CP-MIG-DESTRUCTIVE] Unguarded destructive DROP TABLE "${tblName}" without IF EXISTS`,
            body: `Forward migration \`${rel}:${line}\` executes an unconditional \`DROP TABLE ${tblName}\` without \`IF EXISTS\` or archive guard, risking irreversible production data loss and failed replays.`,
            file: rel,
            line_start: line,
            line_end: line,
            source: 'ast',
            rule_id: 'CP-MIG-DESTRUCTIVE',
            blast_radius: { risk_score: 78, direct_callers: [], affected_tests: [], impacted_files: [rel] },
            recommendation: `Archive or verify table state before dropping and use \`DROP TABLE IF EXISTS ${tblName}\` in idempotent migrations.`,
            status: 'open'
          });
        }
      }

      // ALTER TABLE ADD/DROP/RENAME COLUMN
      const alterRe = /ALTER\s+TABLE\s+(?:ONLY\s+)?["`[]?([A-Za-z0-9_.]+)["`\]]?\s+([\s\S]*?);/gi;
      for (const m of content.matchAll(alterRe)) {
        const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
        const tbl = ensureTable(m[1]!, rel, line);
        const stmt = m[2] ?? '';

        if (/ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(stmt)) {
          tbl.rlsEnabled = true;
        }
        for (const addM of stmt.matchAll(/ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([A-Za-z0-9_]+)["`\]]?\s+([A-Za-z0-9_()]+)/gi)) {
          tbl.columns.set(addM[1]!, addM[2] ?? 'unknown');
          tbl.droppedColumns.delete(addM[1]!);
        }
        for (const dropM of stmt.matchAll(/DROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?["`[]?([A-Za-z0-9_]+)["`\]]?/gi)) {
          tbl.columns.delete(dropM[1]!);
          tbl.droppedColumns.add(dropM[1]!);
        }
        for (const renM of stmt.matchAll(/RENAME\s+(?:COLUMN\s+)?["`[]?([A-Za-z0-9_]+)["`\]]?\s+TO\s+["`[]?([A-Za-z0-9_]+)["`\]]?/gi)) {
          const oldCol = renM[1]!;
          const newCol = renM[2]!;
          const existingType = tbl.columns.get(oldCol) ?? 'unknown';
          tbl.columns.delete(oldCol);
          tbl.droppedColumns.add(oldCol);
          tbl.columns.set(newCol, existingType);
        }
      }

      // CREATE POLICY
      const policyRe = /CREATE\s+POLICY\s+[^O]+\s+ON\s+["`[]?([A-Za-z0-9_.]+)["`\]]?/gi;
      for (const m of content.matchAll(policyRe)) {
        const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
        const tbl = ensureTable(m[1]!, rel, line);
        tbl.policyCount++;
      }
    } else if (rel.endsWith('.prisma')) {
      const modelRe = /model\s+([A-Za-z0-9_]+)\s*\{([\s\S]*?)\}/g;
      for (const m of content.matchAll(modelRe)) {
        const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
        const tbl = ensureTable(m[1]!, rel, line);
        for (const bl of (m[2] ?? '').split(/\r?\n/)) {
          const tr = bl.trim();
          if (!tr || tr.startsWith('//') || tr.startsWith('@@')) continue;
          const parts = tr.split(/\s+/);
          if (parts[0] && /^[A-Za-z_][A-Za-z0-9_]*$/.test(parts[0])) {
            tbl.columns.set(parts[0], parts[1] ?? 'unknown');
          }
        }
      }
    } else if (rel.endsWith('.ts')) {
      const pgTblRe = /pgTable\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*\{([\s\S]*?)\}\s*\)/g;
      for (const m of content.matchAll(pgTblRe)) {
        const line = content.slice(0, m.index ?? 0).split(/\r?\n/).length;
        const tbl = ensureTable(m[1]!, rel, line);
        for (const colM of (m[2] ?? '').matchAll(/([A-Za-z0-9_]+)\s*:\s*([A-Za-z0-9_]+)/g)) {
          tbl.columns.set(colM[1]!, colM[2]!);
        }
      }
    }
  }

  // Flag Supabase/SQL tables that have no RLS policies when other migrations enable RLS
  const repoUsesRls = Array.from(tableMap.values()).some((t) => t.rlsEnabled || t.policyCount > 0);
  if (repoUsesRls) {
    for (const tbl of tableMap.values()) {
      if (!tbl.rlsEnabled && !/^(schema_migrations|_prisma_migrations)$/i.test(tbl.table)) {
        findings.push({
          id: makeMigrationId(`no-rls:${tbl.table}:${tbl.lastModifiedFile}`),
          severity: 'high',
          tier: mapSeverityToTier('high'),
          confidence: 0.88,
          category: 'security',
          title: `[Migration Replay] Table "${tbl.table}" lacks ENABLE ROW LEVEL SECURITY`,
          body: `After chronological migration replay across ${migrationsReplayed} schema file(s), table \`${tbl.table}\` still has RLS disabled despite other tables enforcing Row-Level Security.`,
          file: tbl.lastModifiedFile,
          line_start: tbl.lastModifiedLine,
          line_end: tbl.lastModifiedLine,
          source: 'ast',
          rule_id: 'CP-MIGRATION-NO-RLS',
          cwe: 'CWE-284',
          blast_radius: { risk_score: 82, direct_callers: [], affected_tests: [], impacted_files: [] },
          recommendation: `Add \`ALTER TABLE ${tbl.table} ENABLE ROW LEVEL SECURITY;\` and explicit \`CREATE POLICY\` rules.`,
          status: 'open'
        });
      }
    }
  }

  // Check TypeScript/JS files querying dropped/renamed/wrong columns (e.g. `profiles.phone_number` after replay!)
  const codeFiles = options.files
    .map(toPosixPath)
    .filter((f) => /\.(ts|tsx|js|jsx)$/i.test(f) && !/(?:__tests__|tests?|\.test\.|\.spec\.)/i.test(f));

  if (tableMap.size > 0) {
    for (const rel of codeFiles.slice(0, 400)) {
      const text = await fs.readFile(safeResolveInside(safeRoot, rel), 'utf8').catch(() => '');
      if (!text) continue;
      for (const tbl of tableMap.values()) {
        const singular = tbl.table.replace(/s$/i, '');
        if (!text.toLowerCase().includes(tbl.table) && !text.toLowerCase().includes(singular)) continue;

        // 1. Direct usage of dropped/renamed column (including `(table as any).col` casts and Supabase `.select`/`.eq` filters)
        for (const dropped of tbl.droppedColumns) {
          const m = new RegExp(
            `(?:\\b(?:${tbl.table}|${singular}|row|record|data)(?:\\s+as\\s+[A-Za-z0-9_<>\\[\\]|& ]+)?\\)?\\s*\\.\\s*${dropped}\\b|\\.(?:select|eq|neq|order|gt|lt)\\s*\\(\\s*['"\`][^'"\`]*\\b${dropped}\\b)`,
            'i'
          ).exec(text);
          if (m) {
            const line = text.slice(0, m.index).split(/\r?\n/).length;
            findings.push({
              id: makeMigrationId(`dropped-col:${rel}:${line}:${tbl.table}:${dropped}`),
              severity: 'critical',
              tier: mapSeverityToTier('critical'),
              confidence: 0.94,
              category: 'migration-drift',
              title: `[Migration Replay] Code accesses dropped/renamed column "${tbl.table}.${dropped}"`,
              body: `\`${rel}:${line}\` references \`${dropped}\`, which was dropped or renamed in chronological schema replay (current columns: ${Array.from(tbl.columns.keys()).slice(0, 8).join(', ')}).`,
              file: rel,
              line_start: line,
              line_end: line,
              source: 'ast',
              rule_id: 'CP-MIGRATION-DROPPED-COL',
              blast_radius: { risk_score: 88, direct_callers: [], affected_tests: [], impacted_files: [tbl.lastModifiedFile] },
              recommendation: `Update \`${rel}:${line}\` to match the live replayed columns on \`${tbl.table}\`.`,
              status: 'open'
            });
          }
        }

        // 2. Column name stem mismatch on `.from('table').select('...')` or property access like `profile.phone_number` vs `phone`
        for (const col of tbl.columns.keys()) {
          if (col.length < 3 || ['id', 'created_at', 'updated_at'].includes(col)) continue;
          const prefixMatchRe = new RegExp(
            `\\b(?:${tbl.table}|${singular})(?:\\s+as\\s+[A-Za-z0-9_<>\\[\\]|& ]+)?\\)?\\s*\\.\\s*(${col}_[a-z0-9_]+)\\b`,
            'i'
          );
          const pm = prefixMatchRe.exec(text);
          if (pm?.[1] && !tbl.columns.has(pm[1])) {
            const line = text.slice(0, pm.index).split(/\r?\n/).length;
            findings.push({
              id: makeMigrationId(`col-mismatch:${rel}:${line}:${tbl.table}:${pm[1]}`),
              severity: 'high',
              tier: mapSeverityToTier('high'),
              confidence: 0.9,
              category: 'migration-drift',
              title: `[Migration Replay] Nonexistent column "${pm[1]}" on "${tbl.table}" (actual: "${col}")`,
              body: `\`${rel}:${line}\` accesses \`${pm[1]}\` on \`${tbl.table}\`, but replayed DB schema defines \`${col}\`.`,
              file: rel,
              line_start: line,
              line_end: line,
              source: 'ast',
              rule_id: 'CP-MIGRATION-COL-MISMATCH',
              blast_radius: { risk_score: 84, direct_callers: [], affected_tests: [], impacted_files: [tbl.lastModifiedFile] },
              recommendation: `Replace \`${pm[1]}\` with live schema column \`${col}\`.`,
              status: 'open'
            });
          }
        }
      }
    }
  }

  const tablesSummary: MigrationReplayResult['tables'] = {};
  for (const [k, v] of tableMap.entries()) {
    tablesSummary[k] = {
      columns: Array.from(v.columns.keys()),
      rlsEnabled: v.rlsEnabled,
      policyCount: v.policyCount,
      droppedColumns: Array.from(v.droppedColumns)
    };
  }

  return {
    migrationsReplayed,
    tables: tablesSummary,
    findings
  };
}
