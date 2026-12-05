const { DEFAULT_LOCALE, LOCALE_META, I18N } = globalThis.CODEPULSE_I18N;

const state = {
  lang: localStorage.getItem('codepulse_lang') || DEFAULT_LOCALE || 'en',
  authToken: localStorage.getItem('codepulse_auth_token') || '',
  repos: [],
  selectedRepoId: null,
  jobs: [],
  selectedJobId: null,
  modelCatalog: {},
  githubRepos: [],
  onboardingChecked: false,
  devicePollTimer: null,
  lastUpdateState: null,
  graphData: { nodes: [], edges: [], slices: [] },
  graphZoom: 1,
  graphPanX: 0,
  graphPanY: 0,
  docsCache: null,
  activeDocSection: 'architectureMd',
  wsConnected: false
};

function t(key, vars = {}) {
  const dict = I18N[state.lang] || I18N.en;
  let str = dict[key] ?? I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return str;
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
  document.querySelectorAll('#mainTabs .tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach((c) => {
    c.classList.toggle('active', c.id === `tab-${tabName}`);
  });
  if (tabName === 'graph') loadGraph();
  if (tabName === 'mainAudit') loadPulseAndSlices();
  if (tabName === 'rules') loadMemoryRules();
  if (tabName === 'bridge') renderMcpConfigBox();
};

document.querySelectorAll('#mainTabs .tab').forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById('addRepoBtn').onclick = () => document.getElementById('repoModal').showModal();
document.getElementById('onboardingBtn').onclick = () => openOnboardingWizard(0);

document.getElementById('authModalForm').onsubmit = async (e) => {
  e.preventDefault();
  const tok = document.getElementById('authTokenInput').value.trim();
  if (!tok) return;
  state.authToken = tok;
  localStorage.setItem('codepulse_auth_token', tok);
  document.getElementById('authModal').close();
  connectWs();
  await refreshAll();
};

// --- Command Palette (Ctrl+K / Cmd+K) ---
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
    { label: 'Run Local Debate Review', hint: 'Scan local_uncommitted', run: () => runAction('local_uncommitted', 'debate') },
    { label: 'Run Adversarial Security Scan', hint: 'Scan security & races', run: () => runAction('branch_diff', 'adversarial') },
    { label: 'Scan Main Branch (Full Audit)', hint: 'main_full + Pulse', run: () => runAction('main_full', 'deep') },
    { label: 'Generate Living Architecture Docs', hint: 'ARCHITECTURE.md + Mermaid', run: () => generateDocsAction() },
    { label: 'Open Blast Radius Graph', hint: 'Tab: Graph', run: () => switchTab('graph') },
    { label: 'Open Main Audit & Pulse Score', hint: 'Tab: Main Audit', run: () => switchTab('mainAudit') },
    { label: 'Open Agent Bridge (/mcp)', hint: 'Tab: Bridge', run: () => switchTab('bridge') },
    { label: 'Export Smart Context Pack (.md)', hint: 'AST-condensed prompt', run: () => exportContextPack('markdown') },
    ...state.repos.map((r) => ({ label: `Select Repo: ${r.name}`, hint: r.localPath || `${r.githubOwner}/${r.githubRepo}`, run: () => selectRepo(r.id) })),
    ...state.jobs.slice(0, 6).map((j) => ({ label: `Inspect Job: ${j.target} (${j.mode})`, hint: `${j.status} · ${j.verdict || ''}`, run: () => { switchTab('findings'); selectJob(j.id); } }))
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
});

// --- Auto-Updater Version Pill & Banner ---
function renderUpdateState(u) {
  if (!u) return;
  state.lastUpdateState = u;
  const pill = document.getElementById('versionPill');
  const banner = document.getElementById('updateBanner');
  const bannerText = document.getElementById('updateBannerText');
  const bannerActions = document.getElementById('updateBannerActions');

  const ver = u.currentVersion || '1.0.0';
  if (u.status === 'checking') {
    pill.textContent = `v${ver} ⟳`;
    pill.className = 'pill pill-accent clickable';
  } else if (u.status === 'available') {
    pill.textContent = `Update v${u.latestVersion} Available`;
    pill.className = 'pill pill-warn clickable';
    banner.classList.remove('hidden');
    bannerText.textContent = t('updAvailableText', { version: u.latestVersion || '' });
    bannerActions.innerHTML = `
      <button class="btn btn-sm btn-primary" onclick="downloadAppUpdate()">${escapeHtml(t('updBtnDownload'))}</button>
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
  const provider = document.getElementById(providerId).value;
  const sel = document.getElementById(selectId);
  const models = state.modelCatalog[provider] || ['gemini-2.5-pro'];
  sel.innerHTML = models.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('') + '<option value="__custom__">Custom model...</option>';
  if (currentVal && models.includes(currentVal)) {
    sel.value = currentVal;
    document.getElementById(customId).classList.add('hidden');
  } else if (currentVal) {
    sel.value = '__custom__';
    const c = document.getElementById(customId);
    c.value = currentVal;
    c.classList.remove('hidden');
  }
};

window.toggleCustomModel = (selectId, customId) => {
  const sel = document.getElementById(selectId);
  const c = document.getElementById(customId);
  if (sel.value === '__custom__') c.classList.remove('hidden');
  else c.classList.add('hidden');
};

function getSelectedModelValue(selectId, customId) {
  const sel = document.getElementById(selectId).value;
  return sel === '__custom__' ? document.getElementById(customId).value.trim() : sel;
}

window.saveAndTestAi = async () => {
  const provider = document.getElementById('dialProvider').value;
  const model = getSelectedModelValue('dialModel', 'dialCustomModel');
  const apiKey = document.getElementById('dialApiKey').value.trim() || undefined;

  const badge = document.getElementById('aiTestBadge');
  badge.textContent = 'Testing...';
  badge.className = 'pill pill-accent';

  await api('/api/settings/secrets', {
    method: 'POST',
    body: JSON.stringify({ provider, model, apiKey })
  });
  document.getElementById('dialApiKey').value = '';

  const testRes = await api('/api/settings/test-ai', {
    method: 'POST',
    body: JSON.stringify({ provider, model })
  });
  if (testRes.ok) {
    badge.textContent = `Connected ✓ (${testRes.latencyMs}ms)`;
    badge.className = 'pill pill-ok';
  } else {
    badge.textContent = 'Error';
    badge.className = 'pill pill-danger';
    document.getElementById('vaultStatus').textContent = testRes.error || 'Connection failed';
  }
  await Promise.all([refreshHealth(), loadSettings()]);
};

// --- GitHub Device Flow & Repo Picker ---
window.openGithubConnectModal = () => {
  document.getElementById('githubConnectModal').showModal();
};

window.showGhTab = (tabName, btn) => {
  btn.parentElement.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  btn.classList.add('active');
  ['device', 'pat', 'cli', 'app'].forEach((t) => {
    document.getElementById(`ghTab-${t}`).classList.toggle('hidden', t !== tabName);
  });
};

window.startDeviceFlow = async (containerId) => {
  const box = document.getElementById(containerId);
  box.classList.remove('hidden');
  box.innerHTML = '<div class="muted">Requesting GitHub Device Code...</div>';

  const res = await api('/api/github/device/start', { method: 'POST', body: '{}' });
  if (res.error) {
    box.innerHTML = `<div style="color:var(--red)">${escapeHtml(res.error)}</div>`;
    return;
  }

  box.innerHTML = `
    <div>Enter this code on GitHub:</div>
    <div class="device-code-big">${escapeHtml(res.userCode)}</div>
    <div class="row-gap">
      <button type="button" class="btn btn-sm btn-secondary" onclick="navigator.clipboard.writeText('${escapeHtml(res.userCode)}')">Copy Code</button>
      <a class="btn btn-sm btn-primary" href="${escapeHtml(res.verificationUri)}" target="_blank" rel="noreferrer">Open GitHub Device Page</a>
    </div>
    <div id="${containerId}-status" class="muted" style="margin-top:8px">Waiting for authorization...</div>`;

  if (window.codepulseDesktop?.openExternal) {
    window.codepulseDesktop.openExternal(res.verificationUri);
  } else {
    window.open(res.verificationUri, '_blank', 'noopener');
  }

  if (state.devicePollTimer) clearInterval(state.devicePollTimer);
  let intervalMs = Math.max(4, res.interval || 5) * 1000;
  state.devicePollTimer = setInterval(async () => {
    const p = await api('/api/github/device/poll', {
      method: 'POST',
      body: JSON.stringify({ sessionId: res.sessionId })
    });
    const statusEl = document.getElementById(`${containerId}-status`);
    if (p.status === 'authorized') {
      clearInterval(state.devicePollTimer);
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--green)">Authorized ✓ (${escapeHtml(p.maskedGithubToken || '')})</span>`;
      await Promise.all([refreshHealth(), loadSettings(), loadGithubRepos()]);
    } else if (p.status === 'expired' || p.status === 'denied') {
      clearInterval(state.devicePollTimer);
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--red)">${escapeHtml(p.error || p.status)}</span>`;
    } else if (p.status === 'slow_down' && p.interval) {
      intervalMs = p.interval * 1000;
    }
  }, intervalMs);
};

window.savePatFromInput = async (inputId) => {
  const token = document.getElementById(inputId).value.trim();
  if (!token) return;
  await api('/api/settings/secrets', { method: 'POST', body: JSON.stringify({ githubToken: token }) });
  document.getElementById(inputId).value = '';
  await Promise.all([refreshHealth(), loadSettings(), loadGithubRepos()]);
};

window.openOnboardingWizard = (stepIdx = 0) => {
  showWizardStep(stepIdx);
  document.getElementById('onboardingModal').showModal();
  if (stepIdx === 2) loadGithubRepos();
};

window.showWizardStep = (idx) => {
  [0, 1, 2].forEach((i) => {
    document.getElementById(`wizTab${i}`).classList.toggle('active', i === idx);
    document.getElementById(`wizStep${i}`).classList.toggle('hidden', i !== idx);
  });
};

window.wizardSaveAndTestAi = async () => {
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
    await Promise.all([refreshHealth(), loadSettings()]);
    showWizardStep(1);
  } else {
    statusEl.innerHTML = `<span style="color:var(--red)">${escapeHtml(testRes.error || 'Failed')}</span>`;
  }
};

window.loadGithubRepos = async () => {
  const box = document.getElementById('wizRepoResults');
  box.innerHTML = '<div class="muted">Loading accessible public & private repos...</div>';
  const res = await api('/api/github/repos');
  if (res.error) {
    box.innerHTML = `<div class="muted">${escapeHtml(res.error)}</div>`;
    return;
  }
  state.githubRepos = res.repos || [];
  filterGithubRepos();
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
    document.getElementById('onboardingModal').close();
    await refreshAll();
  }
};

window.pickNativeFolderAndConnect = async () => {
  const folder = window.codepulseDesktop?.pickLocalFolder
    ? await window.codepulseDesktop.pickLocalFolder()
    : (await api('/api/desktop/pick-folder', { method: 'POST', body: '{}' })).folder;
  if (!folder) return;
  const res = await api('/api/repos', { method: 'POST', body: JSON.stringify({ localPath: folder }) });
  if (res.repo) {
    state.selectedRepoId = res.repo.id;
    document.getElementById('onboardingModal').close();
    await refreshAll();
  }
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

window.refreshPreFlightEstimate = async () => {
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
  const res = await api('/api/jobs/estimate', {
    method: 'POST',
    body: JSON.stringify({ repoId: state.selectedRepoId, target })
  }).catch(() => ({}));
  if (res.estimate) {
    const e = res.estimate;
    el.textContent = `Est (${e.model}): ${e.fileCount} files · ~${e.astSlicedTokens.toLocaleString()} AST tokens (${e.tokenSavingsPercent}% saved vs ${e.rawTokens.toLocaleString()} raw) · ~$${e.estimatedCostUsd.toFixed(4)}`;
  }
};

window.refreshOpenPrs = async () => {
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

window.launchConfiguredScan = async () => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  const target = document.getElementById('launchTarget').value;
  if (target === 'docs') return generateDocsAction();

  const mode = document.getElementById('launchMode').value;
  const prSel = document.getElementById('launchPrSelect');
  const selectedOpt = prSel.options[prSel.selectedIndex];
  const prNumber = target === 'pr' && prSel.value ? Number(prSel.value) : undefined;
  if (target === 'pr' && !prNumber) return alert('Select an open Pull Request first (or switch target to Main / Local).');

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
  if (res.error) return alert(res.error);
  if (res.job) {
    state.selectedJobId = res.job.id;
    await refreshJobs();
  }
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
  if (res.repo) {
    state.selectedRepoId = res.repo.id;
    document.getElementById('repoModal').close();
    await refreshAll();
  }
};

async function refreshHealth() {
  const h = await api('/api/health');
  const pill = document.getElementById('aiStatusPill');
  pill.textContent = `AI: ${h.aiProvider}/${h.aiModel} ${h.aiConfigured ? '✓' : '(Setup)'}`;
  pill.className = `pill ${h.aiConfigured ? 'pill-ok' : 'pill-warn'} clickable`;
  pill.onclick = () => openOnboardingWizard(0);

  const ghPill = document.getElementById('ghStatusPill');
  ghPill.textContent = h.githubConnected ? 'GitHub ✓' : 'GitHub: Connect';
  ghPill.className = `pill ${h.githubConnected ? 'pill-ok' : 'pill-muted'} clickable`;

  document.getElementById('queuePill').textContent = `Queue: ${h.activeJobs}/${h.concurrency}`;
  document.getElementById('queueCounter').textContent = `${h.activeJobs}/${h.concurrency}`;

  if (!state.onboardingChecked) {
    state.onboardingChecked = true;
    if (!h.aiConfigured || h.reposCount === 0) {
      openOnboardingWizard(!h.aiConfigured ? 0 : !h.githubConnected ? 1 : 2);
    }
  }
}

async function refreshRepos() {
  const { repos } = await api('/api/repos');
  state.repos = repos || [];
  if (!state.selectedRepoId && state.repos.length > 0) state.selectedRepoId = state.repos[0].id;
  const el = document.getElementById('repoList');
  el.innerHTML = state.repos.length === 0
    ? `<div class="muted">${escapeHtml(t('noRepos'))}</div>`
    : state.repos.map((r) => `
      <div class="list-item ${r.id === state.selectedRepoId ? 'active' : ''}" onclick="selectRepo('${r.id}')">
        <strong>${escapeHtml(r.name)}</strong>
        <div class="muted mono">${escapeHtml(r.localPath || `${r.githubOwner}/${r.githubRepo}`)}</div>
      </div>`).join('');
  await Promise.all([refreshOpenPrs(), refreshPreFlightEstimate(), loadPulseAndSlices()]);
}

window.selectRepo = async (id) => {
  state.selectedRepoId = id;
  await Promise.all([refreshRepos(), loadOutputRule(), loadMemoryRules()]);
};

async function refreshJobs() {
  const data = await api('/api/jobs');
  state.jobs = data.jobs || [];
  if (!state.selectedJobId && state.jobs.length > 0) state.selectedJobId = state.jobs[0].id;
  const el = document.getElementById('jobList');
  el.innerHTML = state.jobs.slice(0, 12).map((j) => {
    const canCancel = j.status === 'queued' || j.status === 'running';
    const canRetry = j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled';
    return `
      <div class="list-item ${j.id === state.selectedJobId ? 'active' : ''}" onclick="selectJob('${j.id}')">
        <div class="finding-top">
          <strong>${escapeHtml(j.target)} · ${escapeHtml(j.mode)}</strong>
          <span class="pill ${j.status === 'completed' ? (j.mergeGatePassed ? 'pill-ok' : 'pill-danger') : 'pill-accent'}">${j.status}</span>
        </div>
        <div class="muted">${escapeHtml(j.currentStep || '')} (${j.progress}%)</div>
        <div class="progress-bar"><div class="progress-fill" style="width:${j.progress}%"></div></div>
        <div class="finding-actions" onclick="event.stopPropagation()">
          ${canCancel ? `<button class="btn btn-sm btn-danger" onclick="cancelJob('${j.id}')">Cancel</button>` : ''}
          ${canRetry ? `<button class="btn btn-sm btn-ghost" onclick="retryJob('${j.id}')">Retry</button>` : ''}
        </div>
      </div>`;
  }).join('');
  renderSelectedJob();
}

window.selectJob = (id) => {
  state.selectedJobId = id;
  refreshJobs();
};

window.cancelJob = async (jobId) => {
  await api(`/api/jobs/${jobId}/cancel`, { method: 'POST', body: '{}' });
  await refreshJobs();
};

window.retryJob = async (jobId) => {
  const res = await api(`/api/jobs/${jobId}/retry`, { method: 'POST', body: '{}' });
  if (res.job) state.selectedJobId = res.job.id;
  await refreshJobs();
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

function renderSelectedJob() {
  const job = state.jobs.find((j) => j.id === state.selectedJobId);
  const banner = document.getElementById('jobHeaderBanner');
  const list = document.getElementById('findingsList');
  const countLabel = document.getElementById('findingsCountLabel');
  if (!job || !job.resultJson) {
    banner.textContent = job ? `Job ${job.id}: ${job.status} (${job.currentStep || ''})` : t('emptyFindingsBanner');
    list.innerHTML = '';
    if (countLabel) countLabel.textContent = '';
    return;
  }

  const out = job.resultJson;
  const sevFilter = document.getElementById('findingsSeverityFilter')?.value || 'all';
  const diffMode = document.getElementById('diffViewMode')?.value || 'unified';
  const visible = out.findings.filter((f) =>
    sevFilter === 'blockers' ? (f.severity === 'critical' || f.severity === 'high') : true
  );
  if (countLabel) countLabel.textContent = `${visible.length} / ${out.findings.length} shown`;

  banner.innerHTML = `
    <div class="finding-top">
      <div><strong>Verdict:</strong> ${escapeHtml(out.verdict.toUpperCase())} | <strong>Merge Gate:</strong> ${out.merge_gate.passed ? 'PASS' : 'BLOCKED'} (${out.merge_gate.blockers_count} Critical, ${out.merge_gate.high_count} High)</div>
      <div class="finding-actions">
        <button class="btn btn-sm btn-secondary" onclick="copyReportMd('${job.id}')">Copy MD</button>
        <button class="btn btn-sm btn-secondary" onclick="exportJobMd('${job.id}')">Save .md</button>
        <button class="btn btn-sm btn-primary" onclick="copyAgentPrompt('${job.id}')">Copy Prompt for AI Agent</button>
      </div>
    </div>
    <div class="muted" style="margin-top:6px">${escapeHtml(out.summary)}</div>`;

  list.innerHTML = visible.map((f) => {
    const debateHtml = f.debate ? `
      <details class="debate-proof">
        <summary>Debate Proof (${f.debate.agreed_by_both ? 'Agreed by Prosecutor + Defense' : 'Resolved'})</summary>
        <div class="debate-grid">
          <div class="debate-cell"><strong>Persona A (Red Team)</strong><p class="muted">${escapeHtml(f.debate.persona_a_argument || '')}</p></div>
          <div class="debate-cell"><strong>Persona B (Architect)</strong><p class="muted">${escapeHtml(f.debate.persona_b_challenge || '')}</p></div>
          <div class="debate-cell"><strong>Judge Verdict</strong><p class="muted">${escapeHtml(f.debate.final_resolution || '')}</p></div>
        </div>
      </details>` : '';

    return `
    <div class="finding-card sev-${f.severity}">
      <div class="finding-top">
        <strong>[${f.severity.toUpperCase()}] ${escapeHtml(f.title)}</strong>
        <span class="pill pill-muted">${escapeHtml(f.status)} · ${Math.round(f.confidence * 100)}%</span>
      </div>
      <div class="finding-meta">
        <code>${escapeHtml(f.file)}:${f.line_start}${f.line_end !== f.line_start ? '-' + f.line_end : ''}</code>
        · Category: <b>${escapeHtml(f.category)}</b> · Blast Risk: <b>${f.blast_radius.risk_score}/100</b>
        ${f.blast_radius.direct_callers.length ? `· Callers: ${escapeHtml(f.blast_radius.direct_callers.slice(0, 2).join(', '))}` : ''}
      </div>
      <div style="font-size:13px">${escapeHtml(f.body)}</div>
      <div style="font-size:12px;margin-top:6px;color:#79c0ff"><b>Fix:</b> ${escapeHtml(f.recommendation)}</div>
      ${f.patch_suggestion ? renderPatchLines(f.patch_suggestion, diffMode) : ''}
      ${debateHtml}
      <div id="ctx-${f.id}"></div>
      <div class="finding-actions">
        <button class="btn btn-sm btn-ghost" onclick="toggleFindingContext('${f.id}')">Inspect Source Lines</button>
        <button class="btn btn-sm btn-secondary" onclick="autofixFinding('${f.id}')">Auto-Fix (Worktree)</button>
        <button class="btn btn-sm btn-ghost" onclick="revalidateAction(['${f.id}'])">Revalidate</button>
        <button class="btn btn-sm btn-ghost" onclick="dismissFindingToMemory('${f.id}')">${escapeHtml(t('btnDismissFalsePositive'))}</button>
      </div>
    </div>`;
  }).join('');
}

window.toggleFindingContext = async (findingId) => {
  const slot = document.getElementById(`ctx-${findingId}`);
  if (!slot) return;
  if (slot.innerHTML.trim()) {
    slot.innerHTML = '';
    return;
  }
  const res = await api(`/api/findings/${findingId}/context`);
  if (!res.lines?.length) {
    slot.innerHTML = '<div class="muted" style="margin-top:6px">Source file unavailable locally.</div>';
    return;
  }
  slot.innerHTML = `<div class="diff-panel">${res.lines.map((l) => {
    const hl = l.line >= res.highlightStart && l.line <= res.highlightEnd ? 'diff-line-hl' : '';
    return `<div class="diff-row ${hl}"><span class="diff-ln">${l.line}</span><span>${escapeHtml(l.text)}</span></div>`;
  }).join('')}</div>`;
};

window.dismissFindingToMemory = async (findingId) => {
  const reason = prompt('Reason to teach CodePulse Team Memory (optional):', 'Intentional / mitigated upstream');
  if (reason === null) return;
  await api(`/api/findings/${findingId}/ignore`, {
    method: 'POST',
    body: JSON.stringify({ reason })
  });
  await Promise.all([refreshJobs(), loadMemoryRules()]);
};

window.runAction = async (target, defaultMode) => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  let mode = defaultMode;
  if (document.getElementById('toggleAdversarial').checked) mode = 'adversarial';
  else if (document.getElementById('toggleDebate').checked && defaultMode === 'debate') mode = 'debate';
  const res = await api('/api/jobs', {
    method: 'POST',
    body: JSON.stringify({
      repoId: state.selectedRepoId,
      target,
      mode,
      saveMarkdownOnce: document.getElementById('toggleSaveOnce').checked
    })
  });
  if (res.job) {
    state.selectedJobId = res.job.id;
    await refreshJobs();
  }
};

window.copyReportMd = async (jobId) => {
  const { markdown } = await api(`/api/jobs/${jobId}/markdown`);
  await navigator.clipboard.writeText(markdown);
  alert('Markdown report copied to clipboard.');
};

window.copyAgentPrompt = async (jobId) => {
  const { markdown } = await api(`/api/jobs/${jobId}/markdown`);
  await navigator.clipboard.writeText(`Fix all Critical/High CodePulse blockers below and call revalidate_findings:\n\n${markdown}`);
  alert('AI Agent prompt copied.');
};

window.exportJobMd = async (jobId) => {
  const exportDir = document.getElementById('ruleExportDir').value || './reports';
  const res = await api(`/api/jobs/${jobId}/export-md`, { method: 'POST', body: JSON.stringify({ exportDir }) });
  alert(res.writtenPath ? `Saved to ${res.writtenPath}` : res.error);
};

window.exportContextPack = async (format = 'markdown') => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  const res = await api(`/api/context-pack/${state.selectedRepoId}?format=${encodeURIComponent(format)}`);
  if (res.error) return alert(res.error);
  await navigator.clipboard.writeText(res.pack.content);
  alert(`Copied ${format.toUpperCase()} Smart Context Pack (${res.pack.fileCount} files, ~${res.pack.estimatedTokens} tokens) to clipboard!`);
};

window.autofixFinding = async (findingId) => {
  const optIn = document.getElementById('toggleAutofix').checked;
  const res = await api(`/api/findings/${findingId}/autofix`, { method: 'POST', body: JSON.stringify({ optIn }) });
  alert(res.attempt ? `Worktree patch ready on ${res.attempt.branchName} (status: ${res.attempt.status}). Run Revalidate to verify.` : res.error);
};

window.revalidateAction = async (findingIds) => {
  if (!state.selectedRepoId) return;
  const res = await api('/api/revalidate', {
    method: 'POST',
    body: JSON.stringify({ repoId: state.selectedRepoId, baseScanId: state.selectedJobId, findingIds })
  });
  alert(`Revalidated: ${res.verifiedFixedIds?.length || 0} fixed, ${res.stillOpenIds?.length || 0} still open.`);
  await refreshJobs();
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
          globalThis.mermaid.initialize({ startOnLoad: false, theme: 'dark' });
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

window.generateDocsAction = async () => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  switchTab('docs');
  const docs = await api('/api/docs/generate', { method: 'POST', body: JSON.stringify({ repoId: state.selectedRepoId }) });
  state.docsCache = docs;
  await renderMarkdownWithMermaid(docs[state.activeDocSection] || docs.architectureMd || '');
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

window.loadGraph = async () => {
  if (!state.selectedRepoId) return;
  const g = await api(`/api/graph/${state.selectedRepoId}`);
  state.graphData = { nodes: g.nodes || [], edges: g.edges || [], slices: g.slices || [] };
  document.getElementById('graphStats').textContent = `${state.graphData.nodes.length} nodes · ${state.graphData.edges.length} edges · ${state.graphData.slices.length} slices`;
  renderGraphSvg();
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
      edgeSvg.push(`<line x1="${src.x + 85}" y1="${src.y + 22}" x2="${dst.x + 85}" y2="${dst.y + 22}" stroke="#2d3646" stroke-width="1.4" />`);
    }
  }

  const jobFindings = state.jobs.find((j) => j.id === state.selectedJobId)?.resultJson?.findings || [];
  const nodeSvg = fileNodes.map((n, i) => {
    const fCount = jobFindings.filter((f) => f.file === n.fullFile).length;
    const stroke = fCount > 0 ? '#f85149' : '#2f81f7';
    const fill = fCount > 0 ? '#241418' : '#13161c';
    return `
      <g class="graph-node" transform="translate(${n.x}, ${n.y})" onclick="inspectGraphNode(${i})">
        <rect width="175" height="44" fill="${fill}" stroke="${stroke}" />
        <text x="10" y="18">${escapeHtml(n.label.slice(0, 22))}</text>
        <text x="10" y="34" fill="#8b949e" font-size="10">${n.syms.length} syms${fCount ? ` · ${fCount} findings` : ''}</text>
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
    <div class="mono" style="margin-bottom:8px;color:#79c0ff">${escapeHtml(n.fullFile)}</div>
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
window.loadPulseAndSlices = async () => {
  if (!state.selectedRepoId) return;
  const [pulse, graph] = await Promise.all([
    api(`/api/pulse/${state.selectedRepoId}`).catch(() => ({ currentScore: 100, history: [] })),
    api(`/api/graph/${state.selectedRepoId}`).catch(() => ({ slices: [] }))
  ]);

  const score = pulse.currentScore ?? 100;
  const topPill = document.getElementById('pulseScorePill');
  topPill.textContent = `Pulse: ${score}/100`;
  topPill.className = `pill clickable ${score >= 85 ? 'pill-ok' : score >= 60 ? 'pill-warn' : 'pill-danger'}`;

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
      <polyline fill="none" stroke="#2f81f7" stroke-width="2" points="${coords.join(' ')}" />
      ${coords.map((c) => {
        const [cx, cy] = c.split(',');
        return `<circle cx="${cx}" cy="${cy}" r="3.5" fill="#2ea043" />`;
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

// --- Rules, Output Routing & Team Feedback Memory ---
window.loadMemoryRules = async () => {
  const el = document.getElementById('memoryRulesList');
  if (!state.selectedRepoId) {
    el.innerHTML = '<div class="muted">Select a repository with a local path to inspect memory rules.</div>';
    return;
  }
  const res = await api(`/api/memory/${state.selectedRepoId}`).catch(() => ({}));
  const rules = res.memory?.rules || [];
  el.innerHTML = rules.length === 0
    ? '<div class="muted">No ignored false-positive patterns stored yet in .codepulse/memory.json.</div>'
    : rules.map((r) => `
      <div class="list-item">
        <div class="finding-top">
          <code class="mono">${escapeHtml(r.ruleId || r.titlePattern || r.fingerprint)}</code>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteMemoryRule('${r.id}')">Remove</button>
        </div>
        <div class="muted">${escapeHtml(r.filePattern || '*')} — ${escapeHtml(r.reason || 'Suppressed')}</div>
      </div>`).join('');
};

window.deleteMemoryRule = async (ruleId) => {
  if (!state.selectedRepoId) return;
  await api(`/api/memory/${state.selectedRepoId}/${ruleId}`, { method: 'DELETE' });
  await loadMemoryRules();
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
  alert('Output routing rule saved.');
};

window.loadSettings = async () => {
  const s = await api('/api/settings');
  if (s.language && !localStorage.getItem('codepulse_lang')) {
    await setLanguage(s.language, false);
  }
  document.getElementById('dialProvider').value = s.provider || 'gemini';
  populateModelDropdown('dialProvider', 'dialModel', 'dialCustomModel', s.model);
  document.getElementById('wizProvider').value = s.provider || 'gemini';
  populateModelDropdown('wizProvider', 'wizModel', 'wizCustomModel', s.model);
  document.getElementById('vaultStatus').textContent =
    `AI Key: ${s.hasApiKey ? s.maskedKey : 'Not set'} · GitHub: ${s.hasGithubToken ? s.maskedGithubToken : 'Not set'} · Poller: ${s.pollerActive ? 'Active' : 'Idle'}`;
};

window.pollGithubNow = async () => {
  const res = await api('/api/github/poll-now', { method: 'POST', body: '{}' });
  if (res.error) return alert(res.error);
  alert(`Polled ${res.polledRepos} GitHub repo(s): ${res.triggersCount} new trigger(s) queued.`);
  await refreshJobs();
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
  alert(`Copied ${kind.toUpperCase()} MCP config to clipboard.`);
};

window.testMcpHealth = async () => {
  const res = await api('/api/mcp/health', { method: 'POST', body: '{}' });
  const el = document.getElementById('mcpHealthStatus');
  if (el) {
    el.textContent = res.ok
      ? `Healthy · ${res.transport} (${res.endpoint}) · ${res.toolsCount} tools`
      : 'MCP Unavailable';
  }
};

window.loadBridgePlatforms = async () => {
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

window.installAllDetectedAgents = async () => {
  const res = await api('/api/bridge/install', { method: 'POST', body: JSON.stringify({}) });
  alert(`Configured ${res.results.filter((r) => r.action === 'installed').length} coding agent(s).`);
  await loadBridgePlatforms();
};

document.getElementById('chatForm').onsubmit = async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  const hist = document.getElementById('chatHistory');
  hist.innerHTML += `<div class="chat-msg user">${escapeHtml(msg)}</div>`;
  const res = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message: msg, repoId: state.selectedRepoId }) });
  hist.innerHTML += `<div class="chat-msg bot">${escapeHtml(res.reply || '')}</div>`;
  hist.scrollTop = hist.scrollHeight;
  await refreshJobs();
};

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const tokenParam = state.authToken ? `?token=${encodeURIComponent(state.authToken)}` : '';
  const ws = new WebSocket(`${proto}//${location.host}/ws${tokenParam}`);
  ws.onmessage = () => {
    refreshJobs();
    refreshHealth();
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
    api('/api/app/update-status')
  ]);
  renderUpdateState(upd);
}

applyLang();
refreshAll();
connectWs();
