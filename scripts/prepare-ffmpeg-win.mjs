import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const FFMPEG_URL_ENV = 'FFMPEG_WIN_ESSENTIALS_URL';
const ffEssentialsUrlRaw = process.env[FFMPEG_URL_ENV]?.trim() ?? '';
const FFMPEG_SHA256_ENV = 'FFMPEG_WIN_ESSENTIALS_SHA256';
const FFMPEG_INSECURE_OPT_OUT_ENV = 'FFMPEG_ALLOW_INSECURE_DOWNLOAD';
const expectedSha256Raw = process.env[FFMPEG_SHA256_ENV]?.trim().toLowerCase() ?? '';
const expectedSha256 = expectedSha256Raw.replace(/^sha256:/, '');
const repoRoot = process.cwd();
const outDir = path.join(repoRoot, 'resources', 'bin', 'win');
fs.mkdirSync(outDir, { recursive: true });

const zipPath = path.join(repoRoot, '.cache', 'ffmpeg-win-essentials.zip');
fs.mkdirSync(path.dirname(zipPath), { recursive: true });

function isTruthyEnvFlag(value) {
  if (typeof value !== 'string') {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function assertDownloadSourcePolicy() {
  if (ffEssentialsUrlRaw.length === 0) {
    throw new Error(
      `${FFMPEG_URL_ENV} must be set to a pinned FFmpeg essentials archive URL (versioned package URL, not latest).`
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(ffEssentialsUrlRaw);
  } catch {
    throw new Error(`${FFMPEG_URL_ENV} must be a valid absolute URL.`);
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new Error(`${FFMPEG_URL_ENV} must use https.`);
  }

  if (/\/ffmpeg-release-essentials\.zip$/i.test(parsedUrl.pathname)) {
    throw new Error(
      `${FFMPEG_URL_ENV} must not point to the mutable latest endpoint. Use a pinned packages URL instead.`
    );
  }

  return parsedUrl.toString();
}

function assertDownloadIntegrityPolicy() {
  const insecureDownloadAllowed = isTruthyEnvFlag(process.env[FFMPEG_INSECURE_OPT_OUT_ENV]);
  if (insecureDownloadAllowed) {
    console.warn(
      `${FFMPEG_INSECURE_OPT_OUT_ENV}=1 is set. FFmpeg archive SHA256 verification is disabled for this run.`
    );
    return { verifySha256: false };
  }

  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new Error(
      `${FFMPEG_SHA256_ENV} must be set to a 64-character SHA256 hex digest. ` +
        `To bypass temporarily, set ${FFMPEG_INSECURE_OPT_OUT_ENV}=1 explicitly.`
    );
  }

  return { verifySha256: true };
}

function calculateFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);

    stream.on('data', (chunk) => {
      hash.update(chunk);
    });

    stream.on('end', () => {
      resolve(hash.digest('hex'));
    });

    stream.on('error', reject);
  });
}

async function assertDownloadedArchiveSha256(filePath) {
  const actualSha256 = await calculateFileSha256(filePath);
  if (actualSha256 !== expectedSha256) {
    fs.rmSync(filePath, { force: true });
    throw new Error(
      `FFmpeg archive SHA256 mismatch. expected=${expectedSha256}, actual=${actualSha256}. ` +
        'Downloaded archive was deleted.'
    );
  }

  console.log(`Verified FFmpeg archive SHA256: ${actualSha256}`);
}

function download(url, dest, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https
      .get(url, (res) => {
        const statusCode = res.statusCode ?? 0;
        const location = res.headers.location;

        if (statusCode >= 300 && statusCode < 400 && location) {
          file.close();
          fs.rmSync(dest, { force: true });
          if (redirectCount >= 5) {
            reject(new Error('Too many redirects while downloading FFmpeg essentials'));
            return;
          }
          const nextUrl = new URL(location, url).toString();
          download(nextUrl, dest, redirectCount + 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        if (statusCode !== 200) {
          file.close();
          fs.rmSync(dest, { force: true });
          reject(new Error(`HTTP ${statusCode}`));
          return;
        }

        res.pipe(file);
        file.on('finish', () => file.close(resolve));
      })
      .on('error', (error) => {
        file.close();
        fs.rmSync(dest, { force: true });
        reject(error);
      });
  });
}

function findExe(rootDir, name) {
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) {
      continue;
    }

    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(entryPath);
        continue;
      }
      if (entry.isFile() && entry.name.toLowerCase() === name) {
        return entryPath;
      }
    }
  }

  return null;
}

function verifyExecutable(executablePath) {
  execFileSync(executablePath, ['-version'], { stdio: 'ignore' });
}

function assertEssentialBinarySize(executablePath, maxBytes) {
  const fileSize = fs.statSync(executablePath).size;
  if (fileSize > maxBytes) {
    throw new Error(
      `Binary looks too large for essentials build: ${path.basename(executablePath)} (${Math.round(
        fileSize / 1024 / 1024
      )} MB). Check FFMPEG_WIN_ESSENTIALS_URL.`
    );
  }
}

function validateExistingBinaries() {
  const preparedFfmpeg = path.join(outDir, 'ffmpeg.exe');
  const preparedFfprobe = path.join(outDir, 'ffprobe.exe');
  if (!fs.existsSync(preparedFfmpeg) || !fs.existsSync(preparedFfprobe)) {
    return false;
  }

  verifyExecutable(preparedFfmpeg);
  verifyExecutable(preparedFfprobe);
  assertEssentialBinarySize(preparedFfmpeg, 130 * 1024 * 1024);
  assertEssentialBinarySize(preparedFfprobe, 130 * 1024 * 1024);
  return true;
}

function hasPreparedEssentials() {
  try {
    return validateExistingBinaries();
  } catch {
    return false;
  }
}

async function prepare() {
  const ffEssentialsUrl = assertDownloadSourcePolicy();
  const integrityPolicy = assertDownloadIntegrityPolicy();

  if (hasPreparedEssentials()) {
    console.log('FFmpeg essentials binaries are already prepared.');
    return;
  }

  console.log('Downloading FFmpeg essentials:', ffEssentialsUrl);
  await download(ffEssentialsUrl, zipPath);
  if (integrityPolicy.verifySha256) {
    await assertDownloadedArchiveSha256(zipPath);
  }

  const extractDir = path.join(repoRoot, '.cache', 'ffmpeg-win-essentials');
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });

  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force "${zipPath}" "${extractDir}"`], {
    stdio: 'inherit',
  });

  const ffmpeg = findExe(extractDir, 'ffmpeg.exe');
  const ffprobe = findExe(extractDir, 'ffprobe.exe');
  if (!ffmpeg || !ffprobe) {
    throw new Error('Failed to locate ffmpeg.exe/ffprobe.exe in essentials package');
  }

  fs.rmSync(path.join(outDir, 'ffmpeg.exe'), { force: true });
  fs.rmSync(path.join(outDir, 'ffprobe.exe'), { force: true });
  fs.copyFileSync(ffmpeg, path.join(outDir, 'ffmpeg.exe'));
  fs.copyFileSync(ffprobe, path.join(outDir, 'ffprobe.exe'));

  validateExistingBinaries();
  console.log('Prepared essentials binaries:', outDir);
}

prepare().catch((error) => {
  console.error(error);
  process.exit(1);
});
