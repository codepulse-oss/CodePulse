const { DEFAULT_LOCALE, LOCALE_META, I18N } = globalThis.CODEPULSE_I18N;

const state = {
  lang: localStorage.getItem('codepulse_lang') || DEFAULT_LOCALE || 'en',
  theme: localStorage.getItem('codepulse_theme') || 'obsidian',
  authToken: localStorage.getItem('codepulse_auth_token') || '',
  repos: [],
  selectedRepoId: null,
  jobs: [],
  fullJobCache: {},
  selectedJobId: null,
  findingsViewCleared: false,
  modelCatalog: {},
  githubRepos: [],
  onboardingChecked: false,
  devicePollTimer: null,
  devicePollActive: false,
  deviceSession: null,
  lastUpdateState: null,
  graphData: { nodes: [], edges: [], slices: [] },
  graphZoom: 1,
  graphPanX: 0,
  graphPanY: 0,
  docsCache: null,
  legalCache: null,
  activeDocSection: 'architectureMd',
  wsRefreshTimer: null
};

function t(key, vars = {}) {
  const dict = I18N[state.lang] || I18N.en;
  let str = dict[key] ?? I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return str;
}

// --- Global Toast Stack & Button Spinners ---
let toastSeq = 0;
function showToast(type, message, timeoutMs = 4200) {
  const stack = document.getElementById('toastStack');
  if (!stack) return null;
  const id = `toast-${++toastSeq}`;
  const el = document.createElement('div');
  el.id = id;
  el.className = `toast toast-${type}`;
  const spinner = type === 'loading' ? '<span class="spin"></span>' : '';
  el.innerHTML = `<div class="row-gap">${spinner}<span>${escapeHtml(message)}</span></div><button type="button" class="btn btn-xs btn-ghost" onclick="this.parentElement.remove()">×</button>`;
  stack.appendChild(el);
  if (timeoutMs > 0 && type !== 'loading') {
    setTimeout(() => el.remove(), timeoutMs);
  }
  return id;
}

function updateToast(id, type, message, timeoutMs = 4000) {
  if (!id) return showToast(type, message, timeoutMs);
  const el = document.getElementById(id);
  if (!el) return showToast(type, message, timeoutMs);
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span><button type="button" class="btn btn-xs btn-ghost" onclick="this.parentElement.remove()">×</button>`;
  if (timeoutMs > 0) setTimeout(() => el.remove(), timeoutMs);
}

async function withButtonLoading(btnEl, fn) {
  if (!btnEl || typeof btnEl.disabled !== 'boolean') return fn();
  const prevHtml = btnEl.innerHTML;
  btnEl.disabled = true;
  btnEl.innerHTML = `<span class="spin"></span><span>${escapeHtml(btnEl.textContent || '...')}</span>`;
  try {
    return await fn();
  } finally {
    btnEl.disabled = false;
    btnEl.innerHTML = prevHtml;
  }
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.authToken) {
    headers.Authorization = `Bearer ${state.authToken}`;
  }
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401 && url !== '/api/webhooks/github') {
    const dlg = document.getElementById('authModal');
    if (dlg && !dlg.open) dlg.showModal();
  }
  return res.json();
}

const THEMES_CATALOG = [
  { id: 'obsidian', label: 'Obsidian', colors: ['#0b0d11', '#11141a', '#5e6ad2'] },
  { id: 'slate', label: 'Slate', colors: ['#10151e', '#161d29', '#3b82f6'] },
  { id: 'nord', label: 'Nord Arctic', colors: ['#2e3440', '#3b4252', '#88c0d0'] },
  { id: 'tokyo', label: 'Tokyo Night', colors: ['#1a1b26', '#1f2335', '#7aa2f7'] },
  { id: 'emerald', label: 'Emerald', colors: ['#07130f', '#0b1c16', '#10b981'] },
  { id: 'rose', label: 'Rosé Pine', colors: ['#191724', '#1f1d2e', '#ebbcba'] },
  { id: 'dracula', label: 'Dracula', colors: ['#1e1f29', '#282a36', '#bd93f9'] },
  { id: 'amber', label: 'Solar Amber', colors: ['#16110b', '#1f1810', '#f59e0b'] },
  { id: 'light', label: 'Clean Light', colors: ['#f8f9fb', '#ffffff', '#4f46e5'] },
  { id: 'paper', label: 'Warm Paper', colors: ['#f7f4ec', '#fffdf8', '#b45309'] }
];

function renderThemeSwatchGrid() {
  const wrap = document.getElementById('themeSwatchGrid');
  if (!wrap) return;
  wrap.replaceChildren();
  for (const th of THEMES_CATALOG) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-swatch-card ${state.theme === th.id ? 'active' : ''}`;
    btn.addEventListener('click', () => window.setTheme(th.id));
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

function applyTheme(theme) {
  const validIds = THEMES_CATALOG.map((t) => t.id);
  const valid = validIds.includes(theme) ? theme : 'obsidian';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem('codepulse_theme', valid);
  const sel = document.getElementById('settingsThemeSelect');
  if (sel) sel.value = valid;
  renderThemeSwatchGrid();
}

window.setTheme = async (nextTheme, persist = true) => {
  applyTheme(nextTheme);
  if (persist) {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ theme: state.theme })
    }).catch(() => undefined);
    showToast('ok', `Theme switched to ${state.theme}.`, 2500);
  }
};

function applyLang() {
  if (!I18N[state.lang]) state.lang = 'en';
  const meta = LOCALE_META[state.lang] || LOCALE_META.en;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = meta.dir;

  const headerSel = document.getElementById('headerLangSelect');
  const settingsSel = document.getElementById('settingsLangSelect');
  if (headerSel) headerSel.value = state.lang;
  if (settingsSel) settingsSel.value = state.lang;

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const val = t(key);
    if (val) el.textContent = val;
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    const val = t(key);
    if (val) el.setAttribute('placeholder', val);
  });

  if (state.lastUpdateState) {
    renderUpdateState(state.lastUpdateState);
  }
}

window.setLanguage = async (nextLang, persist = true) => {
  state.lang = I18N[nextLang] ? nextLang : 'en';
  localStorage.setItem('codepulse_lang', state.lang);
  applyLang();
  if (persist) {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ language: state.lang })
    }).catch(() => undefined);
  }
};

window.switchTab = (tabName) => {
  document.querySelectorAll('#mainTabs .tab').forEach((tEl) => {
    tEl.classList.toggle('active', tEl.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach((c) => {
    c.classList.toggle('active', c.id === `tab-${tabName}`);
  });
  if (tabName === 'graph') loadGraph();
  if (tabName === 'mainAudit') { loadPulseAndSlices(); loadRepoGroups(); }
  if (tabName === 'rules') loadMemoryRules();
  if (tabName === 'bridge') renderMcpConfigBox();
};

document.querySelectorAll('#mainTabs .tab').forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById('addRepoBtn')?.addEventListener('click', () => document.getElementById('repoModal').showModal());
document.getElementById('onboardingBtn')?.addEventListener('click', () => openOnboardingWizard(0));

window.openExternalDoc = (ev, url) => {
  if (window.codepulseDesktop?.openExternal) {
    ev.preventDefault();
    window.codepulseDesktop.openExternal(url);
  }
};

document.getElementById('authModalForm').onsubmit = async (e) => {
  e.preventDefault();
  const tok = document.getElementById('authTokenInput').value.trim();
  if (!tok) return;
  state.authToken = tok;
  localStorage.setItem('codepulse_auth_token', tok);
  document.getElementById('authModal').close();
  connectWs();
  await refreshAll();
  showToast('ok', 'Authenticated with access token.');
};

// --- Settings Center Modal ---
window.openSettingsModal = async (paneName = 'general') => {
  showSettingsPane(paneName);
  document.getElementById('settingsModal').showModal();
  await loadSettings();
  if (paneName === 'privacy') await loadTelemetryPreview();
  if (paneName === 'legal') await loadLegalDoc('termsMd');
};

window.showSettingsPane = (paneName) => {
  document.querySelectorAll('#settingsNav .settings-nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.spane === paneName);
  });
  document.querySelectorAll('.settings-pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `spane-${paneName}`);
  });
  if (paneName === 'privacy') loadTelemetryPreview();
  if (paneName === 'legal') loadLegalDoc('termsMd');
};

window.saveGeneralPreferences = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const concurrency = Number(document.getElementById('settingsConcurrency')?.value || 4);
    const pollSeconds = Number(document.getElementById('settingsPollSeconds')?.value ?? 60);
    const body = {
      theme: document.getElementById('settingsThemeSelect')?.value || state.theme,
      language: document.getElementById('settingsLangSelect')?.value || state.lang,
      concurrency,
      pollSeconds,
      closeAction: document.getElementById('settingsCloseAction')?.value || 'tray',
      openAtLogin: Boolean(document.getElementById('settingsOpenAtLogin')?.checked),
      checkUpdatesOnStartup: Boolean(document.getElementById('settingsCheckUpdatesStartup')?.checked),
      autoDownloadUpdates: Boolean(document.getElementById('settingsAutoDownload')?.checked),
      includeSeoGeo: Boolean(document.getElementById('settingsIncludeSeoGeo')?.checked),
      enableOsv: Boolean(document.getElementById('settingsEnableOsv')?.checked),
      enableRadar: Boolean(document.getElementById('settingsEnableRadar')?.checked),
      autoScanOpenPrsOnPoll: Boolean(document.getElementById('settingsAutoScanPrs')?.checked),
      autofixDefault: Boolean(document.getElementById('settingsAutofixDefault')?.checked),
      telemetryOptIn: Boolean(document.getElementById('settingsTelemetryOptIn')?.checked),
      compliancePacks: Array.from(document.querySelectorAll('.compliance-pack-chk:checked')).map((el) => el.value)
    };
    const res = await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
    if (res.error) return showToast('err', res.error);
    await Promise.all([refreshHealth(), loadSettings(), loadTelemetryPreview()]);
    showToast('ok', 'Preferences saved cleanly.');
  });
};

window.checkForUpdatesFromSettings = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const st = await api('/api/app/update-check', { method: 'POST', body: '{}' });
    renderUpdateState(st);
    const box = document.getElementById('settingsUpdateStatus');
    if (box) {
      box.textContent = st.status === 'available'
        ? `Update v${st.latestVersion} available! ${st.releaseNotes || ''}`
        : `Status: ${st.status} (Current v${st.currentVersion || '2.0.0'})`;
    }
    showToast('info', `Update status: ${st.status}`);
  });
};

window.loadTelemetryPreview = async (btnEl) => {
  const run = async () => {
    const res = await api('/api/telemetry/preview').catch(() => ({}));
    const statsEl = document.getElementById('telemetryLocalStats');
    const preEl = document.getElementById('telemetryPayloadPreview');
    if (statsEl && res.stats) {
      statsEl.textContent = `Opt-In: ${res.stats.optIn ? 'ENABLED' : 'DISABLED (Default)'} · Scans: ${res.stats.totalScans} · Findings: ${res.stats.totalFindings}`;
    }
    if (preEl && res.samplePayload) {
      preEl.textContent = JSON.stringify(res.samplePayload, null, 2);
    }
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.loadLegalDoc = async (docKey) => {
  const viewer = document.getElementById('legalDocViewer');
  if (!state.legalCache) {
    state.legalCache = await api('/api/legal/docs').catch(() => ({}));
  }
  if (viewer) viewer.textContent = state.legalCache[docKey] || 'Document unavailable.';
};

// --- Command Palette (Ctrl+K / Cmd+K & Ctrl+,) ---
window.openCommandPalette = () => {
  document.getElementById('cmdPaletteModal').showModal();
  const inp = document.getElementById('cmdPaletteInput');
  inp.value = '';
  inp.focus();
  renderCommandPaletteResults();
};

window.renderCommandPaletteResults = () => {
  const q = (document.getElementById('cmdPaletteInput').value || '').toLowerCase();
  const commands = [
    { label: 'Run Full Spectrum Audit (All Engines)', hint: 'AST + SAST + Extended + OSV + Radar + SEO/GEO + Debate', run: () => runAction('directory', 'comprehensive') },
    { label: 'Run Local Debate Review', hint: 'Scan local_uncommitted', run: () => runAction('local_uncommitted', 'debate') },
    { label: 'Run SEO & GEO AI Search Audit', hint: 'Mode: seo-geo', run: () => runAction('directory', 'seo-geo') },
    { label: 'Run Adversarial Security Scan', hint: 'Scan security & races', run: () => runAction('branch_diff', 'adversarial') },
    { label: 'Scan Main Branch (Full Audit)', hint: 'main_full + Pulse', run: () => runAction('main_full', 'comprehensive') },
    { label: 'Generate Living Architecture Docs', hint: 'ARCHITECTURE.md + Mermaid', run: () => generateDocsAction() },
    { label: 'Open Preferences / Settings', hint: 'Ctrl+, · Language, Themes, AI, Desktop, Telemetry', run: () => openSettingsModal('general') },
    { label: 'Re-run Guided Onboarding', hint: 'Step-by-step AI, GitHub & Repo wizard', run: () => openOnboardingWizard(0) },
    { label: 'Language: English', hint: 'Switch UI to English (LTR)', run: () => setLanguage('en') },
    { label: 'Language: العربية (Arabic · Cairo)', hint: 'Switch UI to Arabic (RTL)', run: () => setLanguage('ar') },
    { label: 'Language: Español', hint: 'Switch UI to Spanish (LTR)', run: () => setLanguage('es') },
    { label: 'Language: Français', hint: 'Switch UI to French (LTR)', run: () => setLanguage('fr') },
    ...THEMES_CATALOG.map((th) => ({
      label: `Theme: ${th.label}`,
      hint: `Switch visual palette (${th.id})`,
      run: () => setTheme(th.id)
    })),
    { label: 'Open Blast Radius Graph', hint: 'Tab: Graph', run: () => switchTab('graph') },
    { label: 'Open Main Audit & Pulse Score', hint: 'Tab: Main Audit', run: () => switchTab('mainAudit') },
    { label: 'Open Agent Bridge (/mcp)', hint: 'Tab: Bridge', run: () => switchTab('bridge') },
    { label: 'Export Smart Context Pack (.md)', hint: 'AST-condensed prompt', run: () => exportContextPack('markdown') },
    ...state.repos.map((r) => ({ label: `Select Repo: ${r.name}`, hint: r.localPath || `${r.githubOwner}/${r.githubRepo}`, run: () => selectRepo(r.id) })),
    ...state.jobs.slice(0, 6).map((j) => ({ label: `Inspect Job: ${j.repoName || j.target}${j.prNumber ? ` · PR #${j.prNumber}` : ''} · ${j.mode}`, hint: `${j.status} · ${j.verdict || ''}`, run: () => { switchTab('findings'); selectJob(j.id); } }))
  ].filter((c) => !q || c.label.toLowerCase().includes(q) || (c.hint || '').toLowerCase().includes(q));

  window.__paletteActions = commands;
  document.getElementById('cmdPaletteResults').innerHTML = commands.slice(0, 12).map((c, idx) => `
    <div class="list-item" onclick="execPaletteAction(${idx})">
      <div class="finding-top">
        <strong>${escapeHtml(c.label)}</strong>
        <span class="muted mono">${escapeHtml(c.hint || '')}</span>
      </div>
    </div>`).join('');
};

window.execPaletteAction = (idx) => {
  const act = (window.__paletteActions || [])[idx];
  document.getElementById('cmdPaletteModal').close();
  if (act?.run) act.run();
};

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCommandPalette();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault();
    openSettingsModal('general');
  }
});

// --- Auto-Updater Version Pill & Banner ---
function renderUpdateState(u) {
  if (!u) return;
  state.lastUpdateState = u;
  const pill = document.getElementById('versionPill');
  const banner = document.getElementById('updateBanner');
  const bannerText = document.getElementById('updateBannerText');
  const bannerActions = document.getElementById('updateBannerActions');

  const ver = u.currentVersion || '2.0.0';
  if (u.status === 'checking') {
    pill.textContent = `v${ver} ⟳`;
    pill.className = 'pill pill-accent clickable';
  } else if (u.status === 'available') {
    pill.textContent = `Update v${u.latestVersion} Available`;
    pill.className = 'pill pill-warn clickable';
    banner.classList.remove('hidden');
    bannerText.textContent = t('updAvailableText', { version: u.latestVersion || '' });
    const dlBtn = u.manualDownloadOnly
      ? `<a class="btn btn-sm btn-primary" href="${escapeHtml(u.releaseUrl || 'https://github.com/ymorningstar/CodePulse/releases/latest')}" target="_blank" rel="noreferrer">${escapeHtml(t('updBtnDownloadDmg'))}</a>`
      : `<button class="btn btn-sm btn-primary" onclick="downloadAppUpdate()">${escapeHtml(t('updBtnDownload'))}</button>`;
    bannerActions.innerHTML = `
      ${dlBtn}
      <button class="btn btn-sm btn-ghost" onclick="document.getElementById('updateBanner').classList.add('hidden')">${escapeHtml(t('updBtnSkip'))}</button>`;
  } else if (u.status === 'downloading') {
    const pct = u.downloadPercent ?? 0;
    pill.textContent = `Downloading ${pct}%`;
    pill.className = 'pill pill-accent clickable';
    banner.classList.remove('hidden');
    bannerText.textContent = t('updDownloadingText', { version: u.latestVersion || '', percent: pct });
    bannerActions.innerHTML = '';
  } else if (u.status === 'downloaded') {
    pill.textContent = `Restart for v${u.latestVersion}`;
    pill.className = 'pill pill-warn clickable';
    banner.classList.remove('hidden');
    bannerText.textContent = t('updDownloadedText', { version: u.latestVersion || '' });
    bannerActions.innerHTML = `
      <button class="btn btn-sm btn-primary" onclick="installAppUpdate()">${escapeHtml(t('updBtnInstall'))}</button>
      <button class="btn btn-sm btn-ghost" onclick="document.getElementById('updateBanner').classList.add('hidden')">${escapeHtml(t('updBtnOnQuit'))}</button>`;
  } else {
    pill.textContent = `v${ver} ✓`;
    pill.className = 'pill pill-ok clickable';
    banner.classList.add('hidden');
  }
}

document.getElementById('versionPill').onclick = async () => {
  const st = await api('/api/app/update-check', { method: 'POST', body: '{}' });
  renderUpdateState(st);
  showToast('info', st.status === 'available' ? `Update v${st.latestVersion} available!` : `CodePulse v${st.currentVersion || '2.0.0'} is up to date.`);
};

window.downloadAppUpdate = async () => {
  const st = await api('/api/app/update-download', { method: 'POST', body: '{}' });
  renderUpdateState(st);
};

window.installAppUpdate = async () => {
  await api('/api/app/update-install', { method: 'POST', body: '{}' });
};

if (window.codepulseDesktop?.onUpdateStatus) {
  window.codepulseDesktop.onUpdateStatus((st) => renderUpdateState(st));
}

// --- Curated AI Models & Key Vault ---
async function loadModelCatalog() {
  const res = await api('/api/settings/models');
  state.modelCatalog = res.models || {};
  populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel');
  populateModelDropdown('wizProvider', 'wizModel', 'wizCustomModel');
}

window.populateModelDropdown = (providerId, selectId, customId, currentVal) => {
  const providerEl = document.getElementById(providerId);
  const sel = document.getElementById(selectId);
  if (!providerEl || !sel) return;
  const models = state.modelCatalog[providerEl.value] || ['gemini-2.5-pro'];
  sel.innerHTML = models.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('') + '<option value="__custom__">Custom model...</option>';
  const customEl = document.getElementById(customId);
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
};

window.toggleCustomModel = (selectId, customId) => {
  const sel = document.getElementById(selectId);
  const c = document.getElementById(customId);
  if (c) c.classList.toggle('hidden', sel.value !== '__custom__');
};

function getSelectedModelValue(selectId, customId) {
  const sel = document.getElementById(selectId).value;
  return sel === '__custom__' ? document.getElementById(customId).value.trim() : sel;
}

window.saveAndTestAi = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const provider = document.getElementById('dialProvider').value;
    const model = getSelectedModelValue('dialModel', 'dialCustomModel');
    const baseUrl = document.getElementById('dialBaseUrl')?.value.trim() || '';
    const apiKey = document.getElementById('dialApiKey').value.trim() || undefined;
    const budget = Number(document.getElementById('dialBudgetWarn')?.value || 2);

    const badge = document.getElementById('aiTestBadge');
    if (badge) {
      badge.textContent = 'Testing...';
      badge.className = 'pill pill-accent';
    }

    await api('/api/settings/secrets', {
      method: 'POST',
      body: JSON.stringify({ provider, model, baseUrl, apiKey })
    });
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ tokenBudgetWarnUsd: budget })
    });
    document.getElementById('dialApiKey').value = '';

    const testRes = await api('/api/settings/test-ai', {
      method: 'POST',
      body: JSON.stringify({ provider, model, baseUrl })
    });
    if (testRes.ok) {
      if (badge) {
        badge.textContent = `Connected ✓ (${testRes.latencyMs}ms)`;
        badge.className = 'pill pill-ok';
      }
      showToast('ok', `Connected to ${provider}/${model} (${testRes.latencyMs}ms).`);
    } else {
      if (badge) {
        badge.textContent = 'Error';
        badge.className = 'pill pill-danger';
      }
      showToast('err', testRes.error || 'AI connection test failed');
    }
    await Promise.all([refreshHealth(), loadSettings()]);
  });
};

// --- GitHub Device Flow (Sequential setTimeout Polling — Never Stuck!) ---
window.openGithubConnectModal = () => {
  document.getElementById('githubConnectModal').showModal();
};

window.showGhTab = (tabName, btn) => {
  btn.parentElement.querySelectorAll('.tab').forEach((tEl) => tEl.classList.remove('active'));
  btn.classList.add('active');
  ['device', 'pat', 'cli', 'app'].forEach((name) => {
    document.getElementById(`ghTab-${name}`).classList.toggle('hidden', name !== tabName);
  });
};

function stopDevicePolling() {
  state.devicePollActive = false;
  if (state.devicePollTimer) {
    clearTimeout(state.devicePollTimer);
    state.devicePollTimer = null;
  }
}

async function pollDeviceOnce(containerId) {
  if (!state.deviceSession?.sessionId) return true;
  const statusEl = document.getElementById(`${containerId}-status`);
  if (statusEl) statusEl.textContent = 'Checking authorization with GitHub...';

  const p = await api('/api/github/device/poll', {
    method: 'POST',
    body: JSON.stringify({ sessionId: state.deviceSession.sessionId })
  }).catch((err) => ({ status: 'error', error: err.message }));

  if (p.status === 'authorized') {
    stopDevicePolling();
    if (statusEl) {
      statusEl.innerHTML = `<span style="color:var(--green)">Authorized ✓ (${escapeHtml(p.maskedGithubToken || '')})</span>`;
    }
    showToast('ok', 'GitHub authorized! Loading your repositories...');
    await Promise.all([refreshHealth(), loadSettings(), loadGithubRepos()]);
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

window.checkDeviceAuthorizationNow = async (containerId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    await pollDeviceOnce(containerId);
  });
};

window.startDeviceFlow = async (containerId, btnEl) => {
  stopDevicePolling();
  const run = async () => {
    const box = document.getElementById(containerId);
    box.classList.remove('hidden');
    box.innerHTML = '<div class="muted">Requesting GitHub Device Code...</div>';

    const res = await api('/api/github/device/start', { method: 'POST', body: '{}' });
    if (res.error) {
      box.innerHTML = `<div style="color:var(--red)">${escapeHtml(res.error)}</div>`;
      return showToast('err', res.error);
    }

    state.deviceSession = { sessionId: res.sessionId, interval: res.interval || 5 };
    box.innerHTML = `
      <div>Enter this code on GitHub:</div>
      <div class="device-code-big">${escapeHtml(res.userCode)}</div>
      <div class="row-gap">
        <button type="button" class="btn btn-sm btn-secondary" onclick="copyText('${escapeHtml(res.userCode)}', 'Device code copied')">Copy Code</button>
        <a class="btn btn-sm btn-primary" href="${escapeHtml(res.verificationUri)}" target="_blank" rel="noreferrer">Open GitHub Device Page</a>
        <button type="button" class="btn btn-sm btn-secondary" onclick="checkDeviceAuthorizationNow('${containerId}', this)">I Authorized — Check Now</button>
      </div>
      <div id="${containerId}-status" class="muted" style="margin-top:8px">Waiting for authorization...</div>`;

    if (window.codepulseDesktop?.openExternal) {
      window.codepulseDesktop.openExternal(res.verificationUri);
    } else {
      window.open(res.verificationUri, '_blank', 'noopener');
    }

    state.devicePollActive = true;
    const loop = async () => {
      if (!state.devicePollActive) return;
      const delayMs = Math.max((state.deviceSession?.interval || 5) + 1, 6) * 1000;
      state.devicePollTimer = setTimeout(async () => {
        if (!state.devicePollActive) return;
        const done = await pollDeviceOnce(containerId);
        if (!done && state.devicePollActive) loop();
      }, delayMs);
    };
    loop();
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.savePatFromInput = async (inputId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const token = document.getElementById(inputId).value.trim();
    if (!token) return showToast('err', 'Paste a GitHub PAT first.');
    await api('/api/settings/secrets', { method: 'POST', body: JSON.stringify({ githubToken: token }) });
    document.getElementById(inputId).value = '';
    showToast('ok', 'GitHub token saved securely locally.');
    await Promise.all([refreshHealth(), loadSettings(), loadGithubRepos()]);
  });
};

window.openOnboardingWizard = (stepIdx = 0) => {
  showWizardStep(stepIdx);
  document.getElementById('onboardingModal').showModal();
  if (stepIdx === 2) loadGithubRepos();
};

window.showWizardStep = (idx) => {
  [0, 1, 2, 3].forEach((i) => {
    document.getElementById(`wizTab${i}`)?.classList.toggle('active', i === idx);
    document.getElementById(`wizStep${i}`)?.classList.toggle('hidden', i !== idx);
  });
};

window.wizardSaveAndTestAi = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const provider = document.getElementById('wizProvider').value;
    const model = getSelectedModelValue('wizModel', 'wizCustomModel');
    const apiKey = document.getElementById('wizApiKey').value.trim() || undefined;
    const statusEl = document.getElementById('wizAiStatus');
    statusEl.textContent = 'Saving & testing connection...';

    await api('/api/settings/secrets', {
      method: 'POST',
      body: JSON.stringify({ provider, model, apiKey })
    });
    const testRes = await api('/api/settings/test-ai', {
      method: 'POST',
      body: JSON.stringify({ provider, model })
    });
    if (testRes.ok) {
      statusEl.innerHTML = `<span style="color:var(--green)">Connected ✓ (${testRes.latencyMs}ms)</span>`;
      showToast('ok', `AI Connected (${testRes.latencyMs}ms).`);
      await Promise.all([refreshHealth(), loadSettings()]);
      showWizardStep(1);
    } else {
      statusEl.innerHTML = `<span style="color:var(--red)">${escapeHtml(testRes.error || 'Failed')}</span>`;
      showToast('err', testRes.error || 'AI connection failed');
    }
  });
};

window.finishOnboardingConsent = async (btnEl) => {
  if (!document.getElementById('wizAcceptTerms')?.checked) {
    return showToast('err', 'Please accept Terms of Service & Privacy Policy to continue.');
  }
  await withButtonLoading(btnEl, async () => {
    const optIn = Boolean(document.getElementById('wizTelemetryOptIn')?.checked);
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ telemetryOptIn: optIn, consentCompleted: true })
    });
    document.getElementById('onboardingModal').close();
    showToast('ok', 'CodePulse setup complete!');
    await loadSettings();
  });
};

window.loadGithubRepos = async (btnEl) => {
  const run = async () => {
    const box = document.getElementById('wizRepoResults');
    box.innerHTML = '<div class="muted">Loading accessible public & private repos...</div>';
    const res = await api('/api/github/repos');
    if (res.error) {
      box.innerHTML = `<div class="muted">${escapeHtml(res.error)}</div>`;
      return;
    }
    state.githubRepos = res.repos || [];
    if (state.githubRepos.length === 0) {
      box.innerHTML = `
        <div class="card">
          <div class="muted" style="margin-bottom:8px">No repositories accessible to CodePulsebot yet. Grant repo access or open a local folder:</div>
          <div class="row-gap">
            <a class="btn btn-sm btn-primary" href="https://github.com/apps/codepulsebot/installations/new" target="_blank" rel="noreferrer">Install CodePulsebot on Your Repos</a>
            <button type="button" class="btn btn-sm btn-secondary" onclick="loadGithubRepos(this)">Refresh Repos</button>
          </div>
        </div>`;
      return;
    }
    filterGithubRepos();
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.filterGithubRepos = () => {
  const q = (document.getElementById('wizRepoSearch').value || '').toLowerCase();
  const box = document.getElementById('wizRepoResults');
  const filtered = state.githubRepos.filter((r) => r.fullName.toLowerCase().includes(q));
  box.innerHTML = filtered.length === 0
    ? '<div class="muted">No matching repositories found.</div>'
    : filtered.slice(0, 40).map((r) => `
      <div class="list-item" onclick="connectGithubRepo('${escapeHtml(r.owner)}','${escapeHtml(r.name)}','${escapeHtml(r.defaultBranch)}')">
        <div class="finding-top">
          <strong>${escapeHtml(r.fullName)}</strong>
          <span class="pill pill-muted">${r.private ? 'Private' : 'Public'}</span>
        </div>
        <div class="muted">${escapeHtml(r.description || r.defaultBranch)}</div>
      </div>`).join('');
};

window.connectGithubRepo = async (owner, name, defaultBranch) => {
  const res = await api('/api/repos', {
    method: 'POST',
    body: JSON.stringify({ name: `${owner}/${name}`, githubOwner: owner, githubRepo: name, defaultBranch })
  });
  if (res.repo) {
    state.selectedRepoId = res.repo.id;
    showToast('ok', `Connected ${owner}/${name}`);
    showWizardStep(3);
    await refreshAll();
  }
};

window.pickNativeFolderAndConnect = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const folder = window.codepulseDesktop?.pickLocalFolder
      ? await window.codepulseDesktop.pickLocalFolder()
      : (await api('/api/desktop/pick-folder', { method: 'POST', body: '{}' })).folder;
    if (!folder) return;
    const res = await api('/api/repos', { method: 'POST', body: JSON.stringify({ localPath: folder }) });
    if (res.repo) {
      state.selectedRepoId = res.repo.id;
      showToast('ok', `Connected ${res.repo.name}`);
      showWizardStep(3);
      await refreshAll();
    }
  });
};

window.browseLocalPathIntoModal = async () => {
  const folder = window.codepulseDesktop?.pickLocalFolder
    ? await window.codepulseDesktop.pickLocalFolder()
    : (await api('/api/desktop/pick-folder', { method: 'POST', body: '{}' })).folder;
  if (folder) document.getElementById('modalLocalPath').value = folder;
};

// --- Launcher & Pre-Flight Cost Estimator ---
window.onLaunchTargetChange = () => {
  const tgt = document.getElementById('launchTarget').value;
  document.getElementById('launchPrWrap').classList.toggle('hidden', tgt !== 'pr');
  document.getElementById('launchDirWrap').classList.toggle('hidden', tgt !== 'directory');
  refreshPreFlightEstimate();
};

window.refreshPreFlightEstimate = async (btnEl) => {
  const run = async () => {
    const el = document.getElementById('estimateSummary');
    if (!state.selectedRepoId) {
      el.textContent = t('estimatePending');
      return;
    }
    const target = document.getElementById('launchTarget').value;
    if (target === 'docs') {
      el.textContent = 'Docs generator uses local AST graph + optional BYOK AI synthesis.';
      return;
    }
    const mode = document.getElementById('launchMode').value;
    if (mode === 'fast') {
      el.textContent = 'Fast Mode (Deterministic SAST + OSV CVE): 0 AI tokens · $0.0000';
      return;
    }
    if (mode === 'comprehensive') {
      el.textContent = 'Full Spectrum Audit: AST + Extended Detectors + OSV CVEs + Radar + SEO/GEO + Adversarial Debate.';
      return;
    }
    if (mode === 'seo-geo') {
      el.textContent = 'SEO & GEO Audit: Technical SEO + llms.txt + JSON-LD + AI crawler checks (~0–1K tokens).';
      return;
    }
    const res = await api('/api/jobs/estimate', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, target })
    }).catch(() => ({}));
    if (res.estimate) {
      const e = res.estimate;
      el.textContent = `Est (${e.model}): ${e.fileCount} files · ~${e.astSlicedTokens.toLocaleString()} AST tokens (${e.tokenSavingsPercent}% saved vs ${e.rawTokens.toLocaleString()} raw) · ~$${e.estimatedCostUsd.toFixed(4)}`;
    }
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.refreshOpenPrs = async (btnEl) => {
  const run = async () => {
    const sel = document.getElementById('launchPrSelect');
    const repo = state.repos.find((r) => r.id === state.selectedRepoId);
    if (!repo?.githubOwner || !repo?.githubRepo) {
      sel.innerHTML = '<option value="">Local-only repo (no GitHub remote)</option>';
      return;
    }
    sel.innerHTML = '<option value="">Loading open PRs...</option>';
    const res = await api(`/api/github/repos/${encodeURIComponent(repo.githubOwner)}/${encodeURIComponent(repo.githubRepo)}/pulls`);
    if (res.error || !res.pulls?.length) {
      sel.innerHTML = `<option value="">${escapeHtml(res.error || 'No open Pull Requests')}</option>`;
      return;
    }
    sel.innerHTML = res.pulls.map((p) =>
      `<option value="${p.number}" data-base="${escapeHtml(p.baseRef)}" data-head="${escapeHtml(p.headRef)}">#${p.number} ${escapeHtml(p.title)} (${escapeHtml(p.author)})</option>`
    ).join('');
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.launchConfiguredScan = async (btnEl) => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  const target = document.getElementById('launchTarget').value;
  if (target === 'docs') return generateDocsAction(btnEl);

  await withButtonLoading(btnEl, async () => {
    const mode = document.getElementById('launchMode').value;
    const prSel = document.getElementById('launchPrSelect');
    const selectedOpt = prSel.options[prSel.selectedIndex];
    const prNumber = target === 'pr' && prSel.value ? Number(prSel.value) : undefined;
    if (target === 'pr' && !prNumber) {
      showToast('err', 'Select an open Pull Request first (or switch target to Main / Local).');
      return;
    }

    state.findingsViewCleared = false;
    const res = await api('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        repoId: state.selectedRepoId,
        target,
        mode,
        prNumber,
        baseRef: selectedOpt?.dataset?.base,
        headRef: selectedOpt?.dataset?.head,
        directoryPath: target === 'directory' ? document.getElementById('launchDirInput').value.trim() : undefined,
        postToGithub: document.getElementById('launchPostGh').checked,
        saveMarkdownOnce: document.getElementById('launchSaveMd').checked
      })
    });
    if (res.error) return showToast('err', res.error);
    if (res.job) {
      state.selectedJobId = res.job.id;
      showToast('ok', `Queued ${mode} scan (${target}).`);
      await refreshJobs();
    }
  });
};

document.getElementById('repoModalForm').onsubmit = async (e) => {
  e.preventDefault();
  const res = await api('/api/repos', {
    method: 'POST',
    body: JSON.stringify({
      localPath: document.getElementById('modalLocalPath').value.trim() || undefined,
      githubOwner: document.getElementById('modalGhOwner').value.trim() || undefined,
      githubRepo: document.getElementById('modalGhRepo').value.trim() || undefined,
      autofixEnabled: document.getElementById('modalAutofix').checked
    })
  });
  if (res.error) return showToast('err', res.error);
  if (res.repo) {
    state.selectedRepoId = res.repo.id;
    document.getElementById('repoModal').close();
    showToast('ok', `Connected repository ${res.repo.name}`);
    await refreshAll();
  }
};

async function refreshHealth() {
  const h = await api('/api/health');
  const aiEl = document.getElementById('aiStatusPill');
  if (aiEl) {
    aiEl.innerHTML = `<span class="status-dot ${h.aiConfigured ? 'ok' : 'warn'}"></span><span>AI: ${escapeHtml(h.aiProvider)}/${escapeHtml(h.aiModel)} ${h.aiConfigured ? 'Ready' : '(Setup)'}</span>`;
    aiEl.onclick = () => openSettingsModal('ai');
  }

  const ghEl = document.getElementById('ghStatusPill');
  if (ghEl) {
    ghEl.innerHTML = `<span class="status-dot ${h.githubConnected ? 'ok' : ''}"></span><span>${h.githubConnected ? 'GitHub Connected' : 'GitHub: Connect'}</span>`;
  }

  const qPill = document.getElementById('queuePill');
  if (qPill) qPill.textContent = `Queue: ${h.activeJobs}/${h.concurrency}`;
  const qCounter = document.getElementById('queueCounter');
  if (qCounter) qCounter.textContent = `${h.activeJobs}/${h.concurrency}`;

  if (!state.onboardingChecked) {
    state.onboardingChecked = true;
    const s = await api('/api/settings').catch(() => ({}));
    if (!h.aiConfigured || h.reposCount === 0 || !s.consentCompleted) {
      openOnboardingWizard(!h.aiConfigured ? 0 : !h.githubConnected ? 1 : h.reposCount === 0 ? 2 : 3);
    }
  }
}

async function refreshRepos() {
  const { repos } = await api('/api/repos');
  state.repos = repos || [];
  if ((!state.selectedRepoId || !state.repos.some((r) => r.id === state.selectedRepoId)) && state.repos.length > 0) {
    state.selectedRepoId = state.repos[0].id;
  }
  const el = document.getElementById('repoList');
  el.innerHTML = state.repos.length === 0
    ? `<div class="muted">${escapeHtml(t('noRepos'))}</div>`
    : state.repos.map((r) => `
      <div class="list-item ${r.id === state.selectedRepoId ? 'active' : ''}" onclick="selectRepo('${r.id}')">
        <div class="finding-top">
          <strong>${escapeHtml(r.name)}</strong>
          <button type="button" class="btn btn-xs btn-ghost" title="Remove repo" onclick="event.stopPropagation(); removeRepo('${r.id}')">×</button>
        </div>
        <div class="muted mono">${escapeHtml(r.localPath || `${r.githubOwner}/${r.githubRepo}`)}</div>
      </div>`).join('');
  await Promise.all([refreshOpenPrs(), refreshPreFlightEstimate(), loadPulseAndSlices()]);
}

window.removeRepo = async (repoId) => {
  await api(`/api/repos/${repoId}`, { method: 'DELETE' });
  if (state.selectedRepoId === repoId) state.selectedRepoId = null;
  showToast('info', 'Repository removed.');
  await refreshRepos();
};

window.selectRepo = async (id) => {
  state.selectedRepoId = id;
  await Promise.all([refreshRepos(), loadOutputRule(), loadMemoryRules()]);
};

async function refreshJobs() {
  const data = await api('/api/jobs');
  state.jobs = data.jobs || [];
  if (!state.selectedJobId && state.jobs.length > 0 && !state.findingsViewCleared) {
    state.selectedJobId = state.jobs[0].id;
  }
  const el = document.getElementById('jobList');
  el.innerHTML = state.jobs.slice(0, 14).map((j) => {
    const canCancel = j.status === 'queued' || j.status === 'running';
    const canRetry = j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled';
    const repoObj = state.repos.find((r) => r.id === j.repoId);
    const repoLabel = j.repoName || repoObj?.name || 'workspace';
    const prLabel = j.prNumber ? ` · PR #${j.prNumber}` : '';
    const statusCls = j.status === 'completed' ? (j.mergeGatePassed ? 'pill-ok' : 'pill-danger') : j.status === 'cancelled' || j.status === 'failed' ? 'pill-muted' : 'pill-accent';
    return `
      <div class="list-item ${j.id === state.selectedJobId ? 'active' : ''}" onclick="selectJob('${j.id}')">
        <div class="finding-top">
          <strong>${escapeHtml(repoLabel)}${escapeHtml(prLabel)} · ${escapeHtml(j.mode)}</strong>
          <span class="pill ${statusCls}">${j.status}</span>
        </div>
        <div class="muted">${escapeHtml(j.target)} · ${escapeHtml(j.currentStep || '')} (${j.progress}%)</div>
        <div class="progress-bar"><div class="progress-fill" style="width:${j.progress}%"></div></div>
        <div class="finding-actions" onclick="event.stopPropagation()">
          ${canCancel ? `<button class="btn btn-xs btn-danger" onclick="cancelJob('${j.id}', this)">Cancel</button>` : ''}
          ${canRetry ? `<button class="btn btn-xs btn-ghost" onclick="retryJob('${j.id}', this)">Retry</button>` : ''}
        </div>
      </div>`;
  }).join('');
  await renderSelectedJob();
}

window.clearCompletedJobs = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/jobs/history', { method: 'DELETE' });
    state.fullJobCache = {};
    showToast('info', `Cleared ${res.cleared || 0} completed job(s).`);
    await refreshJobs();
  });
};

window.clearSelectedFindingsView = () => {
  state.findingsViewCleared = true;
  state.selectedJobId = null;
  renderSelectedJob();
  showToast('info', 'Findings view cleared. Select any job or start a new scan.');
};

window.selectJob = async (id) => {
  state.findingsViewCleared = false;
  state.selectedJobId = id;
  await refreshJobs();
};

window.cancelJob = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    await api(`/api/jobs/${jobId}/cancel`, { method: 'POST', body: '{}' });
    showToast('info', `Cancelled job ${jobId.slice(0, 8)}.`);
    await refreshJobs();
  });
};

window.retryJob = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    state.findingsViewCleared = false;
    const res = await api(`/api/jobs/${jobId}/retry`, { method: 'POST', body: '{}' });
    if (res.job) state.selectedJobId = res.job.id;
    showToast('ok', 'Re-queued scan job.');
    await refreshJobs();
  });
};

function renderPatchLines(patchText, mode) {
  const lines = String(patchText || '').split(/\r?\n/);
  if (mode === 'split') {
    const left = [];
    const right = [];
    lines.forEach((l, i) => {
      if (l.startsWith('-')) left.push(`<div class="diff-row diff-line-del"><span class="diff-ln">${i + 1}</span><span>${escapeHtml(l)}</span></div>`);
      else if (l.startsWith('+')) right.push(`<div class="diff-row diff-line-add"><span class="diff-ln">${i + 1}</span><span>${escapeHtml(l)}</span></div>`);
      else {
        const row = `<div class="diff-row"><span class="diff-ln">${i + 1}</span><span>${escapeHtml(l)}</span></div>`;
        left.push(row);
        right.push(row);
      }
    });
    return `<div class="diff-panel diff-split-grid"><div class="diff-col">${left.join('')}</div><div class="diff-col">${right.join('')}</div></div>`;
  }
  return `<div class="diff-panel">${lines.map((l, i) => {
    const cls = l.startsWith('+') ? 'diff-line-add' : l.startsWith('-') ? 'diff-line-del' : '';
    return `<div class="diff-row ${cls}"><span class="diff-ln">${i + 1}</span><span>${escapeHtml(l)}</span></div>`;
  }).join('')}</div>`;
}

function getFindingDomainKey(f) {
  const rid = String(f.rule_id || '');
  if (rid.startsWith('OSV-') || rid.includes('CVE-')) return 'cves';
  if (f.category === 'security' || f.category === 'auth') return 'security-auth';
  if (f.category === 'migration-drift' || f.category === 'architecture') return 'drift';
  if (f.category === 'performance' || f.category === 'concurrency') return 'perf';
  if (f.category === 'reliability' || f.category === 'logic' || f.category === 'finance' || f.category === 'null-safety') return 'reliability';
  if (f.category === 'accessibility') return 'a11y';
  if (f.category === 'env-config' || f.category === 'iac-docker') return 'env-ci';
  if (f.category === 'seo' || f.category === 'geo') return 'seo-geo';
  return 'quality';
}

function getCategoryMeta(groupKey) {
  const map = {
    'security-auth': { tag: 'SEC', label: 'Security & Auth' },
    cves: { tag: 'CVE', label: 'Dependency CVEs' },
    drift: { tag: 'API', label: 'Cross-Layer Drift' },
    perf: { tag: 'PERF', label: 'Performance & N+1' },
    reliability: { tag: 'REL', label: 'Reliability & Logic' },
    a11y: { tag: 'A11Y', label: 'Accessibility' },
    'env-ci': { tag: 'ENV', label: 'Environment & CI' },
    'seo-geo': { tag: 'GEO', label: 'SEO & GEO' },
    quality: { tag: 'QUAL', label: 'Dead Code & Quality' }
  };
  return map[groupKey] || { tag: 'ITEM', label: String(groupKey).toUpperCase() };
}

window.setAllFindingsExpanded = (expand) => {
  document.querySelectorAll('#findingsList details').forEach((d) => {
    d.open = expand;
  });
};

async function renderSelectedJob() {
  const summaryJob = state.jobs.find((j) => j.id === state.selectedJobId);
  const banner = document.getElementById('jobHeaderBanner');
  const list = document.getElementById('findingsList');
  const countLabel = document.getElementById('findingsCountLabel');

  if (!summaryJob || state.findingsViewCleared) {
    banner.textContent = t('emptyFindingsBanner');
    list.innerHTML = '';
    if (countLabel) countLabel.textContent = '';
    return;
  }

  let job = summaryJob;
  if (summaryJob.status === 'completed' && !summaryJob.resultJson) {
    if (!state.fullJobCache[summaryJob.id]) {
      const fullRes = await api(`/api/jobs/${summaryJob.id}`).catch(() => ({}));
      if (fullRes.job) state.fullJobCache[summaryJob.id] = fullRes.job;
    }
    job = state.fullJobCache[summaryJob.id] || summaryJob;
  }

  if (!job.resultJson) {
    banner.textContent = `Job ${job.id}: ${job.status} (${job.currentStep || ''})`;
    list.innerHTML = '';
    if (countLabel) countLabel.textContent = '';
    return;
  }

  const out = job.resultJson;
  const groupBy = document.getElementById('findingsGroupBy')?.value || 'category';
  const sevFilter = document.getElementById('findingsSeverityFilter')?.value || 'all';
  const diffMode = document.getElementById('diffViewMode')?.value || 'unified';
  const visible = out.findings.filter((f) =>
    sevFilter === 'blockers' ? (f.severity === 'critical' || f.severity === 'high') : true
  );
  if (countLabel) countLabel.textContent = `${visible.length} / ${out.findings.length} shown`;

  const seoGeoHtml = (out.seoScore !== undefined || out.geoScore !== undefined)
    ? `<span class="pill pill-accent">SEO: ${out.seoScore ?? 100}/100</span> <span class="pill pill-ok">GEO AI: ${out.geoScore ?? 100}/100</span>`
    : '';
  const covHtml = out.patchCoveragePercent !== undefined
    ? `<span class="pill ${out.patchCoveragePercent >= 60 ? 'pill-ok' : 'pill-warn'}">Patch Cov: ${out.patchCoveragePercent}%</span>`
    : '';

  banner.innerHTML = `
    <div class="finding-top">
      <div class="row-gap">
        <strong>Verdict:</strong> ${escapeHtml(out.verdict.toUpperCase())} |
        <strong>Merge Gate:</strong> <span class="pill ${out.merge_gate.passed ? 'pill-ok' : 'pill-danger'}">${out.merge_gate.passed ? 'PASS' : 'BLOCKED'}</span>
        <span class="muted mono">(${out.merge_gate.blockers_count} Critical, ${out.merge_gate.high_count} High)</span>
        ${seoGeoHtml} ${covHtml}
      </div>
      <div class="finding-actions" style="margin-top:0">
        <button class="btn btn-sm btn-secondary" onclick="copyReportMd('${job.id}', this)">Copy MD</button>
        <button class="btn btn-sm btn-secondary" onclick="exportJobMd('${job.id}', this)">Save .md</button>
        <button class="btn btn-sm btn-secondary" onclick="exportJobPdf('${job.id}', this)">Export PDF</button>
        <button class="btn btn-sm btn-primary" onclick="copyAgentPrompt('${job.id}', this)">Copy Prompt for AI Agent</button>
      </div>
    </div>
    <div class="muted" style="margin-top:6px">${escapeHtml(out.summary)}</div>`;

  if (visible.length === 0) {
    list.innerHTML = '<div class="card muted">No open findings match this filter. Merge gate clear!</div>';
    return;
  }

  // Group into 2-level Collapsible Hierarchy
  const groups = new Map();
  for (const f of visible) {
    const key = groupBy === 'severity' ? f.severity : getFindingDomainKey(f);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }

  list.innerHTML = Array.from(groups.entries()).map(([groupKey, items]) => {
    const crit = items.filter((i) => i.severity === 'critical').length;
    const high = items.filter((i) => i.severity === 'high').length;
    const med = items.filter((i) => i.severity === 'medium').length;
    const meta = groupBy === 'severity'
      ? { tag: groupKey.slice(0, 4).toUpperCase(), label: groupKey.toUpperCase() }
      : getCategoryMeta(groupKey);

    const chips = [
      crit ? `<span class="pill pill-danger">${crit} Critical</span>` : '',
      high ? `<span class="pill pill-warn">${high} High</span>` : '',
      med ? `<span class="pill pill-accent">${med} Medium</span>` : ''
    ].filter(Boolean).join(' ');

    const rowsHtml = items.map((f) => {
      const sevCls = f.severity === 'critical' ? 'pill-danger' : f.severity === 'high' ? 'pill-warn' : f.severity === 'medium' ? 'pill-accent' : 'pill-muted';
      const debateHtml = f.debate ? `
        <details class="debate-proof">
          <summary>Debate Proof (${escapeHtml(f.debate.status || 'agreed')})</summary>
          <div class="debate-grid">
            <div class="debate-cell"><strong>Finder / Red Team</strong><p class="muted">${escapeHtml(f.debate.reviewer_argument || '')}</p></div>
            <div class="debate-cell"><strong>Skeptic / Defense</strong><p class="muted">${escapeHtml(f.debate.skeptic_argument || '')}</p></div>
            <div class="debate-cell"><strong>Judge Resolution</strong><p class="muted">${escapeHtml(f.debate.resolution_note || '')}</p></div>
          </div>
        </details>` : '';

      const reachCls = f.reachability === 'external_reachable' ? 'reach-external' : f.reachability === 'isolated_unreachable' ? 'reach-isolated' : 'reach-internal';
      const reachPill = f.reachability ? `<span class="reach-pill ${reachCls}">${escapeHtml(f.reachability)}</span>` : '';
      const compPills = (f.compliance_tags || []).slice(0, 3).map((tag) => `<span class="pill pill-accent">${escapeHtml(tag)}</span>`).join(' ');

      return `
      <details class="finding-acc sev-${f.severity}">
        <summary class="finding-row">
          <span class="pill ${sevCls}">${f.severity.toUpperCase()}</span>
          <span class="finding-row-loc">${escapeHtml(f.file)}:${f.line_start}</span>
          <span class="finding-row-title">${escapeHtml(f.title)}</span>
          <span class="row-gap">${reachPill}<span class="pill pill-muted">${Math.round(f.confidence * 100)}% · Blast ${f.blast_radius.risk_score} · ${escapeHtml(f.status)}</span></span>
        </summary>
        <div class="finding-detail">
          <div class="finding-meta">
            <code>${escapeHtml(f.file)}:${f.line_start}${f.line_end !== f.line_start ? '-' + f.line_end : ''}</code>
            · Rule: <b>${escapeHtml(f.rule_id || f.source)}</b> · Blast Risk: <b>${f.blast_radius.risk_score}/100</b>
            ${f.call_path?.length ? `· Call Path: <code>${escapeHtml(f.call_path.join(' → '))}</code>` : ''}
            ${compPills ? ` <span class="row-gap">${compPills}</span>` : ''}
          </div>
          <div>${escapeHtml(f.body)}</div>
          <div style="font-size:12px;margin-top:6px;color:var(--accent)"><b>Fix Recommendation:</b> ${escapeHtml(f.recommendation)}</div>
          ${f.patch_suggestion ? renderPatchLines(f.patch_suggestion, diffMode) : ''}
          ${debateHtml}
          <div id="ctx-${f.id}"></div>
          <div id="testgen-${f.id}"></div>
          <div class="finding-actions">
            <button class="btn btn-sm btn-ghost" onclick="toggleFindingContext('${f.id}', this)">Inspect Source Lines</button>
            <button class="btn btn-sm btn-secondary" onclick="generateTestsForFinding('${escapeHtml(f.file)}', '${f.id}', this)">Generate Tests</button>
            <button class="btn btn-sm btn-secondary" onclick="autofixFinding('${f.id}', this)">Auto-Fix (Worktree)</button>
            <button class="btn btn-sm btn-ghost" onclick="revalidateAction(['${f.id}'], this)">Revalidate</button>
            <button class="btn btn-sm btn-ghost" onclick="dismissFindingToMemory('${f.id}', this)">${escapeHtml(t('btnDismissFalsePositive'))}</button>
          </div>
        </div>
      </details>`;
    }).join('');

    return `
      <details class="cat-group" open>
        <summary class="cat-summary">
          <span class="row-gap"><span class="kbd-hint">${escapeHtml(meta.tag)}</span><strong>${escapeHtml(meta.label)}</strong><span class="pill pill-muted">${items.length}</span></span>
          <span class="row-gap">${chips}</span>
        </summary>
        <div class="cat-items">${rowsHtml}</div>
      </details>`;
  }).join('');
}

window.toggleFindingContext = async (findingId, btnEl) => {
  const slot = document.getElementById(`ctx-${findingId}`);
  if (!slot) return;
  if (slot.innerHTML.trim()) {
    slot.innerHTML = '';
    return;
  }
  await withButtonLoading(btnEl, async () => {
    const res = await api(`/api/findings/${findingId}/context`);
    if (!res.lines?.length) {
      slot.innerHTML = '<div class="muted" style="margin-top:6px">Source file unavailable locally.</div>';
      return;
    }
    slot.innerHTML = `<div class="diff-panel">${res.lines.map((l) => {
      const hl = l.line >= res.highlightStart && l.line <= res.highlightEnd ? 'diff-line-hl' : '';
      return `<div class="diff-row ${hl}"><span class="diff-ln">${l.line}</span><span>${escapeHtml(l.text)}</span></div>`;
    }).join('')}</div>`;
  });
};

window.dismissFindingToMemory = async (findingId, btnEl) => {
  const reason = prompt('Reason to teach CodePulse Team Memory (optional):', 'Intentional / mitigated upstream');
  if (reason === null) return;
  await withButtonLoading(btnEl, async () => {
    await api(`/api/findings/${findingId}/ignore`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    delete state.fullJobCache[state.selectedJobId];
    showToast('ok', 'Pattern saved to .codepulse/memory.json.');
    await Promise.all([refreshJobs(), loadMemoryRules()]);
  });
};

window.runAction = async (target, defaultMode, btnEl) => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  await withButtonLoading(btnEl, async () => {
    let mode = defaultMode;
    if (defaultMode !== 'seo-geo' && defaultMode !== 'comprehensive') {
      if (document.getElementById('toggleAdversarial').checked) mode = 'adversarial';
      else if (document.getElementById('toggleDebate').checked && defaultMode === 'debate') mode = 'debate';
    }
    state.findingsViewCleared = false;
    const res = await api('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        repoId: state.selectedRepoId,
        target,
        mode,
        saveMarkdownOnce: document.getElementById('toggleSaveOnce').checked
      })
    });
    if (res.error) return showToast('err', res.error);
    if (res.job) {
      state.selectedJobId = res.job.id;
      showToast('ok', `Started ${mode} scan.`);
      await refreshJobs();
    }
  });
};

window.copyText = async (txt, toastMsg = 'Copied to clipboard.') => {
  await navigator.clipboard.writeText(txt);
  showToast('ok', toastMsg, 2600);
};

window.copyReportMd = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const { markdown } = await api(`/api/jobs/${jobId}/markdown`);
    await navigator.clipboard.writeText(markdown);
    showToast('ok', 'Markdown report copied to clipboard.');
  });
};

window.copyAgentPrompt = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const { markdown } = await api(`/api/jobs/${jobId}/markdown`);
    await navigator.clipboard.writeText(`Fix all Critical/High CodePulse blockers below and call revalidate_findings:\n\n${markdown}`);
    showToast('ok', 'AI Agent prompt copied to clipboard.');
  });
};

window.exportJobMd = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const exportDir = document.getElementById('ruleExportDir').value || './reports';
    const res = await api(`/api/jobs/${jobId}/export-md`, { method: 'POST', body: JSON.stringify({ exportDir }) });
    showToast(res.writtenPath ? 'ok' : 'err', res.writtenPath ? `Saved to ${res.writtenPath}` : (res.error || 'Export failed'));
  });
};

window.exportJobPdf = async (jobId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api(`/api/jobs/${jobId}/export-pdf`, { method: 'POST', body: '{}' });
    if (res.saved && res.path) {
      showToast('ok', `Executive PDF saved to ${res.path}`);
      return;
    }
    if (res.printUrl) {
      window.open(res.printUrl, '_blank');
      showToast('info', 'Opened print-ready Executive Audit report (Print -> Save as PDF).');
    } else if (res.error) {
      showToast('err', res.error);
    }
  });
};

window.generateTestsForFinding = async (targetFile, findingId, btnEl) => {
  if (!state.selectedRepoId) return;
  const slot = document.getElementById(`testgen-${findingId}`);
  if (slot && slot.childElementCount > 0) {
    slot.replaceChildren();
    return;
  }
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/testing/generate', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, targetFile, findingId, writeToDisk: false })
    });
    if (res.error) return showToast('err', res.error);
    if (slot) {
      slot.replaceChildren();
      const box = document.createElement('div');
      box.className = 'card form-stack';
      box.style.marginTop = '8px';
      const hdr = document.createElement('div');
      hdr.className = 'card-header';
      const title = document.createElement('strong');
      title.textContent = `${res.framework} -> ${res.suggestedTestPath}`;
      const writeBtn = document.createElement('button');
      writeBtn.type = 'button';
      writeBtn.className = 'btn btn-sm btn-primary';
      writeBtn.textContent = 'Write Test File';
      writeBtn.addEventListener('click', async () => {
        const wRes = await api('/api/testing/generate', {
          method: 'POST',
          body: JSON.stringify({ repoId: state.selectedRepoId, targetFile, findingId, writeToDisk: true })
        });
        showToast(wRes.writtenPath ? 'ok' : 'err', wRes.writtenPath ? `Saved test: ${wRes.writtenPath}` : 'Write failed');
      });
      hdr.appendChild(title);
      hdr.appendChild(writeBtn);
      const pre = document.createElement('pre');
      pre.className = 'code-block';
      pre.textContent = res.testCode || '';
      box.appendChild(hdr);
      box.appendChild(pre);
      slot.appendChild(box);
    }
  });
};

window.exportContextPack = async (format = 'markdown', btnEl) => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  await withButtonLoading(btnEl, async () => {
    const res = await api(`/api/context-pack/${state.selectedRepoId}?format=${encodeURIComponent(format)}`);
    if (res.error) return showToast('err', res.error);
    await navigator.clipboard.writeText(res.pack.content);
    showToast('ok', `Copied ${format.toUpperCase()} Smart Context Pack (${res.pack.fileCount} files, ~${res.pack.estimatedTokens} tokens).`);
  });
};

window.autofixFinding = async (findingId, btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const optIn = document.getElementById('toggleAutofix').checked;
    const res = await api(`/api/findings/${findingId}/autofix`, { method: 'POST', body: JSON.stringify({ optIn }) });
    showToast(res.attempt ? 'ok' : 'err', res.attempt ? `Worktree patch ready on ${res.attempt.branchName} (${res.attempt.status}). Run Revalidate to verify.` : (res.error || 'Auto-Fix failed'));
  });
};

window.revalidateAction = async (findingIds, btnEl) => {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/revalidate', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, baseScanId: state.selectedJobId, findingIds })
    });
    delete state.fullJobCache[state.selectedJobId];
    showToast('ok', `Revalidated: ${res.verifiedFixedIds?.length || 0} fixed, ${res.stillOpenIds?.length || 0} still open.`);
    await refreshJobs();
  });
};

// --- Docs & Local Bundled Mermaid Diagrams ---
async function renderMarkdownWithMermaid(markdown) {
  const outEl = document.getElementById('docsOutput');
  const parts = String(markdown || '').split(/```mermaid\s*\r?\n([\s\S]*?)```/g);
  outEl.innerHTML = '';
  for (let i = 0; i < parts.length; i++) {
    const chunk = parts[i];
    if (!chunk.trim()) continue;
    if (i % 2 === 0) {
      const pre = document.createElement('pre');
      pre.className = 'code-block';
      pre.textContent = chunk.trim();
      outEl.appendChild(pre);
    } else {
      const box = document.createElement('div');
      box.className = 'mermaid-box';
      if (globalThis.mermaid?.render) {
        try {
          globalThis.mermaid.initialize({ startOnLoad: false, theme: state.theme === 'light' ? 'default' : 'dark' });
          const { svg } = await globalThis.mermaid.render(`mmd-${Date.now()}-${i}`, chunk.trim());
          box.innerHTML = svg;
        } catch {
          box.innerHTML = `<pre class="code-block">${escapeHtml(chunk)}</pre>`;
        }
      } else {
        box.innerHTML = `<pre class="code-block">${escapeHtml(chunk)}</pre>`;
      }
      outEl.appendChild(box);
    }
  }
}

window.selectDocSection = (sec) => {
  state.activeDocSection = sec;
  if (state.docsCache?.[sec]) {
    renderMarkdownWithMermaid(state.docsCache[sec]);
  }
};

window.generateDocsAction = async (btnEl) => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  switchTab('docs');
  await withButtonLoading(btnEl, async () => {
    const docs = await api('/api/docs/generate', { method: 'POST', body: JSON.stringify({ repoId: state.selectedRepoId }) });
    state.docsCache = docs;
    await renderMarkdownWithMermaid(docs[state.activeDocSection] || docs.architectureMd || '');
    showToast('ok', `Generated ${docs.writtenFiles?.length || 4} project doc files.`);
  });
};

// --- Interactive SVG Blast-Radius Graph ---
window.zoomGraph = (factor) => {
  state.graphZoom = Math.max(0.4, Math.min(2.6, state.graphZoom * factor));
  renderGraphSvg();
};
window.resetGraphZoom = () => {
  state.graphZoom = 1;
  state.graphPanX = 0;
  state.graphPanY = 0;
  renderGraphSvg();
};

window.loadGraph = async (btnEl) => {
  if (!state.selectedRepoId) return;
  const run = async () => {
    const g = await api(`/api/graph/${state.selectedRepoId}`);
    state.graphData = { nodes: g.nodes || [], edges: g.edges || [], slices: g.slices || [] };
    document.getElementById('graphStats').textContent = `${state.graphData.nodes.length} nodes · ${state.graphData.edges.length} edges · ${state.graphData.slices.length} slices`;
    renderGraphSvg();
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.renderGraphSvg = () => {
  const wrap = document.getElementById('graphContainer');
  const filter = (document.getElementById('graphSearchInput')?.value || '').toLowerCase();
  const filesMap = new Map();
  for (const n of state.graphData.nodes) {
    if (filter && !n.file.toLowerCase().includes(filter) && !n.name.toLowerCase().includes(filter)) continue;
    if (!filesMap.has(n.file)) filesMap.set(n.file, []);
    filesMap.get(n.file).push(n);
  }
  const fileNodes = Array.from(filesMap.entries()).slice(0, 28).map(([file, syms], idx) => ({
    id: file,
    label: file.split('/').pop() || file,
    fullFile: file,
    syms,
    x: 40 + (idx % 4) * 210,
    y: 36 + Math.floor(idx / 4) * 86
  }));

  if (fileNodes.length === 0) {
    wrap.innerHTML = '<div class="muted" style="padding:20px">Run a scan to populate the interactive AST graph.</div>';
    return;
  }

  const posMap = new Map(fileNodes.map((n) => [n.id, n]));
  const edgeSvg = [];
  for (const e of state.graphData.edges.slice(0, 120)) {
    const src = posMap.get(e.file);
    const dst = fileNodes.find((fn) => fn.syms.some((s) => s.name === e.targetName));
    if (src && dst && src.id !== dst.id) {
      edgeSvg.push(`<line x1="${src.x + 85}" y1="${src.y + 22}" x2="${dst.x + 85}" y2="${dst.y + 22}" stroke="var(--border-strong)" stroke-width="1.4" />`);
    }
  }

  const cachedJob = state.fullJobCache[state.selectedJobId] || state.jobs.find((j) => j.id === state.selectedJobId);
  const jobFindings = cachedJob?.resultJson?.findings || [];
  const nodeSvg = fileNodes.map((n, i) => {
    const fCount = jobFindings.filter((f) => f.file === n.fullFile).length;
    const stroke = fCount > 0 ? 'var(--red)' : 'var(--accent)';
    const fill = fCount > 0 ? 'rgba(248, 81, 73, 0.12)' : 'var(--surface)';
    return `
      <g class="graph-node" transform="translate(${n.x}, ${n.y})" onclick="inspectGraphNode(${i})">
        <rect width="175" height="44" fill="${fill}" stroke="${stroke}" />
        <text x="10" y="18">${escapeHtml(n.label.slice(0, 22))}</text>
        <text x="10" y="34" fill="var(--muted)" font-size="10">${n.syms.length} syms${fCount ? ` · ${fCount} findings` : ''}</text>
      </g>`;
  }).join('');

  window.__renderedGraphNodes = fileNodes;
  wrap.innerHTML = `
    <svg id="blastSvg" viewBox="${-state.graphPanX} ${-state.graphPanY} ${Math.round(900 / state.graphZoom)} ${Math.round(640 / state.graphZoom)}">
      ${edgeSvg.join('')}
      ${nodeSvg}
    </svg>`;
};

window.inspectGraphNode = (idx) => {
  const n = (window.__renderedGraphNodes || [])[idx];
  if (!n) return;
  const callers = state.graphData.edges.filter((e) => n.syms.some((s) => s.name === e.targetName)).slice(0, 10);
  document.getElementById('graphInspectorBody').innerHTML = `
    <div class="mono" style="margin-bottom:8px;color:var(--accent)">${escapeHtml(n.fullFile)}</div>
    <div class="muted"><strong>Symbols (${n.syms.length}):</strong></div>
    <ul style="padding-left:16px;font-size:11px;margin:4px 0 8px">
      ${n.syms.slice(0, 12).map((s) => `<li><code>${escapeHtml(s.kind)} ${escapeHtml(s.name)}:${s.lineStart}</code></li>`).join('')}
    </ul>
    <div class="muted"><strong>Incoming Edges (${callers.length}):</strong></div>
    <ul style="padding-left:16px;font-size:11px;margin:4px 0">
      ${callers.map((c) => `<li><code>${escapeHtml(c.file)}:${c.line}</code></li>`).join('') || '<li>None indexed</li>'}
    </ul>`;
};

// --- Project Pulse Health Timeline & Semantic Slices ---
window.loadPulseAndSlices = async (btnEl) => {
  if (!state.selectedRepoId) return;
  const run = async () => {
    const [pulse, graph] = await Promise.all([
      api(`/api/pulse/${state.selectedRepoId}`).catch(() => ({ currentScore: 100, history: [] })),
      api(`/api/graph/${state.selectedRepoId}`).catch(() => ({ slices: [] }))
    ]);

    const score = pulse.currentScore ?? 100;
    const topPill = document.getElementById('pulseScorePill');
    if (topPill) {
      topPill.innerHTML = `<span class="status-dot ${score >= 85 ? 'ok' : 'warn'}"></span><span>Pulse: ${score}/100</span>`;
    }

    document.getElementById('pulseBigNumber').textContent = `${score}`;
    document.getElementById('pulseBigNumber').style.color = score >= 85 ? 'var(--green)' : score >= 60 ? 'var(--amber)' : 'var(--red)';

    const hist = pulse.history || [];
    const latest = hist[hist.length - 1];
    document.getElementById('pulseBreakdown').textContent = latest
      ? `${latest.criticalCount} Critical · ${latest.highCount} High · ${latest.mediumCount} Medium`
      : 'No historical scans yet';

    const pts = hist.length > 0 ? hist : [{ pulseScore: score }];
    const w = 420;
    const h = 72;
    const coords = pts.map((p, i) => {
      const x = pts.length === 1 ? w / 2 : Math.round((i / (pts.length - 1)) * (w - 20)) + 10;
      const y = Math.round(h - 10 - ((p.pulseScore || 0) / 100) * (h - 20));
      return `${x},${y}`;
    });
    document.getElementById('pulseSparklineWrap').innerHTML = `
      <svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" style="background:var(--surface-3);border:1px solid var(--border);border-radius:6px">
        <polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${coords.join(' ')}" />
        ${coords.map((c) => {
          const [cx, cy] = c.split(',');
          return `<circle cx="${cx}" cy="${cy}" r="3.5" fill="var(--green)" />`;
        }).join('')}
      </svg>`;

    const slices = graph.slices || [];
    document.getElementById('slicesContainer').innerHTML = slices.length === 0
      ? '<div class="muted">Run Scan Main Branch to partition semantic feature slices.</div>'
      : slices.map((s) => `
        <div class="card clickable" onclick="switchTab('findings')">
          <div class="finding-top">
            <strong>${escapeHtml(s.name)}</strong>
            <span class="pill ${s.riskScore >= 60 ? 'pill-danger' : 'pill-muted'}">${s.riskScore}/100</span>
          </div>
          <div class="muted mono" style="margin-top:4px">${escapeHtml(s.domain)} · ${s.files?.length || 0} files · ${escapeHtml(s.status)}</div>
        </div>`).join('');
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

// --- Rules, Output Routing & Team Feedback Memory ---
window.loadMemoryRules = async (btnEl) => {
  const el = document.getElementById('memoryRulesList');
  if (!state.selectedRepoId) {
    el.innerHTML = '<div class="muted">Select a repository with a local path to inspect memory rules.</div>';
    return;
  }
  const run = async () => {
    const res = await api(`/api/memory/${state.selectedRepoId}`).catch(() => ({}));
    const rules = res.memory?.rules || [];
    el.innerHTML = rules.length === 0
      ? '<div class="muted">No ignored false-positive patterns stored yet in .codepulse/memory.json.</div>'
      : rules.map((r) => `
        <div class="list-item">
          <div class="finding-top">
            <code class="mono">${escapeHtml(r.ruleId || r.titlePattern || r.fingerprint)}</code>
            <button type="button" class="btn btn-sm btn-danger" onclick="deleteMemoryRule('${r.id}', this)">Remove</button>
          </div>
          <div class="muted">${escapeHtml(r.filePattern || '*')} — ${escapeHtml(r.reason || 'Suppressed')}</div>
        </div>`).join('');
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.deleteMemoryRule = async (ruleId, btnEl) => {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    await api(`/api/memory/${state.selectedRepoId}/${ruleId}`, { method: 'DELETE' });
    showToast('info', 'Removed memory suppression rule.');
    await loadMemoryRules();
  });
};

window.loadOutputRule = async () => {
  const id = state.selectedRepoId || 'default';
  const { rule } = await api(`/api/output-rules/${id}`);
  if (rule) {
    document.getElementById('ruleExportDir').value = rule.exportDir;
    document.getElementById('ruleTemplate').value = rule.filenameTemplate;
    document.getElementById('ruleAutoSave').checked = rule.autoSave;
    document.getElementById('rulePostGh').checked = rule.postGithubComments;
    document.getElementById('ruleCommentPolicy').value = rule.commentPolicy;
  }
};

document.getElementById('outputRuleForm').onsubmit = async (e) => {
  e.preventDefault();
  const id = state.selectedRepoId || 'default';
  await api(`/api/output-rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      exportDir: document.getElementById('ruleExportDir').value,
      filenameTemplate: document.getElementById('ruleTemplate').value,
      autoSave: document.getElementById('ruleAutoSave').checked,
      postGithubComments: document.getElementById('rulePostGh').checked,
      commentPolicy: document.getElementById('ruleCommentPolicy').value
    })
  });
  showToast('ok', 'Output routing rule saved.');
};

window.loadSettings = async () => {
  const s = await api('/api/settings');
  if (s.language && !localStorage.getItem('codepulse_lang')) {
    await setLanguage(s.language, false);
  }
  if (s.theme && !localStorage.getItem('codepulse_theme')) {
    applyTheme(s.theme);
  }
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

  setVal('dialProvider', s.provider || 'gemini');
  populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel', s.model);
  setVal('dialBaseUrl', s.baseUrl || '');
  setVal('dialBudgetWarn', s.tokenBudgetWarnUsd ?? 2);

  setVal('wizProvider', s.provider || 'gemini');
  populateModelDropdown('wizProvider', 'wizModel', 'wizCustomModel', s.model);

  setVal('settingsThemeSelect', s.theme || state.theme);
  setVal('settingsLangSelect', s.language || state.lang);
  setVal('settingsCloseAction', s.closeAction || 'tray');
  setChk('settingsOpenAtLogin', s.openAtLogin);
  setVal('settingsConcurrency', s.concurrency ?? 4);
  setChk('settingsCheckUpdatesStartup', s.checkUpdatesOnStartup !== false);
  setChk('settingsAutoDownload', s.autoDownloadUpdates);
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
  document.querySelectorAll('.compliance-pack-chk').forEach((chk) => {
    chk.checked = activePacks.has(chk.value);
  });
  state.starPromptDismissed = Boolean(s.starPromptDismissed || localStorage.getItem('codepulse_star_dismissed'));
  state.consentCompleted = Boolean(s.consentCompleted);

  document.getElementById('vaultStatus').textContent =
    `AI Key: ${s.hasApiKey ? s.maskedKey : 'Not set'} · GitHub: ${s.hasGithubToken ? s.maskedGithubToken : 'Not set'} · Poller: ${s.pollerActive ? 'Active' : 'Idle'}`;
};

window.saveMultiHostTokens = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const gitlabBaseUrl = document.getElementById('settingsGitlabUrl')?.value.trim() || 'https://gitlab.com';
    const gitlabToken = document.getElementById('settingsGitlabToken')?.value.trim() || undefined;
    const bitbucketUsername = document.getElementById('settingsBitbucketUser')?.value.trim() || undefined;
    const bitbucketToken = document.getElementById('settingsBitbucketToken')?.value.trim() || undefined;
    const res = await api('/api/settings/secrets', {
      method: 'POST',
      body: JSON.stringify({ gitlabBaseUrl, gitlabToken, bitbucketUsername, bitbucketToken })
    });
    if (res.error) return showToast('err', res.error);
    if (document.getElementById('settingsGitlabToken')) document.getElementById('settingsGitlabToken').value = '';
    if (document.getElementById('settingsBitbucketToken')) document.getElementById('settingsBitbucketToken').value = '';
    showToast('ok', 'GitLab / Bitbucket credentials stored locally in .env Vault.');
  });
};

window.loadRepoGroups = async () => {
  const listEl = document.getElementById('repoGroupsList');
  if (!listEl) return;
  const res = await api('/api/repos/groups').catch(() => ({ groups: [] }));
  const groups = res.groups || [];
  if (groups.length === 0) {
    listEl.textContent = 'No linked multi-repo groups yet.';
    return;
  }
  listEl.replaceChildren();
  for (const g of groups) {
    const row = document.createElement('div');
    row.className = 'card row-gap';
    row.style.justifyContent = 'space-between';
    row.style.marginBottom = '6px';
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = g.name;
    const meta = document.createElement('span');
    meta.className = 'muted mono';
    meta.textContent = ` (${g.repoIds.length} repos)`;
    info.appendChild(title);
    info.appendChild(meta);
    const radarBtn = document.createElement('button');
    radarBtn.type = 'button';
    radarBtn.className = 'btn btn-sm btn-secondary';
    radarBtn.textContent = 'Run Group Drift Radar';
    radarBtn.addEventListener('click', async () => {
      const rRes = await api(`/api/repos/groups/${g.id}/radar`, { method: 'POST', body: '{}' });
      showToast('info', `Group "${g.name}": ${rRes.findings?.length || 0} cross-repo drift finding(s).`);
    });
    row.appendChild(info);
    row.appendChild(radarBtn);
    listEl.appendChild(row);
  }
};

window.createRepoGroupPrompt = async (btnEl) => {
  if ((state.repos || []).length < 2) {
    return showToast('info', 'Connect at least 2 repositories first to link them in a workspace group.');
  }
  const name = prompt('Enter Multi-Repo Group Name (e.g. fullstack-app):', 'fullstack-stack');
  if (!name?.trim()) return;
  await withButtonLoading(btnEl, async () => {
    const repoIds = state.repos.map((r) => r.id);
    await api('/api/repos/groups', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), repoIds })
    });
    await loadRepoGroups();
    showToast('ok', `Linked ${repoIds.length} repositories under "${name.trim()}".`);
  });
};

window.dismissStarPrompt = async (showNotice = false) => {
  state.starPromptDismissed = true;
  localStorage.setItem('codepulse_star_dismissed', '1');
  document.getElementById('starToastBanner')?.remove();
  await api('/api/settings', { method: 'PUT', body: JSON.stringify({ starPromptDismissed: true }) }).catch(() => undefined);
  if (showNotice) showToast('info', 'Thanks for using CodePulse!', 2000);
};

function maybeShowFirstScanStarPrompt() {
  if (state.starPromptDismissed || !state.consentCompleted) return;
  if (document.getElementById('starToastBanner')) return;
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.id = 'starToastBanner';
  el.className = 'toast toast-info';
  const body = document.createElement('div');
  body.className = 'form-stack';
  const strong = document.createElement('strong');
  strong.textContent = 'First scan complete!';
  const desc = document.createElement('span');
  desc.textContent = 'Find CodePulse useful? A quick GitHub star supports open-source development.';
  const row = document.createElement('div');
  row.className = 'row-gap';
  const starLink = document.createElement('a');
  starLink.className = 'btn btn-sm btn-primary';
  starLink.href = 'https://github.com/ymorningstar/CodePulse';
  starLink.target = '_blank';
  starLink.rel = 'noreferrer';
  starLink.textContent = 'Star on GitHub ⭐';
  starLink.addEventListener('click', (ev) => {
    window.openExternalDoc(ev, starLink.href);
    void window.dismissStarPrompt(false);
  });
  const laterBtn = document.createElement('button');
  laterBtn.type = 'button';
  laterBtn.className = 'btn btn-sm btn-ghost';
  laterBtn.textContent = 'Maybe Later';
  laterBtn.addEventListener('click', () => window.dismissStarPrompt(false));
  row.appendChild(starLink);
  row.appendChild(laterBtn);
  body.appendChild(strong);
  body.appendChild(desc);
  body.appendChild(row);
  el.appendChild(body);
  stack.appendChild(el);
}

function renderPendingPrBanner(pendingPrs) {
  const banner = document.getElementById('pendingPrBanner');
  const txt = document.getElementById('pendingPrText');
  const actions = document.getElementById('pendingPrActions');
  if (!banner || !txt || !actions) return;

  const list = Array.isArray(pendingPrs) ? pendingPrs : [];
  if (list.length === 0) {
    banner.classList.add('hidden');
    return;
  }

  banner.classList.remove('hidden');
  const first = list[0];
  const repoSlug = `${String(first.owner || '')}/${String(first.repo || '')}`;

  txt.replaceChildren();
  const strongEl = document.createElement('strong');
  strongEl.textContent = `${list.length} open PR update(s) detected`;
  txt.appendChild(strongEl);
  txt.appendChild(document.createTextNode(' on '));
  const codeEl = document.createElement('code');
  codeEl.textContent = repoSlug;
  txt.appendChild(codeEl);
  if (first.prNumber) {
    const prNum = Number.parseInt(String(first.prNumber), 10);
    const titlePreview = first.title ? `: ${String(first.title).slice(0, 60)}` : '';
    txt.appendChild(document.createTextNode(` (e.g. PR #${Number.isFinite(prNum) ? prNum : ''}${titlePreview})`));
  }

  actions.replaceChildren();
  const reviewBtn = document.createElement('button');
  reviewBtn.type = 'button';
  reviewBtn.className = 'btn btn-sm btn-primary';
  reviewBtn.textContent = 'Review Now';
  reviewBtn.addEventListener('click', () => window.reviewPendingPr(reviewBtn));

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'btn btn-sm btn-ghost';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.addEventListener('click', () => window.dismissPendingPrs(dismissBtn));

  actions.appendChild(reviewBtn);
  actions.appendChild(dismissBtn);
}

async function refreshPendingPrs() {
  const res = await api('/api/github/pending-prs').catch(() => ({ pendingPrs: [] }));
  renderPendingPrBanner(res.pendingPrs || []);
}

window.reviewPendingPr = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/github/pending-prs/review', {
      method: 'POST',
      body: JSON.stringify({ all: true })
    });
    renderPendingPrBanner(res.pendingPrs || []);
    showToast('ok', `Queued ${res.enqueued || 0} PR review(s).`);
    await refreshJobs();
  });
};

window.dismissPendingPrs = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    await api('/api/github/pending-prs/dismiss', { method: 'POST', body: JSON.stringify({ all: true }) });
    renderPendingPrBanner([]);
  });
};

window.pollGithubNow = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/github/poll-now', { method: 'POST', body: '{}' });
    if (res.error) return showToast('err', res.error);
    renderPendingPrBanner(res.pendingPrs || []);
    const pendingCount = (res.pendingPrs || []).length;
    if (pendingCount > 0 && (res.triggersCount || 0) >= pendingCount) {
      showToast('info', `${pendingCount} open PR update(s) detected across ${res.polledRepos} repo(s) — click Review Now to start.`);
    } else {
      showToast('ok', `Synced ${res.polledRepos} GitHub repo(s): ${res.triggersCount || 0} trigger(s).`);
    }
    await refreshJobs();
  });
};

// --- Universal Agent Bridge & Streamable HTTP /mcp ---
function getMcpConfigs() {
  const origin = window.location.origin;
  return {
    stdio: JSON.stringify({
      mcpServers: {
        codepulse: {
          command: 'npx',
          args: ['-y', 'codepulse', 'mcp', '--stdio']
        }
      }
    }, null, 2),
    http: JSON.stringify({
      mcpServers: {
        codepulse: {
          url: `${origin}/mcp`,
          headers: state.authToken ? { Authorization: `Bearer ${state.authToken}` } : undefined
        }
      }
    }, null, 2)
  };
}

function renderMcpConfigBox() {
  const el = document.getElementById('mcpConfigSnippet');
  if (!el) return;
  el.textContent = getMcpConfigs().http;
}

window.copyMcpConfig = async (kind) => {
  const cfg = getMcpConfigs()[kind];
  await navigator.clipboard.writeText(cfg);
  renderMcpConfigBox();
  showToast('ok', `Copied ${kind.toUpperCase()} MCP config to clipboard.`);
};

window.testMcpHealth = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/mcp/health', { method: 'POST', body: '{}' });
    const el = document.getElementById('mcpHealthStatus');
    const txt = res.ok ? `Healthy · ${res.transport} (${res.endpoint}) · ${res.toolsCount} tools` : 'MCP Unavailable';
    if (el) el.textContent = txt;
    showToast(res.ok ? 'ok' : 'err', txt);
  });
};

window.loadBridgePlatforms = async (btnEl) => {
  const run = async () => {
    renderMcpConfigBox();
    const { platforms } = await api('/api/bridge/detect');
    document.getElementById('bridgeList').innerHTML = (platforms || []).map((p) => `
      <div class="card">
        <div class="finding-top">
          <strong>${escapeHtml(p.displayName)}</strong>
          <span class="pill ${p.configured ? 'pill-ok' : p.detected ? 'pill-accent' : 'pill-muted'}">${p.configured ? 'Connected' : p.detected ? 'Detected' : 'Not Found'}</span>
        </div>
        <div class="muted mono" style="margin-top:6px;word-break:break-all">${escapeHtml(p.configPath)}</div>
      </div>`).join('');
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
};

window.installAllDetectedAgents = async (btnEl) => {
  await withButtonLoading(btnEl, async () => {
    const res = await api('/api/bridge/install', { method: 'POST', body: JSON.stringify({}) });
    const cnt = res.results.filter((r) => r.action === 'installed').length;
    showToast('ok', `Configured ${cnt} coding agent(s).`);
    await loadBridgePlatforms();
  });
};

document.getElementById('chatForm').onsubmit = async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  const hist = document.getElementById('chatHistory');
  const userEl = document.createElement('div');
  userEl.className = 'chat-msg user';
  userEl.textContent = msg;
  hist.appendChild(userEl);
  const res = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message: msg, repoId: state.selectedRepoId }) });
  const botEl = document.createElement('div');
  botEl.className = 'chat-msg bot';
  botEl.textContent = String(res.reply || '');
  hist.appendChild(botEl);
  hist.scrollTop = hist.scrollHeight;
  await refreshJobs();
};

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const tokenParam = state.authToken ? `?token=${encodeURIComponent(state.authToken)}` : '';
  const ws = new WebSocket(`${proto}//${location.host}/ws${tokenParam}`);
  ws.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data);
      if (parsed.type === 'pr_updates_detected') {
        renderPendingPrBanner(parsed.pendingPrs || []);
        return;
      }
      if (parsed.type === 'job_completed' || parsed.type === 'job_failed') {
        delete state.fullJobCache[parsed.jobId];
        if (parsed.type === 'job_completed') {
          setTimeout(() => maybeShowFirstScanStarPrompt(), 900);
        }
      }
    } catch {
      // ignore non-json
    }
    if (state.wsRefreshTimer) clearTimeout(state.wsRefreshTimer);
    state.wsRefreshTimer = setTimeout(() => {
      refreshJobs();
      refreshHealth();
    }, 300);
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function refreshAll() {
  await loadModelCatalog();
  const [, , , , , , upd] = await Promise.all([
    refreshHealth(),
    refreshRepos(),
    refreshJobs(),
    loadBridgePlatforms(),
    loadOutputRule(),
    loadSettings(),
    api('/api/app/update-status'),
    refreshPendingPrs()
  ]);
  renderUpdateState(upd);
}

applyTheme(state.theme);
applyLang();
refreshAll();
connectWs();
