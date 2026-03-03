import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron';
import { isMasqueradeMp4, isTsContainer, needsTimelineReset } from '@core/detection';
import { MediaService, type RemuxRequest } from '@core/media.service';
import { parseProbeResult, type MediaInfo } from '@core/probe.parser';
import type { ProgressEventPayload } from '@core/progress.parser';
import { APP_LICENSE_TEXT, ELECTRON_LICENSE_TEXT, FFMPEG_LICENSE_TEXT } from '@main/license-texts';
import { settingsStore, type AppLocale, type AppSettings, type OutputMode } from '@main/settings';
import { IPC_CHANNELS } from '@app-types/ipc.channels';
import { JobState } from '@app-types/job-state';

interface AnalyzeRequest {
  filePath: string;
}

interface RemuxCommandRequest {
  jobId: string;
  inputPath: string;
  outputPath: string;
}

interface CancelCommandRequest {
  jobId: string;
}

interface QueueRemoveRequest {
  jobId: string;
}

interface QueueReorderRequest {
  fromJobId: string;
  toJobId: string;
}

interface OpenFolderRequest {
  filePath: string;
}

interface OpenExternalRequest {
  url: string;
}

interface SetLocaleRequest {
  locale: AppLocale;
}

interface SetOutputModeRequest {
  outputMode: OutputMode;
}

interface WindowStatePayload {
  isMaximized: boolean;
  isCustomChrome: boolean;
  platform: NodeJS.Platform;
  appVersion: string;
}

type QueueItemState = 'PENDING' | 'PROCESSING' | 'DONE' | 'ERROR' | 'CANCELLED';

interface QueueItem {
  jobId: string;
  inputPath: string;
  outputPath: string;
  thumbnailPath: string | null;
  state: QueueItemState;
  mediaInfo: MediaInfo | null;
  diagnostics: {
    isTsContainer: boolean;
    isMasqueradeMp4: boolean;
    needsTimelineReset: boolean;
  } | null;
  cancelRequested: boolean;
  error?: string;
}

type GetMainWindow = () => BrowserWindow | null;

const mediaService = new MediaService();
let handlersRegistered = false;
let queueItems: QueueItem[] = [];
let activeJobId: string | null = null;
let processingQueue = false;
let queueStarted = false;
let licenseWindow: BrowserWindow | null = null;
const MAX_CONCURRENT_THUMBNAIL_JOBS = 2;
const thumbnailTasks: Array<() => Promise<void>> = [];
let activeThumbnailJobs = 0;
const IS_CUSTOM_CHROME_PLATFORM = process.platform !== 'darwin';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function isLocale(value: unknown): value is AppLocale {
  return value === 'ko' || value === 'en';
}

function isOutputMode(value: unknown): value is OutputMode {
  return value === 'fixed' || value === 'overwrite';
}

function normalizeQueuePath(filePath: string): string {
  const normalized = path.normalize(path.resolve(filePath));
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildLicensesWindowHtml(licenses: { app: string; ffmpeg: string; electron: string }): string {
  const title = 'Licenses';
  const appTitle = 'Stream Remux Cleaner License';
  const ffmpegTitle = 'FFmpeg License';
  const electronTitle = 'Electron License';
  const closeLabel = 'Close';
  const appDescription = 'Stream Remux Cleaner is distributed under GPL-3.0-only.';
  const ffmpegDescription = 'This program includes FFmpeg, and FFmpeg is provided under GPLv3 terms.';
  const electronDescription =
    'This program includes Electron (and Chromium components), and Electron is licensed under MIT.';
  const electronNotice = 'The distribution includes LICENSE.electron.txt and LICENSES.chromium.html notice files.';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #eef3f9;
      --surface: #ffffff;
      --line: #c8d5e6;
      --text: #1a2533;
      --muted: #5a6b80;
      --blue: #2f5f93;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; font-family: 'Segoe UI', 'Malgun Gothic', 'Noto Sans KR', sans-serif; }
    body { background: var(--bg); color: var(--text); padding: 12px; }
    .shell { display: flex; flex-direction: column; gap: 10px; height: 100%; }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px 12px;
    }
    h1 { margin: 0; font-size: 15px; }
    button {
      border: 1px solid #bfd0e5;
      background: #e7f0fb;
      color: var(--blue);
      border-radius: 7px;
      min-height: 30px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    .content {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px;
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
    }
    .section { margin-bottom: 14px; }
    .section:last-child { margin-bottom: 0; }
    .section-title {
      margin: 0 0 6px;
      font-size: 13px;
      font-weight: 700;
      color: var(--blue);
    }
    p {
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
      color: var(--text);
    }
    pre {
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
      color: var(--text);
    }
  </style>
</head>
<body>
  <main class="shell">
    <header class="header">
      <h1>${escapeHtml(title)}</h1>
      <button type="button" id="close">${escapeHtml(closeLabel)}</button>
    </header>
    <section class="content">
      <article class="section">
        <h2 class="section-title">${escapeHtml(appTitle)}</h2>
        <p>${escapeHtml(appDescription)}</p>
        <pre>${escapeHtml(licenses.app)}</pre>
      </article>
      <article class="section">
        <h2 class="section-title">${escapeHtml(ffmpegTitle)}</h2>
        <p>${escapeHtml(ffmpegDescription)}</p>
        <pre>${escapeHtml(licenses.ffmpeg)}</pre>
      </article>
      <article class="section">
        <h2 class="section-title">${escapeHtml(electronTitle)}</h2>
        <p>${escapeHtml(electronDescription)}</p>
        <p>${escapeHtml(electronNotice)}</p>
        <pre>${escapeHtml(licenses.electron)}</pre>
      </article>
    </section>
  </main>
  <script>
    document.getElementById('close')?.addEventListener('click', () => window.close());
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        window.close();
      }
    });
  </script>
</body>
</html>`;
}

async function openLicenseWindow(mainWindow: BrowserWindow | null): Promise<void> {
  const licenses = {
    app: APP_LICENSE_TEXT,
    ffmpeg: FFMPEG_LICENSE_TEXT,
    electron: ELECTRON_LICENSE_TEXT,
  };

  if (licenseWindow !== null && !licenseWindow.isDestroyed()) {
    const html = buildLicensesWindowHtml(licenses);
    await licenseWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    licenseWindow.show();
    licenseWindow.focus();
    return;
  }

  licenseWindow = new BrowserWindow({
    width: 860,
    height: 760,
    minWidth: 700,
    minHeight: 560,
    parent: mainWindow ?? undefined,
    autoHideMenuBar: true,
    show: false,
    title: 'Licenses',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  licenseWindow.on('closed', () => {
    licenseWindow = null;
  });

  const html = buildLicensesWindowHtml(licenses);
  await licenseWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  licenseWindow.show();
}

function buildWindowStatePayload(mainWindow: BrowserWindow): WindowStatePayload {
  return {
    isMaximized: mainWindow.isMaximized(),
    isCustomChrome: IS_CUSTOM_CHROME_PLATFORM,
    platform: process.platform,
    appVersion: app.getVersion(),
  };
}

function getAvailableWindow(getMainWindow: GetMainWindow): BrowserWindow | null {
  const mainWindow = getMainWindow();
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return null;
  }

  return mainWindow;
}

async function getFileSize(filePath: string): Promise<number> {
  try {
    const fileStat = await stat(filePath);
    return fileStat.size;
  } catch {
    return 0;
  }
}

function normalizeExtension(filePath: string): string {
  return path.extname(filePath).toLowerCase().replace(/^\./, '');
}

function buildOutputPath(inputPath: string, outputMode: OutputMode): string {
  if (outputMode === 'overwrite') {
    return inputPath;
  }

  const hasWindowsSeparator = inputPath.includes('\\');
  const separator = hasWindowsSeparator ? '\\' : '/';
  const normalized = inputPath.replace(/\\/g, '/');
  const lastSlashIndex = normalized.lastIndexOf('/');

  const dir = lastSlashIndex >= 0 ? normalized.slice(0, lastSlashIndex) : '';
  const fileName = lastSlashIndex >= 0 ? normalized.slice(lastSlashIndex + 1) : normalized;
  const dotIndex = fileName.lastIndexOf('.');
  const baseName = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
  const outputName = `${baseName}.fixed.mp4`;

  if (dir.length === 0) {
    return outputName;
  }

  return `${dir}${separator}${outputName}`.replace(/\//g, separator);
}

function buildThumbnailPath(jobId: string): string {
  return path.join(app.getPath('userData'), 'thumbnails', `${jobId}.jpg`);
}

async function removeThumbnailFile(thumbnailPath: string | null): Promise<void> {
  if (thumbnailPath === null) {
    return;
  }

  try {
    await rm(thumbnailPath, { force: true });
  } catch {
    // Ignore thumbnail cleanup failures.
  }
}

function pumpThumbnailTasks(): void {
  if (activeThumbnailJobs >= MAX_CONCURRENT_THUMBNAIL_JOBS) {
    return;
  }

  const nextTask = thumbnailTasks.shift();
  if (!nextTask) {
    return;
  }

  activeThumbnailJobs += 1;
  void nextTask()
    .catch(() => {
      // Ignore thumbnail task failures to keep queue flow intact.
    })
    .finally(() => {
      activeThumbnailJobs -= 1;
      pumpThumbnailTasks();
    });
}

function enqueueThumbnailTask(task: () => Promise<void>): void {
  thumbnailTasks.push(task);
  pumpThumbnailTasks();
}

function sendToRenderer(getMainWindow: GetMainWindow, channel: string, payload: unknown): void {
  const mainWindow = getMainWindow();
  if (mainWindow === null || mainWindow.isDestroyed()) {
    // Policy: when no renderer is available, push events are dropped as no-op.
    return;
  }

  mainWindow.webContents.send(channel, payload);
}

function emitState(getMainWindow: GetMainWindow, jobId: string, state: JobState): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.MEDIA_STATE, { jobId, state });
}

function emitError(getMainWindow: GetMainWindow, jobId: string, error: string): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.MEDIA_ERROR, { jobId, error });
}

function emitProgress(getMainWindow: GetMainWindow, jobId: string, payload: ProgressEventPayload): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.MEDIA_PROGRESS, { jobId, ...payload });
}

function emitDone(
  getMainWindow: GetMainWindow,
  jobId: string,
  outputPath: string,
  sizeBefore: number,
  sizeAfter: number,
  processingTimeMs: number
): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.MEDIA_DONE, {
    jobId,
    outputPath,
    sizeBefore,
    sizeAfter,
    processingTimeMs,
  });
}

function emitQueue(getMainWindow: GetMainWindow): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.MEDIA_QUEUE, {
    items: queueItems.map((item) => ({
      jobId: item.jobId,
      inputPath: item.inputPath,
      outputPath: item.outputPath,
      thumbnailPath: item.thumbnailPath,
      state: item.state,
      error: item.error,
    })),
    activeJobId,
  });
}

function emitSettingsUpdated(getMainWindow: GetMainWindow, settings: AppSettings): void {
  sendToRenderer(getMainWindow, IPC_CHANNELS.SETTINGS_UPDATED, { settings });
}

function emitWindowState(getMainWindow: GetMainWindow): void {
  const mainWindow = getMainWindow();
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }

  sendToRenderer(getMainWindow, IPC_CHANNELS.WINDOW_STATE, buildWindowStatePayload(mainWindow));
}

function findQueueItem(jobId: string): QueueItem | null {
  return queueItems.find((item) => item.jobId === jobId) ?? null;
}

function findQueueIndex(jobId: string): number {
  return queueItems.findIndex((item) => item.jobId === jobId);
}

function clearTerminalQueueIfIdle(getMainWindow: GetMainWindow): void {
  if (activeJobId !== null || queueItems.length === 0) {
    return;
  }

  const hasInProgress = queueItems.some((item) => item.state === 'PENDING' || item.state === 'PROCESSING');
  if (hasInProgress) {
    return;
  }

  for (const item of queueItems) {
    void removeThumbnailFile(item.thumbnailPath);
  }
  queueItems = [];
  queueStarted = false;
  emitQueue(getMainWindow);
}

async function processQueue(getMainWindow: GetMainWindow): Promise<void> {
  if (processingQueue) {
    return;
  }

  processingQueue = true;

  try {
    while (true) {
      if (activeJobId !== null || mediaService.hasActiveJob()) {
        return;
      }

      const nextItem = queueItems.find((item) => item.state === 'PENDING' && item.mediaInfo !== null) ?? null;
      if (nextItem === null || nextItem.mediaInfo === null) {
        const hasPending = queueItems.some((item) => item.state === 'PENDING');
        if (!hasPending) {
          queueStarted = false;
        }
        return;
      }

      activeJobId = nextItem.jobId;
      nextItem.state = 'PROCESSING';
      nextItem.error = undefined;
      emitQueue(getMainWindow);
      emitState(getMainWindow, nextItem.jobId, JobState.PROCESSING);

      const processingStartedAt = Date.now();
      const sizeBeforePromise = getFileSize(nextItem.inputPath);
      const remuxRequest: RemuxRequest = {
        jobId: nextItem.jobId,
        inputPath: nextItem.inputPath,
        outputPath: nextItem.outputPath,
        totalDurationSec: nextItem.mediaInfo.durationSec,
      };

      try {
        await mediaService.runRemux(remuxRequest, {
          onProgress: (payload) => {
            emitProgress(getMainWindow, nextItem.jobId, payload);
          },
        });

        if (nextItem.cancelRequested) {
          nextItem.state = 'CANCELLED';
          emitState(getMainWindow, nextItem.jobId, JobState.CANCELLED);
        } else {
          nextItem.state = 'DONE';
          const [sizeBefore, sizeAfter] = await Promise.all([sizeBeforePromise, getFileSize(nextItem.outputPath)]);
          emitDone(
            getMainWindow,
            nextItem.jobId,
            nextItem.outputPath,
            sizeBefore,
            sizeAfter,
            Date.now() - processingStartedAt
          );
          emitState(getMainWindow, nextItem.jobId, JobState.DONE);
        }
      } catch (error) {
        if (nextItem.cancelRequested) {
          nextItem.state = 'CANCELLED';
          emitState(getMainWindow, nextItem.jobId, JobState.CANCELLED);
        } else {
          const errorMessage = getErrorMessage(error);
          nextItem.state = 'ERROR';
          nextItem.error = errorMessage;
          emitError(getMainWindow, nextItem.jobId, errorMessage);
          emitState(getMainWindow, nextItem.jobId, JobState.ERROR);
        }
      } finally {
        nextItem.cancelRequested = false;
        activeJobId = null;
        emitQueue(getMainWindow);
      }
    }
  } finally {
    processingQueue = false;
  }
}

export async function applyLocaleSetting(getMainWindow: GetMainWindow, locale: AppLocale): Promise<AppSettings> {
  const settings = await settingsStore.setLocale(locale);
  emitSettingsUpdated(getMainWindow, settings);
  return settings;
}

export async function applyOutputModeSetting(
  getMainWindow: GetMainWindow,
  outputMode: OutputMode
): Promise<AppSettings> {
  const settings = await settingsStore.setOutputMode(outputMode);
  for (const item of queueItems) {
    if (item.state === 'PENDING') {
      item.outputPath = buildOutputPath(item.inputPath, settings.outputMode);
    }
  }

  emitQueue(getMainWindow);
  emitSettingsUpdated(getMainWindow, settings);
  return settings;
}

export function hasInProgressQueueWork(): boolean {
  if (activeJobId !== null || mediaService.hasActiveJob()) {
    return true;
  }

  if (!queueStarted) {
    return false;
  }

  return queueItems.some((item) => item.state === 'PENDING' || item.state === 'PROCESSING');
}

export function registerIpcHandlers(getMainWindow: GetMainWindow): void {
  if (handlersRegistered) {
    return;
  }

  handlersRegistered = true;

  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_STATE, async () => {
    const mainWindow = getAvailableWindow(getMainWindow);
    if (mainWindow === null) {
      return { success: false, error: 'Window is not available.' };
    }

    return { success: true, ...buildWindowStatePayload(mainWindow) };
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, async () => {
    const mainWindow = getAvailableWindow(getMainWindow);
    if (mainWindow === null) {
      return { success: false, error: 'Window is not available.' };
    }

    mainWindow.minimize();
    emitWindowState(getMainWindow);
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, async () => {
    const mainWindow = getAvailableWindow(getMainWindow);
    if (mainWindow === null) {
      return { success: false, error: 'Window is not available.' };
    }

    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    emitWindowState(getMainWindow);
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, async () => {
    const mainWindow = getAvailableWindow(getMainWindow);
    if (mainWindow === null) {
      return { success: false, error: 'Window is not available.' };
    }

    mainWindow.close();
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_LICENSE_WINDOW, async () => {
    try {
      const mainWindow = getAvailableWindow(getMainWindow);
      await openLicenseWindow(mainWindow);
      return { success: true };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_event, request: OpenExternalRequest) => {
    const url = request?.url;
    if (typeof url !== 'string' || url.trim() === '' || !isAllowedExternalUrl(url)) {
      return { success: false, error: 'Invalid URL.' };
    }

    try {
      await shell.openExternal(url);
      return { success: true };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async () => {
    try {
      const settings = await settingsStore.getSettings();
      return { success: true, settings };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET_LOCALE, async (_event, request: SetLocaleRequest) => {
    if (!isLocale(request?.locale)) {
      return { success: false, error: 'Invalid locale.' };
    }

    try {
      const settings = await applyLocaleSetting(getMainWindow, request.locale);
      return { success: true, settings };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET_OUTPUT_MODE, async (_event, request: SetOutputModeRequest) => {
    if (!isOutputMode(request?.outputMode)) {
      return { success: false, error: 'Invalid output mode.' };
    }

    try {
      const settings = await applyOutputModeSetting(getMainWindow, request.outputMode);
      return { success: true, settings };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_PICK_FILES, async () => {
    try {
      const mainWindow = getMainWindow();
      let locale: AppLocale = 'en';
      try {
        const settings = await settingsStore.getSettings();
        locale = settings.locale;
      } catch {
        locale = 'en';
      }

      const isKo = locale === 'ko';
      const dialogOptions: OpenDialogOptions = {
        title: isKo ? '파일 선택' : 'Select files',
        buttonLabel: isKo ? '추가' : 'Add files',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'Media files',
            extensions: ['mp4', 'ts', 'mts'],
          },
        ],
      };
      const result =
        mainWindow === null
          ? await dialog.showOpenDialog(dialogOptions)
          : await dialog.showOpenDialog(mainWindow, dialogOptions);

      if (result.canceled || result.filePaths.length === 0) {
        return { success: true, filePaths: [] };
      }

      return { success: true, filePaths: result.filePaths };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_ANALYZE, async (_event, request: AnalyzeRequest) => {
    const filePath = request?.filePath;
    if (typeof filePath !== 'string' || filePath.trim() === '') {
      return { success: false, error: 'Invalid filePath.' };
    }

    clearTerminalQueueIfIdle(getMainWindow);

    const normalizedInputPath = normalizeQueuePath(filePath);
    const duplicateItem = queueItems.find((item) => normalizeQueuePath(item.inputPath) === normalizedInputPath) ?? null;
    if (duplicateItem !== null) {
      return {
        success: false,
        code: 'DUPLICATE_FILE',
        duplicateJobId: duplicateItem.jobId,
        error: 'File already exists in queue.',
      };
    }

    let outputMode: OutputMode;
    try {
      const settings = await settingsStore.getSettings();
      outputMode = settings.outputMode;
    } catch {
      outputMode = 'fixed';
    }

    const jobId = randomUUID();
    const queueItem: QueueItem = {
      jobId,
      inputPath: filePath,
      outputPath: buildOutputPath(filePath, outputMode),
      thumbnailPath: null,
      state: 'PENDING',
      mediaInfo: null,
      diagnostics: null,
      cancelRequested: false,
    };
    queueItems.push(queueItem);
    emitQueue(getMainWindow);
    emitState(getMainWindow, jobId, JobState.ANALYZING);

    try {
      const analyzeResult = await mediaService.runFfprobe(filePath);
      const mediaInfo = parseProbeResult(analyzeResult.rawProbe);
      const extension = normalizeExtension(filePath);
      const diagnostics = {
        isTsContainer: isTsContainer(mediaInfo.container),
        isMasqueradeMp4: isMasqueradeMp4(extension, mediaInfo.container),
        needsTimelineReset: needsTimelineReset(mediaInfo.startTimeSec),
      };

      queueItem.mediaInfo = mediaInfo;
      queueItem.diagnostics = diagnostics;
      emitState(getMainWindow, jobId, JobState.READY);
      emitQueue(getMainWindow);

      const thumbnailPath = buildThumbnailPath(jobId);
      enqueueThumbnailTask(async () => {
        try {
          await mkdir(path.dirname(thumbnailPath), { recursive: true });
          await mediaService.extractThumbnail(filePath, thumbnailPath);
          const current = findQueueItem(jobId);
          if (current === null) {
            await removeThumbnailFile(thumbnailPath);
            return;
          }

          current.thumbnailPath = thumbnailPath;
          emitQueue(getMainWindow);
        } catch {
          // Keep fallback UI when thumbnail extraction fails.
        }
      });

      if (queueStarted) {
        void processQueue(getMainWindow);
      }

      return {
        success: true,
        jobId,
        mediaInfo,
        diagnostics,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);
      queueItem.state = 'ERROR';
      queueItem.error = errorMessage;
      emitState(getMainWindow, jobId, JobState.ERROR);
      emitError(getMainWindow, jobId, errorMessage);
      emitQueue(getMainWindow);
      if (queueStarted) {
        void processQueue(getMainWindow);
      }
      return { success: false, error: errorMessage };
    }
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_REMUX, async (_event, request: RemuxCommandRequest) => {
    const queueItem = findQueueItem(request?.jobId ?? '');
    if (queueItem === null) {
      return { success: false, error: 'Invalid jobId.' };
    }

    if (request.inputPath !== queueItem.inputPath) {
      return { success: false, error: 'Input path mismatch for current job.' };
    }

    if (typeof request.outputPath === 'string' && request.outputPath.trim() !== '') {
      queueItem.outputPath = request.outputPath;
    }

    if (queueItem.state === 'DONE' || queueItem.state === 'ERROR' || queueItem.state === 'CANCELLED') {
      return { success: false, error: 'Job is already completed.' };
    }

    if (queueItem.mediaInfo === null) {
      return { success: false, error: 'Job is not analyzed yet.' };
    }

    queueStarted = true;
    emitQueue(getMainWindow);
    void processQueue(getMainWindow);
    return { success: true, jobId: queueItem.jobId };
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_CANCEL, async (_event, request: CancelCommandRequest) => {
    if (activeJobId === null) {
      return { success: true };
    }

    if (request?.jobId !== activeJobId) {
      return { success: true };
    }

    const queueItem = findQueueItem(activeJobId);
    if (queueItem !== null) {
      queueItem.cancelRequested = true;
    }

    mediaService.cancelJob(activeJobId);
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_QUEUE_REMOVE, async (_event, request: QueueRemoveRequest) => {
    const jobId = request?.jobId;
    if (typeof jobId !== 'string' || jobId.trim() === '') {
      return { success: false, error: 'Invalid jobId.' };
    }

    if (activeJobId === jobId) {
      return { success: false, error: 'Cannot remove active job.' };
    }

    const index = findQueueIndex(jobId);
    if (index < 0) {
      return { success: true };
    }

    const removedItem = queueItems[index];
    queueItems.splice(index, 1);
    if (queueItems.length === 0) {
      queueStarted = false;
    }

    void removeThumbnailFile(removedItem.thumbnailPath);

    emitQueue(getMainWindow);
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_QUEUE_REORDER, async (_event, request: QueueReorderRequest) => {
    const fromJobId = request?.fromJobId;
    const toJobId = request?.toJobId;
    if (
      typeof fromJobId !== 'string' ||
      fromJobId.trim() === '' ||
      typeof toJobId !== 'string' ||
      toJobId.trim() === ''
    ) {
      return { success: false, error: 'Invalid reorder request.' };
    }

    if (fromJobId === toJobId) {
      return { success: true };
    }

    if (activeJobId === fromJobId || activeJobId === toJobId) {
      return { success: false, error: 'Cannot reorder active job.' };
    }

    const fromIndex = findQueueIndex(fromJobId);
    const toIndex = findQueueIndex(toJobId);
    if (fromIndex < 0 || toIndex < 0) {
      return { success: false, error: 'Queue item not found.' };
    }

    const [moved] = queueItems.splice(fromIndex, 1);
    const insertIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
    queueItems.splice(insertIndex, 0, moved);
    emitQueue(getMainWindow);
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_OPEN_FOLDER, async (_event, request: OpenFolderRequest) => {
    const filePath = request?.filePath;
    if (typeof filePath !== 'string' || filePath.trim() === '') {
      return { success: false, error: 'Invalid filePath.' };
    }

    shell.showItemInFolder(filePath);
    return { success: true };
  });
}
