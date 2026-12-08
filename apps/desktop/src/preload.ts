import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('codepulseDesktop', {
  isDesktop: true,
  getAppVersion: () => ipcRenderer.invoke('codepulse:get-version') as Promise<string>,
  pickLocalFolder: () => ipcRenderer.invoke('codepulse:pick-folder') as Promise<string | null>,
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  getUpdateStatus: () => ipcRenderer.invoke('codepulse:update-status'),
  checkForUpdates: () => ipcRenderer.invoke('codepulse:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('codepulse:update-download'),
  cancelUpdateDownload: () => ipcRenderer.invoke('codepulse:update-cancel'),
  installUpdateAndRestart: () => ipcRenderer.invoke('codepulse:update-install'),
  openCachedInstaller: () => ipcRenderer.invoke('codepulse:open-cached-installer') as Promise<boolean>,
  openExternal: (url: string) => ipcRenderer.invoke('codepulse:open-external', url),
  windowMinimize: () => ipcRenderer.invoke('window:minimize') as Promise<void>,
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize') as Promise<boolean>,
  windowIsMaximized: () => ipcRenderer.invoke('window:is-maximized') as Promise<boolean>,
  windowClose: () => ipcRenderer.invoke('window:close') as Promise<void>,
  triggerRoleAction: (role: string) => ipcRenderer.invoke('codepulse:trigger-role-action', role) as Promise<void>,
  onWindowMaximized: (cb: (maximized: boolean) => void) => {
    const handler = (_event: unknown, maximized: boolean) => cb(Boolean(maximized));
    ipcRenderer.on('codepulse:window-maximized', handler);
    return () => ipcRenderer.removeListener('codepulse:window-maximized', handler);
  },
  onUpdateStatus: (cb: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => cb(status);
    ipcRenderer.on('codepulse:update-status-changed', handler);
    return () => ipcRenderer.removeListener('codepulse:update-status-changed', handler);
  },
  onDeepLink: (cb: (payload: { action: string; repo?: string; file?: string; line?: number; mode?: string }) => void) => {
    const handler = (_event: unknown, payload: { action: string; repo?: string; file?: string; line?: number; mode?: string }) =>
      cb(payload);
    ipcRenderer.on('codepulse:deep-link', handler);
    return () => ipcRenderer.removeListener('codepulse:deep-link', handler);
  },
  onMenuAction: (cb: (action: string) => void) => {
    const handler = (_event: unknown, action: string) => cb(action);
    ipcRenderer.on('codepulse:menu-action', handler);
    return () => ipcRenderer.removeListener('codepulse:menu-action', handler);
  },
  onWorkerCrashed: (cb: (payload: { code: number; attempt: number; maxAttempts: number; exhausted?: boolean }) => void) => {
    const handler = (_event: unknown, payload: { code: number; attempt: number; maxAttempts: number; exhausted?: boolean }) =>
      cb(payload);
    ipcRenderer.on('codepulse:worker-crashed', handler);
    return () => ipcRenderer.removeListener('codepulse:worker-crashed', handler);
  },
  onOpenReportFile: (cb: (payload: { filename: string; content: string; isPdf?: boolean; filePath?: string }) => void) => {
    const handler = (_event: unknown, payload: { filename: string; content: string; isPdf?: boolean; filePath?: string }) =>
      cb(payload);
    ipcRenderer.on('codepulse:open-report-file', handler);
    return () => ipcRenderer.removeListener('codepulse:open-report-file', handler);
  },
  openSavedReportDialog: () =>
    ipcRenderer.invoke('codepulse:open-saved-report') as Promise<{ filename: string; content: string; isPdf?: boolean; filePath?: string } | null>,
  notifyRendererReady: () => ipcRenderer.send('codepulse:renderer-ready'),
  setZoomFactor: (factor: number) => ipcRenderer.invoke('codepulse:set-zoom-factor', factor) as Promise<void>,
  flashFrame: (flag: boolean) => ipcRenderer.invoke('codepulse:flash-frame', flag) as Promise<void>,
  showNotification: (title: string, body: string) =>
    ipcRenderer.invoke('codepulse:show-notification', title, body) as Promise<boolean>,
  getDesktopPrefs: () => ipcRenderer.invoke('codepulse:get-desktop-prefs'),
  setDesktopPrefs: (patch: Record<string, unknown>) =>
    ipcRenderer.invoke('codepulse:set-desktop-prefs', patch)
});
