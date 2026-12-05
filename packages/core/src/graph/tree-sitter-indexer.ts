import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';
import ignore from 'ignore';
import type { AstEdgeRecord, AstNodeRecord, BlastRadiusQueryResult } from '../types/review.js';
import type { CodePulseDatabase } from '../db/database.js';
import { resolveSafeDirectory, safeResolveInside, sha256, toPosixPath } from '../utils/platform.js';

const require = createRequire(import.meta.url);

const EXT_TO_LANGUAGE: Record<string, { lang: string; wasm: string }> = {
  '.ts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.mts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.cts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.tsx': { lang: 'tsx', wasm: 'tree-sitter-tsx.wasm' },
  '.js': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.mjs': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.cjs': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.jsx': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.py': { lang: 'python', wasm: 'tree-sitter-python.wasm' },
  '.go': { lang: 'go', wasm: 'tree-sitter-go.wasm' },
  '.rs': { lang: 'rust', wasm: 'tree-sitter-rust.wasm' },
  '.java': { lang: 'java', wasm: 'tree-sitter-java.wasm' },
  '.cs': { lang: 'csharp', wasm: 'tree-sitter-c_sharp.wasm' },
  '.sql': { lang: 'sql', wasm: 'tree-sitter-sql.wasm' }
};

const DEFAULT_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'out',
  '.codepulse',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target'
]);

const SKIP_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.woff', '.woff2',
  '.ttf', '.eot', '.mp4', '.mp3', '.zip', '.tar', '.gz', '.pdf', '.wasm', '.lock'
]);

export interface IndexSummary {
  totalFilesScanned: number;
  reindexedFiles: number;
  removedFiles: number;
  skippedUnchanged: number;
  totalNodes: number;
  totalEdges: number;
}

export class TreeSitterGraphIndexer {
  private static initialized = false;
  private static initPromise: Promise<void> | null = null;
  private static languageCache = new Map<string, Parser.Language>();
  private static repoLocks = new Map<string, Promise<unknown>>();

  constructor(private readonly db: CodePulseDatabase) {}

  private static async ensureInit(): Promise<void> {
    if (TreeSitterGraphIndexer.initialized) return;
    if (!TreeSitterGraphIndexer.initPromise) {
      TreeSitterGraphIndexer.initPromise = (async () => {
        const wasmDir = process.env.CODEPULSE_WASM_DIR;
        if (wasmDir) {
          await Parser.init({
            locateFile: (scriptName: string) => path.join(wasmDir, scriptName)
          });
        } else {
          await Parser.init();
        }
        TreeSitterGraphIndexer.initialized = true;
      })().catch((err) => {
        TreeSitterGraphIndexer.initPromise = null;
        throw err;
      });
    }
    return TreeSitterGraphIndexer.initPromise;
  }

  private static resolveWasmDir(): string | null {
    if (process.env.CODEPULSE_WASM_DIR) {
      return process.env.CODEPULSE_WASM_DIR;
    }
    try {
      const pkgJsonPath = require.resolve('tree-sitter-wasms/package.json');
      return path.join(path.dirname(pkgJsonPath), 'out');
    } catch {
      return null;
    }
  }

  private static async loadLanguage(wasmName: string): Promise<Parser.Language | null> {
    const cached = TreeSitterGraphIndexer.languageCache.get(wasmName);
    if (cached) return cached;

    const wasmDir = TreeSitterGraphIndexer.resolveWasmDir();
    if (!wasmDir) return null;
    const wasmPath = path.join(wasmDir, wasmName);
    try {
      await fs.access(wasmPath);
      const lang = await Parser.Language.load(wasmPath);
      TreeSitterGraphIndexer.languageCache.set(wasmName, lang);
      return lang;
    } catch {
      return null;
    }
  }

  private async loadIgnoreMatcher(repoPath: string): Promise<ReturnType<typeof ignore>> {
    const safeRoot = resolveSafeDirectory(repoPath);
    const ig = ignore();
    for (const filename of ['.gitignore', '.codepulseignore']) {
      try {
        const target = safeResolveInside(safeRoot, filename);
        const content = await fs.readFile(target, 'utf8');
        ig.add(content);
      } catch {
        // Optional ignore file
      }
    }
    return ig;
  }

  private async walkSourceFiles(
    repoPath: string,
    ig: ReturnType<typeof ignore>,
    subDir = ''
  ): Promise<string[]> {
    const safeRoot = resolveSafeDirectory(repoPath);
    const absDir = subDir ? safeResolveInside(safeRoot, subDir) : safeRoot;
    const entries = await fs.readdir(absDir, { withFileTypes: true });
    const results: string[] = [];

    for (const entry of entries) {
      if (DEFAULT_IGNORE_DIRS.has(entry.name)) continue;
      const rel = toPosixPath(subDir ? path.join(subDir, entry.name) : entry.name);
      if (ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue;

      if (entry.isDirectory()) {
        results.push(...(await this.walkSourceFiles(repoPath, ig, rel)));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SKIP_EXTENSIONS.has(ext)) continue;
        if (EXT_TO_LANGUAGE[ext] || ext === '.sql' || ext === '.prisma') {
          results.push(rel);
        }
      }
    }
    return results;
  }

  /**
   * Incrementally index a repository using `web-tree-sitter` WASM grammars.
   * Serialized per `repoId` to avoid SQLite write collisions, yields cleanly to the event loop,
   * and supports cooperative `AbortSignal` cancellation.
   */
  async indexRepository(
    repoId: string,
    repoPath: string,
    onlyFiles?: string[],
    signal?: AbortSignal
  ): Promise<IndexSummary> {
    if (signal?.aborted) {
      throw new DOMException('AST indexing aborted', 'AbortError');
    }

    const previous = TreeSitterGraphIndexer.repoLocks.get(repoId) ?? Promise.resolve();
    let releaseLock: () => void = () => {};
    const myGate = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const chained = previous.catch(() => undefined).then(() => myGate);
    TreeSitterGraphIndexer.repoLocks.set(repoId, chained);

    await previous.catch(() => undefined);
    try {
      return await this.runIndexRepository(repoId, repoPath, onlyFiles, signal);
    } finally {
      releaseLock();
      if (TreeSitterGraphIndexer.repoLocks.get(repoId) === chained) {
        TreeSitterGraphIndexer.repoLocks.delete(repoId);
      }
    }
  }

  private async runIndexRepository(
    repoId: string,
    repoPath: string,
    onlyFiles?: string[],
    signal?: AbortSignal
  ): Promise<IndexSummary> {
    if (signal?.aborted) {
      throw new DOMException('AST indexing aborted', 'AbortError');
    }

    const safeRoot = resolveSafeDirectory(repoPath);
    await TreeSitterGraphIndexer.ensureInit();
    const ig = await this.loadIgnoreMatcher(safeRoot);
    const cache = this.db.getFileCacheMap(repoId);

    const candidateFiles = onlyFiles
      ? onlyFiles.map(toPosixPath)
      : await this.walkSourceFiles(safeRoot, ig);

    const candidateSet = new Set(candidateFiles);
    let reindexedFiles = 0;
    let skippedUnchanged = 0;
    let removedFiles = 0;

    if (!onlyFiles) {
      for (const cachedFile of cache.keys()) {
        if (!candidateSet.has(cachedFile)) {
          this.db.removeFileAst(repoId, cachedFile);
          removedFiles++;
        }
      }
    }

    const parser = new Parser();

    try {
      for (let i = 0; i < candidateFiles.length; i++) {
        if (signal?.aborted) {
          throw new DOMException('AST indexing aborted', 'AbortError');
        }
        if (i > 0 && i % 5 === 0) {
          await new Promise<void>((r) => setImmediate(r));
        }

        const relFile = candidateFiles[i]!;
        let content: string;
        try {
          const absFile = safeResolveInside(safeRoot, relFile);
          const stat = await fs.stat(absFile);
          if (!stat.isFile() || stat.size > 1_000_000) continue;
          content = await fs.readFile(absFile, 'utf8');
        } catch {
          if (cache.has(relFile)) {
            this.db.removeFileAst(repoId, relFile);
            removedFiles++;
          }
          continue;
        }

        const fileSha = sha256(content);
        if (cache.get(relFile) === fileSha) {
          skippedUnchanged++;
          continue;
        }

        const ext = path.extname(relFile).toLowerCase();
        const langMeta = EXT_TO_LANGUAGE[ext] ?? { lang: 'generic', wasm: '' };
        const language = langMeta.wasm ? await TreeSitterGraphIndexer.loadLanguage(langMeta.wasm) : null;

        let nodes: AstNodeRecord[] = [];
        let edges: AstEdgeRecord[] = [];

        if (language) {
          parser.setLanguage(language);
          const tree = parser.parse(content);
          if (tree) {
            ({ nodes, edges } = this.extractFromSyntaxTree(repoId, relFile, langMeta.lang, content, tree));
            tree.delete();
          }
        } else {
          ({ nodes, edges } = this.extractFallback(repoId, relFile, langMeta.lang, content));
        }

        this.db.replaceFileAst(repoId, relFile, fileSha, langMeta.lang, nodes, edges);
        reindexedFiles++;
      }
    } finally {
      parser.delete();
    }

    const allNodes = this.db.getAstNodesForRepo(repoId);
    const allEdges = this.db.getAstEdgesForRepo(repoId);

    return {
      totalFilesScanned: candidateFiles.length,
      reindexedFiles,
      removedFiles,
      skippedUnchanged,
      totalNodes: allNodes.length,
      totalEdges: allEdges.length
    };
  }

  private extractFromSyntaxTree(
    repoId: string,
    file: string,
    language: string,
    content: string,
    tree: Parser.Tree
  ): { nodes: AstNodeRecord[]; edges: AstEdgeRecord[] } {
    const nodes: AstNodeRecord[] = [];
    const edges: AstEdgeRecord[] = [];
    const isTestFile = /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:\.test\.|\.spec\.|_test\.)/i.test(file);

    const moduleNodeId = `${repoId}:${file}:module:1`;
    nodes.push({
      id: moduleNodeId,
      repoId,
      file,
      kind: isTestFile ? 'test' : 'module',
      name: path.basename(file),
      qualifiedName: file,
      lineStart: 1,
      lineEnd: Math.max(1, content.split(/\r?\n/).length),
      language
    });

    const lines = content.split(/\r?\n/);

    const visit = (node: Parser.SyntaxNode, currentScopeId: string) => {
      const type = node.type;
      let nextScopeId = currentScopeId;

      if (
        type === 'function_declaration' ||
        type === 'function_definition' ||
        type === 'method_definition' ||
        type === 'method_declaration' ||
        type === 'interface_declaration' ||
        type === 'class_declaration' ||
        type === 'class_definition' ||
        type === 'struct_item' ||
        type === 'function_item'
      ) {
        const nameNode = node.childForFieldName('name') ?? node.namedChildren.find((c) => c.type.includes('identifier'));
        const symbolName = nameNode?.text ?? 'anonymous';
        const lineStart = node.startPosition.row + 1;
        const lineEnd = node.endPosition.row + 1;
        const kind: AstNodeRecord['kind'] = type.includes('class') || type.includes('struct')
          ? 'class'
          : type.includes('interface')
            ? 'interface'
            : type.includes('method')
              ? 'method'
              : isTestFile
                ? 'test'
                : 'function';

        const nodeId = `${repoId}:${file}:${symbolName}:${lineStart}`;
        nodes.push({
          id: nodeId,
          repoId,
          file,
          kind,
          name: symbolName,
          qualifiedName: `${file}#${symbolName}`,
          lineStart,
          lineEnd,
          signature: lines[lineStart - 1]?.trim().slice(0, 160),
          language
        });
        nextScopeId = nodeId;

        // Check inheritance
        const superclass = node.childForFieldName('superclass') ?? node.namedChildren.find((c) => c.type === 'class_heritage' || c.type === 'extends_clause');
        if (superclass) {
          const target = superclass.text.replace(/^(extends|implements)\s+/, '').trim().split(/[\s,{<]/)[0];
          if (target) {
            edges.push({
              id: `${nodeId}:inherits:${target}:${lineStart}`,
              repoId,
              sourceNodeId: nodeId,
              targetName: target,
              kind: 'inherits',
              file,
              line: lineStart
            });
          }
        }
      } else if (type === 'lexical_declaration' || type === 'variable_declaration') {
        const declarator = node.namedChildren.find((c) => c.type === 'variable_declarator');
        const nameNode = declarator?.childForFieldName('name');
        const valueNode = declarator?.childForFieldName('value');
        if (nameNode && valueNode && (valueNode.type === 'arrow_function' || valueNode.type === 'function_expression')) {
          const symbolName = nameNode.text;
          const lineStart = node.startPosition.row + 1;
          const lineEnd = node.endPosition.row + 1;
          const nodeId = `${repoId}:${file}:${symbolName}:${lineStart}`;
          nodes.push({
            id: nodeId,
            repoId,
            file,
            kind: isTestFile ? 'test' : 'function',
            name: symbolName,
            qualifiedName: `${file}#${symbolName}`,
            lineStart,
            lineEnd,
            signature: lines[lineStart - 1]?.trim().slice(0, 160),
            language
          });
          nextScopeId = nodeId;
        }
      } else if (type === 'import_statement' || type === 'import_from_statement' || type === 'import_declaration') {
        const strNode = node.namedChildren.find((c) => c.type.includes('string'));
        const importTarget = (strNode?.text ?? node.text).replace(/^['"]|['"]$/g, '');
        if (importTarget) {
          edges.push({
            id: `${moduleNodeId}:imports:${importTarget}:${node.startPosition.row + 1}`,
            repoId,
            sourceNodeId: moduleNodeId,
            targetName: importTarget,
            kind: 'imports',
            file,
            line: node.startPosition.row + 1
          });
        }
      } else if (type === 'call_expression' || type === 'call') {
        const fnNode = node.childForFieldName('function') ?? node.namedChildren[0];
        if (fnNode) {
          const rawCall = fnNode.text.trim();
          const callParts = rawCall.split('.');
          const callName = callParts[callParts.length - 1] ?? rawCall;
          const line = node.startPosition.row + 1;

          // Detect Express/Fastify/Hono route registrations
          if (
            callParts.length === 2 &&
            ['get', 'post', 'put', 'patch', 'delete', 'use'].includes(callName) &&
            /^(app|router|server|fastify)$/i.test(callParts[0] ?? '')
          ) {
            const firstArg = node.childForFieldName('arguments')?.namedChildren[0];
            if (firstArg && firstArg.type.includes('string')) {
              const routePath = firstArg.text.replace(/^['"`]|['"`]$/g, '');
              nodes.push({
                id: `${repoId}:${file}:route:${callName.toUpperCase()}:${routePath}:${line}`,
                repoId,
                file,
                kind: 'route',
                name: `${callName.toUpperCase()} ${routePath}`,
                qualifiedName: `${file}#${callName.toUpperCase()} ${routePath}`,
                lineStart: line,
                lineEnd: node.endPosition.row + 1,
                language
              });
            }
          }

          if (callName && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callName)) {
            edges.push({
              id: `${currentScopeId}:calls:${callName}:${line}:${edges.length}`,
              repoId,
              sourceNodeId: currentScopeId,
              targetName: callName,
              kind: isTestFile ? 'tests' : 'calls',
              file,
              line
            });
          }
        }
      }

      for (const child of node.namedChildren) {
        visit(child, nextScopeId);
      }
    };

    visit(tree.rootNode, moduleNodeId);

    // SQL tables & RPC extraction if SQL or migrations
    if (language === 'sql' || /\.sql$/i.test(file)) {
      const sqlNodes = this.extractSqlTables(repoId, file, content);
      nodes.push(...sqlNodes);
    }

    return { nodes, edges };
  }

  private extractSqlTables(repoId: string, file: string, content: string): AstNodeRecord[] {
    const nodes: AstNodeRecord[] = [];
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const tbl = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([A-Za-z0-9_.]+)["`\]]?/i.exec(line);
      if (tbl?.[1]) {
        nodes.push({
          id: `${repoId}:${file}:sql_table:${tbl[1]}:${i + 1}`,
          repoId,
          file,
          kind: 'sql_table',
          name: tbl[1],
          qualifiedName: `${file}#table:${tbl[1]}`,
          lineStart: i + 1,
          lineEnd: i + 1,
          signature: line.trim(),
          language: 'sql'
        });
      }
      const fn = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([A-Za-z0-9_.]+)/i.exec(line);
      if (fn?.[1]) {
        nodes.push({
          id: `${repoId}:${file}:sql_rpc:${fn[1]}:${i + 1}`,
          repoId,
          file,
          kind: 'function',
          name: fn[1],
          qualifiedName: `${file}#rpc:${fn[1]}`,
          lineStart: i + 1,
          lineEnd: i + 1,
          signature: line.trim(),
          language: 'sql'
        });
      }
    }
    return nodes;
  }

  private extractFallback(
    repoId: string,
    file: string,
    language: string,
    content: string
  ): { nodes: AstNodeRecord[]; edges: AstEdgeRecord[] } {
    const nodes: AstNodeRecord[] = [];
    const edges: AstEdgeRecord[] = [];
    const moduleNodeId = `${repoId}:${file}:module:1`;
    nodes.push({
      id: moduleNodeId,
      repoId,
      file,
      kind: 'module',
      name: path.basename(file),
      qualifiedName: file,
      lineStart: 1,
      lineEnd: Math.max(1, content.split(/\r?\n/).length),
      language
    });
    if (language === 'sql' || /\.sql$/i.test(file)) {
      nodes.push(...this.extractSqlTables(repoId, file, content));
    }
    return { nodes, edges };
  }

  /**
   * Compute blast radius and minimal-context slices for a set of modified files/symbols.
   */
  queryBlastRadius(
    repoId: string,
    changedFiles: string[],
    changedSymbols: string[] = []
  ): BlastRadiusQueryResult {
    const nodes = this.db.getAstNodesForRepo(repoId);
    const edges = this.db.getAstEdgesForRepo(repoId);

    const changedFileSet = new Set(changedFiles.map(toPosixPath));
    const nodeById = new Map(nodes.map((n) => [n.id, n]));

    const modifiedNodes = nodes.filter(
      (n) =>
        changedFileSet.has(n.file) &&
        n.kind !== 'module' &&
        (changedSymbols.length === 0 || changedSymbols.includes(n.name))
    );
    const modifiedNames = new Set([
      ...modifiedNodes.map((n) => n.name),
      ...changedSymbols
    ]);

    const directCallers: Array<{ file: string; name: string; line: number }> = [];
    const dependentSet = new Set<string>();
    const testSet = new Set<string>();
    const contextSlices: Array<{ file: string; lineStart: number; lineEnd: number; reason: string }> = [];

    // Direct callers: edges whose targetName matches a modified symbol OR imports a modified file
    for (const edge of edges) {
      const sourceNode = nodeById.get(edge.sourceNodeId);
      if (!sourceNode) continue;

      const isMatchingSymbolCall =
        (edge.kind === 'calls' || edge.kind === 'tests' || edge.kind === 'inherits') &&
        modifiedNames.has(edge.targetName);

      const isMatchingFileImport =
        edge.kind === 'imports' &&
        changedFiles.some((cf) => {
          const base = path.basename(cf, path.extname(cf));
          return edge.targetName.endsWith(base) || edge.targetName.includes(cf.replace(/\.[^.]+$/, ''));
        });

      if (!isMatchingSymbolCall && !isMatchingFileImport) continue;
      if (changedFileSet.has(sourceNode.file)) continue;

      dependentSet.add(sourceNode.file);
      if (sourceNode.kind === 'test' || edge.kind === 'tests') {
        testSet.add(sourceNode.file);
      } else {
        directCallers.push({
          file: sourceNode.file,
          name: sourceNode.name,
          line: edge.line
        });
      }

      contextSlices.push({
        file: sourceNode.file,
        lineStart: sourceNode.lineStart,
        lineEnd: Math.min(sourceNode.lineEnd, sourceNode.lineStart + 40),
        reason: `${edge.kind} -> ${edge.targetName}`
      });
    }

    // Risk score heuristic (0-100): weighs changed files, security/auth/payment paths, callers, and test coverage
    let riskScore = Math.min(35, changedFiles.length * 6);
    riskScore += Math.min(35, directCallers.length * 7);
    riskScore += Math.min(20, dependentSet.size * 4);
    const touchesSensitiveDomain = changedFiles.some((f) =>
      /(auth|rbac|payment|billing|stripe|wallet|checkout|migration|sql|crypto|security|admin|webhook)/i.test(f)
    );
    if (touchesSensitiveDomain) riskScore += 18;
    if (testSet.size === 0 && directCallers.length > 0) riskScore += 10;
    riskScore = Math.max(0, Math.min(100, riskScore));

    return {
      riskScore,
      directCallers: directCallers.slice(0, 30),
      dependents: Array.from(dependentSet).slice(0, 30),
      affectedTests: Array.from(testSet).slice(0, 20),
      contextSlices: contextSlices.slice(0, 25)
    };
  }
}
