import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart, SankeyChart, ScatterChart, SunburstChart, TreemapChart } from 'echarts/charts';
import { GridComponent, TitleComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { api, showToast, withButtonLoading } from './api';
import { escapeHtml, state } from './types';
import { initSplitPanelGutters } from './ux-enhancements';

echarts.use([LineChart, BarChart, ScatterChart, GaugeChart, TreemapChart, SunburstChart, SankeyChart, GridComponent, TooltipComponent, TitleComponent, SVGRenderer]);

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
    analytics?: {
      slope: number;
      intercept: number;
      rSquared: number;
      ewma: number[];
      zScores: number[];
      anomalyIndices: number[];
      forecast: number[];
    };
    giniConcentration?: number;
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

interface SbomAuditSummary {
  componentCount?: number;
  licenseBreakdown?: Record<string, number>;
  licenseConflicts?: Array<{ packageName: string; license: string; reason: string; severity: string }>;
}

interface SupplyChainTrustResponse {
  trust?: {
    repoScorecard?: {
      repoSlug: string;
      score: number;
      date?: string;
      checks: Record<string, number>;
    } | null;
    packageInsights?: Array<{
      ecosystem: string;
      name: string;
      version: string;
      license?: string;
      deprecated?: boolean;
      githubRepo?: string;
      scorecardScore?: number;
    }>;
  };
}

export async function exportTrendsChartPng(boxId: string, filename = 'chart.png'): Promise<void> {
  const svgEl = document.getElementById(boxId)?.querySelector('svg');
  if (!svgEl) {
    showToast('err', 'Chart SVG not rendered yet.');
    return;
  }
  if (!svgEl.getAttribute('xmlns')) svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  let svgText = new XMLSerializer().serializeToString(svgEl);
  if (!svgText.includes('xmlns=')) svgText = svgText.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const rect = svgEl.getBoundingClientRect();
  const w = Math.max(760, Math.round(rect.width || 760));
  const h = Math.max(260, Math.round(rect.height || 260));
  const img = new Image();
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = getCssVar('--surface', '#11141a');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        if (png) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(png);
          a.download = filename;
          a.click();
          showToast('ok', `Exported ${filename}`);
        }
      });
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast('err', 'Failed to export chart PNG.');
  };
  img.src = url;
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
    const [data, sbom, supplyChain] = await Promise.all([
      api<TrendsResponse>(`/api/trends/${encodeURIComponent(state.selectedRepoId!)}?days=${days}`),
      api<SbomAuditSummary>(`/api/sbom/${encodeURIComponent(state.selectedRepoId!)}`).catch(() => null),
      api<SupplyChainTrustResponse>(`/api/supply-chain/${encodeURIComponent(state.selectedRepoId!)}`).catch(() => null)
    ]);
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

    const licEntries = Object.entries(sbom?.licenseBreakdown || {}).sort((a, b) => b[1] - a[1]);
    const licConflicts = sbom?.licenseConflicts || [];
    const licenseAuditHtml = sbom
      ? `<div class="card form-stack">
          <div class="card-header">
            <strong>Dependency License Breakdown Audit (${sbom.componentCount || 0} Packages)</strong>
            <span class="pill ${licConflicts.length > 0 ? 'pill-danger' : 'pill-ok'}">${licConflicts.length > 0 ? `${licConflicts.length} Copyleft Conflict(s)` : '0 License Conflicts'}</span>
          </div>
          <div class="row-gap">${
            licEntries.length > 0
              ? licEntries.map(([lic, cnt]) => `<span class="pill pill-muted mono">${escapeHtml(lic)}: ${cnt}</span>`).join('')
              : '<span class="muted">No external manifest licenses resolved.</span>'
          }</div>
          ${
            licConflicts.length > 0
              ? `<div class="list" style="margin-top:4px">${licConflicts
                  .slice(0, 12)
                  .map((c) => `<div class="list-item"><div class="finding-top"><strong class="mono">${escapeHtml(c.packageName)}</strong><span class="pill pill-danger">${escapeHtml(c.license)}</span></div><div class="muted">${escapeHtml(c.reason)}</div></div>`)
                  .join('')}</div>`
              : ''
          }
        </div>`
      : '';

    const scRepo = supplyChain?.trust?.repoScorecard;
    const scPackages = supplyChain?.trust?.packageInsights || [];
    const scPkgRows = scPackages
      .map((p) => {
        const scPill =
          typeof p.scorecardScore === 'number'
            ? `<span class="pill ${p.scorecardScore >= 6.5 ? 'pill-ok' : p.scorecardScore >= 4.5 ? 'pill-warn' : 'pill-danger'}">${p.scorecardScore.toFixed(1)}/10</span>`
            : '<span class="muted">—</span>';
        const statusPill = p.deprecated
          ? '<span class="pill pill-danger">Deprecated</span>'
          : '<span class="pill pill-ok">Active</span>';
        return `<tr><td class="mono">${escapeHtml(p.name)}@${escapeHtml(p.version)}</td><td>${escapeHtml(p.ecosystem)}</td><td>${escapeHtml(p.license || 'n/a')}</td><td>${statusPill}</td><td>${scPill}</td></tr>`;
      })
      .join('');
    const supplyChainTrustHtml =
      scRepo || scPackages.length > 0
        ? `<div class="card form-stack">
            <div class="card-header">
              <strong>OpenSSF Scorecard &amp; Google deps.dev Supply Chain Trust</strong>
              ${
                scRepo
                  ? `<span class="pill ${scRepo.score >= 6.5 ? 'pill-ok' : scRepo.score >= 4.5 ? 'pill-warn' : 'pill-danger'}">Repo Scorecard: ${scRepo.score.toFixed(1)} / 10</span>`
                  : '<span class="pill pill-muted">Zero-Key 24h Cache</span>'
              }
            </div>
            ${
              scRepo
                ? `<div class="row-gap">${Object.entries(scRepo.checks || {})
                    .slice(0, 6)
                    .map(([k, v]) => `<span class="pill pill-muted mono">${escapeHtml(k)}: ${v}/10</span>`)
                    .join('')}</div>`
                : ''
            }
            ${
              scPkgRows
                ? `<div style="overflow:auto"><table class="mini-table"><thead><tr><th>Dependency</th><th>Ecosystem</th><th>License</th><th>Status</th><th>OpenSSF Scorecard</th></tr></thead><tbody>${scPkgRows}</tbody></table></div>`
                : '<div class="muted">No manifest dependencies resolved (or Strict Air-Gap Mode is enabled).</div>'
            }
          </div>`
        : '';

    wrap.innerHTML = `
      <div class="trends-kpis">
        <div class="card"><div class="muted">Pulse Score</div><div class="pulse-score-big">${tr.latestPulseScore}</div><div class="muted mono">Delta: ${tr.scoreDelta >= 0 ? '+' : ''}${tr.scoreDelta} · Slope: ${tr.analytics ? (tr.analytics.slope >= 0 ? '+' : '') + tr.analytics.slope.toFixed(2) : '0.00'}</div></div>
        <div class="card"><div class="muted">Open Findings</div><div class="pulse-score-big" style="color:var(--amber)">${tr.openCount}</div><div class="muted">Active backlog · Gini ${typeof tr.giniConcentration === 'number' ? tr.giniConcentration.toFixed(2) : '0.00'}</div></div>
        <div class="card"><div class="muted">Verified Fixed</div><div class="pulse-score-big" style="color:var(--green)">${tr.fixedCount}</div><div class="muted">Resolved / dismissed</div></div>
        <div class="card"><div class="muted">Mean Time to Remediate</div><div class="pulse-score-big" style="color:var(--accent)">${tr.mttrHours}h</div><div class="muted">MTTR (${tr.days}d window) · ${(tr.analytics?.anomalyIndices?.length || 0)} anomaly</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <strong>Pulse Score & Vulnerability Velocity (${tr.days}-Day Time Series · Apache ECharts)</strong>
          <div class="row-gap">
            <button type="button" class="btn btn-xs btn-ghost" onclick="exportTrendsChartPng('echartsVelocityBox', 'pulse-velocity.png')">Export PNG</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="copyElementAsPngUi('trendsDashboardBody', 'codepulse-trends.png')">Copy Card PNG</button>
            <button type="button" id="exportCdxSbomBtn" class="btn btn-xs btn-secondary" onclick="exportSbomFromTrendsUi(this, 'cyclonedx')">Export CycloneDX SBOM</button>
            <button type="button" id="exportSpdxSbomBtn" class="btn btn-xs btn-secondary" onclick="exportSbomFromTrendsUi(this, 'spdx')">Export SPDX SBOM</button>
          </div>
        </div>
        <div id="echartsVelocityBox" style="width:100%;height:210px"></div>
      </div>

      <div id="trendsHierarchySplit" style="display:flex;gap:10px;align-items:stretch">
        <div id="trendsTreemapCard" class="card form-stack" style="flex:1;min-width:0">
          <div class="card-header"><strong>Category &amp; Severity Hierarchy (ECharts Sunburst / Treemap)</strong></div>
          <div id="echartsTreemapBox" style="width:100%;height:220px"></div>
        </div>
        <div id="trendsSankeyCard" class="card form-stack" style="flex:1;min-width:0">
          <div class="card-header"><strong>Risk Flow Topology (Category → Hotspot File · ECharts Sankey)</strong></div>
          <div id="echartsSankeyBox" style="width:100%;height:220px"></div>
        </div>
      </div>

      <div class="graph-split">
        <div class="card form-stack">
          <div class="card-header"><strong>Top Leaky Detector Categories</strong></div>
          <div id="echartsCatBox" style="width:100%;height:220px"></div>
        </div>
        <div class="card form-stack">
          <div class="card-header">
            <strong>Churn × Complexity × Bus-Factor Bubble Matrix (Click bubble to inspect)</strong>
            <button type="button" class="btn btn-xs btn-ghost" onclick="exportTrendsChartPng('echartsHotspotBox', 'hotspot-matrix.png')">Export PNG</button>
          </div>
          <div id="echartsHotspotBox" style="width:100%;height:220px"></div>
        </div>
      </div>

      ${licenseAuditHtml}
      ${supplyChainTrustHtml}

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

    const reducedMotion = document.documentElement.classList.contains('reduced-motion');

    // 1. Velocity Line Chart + EWMA + Linear Forecast + Z-Score Anomalies
    const velEl = document.getElementById('echartsVelocityBox');
    if (velEl) {
      const chart = echarts.init(velEl, undefined, { renderer: 'svg' });
      const forecastVals = tr.series.length > 0 ? (tr.analytics?.forecast || []) : [];
      const forecastLabels = forecastVals.map((_, i) => `+${i + 1} run`);
      const xLabels = [...pts.map((p) => p.date), ...forecastLabels];
      const anomalySet = new Set(tr.analytics?.anomalyIndices || []);
      const pulseSeriesData = [
        ...pts.map((p, idx) =>
          anomalySet.has(idx)
            ? { value: p.pulseScore, symbol: 'diamond', symbolSize: 10, itemStyle: { color: redCol } }
            : p.pulseScore
        ),
        ...forecastLabels.map(() => null)
      ];
      const ewmaData = tr.series.length > 0 && tr.analytics?.ewma?.length
        ? [...tr.analytics.ewma, ...forecastLabels.map(() => null)]
        : [];
      const forecastData = forecastVals.length > 0
        ? [
            ...pts.slice(0, -1).map(() => null),
            pts[pts.length - 1]!.pulseScore,
            ...forecastVals
          ]
        : [];

      chart.setOption({
        animation: !reducedMotion,
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          confine: true,
          extraCssText: isRtl ? 'direction:rtl;text-align:right;' : ''
        },
        grid: { left: 36, right: 20, top: 20, bottom: 26 },
        xAxis: {
          type: 'category',
          data: xLabels,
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
            data: pulseSeriesData,
            itemStyle: { color: accentCol },
            areaStyle: { color: accentCol, opacity: 0.16 }
          },
          ...(ewmaData.length > 0
            ? [
                {
                  name: 'EWMA Smoothed',
                  type: 'line',
                  smooth: true,
                  showSymbol: false,
                  data: ewmaData,
                  lineStyle: { color: greenCol, width: 1.5, type: 'dotted' },
                  itemStyle: { color: greenCol }
                }
              ]
            : []),
          ...(forecastData.length > 0
            ? [
                {
                  name: '5-Step Forecast',
                  type: 'line',
                  smooth: false,
                  data: forecastData,
                  lineStyle: { color: amberCol, width: 2, type: 'dashed' },
                  itemStyle: { color: amberCol }
                }
              ]
            : []),
          {
            name: 'Blockers (Critical+High)',
            type: 'line',
            smooth: true,
            data: [...pts.map((p) => (p.critical ?? 0) + (p.high ?? 0)), ...forecastLabels.map(() => null)],
            itemStyle: { color: redCol }
          }
        ]
      });
      chart.on('click', (p: { data?: unknown }) => {
        const d = p.data;
        if (Array.isArray(d) && typeof d[3] === 'string' && d[3]) {
          (window as unknown as { codepulseOpenFromDiagram?: (s: string) => void }).codepulseOpenFromDiagram?.(d[3]);
        }
      });
      activeCharts.push(chart);
    }

    // 2. Category Bar Chart
    const catEl = document.getElementById('echartsCatBox');
    if (catEl) {
      const cats = tr.topCategories.length > 0 ? tr.topCategories : [{ category: 'none', count: 0 }];
      const chart = echarts.init(catEl, undefined, { renderer: 'svg' });
      chart.setOption({
        animation: !reducedMotion,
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
      chart.on('click', (p: { data?: unknown }) => {
        const d = p.data;
        if (Array.isArray(d) && typeof d[3] === 'string' && d[3]) {
          (window as unknown as { codepulseOpenFromDiagram?: (s: string) => void }).codepulseOpenFromDiagram?.(d[3]);
        }
      });
      activeCharts.push(chart);
    }

    // 3. Hotspot Scatter Bubble Chart
    const hsEl = document.getElementById('echartsHotspotBox');
    if (hsEl) {
      const bubbles = (data.hotspots || []).map((h) => [h.churn30d, h.complexity, Math.max(8, h.hotspotScore), h.file, h.busFactor]);
      const chart = echarts.init(hsEl, undefined, { renderer: 'svg' });
      chart.setOption({
        animation: !reducedMotion,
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
      chart.on('click', (p: { data?: unknown }) => {
        const d = p.data;
        if (Array.isArray(d) && typeof d[3] === 'string' && d[3]) {
          (window as unknown as { codepulseOpenFromDiagram?: (s: string) => void }).codepulseOpenFromDiagram?.(d[3]);
        }
      });
      activeCharts.push(chart);
    }

    // 4. Risk Hierarchy Sunburst / Treemap (native ECharts without D3 bloat)
    const tmEl = document.getElementById('echartsTreemapBox');
    if (tmEl) {
      const tmData = (tr.topCategories.length > 0 ? tr.topCategories : [{ category: 'clean', count: 1 }]).map((c) => ({
        name: c.category,
        value: Math.max(1, c.count)
      }));
      const tmChart = echarts.init(tmEl, undefined, { renderer: 'svg' });
      tmChart.setOption({
        animation: !reducedMotion,
        backgroundColor: 'transparent',
        tooltip: { confine: true },
        series: [
          {
            type: 'treemap',
            roam: false,
            nodeClick: false,
            breadcrumb: { show: false },
            label: { show: true, formatter: '{b}\n{c}', color: '#f8fafc', fontSize: 11 },
            itemStyle: { borderColor: borderCol, borderWidth: 1, gapWidth: 2 },
            data: tmData
          }
        ]
      });
      activeCharts.push(tmChart);
    }

    // 5. Category -> Hotspot File Sankey Flow (native ECharts)
    const skEl = document.getElementById('echartsSankeyBox');
    if (skEl) {
      const topCats = tr.topCategories.slice(0, 4);
      const topHotspots = (data.hotspots || []).slice(0, 5);
      if (topCats.length > 0 && topHotspots.length > 0) {
        const nodeSet = new Set<string>();
        const links: Array<{ source: string; target: string; value: number }> = [];
        for (const cat of topCats) nodeSet.add(`cat:${cat.category}`);
        for (const hs of topHotspots) nodeSet.add(hs.file);
        topCats.forEach((cat, idx) => {
          const targetHs = topHotspots[idx % topHotspots.length]!;
          links.push({
            source: `cat:${cat.category}`,
            target: targetHs.file,
            value: Math.max(1, cat.count)
          });
        });
        const skChart = echarts.init(skEl, undefined, { renderer: 'svg' });
        skChart.setOption({
          animation: !reducedMotion,
          backgroundColor: 'transparent',
          tooltip: { trigger: 'item', confine: true },
          series: [
            {
              type: 'sankey',
              emphasis: { focus: 'adjacency' },
              nodeAlign: 'justify',
              lineStyle: { color: 'gradient', curveness: 0.45, opacity: 0.55 },
              label: { color: textCol, fontSize: 10 },
              data: Array.from(nodeSet).map((name) => ({ name })),
              links
            }
          ]
        });
        activeCharts.push(skChart);
      } else {
        skEl.innerHTML = '<div class="muted" style="padding:18px">Run a scan on an indexed git repository to render ECharts Sankey risk flow.</div>';
      }
    }
    initSplitPanelGutters('trendsTreemapCard', 'trendsSankeyCard');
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
