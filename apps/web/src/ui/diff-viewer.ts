import { api, showToast, withButtonLoading } from './api';
import { escapeHtml, state, type FindingItem } from './types';

interface DiffLineEntry {
  line: number;
  text: string;
  changed?: boolean;
  highlight?: boolean;
}

interface SplitDiffResponse {
  file: string;
  vscodeUri?: string;
  cursorUri?: string;
  startLine: number;
  highlightStart: number;
  highlightEnd: number;
  beforeLines: DiffLineEntry[];
  afterLines: DiffLineEntry[];
  patchSuggestion: string | null;
  archeology?: { commitSha: string; ageDays: number; author: string; summary: string } | null;
  finding?: FindingItem;
}

function highlightCodeHtml(raw: string): string {
  let html = escapeHtml(raw);
  html = html.replace(/(\/\/.*$|#.*$)/g, '<span class="tok-comment">$1</span>');
  html = html.replace(/(&#39;[^&#]*&#39;|&quot;[^&]*&quot;)/g, '<span class="tok-str">$1</span>');
  html = html.replace(/\b(export|import|from|async|await|function|const|let|return|if|else|try|catch|throw|class|def|func|SELECT|FROM|WHERE)\b/g, '<span class="tok-kw">$1</span>');
  return html;
}

export function renderInlinePatchPreview(patchText: string, mode: string): string {
  const lines = String(patchText || '').split(/\r?\n/);
  if (mode === 'split') {
    const left: string[] = [];
    const right: string[] = [];
    lines.forEach((l, i) => {
      if (l.startsWith('-')) left.push(`<div class="diff-row diff-line-del"><span class="diff-ln">${i + 1}</span><span>${highlightCodeHtml(l)}</span></div>`);
      else if (l.startsWith('+')) right.push(`<div class="diff-row diff-line-add"><span class="diff-ln">${i + 1}</span><span>${highlightCodeHtml(l)}</span></div>`);
      else {
        const row = `<div class="diff-row"><span class="diff-ln">${i + 1}</span><span>${highlightCodeHtml(l)}</span></div>`;
        left.push(row);
        right.push(row);
      }
    });
    return `<div class="diff-panel diff-split-grid"><div class="diff-col">${left.join('')}</div><div class="diff-col">${right.join('')}</div></div>`;
  }
  return `<div class="diff-panel">${lines
    .map((l, i) => {
      const cls = l.startsWith('+') ? 'diff-line-add' : l.startsWith('-') ? 'diff-line-del' : '';
      return `<div class="diff-row ${cls}"><span class="diff-ln">${i + 1}</span><span>${highlightCodeHtml(l)}</span></div>`;
    })
    .join('')}</div>`;
}

let currentDiffPayload: SplitDiffResponse | null = null;
let diffModalMode: 'split' | 'unified' | 'autofix' = 'split';
let collapseCleanLines = false;

function renderDiffBody(): void {
  const container = document.getElementById('splitDiffBody');
  if (!container || !currentDiffPayload) return;
  const d = currentDiffPayload;

  if (diffModalMode === 'autofix') {
    if (!d.patchSuggestion) {
      container.innerHTML = '<div class="card muted">No automated patch proposal generated for this finding yet — click Apply to Worktree to synthesize one via AI/deterministic fixer.</div>';
      return;
    }
    container.innerHTML = `
      <div class="card-header" style="margin-bottom:6px">
        <span class="pill pill-accent">Proposed Auto-Fix Patch Preview (Side-by-Side)</span>
      </div>
      ${renderInlinePatchPreview(d.patchSuggestion, 'split')}`;
    return;
  }

  const filterFn = (entry: DiffLineEntry) => {
    if (!collapseCleanLines) return true;
    return Math.abs(entry.line - d.highlightStart) <= 3 || entry.highlight || entry.changed;
  };

  if (diffModalMode === 'unified') {
    const rows = d.afterLines
      .filter(filterFn)
      .map((l) => {
        const cls = l.highlight ? 'diff-line-hl' : l.changed ? 'diff-line-add' : '';
        const pin =
          l.line === d.highlightStart && d.finding
            ? `<div class="diff-inline-pin"><span><strong>${escapeHtml(d.finding.severity.toUpperCase())}</strong> · ${escapeHtml(d.finding.title)}</span><span class="muted">${escapeHtml(d.finding.recommendation)}</span></div>`
            : '';
        return `<div class="diff-row ${cls}"><span class="diff-ln">${l.line}</span><span>${highlightCodeHtml(l.text)}</span></div>${pin}`;
      });
    container.innerHTML = `<div class="diff-panel">${rows.join('') || '<div class="muted" style="padding:12px">Source lines unavailable.</div>'}</div>`;
    return;
  }

  const leftRows = d.beforeLines.filter(filterFn).map((l) => {
    const cls = l.changed ? 'diff-line-del' : '';
    return `<div class="diff-row ${cls}"><span class="diff-ln">${l.line}</span><span>${highlightCodeHtml(l.text)}</span></div>`;
  });
  const rightRows = d.afterLines.filter(filterFn).map((l) => {
    const cls = l.highlight ? 'diff-line-hl' : l.changed ? 'diff-line-add' : '';
    const pin =
      l.line === d.highlightStart && d.finding
        ? `<div class="diff-inline-pin"><span><strong>${escapeHtml(d.finding.severity.toUpperCase())}</strong> · ${escapeHtml(d.finding.title)}</span><span class="muted">${escapeHtml(d.finding.recommendation)}</span></div>`
        : '';
    return `<div class="diff-row ${cls}"><span class="diff-ln">${l.line}</span><span>${highlightCodeHtml(l.text)}</span></div>${pin}`;
  });

  container.innerHTML = `
    <div class="diff-panel diff-split-grid">
      <div class="diff-col">
        <div class="diff-col-hdr">Before (HEAD / Base)</div>
        ${leftRows.join('') || '<div class="muted" style="padding:10px">No base lines</div>'}
      </div>
      <div class="diff-col">
        <div class="diff-col-hdr">After (Working Tree / PR)</div>
        ${rightRows.join('') || '<div class="muted" style="padding:10px">No working lines</div>'}
      </div>
    </div>`;
}

export async function openSplitDiffModal(findingId: string, btnEl?: HTMLElement | null): Promise<void> {
  const dlg = document.getElementById('splitDiffModal') as HTMLDialogElement | null;
  if (!dlg) return;

  await withButtonLoading(btnEl, async () => {
    const data = await api<SplitDiffResponse>(`/api/findings/${encodeURIComponent(findingId)}/diff`);
    currentDiffPayload = data;
    diffModalMode = 'split';
    collapseCleanLines = false;

    const titleEl = document.getElementById('splitDiffTitle');
    if (titleEl) {
      const arch = data.archeology ? ` · Blame ${data.archeology.commitSha} (${data.archeology.ageDays}d ago by ${data.archeology.author})` : '';
      titleEl.textContent = `${data.file}:${data.highlightStart}${arch}`;
    }

    const ideLinks = document.getElementById('splitDiffIdeLinks');
    if (ideLinks) {
      ideLinks.innerHTML = `
        ${data.vscodeUri ? `<a class="btn btn-sm btn-ghost" href="${escapeHtml(data.vscodeUri)}">Open in VS Code</a>` : ''}
        ${data.cursorUri ? `<a class="btn btn-sm btn-ghost" href="${escapeHtml(data.cursorUri)}">Open in Cursor</a>` : ''}
        <button type="button" class="btn btn-sm btn-secondary" onclick="autofixFinding('${escapeHtml(findingId)}', this)">Apply to Worktree</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="revalidateFromDiff('${escapeHtml(findingId)}', this)">Test Fix & Verify</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick="generateTestsForFinding('${escapeHtml(data.file)}', '${escapeHtml(findingId)}', this)">Generate Unit Test</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick="suppressToBaseline('${escapeHtml(findingId)}', this)">Suppress to Baseline</button>`;
    }

    const proofSlot = document.getElementById('splitDiffProofSlot');
    if (proofSlot) proofSlot.innerHTML = '';

    renderDiffBody();
    dlg.showModal();
  });
}

export function setSplitDiffMode(mode: 'split' | 'unified' | 'autofix'): void {
  diffModalMode = mode;
  document.querySelectorAll('.diff-mode-tab').forEach((el) => {
    el.classList.toggle('active', (el as HTMLElement).dataset.diffmode === mode);
  });
  renderDiffBody();
}

export function toggleCollapseCleanLines(): void {
  collapseCleanLines = !collapseCleanLines;
  renderDiffBody();
}

export async function revalidateFromDiff(findingId: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{ verifiedFixedIds?: string[]; stillOpenIds?: string[]; output?: { summary?: string } }>('/api/revalidate', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, baseScanId: state.selectedJobId, findingIds: [findingId] })
    });
    const fixed = res.verifiedFixedIds?.includes(findingId);
    const proof = document.getElementById('splitDiffProofSlot');
    if (proof) {
      proof.innerHTML = fixed
        ? `<div class="banner pill-ok">Before: <b>FAIL</b> → After Revalidation: <b>VERIFIED GREEN ✓</b></div>`
        : `<div class="banner pill-warn">Verification status: <b>STILL OPEN</b> — apply fix to working tree or run Auto-Fix first.</div>`;
    }
    showToast(fixed ? 'ok' : 'info', fixed ? 'Fix verified green!' : 'Finding still reproduces locally.');
  });
}

export async function suppressToBaseline(findingId: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  const reason = prompt('Team Baseline suppression reason (committed in .codepulse/baseline.json):', 'Accepted risk / mitigated externally');
  if (reason === null) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{ ok?: boolean; error?: string }>(`/api/baseline/${encodeURIComponent(state.selectedRepoId!)}/suppress`, {
      method: 'POST',
      body: JSON.stringify({ findingId, reason })
    });
    if (res.error) return showToast('err', res.error);
    if (state.selectedJobId) delete state.fullJobCache[state.selectedJobId];
    showToast('ok', 'Suppressed cleanly to signed .codepulse/baseline.json');
    const win = window as unknown as { refreshJobs?: () => Promise<void> };
    if (win.refreshJobs) await win.refreshJobs();
  });
}
