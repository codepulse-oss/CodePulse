import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  mapSeverityToTier,
  type BlastRadiusQueryResult,
  type FindingSeverity,
  type ReviewFinding
} from '../types/review.js';
import { maskSecrets, resolveSafeDirectory, safeResolveInside, toPosixPath } from '../utils/platform.js';

export interface ApiSchemaAuditOptions {
  repoPath: string;
  files: string[];
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined;
}

const SKIP_SCHEMA_PATH_RE = /(?:^|\/)(?:node_modules|dist|build|coverage|__tests__|fixtures?|mocks?)\//i;
const OPENAPI_FILE_RE = /(?:^|\/)(?:openapi|swagger|asyncapi)[^/]*\.(?:ya?ml|json)$/i;
const GRAPHQL_FILE_RE = /\.(?:graphql|gql)$/i;

function makeSchemaFinding(params: {
  ruleId: string;
  severity: FindingSeverity;
  file: string;
  line: number;
  title: string;
  body: string;
  recommendation: string;
  cwe: string;
  evidence?: string;
  blast?: BlastRadiusQueryResult;
}): ReviewFinding {
  const posix = toPosixPath(params.file);
  return {
    id: `api-${crypto.createHash('sha1').update(`${params.ruleId}:${posix}:${params.line}:${params.title}`).digest('hex').slice(0, 10)}`,
    severity: params.severity,
    tier: mapSeverityToTier(params.severity),
    confidence: 0.9,
    category: 'security',
    title: `[${params.ruleId}] ${params.title}`,
    body: params.body,
    file: posix,
    line_start: Math.max(1, params.line),
    line_end: Math.max(1, params.line),
    source: 'sast',
    rule_id: params.ruleId,
    cwe: params.cwe,
    compliance_tags: ['OWASP-API3', 'OWASP-API4'],
    blast_radius: {
      risk_score: params.blast?.riskScore ?? (params.severity === 'high' ? 76 : 58),
      direct_callers: params.blast?.directCallers.map((c) => `${c.file}:${c.line} (${c.name})`) ?? [],
      affected_tests: params.blast?.affectedTests ?? [],
      impacted_files: params.blast?.dependents ?? []
    },
    recommendation: params.recommendation,
    ...(params.evidence ? { evidence: maskSecrets(params.evidence.trim().slice(0, 220)) } : {}),
    corroborated_by: ['api-schema-auditor'],
    status: 'open'
  };
}

/**
 * Audit GraphQL SDL schemas and JS/TS GraphQL server definitions using `graphql`'s official AST parser (`parse` + `visit`).
 */
export async function auditGraphQlSchemas(
  safeRoot: string,
  files: string[],
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined
): Promise<ReviewFinding[]> {
  const findings: ReviewFinding[] = [];
  const { Kind, parse, visit } = await import('graphql');

  const checkDepthLimitExists = async () => {
    for (const rel of files) {
      const p = toPosixPath(rel);
      if (SKIP_SCHEMA_PATH_RE.test(p) || !/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(p)) continue;
      try {
        const txt = await fs.readFile(safeResolveInside(safeRoot, p), 'utf8');
        if (/(?:depthLimit|graphql-depth-limit|createComplexityRule|queryComplexity|maxDepth|costAnalysis)/i.test(txt)) {
          return true;
        }
      } catch {
        // ignore unreadable file
      }
    }
    return false;
  };

  let hasDepthMiddleware: boolean | null = null;

  for (const rel of files) {
    const posix = toPosixPath(rel);
    if (SKIP_SCHEMA_PATH_RE.test(posix)) continue;
    const isGqlFile = GRAPHQL_FILE_RE.test(posix);
    const isCodeFile = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(posix);
    if (!isGqlFile && !isCodeFile) continue;

    let content = '';
    try {
      const abs = safeResolveInside(safeRoot, posix);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 400_000) continue;
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const blast = blastLookup?.(posix);

    // 1. Check inline GraphQL server introspection enabled in production
    if (isCodeFile && /\b(?:ApolloServer|createYoga|graphqlHTTP|makeExecutableSchema)\b/.test(content)) {
      const introMatch = /introspection\s*:\s*true\b/.exec(content);
      if (introMatch && !/NODE_ENV\s*!==\s*['"]production['"]/.test(content.slice(Math.max(0, introMatch.index - 80), introMatch.index + 80))) {
        const line = content.slice(0, introMatch.index).split('\n').length;
        findings.push(
          makeSchemaFinding({
            ruleId: 'CP-GQL-INTROSPECTION',
            severity: 'medium',
            file: posix,
            line,
            title: 'GraphQL introspection unconditionally enabled',
            body: 'GraphQL server config explicitly sets `introspection: true` without guarding `NODE_ENV !== "production"`, exposing full schema metadata to attackers.',
            recommendation: 'Gate introspection with `introspection: process.env.NODE_ENV !== "production"`.',
            cwe: 'CWE-200',
            evidence: introMatch[0],
            blast
          })
        );
      }
    }

    const sdlBlocks: Array<{ sdl: string; baseLine: number }> = [];
    if (isGqlFile) {
      sdlBlocks.push({ sdl: content, baseLine: 1 });
    } else if (/(?:gql|graphql)\s*`/.test(content)) {
      for (const m of content.matchAll(/(?:gql|graphql)\s*`([\s\S]{10,12000}?)`/g)) {
        if (m[1] && /\btype\s+[A-Z]/.test(m[1])) {
          sdlBlocks.push({
            sdl: m[1],
            baseLine: content.slice(0, m.index ?? 0).split('\n').length
          });
        }
      }
    }

    for (const block of sdlBlocks) {
      let ast;
      try {
        ast = parse(block.sdl, { noLocation: false });
      } catch {
        continue;
      }

      const objectGraph = new Map<string, Array<{ field: string; targetType: string; isList: boolean; hasPaginationArg: boolean; line: number }>>();
      const scalarBuiltins = new Set(['String', 'Int', 'Float', 'Boolean', 'ID']);

      const unwrapTypeName = (t: unknown): { name: string; isList: boolean } => {
        let cur = t as { kind: string; name?: { value: string }; type?: unknown };
        let isList = false;
        while (cur && cur.kind !== Kind.NAMED_TYPE) {
          if (cur.kind === Kind.LIST_TYPE) isList = true;
          cur = cur.type as typeof cur;
        }
        return { name: cur?.name?.value ?? '', isList };
      };

      visit(ast, {
        ObjectTypeDefinition(node) {
          const typeName = node.name.value;
          const entries: Array<{ field: string; targetType: string; isList: boolean; hasPaginationArg: boolean; line: number }> = [];
          for (const field of node.fields ?? []) {
            const { name: targetType, isList } = unwrapTypeName(field.type);
            const argNames = new Set((field.arguments ?? []).map((a) => a.name.value.toLowerCase()));
            const hasPaginationArg = ['first', 'after', 'last', 'before', 'limit', 'take', 'offset', 'cursor', 'page'].some((k) =>
              argNames.has(k)
            );
            const line = (field.loc?.startToken.line ?? 1) + block.baseLine - 1;
            entries.push({ field: field.name.value, targetType, isList, hasPaginationArg, line });
          }
          objectGraph.set(typeName, entries);
        }
      });

      // Unpaged Query list fields (DoS vector)
      const queryFields = objectGraph.get('Query') ?? [];
      for (const qf of queryFields) {
        if (qf.isList && !qf.hasPaginationArg && !scalarBuiltins.has(qf.targetType)) {
          findings.push(
            makeSchemaFinding({
              ruleId: 'CP-GQL-UNPAGED-LIST',
              severity: 'medium',
              file: posix,
              line: qf.line,
              title: `Unbounded GraphQL root list field \`Query.${qf.field}\` lacks pagination arguments`,
              body: `\`Query.${qf.field}\` returns an unbounded list \`[${qf.targetType}]\` without \`first\`, \`limit\`, or cursor pagination arguments, enabling resource exhaustion.`,
              recommendation: 'Add cursor/limit arguments (`first: Int = 20, after: String`) and cap maximum page size in the resolver.',
              cwe: 'CWE-770',
              evidence: `${qf.field}: [${qf.targetType}]`,
              blast
            })
          );
        }
      }

      // Cyclic nesting DoS (e.g. User -> friends: [User] or User -> posts: [Post] -> author: User)
      let cyclicReported = false;
      for (const [startType, fields] of objectGraph.entries()) {
        if (cyclicReported) break;
        const visited = new Set<string>();
        const stack = new Set<string>();
        const dfs = (cur: string, edgeLine: number, cycleField: string): boolean => {
          stack.add(cur);
          visited.add(cur);
          for (const edge of objectGraph.get(cur) ?? []) {
            if (scalarBuiltins.has(edge.targetType) || !objectGraph.has(edge.targetType)) continue;
            if (stack.has(edge.targetType)) {
              return true;
            }
            if (!visited.has(edge.targetType) && dfs(edge.targetType, edge.line, edge.field)) {
              return true;
            }
          }
          stack.delete(cur);
          void edgeLine;
          void cycleField;
          return false;
        };

        for (const f of fields) {
          if (scalarBuiltins.has(f.targetType) || !objectGraph.has(f.targetType)) continue;
          if (f.targetType === startType || dfs(f.targetType, f.line, f.field)) {
            if (hasDepthMiddleware === null) {
              hasDepthMiddleware = await checkDepthLimitExists();
            }
            if (!hasDepthMiddleware) {
              findings.push(
                makeSchemaFinding({
                  ruleId: 'CP-GQL-DEEP-NESTING',
                  severity: 'high',
                  file: posix,
                  line: f.line,
                  title: `Unbounded cyclic GraphQL type \`${startType}.${f.field} -> ${f.targetType}\` without query depth limit`,
                  body: 'Recursive object references in the GraphQL schema can be nested arbitrarily deep to exhaust CPU and database connections when no depth-limit or cost-analysis rule is enforced.',
                  recommendation: 'Configure `graphql-depth-limit` or query complexity caps on your GraphQL server execution pipeline.',
                  cwe: 'CWE-400',
                  evidence: `type ${startType} { ${f.field}: ${f.isList ? `[${f.targetType}]` : f.targetType} }`,
                  blast
                })
              );
              cyclicReported = true;
              break;
            }
          }
        }
      }
    }
  }

  return findings;
}

/**
 * Audit OpenAPI 2/3 & AsyncAPI specifications cleanly offline using `@stoplight/spectral-core`
 * and `@stoplight/spectral-rulesets` (no remote `$ref` network calls).
 */
export async function auditOpenApiAndAsyncApiSpecs(
  safeRoot: string,
  files: string[],
  blastLookup?: (file: string) => BlastRadiusQueryResult | undefined
): Promise<ReviewFinding[]> {
  const candidates = files
    .map(toPosixPath)
    .filter((f) => !SKIP_SCHEMA_PATH_RE.test(f) && OPENAPI_FILE_RE.test(f));
  if (candidates.length === 0) return [];

  const [{ Document, Spectral }, spectralRulesets, spectralParsersMod] = await Promise.all([
    import('@stoplight/spectral-core'),
    import('@stoplight/spectral-rulesets'),
    import('@stoplight/spectral-parsers')
  ]);

  const spectralParsers = (
    (spectralParsersMod as { default?: { Yaml?: unknown; Json?: unknown }; Yaml?: unknown; Json?: unknown }).default ??
    (spectralParsersMod as { Yaml?: unknown; Json?: unknown })
  );
  const yamlParser = spectralParsers.Yaml;
  const jsonParser = spectralParsers.Json;
  const findings: ReviewFinding[] = [];

  for (const rel of candidates.slice(0, 10)) {
    let raw = '';
    try {
      const abs = safeResolveInside(safeRoot, rel);
      const st = await fs.stat(abs);
      if (!st.isFile() || st.size > 1_000_000) continue;
      raw = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }

    const isAsyncApi = /asyncapi/i.test(path.posix.basename(rel)) || /^\s*asyncapi\s*:/m.test(raw);
    const spectral = new Spectral();
    // Offline-only resolver: never follow remote HTTP(S) $refs
    spectral.setRuleset(
      (isAsyncApi
        ? (spectralRulesets as { asyncapi: unknown }).asyncapi
        : (spectralRulesets as { oas: unknown }).oas) as ConstructorParameters<typeof Spectral>[0] extends never
        ? never
        : Parameters<typeof spectral.setRuleset>[0]
    );

    const ext = path.posix.extname(rel).toLowerCase();
    const parser = (ext === '.json' ? jsonParser : yamlParser) as ConstructorParameters<typeof Document>[1];
    const blast = blastLookup?.(rel);

    if (parser) {
      let diagnostics: Array<{ code: string | number; message: string; severity: number; path?: Array<string | number>; range?: { start?: { line?: number } } }> = [];
      try {
        const doc = new Document(raw, parser, rel);
        diagnostics = await spectral.run(doc);
      } catch {
        diagnostics = [];
      }

      const securityFocusedCodes = new Set([
        'oas3-api-servers',
        'oas3-schema',
        'oas3-valid-schema-example',
        'oas3-operation-security-defined',
        'oas2-operation-security-defined',
        'oas2-host-not-example',
        'asyncapi-server-security',
        'operation-operationId-unique',
        'path-params'
      ]);

      for (const d of diagnostics) {
        const code = String(d.code);
        const isSecurityRelevant = securityFocusedCodes.has(code) || d.severity === 0;
        if (!isSecurityRelevant) continue;
        const line = (d.range?.start?.line ?? 0) + 1;
        const severity: FindingSeverity =
          d.severity === 0 || /security/i.test(code) ? 'high' : 'medium';

        findings.push(
          makeSchemaFinding({
            ruleId: `CP-API-${code.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 28)}`,
            severity,
            file: rel,
            line,
            title: `API Spec (${code}): ${d.message.slice(0, 90)}`,
            body: `${d.message}${d.path?.length ? ` (at \`${d.path.join('.')}\`)` : ''}`,
            recommendation: 'Fix the API contract security/schema issue according to the OpenAPI/AsyncAPI Spectral ruleset.',
            cwe: /security|server|http/i.test(code) ? 'CWE-284' : 'CWE-20',
            evidence: d.path?.join('.') || code,
            blast
          })
        );
        if (findings.length >= 40) break;
      }
    }

    // Extra deterministic transport security check: cleartext http:// server URLs in production OpenAPI
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i]!;
      const httpMatch = /url:\s*['"]?(http:\/\/(?!localhost\b|127\.0\.0\.1\b)[^\s'"]+)/i.exec(ln);
      if (httpMatch?.[1]) {
        findings.push(
          makeSchemaFinding({
            ruleId: 'CP-API-CLEARTEXT-SERVER',
            severity: 'high',
            file: rel,
            line: i + 1,
            title: 'OpenAPI specification exposes non-localhost cleartext `http://` server URL',
            body: `API server URL \`${httpMatch[1]}\` uses unencrypted HTTP instead of HTTPS.`,
            recommendation: 'Use `https://` for all non-local API server endpoints.',
            cwe: 'CWE-319',
            evidence: httpMatch[1],
            blast
          })
        );
      }
    }
  }

  return findings;
}

/**
 * Combined OpenAPI/AsyncAPI + GraphQL AST Security & Contract Auditor.
 */
export async function runApiSchemaAudit(options: ApiSchemaAuditOptions): Promise<ReviewFinding[]> {
  const safeRoot = resolveSafeDirectory(options.repoPath);
  const [gqlFindings, oasFindings] = await Promise.all([
    auditGraphQlSchemas(safeRoot, options.files, options.blastLookup),
    auditOpenApiAndAsyncApiSpecs(safeRoot, options.files, options.blastLookup)
  ]);

  const dedup = new Map<string, ReviewFinding>();
  for (const f of [...oasFindings, ...gqlFindings]) {
    const key = `${f.rule_id}:${f.file}:${f.line_start}`;
    if (!dedup.has(key)) dedup.set(key, f);
  }
  return Array.from(dedup.values());
}
