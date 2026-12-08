import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Tinypool from 'tinypool';
import type { NormalizedDiagnostic } from '../types/review.js';
import scanChunkWorker, { type ScanPoolWorkerResult } from './scan-pool-worker.js';

function resolveScanPoolWorkerFilename(): string | null {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const candidates = [
    path.join(__dirname, 'scan-pool-worker.js'),
    path.join(__dirname, 'scan-pool-worker.cjs')
  ];
  for (const c of candidates) {
    try {
      if (fsSync.existsSync(c)) {
        return c.endsWith('.js') ? pathToFileURL(c).href : c;
      }
    } catch {
      // try next
    }
  }
  return null;
}

/**
 * Bounded `tinypool` worker-thread fan-out for CPU-heavy deterministic file passes
 * (secret entropy scans, ReDoS pure-JS verification). Automatically recycles workers
 * cleanly at `256 MB` and always destroys the pool in `finally`.
 */
export async function runParallelDeterministicScanPool(options: {
  repoPath: string;
  files: string[];
  chunkSize?: number;
  forceWorkers?: boolean;
  signal?: AbortSignal;
}): Promise<{
  diagnostics: NormalizedDiagnostic[];
  scannedFiles: number;
  usedPool: boolean;
}> {
  const files = Array.from(new Set(options.files));
  if (files.length === 0) {
    return { diagnostics: [], scannedFiles: 0, usedPool: false };
  }

  const chunkSize = Math.max(5, Math.min(80, options.chunkSize ?? 25));
  const workerFile = resolveScanPoolWorkerFilename();
  const shouldUsePool = Boolean(workerFile && (options.forceWorkers || files.length >= 120));

  if (!shouldUsePool || !workerFile) {
    const single = await scanChunkWorker({ repoPath: options.repoPath, files });
    return { diagnostics: single.diagnostics, scannedFiles: single.scannedFiles, usedPool: false };
  }

  const chunks: string[][] = [];
  for (let i = 0; i < files.length; i += chunkSize) {
    chunks.push(files.slice(i, i + chunkSize));
  }

  const maxThreads = Math.max(1, Math.min(2, os.cpus().length - 1, chunks.length));
  const pool = new Tinypool({
    filename: workerFile,
    minThreads: 1,
    maxThreads,
    idleTimeout: 5000,
    maxMemoryLimitBeforeRecycle: 256 * 1024 * 1024,
    env: {
      ...process.env,
      RECHECK_BACKEND: 'pure'
    }
  });

  try {
    const results = await Promise.all(
      chunks.map((chunk) =>
        pool.run(
          { repoPath: options.repoPath, files: chunk },
          ...(options.signal ? [{ signal: options.signal }] : [])
        ) as Promise<ScanPoolWorkerResult>
      )
    );
    const diagnostics: NormalizedDiagnostic[] = [];
    let scannedFiles = 0;
    for (const r of results) {
      diagnostics.push(...r.diagnostics);
      scannedFiles += r.scannedFiles;
    }
    return { diagnostics, scannedFiles, usedPool: true };
  } finally {
    await pool.destroy().catch(() => undefined);
  }
}
