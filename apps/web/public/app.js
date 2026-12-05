const state = {
  lang: 'en',
  repos: [],
  selectedRepoId: null,
  jobs: [],
  selectedJobId: null
};

const I18N = {
  en: {
    appTitle: 'CodePulse',
    appSub: 'Hybrid AST+SAST & Closed-Loop Verification',
    wizardBtn: '2-Min Setup',
    projects: 'Repositories',
    quickActions: 'Quick Actions',
    liveQueue: 'Parallel Queue',
    btnReviewLocal: 'Review Local',
    btnAdversarial: 'Adversarial',
    btnScanMain: 'Scan Main',
    btnDocs: 'Gen Docs',
    btnRevalidate: 'Revalidate Fixes',
    btnPollGithub: 'Sync / Poll GitHub Now',
    tabFindings: 'Findings & Code',
    tabGraph: 'Blast Radius Graph',
    tabMainAudit: 'Main Audit',
    tabDocs: 'Project Docs',
    tabRules: 'Rules & Output Routing',
    tabBridge: 'Agent Bridge (MCP)',
    quickDials: 'Quick Dials',
    commanderTitle: 'Natural Chat Commander',
    connectAgents: 'Connect My Agents (1-Click)',
    refreshGraph: 'Refresh AST Graph',
    outputRoutingTitle: 'Automated Markdown (.md) & GitHub Routing'
  },
  ar: {
    appTitle: 'CodePulse',
    appSub: 'تحليل هجين AST+SAST وحلقة تحقق مغلقة',
    wizardBtn: 'إعداد دقيقتين',
    projects: 'المستودعات',
    quickActions: 'إجراءات سريعة',
    liveQueue: 'الطابور المتوازي',
    btnReviewLocal: 'مراجعة المحلي',
    btnAdversarial: 'فحص هجومي',
    btnScanMain: 'فحص main',
    btnDocs: 'توليد التوثيق',
    btnRevalidate: 'إعادة التحقق',
    btnPollGithub: 'مزامنة وفحص GitHub الآن',
    tabFindings: 'النتائج والكود',
    tabGraph: 'رسم نطاق التأثير',
    tabMainAudit: 'تدقيق main',
    tabDocs: 'توثيق المشروع',
    tabRules: 'القواعد وحفظ التقارير',
    tabBridge: 'جسر الوكلاء (MCP)',
    quickDials: 'إعدادات سريعة',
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
document.getElementById('onboardingBtn').onclick = () => document.getElementById('repoModal').showModal();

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
  pill.textContent = `AI: ${h.aiProvider}/${h.aiModel} ${h.aiConfigured ? '✓' : '(SAST-only)'}`;
  pill.className = `pill ${h.aiConfigured ? 'pill-ok' : 'pill-muted'}`;
  document.getElementById('queuePill').textContent = `Queue: ${h.activeJobs}/${h.concurrency}`;
  document.getElementById('queueCounter').textContent = `${h.activeJobs}/${h.concurrency}`;
}

async function refreshRepos() {
  const { repos } = await api('/api/repos');
  state.repos = repos;
  if (!state.selectedRepoId && repos.length > 0) state.selectedRepoId = repos[0].id;
  const el = document.getElementById('repoList');
  el.innerHTML = repos.length === 0
    ? '<div class="muted">No repositories connected yet. Click + Connect.</div>'
    : repos.map((r) => `
      <div class="list-item ${r.id === state.selectedRepoId ? 'active' : ''}" onclick="selectRepo('${r.id}')">
        <strong>${escapeHtml(r.name)}</strong>
        <div class="muted">${escapeHtml(r.localPath || `${r.githubOwner}/${r.githubRepo}`)}</div>
      </div>`).join('');
}

window.selectRepo = async (id) => {
  state.selectedRepoId = id;
  await refreshRepos();
  await loadOutputRule();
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
  if (!state.selectedRepoId) return alert('Connect a repository first.');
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
  if (!state.selectedRepoId) return alert('Connect a repository first.');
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
  document.getElementById('dialModel').value = s.model || 'gemini-2.5-pro';
  document.getElementById('vaultStatus').textContent =
    `AI Key: ${s.hasApiKey ? s.maskedKey : 'Not set'} · GitHub PAT: ${s.hasGithubToken ? s.maskedGithubToken : 'Not set'} · Poller: ${s.pollerActive ? 'Active' : 'Idle'}`;
};

window.saveAiSettings = async () => {
  const res = await api('/api/settings/secrets', {
    method: 'POST',
    body: JSON.stringify({
      provider: document.getElementById('dialProvider').value,
      model: document.getElementById('dialModel').value,
      apiKey: document.getElementById('dialApiKey').value || undefined,
      githubToken: document.getElementById('dialGithubToken').value || undefined
    })
  });
  document.getElementById('dialApiKey').value = '';
  document.getElementById('dialGithubToken').value = '';
  await Promise.all([refreshHealth(), loadSettings()]);
  if (!res.ok && res.error) alert(res.error);
};

window.pollGithubNow = async () => {
  const res = await api('/api/github/poll-now', { method: 'POST', body: '{}' });
  if (res.error) {
    alert(res.error);
    return;
  }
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
  await Promise.all([refreshHealth(), refreshRepos(), refreshJobs(), loadBridgePlatforms(), loadOutputRule(), loadSettings()]);
}

applyLang();
refreshAll();
connectWs();
