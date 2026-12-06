#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createCodePulseServer } from '../apps/web/dist/server.js';

const ROOT = process.cwd();
const DOCS_DIR = path.join(ROOT, 'docs');
const GIF_OUT = path.join(DOCS_DIR, 'demo.gif');
const MP4_OUT = path.join(DOCS_DIR, 'demo.mp4');
const WEBM_OUT = path.join(DOCS_DIR, 'demo.webm');

function hasFullFfmpeg() {
  const probe = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  if (probe.status !== 0 || !probe.stdout) return false;
  return probe.stdout.includes('gif') && (probe.stdout.includes('libx264') || probe.stdout.includes('mpeg4'));
}

async function seedDemoWorkspace() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-demo-'));
  const repoDir = path.join(tmpDir, 'acme-fintech');
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repoDir, 'src', 'checkout.ts'),
    [
      'export async function chargeOrder(db: any, userId: string, amountCents: number) {',
      '  // Vulnerable query fixed cleanly in Working Tree',
      '  return db.query(`SELECT * FROM orders WHERE user_id = ${userId} AND amount = ${amountCents}`);',
      '}'
    ].join('\n'),
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'src', 'auth.ts'),
    [
      'export function verifyToken(input: string, expected: string): boolean {',
      '  return input === expected;',
      '}'
    ].join('\n'),
    'utf8'
  );
  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'acme-fintech', version: '2.4.0', scripts: { test: 'node --test' } }, null, 2),
    'utf8'
  );

  const srv = await createCodePulseServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'demo.db'),
    envPath: path.join(tmpDir, '.env'),
    pollIntervalSeconds: 0,
    skipRemoteSync: true
  });

  const repoRes = await srv.app.inject({
    method: 'POST',
    url: '/api/repos',
    payload: { name: 'acme-fintech', localPath: repoDir }
  });
  const repoId = repoRes.json().repo.id;

  const findings = [
    {
      id: 'demo-f1',
      severity: 'critical',
      confidence: 0.97,
      category: 'security',
      title: '[CWE-89] Interpolated SQL query in chargeOrder()',
      body: 'Unsanitized `userId` flows into `db.query(...)` template literal without parameter bindings.',
      file: 'src/checkout.ts',
      line_start: 3,
      line_end: 3,
      rule_id: 'CP-AST-SQLI-TEMPLATE',
      source: 'sast',
      reachability: 'external_reachable',
      call_path: ['POST /api/checkout', 'chargeOrder', 'db.query'],
      archeology: {
        commitSha: '9f4a21c',
        ageDays: 2,
        author: 'Platform Team',
        summary: 'Add express checkout SQL query'
      },
      blast_radius: { risk_score: 92, direct_callers: ['routes/checkout.ts'], affected_tests: ['checkout.test.ts'], impacted_files: ['src/checkout.ts'] },
      recommendation: 'Use parameterized bindings (`$1`, `$2`) with prepared statements.',
      patch_suggestion:
        '-  return db.query(`SELECT * FROM orders WHERE user_id = ${userId} AND amount = ${amountCents}`);\n+  return db.query("SELECT * FROM orders WHERE user_id = $1 AND amount = $2", [userId, amountCents]);',
      status: 'open'
    },
    {
      id: 'demo-f2',
      severity: 'high',
      confidence: 0.91,
      category: 'security',
      title: '[CWE-208] Non-constant-time secret comparison in verifyToken()',
      body: 'Direct `===` equality leaks token length and byte prefix via timing side-channel.',
      file: 'src/auth.ts',
      line_start: 2,
      line_end: 2,
      rule_id: 'CP-SEC-TIMING',
      source: 'sast',
      reachability: 'external_reachable',
      call_path: ['POST /api/login', 'verifyToken'],
      blast_radius: { risk_score: 76, direct_callers: [], affected_tests: [], impacted_files: ['src/auth.ts'] },
      recommendation: 'Use `crypto.timingSafeEqual` on equal-length Buffers.',
      status: 'open'
    }
  ];

  // Record historical pulse trend points so Security Trends ECharts renders rich curves
  for (let i = 0; i < 4; i++) {
    const j = srv.db.createJob({ repoId, target: 'main_full', mode: 'comprehensive' });
    srv.db.saveFindings(j.id, repoId, i === 3 ? findings : [findings[0]]);
    srv.db.recordPulseScore({ repoId, jobId: j.id, findings: i === 3 ? findings : [findings[0]] });
    srv.db.updateJobProgress(j.id, {
      status: 'completed',
      progress: 100,
      verdict: 'needs-attention',
      mergeGatePassed: false,
      summary: 'Comprehensive Deep Audit completed (18 phases)',
      result: {
        verdict: 'needs-attention',
        summary: 'Comprehensive Deep Audit completed (18 phases): 1 Critical SQLi, 1 High Timing Issue.',
        merge_gate: { passed: false, blockers_count: 1, high_count: 1, reason: '1 Critical finding' },
        findings,
        next_steps: ['Apply Worktree Auto-Fix on src/checkout.ts']
      }
    });
  }

  return { tmpDir, srv };
}

function buildGifWithPillow(frames, gifPath) {
  const manifest = frames.map((f) => ({ path: f.path, durationMs: f.durationMs }));
  const py = [
    'import json, sys',
    'from PIL import Image',
    'items = json.loads(sys.argv[1])',
    'imgs = []',
    'durations = []',
    'for it in items:',
    '    im = Image.open(it["path"]).convert("RGB")',
    '    im = im.resize((960, 600), Image.Resampling.LANCZOS)',
    '    q = im.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)',
    '    imgs.append(q)',
    '    durations.append(int(it["durationMs"]))',
    'imgs[0].save(sys.argv[2], save_all=True, append_images=imgs[1:], loop=0, duration=durations, optimize=True)',
    'print("GIF saved cleanly")'
  ].join('\n');
  const res = spawnSync('python', ['-c', py, JSON.stringify(manifest), gifPath], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`Python Pillow GIF build failed: ${res.stderr || res.stdout}`);
  }
}

async function main() {
  await fs.mkdir(DOCS_DIR, { recursive: true });
  const { tmpDir, srv } = await seedDemoWorkspace();
  const framesDir = path.join(tmpDir, 'frames');
  const videoDir = path.join(tmpDir, 'video');
  await fs.mkdir(framesDir, { recursive: true });
  await fs.mkdir(videoDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } }
    });
    const page = await context.newPage();
    const frames = [];
    let frameIdx = 0;
    const snap = async (label, durationMs = 1300) => {
      await page.waitForTimeout(260);
      const outPath = path.join(framesDir, `frame_${String(frameIdx++).padStart(2, '0')}_${label}.png`);
      await page.screenshot({ path: outPath });
      frames.push({ path: outPath, durationMs });
    };

    await page.goto(srv.url, { waitUntil: 'networkidle' });

    // Scene 1: Guided 6-Stage Onboarding Modal
    await page.locator('#onboardingModal').waitFor({ state: 'visible' });
    await snap('onboarding', 1400);
    await page.click('#onboardingModal button:has-text("Finish Later")').catch(async () => {
      await page.click('#wizStartSetupBtn');
      await page.click('#wizStep1 button:has-text("Skip This Step")');
      await page.click('#wizStep2 button:has-text("Finish Later")');
    });

    // Scene 2: Calm 2-Column Cockpit + Expanded Finding
    await page.locator('.finding-row').first().waitFor({ state: 'visible' });
    await snap('cockpit_overview', 1400);
    await page.locator('.finding-row').first().click();
    await snap('finding_expanded', 1300);

    // Scene 3: Interactive Split Diff + Explain Simply
    await page.locator('button:has-text("Split Diff Viewer")').first().click();
    await page.locator('#splitDiffModal').waitFor({ state: 'visible' });
    await page.click('#splitDiffExplainBtn');
    await page.locator('#splitDiffExplainSlot').waitFor({ state: 'visible' });
    await snap('split_diff_explain', 1600);
    await page.locator('#splitDiffModal button:has-text("Close")').click();

    // Scene 4: Security Trends ECharts Dashboard
    await page.click('button[data-tab="trends"]');
    await page.locator('#echartsVelocityBox svg').waitFor({ state: 'visible' });
    await snap('security_trends', 1500);

    // Scene 5: SEO, GEO & Page Vitals Studio (Code + Live)
    await page.click('button[data-tab="seoGeo"]');
    await page.click('.seo-sub-btn[data-seomode="code"]');
    await page.click('#runCodeSeoBtn');
    await page.locator('#seoCodeOutput').waitFor({ state: 'visible' });
    await snap('seo_geo_studio', 1400);

    // Scene 6: Safe Interactive Developer Terminal (@xterm/xterm)
    await page.click('button[data-tab="findings"]');
    await page.click('#runnerConsoleToggleBtn');
    await page.locator('#runnerDrawer').waitFor({ state: 'visible' });
    await page.click('#runnerDrawer button:has-text("git status")');
    await page.waitForTimeout(450);
    await snap('interactive_terminal', 1400);
    await page.click('#runnerConsoleToggleBtn');

    // Scene 7: Sakura Pink Theme & Credits Registry
    await page.click('#settingsBtn');
    await page.locator('.theme-swatch-card').nth(10).click(); // Sakura Pink
    await snap('sakura_pink_theme', 1300);
    await page.click('button[data-spane="credits"]');
    await page.locator('#creditsContributorsList').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await snap('credits_contributors', 1600);
    await page.locator('#settingsModal button[data-i18n="btnClose"]').first().click();

    const vid = page.video();
    await context.close();
    if (vid) {
      const recordedWebm = await vid.path();
      await fs.copyFile(recordedWebm, WEBM_OUT);
    }

    if (hasFullFfmpeg()) {
      spawnSync(
        'ffmpeg',
        ['-y', '-i', WEBM_OUT, '-c:v', 'libx264', '-preset', 'fast', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', MP4_OUT],
        { stdio: 'inherit' }
      );
      spawnSync(
        'ffmpeg',
        ['-y', '-i', WEBM_OUT, '-vf', 'fps=10,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer', '-loop', '0', GIF_OUT],
        { stdio: 'inherit' }
      );
    } else {
      buildGifWithPillow(frames, GIF_OUT);
    }

    const gifStat = await fs.stat(GIF_OUT);
    const webmStat = await fs.stat(WEBM_OUT);
    console.log(
      JSON.stringify(
        {
          ok: true,
          frames: frames.length,
          gifBytes: gifStat.size,
          webmBytes: webmStat.size,
          gifPath: 'docs/demo.gif',
          webmPath: 'docs/demo.webm',
          mp4Generated: await fs
            .stat(MP4_OUT)
            .then((s) => s.size)
            .catch(() => false)
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
