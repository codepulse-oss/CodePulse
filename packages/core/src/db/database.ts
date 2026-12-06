import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SQLITE_SCHEMA_SQL } from './schema.js';
import type {
  AstEdgeRecord,
  AstNodeRecord,
  FindingStatus,
  ReviewFinding,
  ReviewOutput
} from '../types/review.js';
import { maskSecrets } from '../utils/platform.js';

export type RepoSourceType =
  | 'local'
  | 'github'
  | 'external_public'
  | 'gitlab'
  | 'bitbucket'
  | 'azure-devops'
  | 'gitea'
  | 'generic-git';

export interface RepoRecord {
  id: string;
  name: string;
  localPath: string | null;
  githubOwner: string | null;
  githubRepo: string | null;
  defaultBranch: string;
  authMode: 'local' | 'pat' | 'github_app';
  sourceType: RepoSourceType;
  isOwnedByUser: boolean;
  providerUrl: string | null;
  autofixEnabled: boolean;
  lastIndexedSha: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobRow {
  id: string;
  repoId: string;
  repoName?: string;
  target: string;
  mode: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  currentStep: string | null;
  baseRef: string | null;
  headRef: string | null;
  prNumber: number | null;
  verdict: string | null;
  mergeGatePassed: boolean | null;
  summary: string | null;
  resultJson: ReviewOutput | null;
  tokensUsed: number;
  estimatedCostUsd: number;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface OutputRuleRecord {
  id: string;
  repoId: string | null;
  exportDir: string;
  filenameTemplate: string;
  autoSave: boolean;
  postGithubComments: boolean;
  commentPolicy: 'fresh_per_commit' | 'update_summary';
  minSeverity: 'critical' | 'high' | 'medium' | 'low';
  updatedAt: string;
}

export interface SliceRecord {
  id: string;
  repoId: string;
  jobId: string | null;
  name: string;
  domain: string;
  files: string[];
  treeSha: string | null;
  status: 'pending' | 'running' | 'completed' | 'failed';
  riskScore: number;
  summary: string | null;
  updatedAt: string;
}

export interface PatchAttemptRecord {
  id: string;
  findingId: string;
  repoId: string;
  worktreePath: string;
  branchName: string;
  diffPatch: string;
  checksPassed: boolean;
  checksOutput: string | null;
  status: 'uncertain' | 'verified_fixed' | 'still_open' | 'discarded';
  prUrl: string | null;
  createdAt: string;
  revalidatedAt: string | null;
}

export interface PrThreadRecord {
  id: string;
  repoId: string;
  prNumber: number;
  githubCommentId: string | null;
  file: string;
  line: number;
  findingId: string | null;
  status: 'open' | 'resolved' | 'still_open';
  lastCommitSha: string | null;
  roundNumber: number;
  updatedAt: string;
}

export class CodePulseDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath: string = ':memory:') {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(SQLITE_SCHEMA_SQL);
    this.ensureAdditiveSchemaColumns();
  }

  private ensureAdditiveSchemaColumns(): void {
    const rows = this.db.prepare('PRAGMA table_info(repos)').all() as Array<{ name?: string }>;
    const cols = new Set(rows.map((r) => String(r.name ?? '')));
    if (!cols.has('source_type')) {
      this.db.exec("ALTER TABLE repos ADD COLUMN source_type TEXT NOT NULL DEFAULT 'local'");
    }
    if (!cols.has('is_owned_by_user')) {
      this.db.exec('ALTER TABLE repos ADD COLUMN is_owned_by_user INTEGER NOT NULL DEFAULT 1');
    }
    if (!cols.has('provider_url')) {
      this.db.exec('ALTER TABLE repos ADD COLUMN provider_url TEXT');
    }
    const astRows = this.db.prepare('PRAGMA table_info(ast_nodes)').all() as Array<{ name?: string }>;
    const astCols = new Set(astRows.map((r) => String(r.name ?? '')));
    if (!astCols.has('cyclomatic_complexity')) {
      this.db.exec('ALTER TABLE ast_nodes ADD COLUMN cyclomatic_complexity INTEGER NOT NULL DEFAULT 1');
    }
    if (!astCols.has('cognitive_complexity')) {
      this.db.exec('ALTER TABLE ast_nodes ADD COLUMN cognitive_complexity INTEGER NOT NULL DEFAULT 0');
    }
    if (!astCols.has('line_count')) {
      this.db.exec('ALTER TABLE ast_nodes ADD COLUMN line_count INTEGER NOT NULL DEFAULT 1');
    }
  }

  close(): void {
    try {
      if (this.dbPath !== ':memory:') {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
    } catch {
      // Ignore checkpoint errors during teardown
    }
    this.db.close();
  }

  // --- Repos ---
  upsertRepo(input: {
    id?: string;
    name: string;
    localPath?: string | null;
    githubOwner?: string | null;
    githubRepo?: string | null;
    defaultBranch?: string;
    authMode?: 'local' | 'pat' | 'github_app';
    sourceType?: RepoSourceType;
    isOwnedByUser?: boolean;
    providerUrl?: string | null;
    autofixEnabled?: boolean;
  }): RepoRecord {
    const now = new Date().toISOString();
    const existing = input.id
      ? this.getRepo(input.id)
      : input.localPath
        ? this.getRepoByLocalPath(input.localPath)
        : null;
    const id = existing?.id ?? input.id ?? crypto.randomUUID();
    const inferredSourceType: RepoSourceType =
      input.sourceType ??
      existing?.sourceType ??
      (input.githubOwner && input.githubRepo ? 'github' : 'local');
    const inferredOwned =
      input.isOwnedByUser !== undefined
        ? (input.isOwnedByUser ? 1 : 0)
        : existing !== null
          ? (existing.isOwnedByUser ? 1 : 0)
          : 1;

    if (existing) {
      this.db
        .prepare(
          `UPDATE repos SET name = ?, local_path = ?, github_owner = ?, github_repo = ?,
           default_branch = ?, auth_mode = ?, source_type = ?, is_owned_by_user = ?, provider_url = ?,
           autofix_enabled = ?, updated_at = ? WHERE id = ?`
        )
        .run(
          input.name,
          input.localPath ?? existing.localPath,
          input.githubOwner ?? existing.githubOwner,
          input.githubRepo ?? existing.githubRepo,
          input.defaultBranch ?? existing.defaultBranch,
          input.authMode ?? existing.authMode,
          inferredSourceType,
          inferredOwned,
          input.providerUrl !== undefined ? input.providerUrl : existing.providerUrl,
          input.autofixEnabled !== undefined ? (input.autofixEnabled ? 1 : 0) : (existing.autofixEnabled ? 1 : 0),
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO repos (id, name, local_path, github_owner, github_repo, default_branch, auth_mode, source_type, is_owned_by_user, provider_url, autofix_enabled, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.name,
          input.localPath ?? null,
          input.githubOwner ?? null,
          input.githubRepo ?? null,
          input.defaultBranch ?? 'main',
          input.authMode ?? 'local',
          inferredSourceType,
          inferredOwned,
          input.providerUrl ?? null,
          input.autofixEnabled ? 1 : 0,
          now,
          now
        );
    }
    return this.getRepo(id)!;
  }

  getRepo(id: string): RepoRecord | null {
    const row = this.db.prepare('SELECT * FROM repos WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRepo(row) : null;
  }

  getRepoByLocalPath(localPath: string): RepoRecord | null {
    const row = this.db.prepare('SELECT * FROM repos WHERE local_path = ?').get(localPath) as Record<string, unknown> | undefined;
    return row ? this.mapRepo(row) : null;
  }

  listRepos(): RepoRecord[] {
    const rows = this.db.prepare('SELECT * FROM repos ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRepo(r));
  }

  updateRepoIndexedSha(repoId: string, sha: string): void {
    this.db.prepare('UPDATE repos SET last_indexed_sha = ?, updated_at = ? WHERE id = ?').run(sha, new Date().toISOString(), repoId);
  }

  deleteRepo(repoId: string): boolean {
    const info = this.db.prepare('DELETE FROM repos WHERE id = ?').run(repoId);
    return Number(info.changes ?? 0) > 0;
  }

  private mapRepo(row: Record<string, unknown>): RepoRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      localPath: row.local_path ? String(row.local_path) : null,
      githubOwner: row.github_owner ? String(row.github_owner) : null,
      githubRepo: row.github_repo ? String(row.github_repo) : null,
      defaultBranch: String(row.default_branch),
      authMode: (row.auth_mode as RepoRecord['authMode']) ?? 'local',
      sourceType: (row.source_type as RepoSourceType) ?? 'local',
      isOwnedByUser: row.is_owned_by_user === undefined ? true : Number(row.is_owned_by_user) === 1,
      providerUrl: row.provider_url ? String(row.provider_url) : null,
      autofixEnabled: Number(row.autofix_enabled) === 1,
      lastIndexedSha: row.last_indexed_sha ? String(row.last_indexed_sha) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  // --- Jobs ---
  createJob(input: {
    id?: string;
    repoId: string;
    target: string;
    mode: string;
    baseRef?: string;
    headRef?: string;
    prNumber?: number;
  }): JobRow {
    const id = input.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO jobs (id, repo_id, target, mode, status, progress, base_ref, head_ref, pr_number, created_at)
         VALUES (?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)`
      )
      .run(id, input.repoId, input.target, input.mode, input.baseRef ?? null, input.headRef ?? null, input.prNumber ?? null, now);
    return this.getJob(id)!;
  }

  updateJobProgress(
    jobId: string,
    patch: {
      status?: JobRow['status'];
      progress?: number;
      currentStep?: string | null;
      verdict?: string | null;
      mergeGatePassed?: boolean | null;
      summary?: string | null;
      result?: ReviewOutput | null;
      tokensUsed?: number;
      estimatedCostUsd?: number;
      errorMessage?: string | null;
    }
  ): JobRow | null {
    const existing = this.getJob(jobId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextStatus = patch.status ?? existing.status;
    const startedAt = existing.startedAt ?? (nextStatus === 'running' ? now : null);
    const completedAt =
      nextStatus === 'completed' || nextStatus === 'failed' || nextStatus === 'cancelled'
        ? existing.completedAt ?? now
        : null;

    const safeSummary = patch.summary !== undefined ? (patch.summary ? maskSecrets(patch.summary) : null) : existing.summary;
    const safeError = patch.errorMessage !== undefined ? (patch.errorMessage ? maskSecrets(patch.errorMessage) : null) : existing.errorMessage;
    const resultJson =
      patch.result !== undefined
        ? patch.result
          ? maskSecrets(JSON.stringify(patch.result))
          : null
        : existing.resultJson
          ? JSON.stringify(existing.resultJson)
          : null;

    this.db
      .prepare(
        `UPDATE jobs SET
          status = ?, progress = ?, current_step = ?, verdict = ?, merge_gate_passed = ?,
          summary = ?, result_json = ?, tokens_used = ?, estimated_cost_usd = ?,
          error_message = ?, started_at = ?, completed_at = ?
         WHERE id = ?`
      )
      .run(
        nextStatus,
        patch.progress ?? existing.progress,
        patch.currentStep !== undefined ? patch.currentStep : existing.currentStep,
        patch.verdict !== undefined ? patch.verdict : existing.verdict,
        patch.mergeGatePassed !== undefined
          ? patch.mergeGatePassed === null
            ? null
            : patch.mergeGatePassed
              ? 1
              : 0
          : existing.mergeGatePassed === null
            ? null
            : existing.mergeGatePassed
              ? 1
              : 0,
        safeSummary,
        resultJson,
        patch.tokensUsed ?? existing.tokensUsed,
        patch.estimatedCostUsd ?? existing.estimatedCostUsd,
        safeError,
        startedAt,
        completedAt,
        jobId
      );

    return this.getJob(jobId);
  }

  getJob(jobId: string): JobRow | null {
    const row = this.db
      .prepare(
        `SELECT j.*, r.name AS repo_name
         FROM jobs j
         LEFT JOIN repos r ON r.id = j.repo_id
         WHERE j.id = ?`
      )
      .get(jobId) as Record<string, unknown> | undefined;
    return row ? this.mapJob(row) : null;
  }

  listJobs(limit = 50): JobRow[] {
    const rows = this.db
      .prepare(
        `SELECT j.*, r.name AS repo_name
         FROM jobs j
         LEFT JOIN repos r ON r.id = j.repo_id
         ORDER BY j.created_at DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapJob(r));
  }

  /**
   * Lightweight job list omitting heavy `result_json` blobs so polling/WS refreshes never lag the UI.
   */
  listJobSummaries(limit = 50): JobRow[] {
    const rows = this.db
      .prepare(
        `SELECT j.id, j.repo_id, r.name AS repo_name, j.target, j.mode, j.status, j.progress, j.current_step,
                j.base_ref, j.head_ref, j.pr_number, j.verdict, j.merge_gate_passed, j.summary,
                NULL AS result_json, j.tokens_used, j.estimated_cost_usd,
                j.error_message, j.created_at, j.started_at, j.completed_at
         FROM jobs j
         LEFT JOIN repos r ON r.id = j.repo_id
         ORDER BY j.created_at DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapJob(r));
  }

  /**
   * Reconcile leftover `queued` or `running` rows from a previous closed/crashed session so no zombie cards appear on boot.
   */
  reconcileZombieJobs(): number {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `UPDATE jobs
         SET status = 'cancelled',
             current_step = 'Interrupted when app closed — click Retry or Clear',
             completed_at = COALESCE(completed_at, ?)
         WHERE status IN ('running', 'queued')`
      )
      .run(now);
    return Number(info.changes ?? 0);
  }

  findActiveDuplicateJob(repoId: string, target: string, prNumber?: number | null): JobRow | null {
    const row = this.db
      .prepare(
        `SELECT j.*, r.name AS repo_name
         FROM jobs j
         LEFT JOIN repos r ON r.id = j.repo_id
         WHERE j.repo_id = ?
           AND j.target = ?
           AND COALESCE(j.pr_number, -1) = ?
           AND j.status IN ('running', 'queued')
         ORDER BY j.created_at DESC
         LIMIT 1`
      )
      .get(repoId, target, prNumber ?? -1) as Record<string, unknown> | undefined;
    return row ? this.mapJob(row) : null;
  }

  clearCompletedJobs(): number {
    const info = this.db
      .prepare(`DELETE FROM jobs WHERE status IN ('completed', 'failed', 'cancelled')`)
      .run();
    return Number(info.changes ?? 0);
  }

  private mapJob(row: Record<string, unknown>): JobRow {
    return {
      id: String(row.id),
      repoId: String(row.repo_id),
      ...(row.repo_name ? { repoName: String(row.repo_name) } : {}),
      target: String(row.target),
      mode: String(row.mode),
      status: row.status as JobRow['status'],
      progress: Number(row.progress),
      currentStep: row.current_step ? String(row.current_step) : null,
      baseRef: row.base_ref ? String(row.base_ref) : null,
      headRef: row.head_ref ? String(row.head_ref) : null,
      prNumber: row.pr_number !== null && row.pr_number !== undefined ? Number(row.pr_number) : null,
      verdict: row.verdict ? String(row.verdict) : null,
      mergeGatePassed:
        row.merge_gate_passed !== null && row.merge_gate_passed !== undefined
          ? Number(row.merge_gate_passed) === 1
          : null,
      summary: row.summary ? String(row.summary) : null,
      resultJson: row.result_json ? (JSON.parse(String(row.result_json)) as ReviewOutput) : null,
      tokensUsed: Number(row.tokens_used ?? 0),
      estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
      startedAt: row.started_at ? String(row.started_at) : null,
      completedAt: row.completed_at ? String(row.completed_at) : null
    };
  }

  // --- AST Graph & File Cache ---
  getFileCacheMap(repoId: string): Map<string, string> {
    const rows = this.db
      .prepare('SELECT file, sha256 FROM file_index_cache WHERE repo_id = ?')
      .all(repoId) as Array<{ file: string; sha256: string }>;
    const map = new Map<string, string>();
    for (const row of rows) map.set(row.file, row.sha256);
    return map;
  }

  replaceFileAst(
    repoId: string,
    file: string,
    fileSha: string,
    language: string,
    nodes: AstNodeRecord[],
    edges: AstEdgeRecord[]
  ): void {
    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM ast_edges WHERE repo_id = ? AND file = ?').run(repoId, file);
      this.db.prepare('DELETE FROM ast_nodes WHERE repo_id = ? AND file = ?').run(repoId, file);

      const insertNode = this.db.prepare(
        `INSERT INTO ast_nodes (id, repo_id, file, kind, name, qualified_name, line_start, line_end, signature, language, cyclomatic_complexity, cognitive_complexity, line_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const n of nodes) {
        insertNode.run(
          n.id,
          repoId,
          n.file,
          n.kind,
          n.name,
          n.qualifiedName,
          n.lineStart,
          n.lineEnd,
          n.signature ?? null,
          n.language,
          n.cyclomaticComplexity ?? 1,
          n.cognitiveComplexity ?? 0,
          n.lineCount ?? Math.max(1, n.lineEnd - n.lineStart + 1)
        );
      }

      const insertEdge = this.db.prepare(
        `INSERT INTO ast_edges (id, repo_id, source_node_id, target_name, target_node_id, kind, file, line)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const e of edges) {
        insertEdge.run(e.id, repoId, e.sourceNodeId, e.targetName, e.targetNodeId ?? null, e.kind, e.file, e.line);
      }

      this.db
        .prepare(
          `INSERT INTO file_index_cache (repo_id, file, sha256, language, indexed_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(repo_id, file) DO UPDATE SET sha256 = excluded.sha256, language = excluded.language, indexed_at = excluded.indexed_at`
        )
        .run(repoId, file, fileSha, language, now);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  removeFileAst(repoId: string, file: string): void {
    this.db.prepare('DELETE FROM ast_edges WHERE repo_id = ? AND file = ?').run(repoId, file);
    this.db.prepare('DELETE FROM ast_nodes WHERE repo_id = ? AND file = ?').run(repoId, file);
    this.db.prepare('DELETE FROM file_index_cache WHERE repo_id = ? AND file = ?').run(repoId, file);
  }

  getAstNodesForRepo(repoId: string): AstNodeRecord[] {
    const rows = this.db.prepare('SELECT * FROM ast_nodes WHERE repo_id = ?').all(repoId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      file: String(r.file),
      kind: r.kind as AstNodeRecord['kind'],
      name: String(r.name),
      qualifiedName: String(r.qualified_name),
      lineStart: Number(r.line_start),
      lineEnd: Number(r.line_end),
      signature: r.signature ? String(r.signature) : undefined,
      language: String(r.language),
      cyclomaticComplexity: r.cyclomatic_complexity != null ? Number(r.cyclomatic_complexity) : 1,
      cognitiveComplexity: r.cognitive_complexity != null ? Number(r.cognitive_complexity) : 0,
      lineCount: r.line_count != null ? Number(r.line_count) : Math.max(1, Number(r.line_end) - Number(r.line_start) + 1)
    }));
  }

  getAstEdgesForRepo(repoId: string): AstEdgeRecord[] {
    const rows = this.db.prepare('SELECT * FROM ast_edges WHERE repo_id = ?').all(repoId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      sourceNodeId: String(r.source_node_id),
      targetName: String(r.target_name),
      targetNodeId: r.target_node_id ? String(r.target_node_id) : undefined,
      kind: r.kind as AstEdgeRecord['kind'],
      file: String(r.file),
      line: Number(r.line)
    }));
  }

  // --- Findings ---
  saveFindings(jobId: string, repoId: string, findings: ReviewFinding[]): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT OR REPLACE INTO findings (
        id, job_id, repo_id, severity, tier, confidence, category, title, body,
        file, line_start, line_end, symbol, source, rule_id, blast_radius_json,
        recommendation, patch_suggestion, evidence, debate_json, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.db.exec('BEGIN');
    try {
      for (const f of findings) {
        stmt.run(
          f.id,
          jobId,
          repoId,
          f.severity,
          f.tier ?? null,
          f.confidence,
          f.category,
          maskSecrets(f.title),
          maskSecrets(f.body),
          f.file,
          f.line_start,
          f.line_end,
          f.symbol ?? null,
          f.source,
          f.rule_id ?? null,
          JSON.stringify(f.blast_radius),
          maskSecrets(f.recommendation),
          f.patch_suggestion ? maskSecrets(f.patch_suggestion) : null,
          f.evidence ? maskSecrets(f.evidence) : null,
          f.debate ? JSON.stringify(f.debate) : null,
          f.status,
          now,
          now
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getFindingsByJob(jobId: string): ReviewFinding[] {
    const rows = this.db.prepare('SELECT * FROM findings WHERE job_id = ?').all(jobId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapFinding(r));
  }

  listFindingsForRepo(repoId: string, limit = 120): ReviewFinding[] {
    const rows = this.db
      .prepare('SELECT * FROM findings WHERE repo_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(repoId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapFinding(r));
  }

  getFinding(findingId: string): (ReviewFinding & { jobId: string; repoId: string }) | null {
    const row = this.db.prepare('SELECT * FROM findings WHERE id = ?').get(findingId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      ...this.mapFinding(row),
      jobId: String(row.job_id),
      repoId: String(row.repo_id)
    };
  }

  updateFindingStatus(findingId: string, status: FindingStatus): void {
    this.db.prepare('UPDATE findings SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), findingId);
  }

  private mapFinding(row: Record<string, unknown>): ReviewFinding {
    return {
      id: String(row.id),
      severity: row.severity as ReviewFinding['severity'],
      tier: row.tier ? (String(row.tier) as ReviewFinding['tier']) : undefined,
      confidence: Number(row.confidence),
      category: row.category as ReviewFinding['category'],
      title: String(row.title),
      body: String(row.body),
      file: String(row.file),
      line_start: Number(row.line_start),
      line_end: Number(row.line_end),
      symbol: row.symbol ? String(row.symbol) : undefined,
      source: row.source as ReviewFinding['source'],
      rule_id: row.rule_id ? String(row.rule_id) : undefined,
      blast_radius: JSON.parse(String(row.blast_radius_json)),
      recommendation: String(row.recommendation),
      patch_suggestion: row.patch_suggestion ? String(row.patch_suggestion) : undefined,
      evidence: row.evidence ? String(row.evidence) : undefined,
      debate: row.debate_json ? JSON.parse(String(row.debate_json)) : undefined,
      status: row.status as FindingStatus
    };
  }

  // --- Slices (Semantic Feature Map) ---
  upsertSlice(slice: Omit<SliceRecord, 'updatedAt'>): SliceRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO slices (id, repo_id, job_id, name, domain, files_json, tree_sha, status, risk_score, summary, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           files_json = excluded.files_json, tree_sha = excluded.tree_sha, status = excluded.status,
           risk_score = excluded.risk_score, summary = excluded.summary, updated_at = excluded.updated_at`
      )
      .run(
        slice.id,
        slice.repoId,
        slice.jobId,
        slice.name,
        slice.domain,
        JSON.stringify(slice.files),
        slice.treeSha,
        slice.status,
        slice.riskScore,
        slice.summary,
        now
      );
    return { ...slice, updatedAt: now };
  }

  listSlices(repoId: string, jobId?: string): SliceRecord[] {
    const rows = jobId
      ? (this.db.prepare('SELECT * FROM slices WHERE repo_id = ? AND job_id = ?').all(repoId, jobId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM slices WHERE repo_id = ?').all(repoId) as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      jobId: r.job_id ? String(r.job_id) : null,
      name: String(r.name),
      domain: String(r.domain),
      files: JSON.parse(String(r.files_json)) as string[],
      treeSha: r.tree_sha ? String(r.tree_sha) : null,
      status: r.status as SliceRecord['status'],
      riskScore: Number(r.risk_score),
      summary: r.summary ? String(r.summary) : null,
      updatedAt: String(r.updated_at)
    }));
  }

  // --- Patch Attempts ---
  savePatchAttempt(attempt: Omit<PatchAttemptRecord, 'createdAt' | 'revalidatedAt'>): PatchAttemptRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO patch_attempts
         (id, finding_id, repo_id, worktree_path, branch_name, diff_patch, checks_passed, checks_output, status, pr_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        attempt.id,
        attempt.findingId,
        attempt.repoId,
        attempt.worktreePath,
        attempt.branchName,
        maskSecrets(attempt.diffPatch),
        attempt.checksPassed ? 1 : 0,
        attempt.checksOutput ? maskSecrets(attempt.checksOutput) : null,
        attempt.status,
        attempt.prUrl ?? null,
        now
      );
    return { ...attempt, createdAt: now, revalidatedAt: null };
  }

  updatePatchAttemptStatus(id: string, status: PatchAttemptRecord['status'], prUrl?: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE patch_attempts SET status = ?, pr_url = COALESCE(?, pr_url), revalidated_at = ? WHERE id = ?')
      .run(status, prUrl ?? null, now, id);
  }

  listPatchAttempts(repoId?: string): PatchAttemptRecord[] {
    const rows = repoId
      ? (this.db.prepare('SELECT * FROM patch_attempts WHERE repo_id = ? ORDER BY created_at DESC').all(repoId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM patch_attempts ORDER BY created_at DESC').all() as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      findingId: String(r.finding_id),
      repoId: String(r.repo_id),
      worktreePath: String(r.worktree_path),
      branchName: String(r.branch_name),
      diffPatch: String(r.diff_patch),
      checksPassed: Number(r.checks_passed) === 1,
      checksOutput: r.checks_output ? String(r.checks_output) : null,
      status: r.status as PatchAttemptRecord['status'],
      prUrl: r.pr_url ? String(r.pr_url) : null,
      createdAt: String(r.created_at),
      revalidatedAt: r.revalidated_at ? String(r.revalidated_at) : null
    }));
  }

  // --- Output Rules ---
  upsertOutputRule(rule: Omit<OutputRuleRecord, 'updatedAt'>): OutputRuleRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO output_rules (id, repo_id, export_dir, filename_template, auto_save, post_github_comments, comment_policy, min_severity, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           export_dir = excluded.export_dir, filename_template = excluded.filename_template,
           auto_save = excluded.auto_save, post_github_comments = excluded.post_github_comments,
           comment_policy = excluded.comment_policy, min_severity = excluded.min_severity, updated_at = excluded.updated_at`
      )
      .run(
        rule.id,
        rule.repoId,
        rule.exportDir,
        rule.filenameTemplate,
        rule.autoSave ? 1 : 0,
        rule.postGithubComments ? 1 : 0,
        rule.commentPolicy,
        rule.minSeverity,
        now
      );
    return { ...rule, updatedAt: now };
  }

  getOutputRuleForRepo(repoId: string | null): OutputRuleRecord | null {
    const row = repoId
      ? (this.db.prepare('SELECT * FROM output_rules WHERE repo_id = ?').get(repoId) as Record<string, unknown> | undefined)
      : undefined;
    const fallback = row ?? (this.db.prepare('SELECT * FROM output_rules WHERE repo_id IS NULL').get() as Record<string, unknown> | undefined);
    if (!fallback) return null;
    return {
      id: String(fallback.id),
      repoId: fallback.repo_id ? String(fallback.repo_id) : null,
      exportDir: String(fallback.export_dir),
      filenameTemplate: String(fallback.filename_template),
      autoSave: Number(fallback.auto_save) === 1,
      postGithubComments: Number(fallback.post_github_comments) === 1,
      commentPolicy: fallback.comment_policy as OutputRuleRecord['commentPolicy'],
      minSeverity: fallback.min_severity as OutputRuleRecord['minSeverity'],
      updatedAt: String(fallback.updated_at)
    };
  }

  // --- Settings ---
  setSetting(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), new Date().toISOString());
  }

  getSetting<T = unknown>(key: string, defaultValue?: T): T | undefined {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined;
    if (!row) return defaultValue;
    return JSON.parse(row.value_json) as T;
  }

  // --- PR Threads (babysit-pr) ---
  upsertPrThread(thread: Omit<PrThreadRecord, 'updatedAt'>): PrThreadRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO pr_threads (id, repo_id, pr_number, github_comment_id, file, line, finding_id, status, last_commit_sha, round_number, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status, last_commit_sha = excluded.last_commit_sha,
           round_number = excluded.round_number, updated_at = excluded.updated_at`
      )
      .run(
        thread.id,
        thread.repoId,
        thread.prNumber,
        thread.githubCommentId,
        thread.file,
        thread.line,
        thread.findingId,
        thread.status,
        thread.lastCommitSha,
        thread.roundNumber,
        now
      );
    return { ...thread, updatedAt: now };
  }

  listPrThreads(repoId: string, prNumber: number): PrThreadRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM pr_threads WHERE repo_id = ? AND pr_number = ?')
      .all(repoId, prNumber) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      prNumber: Number(r.pr_number),
      githubCommentId: r.github_comment_id ? String(r.github_comment_id) : null,
      file: String(r.file),
      line: Number(r.line),
      findingId: r.finding_id ? String(r.finding_id) : null,
      status: r.status as PrThreadRecord['status'],
      lastCommitSha: r.last_commit_sha ? String(r.last_commit_sha) : null,
      roundNumber: Number(r.round_number),
      updatedAt: String(r.updated_at)
    }));
  }

  // --- Project Pulse History ---
  recordPulseScore(input: {
    repoId: string;
    jobId?: string | null;
    findings: ReviewFinding[];
  }): PulseHistoryRecord {
    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of input.findings) {
      if (f.status === 'dismissed' || f.status === 'verified_fixed') continue;
      if (f.severity === 'critical') counts.critical++;
      else if (f.severity === 'high') counts.high++;
      else if (f.severity === 'medium') counts.medium++;
      else counts.low++;
    }
    const pulseScore = computePulseScore(counts);
    const record: PulseHistoryRecord = {
      id: `pulse-${crypto.randomUUID().slice(0, 12)}`,
      repoId: input.repoId,
      jobId: input.jobId ?? null,
      pulseScore,
      criticalCount: counts.critical,
      highCount: counts.high,
      mediumCount: counts.medium,
      lowCount: counts.low,
      totalFindings: counts.critical + counts.high + counts.medium + counts.low,
      createdAt: new Date().toISOString()
    };
    this.db
      .prepare(
        `INSERT INTO pulse_history (id, repo_id, job_id, pulse_score, critical_count, high_count, medium_count, low_count, total_findings, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.repoId,
        record.jobId,
        record.pulseScore,
        record.criticalCount,
        record.highCount,
        record.mediumCount,
        record.lowCount,
        record.totalFindings,
        record.createdAt
      );
    return record;
  }

  listPulseHistory(repoId: string, limit = 30): PulseHistoryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM pulse_history WHERE repo_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(repoId, limit) as Array<Record<string, unknown>>;
    return rows.reverse().map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      jobId: r.job_id ? String(r.job_id) : null,
      pulseScore: Number(r.pulse_score),
      criticalCount: Number(r.critical_count),
      highCount: Number(r.high_count),
      mediumCount: Number(r.medium_count),
      lowCount: Number(r.low_count),
      totalFindings: Number(r.total_findings),
      createdAt: String(r.created_at)
    }));
  }

  getSecurityTrends(repoId: string, days = 90): SecurityTrendsReport {
    const cutoffIso = new Date(Date.now() - Math.max(1, days) * 86_400_000).toISOString();
    const snapshots = this.db
      .prepare('SELECT * FROM pulse_history WHERE repo_id = ? AND created_at >= ? ORDER BY created_at ASC')
      .all(repoId, cutoffIso) as Array<Record<string, unknown>>;

    const findingsRows = this.db
      .prepare('SELECT category, severity, status, created_at, updated_at FROM findings WHERE repo_id = ?')
      .all(repoId) as Array<Record<string, unknown>>;

    let openCount = 0;
    let fixedCount = 0;
    let totalResolutionMs = 0;
    let resolvedWithDuration = 0;
    const catMap = new Map<string, number>();

    for (const row of findingsRows) {
      const st = String(row.status ?? 'open');
      const cat = String(row.category ?? 'security');
      catMap.set(cat, (catMap.get(cat) ?? 0) + 1);
      if (st === 'verified_fixed' || st === 'dismissed') {
        fixedCount++;
        const startMs = Date.parse(String(row.created_at ?? ''));
        const endMs = Date.parse(String(row.updated_at ?? ''));
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
          totalResolutionMs += endMs - startMs;
          resolvedWithDuration++;
        }
      } else {
        openCount++;
      }
    }

    const mttrHours = resolvedWithDuration > 0
      ? Number((totalResolutionMs / resolvedWithDuration / 3_600_000).toFixed(2))
      : 0;

    const topCategories = Array.from(catMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const series = snapshots.map((r) => ({
      date: String(r.created_at).slice(0, 10),
      createdAt: String(r.created_at),
      pulseScore: Number(r.pulse_score),
      critical: Number(r.critical_count),
      high: Number(r.high_count),
      medium: Number(r.medium_count),
      low: Number(r.low_count),
      totalFindings: Number(r.total_findings)
    }));

    const latestScore = series.length > 0 ? series[series.length - 1]!.pulseScore : 100;
    const firstScore = series.length > 0 ? series[0]!.pulseScore : latestScore;

    return {
      repoId,
      days,
      latestPulseScore: latestScore,
      scoreDelta: latestScore - firstScore,
      openCount,
      fixedCount,
      mttrHours,
      topCategories,
      series
    };
  }

  listRepoGroups(): RepoGroupRecord[] {
    const groups = this.db
      .prepare('SELECT * FROM repo_groups ORDER BY updated_at DESC')
      .all() as Array<Record<string, unknown>>;
    return groups.map((g) => {
      const members = this.db
        .prepare('SELECT repo_id, role FROM repo_group_members WHERE group_id = ?')
        .all(String(g.id)) as Array<{ repo_id: string; role: string }>;
      return {
        id: String(g.id),
        name: String(g.name),
        description: g.description ? String(g.description) : undefined,
        repoIds: members.map((m) => String(m.repo_id)),
        createdAt: String(g.created_at),
        updatedAt: String(g.updated_at)
      };
    });
  }

  upsertRepoGroup(input: { id?: string; name: string; description?: string; repoIds: string[] }): RepoGroupRecord {
    const now = new Date().toISOString();
    const existing = input.id
      ? (this.db.prepare('SELECT id, created_at FROM repo_groups WHERE id = ?').get(input.id) as { id: string; created_at: string } | undefined)
      : (this.db.prepare('SELECT id, created_at FROM repo_groups WHERE name = ?').get(input.name) as { id: string; created_at: string } | undefined);

    const id = existing?.id ?? input.id ?? `grp-${crypto.randomUUID().slice(0, 10)}`;
    const createdAt = existing?.created_at ?? now;

    if (existing) {
      this.db
        .prepare('UPDATE repo_groups SET name = ?, description = ?, updated_at = ? WHERE id = ?')
        .run(input.name, input.description ?? null, now, id);
      this.db.prepare('DELETE FROM repo_group_members WHERE group_id = ?').run(id);
    } else {
      this.db
        .prepare('INSERT INTO repo_groups (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, input.name, input.description ?? null, createdAt, now);
    }

    const validRepoSet = new Set(this.listRepos().map((r) => r.id));
    const uniqueRepos = Array.from(new Set(input.repoIds)).filter((rid) => validRepoSet.has(rid));
    const insertMember = this.db.prepare('INSERT OR IGNORE INTO repo_group_members (group_id, repo_id, role) VALUES (?, ?, ?)');
    for (const rid of uniqueRepos) {
      insertMember.run(id, rid, 'service');
    }

    return {
      id,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      repoIds: uniqueRepos,
      createdAt,
      updatedAt: now
    };
  }

  deleteRepoGroup(groupId: string): boolean {
    const res = this.db.prepare('DELETE FROM repo_groups WHERE id = ?').run(groupId);
    return Number(res.changes ?? 0) > 0;
  }

  saveSeoGeoRun(input: {
    repoId?: string | null;
    url: string;
    mode: 'code' | 'live';
    seoScore: number;
    geoScore: number;
    vitalsScore: number;
    a11yScore: number;
    desktopLcpMs?: number | null;
    mobileLcpMs?: number | null;
    desktopCls?: number | null;
    mobileCls?: number | null;
    resultJson: unknown;
  }): SeoGeoRunRecord {
    const id = `seo-${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO seo_geo_runs (
          id, repo_id, url, mode, seo_score, geo_score, vitals_score, a11y_score,
          desktop_lcp_ms, mobile_lcp_ms, desktop_cls, mobile_cls, result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.repoId ?? null,
        input.url,
        input.mode,
        Math.round(input.seoScore),
        Math.round(input.geoScore),
        Math.round(input.vitalsScore),
        Math.round(input.a11yScore),
        input.desktopLcpMs ?? null,
        input.mobileLcpMs ?? null,
        input.desktopCls ?? null,
        input.mobileCls ?? null,
        JSON.stringify(input.resultJson),
        createdAt
      );
    return this.getSeoGeoRun(id)!;
  }

  getSeoGeoRun(id: string): SeoGeoRunRecord | null {
    const r = this.db.prepare('SELECT * FROM seo_geo_runs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    let parsed: unknown = null;
    try {
      parsed = r.result_json ? JSON.parse(String(r.result_json)) : null;
    } catch {
      parsed = null;
    }
    return {
      id: String(r.id),
      repoId: r.repo_id ? String(r.repo_id) : null,
      url: String(r.url),
      mode: r.mode === 'code' ? 'code' : 'live',
      seoScore: Number(r.seo_score ?? 0),
      geoScore: Number(r.geo_score ?? 0),
      vitalsScore: Number(r.vitals_score ?? 0),
      a11yScore: Number(r.a11y_score ?? 0),
      desktopLcpMs: r.desktop_lcp_ms !== null && r.desktop_lcp_ms !== undefined ? Number(r.desktop_lcp_ms) : null,
      mobileLcpMs: r.mobile_lcp_ms !== null && r.mobile_lcp_ms !== undefined ? Number(r.mobile_lcp_ms) : null,
      desktopCls: r.desktop_cls !== null && r.desktop_cls !== undefined ? Number(r.desktop_cls) : null,
      mobileCls: r.mobile_cls !== null && r.mobile_cls !== undefined ? Number(r.mobile_cls) : null,
      resultJson: parsed,
      createdAt: String(r.created_at)
    };
  }

  listSeoGeoRuns(limit = 30, repoId?: string | null): SeoGeoRunSummary[] {
    const rows = (
      repoId
        ? this.db
            .prepare(
              `SELECT id, repo_id, url, mode, seo_score, geo_score, vitals_score, a11y_score,
               desktop_lcp_ms, mobile_lcp_ms, desktop_cls, mobile_cls, created_at
               FROM seo_geo_runs WHERE repo_id = ? ORDER BY created_at DESC LIMIT ?`
            )
            .all(repoId, limit)
        : this.db
            .prepare(
              `SELECT id, repo_id, url, mode, seo_score, geo_score, vitals_score, a11y_score,
               desktop_lcp_ms, mobile_lcp_ms, desktop_cls, mobile_cls, created_at
               FROM seo_geo_runs ORDER BY created_at DESC LIMIT ?`
            )
            .all(limit)
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      repoId: r.repo_id ? String(r.repo_id) : null,
      url: String(r.url),
      mode: r.mode === 'code' ? 'code' : 'live',
      seoScore: Number(r.seo_score ?? 0),
      geoScore: Number(r.geo_score ?? 0),
      vitalsScore: Number(r.vitals_score ?? 0),
      a11yScore: Number(r.a11y_score ?? 0),
      desktopLcpMs: r.desktop_lcp_ms !== null && r.desktop_lcp_ms !== undefined ? Number(r.desktop_lcp_ms) : null,
      mobileLcpMs: r.mobile_lcp_ms !== null && r.mobile_lcp_ms !== undefined ? Number(r.mobile_lcp_ms) : null,
      desktopCls: r.desktop_cls !== null && r.desktop_cls !== undefined ? Number(r.desktop_cls) : null,
      mobileCls: r.mobile_cls !== null && r.mobile_cls !== undefined ? Number(r.mobile_cls) : null,
      createdAt: String(r.created_at)
    }));
  }

  getRepoSchedule(repoId: string): RepoScheduleRecord | null {
    const r = this.db.prepare('SELECT * FROM repo_schedules WHERE repo_id = ?').get(repoId) as
      | Record<string, unknown>
      | undefined;
    if (!r) return null;
    return {
      repoId: String(r.repo_id),
      watchEnabled: Boolean(r.watch_enabled),
      intervalMinutes: Number(r.interval_minutes ?? 0),
      cronExpr: r.cron_expr ? String(r.cron_expr) : null,
      paused: Boolean(r.paused),
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
      updatedAt: String(r.updated_at)
    };
  }

  listRepoSchedules(): RepoScheduleRecord[] {
    const rows = this.db.prepare('SELECT * FROM repo_schedules').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      repoId: String(r.repo_id),
      watchEnabled: Boolean(r.watch_enabled),
      intervalMinutes: Number(r.interval_minutes ?? 0),
      cronExpr: r.cron_expr ? String(r.cron_expr) : null,
      paused: Boolean(r.paused),
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
      updatedAt: String(r.updated_at)
    }));
  }

  upsertRepoSchedule(input: {
    repoId: string;
    watchEnabled?: boolean;
    intervalMinutes?: number;
    cronExpr?: string | null;
    paused?: boolean;
    lastRunAt?: string | null;
    nextRunAt?: string | null;
  }): RepoScheduleRecord {
    const prev = this.getRepoSchedule(input.repoId);
    const now = new Date().toISOString();
    const watch = input.watchEnabled !== undefined ? input.watchEnabled : (prev?.watchEnabled ?? false);
    const interval = input.intervalMinutes !== undefined ? Math.max(0, Math.round(input.intervalMinutes)) : (prev?.intervalMinutes ?? 0);
    const cron = input.cronExpr !== undefined ? input.cronExpr : (prev?.cronExpr ?? null);
    const paused = input.paused !== undefined ? input.paused : (prev?.paused ?? false);
    const lastRun = input.lastRunAt !== undefined ? input.lastRunAt : (prev?.lastRunAt ?? null);
    const nextRun =
      input.nextRunAt !== undefined
        ? input.nextRunAt
        : interval > 0 && !paused
          ? new Date(Date.now() + interval * 60_000).toISOString()
          : (prev?.nextRunAt ?? null);

    this.db
      .prepare(
        `INSERT INTO repo_schedules (repo_id, watch_enabled, interval_minutes, cron_expr, paused, last_run_at, next_run_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(repo_id) DO UPDATE SET
           watch_enabled = excluded.watch_enabled,
           interval_minutes = excluded.interval_minutes,
           cron_expr = excluded.cron_expr,
           paused = excluded.paused,
           last_run_at = excluded.last_run_at,
           next_run_at = excluded.next_run_at,
           updated_at = excluded.updated_at`
      )
      .run(input.repoId, watch ? 1 : 0, interval, cron, paused ? 1 : 0, lastRun, nextRun, now);
    return this.getRepoSchedule(input.repoId)!;
  }

  exportSanitizedBackup(): {
    schemaVersion: string;
    exportedAt: string;
    repos: RepoRecord[];
    settings: Array<{ key: string; value: unknown }>;
    outputRules: OutputRuleRecord[];
    schedules: RepoScheduleRecord[];
    pulseHistory: PulseHistoryRecord[];
    seoGeoRuns: SeoGeoRunSummary[];
  } {
    try {
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE)');
    } catch {
      // Ignore in-memory or non-WAL checkpoints
    }
    const secretKeyRe = /(token|secret|password|api_?key|pat|credential)/i;
    const rawSettings = this.db.prepare('SELECT key, value_json FROM settings').all() as Array<{
      key: string;
      value_json: string;
    }>;
    const cleanSettings = rawSettings
      .filter((s) => !secretKeyRe.test(s.key))
      .map((s) => {
        let val: unknown = null;
        try {
          val = JSON.parse(s.value_json);
        } catch {
          val = s.value_json;
        }
        return { key: s.key, value: val };
      });
    const outputRules = this.db.prepare('SELECT * FROM output_rules').all() as Array<Record<string, unknown>>;
    const pulseRows = this.db.prepare('SELECT * FROM pulse_history ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >;
    return {
      schemaVersion: '3.2.0',
      exportedAt: new Date().toISOString(),
      repos: this.listRepos(),
      settings: cleanSettings,
      outputRules: outputRules.map((r) => ({
        id: String(r.id),
        repoId: r.repo_id ? String(r.repo_id) : null,
        exportDir: String(r.export_dir),
        filenameTemplate: String(r.filename_template),
        autoSave: Boolean(r.auto_save),
        postGithubComments: Boolean(r.post_github_comments),
        commentPolicy: r.comment_policy === 'fresh_per_commit' ? 'fresh_per_commit' : 'update_summary',
        minSeverity: (r.min_severity as OutputRuleRecord['minSeverity']) || 'low',
        updatedAt: String(r.updated_at)
      })),
      schedules: this.listRepoSchedules(),
      pulseHistory: pulseRows.map((p) => ({
        id: String(p.id),
        repoId: String(p.repo_id),
        jobId: p.job_id ? String(p.job_id) : null,
        pulseScore: Number(p.pulse_score ?? 100),
        criticalCount: Number(p.critical_count ?? 0),
        highCount: Number(p.high_count ?? 0),
        mediumCount: Number(p.medium_count ?? 0),
        lowCount: Number(p.low_count ?? 0),
        totalFindings: Number(p.total_findings ?? 0),
        createdAt: String(p.created_at)
      })),
      seoGeoRuns: this.listSeoGeoRuns(50)
    };
  }

  importSanitizedBackup(backup: {
    repos?: Array<{ name: string; localPath?: string | null; githubOwner?: string | null; githubRepo?: string | null; defaultBranch?: string }>;
    settings?: Array<{ key: string; value: unknown }>;
    outputRules?: Array<{ repoId?: string | null; exportDir: string; filenameTemplate?: string; autoSave?: boolean; postGithubComments?: boolean; commentPolicy?: 'update_summary' | 'fresh_per_commit' }>;
  }): { restoredRepos: number; restoredSettings: number; restoredRules: number } {
    const secretKeyRe = /(token|secret|password|api_?key|pat|credential)/i;
    let restoredRepos = 0;
    let restoredSettings = 0;
    let restoredRules = 0;

    for (const r of backup.repos ?? []) {
      if (!r?.name) continue;
      this.upsertRepo({
        name: r.name,
        localPath: r.localPath ?? null,
        githubOwner: r.githubOwner ?? null,
        githubRepo: r.githubRepo ?? null,
        defaultBranch: r.defaultBranch ?? 'main'
      });
      restoredRepos++;
    }
    const now = new Date().toISOString();
    for (const s of backup.settings ?? []) {
      if (!s?.key || secretKeyRe.test(s.key)) continue;
      this.db
        .prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at')
        .run(s.key, JSON.stringify(s.value ?? null), now);
      restoredSettings++;
    }
    for (const rule of backup.outputRules ?? []) {
      if (!rule?.exportDir) continue;
      this.db
        .prepare(
          `INSERT INTO output_rules (id, repo_id, export_dir, filename_template, auto_save, post_github_comments, comment_policy, min_severity, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'low', ?)
           ON CONFLICT(id) DO UPDATE SET export_dir = excluded.export_dir, filename_template = excluded.filename_template, auto_save = excluded.auto_save, post_github_comments = excluded.post_github_comments, comment_policy = excluded.comment_policy, updated_at = excluded.updated_at`
        )
        .run(
          `rule-${rule.repoId || 'default'}`,
          rule.repoId ?? null,
          rule.exportDir,
          rule.filenameTemplate || '{repo}-{branch}-{date}-{mode}.md',
          rule.autoSave ? 1 : 0,
          rule.postGithubComments === false ? 0 : 1,
          rule.commentPolicy === 'fresh_per_commit' ? 'fresh_per_commit' : 'update_summary',
          now
        );
      restoredRules++;
    }
    return { restoredRepos, restoredSettings, restoredRules };
  }

  // --- 24h SQLite Threat/Web API Response Cache ---
  getApiCache<T = unknown>(cacheKey: string): T | null {
    try {
      const now = Date.now();
      const row = this.db
        .prepare('SELECT payload_json, expires_at FROM api_cache WHERE cache_key = ?')
        .get(cacheKey) as { payload_json?: string; expires_at?: number } | undefined;
      if (!row || !row.payload_json || Number(row.expires_at ?? 0) <= now) {
        if (row) {
          this.db.prepare('DELETE FROM api_cache WHERE cache_key = ?').run(cacheKey);
        }
        return null;
      }
      return JSON.parse(row.payload_json) as T;
    } catch {
      return null;
    }
  }

  setApiCache(cacheKey: string, payload: unknown, ttlMs = 86_400_000): void {
    try {
      const now = Date.now();
      const expiresAt = now + ttlMs;
      this.db
        .prepare(
          `INSERT INTO api_cache (cache_key, payload_json, expires_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET
             payload_json = excluded.payload_json,
             expires_at = excluded.expires_at,
             updated_at = excluded.updated_at`
        )
        .run(cacheKey, JSON.stringify(payload), expiresAt, new Date(now).toISOString());
    } catch {
      // Cache write failure is non-fatal
    }
  }

  // --- SQLite Storage Health, Vacuum & Retention ---
  getStorageHealth(): {
    dbSizeBytes: number;
    dbSizeMb: number;
    jobsCount: number;
    findingsCount: number;
    reposCount: number;
    cacheEntriesCount: number;
  } {
    let dbSizeBytes = 0;
    if (this.dbPath !== ':memory:') {
      try {
        dbSizeBytes = fs.statSync(this.dbPath).size;
      } catch {
        dbSizeBytes = 0;
      }
    }
    const countOf = (table: 'jobs' | 'findings' | 'repos' | 'api_cache'): number => {
      let r: { c?: number } | undefined;
      switch (table) {
        case 'jobs':
          r = this.db.prepare('SELECT COUNT(*) AS c FROM jobs').get() as { c?: number } | undefined;
          break;
        case 'findings':
          r = this.db.prepare('SELECT COUNT(*) AS c FROM findings').get() as { c?: number } | undefined;
          break;
        case 'repos':
          r = this.db.prepare('SELECT COUNT(*) AS c FROM repos').get() as { c?: number } | undefined;
          break;
        case 'api_cache':
          r = this.db.prepare('SELECT COUNT(*) AS c FROM api_cache').get() as { c?: number } | undefined;
          break;
      }
      return Number(r?.c ?? 0);
    };
    return {
      dbSizeBytes,
      dbSizeMb: Number((dbSizeBytes / (1024 * 1024)).toFixed(2)),
      jobsCount: countOf('jobs'),
      findingsCount: countOf('findings'),
      reposCount: countOf('repos'),
      cacheEntriesCount: countOf('api_cache')
    };
  }

  optimizeDatabase(): { beforeBytes: number; afterBytes: number } {
    const beforeBytes = this.getStorageHealth().dbSizeBytes;
    try {
      this.db.prepare('DELETE FROM api_cache WHERE expires_at <= ?').run(Date.now());
      if (this.dbPath !== ':memory:') {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        this.db.exec('VACUUM;');
      }
    } catch {
      // Ignore optimize error in restricted handles
    }
    const afterBytes = this.getStorageHealth().dbSizeBytes;
    return { beforeBytes, afterBytes };
  }

  pruneOldJobs(keepLast = 50): number {
    const safeKeep = Math.max(0, Math.min(5000, Math.round(keepLast)));
    const rows = this.db
      .prepare(
        `SELECT id FROM jobs
         WHERE status IN ('completed', 'failed', 'cancelled')
         ORDER BY created_at DESC
         LIMIT -1 OFFSET ?`
      )
      .all(safeKeep) as Array<{ id?: string }>;
    if (rows.length === 0) return 0;
    const del = this.db.prepare('DELETE FROM jobs WHERE id = ?');
    let deleted = 0;
    for (const r of rows) {
      if (r.id) {
        del.run(r.id);
        deleted++;
      }
    }
    return deleted;
  }

  clearApiCache(): number {
    const info = this.db.prepare('DELETE FROM api_cache').run();
    return Number(info.changes ?? 0);
  }

  purgeScanHistory(): { removedJobs: number } {
    const info = this.db.prepare("DELETE FROM jobs WHERE status IN ('completed', 'failed', 'cancelled')").run();
    this.db.prepare('DELETE FROM scan_checkpoints').run();
    this.optimizeDatabase();
    return { removedJobs: Number(info.changes ?? 0) };
  }

  factoryReset(): void {
    this.db.exec(
      `BEGIN IMMEDIATE;
       DELETE FROM findings;
       DELETE FROM jobs;
       DELETE FROM slices;
       DELETE FROM file_index_cache;
       DELETE FROM scan_checkpoints;
       DELETE FROM patch_attempts;
       DELETE FROM pr_threads;
       DELETE FROM output_rules;
       DELETE FROM pulse_history;
       DELETE FROM seo_geo_runs;
       DELETE FROM repo_schedules;
       DELETE FROM repo_group_members;
       DELETE FROM repo_groups;
       DELETE FROM ast_edges;
       DELETE FROM ast_nodes;
       DELETE FROM repos;
       DELETE FROM api_cache;
       DELETE FROM settings;
       COMMIT;`
    );
    this.optimizeDatabase();
  }

  getCompletedCheckpoints(repoId: string, mode: string, auditDepth: string): ScanCheckpointRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, repo_id, job_id, mode, audit_depth, chunk_key, file_path, start_line, end_line, status, findings_json, tokens_used, updated_at
         FROM scan_checkpoints
         WHERE repo_id = ? AND mode = ? AND audit_depth = ? AND status = 'completed'
         ORDER BY updated_at ASC`
      )
      .all(repoId, mode, auditDepth) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      let findings: ReviewFinding[] = [];
      try {
        findings = JSON.parse(String(r.findings_json || '[]')) as ReviewFinding[];
      } catch {
        findings = [];
      }
      return {
        id: String(r.id),
        repoId: String(r.repo_id),
        jobId: r.job_id ? String(r.job_id) : null,
        mode: String(r.mode),
        auditDepth: String(r.audit_depth),
        chunkKey: String(r.chunk_key),
        filePath: String(r.file_path),
        startLine: Number(r.start_line ?? 1),
        endLine: Number(r.end_line ?? 1),
        status: String(r.status),
        findings,
        tokensUsed: Number(r.tokens_used ?? 0),
        updatedAt: String(r.updated_at)
      };
    });
  }

  upsertScanCheckpoint(cp: {
    repoId: string;
    jobId?: string | null;
    mode: string;
    auditDepth: string;
    chunkKey: string;
    filePath: string;
    startLine: number;
    endLine: number;
    findings: ReviewFinding[];
    tokensUsed?: number;
  }): void {
    const now = new Date().toISOString();
    const id = `cp-${crypto.createHash('sha1').update(`${cp.repoId}:${cp.mode}:${cp.auditDepth}:${cp.chunkKey}`).digest('hex').slice(0, 14)}`;
    this.db
      .prepare(
        `INSERT INTO scan_checkpoints (id, repo_id, job_id, mode, audit_depth, chunk_key, file_path, start_line, end_line, status, findings_json, tokens_used, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
         ON CONFLICT(repo_id, mode, audit_depth, chunk_key) DO UPDATE SET
           job_id = excluded.job_id,
           findings_json = excluded.findings_json,
           tokens_used = excluded.tokens_used,
           status = 'completed',
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        cp.repoId,
        cp.jobId ?? null,
        cp.mode,
        cp.auditDepth,
        cp.chunkKey,
        cp.filePath,
        Math.max(1, cp.startLine),
        Math.max(1, cp.endLine),
        JSON.stringify(cp.findings),
        Math.max(0, Math.round(cp.tokensUsed ?? 0)),
        now
      );
  }

  clearScanCheckpoints(repoId: string, mode?: string, auditDepth?: string): number {
    if (mode && auditDepth) {
      const info = this.db
        .prepare('DELETE FROM scan_checkpoints WHERE repo_id = ? AND mode = ? AND audit_depth = ?')
        .run(repoId, mode, auditDepth);
      return Number(info.changes ?? 0);
    }
    const info = this.db.prepare('DELETE FROM scan_checkpoints WHERE repo_id = ?').run(repoId);
    return Number(info.changes ?? 0);
  }
}

export interface ScanCheckpointRecord {
  id: string;
  repoId: string;
  jobId: string | null;
  mode: string;
  auditDepth: string;
  chunkKey: string;
  filePath: string;
  startLine: number;
  endLine: number;
  status: string;
  findings: ReviewFinding[];
  tokensUsed: number;
  updatedAt: string;
}

export interface SeoGeoRunSummary {
  id: string;
  repoId: string | null;
  url: string;
  mode: 'code' | 'live';
  seoScore: number;
  geoScore: number;
  vitalsScore: number;
  a11yScore: number;
  desktopLcpMs: number | null;
  mobileLcpMs: number | null;
  desktopCls: number | null;
  mobileCls: number | null;
  createdAt: string;
}

export interface SeoGeoRunRecord extends SeoGeoRunSummary {
  resultJson: unknown;
}

export interface RepoScheduleRecord {
  repoId: string;
  watchEnabled: boolean;
  intervalMinutes: number;
  cronExpr: string | null;
  paused: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string;
}

export interface RepoGroupRecord {
  id: string;
  name: string;
  description?: string;
  repoIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PulseHistoryRecord {
  id: string;
  repoId: string;
  jobId: string | null;
  pulseScore: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  totalFindings: number;
  createdAt: string;
}

export interface SecurityTrendsReport {
  repoId: string;
  days: number;
  latestPulseScore: number;
  scoreDelta: number;
  openCount: number;
  fixedCount: number;
  mttrHours: number;
  topCategories: Array<{ category: string; count: number }>;
  series: Array<{
    date: string;
    createdAt: string;
    pulseScore: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    totalFindings: number;
  }>;
}

export function computePulseScore(counts: {
  critical: number;
  high: number;
  medium: number;
  low: number;
}): number {
  const penalty =
    counts.critical * 22 + counts.high * 10 + counts.medium * 4 + counts.low * 1;
  return Math.max(0, Math.min(100, 100 - penalty));
}
