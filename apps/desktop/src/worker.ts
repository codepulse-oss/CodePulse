import { persistEnvVariables } from '@codepulse-oss/core';
import {
  createCodePulseServer,
  type CodePulseAppInstance,
  type DesktopPreferences,
  type UpdateStatusPayload
} from '@codepulse-oss/web';

interface BootMessage {
  type: 'boot';
  envPath: string;
  dbPath: string;
  publicDir: string;
  wasmDir?: string;
  exportRoot: string;
  preferredPort: number;
  appVersion: string;
  smokeTest: boolean;
  initialUpdateStatus: UpdateStatusPayload;
}

type WorkerInbound =
  | BootMessage
  | { type: 'rpc_response'; reqId: string; result?: unknown; error?: string }
  | { type: 'update_status'; status: UpdateStatusPayload }
  | { type: 'enqueue_scan'; repoPath: string; target: 'local_uncommitted'; mode: 'debate' }
  | { type: 'report_crash'; component: string; errorCode?: string; message?: string }
  | { type: 'shutdown' };

const port = process.parentPort;
if (!port) {
  throw new Error('CodePulse worker must run inside Electron utilityProcess');
}

let serverInstance: CodePulseAppInstance | null = null;
let cachedUpdateStatus: UpdateStatusPayload = {
  currentVersion: '3.2.5',
  status: 'idle',
  isDesktop: true
};

const pendingRpc = new Map<string, { resolve: (v: unknown) => void; reject: (err: Error) => void }>();
let rpcSeq = 0;

function callMain<T = unknown>(action: string, payload?: unknown): Promise<T> {
  const reqId = `rpc-${++rpcSeq}`;
  return new Promise<T>((resolve, reject) => {
    pendingRpc.set(reqId, {
      resolve: (v) => resolve(v as T),
      reject
    });
    port.postMessage({ type: 'rpc_request', reqId, action, payload });
  });
}

async function handleBoot(msg: BootMessage): Promise<void> {
  cachedUpdateStatus = msg.initialUpdateStatus;
  if (msg.wasmDir) {
    process.env.CODEPULSE_WASM_DIR = msg.wasmDir;
  }
  if (!process.env.CODEPULSE_EXPORT_ROOT) {
    process.env.CODEPULSE_EXPORT_ROOT = msg.exportRoot;
  }

  const serverOpts = {
    host: '127.0.0.1',
    dbPath: msg.dbPath,
    envPath: msg.envPath,
    publicDir: msg.publicDir,
    appVersion: msg.appVersion,
    secretVault: {
      saveSecrets: async (updates: Record<string, string>) => {
        const encryptedOk = await callMain<boolean>('save-secrets', updates).catch(() => false);
        if (!encryptedOk) {
          await persistEnvVariables(msg.envPath, updates);
        }
      }
    },
    desktopBridge: {
      getUpdateStatus: () => cachedUpdateStatus,
      checkForUpdates: () => callMain<UpdateStatusPayload>('update-check'),
      downloadUpdate: () => callMain<UpdateStatusPayload>('update-download'),
      cancelUpdateDownload: () => callMain<UpdateStatusPayload>('update-cancel'),
      installUpdateAndRestart: async () => {
        await callMain('update-install');
      },
      pickLocalFolder: () => callMain<string | null>('pick-folder'),
      getDesktopPrefs: () => callMain<DesktopPreferences>('get-desktop-prefs'),
      setDesktopPrefs: (patch: Partial<DesktopPreferences>) =>
        callMain<DesktopPreferences>('set-desktop-prefs', patch),
      exportPdf: (html: string, suggestedFilename: string) =>
        callMain<{ saved: boolean; path?: string }>('export-pdf', { html, suggestedFilename })
    }
  };

  try {
    serverInstance = await createCodePulseServer({ ...serverOpts, port: msg.preferredPort });
  } catch {
    serverInstance = await createCodePulseServer({ ...serverOpts, port: 0 });
  }

  const notifiedDoneJobs = new Set<string>();
  serverInstance.queue.subscribe(() => {
    if (!serverInstance) return;
    const recentJobs = serverInstance.db.listJobSummaries(12);
    for (const j of recentJobs) {
      if ((j.status === 'completed' || j.status === 'failed') && !notifiedDoneJobs.has(j.id)) {
        notifiedDoneJobs.add(j.id);
        port.postMessage({
          type: 'job_notification',
          jobId: j.id,
          repoName: j.repoName || 'Workspace',
          mode: j.mode,
          status: j.status,
          verdict: j.verdict || ''
        });
      }
    }
    port.postMessage({
      type: 'queue_stats',
      active: serverInstance.queue.getActiveCount(),
      pending: serverInstance.queue.getPendingCount(),
      concurrency: serverInstance.queue.concurrency,
      recentScans: recentJobs.slice(0, 6).map((j) => ({
        id: j.id,
        label: `${j.repoName || 'Workspace'} · ${j.mode} (${j.status})`
      }))
    });
  });

  if (msg.smokeTest) {
    const res = await fetch(`${serverInstance.url}/api/health`);
    const health = (await res.json()) as { ok: boolean; version: string };
    if (!health.ok) {
      throw new Error('Desktop smoke test failed health check');
    }
    const url = serverInstance.url;
    await serverInstance.close();
    serverInstance = null;
    port.postMessage({ type: 'smoke_ok', url, version: health.version });
    setTimeout(() => process.exit(0), 25);
    return;
  }

  port.postMessage({ type: 'ready', url: serverInstance.url });
}

port.on('message', (event) => {
  const msg = event.data as WorkerInbound;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'boot') {
    void handleBoot(msg).catch((err) => {
      port.postMessage({ type: 'boot_error', message: (err as Error).message });
    });
  } else if (msg.type === 'rpc_response') {
    const pending = pendingRpc.get(msg.reqId);
    if (!pending) return;
    pendingRpc.delete(msg.reqId);
    if (msg.error) pending.reject(new Error(msg.error));
    else pending.resolve(msg.result);
  } else if (msg.type === 'update_status') {
    cachedUpdateStatus = msg.status;
  } else if (msg.type === 'enqueue_scan') {
    serverInstance?.queue.enqueueScan({
      repoPath: msg.repoPath,
      target: msg.target,
      mode: msg.mode
    });
  } else if (msg.type === 'report_crash') {
    if (serverInstance) {
      void serverInstance.queue.telemetry
        .reportSanitizedCrash({
          component: msg.component || 'desktop-main',
          error: new Error(msg.message || 'Desktop runtime crash'),
          appVersion: serverInstance.queue.appVersion,
          errorCode: msg.errorCode
        })
        .catch(() => undefined);
    }
  } else if (msg.type === 'shutdown') {
    void (async () => {
      if (serverInstance) {
        await serverInstance.close().catch(() => undefined);
        serverInstance = null;
      }
      port.postMessage({ type: 'shutdown_complete' });
    })();
  }
});
