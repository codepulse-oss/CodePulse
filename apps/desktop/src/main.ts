import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  nativeImage,
  shell
} from 'electron';
import { createCodePulseServer, type CodePulseAppInstance } from '@codepulse/web';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: CodePulseAppInstance | null = null;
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
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed user .env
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
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'CodePulse — AI Code Intelligence Cockpit',
    backgroundColor: '#0b0f17',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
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

  const menu = Menu.buildFromTemplate([
    {
      label: `CodePulse (${active}/${concurrency} running${pending > 0 ? `, ${pending} queued` : ''})`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Open CodePulse Cockpit',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Open in Default Browser',
      click: () => {
        if (serverInstance) void shell.openExternal(serverInstance.url);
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
      label: 'Quit CodePulse',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);
  tray.setToolTip(`CodePulse — ${active}/${concurrency} active jobs`);
}

async function boot(): Promise<void> {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  loadUserEnvFile(path.join(userData, '.env'));

  const resourcesRoot = resolveResourcesRoot();
  const publicDir = path.join(resourcesRoot, 'public');
  const wasmDir = path.join(resourcesRoot, 'wasm');
  if (fs.existsSync(wasmDir)) {
    process.env.CODEPULSE_WASM_DIR = wasmDir;
  }
  if (!process.env.CODEPULSE_EXPORT_ROOT) {
    process.env.CODEPULSE_EXPORT_ROOT = path.join(userData, 'reports');
  }

  const dbPath = path.join(userData, 'codepulse.db');
  const envPath = path.join(userData, '.env');
  const preferredPort = Number(process.env.CODEPULSE_PORT ?? 4310);

  try {
    serverInstance = await createCodePulseServer({
      port: preferredPort,
      host: '127.0.0.1',
      dbPath,
      envPath,
      publicDir
    });
  } catch {
    // Fallback to ephemeral port if 4310 is already in use
    serverInstance = await createCodePulseServer({
      port: 0,
      host: '127.0.0.1',
      dbPath,
      envPath,
      publicDir
    });
  }

  if (process.argv.includes('--smoke-test') || process.env.CODEPULSE_DESKTOP_SMOKE === '1') {
    const res = await fetch(`${serverInstance.url}/api/health`);
    const health = (await res.json()) as { ok: boolean };
    if (!health.ok) {
      throw new Error('Desktop smoke test failed health check');
    }
    console.log(`DESKTOP_SMOKE_OK ${serverInstance.url}`);
    isQuitting = true;
    await serverInstance.close();
    app.exit(0);
    return;
  }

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
