import { Position, getBezierPath } from '@xyflow/system';
import { api, showToast, withButtonLoading } from './api';
import { logToRunnerTerminal } from './terminal-runner';
import { escapeHtml, state } from './types';

interface GraphFileRenderNode {
  id: string;
  label: string;
  fullFile: string;
  cluster: string;
  syms: Array<{ id: string; file: string; kind: string; name: string; lineStart: number; lineEnd: number }>;
  x: number;
  y: number;
}

let renderedNodes: GraphFileRenderNode[] = [];
let simulatedFiles = new Set<string>();
let archSummaryHtml = '';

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
    const [g, arch, pr] = await Promise.all([
      api(`/api/graph/${state.selectedRepoId}`),
      api(`/api/graph/${state.selectedRepoId}/architecture`).catch(() => ({ cycles: [], violations: [] })),
      api(`/api/graph/${state.selectedRepoId}/pagerank`).catch(() => ({ ranked: [] }))
    ]);
    state.graphData = { nodes: g.nodes || [], edges: g.edges || [], slices: g.slices || [] };
    const cycles = (arch.cycles || []) as Array<{ cycle: string[] }>;
    const violations = (arch.violations || []) as Array<{ ruleName: string; message: string }>;
    const topRanked = ((pr.ranked || []) as Array<{ file: string; normalizedScore: number }>).slice(0, 5);
    const stEl = document.getElementById('graphStats');
    if (stEl) {
      stEl.textContent = `${state.graphData.nodes.length} nodes · ${state.graphData.edges.length} edges · ${cycles.length} cycles · ${violations.length} layer alerts`;
    }
    archSummaryHtml = `
      <div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px">
        <div class="muted"><strong>PageRank Centrality Hubs:</strong></div>
        <div class="mono" style="font-size:10.5px;margin-top:4px">${topRanked.map((r) => `${escapeHtml(r.file)} (${r.normalizedScore})`).join('<br/>') || 'None yet'}</div>
        ${
          violations.length > 0
            ? `<div style="margin-top:8px;color:var(--red)"><strong>Architecture Alerts (${violations.length}):</strong><div class="mono" style="font-size:10.5px">${violations.slice(0, 5).map((v) => escapeHtml(v.message)).join('<br/>')}</div></div>`
            : '<div class="muted" style="margin-top:6px;color:var(--green)">0 circular/layer boundary violations</div>'
        }
      </div>`;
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

  // Group files cleanly by top-level directory cluster (xyflow cluster lanes)
  const fileNodes: GraphFileRenderNode[] = Array.from(filesMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 28)
    .map(([file, syms], idx) => ({
      id: file,
      label: file.split('/').pop() || file,
      fullFile: file,
      cluster: file.split('/').slice(0, 2).join('/') || 'root',
      syms,
      x: 40 + (idx % 4) * 215,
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
      const [pathD] = getBezierPath({
        sourceX: src.x + 175,
        sourceY: src.y + 22,
        sourcePosition: Position.Right,
        targetX: dst.x,
        targetY: dst.y + 22,
        targetPosition: Position.Left
      });
      edgeSvg.push(
        `<path d="${pathD}" fill="none" stroke="${highlighted ? 'var(--amber)' : 'var(--border-strong)'}" stroke-width="${highlighted ? '2.4' : '1.4'}" ${highlighted ? 'class="sim-pulse-edge" stroke-dasharray="6 4"' : ''} />`
      );
    }
  }

  const cachedJob =
    (state.selectedJobId && state.fullJobCache[state.selectedJobId]) || state.jobs.find((j) => j.id === state.selectedJobId);
  const jobFindings = cachedJob?.resultJson?.findings || [];
  const nodeSvg = fileNodes
    .map((n, i) => {
      const fCount = jobFindings.filter((f) => f.file === n.fullFile).length;
      const isSim = simulatedFiles.has(n.fullFile);
      const stroke = isSim ? 'var(--amber)' : fCount > 0 ? 'var(--red)' : 'var(--accent)';
      const fill = isSim ? 'rgba(210, 153, 34, 0.16)' : fCount > 0 ? 'rgba(248, 81, 73, 0.12)' : 'var(--surface)';
      return `
      <g class="graph-node" transform="translate(${n.x}, ${n.y})" onclick="inspectGraphNode(${i})">
        <rect width="178" height="46" rx="6" fill="${fill}" stroke="${stroke}" />
        <text x="10" y="18">${escapeHtml(n.label.slice(0, 22))}</text>
        <text x="10" y="34" fill="var(--muted)" font-size="10">${escapeHtml(n.cluster.slice(0, 14))} · ${n.syms.length} syms${fCount ? ` · ${fCount}!` : ''}</text>
      </g>`;
    })
    .join('');

  // Interactive corner Minimap preview
  const minimapRects = fileNodes
    .map((n) => {
      const color = simulatedFiles.has(n.fullFile) ? 'var(--amber)' : 'var(--accent)';
      return `<rect x="${Math.round(n.x * 0.14)}" y="${Math.round(n.y * 0.14)}" width="22" height="6" rx="2" fill="${color}" opacity="0.85" />`;
    })
    .join('');

  renderedNodes = fileNodes;
  wrap.innerHTML = `
    <div style="position:relative;width:100%;height:100%">
      <svg id="blastSvg" viewBox="${-state.graphPanX} ${-state.graphPanY} ${Math.round(900 / state.graphZoom)} ${Math.round(640 / state.graphZoom)}">
        ${edgeSvg.join('')}
        ${nodeSvg}
      </svg>
      <div class="graph-minimap" title="AST Topology Minimap">
        <svg width="136" height="86" viewBox="0 0 136 86">${minimapRects}</svg>
      </div>
    </div>`;

  const body = document.getElementById('graphInspectorBody');
  if (body && body.textContent?.includes('Click any node')) {
    body.innerHTML = `Click any node to simulate blast radius.${archSummaryHtml}`;
  }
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
    <div><strong>Callers:</strong> ${callers.map((c) => escapeHtml(`${c.file}:${c.line}`)).join(', ') || 'None'}</div>
    <div style="margin-top:6px"><strong>Symbols:</strong> ${n.syms.map((s) => escapeHtml(`${s.kind}:${s.name}`)).join(', ')}</div>
    <div id="whatIfSimResults" class="form-stack" style="margin-top:10px"></div>
    ${archSummaryHtml}`;
}

export async function simulateGraphImpact(file: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{
      riskScore: number;
      dependents: string[];
      affectedTests: string[];
      affectedRoutes: Array<{ file: string; route: string; line: number }>;
    }>(`/api/graph/${encodeURIComponent(state.selectedRepoId!)}/simulate?file=${encodeURIComponent(file)}`);

    simulatedFiles = new Set([file, ...(res.dependents || [])]);
    renderGraphSvg();

    const out = document.getElementById('whatIfSimResults');
    if (out) {
      const testsJson = JSON.stringify(res.affectedTests || []);
      out.innerHTML = `
        <div class="card" style="padding:8px">
          <div class="finding-top"><strong>Blast Impact Score</strong><span class="pill ${res.riskScore >= 60 ? 'pill-danger' : 'pill-warn'}">${res.riskScore}/100</span></div>
          <div class="muted" style="margin-top:4px">${res.dependents.length} dependent file(s) · ${res.affectedRoutes.length} exposed route(s) · ${res.affectedTests.length} unit test file(s)</div>
          ${res.affectedRoutes.length ? `<div class="mono" style="margin-top:4px;font-size:10.5px">Routes: ${res.affectedRoutes.map((r) => escapeHtml(r.route)).join(', ')}</div>` : ''}
          <div style="margin-top:8px">
            <button type="button" class="btn btn-xs btn-primary" onclick='runAffectedTestsUi(${escapeHtml(testsJson)}, this)'>Run Affected Tests</button>
          </div>
          <div id="affectedTestRunOut" class="mono muted" style="margin-top:6px;white-space:pre-wrap"></div>
        </div>`;
    }
    showToast('info', `Simulated impact across ${res.dependents.length + 1} files.`);
  });
}

export async function runAffectedTestsUi(testFiles: string[], btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{ passed: boolean; exitCode: number; durationMs: number; output: string }>('/api/testing/run-affected', {
      method: 'POST',
      body: JSON.stringify({ repoId: state.selectedRepoId, testFiles })
    });
    logToRunnerTerminal(
      `Run Affected Tests (${res.passed ? 'PASS' : 'FAIL'} · ${res.durationMs}ms)`,
      res.output || '',
      !res.passed
    );
    const outEl = document.getElementById('affectedTestRunOut');
    if (outEl) {
      outEl.textContent = `[exit ${res.exitCode} · ${res.durationMs}ms]\n${res.output || 'Done'}`;
      outEl.style.color = res.passed ? 'var(--green)' : 'var(--red)';
    }
    showToast(res.passed ? 'ok' : 'err', res.passed ? `Affected tests passed (${res.durationMs}ms).` : `Test run failed (exit ${res.exitCode}).`);
  });
}
