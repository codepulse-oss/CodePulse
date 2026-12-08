import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createCodePulseServer } from '../dist/server.js';

process.env.CODEPULSE_DISABLE_TELEMETRY = '1';
process.env.PLAYWRIGHT_TEST = '1';

let serverUrl = '';
let closeServer: (() => Promise<void>) | null = null;
let tmpDir = '';
let repoId = '';

test.beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-e2e-'));
  const dbPath = path.join(tmpDir, 'cp.db');
  const envPath = path.join(tmpDir, '.env');
  const repoDir = path.join(tmpDir, 'demo-app');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'src', 'pay.ts'),
    [
      'export async function charge(db: any, id: string) {',
      '  return db.query(`SELECT * FROM orders WHERE id = ${id}`);',
      '}'
    ].join('\n'),
    'utf8'
  );

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath,
    envPath,
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });
  serverUrl = srv.url;
  closeServer = srv.close;

  // Seed repo + job + findings cleanly (fresh workspace launches 6-Stage Onboarding automatically)
  const repoRes = await srv.app.inject({
    method: 'POST',
    url: '/api/repos',
    payload: { name: 'demo-app', localPath: repoDir }
  });
  repoId = (repoRes.json() as { repo: { id: string } }).repo.id;

  const finding = {
    id: 'e2e-f1',
    severity: 'critical' as const,
    confidence: 0.96,
    category: 'security' as const,
    title: '[CWE-89] Interpolated SQL query in charge()',
    body: 'User input concatenated inside template SQL query.',
    file: 'src/pay.ts',
    line_start: 2,
    line_end: 2,
    rule_id: 'CP-AST-SQLI-TEMPLATE',
    source: 'sast' as const,
    reachability: 'external_reachable' as const,
    call_path: ['POST /charge', 'charge', 'db.query'],
    archeology: {
      commitSha: 'e2e1234',
      ageDays: 4,
      author: 'Dev',
      summary: 'Add order lookup'
    },
    blast_radius: { risk_score: 85, direct_callers: [], affected_tests: [], impacted_files: [] },
    recommendation: 'Use parameterized SQL bindings ($1).',
    patch_suggestion: '-  return db.query(`SELECT * FROM orders WHERE id = ${id}`);\n+  return db.query("SELECT * FROM orders WHERE id = $1", [id]);',
    status: 'open' as const
  };

  const job = srv.db.createJob({ repoId, target: 'local_uncommitted', mode: 'debate' });
  srv.db.saveFindings(job.id, repoId, [finding]);
  srv.db.recordPulseScore({ repoId, jobId: job.id, findings: [finding] });
  srv.db.updateJobProgress(job.id, {
    status: 'completed',
    progress: 100,
    verdict: 'needs-attention',
    mergeGatePassed: false,
    summary: 'Found 1 critical SQLi vulnerability',
    result: {
      verdict: 'needs-attention',
      summary: 'Found 1 critical SQLi vulnerability',
      merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: '1 Critical finding' },
      findings: [finding],
      next_steps: []
    }
  });
});

test.afterAll(async () => {
  if (closeServer) await closeServer();
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

test('Cockpit renders Calm 2-Column Studio, full-width Settings (>=750px), 20 Themes (Sakura/Blush), Arabic RTL, SEO/GEO/Vitals Studio, Split Diff & Security Trends', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(serverUrl, { waitUntil: 'networkidle' });

  // 1. Wait deterministically for Auto-launched 6-Stage Onboarding (Welcome -> Skip Step -> Finish Later -> Resume Pill)
  const onb = page.locator('#onboardingModal');
  await expect(onb).toBeVisible();
  await expect(page.locator('#wizStep0')).toBeVisible();
  await page.click('#wizStartSetupBtn');
  await expect(page.locator('#wizStep1')).toBeVisible();
  await page.click('#wizStep1 button:has-text("Skip This Step")');
  await expect(page.locator('#wizStep2')).toBeVisible();
  await page.click('#wizStep2 button:has-text("Finish Later")');
  await expect(onb).toBeHidden();
  await expect(page.locator('#onboardingResumePill')).toBeVisible();
  await expect(page.locator('#onboardingResumePill')).toContainText('Resume');

  // Verify deferred onboarding stays quiet across reload until user clicks Resume
  await page.reload({ waitUntil: 'networkidle' });
  await expect(onb).toBeHidden();
  await expect(page.locator('#onboardingResumePill')).toBeVisible();

  // Wait for initial seeded finding and pre-flight estimate
  await expect(page.locator('#findingsList')).toContainText('Interpolated SQL query');
  await expect(page.locator('#estimateSummary')).toContainText('files');

  // 1b. Calm 2-Column Studio controls: Sidebar Collapse, Zen Mode, Scan Config Drawer
  await page.click('#sidebarToggleBtn');
  await expect(page.locator('body')).toHaveClass(/sidebar-collapsed/);
  await page.click('#sidebarToggleBtn');
  await expect(page.locator('body')).not.toHaveClass(/sidebar-collapsed/);

  await page.keyboard.press('Control+Shift+Z');
  await expect(page.locator('body')).toHaveClass(/zen-mode/);
  await page.click('#zenExitFloatBtn');
  await expect(page.locator('body')).not.toHaveClass(/zen-mode/);

  await page.click('#scanConfigToggleBtn');
  await expect(page.locator('#scanConfigDrawer')).toBeVisible();
  await page.click('#scanConfigToggleBtn');
  await expect(page.locator('#scanConfigDrawer')).toBeHidden();

  // 2. Settings Modal width >= 750px & sidebar + controls never cramped
  await page.click('#settingsBtn');
  const settingsBox = await page.locator('#settingsModal').boundingBox();
  expect(settingsBox).not.toBeNull();
  expect(settingsBox!.width).toBeGreaterThanOrEqual(750);

  // Switch through AI (Quick Add card upfront + expand Advanced for 15 providers, Named Profile Vault, Pollinations notice & Detect Local Models) & Privacy panes
  await page.click('[data-spane="ai"]');
  await expect(page.locator('#quickAiProvider')).toBeVisible();
  await expect(page.locator('#quickAiSaveActivateBtn')).toBeVisible();
  await page.click('#spane-ai details.advanced-ai-details > summary');
  await expect(page.locator('#aiProfileSelect')).toBeVisible();
  await expect(page.locator('#settingsFallbackProvider')).toBeVisible();
  await expect(page.locator('#detectLocalModelsBtn')).toBeVisible();
  await page.selectOption('#dialProvider', 'pollinations-free');
  await expect(page.locator('#pollinationsPrivacyBox')).toBeVisible();
  await page.selectOption('#dialProvider', 'gemini');
  await expect(page.locator('#pollinationsPrivacyBox')).toBeHidden();
  await page.click('[data-spane="advanced"]');
  await expect(page.locator('#storageHealthBox')).toBeVisible();
  await expect(page.locator('#settingsAirGapMode')).toBeVisible();
  await expect(page.locator('#settingsPrivacyFirewall')).toBeVisible();
  await expect(page.locator('#exportBackupBtn')).toBeVisible();

  // Outer toolbar omits static #versionPill; check Settings Live Search works
  await expect(page.locator('#versionPill')).toHaveCount(0);
  await page.fill('#settingsSearchInput', 'Air-Gap');
  await expect(page.locator('#spane-advanced')).toBeVisible();
  await page.fill('#settingsSearchInput', '');

  // 2b. Test all 20 Visual Themes via Swatch Picker + All/Dark/Light filters (including Sakura Pink & Blush Rose Light)
  await page.click('[data-spane="general"]');
  const swatches = page.locator('.theme-swatch-card');
  await expect(swatches).toHaveCount(20);
  await page.click('.theme-filter-btn[data-tfilter="light"]');
  await expect(swatches).toHaveCount(4);
  await page.click('.theme-filter-btn[data-tfilter="dark"]');
  await expect(swatches).toHaveCount(16);
  await page.click('.theme-filter-btn[data-tfilter="all"]');
  await expect(swatches).toHaveCount(20);

  const expectedThemes = [
    'obsidian', 'slate', 'nord', 'tokyo', 'emerald', 'rose', 'dracula', 'amber', 'light', 'paper',
    'pink', 'blush', 'catppuccin', 'gruvbox', 'synthwave', 'ocean', 'forest', 'crimson', 'solarized', 'contrast'
  ];
  for (let i = 0; i < expectedThemes.length; i++) {
    await swatches.nth(i).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', expectedThemes[i]!);
  }
  await swatches.first().click();

  // 3. Test Arabic RTL mode & verify zero horizontal overflow, then restore English
  await page.click('[data-spane="general"]');
  await page.selectOption('#settingsLangSelect', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  const rtlOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
  expect(rtlOverflow).toBe(false);
  await page.selectOption('#settingsLangSelect', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  // Close Settings
  await page.locator('#settingsModal .settings-header button:has-text("Close")').click();

  // Check purpose-built CodePulse & View menubar controls (no Settings modal blocking Top-Layer)
  await page.click('#menuCodePulseBtn');
  await expect(page.locator('#menuCodePulseVer')).toBeVisible();
  await expect(page.locator('#menuCheckUpdatesBtn')).toBeVisible();
  await page.click('#menuViewBtn');
  await expect(page.locator('#viewMenuScaleRow')).toBeVisible();
  await expect(page.locator('#viewMenuDensityRow')).toBeVisible();
  await page.click('#menuThemePickerTrigger');
  await expect(page.locator('#menuThemeSub .menu-theme-item')).toHaveCount(20);
  await page.keyboard.press('Escape');

  // 4. Resume Onboarding via sidebar pill -> Privacy Step 4 -> Interactive Tour Step 5 (standalone primary CTA!) -> Complete
  await page.click('#onboardingResumePill .sidebar-setup-btn');
  await expect(page.locator('#onboardingModal')).toBeVisible();
  await page.click('#wizTab4');
  await expect(page.locator('#wizAcceptTerms')).toBeVisible();
  await expect(page.locator('#wizTelemetryPreviewBox')).toBeAttached();
  await page.click('#wizStep4 button:has-text("Save & Continue to Tour")');
  await expect(page.locator('#wizStep5')).toBeVisible();
  await expect(page.locator('#wizStep5')).toContainText('Know Every Button in 15 Seconds');
  await expect(page.locator('#wizLaunchWorkspaceBtn')).toHaveCount(0);
  await expect(page.locator('#wizSpotlightTourBtn')).toHaveClass(/btn-primary/);
  await page.click('#wizSpotlightTourBtn');
  await expect(page.locator('#spotlightTourPopover')).toBeVisible();
  await page.click('#tourSkipBtn');
  await expect(page.locator('#onboardingModal')).toBeHidden();
  await expect(page.locator('#onboardingResumePill')).toBeHidden();

  // 5. Expand Finding -> Open Interactive Split Diff Viewer -> Explain Simply + Switch modes
  await page.locator('.finding-row').first().click();
  await page.locator('button:has-text("Split Diff Viewer")').first().click();
  await expect(page.locator('#splitDiffModal')).toBeVisible();
  await expect(page.locator('#splitDiffBody')).toContainText('Before (HEAD / Base)');
  await expect(page.locator('#splitDiffBody')).toContainText('After (Working Tree / PR)');
  await expect(page.locator('#splitDiffIdeLinks')).toContainText('Open in VS Code');
  await page.click('#splitDiffExplainBtn');
  await expect(page.locator('#splitDiffExplainSlot')).toBeVisible();
  await expect(page.locator('#splitDiffExplainSlot')).toContainText('Golden Rule');
  await page.click('button[data-diffmode="autofix"]');
  await expect(page.locator('#splitDiffBody')).toContainText('Proposed Auto-Fix Patch Preview');
  await page.click('button[data-diffmode="monaco"]');
  await expect(page.locator('#monacoDiffHost')).toBeVisible();
  await page.locator('#splitDiffModal button:has-text("Close")').click();

  // 5b. Open Collapsible AI Drawer -> Chat @-mention autocomplete & Live Runner Console (@xterm/xterm) toggle
  await page.click('#aiDrawerToggleBtn');
  await expect(page.locator('#aiAssistantDrawer')).toBeVisible();
  await page.fill('#chatInput', '@');
  await expect(page.locator('#chatMentionPopover')).toBeVisible();
  await page.locator('#chatMentionPopover .mention-opt').first().click();
  await expect(page.locator('#chatMentionPopover')).toBeHidden();
  await page.click('#aiDrawerToggleBtn');
  await expect(page.locator('#aiAssistantDrawer')).toBeHidden();
  await page.click('#runnerConsoleToggleBtn');
  await expect(page.locator('#runnerDrawer')).toHaveClass(/is-open/);
  await expect(page.locator('#runnerDrawer')).toBeVisible();
  await page.click('#runnerConsoleToggleBtn');
  await expect(page.locator('#runnerDrawer')).toBeHidden();

  // 6. Security Trends Dashboard Tab (Apache ECharts SVGs + Both SBOM buttons + Export PNG + License Breakdown)
  await page.click('button[data-tab="trends"]');
  await expect(page.locator('#trendsContainer')).toContainText('Pulse Score & Vulnerability Velocity');
  await expect(page.locator('#trendsContainer')).toContainText('Mean Time to Remediate');
  await expect(page.locator('#trendsContainer')).toContainText('Dependency License Breakdown Audit');
  await expect(page.locator('#echartsVelocityBox svg')).toBeVisible();
  await expect(page.locator('#exportSpdxSbomBtn')).toBeVisible();

  // 6-seo. Dual-Engine SEO, GEO & Page Vitals Studio Tab (Ctrl+5): Live URL Desktop + Mobile Vitals + Passive DAST + Code Audit + Saved History
  await page.click('button[data-tab="seoGeo"]');
  await expect(page.locator('#seoPassiveDastChk')).toBeChecked();
  await page.fill('#seoLiveUrlInput', serverUrl);
  await page.click('#runLiveSeoBtn');
  await expect(page.locator('#seoLiveOutput')).toContainText('Desktop Core Web Vitals (1440×900)', { timeout: 45000 });
  await expect(page.locator('#seoLiveOutput')).toContainText('Mobile Core Web Vitals (390×844)');
  await expect(page.locator('#seoLiveOutput')).toContainText('Live AI Crawler Matrix');
  await expect(page.locator('#seoLiveOutput')).toContainText('Passive DAST');
  await page.click('.seo-sub-btn[data-seomode="code"]');
  await page.click('#runCodeSeoBtn');
  await expect(page.locator('#seoCodeOutput')).toContainText('Copy robots.txt');
  await page.click('.seo-sub-btn[data-seomode="history"]');
  await expect(page.locator('#seoHistoryOutput')).toContainText(serverUrl);

  // 6a. Main Audit Tab (Pulse + PageRank Hubs + Complexity Hotspots + Dead Code)
  await page.click('button[data-tab="mainAudit"]');
  await page.click('#refreshPageRankBtn');
  await expect(page.locator('#mainAuditPageRankBox')).toContainText('pay.ts');
  await page.click('#refreshComplexityBtn');
  await expect(page.locator('#mainAuditComplexityBox')).toContainText('charge');
  await page.click('#runDeadCodeBtn');
  await expect(page.locator('#mainAuditDeadCodeBox')).toContainText('Unused Files:');

  // 6a-1b. Blast Radius Graph Tab (Dagre Flow DAG + Sigma WebGL Map + Filters)
  await page.click('button[data-tab="graph"]');
  await page.click('.graph-filter-btn[data-gfilter="callers"]');
  await page.click('.graph-filter-btn[data-gfilter="all"]');
  await expect(page.locator('#graphStats')).toContainText('nodes');
  await page.click('#graphViewSigmaBtn');
  await expect(page.locator('#sigmaWebglHost')).toBeVisible();
  await page.click('#graphViewDagreBtn');
  await expect(page.locator('#blastSvg')).toBeVisible();

  // 6a-2. Project Docs Studio Tab (all 5 buttons + rendered Markdown + Mermaid SVG + Fullscreen Lightbox + Copy + AI Explain)
  await page.click('button[data-tab="docs"]');
  await expect(page.locator('#docsOutput .md-prose').first()).toBeVisible({ timeout: 15000 });
  const docBtns = page.locator('.doc-sec-btn');
  await expect(docBtns).toHaveCount(5);
  await page.click('.doc-sec-btn[data-docsec="sequenceDiagramMd"]');
  await expect(page.locator('.doc-sec-btn[data-docsec="sequenceDiagramMd"]')).toHaveClass(/btn-primary/);
  await page.click('.doc-sec-btn[data-docsec="apiCatalogMd"]');
  await page.click('.doc-sec-btn[data-docsec="databaseErdMd"]');
  await page.click('.doc-sec-btn[data-docsec="rbacMatrixMd"]');
  await page.click('.doc-sec-btn[data-docsec="architectureMd"]');
  await expect(page.locator('#docsOutput .mermaid-box svg').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#docsOutput button:has-text("Fullscreen")').first().click();
  await expect(page.locator('#mermaidLightboxModal')).toBeVisible();
  await page.locator('#mermaidLightboxModal button:has-text("Close")').click();
  await page.click('#aiExplainDocsBtn');
  await expect(page.locator('#docsAiExplainSlot')).toBeVisible();

  // 6a-3. Rules & Output Routing Tab (Layer Guard, ast-grep, Live Playground, Git Hook status, Watch Mode & .codepulseignore)
  await page.click('button[data-tab="rules"]');
  await page.click('#runLayerCheckBtn');
  await expect(page.locator('#layerCyclesResult')).toContainText('Circular Cycles');
  await page.click('#runAstGrepBtn');
  await expect(page.locator('#astGrepResultsBox')).toContainText('AST Diagnostics');
  await page.fill('#astPlaygroundPattern', 'db.query($$$ARGS)');
  await page.click('#testAstPatternBtn');
  await expect(page.locator('#astPlaygroundOut')).toContainText('pay.ts');
  await expect(page.locator('#gitHookStatusBox')).not.toBeEmpty();
  await page.check('#watchEnabledToggle');
  await page.click('#saveAutomationBtn');
  await expect(page.locator('#automationStatusLine')).toContainText('ACTIVE');
  await page.fill('#newIgnorePatternInput', '*.snap');
  await page.click('#addIgnorePatternBtn');
  await expect(page.locator('#ignorePatternsChips')).toContainText('*.snap');

  // 6b. + Git URL Modal (Public Repo / PR URL pre-flight parse + Contributor buttons visible + Open Saved Report modal)
  await page.click('button[data-tab="findings"]');
  await expect(page.locator('#draftPrFeedbackBtn')).toBeVisible();
  await expect(page.locator('#contributePrBtn')).toBeVisible();
  await expect(page.locator('#findingsSortSelect option[value="kev_epss"]')).toHaveCount(1);
  await page.selectOption('#findingsSortSelect', 'kev_epss');
  await page.selectOption('#findingsSortSelect', 'severity');
  await page.click('#moreActionsBtn');
  await page.click('#moreActionsMenu button:has-text("Open Saved Report")');
  await expect(page.locator('#savedReportModal')).toBeVisible();
  await page.locator('#savedReportModal button:has-text("Close")').click();

  await page.click('#importGitUrlBtn');
  await expect(page.locator('#gitUrlModal')).toBeVisible();
  await page.fill('#gitUrlInput', 'https://github.com/codepulse-oss/CodePulse/pull/123');
  await expect(page.locator('#gitUrlParsedPreview')).toContainText('Pull/Merge Request #123');
  await page.locator('#gitUrlModal button:has-text("Close")').click();
  await expect(page.locator('#gitUrlModal')).toBeHidden();

  // 7. Mobile/Narrow Responsive Breakpoint (700px collapses settings sidebar cleanly)
  await page.setViewportSize({ width: 700, height: 900 });
  await page.click('#settingsBtn');
  const cols = await page.locator('.settings-shell').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
  expect(cols.split(' ').length).toBe(1);

  expect(consoleErrors).toEqual([]);
});

test('v3.2.0 Controls: Test Suite Mode, Exhaustive Fortress Depth, Interactive Terminal, #authModal Close, 9 Languages & Credits Registry', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
    console.error('[E2E pageerror]', err.message);
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(serverUrl, { waitUntil: 'networkidle' });
  if (await page.locator('#onboardingModal').isVisible()) {
    await page.click('#wizSkipTopBtn');
    await expect(page.locator('#onboardingModal')).toBeHidden();
  }
  await expect(page.locator('#findingsList')).toContainText('Interpolated SQL query');

  await expect(page.locator('#launchMode option[value="test-suite"]')).toHaveCount(1);
  await expect(page.locator('#launchDepth option[value="exhaustive_fortress"]')).toHaveCount(1);
  await page.click('#scanConfigToggleBtn');
  await expect(page.locator('#scanConfigDrawer')).toBeVisible();
  await page.selectOption('#launchMode', 'test-suite');
  await page.selectOption('#launchDepth', 'exhaustive_fortress');
  await page.selectOption('#launchMode', 'debate');
  await page.click('#scanConfigToggleBtn');

  if (!(await page.locator('#runnerDrawer').isVisible())) {
    await page.click('#runnerConsoleToggleBtn');
  }
  await expect(page.locator('#runnerDrawer')).toHaveClass(/is-open/);
  await expect(page.locator('#runnerDrawer')).toBeVisible();
  await expect(page.locator('#terminalCmdInput')).toBeVisible();
  await page.click('#runnerDrawer button:has-text("git status")');
  await expect(page.locator('#xtermContainer')).toHaveAttribute('data-runner-log', /\$ git status -s/, { timeout: 10000 });
  await page.click('#runnerConsoleToggleBtn');

  await page.evaluate(() => (document.getElementById('authModal') as HTMLDialogElement | null)?.showModal());
  await expect(page.locator('#authModal')).toBeVisible();
  await page.locator('#authModal button[data-i18n="btnCancel"]').click();
  await expect(page.locator('#authModal')).toBeHidden();

  await page.click('#settingsBtn');
  await page.click('button[data-spane="credits"]');
  await expect(page.locator('#spane-credits')).toBeVisible();
  await expect(page.locator('#creditsContributorsList')).toContainText('ymorningstar', { timeout: 10000 });
  await expect(page.locator('#creditsEcosystemsList')).toContainText('web-tree-sitter');

  await page.click('button[data-spane="general"]');
  for (const loc of ['ar', 'es', 'fr', 'de', 'zh', 'ja', 'pt', 'ko', 'en']) {
    await page.selectOption('#settingsLangSelect', loc);
    await expect(page.locator('html')).toHaveAttribute('dir', loc === 'ar' ? 'rtl' : 'ltr');
    await expect(page.locator('html')).toHaveAttribute('lang', loc);
  }
  await page.locator('#settingsModal button[data-i18n="btnClose"]').first().click();

  // v3.2.7 Responsive Zero-Right-Clipping Geometry Audit (1280x800 & 1440x900, Terminal open & closed) + What's New modal
  for (const vp of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(vp);
    await page.click('button[data-tab="findings"]');
    for (const openTerm of [false, true]) {
      if (openTerm && !(await page.locator('#runnerDrawer').isVisible())) {
        await page.click('#runnerConsoleToggleBtn');
      } else if (!openTerm && (await page.locator('#runnerDrawer').isVisible())) {
        await page.click('#runnerConsoleToggleBtn');
      }
      const clipAudit = await page.evaluate(() => {
        const vw = window.innerWidth;
        const header = document.getElementById('appTopbar')?.getBoundingClientRect();
        const toolbar = document.getElementById('findingsToolbar')?.getBoundingClientRect();
        const card = document.querySelector('#findingsList .finding-card')?.getBoundingClientRect();
        return {
          vw,
          docOverflow: document.documentElement.scrollWidth - vw,
          headerRightOverflow: header ? header.right - vw : 0,
          toolbarRightOverflow: toolbar ? toolbar.right - vw : 0,
          cardRightOverflow: card ? card.right - vw : 0
        };
      });
      expect(clipAudit.docOverflow).toBeLessThanOrEqual(2);
      expect(clipAudit.headerRightOverflow).toBeLessThanOrEqual(2);
      expect(clipAudit.toolbarRightOverflow).toBeLessThanOrEqual(2);
      expect(clipAudit.cardRightOverflow).toBeLessThanOrEqual(2);
    }
  }
  if (await page.locator('#runnerDrawer').isVisible()) {
    await page.click('#runnerConsoleToggleBtn');
  }
  await page.evaluate(() => (window as unknown as { openWhatsNewModal?: () => void }).openWhatsNewModal?.());
  await expect(page.locator('#whatsNewModal')).toBeVisible();
  await page.click('#whatsNewContinueBtn');
  await expect(page.locator('#whatsNewModal')).toBeHidden();

  expect(consoleErrors).toEqual([]);
});
