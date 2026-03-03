import { execSync, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

function run(command, { allowFailure = false } = {}) {
  try {
    execSync(command, {
      stdio: 'inherit',
      shell: true,
    });
    return true;
  } catch (error) {
    if (allowFailure) {
      return false;
    }
    throw error;
  }
}

function runQuiet(command) {
  const result = spawnSync(command, {
    stdio: 'pipe',
    shell: true,
    encoding: 'utf8',
  });

  return {
    success: result.status === 0,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function sleepMs(ms) {
  const buffer = new SharedArrayBuffer(4);
  const view = new Int32Array(buffer);
  Atomics.wait(view, 0, 0, ms);
}

function isWindowsLockError(text) {
  return /EBUSY|EPERM|ENOTEMPTY/i.test(text);
}

function cleanReleaseDirectory() {
  const releaseDir = resolve('release');
  if (!existsSync(releaseDir)) {
    return { success: true, errorText: '' };
  }

  try {
    rmSync(releaseDir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 250,
    });
    return { success: true, errorText: '' };
  } catch (error) {
    const errorText = error instanceof Error ? error.message : String(error);
    return { success: false, errorText };
  }
}

function releaseWindowsLocks() {
  if (process.platform !== 'win32') {
    return;
  }

  runQuiet('taskkill /F /IM "Stream Remux Cleaner.exe"');
  runQuiet('taskkill /F /IM "Stream Remux Cleaner 0.1.0.exe"');
  runQuiet('taskkill /F /IM "Stream Remux Cleaner*.exe"');
}

function cleanReleaseWithRetry() {
  if (process.platform !== 'win32') {
    const result = cleanReleaseDirectory();
    if (!result.success) {
      throw new Error(`Failed to clean release directory: ${result.errorText}`);
    }
    return true;
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = cleanReleaseDirectory();
    if (result.success) {
      return true;
    }

    const lockError = isWindowsLockError(result.errorText);
    if (!lockError) {
      throw new Error(`Failed to clean release directory: ${result.errorText}`);
    }

    console.warn(`release cleanup locked (attempt ${attempt}/${maxAttempts}). Retrying...`);
    releaseWindowsLocks();
    sleepMs(1200);
  }

  return false;
}

function runDist() {
  if (process.platform !== 'win32') {
    throw new Error('npm run dist is currently supported only on Windows hosts.');
  }

  const cleaned = cleanReleaseWithRetry();
  run('npm run build');

  run('node scripts/generate-win-icon.mjs');

  run('node scripts/prepare-ffmpeg-win.mjs');
  const hasUpx = run('upx --version', { allowFailure: true });
  if (hasUpx) {
    run('node scripts/compress-ffmpeg-win.mjs');
  } else {
    console.warn('UPX is not installed. Skipping binary compression.');
  }

  if (!cleaned) {
    const fallbackOutputDir = `release-fallback-${Date.now()}`;
    console.warn(`release directory is still locked. Building to ${fallbackOutputDir} instead.`);
    run(`electron-builder --config.directories.output=${fallbackOutputDir}`);
    return;
  }

  run('electron-builder');
}

try {
  runDist();
} catch (error) {
  console.error(error);
  process.exit(1);
}
