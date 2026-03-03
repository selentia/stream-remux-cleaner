import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const binDir = path.join(repoRoot, 'resources', 'bin', 'win');
const targets = ['ffmpeg.exe', 'ffprobe.exe'].map((name) => path.join(binDir, name));

function ensureTargets() {
  for (const target of targets) {
    if (!fs.existsSync(target)) {
      throw new Error(`Missing binary for UPX compression: ${target}`);
    }
  }
}

function compressWithUpx(executablePath) {
  execFileSync('upx', ['--best', '--lzma', executablePath], { stdio: 'inherit' });
}

function verifyExecutable(executablePath) {
  execFileSync(executablePath, ['-version'], { stdio: 'ignore' });
}

function compress() {
  ensureTargets();
  for (const target of targets) {
    compressWithUpx(target);
    verifyExecutable(target);
  }

  console.log('UPX compression complete:', binDir);
}

try {
  compress();
} catch (error) {
  console.error(error);
  process.exit(1);
}
