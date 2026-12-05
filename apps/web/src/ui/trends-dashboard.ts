import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, TitleComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { api, showToast, withButtonLoading } from './api';
import { escapeHtml, state } from './types';

echarts.use([LineChart, BarChart, ScatterChart, GaugeChart, GridComponent, TooltipComponent, TitleComponent, SVGRenderer]);

interface TrendsResponse {
  trends: {
    days: number;
    latestPulseScore: number;
    scoreDelta: number;
    openCount: number;
    fixedCount: number;
    mttrHours: number;
    topCategories: Array<{ category: string; count: number }>;
    series: Array<{
      date: string;
      pulseScore: number;
      critical: number;
      high: number;
      medium: number;
      low: number;
      totalFindings: number;
    }>;
  };
  hotspots: Array<{ file: string; churn30d: number; complexity: number; busFactor: number; hotspotScore: number }>;
  baseline: {
    exists: boolean;
    validIntegrity: boolean;
    activeCount: number;
    expiredCount: number;
    entries: Array<{ fingerprint: string; ruleId: string; file: string; title: string; reason: string; reviewer: string; expiryDate?: string }>;
  } | null;
}

const activeCharts: echarts.ECharts[] = [];

function disposeCharts(): void {
  while (activeCharts.length > 0) {
    try {
      activeCharts.pop()?.dispose();
    } catch {
      // ignore dispose errors
    }
  }
}

function getCssVar(name: string, fallback: string): string {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export async function loadSecurityTrends(btnEl?: HTMLElement | null): Promise<void> {
  const wrap = document.getElementById('trendsContainer');
  if (!wrap) return;
  if (!state.selectedRepoId) {
    wrap.innerHTML = '<div class="card muted">Select a repository to view 30/90-day Security Velocity Trends & Hotspot Risk Matrix.</div>';
    return;
  }

  const run = async () => {
    disposeCharts();
    const daysEl = document.getElementById('trendsDaysSelect') as HTMLSelectElement | null;
    const days = Number(daysEl?.value || 90);
    const data = await api<TrendsResponse>(`/api/trends/${encodeURIComponent(state.selectedRepoId!)}?days=${days}`);
    const tr = data.trends;
    const isRtl = document.documentElement.dir === 'rtl';
    const textCol = getCssVar('--muted', '#8c9bb8');
    const borderCol = getCssVar('--border', '#253145');
    const accentCol = getCssVar('--accent', '#3b82f6');
    const greenCol = getCssVar('--green', '#3fb950');
    const redCol = getCssVar('--red', '#f85149');
    const amberCol = getCssVar('--amber', '#d29922');

    const pts =
      tr.series.length > 0
        ? tr.series
        : [{ date: new Date().toISOString().slice(0, 10), pulseScore: tr.latestPulseScore, critical: 0, high: 0, medium: 0, low: 0, totalFindings: 0 }];

    const hotspotRows = (data.hotspots || [])
      .map(
        (hs) => `<tr>
          <td class="mono">${escapeHtml(hs.file)}</td>
          <td>${hs.churn30d}</td>
          <td>${hs.complexity}</td>
          <td>${hs.busFactor}</td>
          <td><span class="pill ${hs.hotspotScore >= 50 ? 'pill-danger' : hs.hotspotScore >= 25 ? 'pill-warn' : 'pill-muted'}">${hs.hotspotScore}</span></td>
        </tr>`
      )
      .join('');

    const b = data.baseline;
    const baselineHtml = b
      ? `<div class="card form-stack">
          <div class="card-header">
            <strong>Signed Team Baseline (.codepulse/baseline.json)</strong>
            <span class="pill ${b.validIntegrity ? 'pill-ok' : 'pill-danger'}">${b.validIntegrity ? `Integrity Verified (${b.activeCount} active)` : 'Tamper / Out-of-Sync Warning'}</span>
          </div>
          ${
            b.entries.length === 0
              ? '<div class="muted">No team baseline suppressions recorded yet.</div>'
              : b.entries
                  .map(
                    (e) => `<div class="list-item"><div class="finding-top"><span class="mono">${escapeHtml(e.ruleId)} · ${escapeHtml(e.file)}</span><button type="button" class="btn btn-xs btn-danger" onclick="removeBaselineSuppressionUi('${escapeHtml(e.fingerprint)}', this)">Remove</button></div><div class="muted">${escapeHtml(e.reason)} — by ${escapeHtml(e.reviewer)}${e.expiryDate ? ` (expires ${escapeHtml(e.expiryDate)})` : ''}</div></div>`
                  )
                  .join('')
          }
        </div>`
      : '';

    wrap.innerHTML = `
      <div class="trends-kpis">
        <div class="card"><div class="muted">Pulse Score</div><div class="pulse-score-big">${tr.latestPulseScore}</div><div class="muted mono">Delta: ${tr.scoreDelta >= 0 ? '+' : ''}${tr.scoreDelta}</div></div>
        <div class="card"><div class="muted">Open Findings</div><div class="pulse-score-big" style="color:var(--amber)">${tr.openCount}</div><div class="muted">Active open backlog</div></div>
        <div class="card"><div class="muted">Verified Fixed</div><div class="pulse-score-big" style="color:var(--green)">${tr.fixedCount}</div><div class="muted">Resolved / dismissed</div></div>
        <div class="card"><div class="muted">Mean Time to Remediate</div><div class="pulse-score-big" style="color:var(--accent)">${tr.mttrHours}h</div><div class="muted">MTTR (${tr.days}d window)</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <strong>Pulse Score & Vulnerability Velocity (${tr.days}-Day Time Series · Apache ECharts)</strong>
          <div class="row-gap">
            <button type="button" id="exportCdxSbomBtn" class="btn btn-xs btn-secondary" onclick="exportSbomFromTrendsUi(this, 'cyclonedx')">Export CycloneDX SBOM</button>
            <button type="button" id="exportSpdxSbomBtn" class="btn btn-xs btn-secondary" onclick="exportSbomFromTrendsUi(this, 'spdx')">Export SPDX SBOM</button>
          </div>
        </div>
        <div id="echartsVelocityBox" style="width:100%;height:210px"></div>
      </div>

      <div class="graph-split">
        <div class="card form-stack">
          <div class="card-header"><strong>Top Leaky Detector Categories</strong></div>
          <div id="echartsCatBox" style="width:100%;height:220px"></div>
        </div>
        <div class="card form-stack">
          <div class="card-header"><strong>Churn × Complexity × Bus-Factor Bubble Matrix</strong></div>
          <div id="echartsHotspotBox" style="width:100%;height:220px"></div>
        </div>
      </div>

      <div class="card form-stack">
        <div class="card-header"><strong>Codebase Risk Hotspots Table</strong></div>
        ${
          hotspotRows
            ? `<div style="overflow:auto"><table class="mini-table"><thead><tr><th>File</th><th>Churn</th><th>Cx</th><th>Authors</th><th>Score</th></tr></thead><tbody>${hotspotRows}</tbody></table></div>`
            : '<div class="muted">Index a git repository to compute git-log churn × Tree-sitter complexity hotspots.</div>'
        }
      </div>
      ${baselineHtml}
    `;

    // 1. Velocity Line Chart
    const velEl = document.getElementById('echartsVelocityBox');
    if (velEl) {
      const chart = echarts.init(velEl, undefined, { renderer: 'svg' });
      chart.setOption({
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          confine: true,
          extraCssText: isRtl ? 'direction:rtl;text-align:right;' : ''
        },
        grid: { left: 36, right: 20, top: 20, bottom: 26 },
        xAxis: {
          type: 'category',
          data: pts.map((p) => p.date),
          axisLabel: { color: textCol, fontSize: 10 },
          axisLine: { lineStyle: { color: borderCol } }
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: 100,
          axisLabel: { color: textCol, fontSize: 10 },
          splitLine: { lineStyle: { color: borderCol, opacity: 0.45 } }
        },
        series: [
          {
            name: 'Pulse Score',
            type: 'line',
            smooth: true,
            data: pts.map((p) => p.pulseScore),
            itemStyle: { color: accentCol },
            areaStyle: { color: accentCol, opacity: 0.16 }
          },
          {
            name: 'Blockers (Critical+High)',
            type: 'line',
            smooth: true,
            data: pts.map((p) => (p.critical ?? 0) + (p.high ?? 0)),
            itemStyle: { color: redCol }
          }
        ]
      });
      activeCharts.push(chart);
    }

    // 2. Category Bar Chart
    const catEl = document.getElementById('echartsCatBox');
    if (catEl) {
      const cats = tr.topCategories.length > 0 ? tr.topCategories : [{ category: 'none', count: 0 }];
      const chart = echarts.init(catEl, undefined, { renderer: 'svg' });
      chart.setOption({
        backgroundColor: 'transparent',
        tooltip: { trigger: 'axis', confine: true },
        grid: { left: 95, right: 18, top: 12, bottom: 24 },
        xAxis: { type: 'value', axisLabel: { color: textCol, fontSize: 10 }, splitLine: { lineStyle: { color: borderCol, opacity: 0.4 } } },
        yAxis: { type: 'category', data: cats.map((c) => c.category), axisLabel: { color: textCol, fontSize: 10 } },
        series: [
          {
            type: 'bar',
            data: cats.map((c) => c.count),
            itemStyle: { color: greenCol, borderRadius: [0, 4, 4, 0] }
          }
        ]
      });
      activeCharts.push(chart);
    }

    // 3. Hotspot Scatter Bubble Chart
    const hsEl = document.getElementById('echartsHotspotBox');
    if (hsEl) {
      const bubbles = (data.hotspots || []).map((h) => [h.churn30d, h.complexity, Math.max(8, h.hotspotScore), h.file, h.busFactor]);
      const chart = echarts.init(hsEl, undefined, { renderer: 'svg' });
      chart.setOption({
        backgroundColor: 'transparent',
        tooltip: {
          confine: true,
          formatter: (p: { data?: [number, number, number, string, number] }) => {
            const d = p.data;
            return d ? `${escapeHtml(d[3])}<br/>Churn: ${d[0]} · Complexity: ${d[1]} · Authors: ${d[4]}` : '';
          }
        },
        grid: { left: 38, right: 16, top: 18, bottom: 26 },
        xAxis: { name: 'Churn', nameTextStyle: { color: textCol, fontSize: 10 }, axisLabel: { color: textCol, fontSize: 10 }, splitLine: { lineStyle: { color: borderCol, opacity: 0.35 } } },
        yAxis: { name: 'Cx', nameTextStyle: { color: textCol, fontSize: 10 }, axisLabel: { color: textCol, fontSize: 10 }, splitLine: { lineStyle: { color: borderCol, opacity: 0.35 } } },
        series: [
          {
            type: 'scatter',
            symbolSize: (val: number[]) => Math.min(34, Math.max(10, Math.round((val[2] ?? 20) * 0.45))),
            data: bubbles,
            itemStyle: { color: amberCol, opacity: 0.8 }
          }
        ]
      });
      activeCharts.push(chart);
    }
  };

  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
}

export async function exportSbomFromTrendsUi(
  btnEl?: HTMLElement | null,
  format: 'cyclonedx' | 'spdx' = 'cyclonedx'
): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    const res = await api<{ componentCount?: number; serializedJson?: string; error?: string }>(
      `/api/sbom/${encodeURIComponent(state.selectedRepoId!)}?format=${format}`
    );
    if (res.error || !res.serializedJson) return showToast('err', res.error || 'SBOM generation failed');
    const blob = new Blob([res.serializedJson], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = format === 'spdx' ? `sbom-${state.selectedRepoId}.spdx.json` : `sbom-${state.selectedRepoId}.cdx.json`;
    a.click();
    showToast('ok', `Exported ${format === 'spdx' ? 'SPDX-2.3' : 'CycloneDX v1.5'} SBOM (${res.componentCount || 0} components).`);
  });
}

export async function removeBaselineSuppressionUi(fingerprint: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    await api(`/api/baseline/${encodeURIComponent(state.selectedRepoId!)}/${encodeURIComponent(fingerprint)}`, { method: 'DELETE' });
    showToast('info', 'Removed baseline suppression.');
    await loadSecurityTrends();
  });
}
