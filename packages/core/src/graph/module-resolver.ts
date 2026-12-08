import fs from 'node:fs';
import path from 'node:path';
import { ResolverFactory } from 'oxc-resolver';
import { DirectedGraph } from 'graphology';
import type { AstEdgeRecord, AstNodeRecord } from '../types/review.js';
import { computeRobertMartinInstability } from '../math/math-engine.js';
import { toPosixPath } from '../utils/platform.js';

export interface UnifiedResolverOptions {
  repoPath?: string;
  knownFiles?: Iterable<string>;
}

export interface ModuleGraphNodeAttrs {
  file: string;
  inDegree: number;
  outDegree: number;
  instability: number;
  isEntrypoint: boolean;
}

export interface ModuleGraphEdgeAttrs {
  kind: AstEdgeRecord['kind'];
  weight: number;
  line: number;
}

const DEFAULT_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.vue',
  '.svelte',
  '.astro',
  '.py',
  '.go',
  '.rs',
  '.java'
];

const BUILTIN_PRECISE_SET = new Set([
  'fs',
  'path',
  'os',
  'crypto',
  'http',
  'https',
  'url',
  'stream',
  'events',
  'util',
  'child_process',
  'worker_threads',
  'sqlite',
  'assert'
]);

/**
 * Single unified cached module resolver built on `oxc-resolver` (`tsconfig.json`,
 * `package.json` `exports`/`imports`, workspace aliases) with clean virtual-graph fallback
 * for in-memory scans and non-JS languages.
 */
export class UnifiedModuleResolver {
  private readonly factory: ResolverFactory;
  private readonly repoPath: string | null;
  private readonly knownSet: Set<string>;
  private readonly knownFiles: string[];
  private readonly knownByStem = new Map<string, string[]>();
  private readonly cache = new Map<string, string | null>();
  private readonly workspacePkgEntryMap = new Map<string, string>();

  constructor(options: UnifiedResolverOptions = {}) {
    this.repoPath = options.repoPath ? path.resolve(options.repoPath) : null;
    this.knownSet = new Set<string>();
    for (const f of options.knownFiles ?? []) {
      const posix = toPosixPath(f);
      this.knownSet.add(posix);
      const noExt = posix.replace(/\.[^.]+$/, '');
      const list = this.knownByStem.get(noExt) ?? [];
      list.push(posix);
      this.knownByStem.set(noExt, list);
    }
    this.knownFiles = Array.from(this.knownSet).sort();

    let tsconfigPath: string | undefined;
    if (this.repoPath) {
      const candidateTsconfig = path.join(this.repoPath, 'tsconfig.json');
      if (fs.existsSync(candidateTsconfig)) {
        tsconfigPath = candidateTsconfig;
      }
      this.indexWorkspacePackages();
    }

    this.factory = new ResolverFactory({
      extensions: DEFAULT_EXTENSIONS,
      conditionNames: ['node', 'import', 'require', 'default'],
      mainFields: ['types', 'typings', 'module', 'main'],
      extensionAlias: {
        '.js': ['.ts', '.tsx', '.mts', '.js'],
        '.jsx': ['.tsx', '.jsx'],
        '.mjs': ['.mts', '.mjs'],
        '.cjs': ['.cts', '.cjs']
      },
      ...(tsconfigPath ? { tsconfig: { configFile: tsconfigPath, references: 'auto' } } : {})
    });
  }

  private indexWorkspacePackages(): void {
    if (!this.repoPath) return;
    for (const baseDir of ['packages', 'apps']) {
      const parent = path.join(this.repoPath, baseDir);
      if (!fs.existsSync(parent)) continue;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(parent, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const pkgFile = path.join(parent, e.name, 'package.json');
        if (!fs.existsSync(pkgFile)) continue;
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as {
            name?: string;
            main?: string;
            module?: string;
          };
          if (!pkg.name) continue;
          const srcIndex = path.join(parent, e.name, 'src', 'index.ts');
          const entry = fs.existsSync(srcIndex)
            ? srcIndex
            : pkg.main
              ? path.resolve(parent, e.name, pkg.main.replace(/^\.\/dist\//, './src/').replace(/\.js$/, '.ts'))
              : path.join(parent, e.name, 'src', 'index.ts');
          if (fs.existsSync(entry)) {
            this.workspacePkgEntryMap.set(pkg.name, toPosixPath(path.relative(this.repoPath, entry)));
          }
        } catch {
          // ignore malformed workspace package.json
        }
      }
    }
  }

  resolve(fromFile: string, specifier: string): string | null {
    const cleanFrom = toPosixPath(fromFile);
    const rawSpec = (specifier.split('?')[0]?.split('#')[0] ?? specifier).trim();
    if (!rawSpec) return null;
    if (rawSpec.startsWith('node:') || BUILTIN_PRECISE_SET.has(rawSpec)) return null;

    const cacheKey = `${cleanFrom}::${rawSpec}`;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey)!;
    }

    let resolved: string | null = null;

    // 1. Direct match inside workspace packages map or known files set
    if (this.workspacePkgEntryMap.has(rawSpec)) {
      resolved = this.workspacePkgEntryMap.get(rawSpec)!;
    } else if (this.knownSet.has(toPosixPath(rawSpec))) {
      resolved = toPosixPath(rawSpec);
    }

    // 2. Real filesystem resolution via oxc-resolver when repoPath exists on disk
    if (!resolved && this.repoPath) {
      try {
        const fromAbs = path.resolve(this.repoPath, cleanFrom);
        const res = fs.existsSync(fromAbs)
          ? this.factory.resolveFileSync(fromAbs, rawSpec)
          : this.factory.sync(path.dirname(fromAbs), rawSpec);
        if (res.path && !res.path.includes(`${path.sep}node_modules${path.sep}`) && !res.path.includes('/node_modules/')) {
          const rel = toPosixPath(path.relative(this.repoPath, res.path));
          if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
            resolved = rel;
          }
        }
      } catch {
        // Fallback to virtual graph resolution below
      }
    }

    // 3. Deterministic relative & alias fallback for virtual/in-memory graphs or non-JS imports
    if (!resolved) {
      const cleanSpec = toPosixPath(rawSpec).replace(/\.(?:js|mjs|cjs|ts|tsx|jsx)$/, '');
      if (rawSpec.startsWith('.')) {
        const dir = path.posix.dirname(cleanFrom);
        const joined = path.posix.normalize(path.posix.join(dir, cleanSpec));
        for (const ext of ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js', '.py', '.go', '.rs', '.java']) {
          const cand = `${joined}${ext}`;
          if (this.knownSet.has(cand)) {
            resolved = cand;
            break;
          }
        }
        if (!resolved && this.knownSet.has(joined)) {
          resolved = joined;
        }
      } else {
        const aliasStripped = cleanSpec.replace(/^[@~]\//, '');
        const exactStem = this.knownByStem.get(aliasStripped)?.[0];
        if (exactStem) {
          resolved = exactStem;
        } else {
          for (const cand of this.knownFiles) {
            const noExt = cand.replace(/\.[^.]+$/, '');
            if (
              noExt === cleanSpec ||
              noExt === aliasStripped ||
              noExt.endsWith(`/${aliasStripped}`)
            ) {
              resolved = cand;
              break;
            }
          }
        }
      }
    }

    this.cache.set(cacheKey, resolved);
    return resolved;
  }
}

const ENTRYPOINT_RE = /(?:^|\/)(?:index|main|server|app|cli|bin|router|routes?|handler|controller|api|preload|worker)\b/i;

/**
 * Build canonical shared `graphology` DirectedGraph from AST nodes and edges using `UnifiedModuleResolver`.
 */
export function buildSharedModuleGraph(
  nodes: AstNodeRecord[],
  edges: AstEdgeRecord[],
  options?: { repoPath?: string; resolver?: UnifiedModuleResolver; extraFiles?: string[] }
): {
  graph: DirectedGraph<ModuleGraphNodeAttrs, ModuleGraphEdgeAttrs>;
  resolver: UnifiedModuleResolver;
  nodesBySymbolName: Map<string, AstNodeRecord[]>;
} {
  const fileSet = new Set<string>(options?.extraFiles?.map(toPosixPath) ?? []);
  const nodeById = new Map<string, AstNodeRecord>();
  const nodesBySymbolName = new Map<string, AstNodeRecord[]>();
  const routeFiles = new Set<string>();

  for (const n of nodes) {
    const f = toPosixPath(n.file);
    fileSet.add(f);
    nodeById.set(n.id, n);
    if (n.kind === 'route') routeFiles.add(f);
    const list = nodesBySymbolName.get(n.name) ?? [];
    list.push(n);
    nodesBySymbolName.set(n.name, list);
  }
  for (const e of edges) {
    fileSet.add(toPosixPath(e.file));
  }

  const resolver =
    options?.resolver ??
    new UnifiedModuleResolver({
      repoPath: options?.repoPath,
      knownFiles: fileSet
    });

  const graph = new DirectedGraph<ModuleGraphNodeAttrs, ModuleGraphEdgeAttrs>();
  for (const f of Array.from(fileSet).sort()) {
    graph.addNode(f, {
      file: f,
      inDegree: 0,
      outDegree: 0,
      instability: 0,
      isEntrypoint: ENTRYPOINT_RE.test(f) || routeFiles.has(f)
    });
  }

  for (const edge of edges) {
    const srcFile = toPosixPath(nodeById.get(edge.sourceNodeId)?.file ?? edge.file);
    if (!graph.hasNode(srcFile)) continue;

    let targets: string[] = [];
    if (edge.kind === 'imports') {
      const resolved = resolver.resolve(srcFile, edge.targetName);
      if (resolved) targets = [resolved];
    } else if (edge.targetName.includes('::')) {
      const sep = edge.targetName.indexOf('::');
      const qualifiedFile = toPosixPath(edge.targetName.slice(0, sep));
      const bareSym = edge.targetName.slice(sep + 2);
      if (qualifiedFile && graph.hasNode(qualifiedFile)) {
        targets = [qualifiedFile];
      } else {
        const matches = nodesBySymbolName.get(bareSym);
        if (matches && matches.length > 0) {
          targets = Array.from(new Set(matches.map((m) => toPosixPath(m.file))));
        }
      }
    } else {
      const matches = nodesBySymbolName.get(edge.targetName);
      if (matches && matches.length > 0) {
        targets = Array.from(new Set(matches.map((m) => toPosixPath(m.file))));
      }
    }

    const weight = edge.kind === 'calls' ? 1.8 : edge.kind === 'imports' ? 1.4 : 1.1;
    for (const tgtFile of targets) {
      if (tgtFile === srcFile || !graph.hasNode(tgtFile)) continue;
      if (graph.hasEdge(srcFile, tgtFile)) {
        const curW = graph.getEdgeAttribute(srcFile, tgtFile, 'weight');
        graph.setEdgeAttribute(srcFile, tgtFile, 'weight', Number(curW) + weight);
      } else {
        graph.addEdge(srcFile, tgtFile, {
          kind: edge.kind,
          weight,
          line: Math.max(1, edge.line)
        });
      }
    }
  }

  for (const node of graph.nodes()) {
    const ca = graph.inDegree(node);
    const ce = graph.outDegree(node);
    graph.setNodeAttribute(node, 'inDegree', ca);
    graph.setNodeAttribute(node, 'outDegree', ce);
    graph.setNodeAttribute(node, 'instability', computeRobertMartinInstability(ca, ce));
  }

  return { graph, resolver, nodesBySymbolName };
}
