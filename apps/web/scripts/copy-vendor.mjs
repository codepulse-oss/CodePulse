import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
