import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { runCommand } from '@codepulse-oss/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '../..');

test('Desktop bundle contains main.cjs, preload.cjs, icons, Cockpit UI, and Tree-sitter WASMs, and launches in Electron', async () => {
  await fs.access(path.join(desktopRoot, 'dist', 'main.cjs'));
  await fs.access(path.join(desktopRoot, 'dist', 'preload.cjs'));
  await fs.access(path.join(desktopRoot, 'build', 'icon.ico'));
  await fs.access(path.join(desktopRoot, 'resources', 'public', 'index.html'));
  await fs.access(path.join(desktopRoot, 'resources', 'wasm', 'tree-sitter.wasm'));
  await fs.access(path.join(desktopRoot, 'resources', 'PRIVACY.md'));
  await fs.access(path.join(desktopRoot, 'resources', 'TERMS.md'));

  const electronBin = path.resolve(
    desktopRoot,
    '../../node_modules/.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );

  if (process.platform === 'win32' || process.env.DISPLAY) {
    const res = await runCommand(electronBin, ['.', '--smoke-test'], {
      cwd: desktopRoot,
      timeoutMs: 25_000,
      env: { ...process.env, CODEPULSE_DESKTOP_SMOKE: '1', CODEPULSE_PORT: '0' }
    });
    assert.equal(res.exitCode, 0, `Electron smoke test failed: ${res.stderr} ${res.stdout}`);
    assert.ok(res.stdout.includes('DESKTOP_SMOKE_OK'));
    assert.ok(res.stdout.includes('v3.2.2'));
  }
});

test('DesktopUpdaterManager state machine transitions cleanly and handles offline errors gracefully', async () => {
  // Compile updater.ts in-memory with esbuild so node:test imports it cleanly
  const built = await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src', 'updater.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm'
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`;
  const { DesktopUpdaterManager } = await import(modUrl);

  class FakeUpdater extends EventEmitter {
    autoDownload = true;
    autoInstallOnAppQuit = false;
    installed = false;
    async checkForUpdates() {
      this.emit('checking-for-update');
      this.emit('update-available', { version: '0.3.0', releaseNotes: 'New features' });
    }
    async downloadUpdate() {
      this.emit('download-progress', { percent: 55.4 });
      this.emit('update-downloaded', { version: '0.3.0' });
    }
    quitAndInstall() {
      this.installed = true;
    }
  }

  const fake = new FakeUpdater();
  const mgr = new DesktopUpdaterManager('0.2.0', fake, true);
  assert.equal(fake.autoDownload, false);
  assert.equal(mgr.getStatus().status, 'idle');

  const states = [];
  mgr.subscribe((s) => states.push(s.status));

  const checked = await mgr.checkForUpdates();
  assert.equal(checked.status, 'available');
  assert.equal(checked.latestVersion, '0.3.0');

  const dl = await mgr.downloadUpdate();
  assert.equal(dl.status, 'downloaded');
  assert.equal(dl.downloadPercent, 100);

  mgr.installAndRestart();
  assert.equal(fake.installed, true);
  assert.ok(states.includes('checking'));
  assert.ok(states.includes('available'));
  assert.ok(states.includes('downloading'));
  assert.ok(states.includes('downloaded'));

  // Offline / 404 latest.yml graceful fallback
  fake.emit('error', new Error('Cannot find latest.yml'));
  assert.equal(mgr.getStatus().status, 'up-to-date');

  // Unsigned macOS graceful GitHub Releases fallback (manualDownloadOnly: true)
  const macMockFetch = async () => ({
    ok: true,
    json: async () => ({
      tag_name: 'v9.9.9',
      body: 'macOS release',
      html_url: 'https://github.com/codepulse-oss/CodePulse/releases/tag/v9.9.9'
    })
  });
  const macMgr = new DesktopUpdaterManager('3.2.0', null, true, 'darwin', macMockFetch);
  const macCheck = await macMgr.checkForUpdates();
  assert.equal(macCheck.status, 'available');
  assert.equal(macCheck.manualDownloadOnly, true);
  assert.equal(macCheck.latestVersion, '9.9.9');
  assert.ok(macCheck.releaseUrl.includes('v9.9.9'));
});

test('Windows NSIS installer.nsh uses nsDialogs checkbox page (no MessageBox or fragile IfSilent +7) and preserves user data by default', async () => {
  const nsh = await fs.readFile(path.join(desktopRoot, 'build', 'installer.nsh'), 'utf8');
  const yml = await fs.readFile(path.join(desktopRoot, 'electron-builder.yml'), 'utf8');

  assert.match(nsh, /nsDialogs\.nsh/);
  assert.match(nsh, /NSD_CreateCheckbox/);
  assert.match(nsh, /UninstPage\s+custom\s+un\.UserDataOptionsPage\s+un\.UserDataOptionsLeave/);
  assert.match(nsh, /SetShellVarContext\s+current/);
  assert.match(nsh, /IfSilent\s+done_userdata_cleanup/);
  assert.match(nsh, /\$DeleteUserData\s*==\s*\$\{BST_CHECKED\}/);
  assert.doesNotMatch(nsh, /MessageBox\s+MB_YESNO/);
  assert.doesNotMatch(nsh, /IfSilent\s+\+7/);

  assert.match(yml, /deleteAppDataOnUninstall:\s*false/);
});

test('Desktop registers codepulse:// deep-link protocol, JumpList/Dock actions, Tray status & offline Monaco bundle', async () => {
  const mainTs = await fs.readFile(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const preloadTs = await fs.readFile(path.join(desktopRoot, 'src', 'preload.ts'), 'utf8');

  assert.match(mainTs, /setAsDefaultProtocolClient\('codepulse'\)/);
  assert.match(mainTs, /setUserTasks\(/);
  assert.match(mainTs, /parseCodePulseDeepLink/);
  assert.match(preloadTs, /onDeepLink:/);

  const publicFiles = await fs.readdir(path.join(desktopRoot, 'resources', 'public', 'dist'));
  assert.ok(publicFiles.includes('app.bundle.js'));
  assert.ok(publicFiles.includes('monaco-diff.bundle.js'));
});

test('Desktop v3.2.0 defines full File/Edit/Scan/View/Window/Help menus, Open Saved Report IPC, 20 themes & OS completion notifications', async () => {
  const mainTs = await fs.readFile(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const preloadTs = await fs.readFile(path.join(desktopRoot, 'src', 'preload.ts'), 'utf8');
  const workerTs = await fs.readFile(path.join(desktopRoot, 'src', 'worker.ts'), 'utf8');

  assert.match(mainTs, /Menu\.setApplicationMenu/);
  assert.match(mainTs, /Open Saved Report/);
  assert.match(mainTs, /Sakura Pink/);
  assert.match(mainTs, /Blush Rose Light/);
  assert.match(mainTs, /codepulse:open-saved-report/);
  assert.match(mainTs, /job_notification/);
  assert.match(mainTs, /muteNotifications/);
  assert.match(preloadTs, /onMenuAction:/);
  assert.match(preloadTs, /onOpenReportFile:/);
  assert.match(preloadTs, /openSavedReportDialog:/);
  assert.match(workerTs, /job_notification/);
  assert.match(workerTs, /recentScans/);
});

test('Desktop v3.2.0 enforces Electron sandbox hardening, render-process-gone recovery & crash telemetry', async () => {
  const mainTs = await fs.readFile(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const workerTs = await fs.readFile(path.join(desktopRoot, 'src', 'worker.ts'), 'utf8');

  assert.match(mainTs, /contextIsolation:\s*true/);
  assert.match(mainTs, /nodeIntegration:\s*false/);
  assert.match(mainTs, /sandbox:\s*true/);
  assert.match(mainTs, /render-process-gone/);
  assert.match(mainTs, /uncaughtException/);
  assert.match(mainTs, /writeLocalCrashLogSync/);
  assert.match(workerTs, /report_crash/);
  assert.match(workerTs, /reportSanitizedCrash/);
});

test('Desktop menu actions have 100% parity with web Cockpit UI handlers and zero emojis in theme labels', async () => {
  const mainTs = await fs.readFile(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const mainUiTs = await fs.readFile(path.resolve(desktopRoot, '../web/src/ui/main.ts'), 'utf8');

  assert.doesNotMatch(mainTs, /🌸|🌷/);
  assert.match(mainTs, /pendingMenuActions/);
  assert.match(mainTs, /help:spotlight-tour/);

  const actionMatches = [...mainTs.matchAll(/dispatchMenuAction\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(actionMatches.length >= 25, 'Expected comprehensive menu actions in desktop main.ts');
  const PREFIXES = ['tab:', 'settings:', 'switch-theme:', 'switch-lang:', 'open-job:'];
  for (const act of actionMatches) {
    const matchedPrefix = PREFIXES.find((p) => act.startsWith(p));
    if (matchedPrefix) {
      assert.ok(
        mainUiTs.includes(`startsWith('${matchedPrefix}')`),
        `Desktop prefix handler "${matchedPrefix}" missing in apps/web/src/ui/main.ts`
      );
      continue;
    }
    assert.ok(
      mainUiTs.includes(`'${act}'`) || mainUiTs.includes(`"${act}"`),
      `Desktop menu action "${act}" is missing a corresponding handler in apps/web/src/ui/main.ts`
    );
  }
});

test('Desktop v3.2.2 prevents Windows updater re-download loops, detects Portable builds, releases locks before install & configures frameless chrome', async () => {
  const mainTs = await fs.readFile(path.join(desktopRoot, 'src', 'main.ts'), 'utf8');
  const preloadTs = await fs.readFile(path.join(desktopRoot, 'src', 'preload.ts'), 'utf8');

  assert.doesNotMatch(mainTs, /autoUpdater\.autoDownload\s*=\s*desktopPrefs/);
  assert.match(mainTs, /releaseLocksForInstaller/);
  assert.match(mainTs, /frame:\s*isMac\s*\?\s*true\s*:\s*false/);
  assert.match(mainTs, /window:toggle-maximize/);
  assert.match(mainTs, /codepulse:open-cached-installer/);
  assert.match(mainTs, /codepulse:trigger-role-action/);
  assert.match(preloadTs, /windowToggleMaximize:/);
  assert.match(preloadTs, /openCachedInstaller:/);

  const built = await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src', 'updater.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm'
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`;
  const { DesktopUpdaterManager } = await import(modUrl);

  const osTmp = (await import('node:os')).default.tmpdir();
  const stateDir = await fs.mkdtemp(path.join(osTmp, 'cp-updater-v322-'));
  const statePath = path.join(stateDir, 'updater-state.json');
  const fakeExe = path.join(stateDir, 'CodePulse-Setup-3.2.3.exe');
  await fs.writeFile(fakeExe, 'MZ', 'utf8');

  class LoopUpdater extends EventEmitter {
    autoDownload = true;
    autoInstallOnAppQuit = true;
    downloadCount = 0;
    installCalls = [];
    async checkForUpdates() {
      this.emit('update-available', { version: '3.2.3', releaseNotes: 'Patch' });
    }
    async downloadUpdate() {
      this.downloadCount++;
      this.emit('update-downloaded', { version: '3.2.3', downloadedFile: fakeExe });
    }
    quitAndInstall(isSilent, isForceRunAfter) {
      this.installCalls.push({ isSilent, isForceRunAfter });
    }
  }

  let releasedLocks = false;
  const u1 = new LoopUpdater();
  const m1 = new DesktopUpdaterManager('3.2.2', u1, true, 'win32', undefined, {
    stateFilePath: statePath,
    onBeforeInstall: () => {
      releasedLocks = true;
    }
  });
  assert.equal(u1.autoDownload, false);
  await m1.checkForUpdates();
  await Promise.all([m1.downloadUpdate(), m1.downloadUpdate()]);
  assert.equal(u1.downloadCount, 1, 'Concurrent downloadUpdate calls must be idempotent');
  assert.equal(m1.getDownloadedInstallerPath(), fakeExe);
  m1.installAndRestart();
  assert.equal(releasedLocks, true);
  assert.deepEqual(u1.installCalls, [{ isSilent: false, isForceRunAfter: true }]);

  // Simulate restart back into old version + second failed attempt -> loopDetected halts auto re-download
  m1.installAndRestart();
  const u2 = new LoopUpdater();
  const m2 = new DesktopUpdaterManager('3.2.2', u2, true, 'win32', undefined, { stateFilePath: statePath });
  const checked2 = await m2.checkForUpdates();
  assert.equal(checked2.loopDetected, true);
  assert.equal(checked2.status, 'downloaded');
  await m2.downloadUpdate();
  assert.equal(u2.downloadCount, 0, 'Loop guard must halt re-downloading when installer failed repeatedly');

  // Windows Portable executable must set isPortable + manualDownloadOnly
  const portableMgr = new DesktopUpdaterManager(
    '3.2.2',
    null,
    true,
    'win32',
    async () => ({
      ok: true,
      json: async () => ({
        tag_name: 'v3.2.3',
        body: 'Release',
        html_url: 'https://github.com/codepulse-oss/CodePulse/releases/tag/v3.2.3'
      })
    }),
    { env: { PORTABLE_EXECUTABLE_DIR: 'C:\\Portable' } }
  );
  const portableRes = await portableMgr.checkForUpdates();
  assert.equal(portableRes.isPortable, true);
  assert.equal(portableRes.manualDownloadOnly, true);

  await fs.rm(stateDir, { recursive: true, force: true });
});
