import crypto from 'node:crypto';
import {
  computeDeterministicEmbedding,
  generateLocalEmbedding
} from '../ai/local-embeddings.js';
import type { CodePulseDatabase } from '../db/database.js';
import { toPosixPath } from '../utils/platform.js';

export type BrainEntryKind = 'decision' | 'review_learning' | 'bug_history' | 'convention';

export interface ProjectBrainEntry {
  id: string;
  repoId: string;
  kind: BrainEntryKind;
  modulePath: string;
  title: string;
  body: string;
  tags: string[];
  outcome?: 'accepted' | 'rejected' | 'fixed';
  createdAt: string;
}

export interface ModuleBrainQueryResult {
  repoId: string;
  query: string;
  entries: ProjectBrainEntry[];
  suppressedPatternsCount: number;
  summary: string;
}

/**
 * Pillar 7: Persistent Project Brain powered by SQLite FTS5 + BM25 ranking.
 * Stores ADRs, accepted/rejected PR review learnings, and module defect history so any fresh
 * agent session retrieves crisp architectural context in a single tool call.
 */
export class ProjectBrain {
  private initialized = false;

  constructor(private readonly db: CodePulseDatabase) {
    this.ensureSchema();
  }

  private ensureSchema(): void {
    if (this.initialized) return;
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS project_brain_entries (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        module_path TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        outcome TEXT,
        created_at TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS project_brain_fts USING fts5(
        entry_id UNINDEXED,
        repo_id UNINDEXED,
        module_path,
        title,
        body,
        tags
      );
    `);
    this.initialized = true;
  }

  recordEntry(input: {
    repoId: string;
    kind: BrainEntryKind;
    modulePath?: string;
    title: string;
    body: string;
    tags?: string[];
    outcome?: 'accepted' | 'rejected' | 'fixed';
  }): ProjectBrainEntry {
    this.ensureSchema();
    const id = `brain-${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const modulePath = toPosixPath(input.modulePath ?? '');
    const tags = Array.isArray(input.tags) ? input.tags.filter(Boolean) : [];
    const tagsJson = JSON.stringify(tags);

    this.db.withWriteRetry(() => {
      this.db.db.exec('BEGIN IMMEDIATE;');
      try {
        this.db.db
          .prepare(
            `INSERT INTO project_brain_entries (id, repo_id, kind, module_path, title, body, tags_json, outcome, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, input.repoId, input.kind, modulePath, input.title, input.body, tagsJson, input.outcome ?? null, createdAt);

        this.db.db
          .prepare(
            `INSERT INTO project_brain_fts (entry_id, repo_id, module_path, title, body, tags)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(id, input.repoId, modulePath, input.title, input.body, tags.join(' '));
        this.db.db.exec('COMMIT');
      } catch (err) {
        try {
          this.db.db.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      }
    });

    const embeddingText = [modulePath, input.title, input.body, ...tags].filter(Boolean).join('\n');
    try {
      this.db.upsertBrainMemoryEmbedding({
        entryId: id,
        repoId: input.repoId,
        embedding: computeDeterministicEmbedding(embeddingText)
      });
    } catch {
      // Non-fatal if standalone mock db lacks vector tables
    }

    return {
      id,
      repoId: input.repoId,
      kind: input.kind,
      modulePath,
      title: input.title,
      body: input.body,
      tags,
      ...(input.outcome ? { outcome: input.outcome } : {}),
      createdAt
    };
  }

  queryModuleBrain(options: { repoId: string; query?: string; modulePath?: string; limit?: number }): ModuleBrainQueryResult {
    this.ensureSchema();
    const limit = Math.max(1, Math.min(40, options.limit ?? 12));
    const terms = [options.modulePath, options.query]
      .filter(Boolean)
      .join(' ')
      .replace(/[^\w\s./-]/g, ' ')
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2);

    let rows: Array<Record<string, unknown>> = [];
    const rrfScores = new Map<string, number>();
    const rowById = new Map<string, Record<string, unknown>>();

    if (terms.length > 0) {
      const ftsQuery = terms.slice(0, 8).map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
      try {
        const ftsRows = this.db.db
          .prepare(
            `SELECT e.* FROM project_brain_fts f
             JOIN project_brain_entries e ON e.id = f.entry_id
             WHERE f.repo_id = ? AND project_brain_fts MATCH ?
             ORDER BY bm25(project_brain_fts), e.created_at DESC
             LIMIT ?`
          )
          .all(options.repoId, ftsQuery, Math.max(limit * 2, 20)) as Array<Record<string, unknown>>;
        ftsRows.forEach((r, idx) => {
          const eid = String(r.id);
          rowById.set(eid, r);
          rrfScores.set(eid, (rrfScores.get(eid) ?? 0) + 1 / (60 + idx + 1));
        });
      } catch {
        // Fallback to vector/recent scan
      }
    }

    const queryText = [options.modulePath, options.query].filter(Boolean).join(' ').trim();
    if (queryText) {
      try {
        const vecHits = this.db.searchSimilarBrainEntries(
          options.repoId,
          computeDeterministicEmbedding(queryText),
          Math.max(limit * 2, 20)
        );
        const filteredVec = vecHits.filter((h) => h.similarity >= 0.12);
        if (filteredVec.length > 0) {
          const stmt = this.db.db.prepare('SELECT * FROM project_brain_entries WHERE id = ? AND repo_id = ?');
          filteredVec.forEach((hit, idx) => {
            if (!rowById.has(hit.entryId)) {
              const r = stmt.get(hit.entryId, options.repoId) as Record<string, unknown> | undefined;
              if (r) rowById.set(hit.entryId, r);
            }
            if (rowById.has(hit.entryId)) {
              rrfScores.set(hit.entryId, (rrfScores.get(hit.entryId) ?? 0) + (1 + hit.similarity) / (60 + idx + 1));
            }
          });
        }
      } catch {
        // Ignore if vector table unavailable
      }
    }

    if (rowById.size > 0) {
      rows = Array.from(rowById.values())
        .sort((a, b) => (rrfScores.get(String(b.id)) ?? 0) - (rrfScores.get(String(a.id)) ?? 0))
        .slice(0, limit);
    } else {
      rows = this.db.db
        .prepare(
          `SELECT * FROM project_brain_entries
           WHERE repo_id = ?
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .all(options.repoId, limit) as Array<Record<string, unknown>>;
    }

    const entries: ProjectBrainEntry[] = rows.map((r) => ({
      id: String(r.id),
      repoId: String(r.repo_id),
      kind: String(r.kind) as BrainEntryKind,
      modulePath: String(r.module_path ?? ''),
      title: String(r.title ?? ''),
      body: String(r.body ?? ''),
      tags: (() => {
        try {
          return JSON.parse(String(r.tags_json ?? '[]')) as string[];
        } catch {
          return [];
        }
      })(),
      ...(r.outcome ? { outcome: String(r.outcome) as ProjectBrainEntry['outcome'] } : {}),
      createdAt: String(r.created_at ?? '')
    }));

    const suppressedPatternsCount = entries.filter((e) => e.kind === 'review_learning' && e.outcome === 'rejected').length;
    return {
      repoId: options.repoId,
      query: terms.join(' '),
      entries,
      suppressedPatternsCount,
      summary:
        entries.length === 0
          ? 'No Project Brain decisions recorded yet for this repository.'
          : `Retrieved ${entries.length} architectural decision(s) & learning(s) (${suppressedPatternsCount} intentionally rejected pattern(s)).`
    };
  }

  /**
   * Optional async neural WASM embedding refresh for cached MiniLM environments.
   */
  async reindexRepoEmbeddings(
    repoId: string,
    opts: { allowModelDownload?: boolean; airGapMode?: boolean } = {}
  ): Promise<{ indexed: number; backend: 'transformers-wasm' | 'deterministic-384' }> {
    this.ensureSchema();
    const rows = this.db.db
      .prepare('SELECT id, module_path, title, body, tags_json FROM project_brain_entries WHERE repo_id = ?')
      .all(repoId) as Array<Record<string, unknown>>;
    let backend: 'transformers-wasm' | 'deterministic-384' = 'deterministic-384';
    for (const r of rows) {
      const text = `${String(r.module_path ?? '')}\n${String(r.title ?? '')}\n${String(r.body ?? '')}\n${String(r.tags_json ?? '')}`;
      const emb = await generateLocalEmbedding(text, opts);
      backend = emb.backend;
      this.db.upsertBrainMemoryEmbedding({
        entryId: String(r.id),
        repoId,
        embedding: emb.vector
      });
    }
    return { indexed: rows.length, backend };
  }
}
