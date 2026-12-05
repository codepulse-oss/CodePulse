import fs from 'node:fs';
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
  shell
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { persistEnvVariables } from '@codepulse/core';
import { createCodePulseServer, type CodePulseAppInstance } from '@codepulse/web';
import { DesktopUpdaterManager } from './updater.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: CodePulseAppInstance | null = null;
let updaterManager: DesktopUpdaterManager | null = null;
let isQuitting = false;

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
    title: `CodePulse v${app.getVersion()} — AI Code Intelligence Cockpit`,
    backgroundColor: '#0b0f17',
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

  // Open external URLs (GitHub Device Flow, Releases, PRs) cleanly in user's default browser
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
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  return win;
}

function rebuildTrayMenu(): void {
  if (!tray || !serverInstance) return;
  const active = serverInstance.queue.getActiveCount();
  const pending = serverInstance.queue.getPendingCount();
  const concurrency = serverInstance.queue.concurrency;
  const loginSettings = app.getLoginItemSettings();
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
        if (!serverInstance) return;
        const picked = await dialog.showOpenDialog({
          title: 'Select Local Repository Folder to Scan',
          properties: ['openDirectory']
        });
        const folder = picked.filePaths[0];
        if (!folder) return;
        serverInstance.queue.enqueueScan({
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
      checked: loginSettings.openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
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
  tray.setToolTip(`CodePulse v${app.getVersion()} — ${active}/${concurrency} active jobs`);
}

async function boot(): Promise<void> {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const envPath = path.join(userData, '.env');
  const vaultPath = path.join(userData, 'secrets.enc.json');

  loadEncryptedVault(vaultPath);
  loadUserEnvFile(envPath);

  const resourcesRoot = resolveResourcesRoot();
  const publicDir = path.join(resourcesRoot, 'public');
  const wasmDir = path.join(resourcesRoot, 'wasm');
  if (fs.existsSync(wasmDir)) {
    process.env.CODEPULSE_WASM_DIR = wasmDir;
  }
  if (!process.env.CODEPULSE_EXPORT_ROOT) {
    process.env.CODEPULSE_EXPORT_ROOT = path.join(userData, 'reports');
  }

  updaterManager = new DesktopUpdaterManager(app.getVersion(), autoUpdater, app.isPackaged);
  updaterManager.subscribe((status) => {
    rebuildTrayMenu();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('codepulse:update-status-changed', status);
    }
  });

  const pickLocalFolder = async (): Promise<string | null> => {
    const picked = await dialog.showOpenDialog(mainWindow ?? undefined as unknown as BrowserWindow, {
      title: 'Select Local Repository Folder',
      properties: ['openDirectory']
    });
    return picked.filePaths[0] ?? null;
  };

  const dbPath = path.join(userData, 'codepulse.db');
  const preferredPort = Number(process.env.CODEPULSE_PORT ?? 4310);

  const serverOpts = {
    host: '127.0.0.1',
    dbPath,
    envPath,
    publicDir,
    appVersion: app.getVersion(),
    secretVault: {
      saveSecrets: async (updates: Record<string, string>) => {
        const encryptedOk = saveEncryptedVault(vaultPath, updates);
        if (!encryptedOk) {
          await persistEnvVariables(envPath, updates);
        }
      }
    },
    desktopBridge: {
      getUpdateStatus: () => updaterManager!.getStatus(),
      checkForUpdates: () => updaterManager!.checkForUpdates(),
      downloadUpdate: () => updaterManager!.downloadUpdate(),
      installUpdateAndRestart: () => {
        isQuitting = true;
        updaterManager!.installAndRestart();
      },
      pickLocalFolder
    }
  };

  try {
    serverInstance = await createCodePulseServer({ ...serverOpts, port: preferredPort });
  } catch {
    serverInstance = await createCodePulseServer({ ...serverOpts, port: 0 });
  }

  if (process.argv.includes('--smoke-test') || process.env.CODEPULSE_DESKTOP_SMOKE === '1') {
    const res = await fetch(`${serverInstance.url}/api/health`);
    const health = (await res.json()) as { ok: boolean; version: string };
    if (!health.ok) {
      throw new Error('Desktop smoke test failed health check');
    }
    console.log(`DESKTOP_SMOKE_OK ${serverInstance.url} v${health.version}`);
    isQuitting = true;
    await serverInstance.close();
    app.exit(0);
    return;
  }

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

  // Load Cockpit directly inside Electron's native window (never opens external browser on startup)
  mainWindow = createWindow(serverInstance.url);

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

  serverInstance.queue.subscribe(() => {
    rebuildTrayMenu();
  });

  // Check for GitHub Release updates 3 seconds after window opens
  setTimeout(() => {
    void updaterManager?.checkForUpdates();
  }, 3000);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('window-all-closed', () => {
    // Keep tray alive unless user explicitly clicks Quit on tray menu
    if (isQuitting) {
      app.quit();
    }
  });

  app.whenReady().then(() => {
    void boot().catch((err) => {
      dialog.showErrorBox('CodePulse Startup Error', (err as Error).message);
      app.exit(1);
    });
  });

  app.on('before-quit', async () => {
    isQuitting = true;
    if (serverInstance) {
      await serverInstance.close().catch(() => undefined);
      serverInstance = null;
    }
  });
}
