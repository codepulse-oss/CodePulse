import { api, showToast, withButtonLoading } from './api';
import { escapeHtml, state } from './types';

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

export async function loadSecurityTrends(btnEl?: HTMLElement | null): Promise<void> {
  const wrap = document.getElementById('trendsContainer');
  if (!wrap) return;
  if (!state.selectedRepoId) {
    wrap.innerHTML = '<div class="card muted">Select a repository to view 30/90-day Security Velocity Trends & Hotspot Risk Matrix.</div>';
    return;
  }

  const run = async () => {
    const daysEl = document.getElementById('trendsDaysSelect') as HTMLSelectElement | null;
    const days = Number(daysEl?.value || 90);
    const data = await api<TrendsResponse>(`/api/trends/${encodeURIComponent(state.selectedRepoId!)}?days=${days}`);
    const tr = data.trends;

    // SVG Time-Series Chart for Pulse Score + Open/Fixed
    const w = 640;
    const h = 150;
    const pts = tr.series.length > 0 ? tr.series : [{ date: new Date().toISOString().slice(0, 10), pulseScore: tr.latestPulseScore, critical: 0, high: 0, medium: 0, low: 0, totalFindings: 0 }];
    const coords = pts.map((p, i) => {
      const x = pts.length === 1 ? w / 2 : Math.round((i / (pts.length - 1)) * (w - 40)) + 20;
      const y = Math.round(h - 20 - (Math.max(0, Math.min(100, p.pulseScore)) / 100) * (h - 36));
      return { x, y, p };
    });
    const polyPts = coords.map((c) => `${c.x},${c.y}`).join(' ');
    const areaPts = coords.length > 1 ? `20,${h - 20} ${polyPts} ${coords[coords.length - 1]!.x},${h - 20}` : '';

    const catMax = Math.max(1, ...(tr.topCategories.map((c) => c.count)));
    const catBars = tr.topCategories
      .map((c) => {
        const pct = Math.round((c.count / catMax) * 100);
        return `<div class="trend-bar-row"><span class="mono">${escapeHtml(c.category)}</span><div class="trend-bar-track"><div class="trend-bar-fill" style="width:${pct}%"></div></div><span class="mono">${c.count}</span></div>`;
      })
      .join('');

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
        <div class="card-header"><strong>Pulse Score & Vulnerability Velocity (${tr.days}-Day Time Series)</strong></div>
        <svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" style="background:var(--surface-3);border:1px solid var(--border);border-radius:8px">
          ${areaPts ? `<polygon points="${areaPts}" fill="var(--accent-soft)" />` : ''}
          <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${polyPts}" />
          ${coords.map((c) => `<circle cx="${c.x}" cy="${c.y}" r="4" fill="var(--green)"><title>${escapeHtml(c.p.date)}: Pulse ${c.p.pulseScore}</title></circle>`).join('')}
        </svg>
      </div>

      <div class="graph-split">
        <div class="card form-stack">
          <div class="card-header"><strong>Top Leaky Detector Categories</strong></div>
          ${catBars || '<div class="muted">No category metrics yet — run scans to populate.</div>'}
        </div>
        <div class="card form-stack">
          <div class="card-header"><strong>Churn × Complexity × Bus-Factor Hotspot Matrix</strong></div>
          <table class="hotspot-table">
            <thead><tr><th>File</th><th>30d Churn</th><th>Complexity</th><th>Authors</th><th>Risk</th></tr></thead>
            <tbody>${hotspotRows || '<tr><td colspan="5" class="muted">No hotspot data yet</td></tr>'}</tbody>
          </table>
        </div>
      </div>
      ${baselineHtml}`;
  };

  if (btnEl) await withButtonLoading(btnEl, run);
  else await run();
}

export async function removeBaselineSuppressionUi(fingerprint: string, btnEl?: HTMLElement | null): Promise<void> {
  if (!state.selectedRepoId) return;
  await withButtonLoading(btnEl, async () => {
    await api(`/api/baseline/${encodeURIComponent(state.selectedRepoId!)}/${encodeURIComponent(fingerprint)}`, { method: 'DELETE' });
    showToast('info', 'Removed suppression from .codepulse/baseline.json');
    await loadSecurityTrends();
  });
}
