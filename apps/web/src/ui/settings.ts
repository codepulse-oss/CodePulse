import { api, showToast, withButtonLoading } from './api';
import { THEMES_CATALOG, escapeHtml, getI18nBundle, state, t } from './types';

let themeFilterMode: 'all' | 'dark' | 'light' = 'all';

export function setThemeFilter(mode: 'all' | 'dark' | 'light'): void {
  themeFilterMode = mode;
  document.querySelectorAll<HTMLElement>('.theme-filter-btn').forEach((b) => {
    b.classList.toggle('btn-primary', b.dataset.tfilter === mode);
    b.classList.toggle('btn-ghost', b.dataset.tfilter !== mode);
  });
  renderThemeSwatchGrid();
}

export function renderThemeSwatchGrid(): void {
  const wrap = document.getElementById('themeSwatchGrid');
  if (!wrap) return;
  wrap.replaceChildren();
  const visible = THEMES_CATALOG.filter((th) => themeFilterMode === 'all' || th.mode === themeFilterMode);
  for (const th of visible) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-swatch-card ${state.theme === th.id ? 'active' : ''}`;
    btn.dataset.themeId = th.id;
    btn.title = `${th.label} (${th.mode})`;
    btn.addEventListener('click', () => {
      void setTheme(th.id);
    });
    const dots = document.createElement('div');
    dots.className = 'theme-swatch-dots';
    for (const hex of th.colors) {
      const dot = document.createElement('span');
      dot.className = 'theme-dot';
      dot.style.background = hex;
      dots.appendChild(dot);
    }
    const lbl = document.createElement('span');
    lbl.textContent = th.label;
    btn.appendChild(dots);
    btn.appendChild(lbl);
    wrap.appendChild(btn);
  }
}

export function applyTheme(theme: string): void {
  const validIds = THEMES_CATALOG.map((x) => x.id);
  const valid = validIds.includes(theme) ? theme : 'obsidian';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem('codepulse_theme', valid);
  const sel = document.getElementById('settingsThemeSelect') as HTMLSelectElement | null;
  if (sel) sel.value = valid;
  renderThemeSwatchGrid();
}

export async function setTheme(nextTheme: string, persist = true): Promise<void> {
  applyTheme(nextTheme);
  if (persist) {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ theme: state.theme })
    }).catch(() => undefined);
    showToast('ok', `Theme switched to ${state.theme}.`, 2500);
  }
}

export function applyLang(onRenderUpdate?: (u: Record<string, unknown>) => void): void {
  const { I18N, LOCALE_META } = getI18nBundle();
  if (!I18N[state.lang]) state.lang = 'en';
  const meta = LOCALE_META[state.lang] || LOCALE_META.en;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = meta.dir;

  const settingsSel = document.getElementById('settingsLangSelect') as HTMLSelectElement | null;
  if (settingsSel) settingsSel.value = state.lang;

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const val = t(key);
    if (val) el.textContent = val;
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    const val = t(key);
    if (val) el.setAttribute('placeholder', val);
  });

  if (state.lastUpdateState && onRenderUpdate) {
    onRenderUpdate(state.lastUpdateState);
  }
}

export async function setLanguage(nextLang: string, persist = true): Promise<void> {
  const { I18N } = getI18nBundle();
  state.lang = I18N[nextLang] ? nextLang : 'en';
  localStorage.setItem('codepulse_lang', state.lang);
  applyLang();
  if (persist) {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ language: state.lang })
    }).catch(() => undefined);
  }
}

export async function loadSettings(onReload?: () => Promise<void>): Promise<void> {
  const s = await api('/api/settings');
  if (s.language && !localStorage.getItem('codepulse_lang')) {
    await setLanguage(s.language, false);
  }
  if (s.theme && !localStorage.getItem('codepulse_theme')) {
    applyTheme(s.theme);
  }
  const setVal = (id: string, v: string | number) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = String(v);
  };
  const setChk = (id: string, v: unknown) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.checked = Boolean(v);
  };

  setVal('dialProvider', s.provider || 'gemini');
  populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel', s.model);
  setVal('dialBaseUrl', s.baseUrl || '');
  setVal('dialBudgetWarn', s.tokenBudgetWarnUsd ?? 2);
  setVal('settingsMaxTokensPerJob', s.maxTokensPerJob ?? 0);
  setChk('settingsPrivacyFirewall', s.privacyFirewall !== false);
  setVal('settingsFallbackProvider', s.fallbackProvider || '');
  setVal('settingsFallbackModel', s.fallbackModel || '');

  setVal('wizProvider', s.provider || 'gemini');
  populateModelDropdown('wizProvider', 'wizModel', 'wizCustomModel', s.model);

  setVal('settingsThemeSelect', s.theme || state.theme);
  setVal('settingsLangSelect', s.language || state.lang);
  setVal('wizLangSelect', s.language || state.lang);
  setChk('wizTelemetryOptIn', s.telemetryOptIn);
  if (s.onboardingState && typeof s.onboardingState === 'object') {
    state.onboardingState = {
      completed: Boolean(s.onboardingState.completed ?? s.consentCompleted),
      deferred: Boolean(s.onboardingState.deferred),
      pillDismissed: Boolean(s.onboardingState.pillDismissed),
      currentStep: Number(s.onboardingState.currentStep ?? 0),
      steps: {
        ai: s.onboardingState.steps?.ai ?? 'pending',
        github: s.onboardingState.steps?.github ?? 'pending',
        target: s.onboardingState.steps?.target ?? 'pending',
        privacy: s.onboardingState.steps?.privacy ?? 'pending',
        tour: s.onboardingState.steps?.tour ?? 'pending'
      }
    };
  } else {
    state.onboardingState.completed = Boolean(s.consentCompleted);
  }
  setVal('settingsCloseAction', s.closeAction || 'tray');
  setChk('settingsOpenAtLogin', s.openAtLogin);
  setVal('settingsConcurrency', s.concurrency ?? 4);
  setChk('settingsCheckUpdatesStartup', s.checkUpdatesOnStartup !== false);
  setChk('settingsAutoDownload', s.autoDownloadUpdates);
  setChk('settingsMuteNotifications', Boolean(s.muteNotifications));
  setVal('settingsPollSeconds', s.pollSeconds ?? 60);
  setChk('settingsAutoScanPrs', Boolean(s.autoScanOpenPrsOnPoll));
  setChk('settingsIncludeSeoGeo', s.includeSeoGeo !== false);
  setChk('settingsEnableOsv', s.enableOsv !== false);
  setChk('settingsEnableRadar', s.enableRadar !== false);
  setChk('settingsAutofixDefault', s.autofixDefault);
  setChk('settingsTelemetryOptIn', s.telemetryOptIn);
  setChk('toggleAutofix', s.autofixDefault);
  setVal('settingsGitlabUrl', s.gitlabBaseUrl || 'https://gitlab.com');

  const activePacks = new Set(s.compliancePacks || []);
  document.querySelectorAll<HTMLInputElement>('.compliance-pack-chk').forEach((chk) => {
    chk.checked = activePacks.has(chk.value);
  });
  state.starPromptDismissed = Boolean(s.starPromptDismissed || localStorage.getItem('codepulse_star_dismissed'));
  state.consentCompleted = Boolean(s.consentCompleted);

  const vaultEl = document.getElementById('vaultStatus');
  if (vaultEl) {
    vaultEl.textContent = `AI Key: ${s.hasApiKey ? s.maskedKey : 'Not set'} · GitHub: ${s.hasGithubToken ? s.maskedGithubToken : 'Not set'} · Firewall: ${s.privacyFirewall !== false ? 'ON' : 'OFF'}`;
  }
  if (onReload) await onReload();
}

export function populateModelDropdown(providerId: string, selectId: string, customId: string, currentVal?: string): void {
  const providerEl = document.getElementById(providerId) as HTMLSelectElement | null;
  const sel = document.getElementById(selectId) as HTMLSelectElement | null;
  if (!providerEl || !sel) return;
  const models = state.modelCatalog[providerEl.value] || ['gemini-2.5-pro'];
  sel.innerHTML =
    models.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('') +
    '<option value="__custom__">Custom model...</option>';
  const customEl = document.getElementById(customId) as HTMLInputElement | null;
  if (currentVal && models.includes(currentVal)) {
    sel.value = currentVal;
    if (customEl) customEl.classList.add('hidden');
  } else if (currentVal) {
    sel.value = '__custom__';
    if (customEl) {
      customEl.value = currentVal;
      customEl.classList.remove('hidden');
    }
  }
}

export function toggleCustomModel(selectId: string, customId: string): void {
  const sel = document.getElementById(selectId) as HTMLSelectElement | null;
  const c = document.getElementById(customId);
  if (c && sel) c.classList.toggle('hidden', sel.value !== '__custom__');
}

export function getSelectedModelValue(selectId: string, customId: string): string {
  const sel = (document.getElementById(selectId) as HTMLSelectElement | null)?.value || '';
  return sel === '__custom__' ? ((document.getElementById(customId) as HTMLInputElement | null)?.value.trim() || '') : sel;
}

export async function saveGeneralPreferences(btnEl: HTMLElement | null, refreshAllFn: () => Promise<void>): Promise<void> {
  await withButtonLoading(btnEl, async () => {
    const getVal = (id: string, fallback: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? fallback;
    const getChk = (id: string) => Boolean((document.getElementById(id) as HTMLInputElement | null)?.checked);
    const body = {
      theme: getVal('settingsThemeSelect', state.theme),
      language: getVal('settingsLangSelect', state.lang),
      concurrency: Number(getVal('settingsConcurrency', '4')),
      pollSeconds: Number(getVal('settingsPollSeconds', '60')),
      closeAction: getVal('settingsCloseAction', 'tray'),
      openAtLogin: getChk('settingsOpenAtLogin'),
      checkUpdatesOnStartup: getChk('settingsCheckUpdatesStartup'),
      autoDownloadUpdates: getChk('settingsAutoDownload'),
      muteNotifications: getChk('settingsMuteNotifications'),
      includeSeoGeo: getChk('settingsIncludeSeoGeo'),
      enableOsv: getChk('settingsEnableOsv'),
      enableRadar: getChk('settingsEnableRadar'),
      privacyFirewall: getChk('settingsPrivacyFirewall'),
      maxTokensPerJob: Number(getVal('settingsMaxTokensPerJob', '0')),
      fallbackProvider: getVal('settingsFallbackProvider', ''),
      fallbackModel: getVal('settingsFallbackModel', ''),
      autoScanOpenPrsOnPoll: getChk('settingsAutoScanPrs'),
      autofixDefault: getChk('settingsAutofixDefault'),
      telemetryOptIn: getChk('settingsTelemetryOptIn'),
      compliancePacks: Array.from(document.querySelectorAll<HTMLInputElement>('.compliance-pack-chk:checked')).map((el) => el.value)
    };
    const res = await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
    if (res.error) return showToast('err', res.error);
    await Promise.all([refreshAllFn(), loadTelemetryPreview()]);
    showToast('ok', 'Preferences saved cleanly.');
  });
}

export async function loadTelemetryPreview(btnEl?: HTMLElement | null): Promise<void> {
  const run = async () => {
    const res = await api('/api/telemetry/preview').catch(() => ({}));
    const statsEl = document.getElementById('telemetryLocalStats');
    const preEl = document.getElementById('telemetryPayloadPreview');
    const wizPre = document.getElementById('wizTelemetryPreviewBox');
    if (statsEl && res.stats) {
      statsEl.textContent = `Opt-In: ${res.stats.optIn ? 'ENABLED' : 'DISABLED (Default)'} · Scans: ${res.stats.totalScans} · Findings: ${res.stats.totalFindings}`;
    }
    if (preEl && res.samplePayload) {
      preEl.textContent = JSON.stringify(res.samplePayload, null, 2);
    }
    if (wizPre && res.samplePayload) {
      wizPre.textContent = JSON.stringify(res.samplePayload, null, 2);
    }
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
}

export async function testTelemetryConnectionUi(btnEl?: HTMLElement | null): Promise<void> {
  await withButtonLoading(btnEl, async () => {
    const out = document.getElementById('telemetryHealthResult');
    const res = await api<{ ok: boolean; endpoint: string; status: number; latencyMs: number; service?: string; error?: string }>(
      '/api/telemetry/health-check'
    ).catch((err: Error) => ({ ok: false, endpoint: '', status: 0, latencyMs: 0, service: undefined as string | undefined, error: err.message }));
    if (out) {
      out.innerHTML = res.ok
        ? `<span style="color:var(--green)">✓ Connected (${res.status} OK · ${res.latencyMs}ms · ${escapeHtml(res.service || 'codepulse-telemetry')})</span>`
        : `<span style="color:var(--red)">✗ Unreachable (${escapeHtml(res.error || `HTTP ${res.status}`)})</span>`;
    }
    showToast(res.ok ? 'ok' : 'err', res.ok ? `Telemetry endpoint healthy (${res.latencyMs}ms).` : 'Telemetry endpoint unreachable.');
  });
}

export async function loadLegalDoc(docKey: string): Promise<void> {
  const viewer = document.getElementById('legalDocViewer');
  if (!state.legalCache) {
    state.legalCache = await api('/api/legal/docs').catch(() => ({}));
  }
  if (viewer && state.legalCache) viewer.textContent = state.legalCache[docKey] || 'Document unavailable.';
}

export function stopDevicePolling(): void {
  state.devicePollActive = false;
  if (state.devicePollTimer) {
    clearTimeout(state.devicePollTimer);
    state.devicePollTimer = null;
  }
}

export async function pollDeviceOnce(containerId: string, onSuccess: () => Promise<void>): Promise<boolean> {
  if (!state.deviceSession?.sessionId) return true;
  const statusEl = document.getElementById(`${containerId}-status`);
  if (statusEl) statusEl.textContent = 'Checking authorization with GitHub...';

  const p = await api('/api/github/device/poll', {
    method: 'POST',
    body: JSON.stringify({ sessionId: state.deviceSession.sessionId })
  }).catch((err: Error) => ({ status: 'error', error: err.message }));

  if (p.status === 'authorized') {
    stopDevicePolling();
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--green)">Authorized ✓ (${escapeHtml(p.maskedGithubToken || '')})</span>`;
    showToast('ok', 'GitHub authorized! Loading your repositories...');
    await onSuccess();
    return true;
  }

  if (p.status === 'expired' || p.status === 'denied' || p.status === 'error') {
    stopDevicePolling();
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--red)">${escapeHtml(p.error || p.status)}</span>`;
    showToast('err', p.error || `GitHub authorization ${p.status}`);
    return true;
  }

  if (p.status === 'slow_down' && p.interval) {
    state.deviceSession.interval = p.interval;
  }
  if (statusEl) {
    statusEl.textContent = `Waiting for GitHub approval (checking every ${Math.max((state.deviceSession.interval || 5) + 1, 6)}s)...`;
  }
  return false;
}

export async function detectLocalModelsUi(btnEl?: HTMLElement | null): Promise<void> {
  await withButtonLoading(btnEl, async () => {
    const res = await api<{
      ollama: { running: boolean; baseUrl: string; models: string[] };
      lmStudio: { running: boolean; baseUrl: string; models: string[] };
    }>('/api/settings/detect-local-models', { method: 'POST', body: '{}' });
    const box = document.getElementById('localModelsDetectBox');
    if (res.ollama?.running && res.ollama.models.length > 0) {
      state.modelCatalog.ollama = res.ollama.models;
      const provSel = document.getElementById('dialProvider') as HTMLSelectElement | null;
      const baseEl = document.getElementById('dialBaseUrl') as HTMLInputElement | null;
      if (provSel) provSel.value = 'ollama';
      if (baseEl) baseEl.value = res.ollama.baseUrl;
      populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel', res.ollama.models[0]);
      if (box) box.innerHTML = `<span class="pill pill-ok">100% Offline Air-Gapped ✓ · Ollama (${res.ollama.models.length} models)</span>`;
      showToast('ok', `Detected Ollama with ${res.ollama.models.length} local model(s).`);
      return;
    }
    if (res.lmStudio?.running) {
      state.modelCatalog['openai-compatible'] = res.lmStudio.models.length > 0 ? res.lmStudio.models : ['local-model'];
      const provSel = document.getElementById('dialProvider') as HTMLSelectElement | null;
      const baseEl = document.getElementById('dialBaseUrl') as HTMLInputElement | null;
      if (provSel) provSel.value = 'openai-compatible';
      if (baseEl) baseEl.value = res.lmStudio.baseUrl;
      populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel', state.modelCatalog['openai-compatible'][0]);
      if (box) box.innerHTML = `<span class="pill pill-ok">100% Offline Air-Gapped ✓ · LM Studio</span>`;
      showToast('ok', `Detected LM Studio server (${res.lmStudio.models.length} loaded).`);
      return;
    }
    if (box) box.innerHTML = '<span class="muted">No local Ollama (11434) or LM Studio (1234) server running yet.</span>';
    showToast('info', 'No local Ollama or LM Studio detected on 127.0.0.1.');
  });
}

export async function exportWorkspaceBackupUi(btnEl?: HTMLElement | null): Promise<void> {
  await withButtonLoading(btnEl, async () => {
    const data = await api('/api/backup/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `codepulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('ok', 'Exported sanitized workspace & DB backup (secrets excluded).');
  });
}

export async function restoreWorkspaceBackupUi(inputEl?: HTMLInputElement | null, onDone?: () => Promise<void>): Promise<void> {
  const el = inputEl || (document.getElementById('restoreBackupFileInput') as HTMLInputElement | null);
  if (!el) return;
  if (!el.files || el.files.length === 0) {
    el.onchange = () => { void restoreWorkspaceBackupUi(el, onDone); };
    el.click();
    return;
  }
  const file = el.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    const res = await api<{ restoredRepos?: number; restoredSettings?: number; error?: string }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.error) { showToast('err', res.error); return; }
    showToast('ok', `Restored ${res.restoredRepos ?? 0} repo(s) and ${res.restoredSettings ?? 0} setting(s).`);
    if (onDone) await onDone();
  } catch (err) {
    showToast('err', `Invalid backup JSON: ${(err as Error).message}`);
  } finally {
    el.value = '';
  }
}
