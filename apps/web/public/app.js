const state = {
  lang: 'en',
  repos: [],
  selectedRepoId: null,
  jobs: [],
  selectedJobId: null,
  modelCatalog: {},
  githubRepos: [],
  onboardingChecked: false,
  devicePollTimer: null
};

const I18N = {
  en: {
    appTitle: 'CodePulse',
    appSub: 'Hybrid AST+SAST & Closed-Loop Verification',
    wizardBtn: 'Setup Wizard',
    projects: 'Repositories',
    quickActions: 'Quick Actions',
    liveQueue: 'Parallel Queue',
    btnReviewLocal: 'Review Local',
    btnAdversarial: 'Adversarial',
    btnScanMain: 'Scan Main',
    btnDocs: 'Gen Docs',
    btnRevalidate: 'Revalidate Fixes',
    btnPollGithub: 'Sync / Poll GitHub Now',
    launcherTitle: 'Choose What & How to Scan',
    btnStartScan: 'Start Scan',
    tabFindings: 'Findings & Code',
    tabGraph: 'Blast Radius Graph',
    tabMainAudit: 'Main Audit',
    tabDocs: 'Project Docs',
    tabRules: 'Rules & Output Routing',
    tabBridge: 'Agent Bridge (MCP)',
    quickDials: 'AI & GitHub Key Vault',
    commanderTitle: 'Natural Chat Commander',
    connectAgents: 'Connect My Agents (1-Click)',
    refreshGraph: 'Refresh AST Graph',
    outputRoutingTitle: 'Automated Markdown (.md) & GitHub Routing'
  },
  ar: {
    appTitle: 'CodePulse',
    appSub: 'تحليل هجين AST+SAST وحلقة تحقق مغلقة',
    wizardBtn: 'معالج الإعداد',
    projects: 'المستودعات',
    quickActions: 'إجراءات سريعة',
    liveQueue: 'الطابور المتوازي',
    btnReviewLocal: 'مراجعة المحلي',
    btnAdversarial: 'فحص هجومي',
    btnScanMain: 'فحص main',
    btnDocs: 'توليد التوثيق',
    btnRevalidate: 'إعادة التحقق',
    btnPollGithub: 'مزامنة وفحص GitHub الآن',
    launcherTitle: 'اختر ماذا وكيف تفحص',
    btnStartScan: 'بدء الفحص',
    tabFindings: 'النتائج والكود',
    tabGraph: 'رسم نطاق التأثير',
    tabMainAudit: 'تدقيق main',
    tabDocs: 'توثيق المشروع',
    tabRules: 'القواعد وحفظ التقارير',
    tabBridge: 'جسر الوكلاء (MCP)',
    quickDials: 'خزنة مفاتيح AI و GitHub',
    commanderTitle: 'مساعد الأوامر الذكي',
    connectAgents: 'ربط وكلاء البرمجة بنقرة واحدة',
    refreshGraph: 'تحديث رسم AST',
    outputRoutingTitle: 'توجيه وحفظ تقارير Markdown (.md) تلقائياً'
  }
};

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  return res.json();
}

function applyLang() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  const dict = I18N[state.lang];
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });
}

document.getElementById('langToggleBtn').onclick = () => {
  state.lang = state.lang === 'en' ? 'ar' : 'en';
  applyLang();
};

document.querySelectorAll('#mainTabs .tab').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#mainTabs .tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  };
});

document.getElementById('addRepoBtn').onclick = () => document.getElementById('repoModal').showModal();
document.getElementById('onboardingBtn').onclick = () => openOnboardingWizard(0);

// --- Auto-Updater Version Pill & Banner ---
function renderUpdateState(u) {
  if (!u) return;
  const pill = document.getElementById('versionPill');
  const banner = document.getElementById('updateBanner');
  const bannerText = document.getElementById('updateBannerText');
  const bannerActions = document.getElementById('updateBannerActions');

  const ver = u.currentVersion || '0.2.0';
  if (u.status === 'checking') {
    pill.textContent = `v${ver} ⟳`;
    pill.className = 'pill pill-accent clickable';
  } else if (u.status === 'available') {
    pill.textContent = `Update v${u.latestVersion} Available`;
    pill.className = 'pill pill-warn clickable';
    banner.classList.remove('hidden');
    bannerText.innerHTML =
      state.lang === 'ar'
        ? `يتوفر إصدار جديد <strong>v${escapeHtml(u.latestVersion || '')}</strong> — هل تريد تنزيله الآن؟`
        : `New release <strong>v${escapeHtml(u.latestVersion || '')}</strong> is available — download now?`;
    bannerActions.innerHTML = `
      <button class="btn btn-sm btn-primary" onclick="downloadAppUpdate()">Download Update</button>
      <button class="btn btn-sm btn-ghost" onclick="document.getElementById('updateBanner').classList.add('hidden')">Skip / Later</button>`;
  } else if (u.status === 'downloading') {
    const pct = u.downloadPercent ?? 0;
    pill.textContent = `Downloading ${pct}%`;
    pill.className = 'pill pill-accent clickable';
    banner.classList.remove('hidden');
    bannerText.textContent = `Downloading CodePulse v${u.latestVersion || ''} (${pct}%)...`;
    bannerActions.innerHTML = '';
  } else if (u.status === 'downloaded') {
    pill.textContent = `Restart for v${u.latestVersion}`;
    pill.className = 'pill pill-warn clickable';
    banner.classList.remove('hidden');
    bannerText.innerHTML =
      state.lang === 'ar'
        ? `تم تنزيل التحديث <strong>v${escapeHtml(u.latestVersion || '')}</strong> — هل تريد التثبيت وإعادة التشغيل الآن؟`
        : `Update <strong>v${escapeHtml(u.latestVersion || '')}</strong> downloaded — install and restart now?`;
    bannerActions.innerHTML = `
      <button class="btn btn-sm btn-primary" onclick="installAppUpdate()">Install & Restart Now</button>
      <button class="btn btn-sm btn-ghost" onclick="document.getElementById('updateBanner').classList.add('hidden')">Install on Quit</button>`;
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

// --- Open PR Launcher ---
window.onLaunchTargetChange = () => {
  const t = document.getElementById('launchTarget').value;
  document.getElementById('launchPrWrap').classList.toggle('hidden', t !== 'pr');
  document.getElementById('launchDirWrap').classList.toggle('hidden', t !== 'directory');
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
  state.repos = repos;
  if (!state.selectedRepoId && repos.length > 0) state.selectedRepoId = repos[0].id;
  const el = document.getElementById('repoList');
  el.innerHTML = repos.length === 0
    ? '<div class="muted">No repositories connected yet.</div>'
    : repos.map((r) => `
      <div class="list-item ${r.id === state.selectedRepoId ? 'active' : ''}" onclick="selectRepo('${r.id}')">
        <strong>${escapeHtml(r.name)}</strong>
        <div class="muted">${escapeHtml(r.localPath || `${r.githubOwner}/${r.githubRepo}`)}</div>
      </div>`).join('');
  await refreshOpenPrs();
}

window.selectRepo = async (id) => {
  state.selectedRepoId = id;
  await Promise.all([refreshRepos(), loadOutputRule()]);
};

async function refreshJobs() {
  const data = await api('/api/jobs');
  state.jobs = data.jobs;
  if (!state.selectedJobId && data.jobs.length > 0) state.selectedJobId = data.jobs[0].id;
  const el = document.getElementById('jobList');
  el.innerHTML = data.jobs.slice(0, 12).map((j) => `
    <div class="list-item ${j.id === state.selectedJobId ? 'active' : ''}" onclick="selectJob('${j.id}')">
      <div class="finding-top">
        <strong>${escapeHtml(j.target)} · ${escapeHtml(j.mode)}</strong>
        <span class="pill ${j.status === 'completed' ? (j.mergeGatePassed ? 'pill-ok' : 'pill-danger') : 'pill-accent'}">${j.status}</span>
      </div>
      <div class="muted">${escapeHtml(j.currentStep || '')} (${j.progress}%)</div>
      <div class="progress-bar"><div class="progress-fill" style="width:${j.progress}%"></div></div>
    </div>`).join('');
  renderSelectedJob();
}

window.selectJob = (id) => {
  state.selectedJobId = id;
  refreshJobs();
};

function renderSelectedJob() {
  const job = state.jobs.find((j) => j.id === state.selectedJobId);
  const banner = document.getElementById('jobHeaderBanner');
  const list = document.getElementById('findingsList');
  if (!job || !job.resultJson) {
    banner.textContent = job ? `Job ${job.id}: ${job.status} (${job.currentStep || ''})` : 'Select or run a scan.';
    list.innerHTML = '';
    return;
  }
  const out = job.resultJson;
  banner.innerHTML = `
    <div class="finding-top">
      <div><strong>Verdict:</strong> ${out.verdict.toUpperCase()} | <strong>Merge Gate:</strong> ${out.merge_gate.passed ? 'PASS' : 'BLOCKED'} (${out.merge_gate.blockers_count} Critical, ${out.merge_gate.high_count} High)</div>
      <div class="finding-actions">
        <button class="btn btn-sm btn-secondary" onclick="copyReportMd('${job.id}')">Copy MD</button>
        <button class="btn btn-sm btn-secondary" onclick="exportJobMd('${job.id}')">Save .md</button>
        <button class="btn btn-sm btn-primary" onclick="copyAgentPrompt('${job.id}')">Copy Prompt for AI Agent</button>
      </div>
    </div>
    <div class="muted" style="margin-top:6px">${escapeHtml(out.summary)}</div>`;

  list.innerHTML = out.findings.map((f) => `
    <div class="finding-card sev-${f.severity}">
      <div class="finding-top">
        <strong>[${f.severity.toUpperCase()}] ${escapeHtml(f.title)}</strong>
        <span class="pill pill-muted">${f.status} · ${Math.round(f.confidence * 100)}%</span>
      </div>
      <div class="finding-meta">
        <code>${escapeHtml(f.file)}:${f.line_start}${f.line_end !== f.line_start ? '-' + f.line_end : ''}</code>
        · Category: <b>${f.category}</b> · Blast Risk: <b>${f.blast_radius.risk_score}/100</b>
        ${f.blast_radius.direct_callers.length ? `· Callers: ${escapeHtml(f.blast_radius.direct_callers.slice(0, 2).join(', '))}` : ''}
      </div>
      <div style="font-size:13px">${escapeHtml(f.body)}</div>
      <div style="font-size:12px;margin-top:6px;color:#93c5fd"><b>Fix:</b> ${escapeHtml(f.recommendation)}</div>
      ${f.patch_suggestion ? `<pre class="code-block">${escapeHtml(f.patch_suggestion)}</pre>` : ''}
      <div class="finding-actions">
        <button class="btn btn-sm btn-secondary" onclick="autofixFinding('${f.id}')">Auto-Fix (Worktree)</button>
        <button class="btn btn-sm btn-ghost" onclick="revalidateAction(['${f.id}'])">Revalidate</button>
      </div>
    </div>`).join('');
}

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

window.generateDocsAction = async () => {
  if (!state.selectedRepoId) return openOnboardingWizard(2);
  const docs = await api('/api/docs/generate', { method: 'POST', body: JSON.stringify({ repoId: state.selectedRepoId }) });
  document.getElementById('docsOutput').innerHTML = `
    <div class="card"><h4>ARCHITECTURE.md</h4><pre class="code-block">${escapeHtml(docs.architectureMd || '')}</pre></div>
    <div class="card"><h4>API_CATALOG.md</h4><pre class="code-block">${escapeHtml(docs.apiCatalogMd || '')}</pre></div>
    <div class="card"><h4>DATABASE_ERD.md</h4><pre class="code-block">${escapeHtml(docs.databaseErdMd || '')}</pre></div>
    <div class="card"><h4>RBAC_MATRIX.md</h4><pre class="code-block">${escapeHtml(docs.rbacMatrixMd || '')}</pre></div>`;
};

window.loadGraph = async () => {
  if (!state.selectedRepoId) return;
  const g = await api(`/api/graph/${state.selectedRepoId}`);
  document.getElementById('graphStats').textContent = `${g.nodes.length} AST nodes · ${g.edges.length} edges · ${g.slices.length} slices`;
  document.getElementById('slicesContainer').innerHTML = g.slices.map((s) => `
    <div class="card"><strong>${escapeHtml(s.name)}</strong><div class="muted">Risk: ${s.riskScore}/100 · ${s.status}</div></div>`).join('');
  document.getElementById('graphContainer').innerHTML = g.nodes.slice(0, 30).map((n) => `
    <div class="list-item"><code>${escapeHtml(n.kind)}</code> <b>${escapeHtml(n.name)}</b> <span class="muted">${escapeHtml(n.file)}:${n.lineStart}</span></div>`).join('');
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

window.loadBridgePlatforms = async () => {
  const { platforms } = await api('/api/bridge/detect');
  document.getElementById('bridgeList').innerHTML = platforms.map((p) => `
    <div class="card">
      <div class="finding-top">
        <strong>${escapeHtml(p.displayName)}</strong>
        <span class="pill ${p.configured ? 'pill-ok' : p.detected ? 'pill-accent' : 'pill-muted'}">${p.configured ? 'Connected' : p.detected ? 'Detected' : 'Not Found'}</span>
      </div>
      <div class="muted" style="margin-top:6px;word-break:break-all">${escapeHtml(p.configPath)}</div>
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
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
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
