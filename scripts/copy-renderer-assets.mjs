import { cp, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';

const rootDir = process.cwd();
const srcRendererDir = path.join(rootDir, 'src', 'renderer');
const distRendererDir = path.join(rootDir, 'dist', 'renderer');
const srcAssetsDir = path.join(srcRendererDir, 'assets');
const distAssetsDir = path.join(distRendererDir, 'assets');

const assets = [
  { from: 'index.html', to: 'index.html' },
  { from: 'styles.css', to: 'styles.css' },
];

await mkdir(distRendererDir, { recursive: true });

for (const asset of assets) {
  const fromPath = path.join(srcRendererDir, asset.from);
  const toPath = path.join(distRendererDir, asset.to);
  await copyFile(fromPath, toPath);
}

await cp(srcAssetsDir, distAssetsDir, { recursive: true, force: true });
