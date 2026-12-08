import { Position, getBezierPath } from '@xyflow/system';
import * as dagre from '@dagrejs/dagre';
import { DirectedGraph } from 'graphology';
import circular from 'graphology-layout/circular';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import Sigma from 'sigma';
import { api, showToast, withButtonLoading } from './api';
import { logToRunnerTerminal, setLastRunnerCommand } from './terminal-runner';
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
let cycleEdgeKeys = new Set<string>();
let selectedNodeFile: string | null = null;
let graphEdgeFilter: 'all' | 'callers' | 'callees' | 'tests' | 'delta' = 'all';
let graphViewMode: 'dagre' | 'sigma' = 'dagre';
let activeSigmaRenderer: Sigma | null = null;
let graphDeltaBrokenFiles = new Set<string>();
let graphDeltaSummaryHtml = '';
let archSummaryHtml = '';

function destroyActiveSigma(): void {
  if (activeSigmaRenderer) {
    try {
      activeSigmaRenderer.kill();
    } catch {
      // Ignore WebGL cleanup errors
    }
    activeSigmaRenderer = null;
  }
}

export function setGraphViewMode(mode: 'dagre' | 'sigma'): void {
  graphViewMode = mode;
  document.getElementById('graphViewDagreBtn')?.classList.toggle('btn-primary', mode === 'dagre');
  document.getElementById('graphViewDagreBtn')?.classList.toggle('btn-ghost', mode !== 'dagre');
  document.getElementById('graphViewSigmaBtn')?.classList.toggle('btn-primary', mode === 'sigma');
  document.getElementById('graphViewSigmaBtn')?.classList.toggle('btn-ghost', mode !== 'sigma');
  renderGraphSvg();
}

export function setGraphEdgeFilter(filter: 'all' | 'callers' | 'callees' | 'tests' | 'delta'): void {
  graphEdgeFilter = filter;
  document.querySelectorAll<HTMLElement>('.graph-filter-btn').forEach((b) => {
    b.classList.toggle('btn-primary', b.dataset.gfilter === filter);
    b.classList.toggle('btn-ghost', b.dataset.gfilter !== filter);
  });
  if (filter === 'delta' && state.selectedRepoId) {
    void api<{
      brokenCallers?: Array<{ callerFile: string; callerLine: number; symbolName: string; targetFile: string }>;
      impactedUneditedFiles?: string[];
      newCrossFileEdgesCount?: number;
    }>(`/api/graph/${encodeURIComponent(state.selectedRepoId)}/delta`)
      .then((res) => {
        graphDeltaBrokenFiles = new Set([
          ...(res.impactedUneditedFiles || []),
          ...(res.brokenCallers || []).map((b) => b.callerFile)
        ]);
        graphDeltaSummaryHtml = (res.brokenCallers || []).length
          ? `<div class="card" style="margin-top:8px;padding:8px;border-color:var(--red)"><strong>Graph Delta: ${res.brokenCallers!.length} Broken Caller(s)</strong>${res
              .brokenCallers!.slice(0, 6)
              .map((b) => `<div class="muted mono" style="font-size:11px">${escapeHtml(b.callerFile)}:${b.callerLine} &rarr; removed ${escapeHtml(b.symbolName)}()</div>`)
              .join('')}</div>`
          : `<div class="card muted" style="margin-top:8px;padding:8px">Graph Delta clean: 0 broken callers (${res.newCrossFileEdgesCount ?? 0} new cross-file edges).</div>`;
        const insp = document.getElementById('graphInspectorBody');
        if (insp) insp.innerHTML = graphDeltaSummaryHtml;
        renderGraphSvg();
      })
      .catch(() => renderGraphSvg());
    return;
  }
  renderGraphSvg();
}

export function exportBlastGraph(format: 'svg' | 'png' = 'svg'): void {
  const svgEl = document.getElementById('blastSvg');
  if (!svgEl) {
    showToast('err', 'Graph SVG unavailable yet.');
    return;
  }
  if (!svgEl.getAttribute('xmlns')) svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  let svgText = new XMLSerializer().serializeToString(svgEl);
  if (!svgText.includes('xmlns=')) svgText = svgText.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (format === 'svg') {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'codepulse-ast-flow.svg';
    a.click();
    showToast('ok', 'Exported Flow SVG.');
    return;
  }
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1120;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#11141a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        if (png) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(png);
          a.download = 'codepulse-ast-flow.png';
          a.click();
          showToast('ok', 'Exported Flow PNG.');
        }
      });
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast('err', 'Failed to export Flow PNG.');
  };
  img.src = url;
}

export function zoomGraph(factor: number): void {
  state.graphZoom = Math.max(0.4, Math.min(2.6, state.graphZoom * factor));
  renderGraphSvg();
}

export function resetGraphZoom(): void {
  state.graphZoom = 1;
  state.graphPanX = 0;
  state.graphPanY = 0;
  simulatedFiles.clear();
  selectedNodeFile = null;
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
    cycleEdgeKeys = new Set<string>();
    for (const c of cycles) {
      for (let i = 0; i < (c.cycle || []).length; i++) {
        cycleEdgeKeys.add(`${c.cycle[i]}->${c.cycle[(i + 1) % c.cycle.length]}`);
      }
    }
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
  destroyActiveSigma();
  const filter = ((document.getElementById('graphSearchInput') as HTMLInputElement | null)?.value || '').toLowerCase();
  const filesMap = new Map<string, GraphFileRenderNode['syms']>();

  for (const n of state.graphData.nodes) {
    if (filter && !n.file.toLowerCase().includes(filter) && !n.name.toLowerCase().includes(filter)) continue;
    const arr = filesMap.get(n.file) || [];
    arr.push(n);
    filesMap.set(n.file, arr);
  }

  const cachedJob =
    (state.selectedJobId && state.fullJobCache[state.selectedJobId]) || state.jobs.find((j) => j.id === state.selectedJobId);
  const jobFindings = cachedJob?.resultJson?.findings || [];

  // Whole-Repo 60fps WebGL Map via Sigma + Graphology Circular Seed + ForceAtlas2
  if (graphViewMode === 'sigma') {
    const allEntries = Array.from(filesMap.entries()).sort(([a], [b]) => a.localeCompare(b));
    if (allEntries.length === 0) {
      wrap.innerHTML = '<div class="muted" style="padding:20px">Run a scan to populate the interactive AST graph.</div>';
      return;
    }

    const g = new DirectedGraph();
    const symToFile = new Map<string, string>();
    const palette = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316'];
    const dirList = Array.from(new Set(allEntries.map(([f]) => f.split('/').slice(0, 2).join('/') || 'root')));
    const allRendered: GraphFileRenderNode[] = [];

    for (const [file, syms] of allEntries) {
      const cluster = file.split('/').slice(0, 2).join('/') || 'root';
      const fCount = jobFindings.filter((f) => f.file === file).length;
      const isSim = simulatedFiles.has(file);
      const color = fCount > 0 ? '#f85149' : isSim ? '#d29922' : palette[dirList.indexOf(cluster) % palette.length] || '#3b82f6';
      g.addNode(file, {
        label: file.split('/').pop() || file,
        size: Math.min(18, Math.max(5, 4 + Math.sqrt(syms.length * 2) + fCount * 2)),
        color,
        x: 0,
        y: 0
      });
      allRendered.push({
        id: file,
        label: file.split('/').pop() || file,
        fullFile: file,
        cluster,
        syms,
        x: 0,
        y: 0
      });
      for (const s of syms) {
        if (!symToFile.has(s.name)) symToFile.set(s.name, file);
      }
    }

    let edgeSeq = 0;
    for (const e of state.graphData.edges.slice(0, 1200)) {
      const src = e.file;
      const dst = symToFile.get(e.targetName);
      if (src && dst && src !== dst && g.hasNode(src) && g.hasNode(dst) && !g.hasEdge(src, dst)) {
        const isCycle = cycleEdgeKeys.has(`${src}->${dst}`);
        g.addDirectedEdgeWithKey(`e-${edgeSeq++}`, src, dst, {
          size: isCycle ? 2.2 : 1,
          color: isCycle ? '#f85149' : '#4b5563'
        });
      }
    }

    try {
      circular.assign(g);
      if (g.order >= 2) {
        forceAtlas2.assign(g, {
          iterations: Math.min(120, Math.max(40, g.order * 3)),
          settings: forceAtlas2.inferSettings(g)
        });
      }
    } catch {
      // keep circular seed if graphology layout throws on degenerate inputs
    }

    renderedNodes = allRendered;
    wrap.innerHTML = `
      <div style="position:relative;width:100%;height:100%;min-height:420px">
        <div id="sigmaWebglHost" style="width:100%;height:420px;background:var(--surface);border-radius:8px"></div>
        <div class="pill pill-muted mono" style="position:absolute;top:10px;right:10px;pointer-events:none">Sigma WebGL Map · ${g.order} files · ${g.size} edges</div>
      </div>`;
    const host = document.getElementById('sigmaWebglHost');
    if (host) {
      try {
        activeSigmaRenderer = new Sigma(g, host);
        activeSigmaRenderer.on('clickNode', ({ node }) => {
          const idx = renderedNodes.findIndex((r) => r.fullFile === node);
          if (idx >= 0) inspectGraphNode(idx);
        });
      } catch {
        host.innerHTML = `<div class="muted" style="padding:18px">WebGL unavailable in current viewport — ${g.order} files indexed (${g.size} cross-file edges). Switch to Flow DAG view for SVG drilldown.</div>`;
      }
    }
    return;
  }

  // Focused Flow View arranged cleanly via `@dagrejs/dagre` (fallback grid slots for isolates)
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
  const matchedEdges: Array<{ src: GraphFileRenderNode; dst: GraphFileRenderNode }> = [];
  for (const e of state.graphData.edges.slice(0, 140)) {
    const src = posMap.get(e.file);
    const dst = fileNodes.find((fn) => fn.syms.some((s) => s.name === e.targetName));
    if (src && dst && src.id !== dst.id) {
      matchedEdges.push({ src, dst });
    }
  }

  if (matchedEdges.length > 0) {
    try {
      const dg = new dagre.graphlib.Graph();
      dg.setGraph({ rankdir: 'LR', nodesep: 28, ranksep: 64, marginx: 24, marginy: 24 });
      dg.setDefaultEdgeLabel(() => ({}));
      for (const fn of fileNodes) {
        dg.setNode(fn.id, { width: 178, height: 46 });
      }
      for (const { src, dst } of matchedEdges) {
        dg.setEdge(src.id, dst.id);
      }
      dagre.layout(dg);
      for (const fn of fileNodes) {
        const laid = dg.node(fn.id);
        if (laid && Number.isFinite(laid.x) && Number.isFinite(laid.y)) {
          fn.x = Math.round(laid.x - 89);
          fn.y = Math.round(laid.y - 23);
        }
      }
    } catch {
      // Keep clean grid fallback positions if dagre throws on malformed IDs
    }
  }

  const focusFiles = new Set(simulatedFiles.size > 0 ? Array.from(simulatedFiles) : selectedNodeFile ? [selectedNodeFile] : []);
  const edgeSvg: string[] = [];
  for (const { src, dst } of matchedEdges) {
    if (graphEdgeFilter === 'callers' && focusFiles.size > 0 && !focusFiles.has(dst.fullFile)) continue;
    if (graphEdgeFilter === 'callees' && focusFiles.size > 0 && !focusFiles.has(src.fullFile)) continue;
    if (graphEdgeFilter === 'tests' && !/test|spec|__tests__/i.test(src.fullFile) && !/test|spec|__tests__/i.test(dst.fullFile)) continue;
    if (graphEdgeFilter === 'delta' && graphDeltaBrokenFiles.size > 0 && !graphDeltaBrokenFiles.has(src.fullFile) && !graphDeltaBrokenFiles.has(dst.fullFile)) continue;
    const isBrokenDelta = graphEdgeFilter === 'delta' && (graphDeltaBrokenFiles.has(src.fullFile) || graphDeltaBrokenFiles.has(dst.fullFile));
    const isCycle = isBrokenDelta || cycleEdgeKeys.has(`${src.fullFile}->${dst.fullFile}`);
    const highlighted = isCycle || simulatedFiles.has(src.fullFile) || simulatedFiles.has(dst.fullFile);
    const [pathD] = getBezierPath({
      sourceX: src.x + 175,
      sourceY: src.y + 22,
      sourcePosition: Position.Right,
      targetX: dst.x,
      targetY: dst.y + 22,
      targetPosition: Position.Left
    });
    const strokeCol = isCycle ? 'var(--red)' : highlighted ? 'var(--amber)' : 'var(--border-strong)';
    edgeSvg.push(
      `<path d="${pathD}" fill="none" stroke="${strokeCol}" stroke-width="${highlighted ? '2.4' : '1.4'}" ${isCycle ? 'stroke-dasharray="4 3"' : highlighted ? 'class="sim-pulse-edge" stroke-dasharray="6 4"' : ''} />`
    );
  }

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
  selectedNodeFile = n.fullFile;
  const callers = state.graphData.edges.filter((e) => n.syms.some((s) => s.name === e.targetName)).slice(0, 10);
  if (graphEdgeFilter !== 'all') renderGraphSvg();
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
  setLastRunnerCommand(async () => {
    await runAffectedTestsUi(testFiles);
  });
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
