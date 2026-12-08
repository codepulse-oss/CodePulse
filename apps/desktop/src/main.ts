import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  safeStorage,
  screen,
  shell,
  utilityProcess,
  type MenuItemConstructorOptions,
  type UtilityProcess
} from 'electron';
import { autoUpdater, CancellationToken } from 'electron-updater';
import { writeLocalCrashLogSync } from '@codepulse-oss/core';
import type { DesktopPreferences } from '@codepulse-oss/web';
import { DesktopUpdaterManager } from './updater.js';
import {
  acquireSingleInstanceLockWithRetry,
  cleanupStaleEngineWorkerPid,
  formatWorkerPidPayload,
  isProcessAlive
} from './worker-lifecycle.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let workerProc: UtilityProcess | null = null;
let workerPidFilePath: string | null = null;
const MAX_WORKER_RESPAWN_ATTEMPTS = 3;
let workerReady = false;
let workerLastReadyAt = 0;
let workerRespawnAttempts = 0;
let workerShutdownWaiters: Array<() => void> = [];
let installerTeardownActive = false;

function resolveWorkerShutdownWaiters(): void {
  if (workerShutdownWaiters.length === 0) return;
  const waiters = workerShutdownWaiters.splice(0, workerShutdownWaiters.length);
  for (const w of waiters) {
    try {
      w();
    } catch {
      // ignore waiter error
    }
  }
}

async function shutdownWorkerGracefully(timeoutMs = 1800): Promise<void> {
  const proc = workerProc;
  if (!proc || workerShutdownDone) {
    removeWorkerPidFile();
    return;
  }
  const pid = proc.pid;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    workerShutdownWaiters.push(finish);
    try {
      proc.postMessage({ type: 'shutdown' });
    } catch {
      workerShutdownDone = true;
      finish();
      return;
    }
    setTimeout(finish, timeoutMs).unref();
  });

  if (!workerShutdownDone && workerProc === proc) {
    workerShutdownDone = true;
    try {
      proc.kill();
    } catch {
      // ignore kill error
    }
    if (process.platform === 'win32' && pid && isProcessAlive(pid)) {
      try {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          timeout: 3000,
          stdio: 'ignore',
          windowsHide: true
        });
      } catch {
        // ignore taskkill error
      }
    }
    workerProc = null;
  }
  removeWorkerPidFile();
}

function removeWorkerPidFile(): void {
  if (!workerPidFilePath) return;
  try {
    if (fs.existsSync(workerPidFilePath)) fs.unlinkSync(workerPidFilePath);
  } catch {
    // Ignore PID file unlink failures
  }
}
let updaterManager: DesktopUpdaterManager | null = null;
let isQuitting = false;
let workerShutdownDone = false;
const notifiedDoneJobIds = new Set<string>();
let queueStats = { active: 0, pending: 0, concurrency: 4 };
let recentScanEntries: Array<{ id: string; label: string }> = [];
let pendingDeepLinkUrl: string | null = null;
let rendererReady = false;
const pendingMenuActions: string[] = [];

const DESKTOP_THEMES_MENU = [
  { id: 'obsidian', label: 'Obsidian Dark' },
  { id: 'slate', label: 'Midnight Slate' },
  { id: 'nord', label: 'Nord Arctic' },
  { id: 'tokyo', label: 'Tokyo Night' },
  { id: 'emerald', label: 'Emerald Terminal' },
  { id: 'rose', label: 'Rosé Pine' },
  { id: 'dracula', label: 'Dracula Violet' },
  { id: 'amber', label: 'Solar Amber' },
  { id: 'light', label: 'Clean Light' },
  { id: 'paper', label: 'Warm Paper' },
  { id: 'pink', label: 'Sakura Pink' },
  { id: 'blush', label: 'Blush Rose Light' },
  { id: 'catppuccin', label: 'Catppuccin Mocha' },
  { id: 'gruvbox', label: 'Gruvbox Warm' },
  { id: 'synthwave', label: 'Synthwave Night' },
  { id: 'ocean', label: 'Oceanic Deep' },
  { id: 'forest', label: 'Evergreen Moss' },
  { id: 'crimson', label: 'Crimson Velvet' },
  { id: 'solarized', label: 'Solarized Day' },
  { id: 'contrast', label: 'High-Contrast OLED' }
];

function flushPendingMenuActions(): void {
  if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingMenuActions.length > 0) {
    const nextAction = pendingMenuActions.shift()!;
    mainWindow.webContents.send('codepulse:menu-action', nextAction);
  }
}

function dispatchMenuAction(action: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (!rendererReady) {
      pendingMenuActions.push(action);
      return;
    }
    mainWindow.webContents.send('codepulse:menu-action', action);
  } else {
    pendingMenuActions.push(action);
  }
}

async function openSavedReportDialog(): Promise<{ filename: string; content: string; isPdf?: boolean; filePath?: string } | null> {
  const res = await dialog.showOpenDialog((mainWindow ?? undefined) as unknown as BrowserWindow, {
    title: 'Open Saved Report or Security Artifact',
    filters: [
      { name: 'Reports & Artifacts', extensions: ['md', 'html', 'sarif', 'json', 'pdf'] },
      { name: 'All Files', extensions: ['*'] }
    ],
    properties: ['openFile']
  });
  const filePath = res.filePaths[0];
  if (!filePath) return null;
  const filename = path.basename(filePath);
  if (/\.pdf$/i.test(filename)) {
    void shell.openPath(filePath);
    return { filename, content: `Opened external PDF: ${filePath}`, isPdf: true, filePath };
  }
  const content = fs.readFileSync(filePath, 'utf8');
  return { filename, content, filePath };
}

function buildApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const recentSubmenu: MenuItemConstructorOptions[] =
    recentScanEntries.length > 0
      ? recentScanEntries.map((r) => ({
          label: r.label,
          click: () => dispatchMenuAction(`open-job:${r.id}`)
        }))
      : [{ label: 'No recent scans yet', enabled: false }];

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: () => dispatchMenuAction('open-settings') },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ] as MenuItemConstructorOptions[])
      : []),
    {
      label: 'CodePulse',
      submenu: [
        { label: `CodePulse v${app.getVersion()}`, enabled: false },
        { label: 'Check for Updates...', click: () => dispatchMenuAction('check-updates') },
        { type: 'separator' },
        { label: 'What\'s New...', click: () => dispatchMenuAction('open-whats-new') },
        { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: () => dispatchMenuAction('open-settings') },
        { label: 'Interactive Tour', click: () => dispatchMenuAction('help:spotlight-tour') },
        { type: 'separator' },
        { label: 'Exit CodePulse', click: () => { isQuitting = true; app.quit(); } }
      ]
    },
    {
      label: 'Workspace',
      submenu: [
        { label: 'Open Local Repository...', accelerator: 'CmdOrCtrl+O', click: () => dispatchMenuAction('open-local-repo') },
        { label: 'Scan Public Git URL...', accelerator: 'CmdOrCtrl+Shift+U', click: () => dispatchMenuAction('open-git-url') },
        { label: 'Scan Live Website URL...', accelerator: 'CmdOrCtrl+Shift+L', click: () => dispatchMenuAction('open-seo-live') },
        {
          label: 'Open Saved Report...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: async () => {
            const payload = await openSavedReportDialog().catch(() => null);
            if (payload && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show();
              mainWindow.focus();
              mainWindow.webContents.send('codepulse:open-report-file', payload);
            }
          }
        },
        { label: 'Recent Scans & Reports', submenu: recentSubmenu },
        { type: 'separator' },
        {
          label: 'Export Current View',
          submenu: [
            { label: 'Markdown (.md)', click: () => dispatchMenuAction('export-md') },
            { label: 'Interactive Report (.html)', click: () => dispatchMenuAction('export-html') },
            { label: 'Executive Audit (.pdf)', click: () => dispatchMenuAction('export-pdf') },
            { label: 'SARIF v2.1.0 (.sarif)', click: () => dispatchMenuAction('export-sarif') },
            { label: 'CycloneDX SBOM', click: () => dispatchMenuAction('export-sbom-cdx') },
            { label: 'SPDX SBOM', click: () => dispatchMenuAction('export-sbom-spdx') }
          ]
        },
        { label: 'Backup / Restore Workspace...', click: () => dispatchMenuAction('open-backup') }
      ]
    },
    {
      label: 'Audit',
      submenu: [
        { label: 'Full Repository Scan', accelerator: 'CmdOrCtrl+Shift+A', click: () => dispatchMenuAction('scan-full') },
        { label: 'Deep Multi-Pass Audit', click: () => dispatchMenuAction('scan-exhaustive') },
        { label: 'Test Suite Audit', click: () => dispatchMenuAction('scan-test-suite') },
        { label: 'Review Local Uncommitted', click: () => dispatchMenuAction('scan-local') },
        { label: 'Scan Main Branch', click: () => dispatchMenuAction('scan-main') },
        { type: 'separator' },
        { label: 'CI Medic: Diagnose Failed PR', click: () => dispatchMenuAction('ci-medic') },
        { label: 'Revalidate Fixed Findings', click: () => dispatchMenuAction('revalidate') },
        { label: 'Generate Project Docs', click: () => dispatchMenuAction('gen-docs') },
        { label: 'Install Git Hook', click: () => dispatchMenuAction('install-hook') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Findings & Review', accelerator: 'CmdOrCtrl+1', click: () => dispatchMenuAction('tab:findings') },
        { label: 'Dependency Graph', accelerator: 'CmdOrCtrl+2', click: () => dispatchMenuAction('tab:graph') },
        { label: 'Main Audit & PageRank', accelerator: 'CmdOrCtrl+3', click: () => dispatchMenuAction('tab:mainAudit') },
        { label: 'Security Trends & SBOM', accelerator: 'CmdOrCtrl+4', click: () => dispatchMenuAction('tab:trends') },
        { label: 'SEO, GEO & Page Vitals', accelerator: 'CmdOrCtrl+5', click: () => dispatchMenuAction('tab:seoGeo') },
        { label: 'Project Docs', accelerator: 'CmdOrCtrl+6', click: () => dispatchMenuAction('tab:docs') },
        { label: 'Rules & Git Hooks', accelerator: 'CmdOrCtrl+7', click: () => dispatchMenuAction('tab:rules') },
        { label: 'Agent Bridge (MCP)', accelerator: 'CmdOrCtrl+8', click: () => dispatchMenuAction('tab:bridge') },
        { type: 'separator' },
        { label: 'Command Palette', accelerator: 'CmdOrCtrl+K', click: () => dispatchMenuAction('cmd-palette') },
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+B', click: () => dispatchMenuAction('toggle-sidebar') },
        { label: 'Zen Focus Mode', accelerator: 'CmdOrCtrl+Shift+Z', click: () => dispatchMenuAction('toggle-zen') },
        { label: 'AI Assistant Drawer', accelerator: 'CmdOrCtrl+L', click: () => dispatchMenuAction('toggle-ai-drawer') },
        { label: 'Terminal Console', accelerator: 'CmdOrCtrl+`', click: () => dispatchMenuAction('toggle-runner') },
        { type: 'separator' },
        {
          label: 'Switch Theme',
          submenu: DESKTOP_THEMES_MENU.map((t) => ({
            label: t.label,
            click: () => dispatchMenuAction(`switch-theme:${t.id}`)
          }))
        },
        {
          label: 'Language',
          submenu: [
            { label: 'English', click: () => dispatchMenuAction('switch-lang:en') },
            { label: 'العربية (Arabic RTL)', click: () => dispatchMenuAction('switch-lang:ar') },
            { label: 'Español (Spanish)', click: () => dispatchMenuAction('switch-lang:es') },
            { label: 'Français (French)', click: () => dispatchMenuAction('switch-lang:fr') },
            { label: 'Deutsch (German)', click: () => dispatchMenuAction('switch-lang:de') },
            { label: '简体中文 (Chinese)', click: () => dispatchMenuAction('switch-lang:zh') },
            { label: '日本語 (Japanese)', click: () => dispatchMenuAction('switch-lang:ja') },
            { label: 'Português (Portuguese)', click: () => dispatchMenuAction('switch-lang:pt') },
            { label: '한국어 (Korean)', click: () => dispatchMenuAction('switch-lang:ko') }
          ]
        },
        { type: 'separator' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        { role: 'togglefullscreen' },
        ...(!app.isPackaged ? ([{ role: 'toggleDevTools' }] as MenuItemConstructorOptions[]) : [])
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { label: 'Maximize / Restore', click: () => { if (mainWindow) mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); } },
        { label: 'Minimize to Tray', click: () => mainWindow?.hide() },
        { label: 'Reset Window Size', click: () => { mainWindow?.setSize(1400, 900); mainWindow?.center(); } },
        { label: 'Reload Cockpit', role: 'reload' },
        { type: 'separator' },
        { label: 'Documentation Wiki', click: () => void shell.openExternal('https://github.com/codepulse-oss/CodePulse/wiki') },
        { label: 'Report an Issue', click: () => void shell.openExternal('https://github.com/codepulse-oss/CodePulse/issues') }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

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
  autoDownloadUpdates: false,
  muteNotifications: false,
  hwAccel: true
};

function loadDesktopPrefs(prefsPath: string): DesktopPreferences {
  try {
    if (fs.existsSync(prefsPath)) {
      const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8')) as Partial<DesktopPreferences>;
      return {
        closeAction: parsed.closeAction === 'quit' ? 'quit' : 'tray',
        openAtLogin: Boolean(parsed.openAtLogin ?? app.getLoginItemSettings().openAtLogin),
        checkUpdatesOnStartup: parsed.checkUpdatesOnStartup !== false,
        autoDownloadUpdates: Boolean(parsed.autoDownloadUpdates),
        muteNotifications: Boolean(parsed.muteNotifications),
        hwAccel: parsed.hwAccel !== false,
        ...(typeof parsed.theme === 'string' && parsed.theme ? { theme: parsed.theme } : {}),
        ...(typeof parsed.language === 'string' && parsed.language ? { language: parsed.language } : {})
      };
    }
  } catch {
    // Use clean defaults
  }
  return {
    closeAction: 'tray',
    openAtLogin: app.getLoginItemSettings().openAtLogin,
    checkUpdatesOnStartup: true,
    autoDownloadUpdates: false,
    muteNotifications: false,
    hwAccel: true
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

async function releaseLocksForInstaller(): Promise<void> {
  isQuitting = true;
  installerTeardownActive = true;
  await shutdownWorkerGracefully(1800);
  try {
    tray?.destroy();
  } catch {
    // Ignore tray destroy warning
  }
  tray = null;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.removeAllListeners('close');
      mainWindow.destroy();
    }
  } catch {
    // Ignore window destroy warning
  }
  mainWindow = null;
}

function createWindow(url: string): BrowserWindow {
  const resourcesRoot = resolveResourcesRoot();
  const iconPath = path.join(resourcesRoot, 'icon.png');
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const isMac = process.platform === 'darwin';
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const clampedMinWidth = Math.min(960, Math.max(640, workArea.width - 24));
  const clampedMinHeight = Math.min(600, Math.max(480, workArea.height - 24));
  const winWidth = Math.min(1400, Math.max(clampedMinWidth, workArea.width - 40));
  const winHeight = Math.min(900, Math.max(clampedMinHeight, workArea.height - 40));

  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: clampedMinWidth,
    minHeight: clampedMinHeight,
    show: false,
    frame: isMac ? true : false,
    ...(isMac ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 14, y: 12 } } : {}),
    title: `CodePulse v${app.getVersion()} — AI Code Intelligence, Security & Visibility Cockpit`,
    backgroundColor: desktopPrefs.theme === 'light' || desktopPrefs.theme === 'paper' || desktopPrefs.theme === 'blush' ? '#f8f9fc' : '#0c0e12',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: fs.existsSync(preloadPath) ? preloadPath : undefined,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  if (!isMac) {
    win.setMenuBarVisibility(false);
  }
  win.on('maximize', () => {
    if (!win.isDestroyed()) win.webContents.send('codepulse:window-maximized', true);
  });
  win.on('unmaximize', () => {
    if (!win.isDestroyed()) win.webContents.send('codepulse:window-maximized', false);
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (!targetUrl.startsWith(url) && /^https?:\/\//i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
      return { action: 'deny' };
    }
    return targetUrl.startsWith(url) ? { action: 'allow' } : { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(url) && /^https?:\/\//i.test(targetUrl)) {
      event.preventDefault();
      void shell.openExternal(targetUrl);
    }
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    const err = new Error(`Renderer process gone: ${details.reason} (exitCode=${details.exitCode})`);
    writeLocalCrashLogSync({ component: 'desktop-renderer', error: err, detail: `reason=${details.reason}` });
    workerProc?.postMessage({
      type: 'report_crash',
      component: 'desktop-renderer',
      errorCode: `RENDERER_${String(details.reason || 'GONE').toUpperCase()}`,
      message: err.message
    });
    if (!isQuitting && !win.isDestroyed()) {
      void dialog
        .showMessageBox(win, {
          type: 'warning',
          title: 'CodePulse Display Recovery',
          message: 'The CodePulse UI view encountered an unexpected interruption.',
          detail: 'Diagnostics were saved cleanly to ~/.codepulse/crash.log (with secrets & paths scrubbed).',
          buttons: ['Reload Cockpit', 'Dismiss'],
          defaultId: 0
        })
        .then((res) => {
          if (res.response === 0 && !win.isDestroyed()) {
            void win.loadURL(url);
          }
        })
        .catch(() => undefined);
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
  workerPidFilePath = path.join(userData, 'engine-worker.pid');
  if (!smokeTest) {
    cleanupStaleEngineWorkerPid(workerPidFilePath);
  }

  const resourcesRoot = resolveResourcesRoot();
  const publicDir = path.join(resourcesRoot, 'public');
  const wasmDir = path.join(resourcesRoot, 'wasm');

  const pendingUpdaterCacheDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'codepulse-updater', 'pending')
    : path.join(path.dirname(userData), 'codepulse-updater', 'pending');

  updaterManager = new DesktopUpdaterManager(
    app.getVersion(),
    autoUpdater,
    app.isPackaged,
    process.platform,
    undefined,
    {
      stateFilePath: path.join(userData, 'updater-state.json'),
      pendingCacheDir: pendingUpdaterCacheDir,
      createCancelToken: () => new CancellationToken(),
      onBeforeInstall: releaseLocksForInstaller,
      onOpenPath: async (filePath) => {
        if (process.platform === 'win32' && /\.exe$/i.test(filePath)) {
          try {
            const { spawn } = await import('node:child_process');
            const child = spawn(filePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
            child.unref();
            return '';
          } catch {
            // Fall through to shell.openPath
          }
        }
        return await shell.openPath(filePath);
      },
      onQuitApp: async () => {
        isQuitting = true;
        await shutdownWorkerGracefully(800);
        setTimeout(() => {
          app.quit();
          setTimeout(() => app.exit(0), 250).unref();
        }, 80).unref();
      }
    }
  );

  const autoTriggeredForVersion = new Set<string>();
  updaterManager.subscribe((status) => {
    rebuildTrayMenu();
    workerProc?.postMessage({ type: 'update_status', status });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('codepulse:update-status-changed', status);
    }
    const targetVer = status.latestVersion || '';
    if (
      desktopPrefs.autoDownloadUpdates &&
      status.status === 'available' &&
      targetVer &&
      !autoTriggeredForVersion.has(targetVer) &&
      !status.manualDownloadOnly &&
      !status.loopDetected &&
      !status.isPortable
    ) {
      autoTriggeredForVersion.add(targetVer);
      void updaterManager?.downloadUpdate({ explicitUserRetry: false });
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
  ipcMain.handle('codepulse:open-saved-report', openSavedReportDialog);
  ipcMain.handle('codepulse:update-status', () => updaterManager!.getStatus());
  ipcMain.handle('codepulse:update-check', () => updaterManager!.checkForUpdates());
  ipcMain.handle('codepulse:update-download', () => updaterManager!.downloadUpdate({ explicitUserRetry: true }));
  ipcMain.handle('codepulse:update-cancel', () => updaterManager!.cancelDownload());
  ipcMain.handle('codepulse:update-install', () => {
    isQuitting = true;
    updaterManager!.installAndRestart();
  });
  ipcMain.handle('codepulse:open-cached-installer', () => updaterManager!.openCachedInstaller());
  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:is-maximized', () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()));
  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  ipcMain.handle('codepulse:trigger-role-action', async (_ev, role: string) => {
    const win = mainWindow;
    if (!win || win.isDestroyed()) return;
    switch (role) {
      case 'undo': win.webContents.undo(); break;
      case 'redo': win.webContents.redo(); break;
      case 'cut': win.webContents.cut(); break;
      case 'copy': win.webContents.copy(); break;
      case 'paste': win.webContents.paste(); break;
      case 'selectAll': win.webContents.selectAll(); break;
      case 'zoomIn': {
        const z = win.webContents.getZoomFactor();
        win.webContents.setZoomFactor(Math.min(1.5, z + 0.1));
        break;
      }
      case 'zoomOut': {
        const z = win.webContents.getZoomFactor();
        win.webContents.setZoomFactor(Math.max(0.75, z - 0.1));
        break;
      }
      case 'resetZoom': win.webContents.setZoomFactor(1); break;
      case 'togglefullscreen': win.setFullScreen(!win.isFullScreen()); break;
      case 'toggleDevTools':
        if (!app.isPackaged) win.webContents.toggleDevTools();
        break;
      case 'minimize': win.minimize(); break;
      case 'maximize':
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
        break;
      case 'hide': win.hide(); break;
      case 'reset-window':
        win.setSize(1400, 900);
        win.center();
        break;
      case 'reload': win.webContents.reload(); break;
      case 'quit':
        isQuitting = true;
        app.quit();
        break;
      case 'about':
        await dialog.showMessageBox(win, {
          type: 'info',
          title: 'About CodePulse',
          message: `CodePulse v${app.getVersion()}`,
          detail: 'Local-first AI Code Intelligence, Security, AST & SEO/GEO/Vitals Cockpit (AGPL-3.0-only).'
        });
        break;
      case 'open-saved-report': {
        const payload = await openSavedReportDialog().catch(() => null);
        if (payload && !win.isDestroyed()) {
          win.show();
          win.focus();
          win.webContents.send('codepulse:open-report-file', payload);
        }
        break;
      }
    }
  });
  ipcMain.handle('codepulse:open-external', async (_ev, targetUrl: string) => {
    if (typeof targetUrl === 'string' && /^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl);
    }
  });
  ipcMain.on('codepulse:renderer-ready', () => {
    rendererReady = true;
    flushPendingMenuActions();
  });
  ipcMain.handle('codepulse:set-zoom-factor', (_ev, factor: number) => {
    if (mainWindow && !mainWindow.isDestroyed() && typeof factor === 'number' && Number.isFinite(factor)) {
      mainWindow.webContents.setZoomFactor(Math.max(0.75, Math.min(1.5, factor)));
    }
  });
  ipcMain.handle('codepulse:flash-frame', (_ev, flag: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
      mainWindow.flashFrame(Boolean(flag));
    }
  });
  ipcMain.handle('codepulse:show-notification', (_ev, title: string, body: string) => {
    if (desktopPrefs.muteNotifications || !Notification.isSupported()) return false;
    const note = new Notification({
      title: String(title || 'CodePulse').slice(0, 120),
      body: String(body || '').slice(0, 300)
    });
    note.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    note.show();
    return true;
  });
  ipcMain.handle('codepulse:get-desktop-prefs', () => desktopPrefs);
  ipcMain.handle('codepulse:set-desktop-prefs', (_ev, rawPatch: Partial<DesktopPreferences>) => {
    const patch = rawPatch && typeof rawPatch === 'object' ? rawPatch : {};
    desktopPrefs = {
      ...desktopPrefs,
      ...(patch.closeAction === 'tray' || patch.closeAction === 'quit' ? { closeAction: patch.closeAction } : {}),
      ...(patch.openAtLogin !== undefined ? { openAtLogin: Boolean(patch.openAtLogin) } : {}),
      ...(patch.checkUpdatesOnStartup !== undefined ? { checkUpdatesOnStartup: Boolean(patch.checkUpdatesOnStartup) } : {}),
      ...(patch.autoDownloadUpdates !== undefined ? { autoDownloadUpdates: Boolean(patch.autoDownloadUpdates) } : {}),
      ...(patch.muteNotifications !== undefined ? { muteNotifications: Boolean(patch.muteNotifications) } : {}),
      ...(patch.hwAccel !== undefined ? { hwAccel: Boolean(patch.hwAccel) } : {}),
      ...(typeof patch.theme === 'string' && patch.theme ? { theme: patch.theme } : {}),
      ...(typeof patch.language === 'string' && patch.language ? { language: patch.language } : {})
    };
    saveDesktopPrefs(prefsPath, desktopPrefs);
    return desktopPrefs;
  });

  const workerPath = path.join(__dirname, 'worker.cjs');
  const spawnEngineWorker = (): void => {
    workerReady = false;
    workerShutdownDone = false;
    const child = utilityProcess.fork(workerPath, [], {
      env: { ...process.env } as Record<string, string>,
      execArgv: ['--liftoff-only'],
      serviceName: 'CodePulse Engine Worker'
    });
    workerProc = child;
    if (workerPidFilePath && child.pid) {
      try {
        fs.writeFileSync(workerPidFilePath, formatWorkerPidPayload(child.pid), 'utf8');
      } catch {
        // Optional PID tracking
      }
    }
    child.on('exit', (code) => {
      if (workerProc === child) {
        workerProc = null;
      }
      removeWorkerPidFile();
      resolveWorkerShutdownWaiters();

      if (isQuitting || smokeTest || workerShutdownDone) return;

      const wasReady = workerReady;
      workerReady = false;
      if (wasReady && workerLastReadyAt > 0 && Date.now() - workerLastReadyAt > 60_000) {
        workerRespawnAttempts = 0;
      }

      if (wasReady) {
        writeLocalCrashLogSync({
          component: 'desktop-worker',
          error: new Error(`Engine worker exited unexpectedly with code ${code}`)
        });
        if (workerRespawnAttempts < MAX_WORKER_RESPAWN_ATTEMPTS) {
          workerRespawnAttempts++;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('codepulse:worker-crashed', {
              code,
              attempt: workerRespawnAttempts,
              maxAttempts: MAX_WORKER_RESPAWN_ATTEMPTS
            });
          }
          setTimeout(() => {
            if (!isQuitting) spawnEngineWorker();
          }, 600).unref();
        } else {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('codepulse:worker-crashed', {
              code,
              attempt: workerRespawnAttempts,
              maxAttempts: MAX_WORKER_RESPAWN_ATTEMPTS,
              exhausted: true
            });
          }
          const btnOpts = {
            type: 'error' as const,
            buttons: ['Restart Engine', 'Quit'],
            defaultId: 0,
            cancelId: 1,
            title: 'CodePulse Engine Stopped',
            message: `CodePulse Engine Worker exited unexpectedly (code ${code}).`,
            detail: `Automatic restart failed after ${MAX_WORKER_RESPAWN_ATTEMPTS} attempts.`
          };
          const showPrompt =
            mainWindow && !mainWindow.isDestroyed()
              ? dialog.showMessageBox(mainWindow, btnOpts)
              : dialog.showMessageBox(btnOpts);
          void showPrompt.then((choice) => {
            if (choice.response === 0 && !isQuitting) {
              workerRespawnAttempts = 0;
              spawnEngineWorker();
            } else {
              isQuitting = true;
              app.quit();
            }
          });
        }
      }
    });

    child.on('message', (rawMsg) => {
      const msg = rawMsg as {
        type: string;
        url?: string;
        version?: string;
        message?: string;
        active?: number;
        pending?: number;
        concurrency?: number;
        recentScans?: Array<{ id: string; label: string }>;
        jobId?: string;
        repoName?: string;
        mode?: string;
        status?: string;
        verdict?: string;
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
        if (Array.isArray(msg.recentScans)) {
          recentScanEntries = msg.recentScans;
          if (mainWindow && !mainWindow.isDestroyed()) buildApplicationMenu();
        }
        rebuildTrayMenu();
        return;
      }

      if (msg.type === 'job_notification') {
        if (msg.jobId && notifiedDoneJobIds.has(msg.jobId)) return;
        if (msg.jobId) notifiedDoneJobIds.add(msg.jobId);
        if (!desktopPrefs.muteNotifications && Notification.isSupported()) {
          const doneStatus = msg.status === 'failed' ? 'failed' : 'completed';
          const note = new Notification({
            title: `CodePulse ${doneStatus}: ${msg.repoName || 'Repository'}`,
            body: `${msg.mode || 'scan'}${msg.verdict ? ` · Verdict: ${msg.verdict}` : ''}`
          });
          note.on('click', () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
              if (msg.jobId) mainWindow.webContents.send('codepulse:menu-action', `open-job:${msg.jobId}`);
            }
          });
          note.show();
        }
        return;
      }

      if (msg.type === 'shutdown_complete') {
        workerShutdownDone = true;
        removeWorkerPidFile();
        resolveWorkerShutdownWaiters();
        if (!installerTeardownActive) {
          app.quit();
        }
        return;
      }

      if (msg.type === 'smoke_ok') {
        console.log(`DESKTOP_SMOKE_OK ${msg.url} v${msg.version}`);
        isQuitting = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        if (workerProc === child) workerProc = null;
        app.exit(0);
        return;
      }

      if (msg.type === 'boot_error') {
        dialog.showErrorBox('CodePulse Engine Error', msg.message || 'Unknown worker error');
        app.exit(1);
        return;
      }

      if (msg.type === 'ready' && msg.url) {
        workerReady = true;
        workerLastReadyAt = Date.now();
        if (!mainWindow || mainWindow.isDestroyed()) {
          mainWindow = createWindow(msg.url);
          buildApplicationMenu();
          mainWindow.webContents.on('did-start-loading', () => {
            rendererReady = false;
          });
          mainWindow.webContents.on('did-finish-load', () => {
            rendererReady = true;
            flushPendingMenuActions();
            if (pendingDeepLinkUrl) {
              const pending = pendingDeepLinkUrl;
              pendingDeepLinkUrl = null;
              handleDeepLink(pending);
            }
          });
        } else {
          void mainWindow.loadURL(msg.url);
        }

        if (!tray) {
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
                result = await updaterManager!.downloadUpdate({ explicitUserRetry: true });
                break;
              case 'update-cancel':
                result = await updaterManager!.cancelDownload();
                break;
              case 'update-install':
                isQuitting = true;
                void updaterManager!.installAndRestart();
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
                      : desktopPrefs.autoDownloadUpdates,
                  muteNotifications:
                    patch.muteNotifications !== undefined
                      ? Boolean(patch.muteNotifications)
                      : desktopPrefs.muteNotifications,
                  hwAccel: patch.hwAccel !== undefined ? Boolean(patch.hwAccel) : desktopPrefs.hwAccel,
                  ...(typeof patch.theme === 'string' && patch.theme
                    ? { theme: patch.theme }
                    : desktopPrefs.theme
                      ? { theme: desktopPrefs.theme }
                      : {}),
                  ...(typeof patch.language === 'string' && patch.language
                    ? { language: patch.language }
                    : desktopPrefs.language
                      ? { language: desktopPrefs.language }
                      : {})
                };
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

    child.postMessage({
      type: 'boot',
      envPath,
      dbPath: path.join(userData, 'codepulse.db'),
      publicDir,
      wasmDir: fs.existsSync(wasmDir) ? wasmDir : undefined,
      exportRoot: process.env.CODEPULSE_EXPORT_ROOT || path.join(userData, 'reports'),
      preferredPort: Number(process.env.CODEPULSE_PORT ?? 4310),
      appVersion: app.getVersion(),
      smokeTest,
      initialUpdateStatus: updaterManager!.getStatus()
    });
  };

  spawnEngineWorker();
}

const isSmokeMode = process.argv.includes('--smoke-test') || process.env.CODEPULSE_DESKTOP_SMOKE === '1';
app.setName('CodePulse');
if (process.platform === 'win32') {
  app.setAppUserModelId('dev.codepulse.desktop');
}
if (isSmokeMode) {
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'codepulse-smoke-')));
} else {
  try {
    const bootPrefs = loadDesktopPrefs(path.join(app.getPath('userData'), 'desktop-prefs.json'));
    if (bootPrefs.hwAccel === false) {
      app.disableHardwareAcceleration();
    }
  } catch {
    // Ignore early pref read failures
  }
}
const initialDeepLink = process.argv.find((arg) => arg.startsWith('codepulse://'));
if (initialDeepLink) pendingDeepLinkUrl = initialDeepLink;

const gotLock = isSmokeMode
  ? true
  : acquireSingleInstanceLockWithRetry(() => app.requestSingleInstanceLock(), {
      maxAttempts: 6,
      retryDelayMs: 150
    });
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

  app.on('before-quit', (event) => {
    isQuitting = true;
    if (workerProc && !workerShutdownDone) {
      event.preventDefault();
      try {
        workerProc.postMessage({ type: 'shutdown' });
      } catch {
        workerShutdownDone = true;
        app.quit();
        return;
      }
      setTimeout(() => {
        if (!workerShutdownDone) {
          workerShutdownDone = true;
          try {
            workerProc?.kill();
          } catch {
            // ignore kill error
          }
          app.quit();
        }
      }, 2500);
    }
  });

  process.on('uncaughtException', (err) => {
    writeLocalCrashLogSync({ component: 'desktop-main', error: err });
    workerProc?.postMessage({
      type: 'report_crash',
      component: 'desktop-main',
      errorCode: 'UNCAUGHT_EXCEPTION',
      message: err.message
    });
  });

  process.on('unhandledRejection', (reason) => {
    writeLocalCrashLogSync({ component: 'desktop-main', error: reason });
    workerProc?.postMessage({
      type: 'report_crash',
      component: 'desktop-main',
      errorCode: 'UNHANDLED_REJECTION',
      message: reason instanceof Error ? reason.message : String(reason)
    });
  });
}
