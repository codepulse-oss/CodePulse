import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';
import ignore from 'ignore';
import { LRUCache } from 'lru-cache';
import type { AstEdgeRecord, AstNodeRecord, BlastRadiusQueryResult } from '../types/review.js';
import type { CodePulseDatabase } from '../db/database.js';
import {
  IGNORED_WALK_DIRS,
  extractSfcScriptPreservingLines,
  isIgnoredAssetFile,
  resolveSafeDirectory,
  safeResolveInside,
  sha256,
  toPosixPath,
  yieldEventLoop
} from '../utils/platform.js';

const require = createRequire(import.meta.url);

export interface LanguageMapping {
  lang: string;
  wasm: string;
}

export const EXT_TO_LANGUAGE: Record<string, LanguageMapping> = {
  // TypeScript & JavaScript
  '.ts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.mts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.cts': { lang: 'typescript', wasm: 'tree-sitter-typescript.wasm' },
  '.tsx': { lang: 'tsx', wasm: 'tree-sitter-tsx.wasm' },
  '.js': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.mjs': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.cjs': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },
  '.jsx': { lang: 'javascript', wasm: 'tree-sitter-javascript.wasm' },

  // Backend / Systems
  '.py': { lang: 'python', wasm: 'tree-sitter-python.wasm' },
  '.go': { lang: 'go', wasm: 'tree-sitter-go.wasm' },
  '.rs': { lang: 'rust', wasm: 'tree-sitter-rust.wasm' },
  '.java': { lang: 'java', wasm: 'tree-sitter-java.wasm' },
  '.cs': { lang: 'csharp', wasm: 'tree-sitter-c_sharp.wasm' },
  '.php': { lang: 'php', wasm: 'tree-sitter-php.wasm' },
  '.kt': { lang: 'kotlin', wasm: 'tree-sitter-kotlin.wasm' },
  '.kts': { lang: 'kotlin', wasm: 'tree-sitter-kotlin.wasm' },
  '.swift': { lang: 'swift', wasm: 'tree-sitter-swift.wasm' },
  '.dart': { lang: 'dart', wasm: 'tree-sitter-dart.wasm' },
  '.rb': { lang: 'ruby', wasm: 'tree-sitter-ruby.wasm' },
  '.c': { lang: 'c', wasm: 'tree-sitter-c.wasm' },
  '.h': { lang: 'c', wasm: 'tree-sitter-c.wasm' },
  '.cpp': { lang: 'cpp', wasm: 'tree-sitter-cpp.wasm' },
  '.cc': { lang: 'cpp', wasm: 'tree-sitter-cpp.wasm' },
  '.hpp': { lang: 'cpp', wasm: 'tree-sitter-cpp.wasm' },
  '.cxx': { lang: 'cpp', wasm: 'tree-sitter-cpp.wasm' },
  '.m': { lang: 'objc', wasm: 'tree-sitter-objc.wasm' },
  '.mm': { lang: 'objc', wasm: 'tree-sitter-objc.wasm' },
  '.zig': { lang: 'zig', wasm: 'tree-sitter-zig.wasm' },

  // Functional / JVM / Web3 / Verification
  '.scala': { lang: 'scala', wasm: 'tree-sitter-scala.wasm' },
  '.ex': { lang: 'elixir', wasm: 'tree-sitter-elixir.wasm' },
  '.exs': { lang: 'elixir', wasm: 'tree-sitter-elixir.wasm' },
  '.elm': { lang: 'elm', wasm: 'tree-sitter-elm.wasm' },
  '.ml': { lang: 'ocaml', wasm: 'tree-sitter-ocaml.wasm' },
  '.mli': { lang: 'ocaml', wasm: 'tree-sitter-ocaml.wasm' },
  '.lua': { lang: 'lua', wasm: 'tree-sitter-lua.wasm' },
  '.el': { lang: 'elisp', wasm: 'tree-sitter-elisp.wasm' },
  '.res': { lang: 'rescript', wasm: 'tree-sitter-rescript.wasm' },
  '.resi': { lang: 'rescript', wasm: 'tree-sitter-rescript.wasm' },
  '.sol': { lang: 'solidity', wasm: 'tree-sitter-solidity.wasm' },
  '.ql': { lang: 'ql', wasm: 'tree-sitter-ql.wasm' },
  '.qll': { lang: 'ql', wasm: 'tree-sitter-ql.wasm' },
  '.tla': { lang: 'tlaplus', wasm: 'tree-sitter-tlaplus.wasm' },
  '.rdl': { lang: 'systemrdl', wasm: 'tree-sitter-systemrdl.wasm' },

  // Web / Templates / Config / Shell
  '.vue': { lang: 'vue', wasm: 'tree-sitter-vue.wasm' },
  '.svelte': { lang: 'svelte', wasm: 'tree-sitter-tsx.wasm' },
  '.astro': { lang: 'astro', wasm: 'tree-sitter-tsx.wasm' },
  '.erb': { lang: 'embedded_template', wasm: 'tree-sitter-embedded_template.wasm' },
  '.ejs': { lang: 'embedded_template', wasm: 'tree-sitter-embedded_template.wasm' },
  '.yaml': { lang: 'yaml', wasm: 'tree-sitter-yaml.wasm' },
  '.yml': { lang: 'yaml', wasm: 'tree-sitter-yaml.wasm' },
  '.sh': { lang: 'bash', wasm: 'tree-sitter-bash.wasm' },
  '.bash': { lang: 'bash', wasm: 'tree-sitter-bash.wasm' },
  '.html': { lang: 'html', wasm: 'tree-sitter-html.wasm' },
  '.htm': { lang: 'html', wasm: 'tree-sitter-html.wasm' },
  '.css': { lang: 'css', wasm: 'tree-sitter-css.wasm' },
  '.scss': { lang: 'css', wasm: 'tree-sitter-css.wasm' },
  '.json': { lang: 'json', wasm: 'tree-sitter-json.wasm' },
  '.toml': { lang: 'toml', wasm: 'tree-sitter-toml.wasm' },

  // SQL handled cleanly by extractSqlTables without attempting missing tree-sitter-sql.wasm
  '.sql': { lang: 'sql', wasm: '' }
};

// Grammars whose binary in tree-sitter-wasms@0.1.13 has ABI/Emscripten/V8-Isolate incompatibility
// on Node 24 / web-tree-sitter@0.24.x (swift and ocaml trigger Zone OOM during Isolate teardown).
// Keep mapped in EXT_TO_LANGUAGE and parse cleanly via extractFallback() unless explicitly enabled.
const KNOWN_INCOMPAT_WASMS = new Set([
  'tree-sitter-dart.wasm',
  'tree-sitter-elm.wasm',
  'tree-sitter-ocaml.wasm',
  'tree-sitter-ql.wasm',
  'tree-sitter-swift.wasm',
  'tree-sitter-yaml.wasm'
]);

const MAX_CACHED_LANGUAGES = 14;

const DEFAULT_IGNORE_DIRS = new Set([
  ...IGNORED_WALK_DIRS,
  '.vercel'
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

const SYMBOL_NODE_TYPES = new Set([
  'function_declaration',
  'function_definition',
  'function_definition_statement',
  'local_function_definition_statement',
  'function_item',
  'function_signature',
  'method_definition',
  'method_declaration',
  'method_signature',
  'method',
  'singleton_method',
  'protocol_function_declaration',
  'operator_definition',
  'value_definition',
  'let_declaration',
  'class_declaration',
  'class_definition',
  'class_specifier',
  'class_interface',
  'class_implementation',
  'class',
  'interface_declaration',
  'protocol_declaration',
  'object_declaration',
  'object_definition',
  'contract_declaration',
  'library_declaration',
  'struct_item',
  'struct_specifier',
  'struct_declaration',
  'type_spec',
  'component_named_def',
  'module_declaration'
]);

const IMPORT_NODE_TYPES = new Set([
  'import_statement',
  'import_from_statement',
  'import_declaration',
  'import_header',
  'import_directive',
  'import_clause',
  'using_directive',
  'namespace_use_declaration',
  'use_declaration',
  'preproc_include',
  'open_module',
  'open_statement',
  'extends'
]);

const CALL_NODE_TYPES = new Set([
  'call_expression',
  'call',
  'invocation_expression',
  'method_invocation',
  'function_call_expression',
  'member_call_expression',
  'scoped_call_expression',
  'application_expression',
  'message_expression',
  'macro_invocation',
  'command',
  'builtin_function'
]);

export class TreeSitterGraphIndexer {
  private static initialized = false;
  private static initPromise: Promise<void> | null = null;
  private static languageCache = new LRUCache<string, Parser.Language>({ max: 6 });
  private static astFileCache = new LRUCache<string, { nodes: AstNodeRecord[]; edges: AstEdgeRecord[] }>({
    max: 600,
    maxSize: 32 * 1024 * 1024,
    sizeCalculation: (val) => Math.max(128, (val.nodes.length + val.edges.length) * 160)
  });
  private static languagePromises = new Map<string, Promise<Parser.Language | null>>();
  private static failedWasms = new Set<string>();
  private static repoLocks = new Map<string, Promise<unknown>>();

  constructor(private readonly db: CodePulseDatabase) {}

  static async ensureInitialized(): Promise<void> {
    return TreeSitterGraphIndexer.ensureInit();
  }

  private static async ensureInit(): Promise<void> {
    if (TreeSitterGraphIndexer.initialized) return;
    if (!TreeSitterGraphIndexer.initPromise) {
      TreeSitterGraphIndexer.initPromise = (async () => {
        const wasmDir = TreeSitterGraphIndexer.resolveWasmDir();
        if (wasmDir && process.env.CODEPULSE_WASM_DIR) {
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

  static resolveWasmDir(): string | null {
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

  static async loadLanguageForExt(ext: string): Promise<{ lang: string; language: Parser.Language } | null> {
    const meta = EXT_TO_LANGUAGE[ext.toLowerCase()];
    if (!meta || !meta.wasm) return null;
    await TreeSitterGraphIndexer.ensureInit();
    const language = await TreeSitterGraphIndexer.loadLanguage(meta.wasm);
    if (!language) return null;
    return { lang: meta.lang, language };
  }

  private static async loadLanguage(wasmName: string): Promise<Parser.Language | null> {
    if (TreeSitterGraphIndexer.failedWasms.has(wasmName)) return null;
    if (KNOWN_INCOMPAT_WASMS.has(wasmName) && process.env.CODEPULSE_STRICT_ALL_WASM !== '1') {
      return null;
    }

    const cached = TreeSitterGraphIndexer.languageCache.get(wasmName);
    if (cached) {
      return cached;
    }

    const inFlight = TreeSitterGraphIndexer.languagePromises.get(wasmName);
    if (inFlight) return inFlight;

    const wasmDir = TreeSitterGraphIndexer.resolveWasmDir();
    if (!wasmDir) return null;
    const wasmPath = path.join(wasmDir, wasmName);
    const loadPromise = (async (): Promise<Parser.Language | null> => {
      try {
        await fs.access(wasmPath);
        const lang = await Parser.Language.load(wasmPath);
        TreeSitterGraphIndexer.languageCache.set(wasmName, lang);
        return lang;
      } catch {
        TreeSitterGraphIndexer.failedWasms.add(wasmName);
        return null;
      } finally {
        TreeSitterGraphIndexer.languagePromises.delete(wasmName);
      }
    })();
    TreeSitterGraphIndexer.languagePromises.set(wasmName, loadPromise);
    return loadPromise;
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

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      if (DEFAULT_IGNORE_DIRS.has(entry.name)) continue;
      const rel = toPosixPath(subDir ? path.join(subDir, entry.name) : entry.name);
      if (ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue;

      if (entry.isDirectory()) {
        results.push(...(await this.walkSourceFiles(repoPath, ig, rel)));
      } else if (entry.isFile()) {
        if (isIgnoredAssetFile(entry.name)) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (SKIP_EXTENSIONS.has(ext)) continue;
        if (EXT_TO_LANGUAGE[ext] || ext === '.prisma') {
          results.push(rel);
        }
      }
      if ((i + 1) % 30 === 0) {
        await yieldEventLoop();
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
        let fileSizeBytes = 0;
        try {
          const absFile = safeResolveInside(safeRoot, relFile);
          const stat = await fs.stat(absFile);
          if (!stat.isFile() || stat.size > 4_000_000) continue;
          fileSizeBytes = stat.size;
          content = await fs.readFile(absFile, 'utf8');
        } catch {
          if (cache.has(relFile)) {
            this.db.removeFileAst(repoId, relFile);
            removedFiles++;
          }
          continue;
        }

        // Skip minified single-line bundles/dumps to keep memory & AST noise flat
        const firstNewline = content.indexOf('\n');
        const firstLineLen = firstNewline >= 0 ? firstNewline : content.length;
        if (firstLineLen > 10_000) continue;

        const fileSha = sha256(content);
        if (cache.get(relFile) === fileSha) {
          skippedUnchanged++;
          continue;
        }

        const ext = path.extname(relFile).toLowerCase();
        const langMeta = EXT_TO_LANGUAGE[ext] ?? { lang: 'generic', wasm: '' };
        // Above 512 KB, prefer lightweight regex fallback over large WASM AST heap allocation
        const useWasm = Boolean(langMeta.wasm) && fileSizeBytes <= 524_288;
        const language = useWasm ? await TreeSitterGraphIndexer.loadLanguage(langMeta.wasm) : null;

        let nodes: AstNodeRecord[] = [];
        let edges: AstEdgeRecord[] = [];

        const sfc = extractSfcScriptPreservingLines(relFile, content);
        if (sfc?.hasScript) {
          if (language) {
            parser.setLanguage(language);
            const sfcTree = parser.parse(content);
            if (sfcTree) {
              ({ nodes, edges } = this.extractFromSyntaxTree(repoId, relFile, langMeta.lang, content, sfcTree));
              sfcTree.delete();
            }
          }
          const tsxLang = useWasm
            ? await TreeSitterGraphIndexer.loadLanguage(
                sfc.virtualExt === '.tsx' ? 'tree-sitter-tsx.wasm' : 'tree-sitter-typescript.wasm'
              )
            : null;
          let scriptRes: { nodes: AstNodeRecord[]; edges: AstEdgeRecord[] };
          if (tsxLang) {
            parser.setLanguage(tsxLang);
            const tree = parser.parse(sfc.projectedContent);
            if (tree) {
              scriptRes = this.extractFromSyntaxTree(repoId, relFile, langMeta.lang, sfc.projectedContent, tree);
              tree.delete();
            } else {
              scriptRes = { nodes: [], edges: [] };
            }
          } else {
            scriptRes = this.extractFallback(repoId, relFile, 'typescript', sfc.projectedContent);
          }
          const seenNodeIds = new Set(nodes.map((n) => n.id));
          for (const sn of scriptRes.nodes) {
            if (!seenNodeIds.has(sn.id)) {
              seenNodeIds.add(sn.id);
              nodes.push(sn);
            }
          }
          edges.push(...scriptRes.edges);
        } else if (language) {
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

  private resolveSymbolName(node: Parser.SyntaxNode): string | null {
    const direct =
      node.childForFieldName('name') ??
      node.childForFieldName('declarator') ??
      node.namedChildren.find((c) =>
        c.type.includes('identifier') ||
        c.type === 'constant' ||
        c.type === 'value_name' ||
        c.type === 'bare_key' ||
        c.type === 'tag_name' ||
        c.type === 'class_name' ||
        c.type === 'id' ||
        c.type === 'symbol'
      );

    if (direct) {
      if (direct.type === 'function_declarator' || direct.type === 'let_binding') {
        const nested = direct.childForFieldName('declarator') ?? direct.childForFieldName('pattern') ?? direct.namedChildren[0];
        if (nested?.text) return nested.text.split(/[(\s]/)[0]!.slice(0, 80);
      }
      const cleaned = direct.text.trim().replace(/^['"`]|['"`]$/g, '');
      if (cleaned) return cleaned.split(/[\s(]/)[0]!.slice(0, 80);
    }

    // Fallback for C/C++ declarators nested inside children
    const fnDecl = node.namedChildren.find((c) => c.type === 'function_declarator' || c.type === 'let_binding');
    if (fnDecl) {
      const id = fnDecl.namedChildren.find((c) => c.type.includes('identifier') || c.type === 'value_name' || c.type === 'field_identifier');
      if (id?.text) return id.text.trim().slice(0, 80);
    }
    return null;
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

    const addSymbolNode = (
      kind: AstNodeRecord['kind'],
      name: string,
      lineStart: number,
      lineEnd: number
    ): string => {
      const sliceText = lines.slice(Math.max(0, lineStart - 1), Math.max(lineStart, lineEnd)).join('\n');
      const cx = computeSliceComplexityMetrics(sliceText, lineStart, lineEnd);
      const nodeId = `${repoId}:${file}:${name}:${lineStart}:${nodes.length}`;
      nodes.push({
        id: nodeId,
        repoId,
        file,
        kind,
        name,
        qualifiedName: `${file}#${name}`,
        lineStart,
        lineEnd,
        signature: lines[lineStart - 1]?.trim().slice(0, 160),
        language,
        cyclomaticComplexity: cx.cyclomaticComplexity,
        cognitiveComplexity: cx.cognitiveComplexity,
        lineCount: cx.lineCount
      });
      return nodeId;
    };

    const visit = (node: Parser.SyntaxNode, currentScopeId: string) => {
      const type = node.type;
      let nextScopeId = currentScopeId;

      if (SYMBOL_NODE_TYPES.has(type)) {
        const symbolName = this.resolveSymbolName(node) ?? 'anonymous';
        const lineStart = node.startPosition.row + 1;
        const lineEnd = node.endPosition.row + 1;
        const kind: AstNodeRecord['kind'] =
          type.includes('class') || type.includes('struct') || type.includes('contract') || type.includes('object') || type.includes('library') || type === 'component_named_def'
            ? 'class'
            : type.includes('interface') || type.includes('protocol')
              ? 'interface'
              : type.includes('method')
                ? 'method'
                : isTestFile
                  ? 'test'
                  : 'function';

        const nodeId = addSymbolNode(kind, symbolName, lineStart, lineEnd);
        nextScopeId = nodeId;

        const superclass =
          node.childForFieldName('superclass') ??
          node.namedChildren.find((c) => c.type === 'class_heritage' || c.type === 'extends_clause' || c.type === 'inheritance_specifier');
        if (superclass) {
          const target = superclass.text.replace(/^(extends|implements|:)\s+/, '').trim().split(/[\s,{<]/)[0];
          if (target) {
            edges.push({
              id: `${nodeId}:inherits:${target}:${lineStart}:${edges.length}`,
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
        const nameNode = declarator?.childForFieldName('name') ?? node.namedChildren.find((c) => c.type === 'identifier');
        const valueNode = declarator?.childForFieldName('value');
        if (nameNode && valueNode && (valueNode.type === 'arrow_function' || valueNode.type === 'function_expression')) {
          nextScopeId = addSymbolNode(
            isTestFile ? 'test' : 'function',
            nameNode.text,
            node.startPosition.row + 1,
            node.endPosition.row + 1
          );
        } else if (language === 'zig' && nameNode && node.text.includes('@import')) {
          edges.push({
            id: `${moduleNodeId}:imports:${nameNode.text}:${node.startPosition.row + 1}:${edges.length}`,
            repoId,
            sourceNodeId: moduleNodeId,
            targetName: nameNode.text,
            kind: 'imports',
            file,
            line: node.startPosition.row + 1
          });
        }
      } else if (type === 'list' && language === 'elisp') {
        const sym = node.namedChildren[0];
        if (sym?.text === 'defun' && node.namedChildren[1]) {
          nextScopeId = addSymbolNode('function', node.namedChildren[1].text, node.startPosition.row + 1, node.endPosition.row + 1);
        } else if (sym?.text === 'require' && node.namedChildren[1]) {
          edges.push({
            id: `${moduleNodeId}:imports:${node.namedChildren[1].text}:${node.startPosition.row + 1}:${edges.length}`,
            repoId,
            sourceNodeId: moduleNodeId,
            targetName: node.namedChildren[1].text.replace(/^'/, ''),
            kind: 'imports',
            file,
            line: node.startPosition.row + 1
          });
        }
      } else if (type === 'table' || type === 'pair') {
        const keyNode = node.childForFieldName('key') ?? node.namedChildren[0];
        if (keyNode && (language === 'json' || language === 'toml')) {
          const cleanKey = keyNode.text.replace(/^['"]|['"]$/g, '').trim();
          if (cleanKey && nodes.length < 60) {
            addSymbolNode('interface', cleanKey, node.startPosition.row + 1, node.endPosition.row + 1);
          }
        }
      } else if (type === 'element' || type === 'script_element' || type === 'rule_set' || type === 'directive' || type === 'output_directive') {
        const lineStart = node.startPosition.row + 1;
        const lineEnd = node.endPosition.row + 1;
        if (type === 'rule_set') {
          const sel = node.namedChildren.find((c) => c.type === 'selectors')?.text.trim().slice(0, 60);
          if (sel) addSymbolNode('interface', sel, lineStart, lineEnd);
        } else if (type === 'element' || type === 'script_element') {
          const startTag = node.namedChildren.find((c) => c.type === 'start_tag');
          const tag = startTag?.namedChildren.find((c) => c.type === 'tag_name')?.text ?? (type === 'script_element' ? 'script' : 'element');
          if (nodes.length < 80) {
            addSymbolNode(type === 'script_element' ? 'module' : 'interface', tag, lineStart, lineEnd);
          }
        } else if (type === 'directive' || type === 'output_directive') {
          const codeNode = node.namedChildren.find((c) => c.type === 'code');
          if (codeNode?.text) {
            addSymbolNode('function', codeNode.text.trim().split(/[\s(]/)[0]!.slice(0, 60), lineStart, lineEnd);
          }
        }
      } else if (IMPORT_NODE_TYPES.has(type)) {
        const strNode = node.namedChildren.find((c) => c.type.includes('string') || c.type === 'string_value');
        const idNode = node.namedChildren.find((c) => c.type.includes('identifier') || c.type === 'module_path' || c.type === 'qualified_name' || c.type === 'dotted_name');
        const importTarget = (strNode?.text ?? idNode?.text ?? node.text).replace(/^['"<]|['">]$/g, '').trim();
        if (importTarget) {
          edges.push({
            id: `${moduleNodeId}:imports:${importTarget.slice(0, 80)}:${node.startPosition.row + 1}:${edges.length}`,
            repoId,
            sourceNodeId: moduleNodeId,
            targetName: importTarget.slice(0, 120),
            kind: 'imports',
            file,
            line: node.startPosition.row + 1
          });
        }
      } else if (CALL_NODE_TYPES.has(type)) {
        const fnNode =
          node.childForFieldName('function') ??
          node.childForFieldName('name') ??
          node.childForFieldName('target') ??
          node.childForFieldName('receiver') ??
          node.namedChildren[0];

        if (fnNode) {
          const rawCall = fnNode.text.trim();
          const line = node.startPosition.row + 1;
          const lineEnd = node.endPosition.row + 1;

          // Elixir DSL calls: defmodule / def / defp / alias / import / use
          if (language === 'elixir') {
            const args = node.namedChildren.find((c) => c.type === 'arguments');
            const firstArg = args?.namedChildren[0];
            if (rawCall === 'defmodule' && firstArg) {
              nextScopeId = addSymbolNode('class', firstArg.text.trim(), line, lineEnd);
            } else if ((rawCall === 'def' || rawCall === 'defp' || rawCall === 'defmacro') && firstArg) {
              const fnName = (firstArg.namedChildren[0]?.text ?? firstArg.text).split('(')[0]!.trim();
              nextScopeId = addSymbolNode('function', fnName, line, lineEnd);
            } else if ((rawCall === 'import' || rawCall === 'alias' || rawCall === 'use' || rawCall === 'require') && firstArg) {
              edges.push({
                id: `${moduleNodeId}:imports:${firstArg.text.trim()}:${line}:${edges.length}`,
                repoId,
                sourceNodeId: moduleNodeId,
                targetName: firstArg.text.trim(),
                kind: 'imports',
                file,
                line
              });
            }
          }

          // Ruby require('...') / require_relative('...')
          if (language === 'ruby' && (rawCall === 'require' || rawCall === 'require_relative')) {
            const argStr = node.text.match(/['"]([^'"]+)['"]/)?.[1];
            if (argStr) {
              edges.push({
                id: `${moduleNodeId}:imports:${argStr}:${line}:${edges.length}`,
                repoId,
                sourceNodeId: moduleNodeId,
                targetName: argStr,
                kind: 'imports',
                file,
                line
              });
            }
          }

          const callParts = rawCall.split('.');
          const callName = (callParts[callParts.length - 1] ?? rawCall).replace(/[^A-Za-z0-9_$-]/g, '');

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
                lineEnd,
                language
              });
            }
          }

          if (callName && /^[A-Za-z_$@][A-Za-z0-9_$?-]*$/.test(callName)) {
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

    if (language === 'sql' || /\.sql$/i.test(file)) {
      const sqlNodes = this.extractSqlTables(repoId, file, content);
      nodes.push(...sqlNodes);
    }

    const fwRoutes = this.extractFrameworkRoutes(repoId, file, language, content);
    for (const r of fwRoutes) {
      if (!nodes.some((n) => n.kind === 'route' && n.name === r.name && n.lineStart === r.lineStart)) {
        nodes.push(r);
      }
    }

    return { nodes, edges };
  }

  private extractFrameworkRoutes(
    repoId: string,
    file: string,
    language: string,
    content: string
  ): AstNodeRecord[] {
    const routes: AstNodeRecord[] = [];
    const posix = toPosixPath(file);
    const lines = content.split(/\r?\n/);

    // 1. Next.js App Router (`app/**/route.{ts,tsx,js,jsx}`)
    const nextRouteMatch = /(?:^|\/)(?:src\/)?app\/(.+?)\/route\.(?:ts|tsx|js|jsx)$/i.exec(posix);
    const isRootAppRoute = /^(?:src\/)?app\/route\.(?:ts|tsx|js|jsx)$/i.test(posix);
    if (nextRouteMatch || isRootAppRoute) {
      const rawSeg = nextRouteMatch?.[1] ?? '';
      const cleanRoute =
        '/' +
        rawSeg
          .split('/')
          .filter((seg) => seg && !(seg.startsWith('(') && seg.endsWith(')')))
          .map((seg) => seg.replace(/^\[{1,2}\.\.\.(.+?)\]{1,2}$/, ':$1').replace(/^\[(.+?)\]$/, ':$1'))
          .join('/');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const m = /^\s*export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/.exec(line);
        if (m?.[1]) {
          const method = m[1].toUpperCase();
          routes.push({
            id: `${repoId}:${posix}:route:${method}:${cleanRoute}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `${method} ${cleanRoute}`,
            qualifiedName: `${posix}#${method} ${cleanRoute}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    // 2. Next.js Server Actions (`'use server'`)
    if (/['"]use server['"]/.test(content)) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const m = /^\s*export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)/.exec(line);
        if (m?.[1]) {
          routes.push({
            id: `${repoId}:${posix}:route:ACTION:${m[1]}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `POST /action/${m[1]}`,
            qualifiedName: `${posix}#ACTION ${m[1]}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    // 3. tRPC procedures (`.query(` / `.mutation(`)
    if (/(?:Procedure|trpc|createTRPCRouter)/i.test(content)) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const trpcMatch = /^\s*([A-Za-z0-9_]+)\s*:\s*(?:public|protected|admin)?Procedure\b/.exec(line);
        if (trpcMatch?.[1]) {
          const block = lines.slice(i, Math.min(lines.length, i + 8)).join(' ');
          const isMutation = /\.mutation\s*\(/.test(block);
          const method = isMutation ? 'POST' : 'GET';
          routes.push({
            id: `${repoId}:${posix}:route:TRPC:${trpcMatch[1]}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `${method} /trpc/${trpcMatch[1]}`,
            qualifiedName: `${posix}#TRPC ${trpcMatch[1]}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    // 4. NestJS (`@Controller('prefix')` + `@Post('sub')`)
    const nestCtrl = /@Controller\s*\(\s*['"]([^'"]*)['"]\s*\)/.exec(content);
    if (nestCtrl) {
      const prefix = '/' + nestCtrl[1]!.replace(/^\/+|\/+$/g, '');
      for (let i = 0; i < lines.length; i++) {
        const dec = /@(Get|Post|Put|Patch|Delete)\s*\(\s*['"]?([^'")\s]*)['"]?\s*\)/.exec(lines[i] ?? '');
        if (dec?.[1]) {
          const sub = dec[2] ? '/' + dec[2].replace(/^\/+/, '') : '';
          const full = `${prefix === '/' ? '' : prefix}${sub}` || '/';
          const method = dec[1].toUpperCase();
          routes.push({
            id: `${repoId}:${posix}:route:${method}:${full}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `${method} ${full}`,
            qualifiedName: `${posix}#${method} ${full}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    // 5. FastAPI / Flask / Django Python routes
    if (language === 'python') {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const fa = /@(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/.exec(line);
        if (fa?.[1] && fa[2]) {
          routes.push({
            id: `${repoId}:${posix}:route:${fa[1].toUpperCase()}:${fa[2]}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `${fa[1].toUpperCase()} ${fa[2]}`,
            qualifiedName: `${posix}#${fa[1].toUpperCase()} ${fa[2]}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
          continue;
        }
        const dj = /\bpath\s*\(\s*['"]([^'"]+)['"]\s*,/.exec(line);
        if (dj?.[1]) {
          const p = '/' + dj[1].replace(/^\/+/, '');
          routes.push({
            id: `${repoId}:${posix}:route:GET:${p}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `GET ${p}`,
            qualifiedName: `${posix}#GET ${p}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    // 6. Spring Boot (`@GetMapping`, `@PostMapping`, etc.)
    if (language === 'java' || language === 'kotlin') {
      const baseMap = /@RequestMapping\s*\(\s*(?:value\s*=\s*)?['"]([^'"]+)['"]/.exec(content);
      const base = baseMap?.[1] ? '/' + baseMap[1].replace(/^\/+|\/+$/g, '') : '';
      for (let i = 0; i < lines.length; i++) {
        const sp = /@(Get|Post|Put|Patch|Delete)Mapping\s*\(\s*(?:value\s*=\s*)?['"]?([^'")\s]*)['"]?\s*\)/.exec(lines[i] ?? '');
        if (sp?.[1]) {
          const method = sp[1].toUpperCase();
          const sub = sp[2] ? '/' + sp[2].replace(/^\/+/, '') : '';
          const full = `${base}${sub}` || '/';
          routes.push({
            id: `${repoId}:${posix}:route:${method}:${full}:${i + 1}`,
            repoId,
            file: posix,
            kind: 'route',
            name: `${method} ${full}`,
            qualifiedName: `${posix}#${method} ${full}`,
            lineStart: i + 1,
            lineEnd: i + 1,
            language
          });
        }
      }
    }

    return routes;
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
      const fn = /CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE|VIEW)\s+([A-Za-z0-9_.]+)/i.exec(line);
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
    const lines = content.split(/\r?\n/);
    const moduleNodeId = `${repoId}:${file}:module:1`;
    nodes.push({
      id: moduleNodeId,
      repoId,
      file,
      kind: 'module',
      name: path.basename(file),
      qualifiedName: file,
      lineStart: 1,
      lineEnd: Math.max(1, lines.length),
      language
    });

    if (language === 'sql' || /\.sql$/i.test(file)) {
      nodes.push(...this.extractSqlTables(repoId, file, content));
      return { nodes, edges };
    }

    // Structured fallback symbol extraction (for ABI-incompatible grammars like dart/elm/ql/yaml)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const ln = i + 1;
      const imp = /^\s*import\s+['"]?([A-Za-z0-9_./:-]+)['"]?/.exec(line);
      if (imp?.[1]) {
        edges.push({
          id: `${moduleNodeId}:imports:${imp[1]}:${ln}:${edges.length}`,
          repoId,
          sourceNodeId: moduleNodeId,
          targetName: imp[1],
          kind: 'imports',
          file,
          line: ln
        });
        continue;
      }

      if (language === 'yaml') {
        const yamlKey = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line);
        if (yamlKey?.[1]) {
          nodes.push({
            id: `${repoId}:${file}:key:${yamlKey[1]}:${ln}`,
            repoId,
            file,
            kind: 'interface',
            name: yamlKey[1],
            qualifiedName: `${file}#${yamlKey[1]}`,
            lineStart: ln,
            lineEnd: ln,
            signature: line.trim(),
            language
          });
        }
        continue;
      }

      if (language === 'ocaml') {
        const ocamlOpen = /^\s*open\s+([A-Z][A-Za-z0-9_.]*)/.exec(line);
        if (ocamlOpen?.[1]) {
          edges.push({
            id: `${moduleNodeId}:imports:${ocamlOpen[1]}:${ln}:${edges.length}`,
            repoId,
            sourceNodeId: moduleNodeId,
            targetName: ocamlOpen[1],
            kind: 'imports',
            file,
            line: ln
          });
          continue;
        }
        const ocamlLet = /^\s*(?:let(?:\s+rec)?|and|external)\s+([a-z_][A-Za-z0-9_']*)\b/.exec(line);
        if (ocamlLet?.[1]) {
          nodes.push({
            id: `${repoId}:${file}:fn:${ocamlLet[1]}:${ln}`,
            repoId,
            file,
            kind: 'function',
            name: ocamlLet[1],
            qualifiedName: `${file}#${ocamlLet[1]}`,
            lineStart: ln,
            lineEnd: ln,
            signature: line.trim(),
            language
          });
          continue;
        }
      }

      const cls = /^\s*(?:public\s+|private\s+|internal\s+|open\s+|abstract\s+|final\s+)*(?:class|struct|protocol|extension|type|module|predicate|query)\s+([A-Za-z0-9_]+)/.exec(line);
      if (cls?.[1]) {
        const isProto = /\bprotocol\b/.test(line);
        nodes.push({
          id: `${repoId}:${file}:${isProto ? 'iface' : 'class'}:${cls[1]}:${ln}`,
          repoId,
          file,
          kind: isProto ? 'interface' : 'class',
          name: cls[1],
          qualifiedName: `${file}#${cls[1]}`,
          lineStart: ln,
          lineEnd: ln,
          signature: line.trim(),
          language
        });
        continue;
      }

      const swiftFn = /^\s*(?:public\s+|private\s+|internal\s+|override\s+|static\s+|class\s+)*func\s+([A-Za-z0-9_]+)/.exec(line);
      if (swiftFn?.[1]) {
        nodes.push({
          id: `${repoId}:${file}:fn:${swiftFn[1]}:${ln}`,
          repoId,
          file,
          kind: 'function',
          name: swiftFn[1],
          qualifiedName: `${file}#${swiftFn[1]}`,
          lineStart: ln,
          lineEnd: ln,
          signature: line.trim(),
          language
        });
        continue;
      }

      const fnMatch =
        /^\s*(?:Future<[^>]+>\s+|Stream<[^>]+>\s+|void\s+|bool\s+|int\s+|String\s+)?([a-zA-Z_][A-Za-z0-9_]*)\s*\([^;{}]*\)\s*(?:async\s*)?\{/.exec(line) ??
        /^\s*([a-z][A-Za-z0-9_]*)\s+[a-zA-Z0-9_\s]*=\s*/.exec(line);
      if (fnMatch?.[1] && !['if', 'for', 'while', 'switch', 'catch'].includes(fnMatch[1])) {
        nodes.push({
          id: `${repoId}:${file}:fn:${fnMatch[1]}:${ln}`,
          repoId,
          file,
          kind: 'function',
          name: fnMatch[1],
          qualifiedName: `${file}#${fnMatch[1]}`,
          lineStart: ln,
          lineEnd: ln,
          signature: line.trim(),
          language
        });
      }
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

/**
 * Compute Cyclomatic Complexity, nesting-weighted Cognitive Complexity, and LOC for a code block.
 */
export function computeSliceComplexityMetrics(
  codeSlice: string,
  lineStart = 1,
  lineEnd = 1
): { cyclomaticComplexity: number; cognitiveComplexity: number; lineCount: number } {
  const lineCount = Math.max(1, lineEnd - lineStart + 1);
  if (!codeSlice) {
    return { cyclomaticComplexity: 1, cognitiveComplexity: 0, lineCount };
  }
  let cyclomatic = 1;
  let cognitive = 0;
  let nesting = 0;
  const branchRe = /\b(?:if|else\s+if|for|while|case|catch|elif|unless|match)\b|\?[^:\n]{1,120}:|&&|\|\||\?\?/g;
  for (const line of codeSlice.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*')) continue;
    const opens = (trimmed.match(/\{/g) ?? []).length;
    const closes = (trimmed.match(/\}/g) ?? []).length;
    const matches = trimmed.match(branchRe);
    if (matches) {
      for (const m of matches) {
        cyclomatic += 1;
        const isBool = m === '&&' || m === '||' || m === '??';
        cognitive += isBool ? 1 : 1 + Math.max(0, nesting - 1);
      }
    }
    nesting = Math.max(0, nesting + opens - closes);
  }
  return {
    cyclomaticComplexity: cyclomatic,
    cognitiveComplexity: cognitive,
    lineCount
  };
}

export interface AstComplexityHotspot {
  file: string;
  symbol: string;
  kind: AstNodeRecord['kind'];
  language: string;
  lineStart: number;
  lineEnd: number;
  lineCount: number;
  cyclomaticComplexity: number;
  cognitiveComplexity: number;
  highComplexity: boolean;
}

/**
 * Rank highest-complexity AST symbols (`[High Complexity]` when cyclomatic >= 10, cognitive >= 15, or lineCount >= 80).
 */
export function rankComplexityHotspots(
  nodes: AstNodeRecord[],
  limit = 25
): AstComplexityHotspot[] {
  return nodes
    .filter((n) => n.kind === 'function' || n.kind === 'method' || n.kind === 'class' || n.kind === 'route')
    .map((n) => {
      const lineCount = n.lineCount ?? Math.max(1, n.lineEnd - n.lineStart + 1);
      const cyc = n.cyclomaticComplexity ?? 1;
      const cog = n.cognitiveComplexity ?? 0;
      const highComplexity = cyc >= 10 || cog >= 15 || lineCount >= 80;
      return {
        file: n.file,
        symbol: n.name,
        kind: n.kind,
        language: n.language,
        lineStart: n.lineStart,
        lineEnd: n.lineEnd,
        lineCount,
        cyclomaticComplexity: cyc,
        cognitiveComplexity: cog,
        highComplexity
      };
    })
    .sort(
      (a, b) =>
        b.cognitiveComplexity * 2 +
        b.cyclomaticComplexity * 3 +
        Math.floor(b.lineCount / 15) -
        (a.cognitiveComplexity * 2 + a.cyclomaticComplexity * 3 + Math.floor(a.lineCount / 15))
    )
    .slice(0, limit);
}
