import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createCodePulseServer } from '../dist/server.js';

let serverUrl = '';
let closeServer: (() => Promise<void>) | null = null;
let tmpDir = '';

test.beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v321-e2e-'));
  const repoDir = path.join(tmpDir, 'sample-local-app');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(path.join(repoDir, 'src', 'app.ts'), 'export const answer = 42;\n', 'utf8');

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });
  serverUrl = srv.url;
  closeServer = srv.close;

  const repoRes = await srv.app.inject({
    method: 'POST',
    url: '/api/repos',
    payload: { name: 'sample-local-app', localPath: repoDir }
  });
  const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;

  const findings = [
    {
      id: 'zdc-high',
      severity: 'high' as const,
      confidence: 0.9,
      category: 'security' as const,
      title: 'High finding for autoExpandHigh test',
      body: 'High finding detail.',
      file: 'src/app.ts',
      line_start: 1,
      line_end: 1,
      rule_id: 'CP-ZDC-HIGH',
      source: 'sast' as const,
      blast_radius: { risk_score: 70, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Sanitize input.',
      status: 'open' as const
    },
    {
      id: 'zdc-low',
      severity: 'low' as const,
      confidence: 0.6,
      category: 'maintainability' as const,
      title: 'Low finding for collapseLow test',
      body: 'Low finding detail.',
      file: 'src/app.ts',
      line_start: 1,
      line_end: 1,
      rule_id: 'CP-ZDC-LOW',
      source: 'sast' as const,
      blast_radius: { risk_score: 10, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Clean style.',
      status: 'open' as const
    },
    {
      id: 'zdc-seo',
      severity: 'medium' as const,
      confidence: 0.9,
      category: 'seo' as const,
      title: 'SEO missing canonical tag on sample page',
      body: 'SEO detail.',
      file: 'src/app.ts',
      line_start: 1,
      line_end: 1,
      rule_id: 'CP-SEO-CANON',
      source: 'sast' as const,
      blast_radius: { risk_score: 20, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Add canonical link.',
      status: 'open' as const
    },
    {
      id: 'zdc-geo',
      severity: 'low' as const,
      confidence: 0.85,
      category: 'geo' as const,
      title: 'GEO AI llms.txt enhancement suggestion',
      body: 'GEO detail.',
      file: 'src/app.ts',
      line_start: 1,
      line_end: 1,
      rule_id: 'CP-GEO-LLMS',
      source: 'sast' as const,
      blast_radius: { risk_score: 15, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'Publish /llms.txt.',
      status: 'open' as const
    }
  ];

  const completed = srv.db.createJob({ repoId, target: 'directory', mode: 'comprehensive' });
  srv.db.saveFindings(completed.id, repoId, findings);
  srv.db.recordPulseScore({ repoId, jobId: completed.id, findings });
  srv.db.updateJobProgress(completed.id, {
    status: 'completed',
    progress: 100,
    verdict: 'needs-attention',
    mergeGatePassed: false,
    summary: 'Seeded findings for zero-dead-controls verification.',
    result: {
      verdict: 'needs-attention',
      summary: 'Seeded findings for zero-dead-controls verification.',
      merge_gate: { passed: false, blockers_count: 1, high_count: 1, reason: 'Blockers present' },
      findings,
      seoScore: 92,
      geoScore: 88,
      pipelineMetrics: {
        stagesCompleted: 7,
        filesAuditedByAi: 1,
        totalEligibleFiles: 1,
        actualTokensUsed: 420,
        agent2VerifiedCount: 1,
        agent2RefutedCount: 0,
        elapsedMs: 1250,
        filesPerMin: 48,
        stageTimings: [{ stage: 1, name: 'AST & SAST', durationMs: 320, itemsProcessed: 1 }],
        diagnosticTraces: [{ timestamp: new Date().toISOString(), stage: 2, batch: 1, fileRange: 'src/app.ts', provider: 'pollinations-free', model: 'openai-fast', status: 200, payloadBytes: 2400, outcome: 'ok' }]
      },
      next_steps: []
    }
  });
});

test.afterAll(async () => {
  await closeServer?.();
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

test('Zero-Dead-Controls E2E: Onboarding, 9-Step Spotlight Tour, Reading Comfort, Sound FX, Multi-Forge UI, Header AI Switcher & Theme Emoji Cleanup', async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(serverUrl, { waitUntil: 'networkidle' });

  // 1. Fresh onboarding wizard shows crisp top skip button & theme buttons without emojis
  const onboarding = page.locator('#onboardingModal');
  await expect(onboarding).toBeVisible();
  await expect(page.locator('#wizSkipTopBtn')).toBeVisible();
  const bodyHtml = await page.content();
  expect(bodyHtml).not.toContain('🌸');
  expect(bodyHtml).not.toContain('🌷');

  // Step through Onboarding to Step 5 and launch 9-Step Interactive Spotlight Tour
  await page.click('#wizTab5');
  await expect(page.locator('#wizSpotlightTourBtn')).toBeVisible();
  await page.click('#wizSpotlightTourBtn');

  const spotlight = page.locator('#spotlightTourPopover');
  await expect(spotlight).toBeVisible();
  await expect(spotlight).toContainText('1/9');
  await page.click('#tourNextBtn');
  await expect(spotlight).toContainText('2/9');
  await page.click('#tourSkipBtn');
  await expect(spotlight).toBeHidden();

  // 2. Sidebar accordions collapse & expand cleanly
  await page.click('#toggleReposAccordionBtn');
  await expect(page.locator('#sidebarReposSection')).toHaveClass(/collapsed/);
  await page.click('#toggleReposAccordionBtn');
  await expect(page.locator('#sidebarReposSection')).not.toHaveClass(/collapsed/);

  // 3. Topbar Auto-Review PR toggle & Scan Launcher unified Agent-1/2 controls (local repo hides #launchPostGhWrap cleanly)
  await expect(page.locator('#headerAiQuickSelect')).toHaveCount(0);
  await expect(page.locator('#autoReviewPrToggleBtn')).toBeVisible();
  await page.click('#scanConfigToggleBtn');
  await expect(page.locator('#launcherAiSelect')).toBeAttached();
  const postGhWrap = page.locator('#launchPostGhWrap');
  await expect(postGhWrap).toHaveClass(/hidden/);
  await expect(page.locator('#launchPostGh')).not.toBeChecked();

  // 4. Settings -> General -> Reading Comfort controls apply live
  await page.click('#settingsBtn');
  await expect(page.locator('#settingsModal')).toBeVisible();

  await page.selectOption('#settingsUiScale', '1.1');
  await page.fill('#settingsDiffFontSize', '15');
  await page.selectOption('#settingsDiffTabSize', '4');
  await page.selectOption('#settingsDiffDefaultMode', 'unified');
  await page.fill('#settingsDiffContextLines', '8');
  await page.check('#settingsReducedMotion');
  await page.check('#settingsDiffWordWrap');
  await page.check('#settingsAutoExpandHigh');
  await page.check('#settingsCollapseLow');

  await expect(page.locator('#diffViewMode')).toHaveValue('unified');

  const cssVars = await page.evaluate(() => ({
    scale: document.documentElement.style.getPropertyValue('--ui-scale'),
    font: document.documentElement.style.getPropertyValue('--diff-font-size'),
    tab: document.documentElement.style.getPropertyValue('--diff-tab-size'),
    reduced: document.documentElement.classList.contains('reduced-motion'),
    wrap: document.documentElement.classList.contains('diff-wrap')
  }));
  expect(cssVars.scale).toBe('1.1');
  expect(cssVars.font).toBe('15px');
  expect(cssVars.tab).toBe('4');
  expect(cssVars.reduced).toBe(true);
  expect(cssVars.wrap).toBe(true);

  // Verify autoExpandHigh & collapseLow applied in Findings DOM
  await page.click('#settingsModal button:has-text("Close")');
  await expect(page.locator('details.finding-acc.sev-high')).toHaveAttribute('open', '');
  await expect(page.locator('details.finding-acc[data-fid="zdc-low"]')).toHaveClass(/low-finding-muted/);

  // 5. Sound FX Studio (instant audition on select — no redundant preview buttons), Multi-Forge Vault & Top-Layer modal dropdown check
  await page.click('#settingsBtn');
  await page.click('.settings-nav-btn[data-spane="desktop"]');
  await expect(page.locator('#settingsSoundFxPreset')).toBeAttached();
  await expect(page.locator('#previewSoundDoneBtn')).toHaveCount(0);
  await expect(page.locator('#settingsSoundFxPreset optgroup')).toHaveCount(3);
  const soundTrigger = page.locator('#settingsSoundFxPreset').locator('..');
  await soundTrigger.click();
  const soundMenu = page.locator('.cp-select-menu').last();
  await expect(soundMenu).toBeVisible();
  const menuBox = await soundMenu.boundingBox();
  expect(menuBox).toBeTruthy();
  const hitIsMenu = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.cp-select-menu')),
    { x: menuBox!.x + menuBox!.width / 2, y: menuBox!.y + 24 }
  );
  expect(hitIsMenu).toBe(true);
  await soundMenu.locator('.cp-select-option[data-value="raindrop"]').click();
  await page.selectOption('#settingsSoundFxPreset', 'clown-wah');
  await page.selectOption('#settingsSoundFxPreset', 'horror-sting');

  // Cache & Data Management controls visible in Storage pane
  await expect(page.locator('#clearCacheStorageBtn')).toBeVisible();
  await expect(page.locator('#purgeHistoryStorageBtn')).toBeVisible();
  await expect(page.locator('#factoryResetStorageBtn')).toBeVisible();
  await page.click('#clearCacheStorageBtn');

  // Keyboard Shortcuts pane & Zen Toggle + Settings Auto-Save persistence across reload without Save button click
  await page.click('.settings-nav-btn[data-spane="shortcuts"]');
  await expect(page.locator('#spane-shortcuts')).toContainText('Ctrl+Shift+Z');
  await page.click('.settings-nav-btn[data-spane="general"]');
  await page.check('#settingsZenModeToggle');
  await expect(page.locator('body')).toHaveClass(/zen-mode/);
  await page.uncheck('#settingsZenModeToggle');
  await expect(page.locator('body')).not.toHaveClass(/zen-mode/);
  await page.selectOption('#settingsUiDensity', 'compact');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/settings') && r.request().method() === 'PUT'),
    page.check('#settingsAutoSwitchFindings')
  ]);
  await expect(page.locator('#settingsSaveStatusPill')).toHaveCount(0);

  // Verify dark theme-matched search input background (no stark Chromium white box!)
  const searchBg = await page.locator('#settingsSearchInput').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(searchBg).not.toBe('rgb(255, 255, 255)');
  expect(searchBg).not.toBe('rgba(0, 0, 0, 0)');

  await page.click('.settings-nav-btn[data-spane="github"]');
  await expect(page.locator('#forgeStatusGrid')).toContainText('Azure DevOps');
  await expect(page.locator('#forgeStatusGrid')).toContainText('Gitea');

  await page.click('.settings-nav-btn[data-spane="legal"]');
  await expect(page.locator('#spane-legal')).toContainText('WinGet');

  // 6. v3.2.2 Unified Topbar Menubar, Custom Frosted Selects, Cross-Pane Search, Clickable SEO/GEO Pills & 7-Stage Trace
  await expect(page.locator('#settingsSearchInput')).toBeVisible();
  await page.fill('#settingsSearchInput', 'Pollinations');
  await expect(page.locator('#settingsSearchSummary')).toBeVisible();
  await expect(page.locator('#settingsSearchSummary')).toContainText('AI Providers');
  await page.click('#settingsSearchClearBtn');
  await expect(page.locator('#settingsSearchSummary')).toBeHidden();
  await page.click('#settingsModal button:has-text("Close")');

  await expect(page.locator('#zenModeBtn')).toHaveCount(0);
  await expect(page.locator('#versionPill')).toHaveCount(0);
  await expect(page.locator('#scanConfigToggleBtn')).toHaveClass(/btn-primary/);
  await expect(page.locator('#autoReviewPrToggleBtn')).toBeVisible();
  await expect(page.locator('#jobHeaderBanner')).toContainText('Stages: 7/7');
  await expect(page.locator('.pipeline-trace-drawer')).toBeVisible();
  await expect(page.locator('#appMenuBar')).toBeVisible();
  await page.click('#menuCodePulseBtn');
  await expect(page.locator('#menuCheckUpdatesBtn')).toBeVisible();
  await page.click('#menuViewBtn');
  await page.click('#viewZoomResetBtn');
  await expect(page.locator('#viewZoomResetBtn')).toContainText('100%');
  await page.click('#viewZoomInBtn');
  await expect(page.locator('#viewZoomResetBtn')).toContainText('105%');
  await page.click('#viewZoomResetBtn');
  await page.click('#viewDensityCozyBtn');
  await expect(page.locator('html')).not.toHaveClass(/compact-density/);
  await page.click('#viewDensityCompactBtn');
  await expect(page.locator('html')).toHaveClass(/compact-density/);
  await page.click('#menuThemePickerTrigger');
  await page.locator('#menuThemeSub .menu-theme-item[data-theme-id="nord"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
  await page.click('#menuViewBtn');
  await page.click('#menuThemePickerTrigger');
  await page.locator('#menuThemeSub .menu-theme-item[data-theme-id="obsidian"]').click();

  // v3.2.4 Layout Assertions: 2-row studio header, inline <select> pills (<260px), & clickable Shortcuts button
  const layoutBoxes = await page.evaluate(() => {
    const strip = document.getElementById('appTitlebarStrip')?.getBoundingClientRect();
    const topMain = document.getElementById('appTopbarMain')?.getBoundingClientRect();
    const toolbar = document.getElementById('findingsToolbar')?.getBoundingClientRect();
    const toolbarText = document.getElementById('findingsToolbar')?.textContent || '';
    const selectWidths = ['findingsGroupBy', 'findingsSeverityFilter', 'findingsSortSelect', 'diffViewMode'].map((id) => {
      const wrap = document.getElementById(id)?.closest('.cp-select-wrap') as HTMLElement | null;
      return wrap ? wrap.getBoundingClientRect().width : 0;
    });
    return { strip, topMain, toolbar, toolbarText, selectWidths };
  });
  expect(layoutBoxes.strip).toBeTruthy();
  expect(layoutBoxes.topMain).toBeTruthy();
  expect(layoutBoxes.strip!.y + layoutBoxes.strip!.height).toBeLessThanOrEqual(layoutBoxes.topMain!.y + 1);
  for (const w of layoutBoxes.selectWidths) {
    expect(w).toBeGreaterThan(90);
    expect(w).toBeLessThan(260);
  }
  expect(layoutBoxes.toolbarText).not.toContain('j/k · d · f · t · w');
  await expect(page.locator('#findingsShortcutsBtn')).toBeVisible();
  await page.click('#findingsShortcutsBtn');
  await expect(page.locator('#settingsModal')).toBeVisible();
  await expect(page.locator('#spane-shortcuts')).toBeVisible();
  await page.click('#settingsModal button:has-text("Close")');

  // Interactive SEO & GEO pills jump to SEO/GEO tab and filter cleanly
  await page.click('button:has-text("SEO: 92/100")');
  await expect(page.locator('#tab-seoGeo')).toHaveClass(/active/);
  await expect(page.locator('#seoCodeOutput')).toContainText('SEO missing canonical tag');
  await page.click('button:has-text("All (2)")');
  await expect(page.locator('#seoCodeOutput')).toContainText('GEO AI llms.txt enhancement');

  // 7. v3.2.6 Workbench Tab Notification Badges (44 MCP tools) + Settings Auto-Save persisted across reload without manual Save
  await expect(page.locator('#tabBadge-findings')).toBeVisible();
  await expect(page.locator('#tabBadge-bridge')).toContainText('44');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveClass(/compact-density/);
  await page.click('#settingsBtn');
  await expect(page.locator('#settingsUiDensity')).toHaveValue('compact');
  await expect(page.locator('#settingsAutoSwitchFindings')).toBeChecked();
  await page.click('#settingsModal button:has-text("Close")');

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
