import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('codepulseDesktop', {
  isDesktop: true,
  getAppVersion: () => ipcRenderer.invoke('codepulse:get-version') as Promise<string>,
  pickLocalFolder: () => ipcRenderer.invoke('codepulse:pick-folder') as Promise<string | null>,
  getUpdateStatus: () => ipcRenderer.invoke('codepulse:update-status'),
  checkForUpdates: () => ipcRenderer.invoke('codepulse:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('codepulse:update-download'),
  installUpdateAndRestart: () => ipcRenderer.invoke('codepulse:update-install'),
  openExternal: (url: string) => ipcRenderer.invoke('codepulse:open-external', url),
  onUpdateStatus: (cb: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => cb(status);
    ipcRenderer.on('codepulse:update-status-changed', handler);
    return () => ipcRenderer.removeListener('codepulse:update-status-changed', handler);
  }
});
