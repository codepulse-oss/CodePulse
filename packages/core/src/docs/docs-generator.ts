import fs from 'node:fs/promises';
import path from 'node:path';
import type { ByokAiClient } from '../ai/provider.js';
import type { CodePulseDatabase } from '../db/database.js';
import { TreeSitterGraphIndexer } from '../graph/tree-sitter-indexer.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, writeFileAtomic } from '../utils/platform.js';
import { buildAndPersistSemanticSlices } from '../audit/semantic-slices.js';

export interface GeneratedProjectDocs {
  architectureMd: string;
  apiCatalogMd: string;
  databaseErdMd: string;
  rbacMatrixMd: string;
  sequenceDiagramMd: string;
  writtenFiles: string[];
}

function sanitizeMermaidId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `n_${cleaned || 'node'}`;
}

function sanitizeMermaidLabel(raw: string): string {
  return String(raw || '')
    .replace(/\r?\n/g, ' ')
    .replace(/"/g, "'")
    .replace(/`/g, "'")
    .replace(/\[/g, '&#91;')
    .replace(/\]/g, '&#93;')
    .replace(/\(/g, '&#40;')
    .replace(/\)/g, '&#41;')
    .replace(/;/g, ',')
    .trim();
}

function sanitizeMermaidSeqText(raw: string): string {
  return (
    String(raw || '')
      .replace(/\r?\n/g, ' ')
      .replace(/[[\](){};`<>#"]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'step'
  );
}

/**
 * Generate full project documentation (`ARCHITECTURE.md`, API endpoint catalog,
 * Database ERD/table matrix, Auth/RBAC permission matrix, and Mermaid diagrams)
 * grounded directly in the AST Knowledge Graph.
 */
export async function generateProjectDocs(options: {
  db: CodePulseDatabase;
  repoId: string;
  repoPath: string;
  repoName: string;
  outputDir?: string;
  aiClient?: ByokAiClient;
}): Promise<GeneratedProjectDocs> {
  const { db, repoId, repoPath, repoName, outputDir, aiClient } = options;
  const indexer = new TreeSitterGraphIndexer(db);
  await indexer.indexRepository(repoId, repoPath);

  const nodes = db.getAstNodesForRepo(repoId);
  const edges = db.getAstEdgesForRepo(repoId);
  const files = Array.from(new Set(nodes.map((n) => n.file)));
  const slices = await buildAndPersistSemanticSlices({ db, repoId, repoPath, jobId: null, files, astNodes: nodes });

  const routes = nodes.filter((n) => n.kind === 'route');
  const tables = nodes.filter((n) => n.kind === 'sql_table');
  const authNodes = nodes.filter((n) => /(auth|rbac|permission|role|guard|session|jwt)/i.test(`${n.file} ${n.name}`));

  // 1. ARCHITECTURE.md
  let overviewNote = `Automatically generated from ${files.length} indexed source files, ${nodes.length} AST symbols, and ${edges.length} call/import edges.`;
  if (aiClient?.isConfigured()) {
    try {
      const aiRes = await aiClient.complete({
        systemPrompt: 'Write a crisp 2-paragraph architectural overview for ARCHITECTURE.md based strictly on the provided slices and routes.',
        userPrompt: JSON.stringify({
          repoName,
          slices: slices.map((s) => ({ domain: s.domain, count: s.files.length, sample: s.files.slice(0, 5) })),
          routes: routes.map((r) => r.name).slice(0, 20),
          tables: tables.map((t) => t.name).slice(0, 20)
        }),
        temperature: 0.2
      });
      if (aiRes.text.trim()) overviewNote = maskSecrets(aiRes.text.trim());
    } catch {
      // Keep deterministic overview
    }
  }

  const archLines: string[] = [
    `# ${repoName} — Architecture & System Overview`,
    '',
    overviewNote,
    '',
    '## Semantic Feature Map',
    '',
    '| Domain | Files | Risk Score | Sample Modules |',
    '| --- | ---: | ---: | --- |',
    ...slices.map(
      (s) => `| \`${s.domain}\` | ${s.files.length} | ${s.riskScore}/100 | ${s.files.slice(0, 3).map((f) => `\`${f}\``).join(', ')} |`
    ),
    '',
    '## Component Dependency Diagram',
    '',
    '```mermaid',
    'flowchart TD',
    ...slices.map((s) => {
      const nid = sanitizeMermaidId(s.domain);
      return `  ${nid}["${sanitizeMermaidLabel(`${s.domain} (${s.files.length} files)`)}"]`;
    }),
    ...slices
      .filter((s) => s.files.length > 0)
      .map((s) => {
        const nid = sanitizeMermaidId(s.domain);
        const target = sanitizeMermaidLabel(s.files[0] ?? '');
        const domTip = sanitizeMermaidLabel(`Jump to ${s.domain}`);
        return `  click ${nid} call codepulseOpenFromDiagram("${target}") "${domTip}"`;
      })
  ];

  // Add cross-slice edges derived from AST imports
  const fileToDomain = new Map<string, string>();
  for (const s of slices) {
    for (const f of s.files) fileToDomain.set(f, s.domain);
  }
  const seenSliceEdges = new Set<string>();
  for (const edge of edges) {
    if (edge.kind !== 'imports') continue;
    const srcDom = fileToDomain.get(edge.file);
    if (!srcDom) continue;
    for (const [targetFile, tgtDom] of fileToDomain) {
      if (srcDom === tgtDom) continue;
      const base = path.basename(targetFile, path.extname(targetFile));
      if (edge.targetName.endsWith(base)) {
        const key = `${srcDom}->${tgtDom}`;
        if (!seenSliceEdges.has(key)) {
          seenSliceEdges.add(key);
          archLines.push(`  ${sanitizeMermaidId(srcDom)} --> ${sanitizeMermaidId(tgtDom)}`);
        }
      }
    }
  }
  archLines.push('```', '');

  // 2. API Endpoint Catalog
  const apiLines: string[] = [
    `# ${repoName} — API Endpoint Catalog`,
    '',
    routes.length === 0
      ? 'No HTTP route registrations detected via AST scan.'
      : '| Endpoint | File | Line |',
    ...(routes.length > 0 ? ['| --- | --- | ---: |'] : []),
    ...routes.map((r) => `| \`${r.name}\` | \`${r.file}\` | ${r.lineStart} |`),
    ''
  ];

  // 3. Database ERD & Table Matrix
  const dbLines: string[] = [
    `# ${repoName} — Database Schema & ERD`,
    '',
    tables.length === 0
      ? 'No SQL `CREATE TABLE` definitions detected.'
      : '| Table | Migration / Schema File | Line |',
    ...(tables.length > 0 ? ['| --- | --- | ---: |'] : []),
    ...tables.map((t) => `| \`${t.name}\` | \`${t.file}\` | ${t.lineStart} |`),
    ''
  ];
  // Add interactive clickable ERD nodes for tables with real SQL/Prisma columns
  if (tables.length > 0) {
    const fileCache = new Map<string, string>();
    const extractTableColumns = async (tbl: { name: string; file: string; lineStart: number; signature?: string }): Promise<string[]> => {
      let src = fileCache.get(tbl.file);
      if (src === undefined) {
        src = await fs.readFile(safeResolveInside(repoPath, tbl.file), 'utf8').catch(() => '');
        fileCache.set(tbl.file, src);
      }
      const cols: string[] = [];
      const windowText =
        src
          .split(/\r?\n/)
          .slice(Math.max(0, tbl.lineStart - 1), tbl.lineStart + 45)
          .join('\n') ||
        tbl.signature ||
        '';
      const parenStart = windowText.indexOf('(');
      const block = parenStart >= 0 ? windowText.slice(parenStart + 1, windowText.indexOf(');') > parenStart ? windowText.indexOf(');') : parenStart + 1800) : windowText;
      for (const rawLine of block.split(/\r?\n|,/)) {
        const clean = rawLine.trim().replace(/["`]/g, '');
        if (!clean || /^(?:PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK|INDEX|KEY|\))/i.test(clean)) continue;
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z0-9_]+)/.exec(clean);
        if (!m) continue;
        const colName = sanitizeMermaidId(m[1]!);
        const rawType = m[2]!.toLowerCase();
        const erdType = /int|serial|num|real|float|double|dec/.test(rawType)
          ? 'int'
          : /bool/.test(rawType)
            ? 'boolean'
            : /time|date/.test(rawType)
              ? 'datetime'
              : 'string';
        const tag = /PRIMARY\s+KEY/i.test(clean) || colName === 'id' ? ' PK' : /REFERENCES|_id$/i.test(clean) ? ' FK' : '';
        if (!cols.some((c) => c.includes(` ${colName}`))) {
          cols.push(`    ${erdType} ${colName}${tag}`);
        }
        if (cols.length >= 12) break;
      }
      return cols.length > 0 ? cols : ['    string id PK'];
    };

    dbLines.push('```mermaid', 'erDiagram');
    for (const t of tables.slice(0, 25)) {
      dbLines.push(`  ${sanitizeMermaidId(t.name)} {`);
      const cols = await extractTableColumns(t);
      dbLines.push(...cols);
      dbLines.push('  }');
    }
    dbLines.push('```', '');
  }

  // Auto-generate live Request Flow Sequence Diagram from AST call chains
  const seqLines: string[] = [
    `# ${repoName} — Request Call Sequence Diagram`,
    '',
    '```mermaid',
    'sequenceDiagram',
    '  autonumber',
    '  participant Client',
    '  participant Route as HTTP Route',
    '  participant Service as Handler / Service',
    '  participant Store as Data Store'
  ];

  const routeFlows = routes.slice(0, 6);
  const callsByFile = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== 'calls') continue;
    const arr = callsByFile.get(e.file) ?? [];
    arr.push(e.targetName);
    callsByFile.set(e.file, arr);
  }
  if (routeFlows.length > 0) {
    for (const r of routeFlows) {
      const callees = (callsByFile.get(r.file) ?? []).slice(0, 3);
      const svc = callees.find((c) => !/(query|execute|select|insert|update|delete|db|sql)/i.test(c)) ?? path.basename(r.file, path.extname(r.file));
      const storeCall = callees.find((c) => /(query|execute|select|insert|update|delete|db|sql|save|find)/i.test(c)) ?? (tables[0]?.name ? `sql:${tables[0].name}` : 'Database');
      seqLines.push(`  Client->>Route: ${sanitizeMermaidSeqText(r.name)}`);
      seqLines.push(`  Route->>Service: ${sanitizeMermaidSeqText(svc)}`);
      seqLines.push(`  Service->>Store: ${sanitizeMermaidSeqText(storeCall)}`);
      seqLines.push(`  Store-->>Service: Result rows`);
      seqLines.push(`  Service-->>Client: JSON response`);
    }
  } else {
    const entryFiles = Array.from(new Set(nodes.map((n) => n.file))).slice(0, 4);
    for (const f of entryFiles) {
      const syms = nodes.filter((n) => n.file === f && n.kind !== 'module').slice(0, 2);
      const firstCall = (callsByFile.get(f) ?? [])[0] ?? 'process';
      seqLines.push(`  Client->>Route: ${sanitizeMermaidSeqText(path.basename(f))}`);
      seqLines.push(`  Route->>Service: ${sanitizeMermaidSeqText(syms[0]?.name ?? 'run')}`);
      seqLines.push(`  Service->>Store: ${sanitizeMermaidSeqText(firstCall)}`);
    }
  }
  seqLines.push('```', '');

  // Embed live sequence diagram inside ARCHITECTURE.md too so both files & UI get it
  archLines.push('## Live AST Request Flow Sequence', '', ...seqLines.slice(2));

  // 4. Auth / RBAC & Sensitive Data Exposure Matrix (Bearer-inspired)
  const exposureRows: string[] = [];
  for (const t of tables.slice(0, 20)) {
    const colText = `${t.name} ${t.signature ?? ''}`;
    const classes: string[] = [];
    if (/(?:email|phone|ssn|address|dob|passport|national_id|user)/i.test(colText)) classes.push('PII');
    if (/(?:card|pan|cvv|iban|stripe|billing|payment|bank|salary)/i.test(colText)) classes.push('PCI');
    if (/(?:patient|diagnosis|medical|hipaa|health|prescription|lab)/i.test(colText)) classes.push('PHI');
    if (/(?:password|secret|token|hash|salt|api_key|private_key)/i.test(colText)) classes.push('CREDENTIAL');
    if (classes.length === 0) classes.push('INTERNAL');
    const matchingRoute = routes.find((r) => colText.toLowerCase().includes(path.basename(r.file, path.extname(r.file)).toLowerCase()));
    const guarded = matchingRoute ? authNodes.some((a) => a.file === matchingRoute.file) : false;
    const postureLabel = !matchingRoute ? 'No Direct Route' : guarded ? 'Protected' : 'Review Auth';
    exposureRows.push(`| \`${t.name}\` | \`${classes.join(', ')}\` | \`${t.file}\` | ${matchingRoute ? `\`${matchingRoute.name}\`` : 'N/A'} | ${postureLabel} |`);
  }

  const rbacLines: string[] = [
    `# ${repoName} — Auth, RBAC & Sensitive Data Exposure Matrix`,
    '',
    '## Auth & Permission Guards',
    '',
    '| Guard / Symbol | Kind | File | Lines |',
    '| --- | --- | --- | --- |',
    ...authNodes.slice(0, 50).map((n) => `| \`${n.name}\` | \`${n.kind}\` | \`${n.file}\` | ${n.lineStart}-${n.lineEnd} |`),
    '',
    '## Sensitive Data Exposure Matrix (`PII` / `PCI` / `PHI` / `CREDENTIAL`)',
    '',
    '| Data Entity / Table | Sensitivity Class | Schema File | Linked API Route | Access Posture |',
    '| --- | --- | --- | --- | --- |',
    ...(exposureRows.length > 0 ? exposureRows : ['| _(No SQL/Prisma data tables indexed yet)_ | `-` | `-` | `-` | `-` |']),
    ''
  ];

  const architectureMd = maskSecrets(archLines.join('\n'));
  const apiCatalogMd = maskSecrets(apiLines.join('\n'));
  const databaseErdMd = maskSecrets(dbLines.join('\n'));
  const rbacMatrixMd = maskSecrets(rbacLines.join('\n'));
  const sequenceDiagramMd = maskSecrets(seqLines.join('\n'));

  const writtenFiles: string[] = [];
  if (outputDir) {
    const absOut = resolveSafeDirectory(outputDir);
    await fs.mkdir(absOut, { recursive: true });
    const docsMap: Array<[string, string]> = [
      ['ARCHITECTURE.md', architectureMd],
      ['API_CATALOG.md', apiCatalogMd],
      ['DATABASE_ERD.md', databaseErdMd],
      ['RBAC_MATRIX.md', rbacMatrixMd],
      ['SEQUENCE_FLOW.md', sequenceDiagramMd]
    ];
    for (const [name, content] of docsMap) {
      const target = safeResolveInside(absOut, name);
      await writeFileAtomic(target, content, absOut);
      writtenFiles.push(target);
    }
  }

  return {
    architectureMd,
    apiCatalogMd,
    databaseErdMd,
    rbacMatrixMd,
    sequenceDiagramMd,
    writtenFiles
  };
}

/**
 * Load persisted Markdown documentation files (`ARCHITECTURE.md`, `SEQUENCE_FLOW.md`,
 * `API_CATALOG.md`, `DATABASE_ERD.md`, `RBAC_MATRIX.md`) from disk cleanly if present.
 */
export async function loadCachedProjectDocs(docsDir: string): Promise<GeneratedProjectDocs | null> {
  const absDir = resolveSafeDirectory(docsDir);
  const tryRead = async (name: string) => {
    try {
      return await fs.readFile(safeResolveInside(absDir, name), 'utf8');
    } catch {
      return '';
    }
  };
  const [architectureMd, apiCatalogMd, databaseErdMd, rbacMatrixMd, sequenceDiagramMd] = await Promise.all([
    tryRead('ARCHITECTURE.md'),
    tryRead('API_CATALOG.md'),
    tryRead('DATABASE_ERD.md'),
    tryRead('RBAC_MATRIX.md'),
    tryRead('SEQUENCE_FLOW.md')
  ]);
  if (!architectureMd && !apiCatalogMd && !databaseErdMd && !rbacMatrixMd && !sequenceDiagramMd) {
    return null;
  }
  return {
    architectureMd,
    apiCatalogMd,
    databaseErdMd,
    rbacMatrixMd,
    sequenceDiagramMd,
    writtenFiles: []
  };
}
