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

test.beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-v332-e2e-'));
  const repoDir = path.join(tmpDir, 'demo-app');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(path.join(repoDir, 'src', 'auth.ts'), 'export function auth(u: string) { return eval(u); }\n', 'utf8');

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'cp.db'),
    envPath: path.join(tmpDir, '.env'),
    appVersion: '3.3.2',
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });
  serverUrl = srv.url;
  closeServer = srv.close;

  const repoRes = await srv.app.inject({ method: 'POST', url: '/api/repos', payload: { name: 'demo-app', localPath: repoDir } });
  const repoId = (repoRes.json() as { repo: { id: string } }).repo.id;
  srv.db.upsertRepo({
    name: 'acme/webapp',
    localPath: path.join(tmpDir, 'AppData', 'Roaming', 'CodePulse', 'repos', 'acme', 'webapp'),
    sourceType: 'github',
    githubOwner: 'acme',
    githubRepo: 'webapp',
    providerUrl: 'https://github.com/acme/webapp'
  });
  await srv.app.inject({ method: 'PUT', url: '/api/settings', payload: { consentCompleted: true } });

  const findings = [
    {
      id: 'f-corr-1',
      severity: 'critical' as const,
      confidence: 0.98,
      category: 'security' as const,
      title: 'Dangerous eval(u) execution',
      body: 'Arbitrary code execution via eval()',
      file: 'src/auth.ts',
      line_start: 1,
      line_end: 1,
      rule_id: 'CP-AST-EVAL',
      source: 'hybrid' as const,
      corroborated_by: ['builtin-sast', 'semgrep', 'oxlint'],
      call_path: ['POST /login', 'auth', 'eval'],
      blast_radius: { risk_score: 92, direct_callers: ['loginRoute'], affected_tests: [], impacted_files: ['src/auth.ts'] },
      recommendation: 'Remove eval() and parse input strictly.',
      patch_suggestion: '-export function auth(u: string) { return eval(u); }\n+export function auth(u: string) { return JSON.parse(u); }',
      status: 'open' as const
    },
    {
      id: 'f-fixed-2',
      severity: 'medium' as const,
      confidence: 0.85,
      category: 'quality' as const,
      title: 'Verified resolved lint item',
      body: 'Already fixed',
      file: 'src/utils.ts',
      line_start: 4,
      line_end: 4,
      source: 'oxlint' as const,
      blast_radius: { risk_score: 20, direct_callers: [], affected_tests: [], impacted_files: [] },
      recommendation: 'No action needed',
      status: 'verified_fixed' as const
    }
  ];

  const job = srv.db.createJob({ repoId, target: 'directory', mode: 'comprehensive' });
  srv.db.saveFindings(job.id, repoId, findings);
  srv.db.updateJobProgress(job.id, {
    status: 'completed',
    progress: 100,
    verdict: 'CHANGES_REQUESTED',
    mergeGatePassed: false,
    summary: 'Found 1 critical blocker and 1 resolved item.',
    result: {
      verdict: 'CHANGES_REQUESTED',
      summary: 'Found 1 critical blocker and 1 resolved item.',
      merge_gate: { passed: false, blockers_count: 1, high_count: 0, reason: 'Critical eval() detected' },
      findings
    }
  });
});

test.afterAll(async () => {
  await closeServer?.();
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('v3.3.2 Power-Triage UX, Presets, Group By File, Dynamic Version, Sound Label & Arabic RTL', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(serverUrl, { waitUntil: 'domcontentloaded' });

  // Dismiss welcome wizard if shown
  const wiz = page.locator('#onboardingModal');
  if (await wiz.isVisible().catch(() => false)) {
    await page.locator('#onboardingModal button:has-text("Skip Setup"), #onboardingModal button:has-text("Finish Later")').first().click().catch(() => undefined);
  }

  // Remote GitHub repo displays clean remote URL in #repoList (never AppData\Roaming\...\repos)
  const ghItem = page.locator('#repoList .repo-item', { hasText: 'acme/webapp' });
  const ghSub = ghItem.locator('.repo-path-sub', { hasText: 'https://github.com/acme/webapp' });
  await expect(ghSub).toBeVisible();
  await expect(ghSub).toHaveAttribute('title', /Managed Local Cache:/);
  await expect(ghItem).not.toContainText('AppData');
  await expect(ghItem).not.toContainText('CodePulse\\repos');

  // Corroboration pill visible + Group by File + Quick Filter Chips
  await expect(page.locator('#findingsList')).toContainText('3+ Tools');
  await page.selectOption('#findingsGroupBy', 'file');
  await expect(page.locator('#findingsList')).toContainText('src/auth.ts');

  await page.locator('#findingsQuickFilters [data-qchip="corroborated"]').click();
  await expect(page.locator('#findingsCountLabel')).toContainText('1 / 2 shown');
  await page.locator('#findingsQuickFilters [data-qchip="all"]').click();

  // Scan Presets + Compare Models drawer launcher
  await page.locator('#scanConfigToggleBtn').click();
  await expect(page.locator('#scanPresetsBar')).toBeVisible();
  await page.locator('#scanPresetsBar button:has-text("SEO + GEO + AEO")').click();
  await expect(page.locator('#launchMode')).toHaveValue('seo-geo');

  // Dynamic version in Settings + Volume percentage label preserved after switching to Arabic RTL
  await page.evaluate(async () => {
    await (window as unknown as { setLanguage: (l: string) => Promise<void> }).setLanguage('ar');
  });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#soundFxVolLabel')).toContainText('%');
  await expect(page.locator('#settingsUpdateStatus')).toContainText('v3.3.2');

  // Zero horizontal overflow in Arabic RTL on 1366x768 laptop viewport
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});
