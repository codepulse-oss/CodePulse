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
  writtenFiles: string[];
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
    ...slices.map((s) => `  ${s.domain.replace(/[^a-z0-9]/gi, '_')}["${s.domain} (${s.files.length} files)"]`)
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
          archLines.push(`  ${srcDom.replace(/[^a-z0-9]/gi, '_')} --> ${tgtDom.replace(/[^a-z0-9]/gi, '_')}`);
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
  if (tables.length > 0) {
    dbLines.push('```mermaid', 'erDiagram');
    for (const t of tables.slice(0, 25)) {
      dbLines.push(`  ${t.name.replace(/[^A-Za-z0-9_]/g, '_')} {`);
      dbLines.push('    string id PK');
      dbLines.push('  }');
    }
    dbLines.push('```', '');
  }

  // 4. Auth / RBAC Permission Matrix
  const rbacLines: string[] = [
    `# ${repoName} — Auth & RBAC Matrix`,
    '',
    '| Guard / Symbol | Kind | File | Lines |',
    '| --- | --- | --- | --- |',
    ...authNodes.slice(0, 50).map((n) => `| \`${n.name}\` | \`${n.kind}\` | \`${n.file}\` | ${n.lineStart}-${n.lineEnd} |`),
    ''
  ];

  const architectureMd = maskSecrets(archLines.join('\n'));
  const apiCatalogMd = maskSecrets(apiLines.join('\n'));
  const databaseErdMd = maskSecrets(dbLines.join('\n'));
  const rbacMatrixMd = maskSecrets(rbacLines.join('\n'));

  const writtenFiles: string[] = [];
  if (outputDir) {
    const absOut = resolveSafeDirectory(outputDir);
    await fs.mkdir(absOut, { recursive: true });
    const docsMap: Array<[string, string]> = [
      ['ARCHITECTURE.md', architectureMd],
      ['API_CATALOG.md', apiCatalogMd],
      ['DATABASE_ERD.md', databaseErdMd],
      ['RBAC_MATRIX.md', rbacMatrixMd]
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
    writtenFiles
  };
}
