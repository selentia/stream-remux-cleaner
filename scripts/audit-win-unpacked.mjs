import fs from 'node:fs';
import path from 'node:path';
import { listPackage } from '@electron/asar';

const repoRoot = process.cwd();
const winUnpackedDir = process.env.AUDIT_WIN_UNPACKED_DIR
  ? path.resolve(repoRoot, process.env.AUDIT_WIN_UNPACKED_DIR)
  : path.join(repoRoot, 'release', 'win-unpacked');
const appAsarPath = path.join(winUnpackedDir, 'resources', 'app.asar');
const winBinDir = path.join(winUnpackedDir, 'resources', 'bin', 'win');

function assertExists(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`${label} not found: ${targetPath}`);
  }
}

function assertAsarHasNoMaps() {
  const asarEntries = listPackage(appAsarPath);
  const mapEntries = asarEntries.filter((entry) => entry.endsWith('.map'));
  if (mapEntries.length > 0) {
    throw new Error(`Found source map files inside app.asar: ${mapEntries.slice(0, 10).join(', ')}`);
  }
}

function assertAsarHasNoDeadRendererFiles() {
  const asarEntries = listPackage(appAsarPath);
  const deadEntries = asarEntries.filter((entry) => entry.includes('result-panel'));
  if (deadEntries.length > 0) {
    throw new Error(`Found removed renderer artifacts in app.asar: ${deadEntries.join(', ')}`);
  }
}

function assertWinBinaries() {
  const expected = new Set(['ffmpeg.exe', 'ffprobe.exe']);
  const entries = fs
    .readdirSync(winBinDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name.toLowerCase());

  for (const required of expected) {
    if (!entries.includes(required)) {
      throw new Error(`Missing required binary in win bin directory: ${required}`);
    }
  }

  const unexpected = entries.filter((entry) => !expected.has(entry));
  if (unexpected.length > 0) {
    throw new Error(`Unexpected binaries in win bin directory: ${unexpected.join(', ')}`);
  }
}

function runAudit() {
  assertExists(winUnpackedDir, 'win-unpacked directory');
  assertExists(appAsarPath, 'app.asar');
  assertExists(winBinDir, 'win bin directory');

  assertAsarHasNoMaps();
  assertAsarHasNoDeadRendererFiles();
  assertWinBinaries();

  console.log('win-unpacked audit passed');
}

try {
  runAudit();
} catch (error) {
  console.error(error);
  process.exit(1);
}
