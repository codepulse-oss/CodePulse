import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  mapSeverityToTier,
  type AstNodeRecord,
  type BlastRadiusQueryResult,
  type FindingCategory,
  type FindingSeverity,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

type PgParserModule = typeof import('@libpg-query/parser');
let pgParserLoadPromise: Promise<PgParserModule | null> | null = null;

async function ensurePgParserLoaded(): Promise<PgParserModule | null> {
  if (!pgParserLoadPromise) {
    pgParserLoadPromise = (async () => {
      try {
        const mod = await import('@libpg-query/parser');
        await mod.loadModule();
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return pgParserLoadPromise;
}

function isNonPostgresSqlDialect(sql: string): boolean {
  // Explicitly detect MySQL, SQLite PRAGMA, or MSSQL T-SQL batches that diverge from PG DDL
  if (/^\s*PRAGMA\s+/im.test(sql) || /\bAUTOINCREMENT\b/i.test(sql)) return true;
  if (/^\s*GO\s*$/im.test(sql) && /\b(?:NVARCHAR|DATETIME2|IDENTITY\s*\()/i.test(sql)) return true;
  if (/`[A-Za-z0-9_]+`/.test(sql) && /\bENGINE\s*=\s*InnoDB\b/i.test(sql)) return true;
  return false;
}

function isAstBoolTrue(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const obj = node as Record<string, unknown>;
  const aConst = obj.A_Const as { boolval?: { boolval?: boolean }; ival?: { ival?: number } } | undefined;
  if (aConst?.boolval?.boolval === true) return true;
  const aExpr = obj.A_Expr as { name?: Array<{ String?: { sval?: string } }>; lexpr?: unknown; rexpr?: unknown } | undefined;
  if (aExpr) {
    const op = aExpr.name?.[0]?.String?.sval;
    if (op === '=') {
      const l = (aExpr.lexpr as { A_Const?: { ival?: { ival?: number } } } | undefined)?.A_Const?.ival?.ival;
      const r = (aExpr.rexpr as { A_Const?: { ival?: { ival?: number } } } | undefined)?.A_Const?.ival?.ival;
      if (l !== undefined && r !== undefined && l === r) return true;
    }
  }
  return false;
}

function walkPlPgSqlDynExecs(node: unknown, out: Array<{ lineno: number; query: string }>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkPlPgSqlDynExecs(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const dyn = obj.PLpgSQL_stmt_dynexecute as
    | { lineno?: number; query?: { PLpgSQL_expr?: { query?: string } }; params?: unknown[] }
    | undefined;
  if (dyn) {
    const qText = String(dyn.query?.PLpgSQL_expr?.query ?? '');
    const hasConcat = /\|\|/.test(qText) || /\bformat\s*\(/i.test(qText);
    const hasSafeUsingOrEscape =
      (Array.isArray(dyn.params) && dyn.params.length > 0) ||
      /\bquote_(?:ident|literal|nullable)\s*\(/i.test(qText) ||
      /%[IL]/i.test(qText);
    if (hasConcat && !hasSafeUsingOrEscape) {
      out.push({ lineno: Math.max(1, Number(dyn.lineno ?? 1)), query: qText });
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') walkPlPgSqlDynExecs(val, out);
  }
}

export interface SqlRlsAuditOptions {
  repoPath: string;
  files: string[];
  astNodes?: AstNodeRecord[];
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
}

function lineNumberAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function makeFinding(
  ruleId: string,
  severity: FindingSeverity,
  category: FindingCategory,
  file: string,
  lineStart: number,
  title: string,
  body: string,
  recommendation: string,
  cwe: string,
  evidence?: string,
  blast?: BlastRadiusQueryResult
): ReviewFinding {
  const posix = toPosixPath(file);
  return {
    id: `sql-${crypto.createHash('sha1').update(`${ruleId}:${posix}:${lineStart}:${title}`).digest('hex').slice(0, 10)}`,
    severity,
    tier: mapSeverityToTier(severity),
    confidence: 0.9,
    category,
    title: `[${ruleId}] ${title}`,
    body,
    file: posix,
    line_start: Math.max(1, lineStart),
    line_end: Math.max(1, lineStart),
    source: 'sast',
    rule_id: ruleId,
    cwe,
    compliance_tags: ['SOC2-CC6.1', 'OWASP-A01'],
    blast_radius: {
      risk_score: blast?.riskScore ?? (severity === 'critical' ? 86 : 68),
      direct_callers: blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
      affected_tests: blast?.affectedTests ?? [],
      impacted_files: blast?.dependents ?? []
    },
    recommendation,
    ...(evidence ? { evidence: maskSecrets(evidence.trim().slice(0, 240)) } : {}),
    status: 'open'
  };
}

/**
 * Audit SQL migrations, Supabase/Postgres RPCs, RLS policies, multi-table transactions,
 * and fake failover telemetry patterns.
 */
export async function runSqlAndRlsAudit(options: SqlRlsAuditOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const findings: ReviewFinding[] = [];
  const seen = new Set<string>();

  const pushUnique = (f: ReviewFinding) => {
    const key = `${f.rule_id}:${f.file}:${f.line_start}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push(f);
    }
  };

  let hasPermissiveSqlRls = false;
  let permissiveRlsLocation: { file: string; line: number; snippet: string } | null = null;
  const appRbacFiles: Array<{ file: string; line: number; snippet: string }> = [];
  const createdTables = new Map<string, { file: string; line: number }>();
  const rlsEnabledTables = new Set<string>();
  const hasSqlFiles = options.files.some((rel) => toPosixPath(rel).toLowerCase().endsWith('.sql'));
  const pgParser = hasSqlFiles ? await ensurePgParserLoaded() : null;

  for (const rel of options.files) {
    const posix = toPosixPath(rel);
    if (/(?:^|\/)(?:node_modules|dist|build|__tests__|tests?|benchmarks?|fixtures?)\/|(?:\.test\.|\.spec\.)/i.test(posix)) continue;
    const ext = path.posix.extname(posix).toLowerCase();
    const isSql = ext === '.sql';
    const isCode = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.py', '.go'].includes(ext);
    if (!isSql && !isCode) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 400_000) continue;
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const blast = options.blastLookup?.(posix);

    if (isSql) {
      let astParsed = false;
      if (pgParser && !isNonPostgresSqlDialect(content)) {
        try {
          const parsed = pgParser.parseSync(content) as {
            stmts?: Array<{ stmt?: Record<string, unknown>; stmt_location?: number }>;
          };
          astParsed = Array.isArray(parsed?.stmts);
          for (const entry of parsed.stmts ?? []) {
            const stmt = entry.stmt;
            if (!stmt || typeof stmt !== 'object') continue;
            const stmtLoc = Math.max(0, Number(entry.stmt_location ?? 0));
            const line = lineNumberAt(content, stmtLoc);

            if (stmt.CreateStmt && typeof stmt.CreateStmt === 'object') {
              const cs = stmt.CreateStmt as { relation?: { relname?: string; relpersistence?: string } };
              const relName = cs.relation?.relname?.toLowerCase();
              const isTemp = cs.relation?.relpersistence === 't';
              if (relName && !isTemp && !/^(?:schema_migrations|_prisma_migrations|drizzle_migrations)$/i.test(relName)) {
                createdTables.set(relName, { file: posix, line });
              }
            }

            if (stmt.AlterTableStmt && typeof stmt.AlterTableStmt === 'object') {
              const ats = stmt.AlterTableStmt as {
                relation?: { relname?: string };
                cmds?: Array<{ AlterTableCmd?: { subtype?: string } }>;
              };
              const relName = ats.relation?.relname?.toLowerCase();
              if (
                relName &&
                (ats.cmds ?? []).some((c) => c.AlterTableCmd?.subtype === 'AT_EnableRowSecurity')
              ) {
                rlsEnabledTables.add(relName);
              }
            }

            if (stmt.CreatePolicyStmt && typeof stmt.CreatePolicyStmt === 'object') {
              const cps = stmt.CreatePolicyStmt as {
                policy_name?: string;
                table?: { relname?: string };
                roles?: Array<{ RoleSpec?: { roletype?: string; rolename?: string } }>;
                qual?: unknown;
                with_check?: unknown;
              };
              const tableName = cps.table?.relname ?? 'table';
              const roles = (cps.roles ?? []).map((r) =>
                r.RoleSpec?.roletype === 'ROLESPEC_PUBLIC' ? 'public' : (r.RoleSpec?.rolename ?? '').toLowerCase()
              );
              const isPublicRole = roles.length === 0 || roles.some((r) => r === 'public' || r === 'anon' || r === 'authenticated');
              const isAlwaysTrueQual = isAstBoolTrue(cps.qual) || isAstBoolTrue(cps.with_check);
              if (isAlwaysTrueQual && !roles.includes('service_role')) {
                hasPermissiveSqlRls = true;
                if (!permissiveRlsLocation) {
                  permissiveRlsLocation = {
                    file: posix,
                    line,
                    snippet: `CREATE POLICY ${cps.policy_name ?? ''} ON ${tableName} ... (${isPublicRole ? 'PUBLIC/broad role' : roles.join(',')}, constant true predicate)`
                  };
                }
              }
            }

            if (stmt.CreateFunctionStmt && typeof stmt.CreateFunctionStmt === 'object') {
              const cfs = stmt.CreateFunctionStmt as {
                funcname?: Array<{ String?: { sval?: string } }>;
                parameters?: Array<{ FunctionParameter?: { name?: string } }>;
                options?: Array<{ DefElem?: { defname?: string; arg?: Record<string, unknown> } }>;
              };
              const fnName =
                (cfs.funcname ?? [])
                  .map((p) => p.String?.sval)
                  .filter(Boolean)
                  .join('.') || 'rpc_function';
              const opts = cfs.options ?? [];
              const isSecDefiner = opts.some(
                (o) =>
                  o.DefElem?.defname === 'security' &&
                  (o.DefElem?.arg?.Boolean as { boolval?: boolean } | undefined)?.boolval === true
              );
              const hasSearchPathSet = opts.some(
                (o) =>
                  o.DefElem?.defname === 'set' &&
                  (o.DefElem?.arg?.VariableSetStmt as { name?: string } | undefined)?.name === 'search_path'
              );
              const langName = String(
                (
                  opts.find((o) => o.DefElem?.defname === 'language')?.DefElem?.arg?.String as
                    | { sval?: string }
                    | undefined
                )?.sval ?? ''
              ).toLowerCase();
              const paramNames = (cfs.parameters ?? [])
                .map((p) => p.FunctionParameter?.name ?? '')
                .filter(Boolean);
              const bodyRaw = String(
                (
                  (opts.find((o) => o.DefElem?.defname === 'as')?.DefElem?.arg?.List as
                    | { items?: Array<{ String?: { sval?: string } }> }
                    | undefined)?.items?.[0]?.String?.sval ?? ''
                )
              );

              if (isSecDefiner) {
                const trustsCallerParam =
                  paramNames.some((n) => /^(?:p_user_id|p_org_id|p_tenant_id|p_role|p_payload|payload)$/i.test(n)) &&
                  !/\bauth\.uid\(\)/i.test(bodyRaw);
                const grantsBroadExec = new RegExp(
                  `GRANT\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+${fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]{0,120}?TO\\s+(?:authenticated|anon|PUBLIC)`,
                  'i'
                ).test(content);

                if (!hasSearchPathSet || trustsCallerParam || grantsBroadExec) {
                  const reasons: string[] = [];
                  if (!hasSearchPathSet) reasons.push('missing `SET search_path = pg_catalog, public` (search_path hijack risk)');
                  if (trustsCallerParam) reasons.push('trusts caller-supplied identity/role parameter without checking `auth.uid()`');
                  if (grantsBroadExec) reasons.push('explicitly grants `EXECUTE` to `authenticated`/`anon`/`PUBLIC`');
                  pushUnique(
                    makeFinding(
                      'CP-SQL-RPC-001',
                      'critical',
                      'security',
                      posix,
                      line,
                      `Privilege-escalation risk in SECURITY DEFINER RPC "${fnName}"`,
                      `PostgreSQL AST audit for \`${fnName}\` (` +
                        `SECURITY DEFINER): ${reasons.join('; ')}.`,
                      'Pin `SET search_path = pg_catalog, public`, derive user identity strictly from `auth.uid()`, and revoke `PUBLIC` execute privileges.',
                      'CWE-863',
                      content.slice(stmtLoc, stmtLoc + 220),
                      blast
                    )
                  );
                }
              }

              if ((langName === 'plpgsql' || /\bEXECUTE\b/i.test(bodyRaw)) && bodyRaw.trim()) {
                try {
                  const fnSlice = content.slice(stmtLoc, stmtLoc + Number(entry.stmt_location !== undefined ? 4000 : 4000));
                  const semiIdx = fnSlice.indexOf('$$;');
                  const fullFnSql = semiIdx > 0 ? fnSlice.slice(0, semiIdx + 3) : content;
                  const plAst = pgParser.parsePlPgSQLSync(fullFnSql);
                  const dynHits: Array<{ lineno: number; query: string }> = [];
                  walkPlPgSqlDynExecs(plAst, dynHits);
                  for (const hit of dynHits) {
                    pushUnique(
                      makeFinding(
                        'CP-SQL-DYN-001',
                        'critical',
                        'security',
                        posix,
                        Math.max(1, line + hit.lineno - 1),
                        `Dynamic PL/pgSQL EXECUTE concatenation SQL injection in "${fnName}"`,
                        `PL/pgSQL function \`${fnName}\` builds dynamic \`EXECUTE\` SQL via unescaped string concatenation (\`${hit.query.slice(0, 120)}\`).`,
                        'Use `EXECUTE ... USING param` parameterized placeholders or `format(\'... %I ... %L\', ident, val)` safely.',
                        'CWE-89',
                        hit.query,
                        blast
                      )
                    );
                  }
                } catch {
                  // Ignore partial PL/pgSQL snippet parse error cleanly
                }
              }
            }
          }
        } catch {
          astParsed = false;
        }
      }

      // 1. CP-SQL-UNIQ-001: Fragile single-column UNIQUE constraint on multi-tenant / workflow keys
      const uniqRe = /(?:CREATE\s+UNIQUE\s+INDEX\s+[^(\n]+ON\s+[^\s(]+\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)(?!\s*WHERE)|\b(payment_reference|payment_ref|order_code|invoice_number|slug|external_id|session_token|webhook_id)\b[^\n;]*\bUNIQUE\b)/gi;
      for (const m of content.matchAll(uniqRe)) {
        const snippet = m[0] ?? '';
        const colName = m[1] || m[2] || 'column';
        const contextWindow = content.slice(Math.max(0, (m.index ?? 0) - 220), (m.index ?? 0) + 220);
        const multiTenantTable = /\b(tenant_id|org_id|organization_id|workspace_id|status|deleted_at)\b/i.test(contextWindow);
        if (multiTenantTable && !/\(\s*(?:tenant_id|org_id|organization_id|workspace_id)\s*,/i.test(snippet)) {
          pushUnique(
            makeFinding(
              'CP-SQL-UNIQ-001',
              'medium',
              'migration-drift',
              posix,
              lineNumberAt(content, m.index ?? 0),
              `Fragile single-column UNIQUE index on "${colName}" in multi-tenant/soft-state table`,
              `Single-column UNIQUE constraint on \`${colName}\` without tenant/org scope or partial \`WHERE deleted_at IS NULL\` clause can cause cross-tenant collisions or block legitimate retries.`,
              `Use a composite \`UNIQUE (tenant_id, ${colName})\` or partial unique index scoped to active records.`,
              'CWE-284',
              snippet,
              blast
            )
          );
        }
      }

      if (!astParsed) {
        // Fallback regex checks ONLY when @libpg-query/parser could not parse (e.g., non-PG dialect / templated migration)
        const rpcBlockRe = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([A-Za-z0-9_."`]+)[\s\S]{0,1600}?SECURITY\s+DEFINER[\s\S]{0,1600}?(?:\$\$;|\$function\$;|END;)/gi;
        for (const m of content.matchAll(rpcBlockRe)) {
          const block = m[0] ?? '';
          const fnName = m[1] ?? 'rpc_function';
          const line = lineNumberAt(content, m.index ?? 0);
          const missingSearchPath = !/SET\s+search_path\s*=/i.test(block);
          const trustsCallerParam = /\b(p_user_id|p_org_id|p_tenant_id|p_role|p_payload|payload)\b/i.test(block) && !/\bauth\.uid\(\)/i.test(block);
          const grantsBroadExec = new RegExp(`GRANT\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+${fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]{0,120}?TO\\s+(?:authenticated|anon|PUBLIC)`, 'i').test(content);

          if (missingSearchPath || trustsCallerParam || grantsBroadExec) {
            const reasons: string[] = [];
            if (missingSearchPath) reasons.push('missing `SET search_path = public, pg_temp` (search_path hijack risk)');
            if (trustsCallerParam) reasons.push('trusts caller-supplied identity/role JSON parameter without checking `auth.uid()`');
            if (grantsBroadExec) reasons.push('explicitly grants `EXECUTE` to `authenticated`/`anon`/`PUBLIC`');
            pushUnique(
              makeFinding(
                'CP-SQL-RPC-001',
                'critical',
                'security',
                posix,
                line,
                `Privilege-escalation risk in SECURITY DEFINER RPC "${fnName}"`,
                `PostgreSQL function \`${fnName}\` uses \`SECURITY DEFINER\` and exhibits high-risk defects: ${reasons.join('; ')}.`,
                'Pin `SET search_path = pg_catalog, public`, derive user identity strictly from `auth.uid()` instead of caller parameters, and restrict `REVOKE ALL / GRANT EXECUTE`.',
                'CWE-863',
                block.slice(0, 220),
                blast
              )
            );
          }
        }

        const rlsRe = /CREATE\s+POLICY\s+[^\n;]+[\s\S]{0,280}?(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/gi;
        const rlsMatch = rlsRe.exec(content);
        if (rlsMatch && !/service_role/i.test(rlsMatch[0])) {
          hasPermissiveSqlRls = true;
          if (!permissiveRlsLocation) {
            permissiveRlsLocation = {
              file: posix,
              line: lineNumberAt(content, rlsMatch.index),
              snippet: rlsMatch[0]
            };
          }
        }
      }
    }

    if (isCode) {
      // Track API RBAC checks to cross-reference permissive RLS (`CP-SQL-RLS-001`)
      const rbacMatch = /\b(?:requireRole|checkRole|user\.role\s*===|session\.role\s*===|isAdmin\b|authorize\s*\()/i.exec(content);
      if (rbacMatch && /(?:route|controller|api|handler|endpoint)/i.test(posix)) {
        appRbacFiles.push({
          file: posix,
          line: lineNumberAt(content, rbacMatch.index),
          snippet: rbacMatch[0]
        });
      }

      // 4. CP-SQL-ATOM-001: Multi-table non-atomic sequential writes & fake failover telemetry
      const seqWritesRe = /((?:\.(?:from|table)\(['"][A-Za-z0-9_]+['"]\)[\s\S]{0,120}?\.(?:insert|update|upsert|delete)\([\s\S]{0,220}){2,})/g;
      for (const m of content.matchAll(seqWritesRe)) {
        const windowStr = m[0] ?? '';
        const localCtx = content.slice(Math.max(0, (m.index ?? 0) - 250), (m.index ?? 0) + windowStr.length + 120);
        if (!/\$transaction|BEGIN|COMMIT|sequelize\.transaction|trx\.|prisma\.\$transaction|\.rpc\(/i.test(localCtx)) {
          pushUnique(
            makeFinding(
              'CP-SQL-ATOM-001',
              'high',
              'concurrency',
              posix,
              lineNumberAt(content, m.index ?? 0),
              'Non-atomic multi-table write sequence lacks database transaction wrapper',
              'Multiple sequential `.insert()`/`.update()`/`.delete()` mutations run independently without a SQL transaction or atomic RPC. Partial failure mid-sequence leaves cross-table state corrupted.',
              'Wrap multi-table writes inside a single DB transaction (`db.$transaction` / `BEGIN...COMMIT` SQL RPC).',
              'CWE-362',
              windowStr.slice(0, 200),
              blast
            )
          );
        }
      }

      const fakeFailoverRe = /\bcatch\s*(?:\([^)]*\))?\s*\{[\s\S]{0,260}?(?:(?:return\b[\s\S]{0,60}|resolve\s*\()?(?:ok\s*:\s*true|status\s*:\s*['"](?:ok|healthy|success)['"]|failover(?:Used|Triggered)?\s*:\s*true))[\s\S]{0,120}?(?:return|resolve|;|\})/gi;
      for (const m of content.matchAll(fakeFailoverRe)) {
        pushUnique(
          makeFinding(
            'CP-SQL-ATOM-001',
            'high',
            'reliability',
            posix,
            lineNumberAt(content, m.index ?? 0),
            'Catch block masks runtime failure with synthetic success/failover telemetry',
            'Exception handler returns `{ ok: true }` / synthetic healthy failover telemetry after a failing operation instead of propagating or alerting degraded state.',
            'Propagate failures transparently or emit `{ ok: false, degraded: true }` telemetry so callers do not treat errors as committed writes.',
            'CWE-755',
            m[0],
            blast
          )
        );
      }
    }
  }

  // Report created PostgreSQL tables without ENABLE ROW LEVEL SECURITY when Supabase/RLS policies are present
  if (rlsEnabledTables.size > 0 || appRbacFiles.length > 0 || hasPermissiveSqlRls) {
    for (const [tableName, loc] of createdTables.entries()) {
      if (!rlsEnabledTables.has(tableName)) {
        pushUnique(
          makeFinding(
            'CP-SQL-RLS-002',
            'high',
            'auth',
            loc.file,
            loc.line,
            `PostgreSQL table "${tableName}" created without ENABLE ROW LEVEL SECURITY`,
            `Table \`${tableName}\` lacks an \`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY\` statement across scanned migrations.`,
            `Add \`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY;\` and explicit tenant/user ownership policies.`,
            'CWE-284',
            `CREATE TABLE ${tableName}`,
            options.blastLookup?.(loc.file)
          )
        );
      }
    }
  }

  // Correlate permissive SQL RLS vs app-layer RBAC (`CP-SQL-RLS-001`)
  if (hasPermissiveSqlRls && permissiveRlsLocation) {
    const rbacHint = appRbacFiles[0];
    pushUnique(
      makeFinding(
        'CP-SQL-RLS-001',
        rbacHint ? 'critical' : 'high',
        'auth',
        permissiveRlsLocation.file,
        permissiveRlsLocation.line,
        'Permissive SQL RLS policy (`USING (true)` / `WITH CHECK (true)`) bypasses API RBAC',
        rbacHint
          ? `RLS policy in \`${permissiveRlsLocation.file}:${permissiveRlsLocation.line}\` allows unrestricted row access, contradicting application RBAC enforced in \`${rbacHint.file}:${rbacHint.line}\`. Direct client/PostgREST callers bypass API middleware.`
          : `SQL Row-Level Security policy uses \`USING (true)\` or \`WITH CHECK (true)\` without role/tenant ownership predicate (\`auth.uid()\`).`,
        'Enforce tenant/user ownership predicates inside SQL RLS policies (`auth.uid() = user_id`) so defense-in-depth holds at the database boundary.',
        'CWE-284',
        permissiveRlsLocation.snippet,
        options.blastLookup?.(permissiveRlsLocation.file)
      )
    );
  }

  return findings;
}
