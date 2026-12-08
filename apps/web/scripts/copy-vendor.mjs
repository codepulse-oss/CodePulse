import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '../..');

function resolvePkgFile(parts) {
  return [
    path.join(webRoot, 'node_modules', ...parts),
    path.join(repoRoot, 'node_modules', ...parts)
  ];
}

async function copyFirstFound(candidates, destPath, label) {
  for (const c of candidates) {
    try {
      await fs.access(c);
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.copyFile(c, destPath);
      console.log(`Copied ${label} -> ${path.relative(repoRoot, destPath)}`);
      return true;
    } catch {
      // try next
    }
  }
  return false;
}

const vendorDir = path.join(webRoot, 'public', 'vendor');
await fs.mkdir(vendorDir, { recursive: true });

if (!(await copyFirstFound(resolvePkgFile(['mermaid', 'dist', 'mermaid.min.js']), path.join(vendorDir, 'mermaid.min.js'), 'mermaid.min.js'))) {
  throw new Error('Could not locate mermaid/dist/mermaid.min.js in node_modules.');
}

await copyFirstFound(resolvePkgFile(['@xterm', 'xterm', 'css', 'xterm.css']), path.join(vendorDir, 'xterm.css'), 'xterm.css');
await copyFirstFound(resolvePkgFile(['driver.js', 'dist', 'driver.css']), path.join(vendorDir, 'driver.css'), 'driver.css');

const fontFiles = [
  ...['400', '500', '600', '700'].flatMap((w) => [
    ['@fontsource/cairo', `cairo-arabic-${w}-normal.woff2`],
    ['@fontsource/cairo', `cairo-latin-${w}-normal.woff2`],
    ['@fontsource/plus-jakarta-sans', `plus-jakarta-sans-latin-${w}-normal.woff2`],
    ['@fontsource/plus-jakarta-sans', `plus-jakarta-sans-latin-ext-${w}-normal.woff2`],
    ['@fontsource/jetbrains-mono', `jetbrains-mono-latin-${w}-normal.woff2`]
  ]),
  // Lean Monaspace Neon 400 + 600 monospace UI accents & Satori .woff offline scorecard fonts (Latin + Arabic)
  ['@fontsource/monaspace-neon', 'monaspace-neon-latin-400-normal.woff2'],
  ['@fontsource/monaspace-neon', 'monaspace-neon-latin-600-normal.woff2'],
  ['@fontsource/cairo', 'cairo-latin-400-normal.woff'],
  ['@fontsource/cairo', 'cairo-latin-700-normal.woff'],
  ['@fontsource/cairo', 'cairo-arabic-400-normal.woff'],
  ['@fontsource/cairo', 'cairo-arabic-700-normal.woff']
];

const fontsOut = path.join(webRoot, 'public', 'fonts');
await fs.mkdir(fontsOut, { recursive: true });
let copiedFonts = 0;
for (const [pkg, file] of fontFiles) {
  const pkgPaths = [
    path.join(webRoot, 'node_modules', pkg, 'files', file),
    path.join(repoRoot, 'node_modules', pkg, 'files', file)
  ];
  for (const p of pkgPaths) {
    try {
      await fs.access(p);
      await fs.copyFile(p, path.join(fontsOut, file));
      copiedFonts++;
      break;
    } catch {
      // keep looking
    }
  }
}
console.log(`Copied ${copiedFonts} offline .woff2 font files -> ${path.relative(repoRoot, fontsOut)}`);

// Bundle modular TypeScript Cockpit UI cleanly into public/dist/app.bundle.js for web & Electron
const uiOutDir = path.join(webRoot, 'public', 'dist');
await fs.mkdir(uiOutDir, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(webRoot, 'src', 'ui', 'main.ts')],
  outfile: path.join(uiOutDir, 'app.bundle.js'),
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true,
  sourcemap: true
});
console.log(`Bundled Cockpit UI -> ${path.relative(repoRoot, path.join(uiOutDir, 'app.bundle.js'))}`);

// Build lazy-loaded Monaco Diff Editor bundle cleanly (loaded on demand when editing patches)
await esbuild.build({
  entryPoints: [path.join(webRoot, 'src', 'ui', 'monaco-diff.ts')],
  outfile: path.join(uiOutDir, 'monaco-diff.bundle.js'),
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true,
  loader: {
    '.ttf': 'file',
    '.woff2': 'file',
    '.css': 'css'
  }
});

// Build isolated WebGPU local inference worker cleanly (zero model weights bundled into Electron)
await esbuild.build({
  entryPoints: [path.join(webRoot, 'src', 'ui', 'webllm-worker.ts')],
  outfile: path.join(uiOutDir, 'webllm-worker.bundle.js'),
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true
});
console.log(`Bundled lazy WebLLM Worker -> ${path.relative(repoRoot, path.join(uiOutDir, 'webllm-worker.bundle.js'))}`);
console.log(`Bundled lazy Monaco Diff chunk -> ${path.relative(repoRoot, path.join(uiOutDir, 'monaco-diff.bundle.js'))}`);
