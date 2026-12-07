import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '../..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * clamp01(t);
}

function mixRgb(c1, c2, t) {
  const k = clamp01(t);
  return [c1[0] + (c2[0] - c1[0]) * k, c1[1] + (c2[1] - c1[1]) * k, c1[2] + (c2[2] - c1[2]) * k];
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function distSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp01(((px - x1) * dx + (py - y1) * dy) / l2);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distPolyline(px, py, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const s = distSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (s < d) d = s;
  }
  return d;
}

/**
 * Render an antialiased 120-space geometric CodePulse emblem (squircle + faceted gradient shield + emerald pulse wave).
 */
function buildPngBuffer(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = size / 120;
  const shieldPts = [
    [60, 19],
    [93, 34],
    [93, 61],
    [87, 79],
    [75, 93],
    [60, 102.5],
    [45, 93],
    [33, 79],
    [27, 61],
    [27, 34],
    [60, 19]
  ];
  const pulsePts = [
    [35, 62],
    [46.5, 62],
    [53.5, 43],
    [62.5, 77.5],
    [70.5, 53.5],
    [75.5, 62],
    [85, 62]
  ];
  const aa = 1.15 / scale;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    const sy = (y + 0.5) / scale;
    for (let x = 0; x < size; x++) {
      const sx = (x + 0.5) / scale;
      const px = rowStart + 1 + x * 4;

      const dBox = sdRoundedBox(sx, sy, 60, 60, 56, 56, 28);
      if (dBox > aa) {
        raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0;
        continue;
      }

      const diag = (sx + sy) / 240;
      let rgb = mixRgb([17, 24, 39], [7, 10, 16], diag);

      const dGlow = Math.hypot(sx - 60, sy - 56) / 46;
      if (dGlow < 1) {
        const gStrength = Math.pow(1 - dGlow, 1.8) * 0.24;
        rgb = mixRgb(rgb, [16, 185, 129], gStrength);
      }

      // Subtle rim highlight along squircle edge
      const rimAlpha = clamp01(1 - Math.abs(dBox + 1) / (1.3 + aa)) * 0.42;
      if (rimAlpha > 0) {
        const rimCol = mixRgb([56, 189, 248], [16, 185, 129], diag);
        rgb = mixRgb(rgb, rimCol, rimAlpha);
      }

      // Shield outer stroke
      const dShield = distPolyline(sx, sy, shieldPts);
      const shieldAlpha = clamp01((2.25 - dShield) / aa);
      if (shieldAlpha > 0) {
        const sGrad = diag < 0.5 ? mixRgb([56, 189, 248], [99, 102, 241], diag * 2) : mixRgb([99, 102, 241], [16, 185, 129], (diag - 0.5) * 2);
        rgb = mixRgb(rgb, sGrad, shieldAlpha);
      }

      // Pulse waveform + peak beacon
      const dPulse = distPolyline(sx, sy, pulsePts);
      const pulseAlpha = clamp01((2.4 - dPulse) / aa);
      if (pulseAlpha > 0) {
        const pGrad = mixRgb([56, 189, 248], [16, 185, 129], (sx - 35) / 50);
        rgb = mixRgb(rgb, pGrad, pulseAlpha);
      }
      const dPeak = Math.hypot(sx - 53.5, sy - 43);
      const peakAlpha = clamp01((3.5 - dPeak) / aa);
      if (peakAlpha > 0) {
        rgb = mixRgb(rgb, [110, 231, 183], peakAlpha);
      }

      const outerAlpha = clamp01((-dBox + aa * 0.5) / aa);
      raw[px] = Math.round(rgb[0]);
      raw[px + 1] = Math.round(rgb[1]);
      raw[px + 2] = Math.round(rgb[2]);
      raw[px + 3] = Math.round(outerAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function generateIcons() {
  const png512 = buildPngBuffer(512);
  const png256 = buildPngBuffer(256);

  // Wrap 256x256 PNG inside standard ICO container
  const icoHeader = Buffer.alloc(6);
  icoHeader.writeUInt16LE(0, 0);
  icoHeader.writeUInt16LE(1, 2);
  icoHeader.writeUInt16LE(1, 4);

  const dirEntry = Buffer.alloc(16);
  dirEntry[0] = 0; // 256px
  dirEntry[1] = 0;
  dirEntry[2] = 0;
  dirEntry[3] = 0;
  dirEntry.writeUInt16LE(1, 4);
  dirEntry.writeUInt16LE(32, 6);
  dirEntry.writeUInt32LE(png256.length, 8);
  dirEntry.writeUInt32LE(22, 12);

  return { png: png512, ico: Buffer.concat([icoHeader, dirEntry, png256]) };
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) {
      await copyDir(s, d);
    } else if (e.isFile() && !e.name.endsWith('.map')) {
      await fs.copyFile(s, d);
    }
  }
}

async function main() {
  const buildDir = path.join(desktopRoot, 'build');
  const resourcesDir = path.join(desktopRoot, 'resources');
  const distDir = path.join(desktopRoot, 'dist');
  await fs.mkdir(buildDir, { recursive: true });
  await fs.mkdir(resourcesDir, { recursive: true });
  await fs.mkdir(distDir, { recursive: true });

  // 1. Icons
  const { png, ico } = generateIcons();
  await fs.writeFile(path.join(buildDir, 'icon.png'), png);
  await fs.writeFile(path.join(buildDir, 'icon.ico'), ico);
  await fs.writeFile(path.join(resourcesDir, 'icon.png'), png);

  // 2. Copy Cockpit UI static files & full offline legal documents
  await copyDir(path.join(repoRoot, 'apps', 'web', 'public'), path.join(resourcesDir, 'public'));
  for (const legalName of ['PRIVACY.md', 'TERMS.md', 'LICENSE']) {
    await fs.copyFile(path.join(repoRoot, legalName), path.join(resourcesDir, legalName)).catch(() => undefined);
  }

  // 3. Copy Tree-sitter WASM grammars & runtime
  const wasmOut = path.join(resourcesDir, 'wasm');
  await fs.mkdir(wasmOut, { recursive: true });
  const wasmsDir = path.join(repoRoot, 'node_modules', 'tree-sitter-wasms', 'out');
  const wtsWasm = path.join(repoRoot, 'node_modules', 'web-tree-sitter', 'tree-sitter.wasm');
  await fs.copyFile(wtsWasm, path.join(wasmOut, 'tree-sitter.wasm'));
  await copyDir(wasmsDir, wasmOut);

  // 4. Bundle main.ts & preload.ts into clean CommonJS files for Electron
  await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src', 'main.ts')],
    outfile: path.join(distDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: [
      'electron',
      'node:sqlite',
      'playwright',
      '@playwright/test',
      '@ast-grep/napi',
      '@ast-grep/napi-*',
      'oxlint',
      '@oxlint/*'
    ],
    define: {
      'import.meta.url': 'importMetaUrl',
      '__CODEPULSE_TELEMETRY_ENDPOINT__': JSON.stringify(process.env.CODEPULSE_TELEMETRY_ENDPOINT || '')
    },
    banner: {
      js: 'const importMetaUrl = require("url").pathToFileURL(__filename).href;'
    }
  });

  await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src', 'preload.ts')],
    outfile: path.join(distDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron']
  });

  await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src', 'worker.ts')],
    outfile: path.join(distDir, 'worker.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: [
      'electron',
      'node:sqlite',
      'playwright',
      '@playwright/test',
      '@ast-grep/napi',
      '@ast-grep/napi-*',
      'oxlint',
      '@oxlint/*'
    ],
    define: {
      'import.meta.url': 'importMetaUrl',
      '__CODEPULSE_TELEMETRY_ENDPOINT__': JSON.stringify(process.env.CODEPULSE_TELEMETRY_ENDPOINT || '')
    },
    banner: {
      js: 'const importMetaUrl = require("url").pathToFileURL(__filename).href;'
    }
  });

  // 5. Stage clean dependency-free app directory for electron-builder
  const stageDir = path.join(desktopRoot, 'app-stage');
  await fs.mkdir(path.join(stageDir, 'dist'), { recursive: true });
  await fs.copyFile(path.join(distDir, 'main.cjs'), path.join(stageDir, 'dist', 'main.cjs'));
  await fs.copyFile(path.join(distDir, 'preload.cjs'), path.join(stageDir, 'dist', 'preload.cjs'));
  await fs.copyFile(path.join(distDir, 'worker.cjs'), path.join(stageDir, 'dist', 'worker.cjs'));
  const pkg = JSON.parse(await fs.readFile(path.join(desktopRoot, 'package.json'), 'utf8'));
  await fs.writeFile(
    path.join(stageDir, 'package.json'),
    JSON.stringify(
      {
        name: 'codepulse',
        productName: 'CodePulse',
        version: pkg.version,
        author: pkg.author || 'ymorningstar <ymorningstar@users.noreply.github.com>',
        homepage: pkg.homepage || 'https://github.com/codepulse-oss/CodePulse',
        license: pkg.license || 'AGPL-3.0-only',
        description: 'CodePulse',
        main: './dist/main.cjs'
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  console.log('Desktop assets and Electron main.cjs bundle prepared successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
