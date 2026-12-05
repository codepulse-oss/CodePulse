import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '../..');

const candidates = [
  path.join(webRoot, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
  path.join(repoRoot, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js')
];

let srcPath = null;
for (const c of candidates) {
  try {
    await fs.access(c);
    srcPath = c;
    break;
  } catch {
    // keep looking
  }
}

if (!srcPath) {
  throw new Error('Could not locate mermaid/dist/mermaid.min.js in node_modules.');
}

const vendorDir = path.join(webRoot, 'public', 'vendor');
await fs.mkdir(vendorDir, { recursive: true });
await fs.copyFile(srcPath, path.join(vendorDir, 'mermaid.min.js'));
console.log(`Copied mermaid.min.js -> ${path.relative(repoRoot, path.join(vendorDir, 'mermaid.min.js'))}`);

const fontFiles = [
  ...['400', '500', '600', '700'].flatMap((w) => [
    ['@fontsource/cairo', `cairo-arabic-${w}-normal.woff2`],
    ['@fontsource/cairo', `cairo-latin-${w}-normal.woff2`],
    ['@fontsource/plus-jakarta-sans', `plus-jakarta-sans-latin-${w}-normal.woff2`],
    ['@fontsource/plus-jakarta-sans', `plus-jakarta-sans-latin-ext-${w}-normal.woff2`],
    ['@fontsource/jetbrains-mono', `jetbrains-mono-latin-${w}-normal.woff2`]
  ])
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
  sourcemap: true
});
console.log(`Bundled Cockpit UI -> ${path.relative(repoRoot, path.join(uiOutDir, 'app.bundle.js'))}`);
