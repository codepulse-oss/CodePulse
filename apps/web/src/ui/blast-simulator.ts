import { api, showToast, withButtonLoading } from './api';
import { escapeHtml, state } from './types';

interface GraphFileRenderNode {
  id: string;
  label: string;
  fullFile: string;
  syms: Array<{ id: string; file: string; kind: string; name: string; lineStart: number; lineEnd: number }>;
  x: number;
  y: number;
}

let renderedNodes: GraphFileRenderNode[] = [];
let simulatedFiles = new Set<string>();

export function zoomGraph(factor: number): void {
  state.graphZoom = Math.max(0.4, Math.min(2.6, state.graphZoom * factor));
  renderGraphSvg();
}

export function resetGraphZoom(): void {
  state.graphZoom = 1;
  state.graphPanX = 0;
  state.graphPanY = 0;
  simulatedFiles.clear();
  renderGraphSvg();
}

export async function loadGraph(btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  const run = async () => {
    const g = await api(`/api/graph/${state.selectedRepoId}`);
    state.graphData = { nodes: g.nodes || [], edges: g.edges || [], slices: g.slices || [] };
    const stEl = document.getElementById('graphStats');
    if (stEl) {
      stEl.textContent = `${state.graphData.nodes.length} nodes · ${state.graphData.edges.length} edges · ${state.graphData.slices.length} slices`;
    }
    renderGraphSvg();
  };
  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
}

export function renderGraphSvg(): void {
  const wrap = document.getElementById('graphContainer');
  if (!wrap) return;
  const filter = ((document.getElementById('graphSearchInput') as HTMLInputElement | null)?.value || '').toLowerCase();
  const filesMap = new Map<string, GraphFileRenderNode['syms']>();

  for (const n of state.graphData.nodes) {
    if (filter && !n.file.toLowerCase().includes(filter) && !n.name.toLowerCase().includes(filter)) continue;
    const arr = filesMap.get(n.file) || [];
    arr.push(n);
    filesMap.set(n.file, arr);
  }

  const fileNodes: GraphFileRenderNode[] = Array.from(filesMap.entries())
    .slice(0, 28)
    .map(([file, syms], idx) => ({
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
  const edgeSvg: string[] = [];
  for (const e of state.graphData.edges.slice(0, 120)) {
    const src = posMap.get(e.file);
    const dst = fileNodes.find((fn) => fn.syms.some((s) => s.name === e.targetName));
    if (src && dst && src.id !== dst.id) {
      const highlighted = simulatedFiles.has(src.fullFile) || simulatedFiles.has(dst.fullFile);
      edgeSvg.push(
        `<line x1="${src.x + 85}" y1="${src.y + 22}" x2="${dst.x + 85}" y2="${dst.y + 22}" stroke="${highlighted ? 'var(--amber)' : 'var(--border-strong)'}" stroke-width="${highlighted ? '2.2' : '1.4'}" />`
      );
    }
  }

  const cachedJob = (state.selectedJobId && state.fullJobCache[state.selectedJobId]) || state.jobs.find((j) => j.id === state.selectedJobId);
  const jobFindings = cachedJob?.resultJson?.findings || [];
  const nodeSvg = fileNodes
    .map((n, i) => {
      const fCount = jobFindings.filter((f) => f.file === n.fullFile).length;
      const isSim = simulatedFiles.has(n.fullFile);
      const stroke = isSim ? 'var(--amber)' : fCount > 0 ? 'var(--red)' : 'var(--accent)';
      const fill = isSim ? 'rgba(210, 153, 34, 0.16)' : fCount > 0 ? 'rgba(248, 81, 73, 0.12)' : 'var(--surface)';
      return `
      <g class="graph-node" transform="translate(${n.x}, ${n.y})" onclick="inspectGraphNode(${i})">
        <rect width="175" height="44" fill="${fill}" stroke="${stroke}" />
        <text x="10" y="18">${escapeHtml(n.label.slice(0, 22))}</text>
        <text x="10" y="34" fill="var(--muted)" font-size="10">${n.syms.length} syms${fCount ? ` · ${fCount} findings` : ''}</text>
      </g>`;
    })
    .join('');

  renderedNodes = fileNodes;
  wrap.innerHTML = `
    <svg id="blastSvg" viewBox="${-state.graphPanX} ${-state.graphPanY} ${Math.round(900 / state.graphZoom)} ${Math.round(640 / state.graphZoom)}">
      ${edgeSvg.join('')}
      ${nodeSvg}
    </svg>`;
}

export function inspectGraphNode(idx: number): void {
  const n = renderedNodes[idx];
  const body = document.getElementById('graphInspectorBody');
  if (!n || !body) return;
  const callers = state.graphData.edges.filter((e) => n.syms.some((s) => s.name === e.targetName)).slice(0, 10);
  body.innerHTML = `
    <div class="mono" style="margin-bottom:8px;color:var(--accent)">${escapeHtml(n.fullFile)}</div>
    <div class="row-gap" style="margin-bottom:8px">
      <button type="button" class="btn btn-sm btn-primary" onclick="simulateGraphImpact('${escapeHtml(n.fullFile)}', this)">Simulate Impact</button>
    </div>
    <div id="whatIfResult"></div>
    <div class="muted"><strong>Symbols (${n.syms.length}):</strong></div>
    <ul style="padding-left:16px;font-size:11px;margin:4px 0 8px">
      ${n.syms.slice(0, 12).map((s) => `<li><code>${escapeHtml(s.kind)} ${escapeHtml(s.name)}:${s.lineStart}</code></li>`).join('')}
    </ul>
    <div class="muted"><strong>Incoming Edges (${callers.length}):</strong></div>
    <ul style="padding-left:16px;font-size:11px;margin:4px 0">
      ${callers.map((c) => `<li><code>${escapeHtml(c.file)}:${c.line}</code></li>`).join('') || '<li>None indexed</li>'}
    </ul>`;
}

export async function simulateGraphImpact(file: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const sim = await api<{
      riskScore: number;
      dependents: string[];
      affectedTests: string[];
      affectedRoutes: Array<{ file: string; route: string; line: number }>;
    }>(`/api/graph/${encodeURIComponent(state.selectedRepoId!)}/simulate?file=${encodeURIComponent(file)}`);

    simulatedFiles = new Set([file, ...(sim.dependents || [])]);
    renderGraphSvg();

    const slot = document.getElementById('whatIfResult');
    if (slot) {
      const testsJson = JSON.stringify(sim.affectedTests || []);
      slot.innerHTML = `
        <div class="card form-stack" style="margin-bottom:8px;border-color:var(--amber)">
          <div class="card-header">
            <strong>What-If Impact Simulation</strong>
            <span class="pill ${sim.riskScore >= 60 ? 'pill-danger' : 'pill-warn'}">Risk ${sim.riskScore}/100</span>
          </div>
          <div class="muted">Dependents: <b>${sim.dependents.length}</b> · Routes: <b>${sim.affectedRoutes.length}</b> · Affected Tests: <b>${sim.affectedTests.length}</b></div>
          ${sim.affectedRoutes.length > 0 ? `<div class="mono" style="font-size:10.5px">${sim.affectedRoutes.map((r) => escapeHtml(r.route)).join(', ')}</div>` : ''}
          <button type="button" class="btn btn-sm btn-secondary" onclick='runAffectedTestsUi(${escapeHtml(testsJson)}, this)'>Run Affected Tests</button>
          <pre id="affectedTestsOut" class="code-block hidden" style="max-height:140px"></pre>
        </div>`;
    }
  });
}

export async function runAffectedTestsUi(testFiles: string[], btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{ passed: boolean; durationMs: number; output: string }>('/api/testing/run-affected', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, testFiles })
    });
    const outEl = document.getElementById('affectedTestsOut');
    if (outEl) {
      outEl.classList.remove('hidden');
      outEl.textContent = res.output || (res.passed ? 'All tests passed.' : 'Tests failed.');
    }
    showToast(res.passed ? 'ok' : 'err', `${res.passed ? 'Passed' : 'Failed'} affected test run (${res.durationMs}ms).`);
  });
}
