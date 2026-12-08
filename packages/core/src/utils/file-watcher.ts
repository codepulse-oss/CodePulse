import fsSync from 'node:fs';
import path from 'node:path';
import { toPosixPath } from './platform.js';

export interface WorkspaceWatcherHandle {
  backend: 'parcel-watcher' | 'fs-watch';
  close: () => Promise<void>;
}

const DEFAULT_IGNORE_DIRS = ['.git', 'node_modules', '.codepulse', 'dist', 'out', 'release', 'build'];

/**
 * Subscribe to workspace file modifications using native `@parcel/watcher` (with automatic
 * graceful fallback to Node `fs.watch({ recursive: true })` if native binding is unavailable).
 */
export async function createWorkspaceWatcher(
  repoPath: string,
  onFilesChanged: (relativePosixPaths: string[]) => void
): Promise<WorkspaceWatcherHandle> {
  const root = path.resolve(repoPath);

  try {
    const parcelMod = await import('@parcel/watcher');
    const watcher = (parcelMod.default ?? parcelMod) as typeof import('@parcel/watcher');
    if (typeof watcher.subscribe === 'function') {
      const sub = await watcher.subscribe(
        root,
        (err, events) => {
          if (err || !Array.isArray(events) || events.length === 0) return;
          const rels = events
            .map((ev) => toPosixPath(path.relative(root, ev.path)))
            .filter(
              (rel) =>
                Boolean(rel) &&
                !rel.startsWith('../') &&
                !/^(?:\.git|node_modules|\.codepulse|dist|out|release)\b/i.test(rel)
            );
          if (rels.length > 0) {
            onFilesChanged(Array.from(new Set(rels)));
          }
        },
        {
          ignore: DEFAULT_IGNORE_DIRS
        }
      );
      return {
        backend: 'parcel-watcher',
        close: async () => {
          await sub.unsubscribe();
        }
      };
    }
  } catch {
    // Fall back gracefully to built-in fs.watch
  }

  const fsWatcher = fsSync.watch(root, { recursive: true }, (_ev, filename) => {
    if (!filename) return;
    const rel = toPosixPath(String(filename));
    if (!rel || /^(?:\.git|node_modules|\.codepulse|dist|out|release)\b/i.test(rel)) return;
    onFilesChanged([rel]);
  });

  return {
    backend: 'fs-watch',
    close: async () => {
      fsWatcher.close();
    }
  };
}
