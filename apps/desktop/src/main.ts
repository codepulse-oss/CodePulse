import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  safeStorage,
  shell,
  utilityProcess,
  type UtilityProcess
} from 'electron';
import { autoUpdater } from 'electron-updater';
import type { DesktopPreferences } from '@codepulse-oss/web';
import { DesktopUpdaterManager } from './updater.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let workerProc: UtilityProcess | null = null;
let updaterManager: DesktopUpdaterManager | null = null;
let isQuitting = false;
let queueStats = { active: 0, pending: 0, concurrency: 4 };
let pendingDeepLinkUrl: string | null = null;

interface ParsedDeepLink {
  action: 'open' | 'scan' | 'settings' | 'sync-prs';
  repo?: string;
  file?: string;
  line?: number;
  mode?: string;
}

function parseCodePulseDeepLink(rawUrl: string): ParsedDeepLink | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'codepulse:') return null;
    const action = (u.hostname || u.pathname.replace(/^\/+/, '') || 'open').toLowerCase();
    if (action !== 'open' && action !== 'scan' && action !== 'settings' && action !== 'sync-prs') {
      return null;
    }
    const lineNum = Number(u.searchParams.get('line') ?? '0');
    return {
      action,
      ...(u.searchParams.get('repo') ? { repo: u.searchParams.get('repo')! } : {}),
      ...(u.searchParams.get('file') ? { file: u.searchParams.get('file')! } : {}),
      ...(Number.isFinite(lineNum) && lineNum > 0 ? { line: lineNum } : {}),
      ...(u.searchParams.get('mode') ? { mode: u.searchParams.get('mode')! } : {})
    };
  } catch {
    return null;
  }
}

function handleDeepLink(rawUrl: string): void {
  const parsed = parseCodePulseDeepLink(rawUrl);
  if (!parsed) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('codepulse:deep-link', parsed);
  } else {
    pendingDeepLinkUrl = rawUrl;
  }
  if (parsed.action === 'scan' && parsed.repo && workerProc) {
    workerProc.postMessage({
      type: 'enqueue_scan',
      repoPath: parsed.repo,
      target: 'main_full',
      mode: parsed.mode || 'comprehensive'
    });
  }
}

function registerDesktopPlatformQuickActions(): void {
  if (process.platform === 'win32') {
    try {
      app.setUserTasks([
        {
          program: process.execPath,
          arguments: 'codepulse://scan?mode=comprehensive',
          iconPath: process.execPath,
          iconIndex: 0,
          title: 'Run Comprehensive Audit',
          description: 'Launch full AST, SAST, IaC & Dead-Code audit'
        },
        {
          program: process.execPath,
          arguments: 'codepulse://sync-prs',
          iconPath: process.execPath,
          iconIndex: 0,
          title: 'Sync GitHub PRs',
          description: 'Fetch open Pull Requests in Cockpit'
        },
        {
          program: process.execPath,
          arguments: 'codepulse://settings',
          iconPath: process.execPath,
          iconIndex: 0,
          title: 'Open Settings',
          description: 'Open CodePulse Settings & Key Vault'
        }
      ]);
    } catch {
      // Ignore if Windows JumpList blocked in restricted container
    }
  } else if (process.platform === 'darwin' && app.dock) {
    try {
      app.dock.setMenu(
        Menu.buildFromTemplate([
          { label: 'Run Comprehensive Audit', click: () => handleDeepLink('codepulse://scan?mode=comprehensive') },
          { label: 'Sync GitHub PRs', click: () => handleDeepLink('codepulse://sync-prs') },
          { label: 'Open Settings', click: () => handleDeepLink('codepulse://settings') }
        ])
      );
    } catch {
      // Ignore Dock errors
    }
  }
}
let desktopPrefs: DesktopPreferences = {
  closeAction: 'tray',
  openAtLogin: false,
  checkUpdatesOnStartup: true,
  autoDownloadUpdates: false
};

function loadDesktopPrefs(prefsPath: string): DesktopPreferences {
  try {
    if (fs.existsSync(prefsPath)) {
      const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8')) as Partial<DesktopPreferences>;
      return {
        closeAction: parsed.closeAction === 'quit' ? 'quit' : 'tray',
        openAtLogin: Boolean(parsed.openAtLogin ?? app.getLoginItemSettings().openAtLogin),
        checkUpdatesOnStartup: parsed.checkUpdatesOnStartup !== false,
        autoDownloadUpdates: Boolean(parsed.autoDownloadUpdates)
      };
    }
  } catch {
    // Use clean defaults
  }
  return {
    closeAction: 'tray',
    openAtLogin: app.getLoginItemSettings().openAtLogin,
    checkUpdatesOnStartup: true,
    autoDownloadUpdates: false
  };
}

function saveDesktopPrefs(prefsPath: string, next: DesktopPreferences): void {
  try {
    fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
    fs.writeFileSync(prefsPath, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore disk errors
  }
}

function loadUserEnvFile(envPath: string): void {
  try {
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '').replace(/\\n/g, '\n');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed user .env
  }
}

function loadEncryptedVault(vaultPath: string): void {
  try {
    if (!fs.existsSync(vaultPath) || !safeStorage.isEncryptionAvailable()) return;
    const raw = JSON.parse(fs.readFileSync(vaultPath, 'utf8')) as Record<string, string>;
    for (const [k, encBase64] of Object.entries(raw)) {
      if (!encBase64) continue;
      const decrypted = safeStorage.decryptString(Buffer.from(encBase64, 'base64'));
      if (decrypted && !(k in process.env)) {
        process.env[k] = decrypted;
      }
    }
  } catch {
    // Ignore unreadable vault
  }
}

function saveEncryptedVault(vaultPath: string, updates: Record<string, string>): boolean {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const current = fs.existsSync(vaultPath)
      ? (JSON.parse(fs.readFileSync(vaultPath, 'utf8')) as Record<string, string>)
      : {};
    for (const [k, v] of Object.entries(updates)) {
      current[k] = safeStorage.encryptString(v).toString('base64');
      process.env[k] = v;
    }
    fs.mkdirSync(path.dirname(vaultPath), { recursive: true });
    fs.writeFileSync(vaultPath, JSON.stringify(current, null, 2), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function resolveResourcesRoot(): string {
  if (app.isPackaged) {
    return process.resourcesPath;
  }
  return path.resolve(__dirname, '../resources');
}

function createWindow(url: string): BrowserWindow {
  const resourcesRoot = resolveResourcesRoot();
  const iconPath = path.join(resourcesRoot, 'icon.png');
  const preloadPath = path.join(__dirname, 'preload.cjs');

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 780,
    show: false,
    title: `CodePulse v${app.getVersion()} — AI Code Intelligence, Security & Visibility Cockpit`,
    backgroundColor: '#0c0e12',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: fs.existsSync(preloadPath) ? preloadPath : undefined,
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (!targetUrl.startsWith(url)) {
      void shell.openExternal(targetUrl);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(url) && /^https?:\/\//i.test(targetUrl)) {
      event.preventDefault();
      void shell.openExternal(targetUrl);
    }
  });

  void win.loadURL(url);

  win.on('close', (event) => {
    if (!isQuitting && desktopPrefs.closeAction === 'tray') {
      event.preventDefault();
      win.hide();
    } else if (!isQuitting) {
      isQuitting = true;
      app.quit();
    }
  });

  return win;
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const { active, pending, concurrency } = queueStats;
  const updateState = updaterManager?.getStatus();

  const updateLabel =
    updateState?.status === 'available'
      ? `Update v${updateState.latestVersion ?? ''} Available`
      : updateState?.status === 'downloaded'
        ? `Install Update v${updateState.latestVersion ?? ''} & Restart`
        : 'Check for Updates';

  const menu = Menu.buildFromTemplate([
    {
      label: `CodePulse v${app.getVersion()} (${active}/${concurrency} running${pending > 0 ? `, ${pending} queued` : ''})`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Open CodePulse',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Scan Local Repository...',
      click: async () => {
        if (!workerProc) return;
        const picked = await dialog.showOpenDialog({
          title: 'Select Local Repository Folder to Scan',
          properties: ['openDirectory']
        });
        const folder = picked.filePaths[0];
        if (!folder) return;
        workerProc.postMessage({
          type: 'enqueue_scan',
          repoPath: folder,
          target: 'local_uncommitted',
          mode: 'debate'
        });
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: updateLabel,
      click: async () => {
        if (!updaterManager) return;
        const st = updaterManager.getStatus();
        if (st.status === 'downloaded') {
          isQuitting = true;
          updaterManager.installAndRestart();
          return;
        }
        if (st.status === 'available' && st.manualDownloadOnly && st.releaseUrl) {
          void shell.openExternal(st.releaseUrl);
          return;
        }
        await updaterManager.checkForUpdates();
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Auto-Launch on Windows Startup',
      type: 'checkbox',
      checked: desktopPrefs.openAtLogin,
      click: (item) => {
        desktopPrefs.openAtLogin = item.checked;
        app.setLoginItemSettings({ openAtLogin: item.checked });
        saveDesktopPrefs(path.join(app.getPath('userData'), 'desktop-prefs.json'), desktopPrefs);
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);
  const updateAvail = updaterManager?.getStatus().status === 'available' ? ' | Update available' : '';
  const stateText =
    active > 0
      ? `Running ${active} job(s)${pending > 0 ? `, ${pending} queued` : ''}`
      : pending > 0
        ? `${pending} job(s) queued`
        : 'Idle';
  tray.setToolTip(`CodePulse v${app.getVersion()} — ${stateText} (${active}/${concurrency})${updateAvail}`);
}

async function boot(): Promise<void> {
  const smokeTest = process.argv.includes('--smoke-test') || process.env.CODEPULSE_DESKTOP_SMOKE === '1';
  const userData = smokeTest
    ? fs.mkdtempSync(path.join(os.tmpdir(), 'codepulse-smoke-'))
    : app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const envPath = path.join(userData, '.env');
  const vaultPath = path.join(userData, 'secrets.enc.json');
  const prefsPath = path.join(userData, 'desktop-prefs.json');

  loadEncryptedVault(vaultPath);
  loadUserEnvFile(envPath);
  desktopPrefs = loadDesktopPrefs(prefsPath);

  const resourcesRoot = resolveResourcesRoot();
  const publicDir = path.join(resourcesRoot, 'public');
  const wasmDir = path.join(resourcesRoot, 'wasm');

  updaterManager = new DesktopUpdaterManager(app.getVersion(), autoUpdater, app.isPackaged);
  autoUpdater.autoDownload = desktopPrefs.autoDownloadUpdates;

  updaterManager.subscribe((status) => {
    rebuildTrayMenu();
    workerProc?.postMessage({ type: 'update_status', status });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('codepulse:update-status-changed', status);
    }
  });

  const pickLocalFolder = async (): Promise<string | null> => {
    const picked = await dialog.showOpenDialog((mainWindow ?? undefined) as unknown as BrowserWindow, {
      title: 'Select Local Repository Folder',
      properties: ['openDirectory']
    });
    return picked.filePaths[0] ?? null;
  };

  // Register IPC handlers
  ipcMain.handle('codepulse:get-version', () => app.getVersion());
  ipcMain.handle('codepulse:pick-folder', pickLocalFolder);
  ipcMain.handle('codepulse:update-status', () => updaterManager!.getStatus());
  ipcMain.handle('codepulse:update-check', () => updaterManager!.checkForUpdates());
  ipcMain.handle('codepulse:update-download', () => updaterManager!.downloadUpdate());
  ipcMain.handle('codepulse:update-install', () => {
    isQuitting = true;
    updaterManager!.installAndRestart();
  });
  ipcMain.handle('codepulse:open-external', async (_ev, targetUrl: string) => {
    if (typeof targetUrl === 'string' && /^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl);
    }
  });

  // Launch dedicated backend UtilityProcess (keeps Electron UI thread 100% responsive!)
  const workerPath = path.join(__dirname, 'worker.cjs');
  workerProc = utilityProcess.fork(workerPath, [], {
    env: { ...process.env } as Record<string, string>,
    serviceName: 'CodePulse Engine Worker'
  });

  workerProc.on('message', (rawMsg) => {
    const msg = rawMsg as {
      type: string;
      url?: string;
      version?: string;
      message?: string;
      active?: number;
      pending?: number;
      concurrency?: number;
      reqId?: string;
      action?: string;
      payload?: unknown;
    };

    if (msg.type === 'queue_stats') {
      queueStats = {
        active: msg.active ?? 0,
        pending: msg.pending ?? 0,
        concurrency: msg.concurrency ?? 4
      };
      rebuildTrayMenu();
      return;
    }

    if (msg.type === 'smoke_ok') {
      console.log(`DESKTOP_SMOKE_OK ${msg.url} v${msg.version}`);
      isQuitting = true;
      workerProc?.kill();
      app.exit(0);
      return;
    }

    if (msg.type === 'boot_error') {
      dialog.showErrorBox('CodePulse Engine Error', msg.message || 'Unknown worker error');
      app.exit(1);
      return;
    }

    if (msg.type === 'ready' && msg.url) {
      mainWindow = createWindow(msg.url);
      mainWindow.webContents.once('did-finish-load', () => {
        if (pendingDeepLinkUrl) {
          const pending = pendingDeepLinkUrl;
          pendingDeepLinkUrl = null;
          handleDeepLink(pending);
        }
      });

      const iconPath = path.join(resourcesRoot, 'icon.png');
      const trayIcon = fs.existsSync(iconPath)
        ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
        : nativeImage.createEmpty();

      tray = new Tray(trayIcon);
      tray.on('double-click', () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
      rebuildTrayMenu();

      if (desktopPrefs.checkUpdatesOnStartup) {
        setTimeout(() => {
          void updaterManager?.checkForUpdates();
        }, 3000);
      }
      return;
    }

    if (msg.type === 'rpc_request' && msg.reqId && msg.action) {
      const reqId = msg.reqId;
      void (async () => {
        try {
          let result: unknown = null;
          switch (msg.action) {
            case 'save-secrets':
              result = saveEncryptedVault(vaultPath, (msg.payload as Record<string, string>) || {});
              break;
            case 'pick-folder':
              result = await pickLocalFolder();
              break;
            case 'update-check':
              result = await updaterManager!.checkForUpdates();
              break;
            case 'update-download':
              result = await updaterManager!.downloadUpdate();
              break;
            case 'update-install':
              isQuitting = true;
              updaterManager!.installAndRestart();
              result = true;
              break;
            case 'get-desktop-prefs':
              result = desktopPrefs;
              break;
            case 'set-desktop-prefs': {
              const patch = (msg.payload as Partial<DesktopPreferences>) || {};
              desktopPrefs = {
                closeAction: patch.closeAction ?? desktopPrefs.closeAction,
                openAtLogin: patch.openAtLogin !== undefined ? Boolean(patch.openAtLogin) : desktopPrefs.openAtLogin,
                checkUpdatesOnStartup:
                  patch.checkUpdatesOnStartup !== undefined
                    ? Boolean(patch.checkUpdatesOnStartup)
                    : desktopPrefs.checkUpdatesOnStartup,
                autoDownloadUpdates:
                  patch.autoDownloadUpdates !== undefined
                    ? Boolean(patch.autoDownloadUpdates)
                    : desktopPrefs.autoDownloadUpdates
              };
              autoUpdater.autoDownload = desktopPrefs.autoDownloadUpdates;
              if (patch.openAtLogin !== undefined) {
                app.setLoginItemSettings({ openAtLogin: desktopPrefs.openAtLogin });
              }
              saveDesktopPrefs(prefsPath, desktopPrefs);
              rebuildTrayMenu();
              result = desktopPrefs;
              break;
            }
            case 'export-pdf': {
              const pdfPayload = (msg.payload as { html?: string; suggestedFilename?: string }) || {};
              const saveOpts = {
                title: 'Export Executive Audit PDF',
                defaultPath: pdfPayload.suggestedFilename || 'codepulse-audit.pdf',
                filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
              };
              const saveRes = mainWindow
                ? await dialog.showSaveDialog(mainWindow, saveOpts)
                : await dialog.showSaveDialog(saveOpts);
              if (saveRes.canceled || !saveRes.filePath) {
                result = { saved: false };
                break;
              }
              const printWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
              try {
                await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pdfPayload.html || '')}`);
                const pdfBuffer = await printWin.webContents.printToPDF({
                  printBackground: true,
                  pageSize: 'A4',
                  margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
                });
                fs.writeFileSync(saveRes.filePath, pdfBuffer);
                result = { saved: true, path: saveRes.filePath };
              } finally {
                printWin.destroy();
              }
              break;
            }
          }
          workerProc?.postMessage({ type: 'rpc_response', reqId, result });
        } catch (err) {
          workerProc?.postMessage({ type: 'rpc_response', reqId, error: (err as Error).message });
        }
      })();
    }
  });

  workerProc.postMessage({
    type: 'boot',
    envPath,
    dbPath: path.join(userData, 'codepulse.db'),
    publicDir,
    wasmDir: fs.existsSync(wasmDir) ? wasmDir : undefined,
    exportRoot: process.env.CODEPULSE_EXPORT_ROOT || path.join(userData, 'reports'),
    preferredPort: Number(process.env.CODEPULSE_PORT ?? 4310),
    appVersion: app.getVersion(),
    smokeTest,
    initialUpdateStatus: updaterManager.getStatus()
  });
}

const isSmokeMode = process.argv.includes('--smoke-test') || process.env.CODEPULSE_DESKTOP_SMOKE === '1';
if (isSmokeMode) {
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'codepulse-smoke-')));
}
const initialDeepLink = process.argv.find((arg) => arg.startsWith('codepulse://'));
if (initialDeepLink) pendingDeepLinkUrl = initialDeepLink;

const gotLock = isSmokeMode ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (!isSmokeMode) {
    try {
      app.setAsDefaultProtocolClient('codepulse');
    } catch {
      // Ignore protocol registration restriction
    }
  }

  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.on('second-instance', (_event, argv) => {
    const deepUrl = argv.find((arg) => arg.startsWith('codepulse://'));
    if (deepUrl) {
      handleDeepLink(deepUrl);
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('window-all-closed', () => {
    if (isQuitting || desktopPrefs.closeAction === 'quit') {
      app.quit();
    }
  });

  app.whenReady().then(() => {
    if (!isSmokeMode) registerDesktopPlatformQuickActions();
    void boot().catch((err) => {
      dialog.showErrorBox('CodePulse Startup Error', (err as Error).message);
      app.exit(1);
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    workerProc?.postMessage({ type: 'shutdown' });
  });
}
