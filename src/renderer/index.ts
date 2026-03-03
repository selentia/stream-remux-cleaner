import { renderActionPanel } from './components/action-panel.js';
import { renderDropZone } from './components/drop-zone.js';
import { renderProgressPanel } from './components/progress-panel.js';
import { renderQueuePanel } from './components/queue-panel.js';
import { renderWindowChrome } from './components/window-chrome.js';
import { getLocale, setLocale, t } from './i18n/index.js';
import { buildOutputPath } from './state/formatters.js';
import { IPC_CHANNELS } from './state/ipc.channels.js';
import type {
  AnalyzeResponse,
  AppLocale,
  CancelResponse,
  FailureResponse,
  JobSnapshot,
  MediaDoneEvent,
  MediaErrorEvent,
  MediaProgressEvent,
  MediaQueueEvent,
  MediaStateEvent,
  OutputMode,
  PickFilesResponse,
  QueueItemEvent,
  QueueItemState,
  RemuxResponse,
  RendererActions,
  RendererJobState,
  RendererStore,
  SettingsResult,
  SettingsUpdatedEvent,
  ToastType,
  WindowStatePayload,
  WindowStateResult,
} from './state/types';

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
  };
}

function detectRendererPlatform(): string {
  if (typeof navigator === 'undefined') {
    return 'unknown';
  }

  const navigatorWithUAData = navigator as NavigatorWithUAData;
  const uaDataPlatform = navigatorWithUAData.userAgentData?.platform;
  if (typeof uaDataPlatform === 'string' && uaDataPlatform.trim().length > 0) {
    return uaDataPlatform.trim().toLowerCase();
  }

  if (typeof navigator.platform === 'string' && navigator.platform.trim().length > 0) {
    return navigator.platform.trim().toLowerCase();
  }

  return 'unknown';
}

function resolveDefaultCustomChrome(platform: string): boolean {
  if (platform.includes('mac')) {
    return false;
  }

  return true;
}

const rendererPlatform = detectRendererPlatform();

const store: RendererStore = {
  state: 'IDLE',
  jobId: null,
  inputPath: null,
  outputPath: null,
  mediaInfo: null,
  diagnostics: null,
  progress: null,
  done: null,
  errorMessage: null,
  dragOver: false,
  queueItems: [],
  activeQueueJobId: null,
  jobs: {},
  locale: getLocale(),
  outputMode: 'fixed',
  draggingJobId: null,
  queueRunStartedAtMs: null,
  windowState: {
    isMaximized: false,
    isCustomChrome: resolveDefaultCustomChrome(rendererPlatform),
    platform: rendererPlatform,
    appVersion: '',
  },
  toast: {
    visible: false,
    message: '',
    type: 'info',
  },
  rowHighlightJobId: null,
  aboutOpen: false,
};

const unsubscribers: Array<() => void> = [];
const cleanupCallbacks: Array<() => void> = [];
let toastTimerId: ReturnType<typeof setTimeout> | null = null;
let rowHighlightTimerId: ReturnType<typeof setTimeout> | null = null;
let globalUiEventsBound = false;
let currentActions: RendererActions | null = null;

interface PanelUpdateOptions {
  windowChrome?: boolean;
  actionPanel?: boolean;
  dropZone?: boolean;
  progressPanel?: boolean;
  queuePanel?: boolean;
  socialFooter?: boolean;
  toast?: boolean;
  aboutDialog?: boolean;
}

const RENDERER_JOB_STATES: RendererJobState[] = [
  'IDLE',
  'ANALYZING',
  'READY',
  'PROCESSING',
  'DONE',
  'ERROR',
  'CANCELLED',
];

const QUEUE_ITEM_STATES: QueueItemState[] = ['PENDING', 'PROCESSING', 'DONE', 'ERROR', 'CANCELLED'];

type SocialTooltipKey = 'socialOpenGithub' | 'socialOpenX';

interface SocialLinkDef {
  href: string;
  iconSrc: string;
  tooltipKey: SocialTooltipKey;
}

const SOCIAL_LINKS: SocialLinkDef[] = [
  {
    href: 'https://github.com/selentia/stream-remux-cleaner',
    iconSrc: './assets/icons/github_icon.png',
    tooltipKey: 'socialOpenGithub',
  },
  {
    href: 'https://x.com/selentia01',
    iconSrc: './assets/icons/x_icon.png',
    tooltipKey: 'socialOpenX',
  },
];

function isJobState(value: unknown): value is RendererJobState {
  return typeof value === 'string' && RENDERER_JOB_STATES.includes(value as RendererJobState);
}

function isQueueItemState(value: unknown): value is QueueItemState {
  return typeof value === 'string' && QUEUE_ITEM_STATES.includes(value as QueueItemState);
}

function showToast(message: string, type: ToastType): void {
  store.toast.visible = true;
  store.toast.message = message;
  store.toast.type = type;

  if (toastTimerId !== null) {
    clearTimeout(toastTimerId);
  }

  toastTimerId = setTimeout(() => {
    store.toast.visible = false;
    rerenderPanels({ toast: true });
  }, 2600);

  rerenderPanels({ toast: true });
}

function dismissToast(): void {
  store.toast.visible = false;
  if (toastTimerId !== null) {
    clearTimeout(toastTimerId);
    toastTimerId = null;
  }
  rerenderPanels({ toast: true });
}

function highlightQueueRow(jobId: string): void {
  store.rowHighlightJobId = jobId;

  if (rowHighlightTimerId !== null) {
    clearTimeout(rowHighlightTimerId);
  }

  rowHighlightTimerId = setTimeout(() => {
    store.rowHighlightJobId = null;
    rerenderPanels({ queuePanel: true });
  }, 1400);
}

function closeOpenChromeMenus(): void {
  const openMenus = document.querySelectorAll<HTMLDetailsElement>('.window-chrome .chrome-menu[open]');
  for (const menu of openMenus) {
    menu.open = false;
  }
}

function bindGlobalUiEvents(): void {
  if (globalUiEventsBound) {
    return;
  }

  const handlePointerDown = (event: PointerEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    if (target.closest('.chrome-menu')) {
      return;
    }

    closeOpenChromeMenus();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      closeOpenChromeMenus();
    }
  };

  document.addEventListener('pointerdown', handlePointerDown, true);
  document.addEventListener('keydown', handleKeyDown);
  cleanupCallbacks.push(() => {
    document.removeEventListener('pointerdown', handlePointerDown, true);
    document.removeEventListener('keydown', handleKeyDown);
  });
  globalUiEventsBound = true;
}

function createEmptySnapshot(inputPath: string, outputPath: string): JobSnapshot {
  return {
    inputPath,
    outputPath,
    state: 'IDLE',
    mediaInfo: null,
    diagnostics: null,
    progress: null,
    done: null,
    errorMessage: null,
  };
}

function ensureSnapshot(jobId: string, inputPath = '', outputPath = ''): JobSnapshot {
  if (!store.jobs[jobId]) {
    store.jobs[jobId] = createEmptySnapshot(inputPath, outputPath);
  }

  const snapshot = store.jobs[jobId];
  if (inputPath) {
    snapshot.inputPath = inputPath;
  }
  if (outputPath) {
    snapshot.outputPath = outputPath;
  }

  return snapshot;
}

function setVisibleJob(jobId: string | null): void {
  store.jobId = jobId;
  if (jobId === null) {
    store.state = 'IDLE';
    store.inputPath = null;
    store.outputPath = null;
    store.mediaInfo = null;
    store.diagnostics = null;
    store.progress = null;
    store.done = null;
    store.errorMessage = null;
    return;
  }

  const snapshot = ensureSnapshot(jobId);
  store.state = snapshot.state;
  store.inputPath = snapshot.inputPath || null;
  store.outputPath = snapshot.outputPath || null;
  store.mediaInfo = snapshot.mediaInfo;
  store.diagnostics = snapshot.diagnostics;
  store.progress = snapshot.progress;
  store.done = snapshot.done;
  store.errorMessage = snapshot.errorMessage;
}

function setError(message: string): void {
  if (store.jobId !== null) {
    const snapshot = ensureSnapshot(store.jobId);
    snapshot.state = 'ERROR';
    snapshot.errorMessage = message;
  }

  store.state = 'ERROR';
  store.errorMessage = message;
  showToast(message, 'error');
  renderApp();
}

function applyWindowState(payload: WindowStatePayload): void {
  store.windowState = { ...payload };
}

async function analyzeFile(filePath: string): Promise<void> {
  try {
    const response = (await window.mediaApi.analyze(filePath)) as AnalyzeResponse;
    if (!response.success) {
      if (response.code === 'DUPLICATE_FILE' && typeof response.duplicateJobId === 'string') {
        setVisibleJob(response.duplicateJobId);
        highlightQueueRow(response.duplicateJobId);
        showToast(t('duplicateQueued'), 'info');
        renderApp();
        return;
      }

      setError(response.error);
      return;
    }

    const snapshot = ensureSnapshot(response.jobId, filePath, buildOutputPath(filePath, store.outputMode));
    snapshot.state = 'READY';
    snapshot.mediaInfo = response.mediaInfo;
    snapshot.diagnostics = response.diagnostics;
    snapshot.errorMessage = null;

    if (store.jobId === null) {
      setVisibleJob(response.jobId);
      renderApp();
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function enqueueFiles(filePaths: string[]): Promise<void> {
  for (const filePath of filePaths) {
    if (typeof filePath !== 'string' || filePath.trim() === '') {
      continue;
    }
    await analyzeFile(filePath);
  }
}

async function pickFiles(): Promise<void> {
  try {
    const response = (await window.mediaApi.pickFiles()) as PickFilesResponse;
    if (!response.success) {
      setError(response.error);
      return;
    }

    if (!Array.isArray(response.filePaths) || response.filePaths.length === 0) {
      return;
    }

    await enqueueFiles(response.filePaths);
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function getStartableQueueItem(): QueueItemEvent | null {
  if (store.jobId !== null) {
    const selected = store.queueItems.find((item) => item.jobId === store.jobId) ?? null;
    if (selected !== null && selected.state === 'PENDING') {
      const snapshot = store.jobs[selected.jobId];
      if (snapshot?.mediaInfo !== null && snapshot?.mediaInfo !== undefined) {
        return selected;
      }
    }
  }

  for (const item of store.queueItems) {
    if (item.state !== 'PENDING') {
      continue;
    }

    const snapshot = store.jobs[item.jobId];
    if (snapshot?.mediaInfo !== null && snapshot?.mediaInfo !== undefined) {
      return item;
    }
  }

  return null;
}

async function startQueueProcessing(): Promise<void> {
  if (store.activeQueueJobId !== null) {
    return;
  }

  const target = getStartableQueueItem();
  if (target === null) {
    setError(t('noReadyQueueItem'));
    return;
  }

  try {
    const response = (await window.mediaApi.remux(target.jobId, target.inputPath, target.outputPath)) as RemuxResponse;
    if (!response.success) {
      setError(response.error);
      return;
    }

    if (store.queueRunStartedAtMs === null) {
      store.queueRunStartedAtMs = Date.now();
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function removeQueueItem(jobId: string): Promise<void> {
  try {
    const response = (await window.mediaApi.removeQueueItem(jobId)) as
      | FailureResponse
      | {
          success: true;
        };
    if (!response.success) {
      setError(response.error);
      return;
    }

    delete store.jobs[jobId];

    if (store.jobId === jobId) {
      const fallback = store.queueItems.find((item) => item.jobId !== jobId) ?? null;
      setVisibleJob(fallback?.jobId ?? null);
    }
    renderApp();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function openJobFolder(jobId: string): Promise<void> {
  const snapshot = store.jobs[jobId];
  const filePath = snapshot?.outputPath || snapshot?.inputPath;
  if (!filePath) {
    return;
  }

  try {
    const response = (await window.mediaApi.openFolder(filePath)) as
      | FailureResponse
      | {
          success: true;
        };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function reorderQueue(fromJobId: string, toJobId: string): Promise<void> {
  try {
    const response = (await window.mediaApi.reorderQueue(fromJobId, toJobId)) as FailureResponse | { success: true };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function setLocaleFromChrome(locale: AppLocale): Promise<void> {
  try {
    const response = (await window.mediaApi.setLocale(locale)) as SettingsResult;
    if (!response.success) {
      setError(response.error ?? t('settingsSaveFailed'));
      return;
    }

    if (response.settings) {
      applySettings(response.settings);
      renderApp();
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function setOutputModeFromChrome(outputMode: OutputMode): Promise<void> {
  try {
    const response = (await window.mediaApi.setOutputMode(outputMode)) as SettingsResult;
    if (!response.success) {
      setError(response.error ?? t('settingsSaveFailed'));
      return;
    }

    if (response.settings) {
      applySettings(response.settings);
      renderApp();
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function minimizeWindow(): Promise<void> {
  try {
    const response = (await window.mediaApi.minimizeWindow()) as FailureResponse | { success: true };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function toggleMaximizeWindow(): Promise<void> {
  try {
    const response = (await window.mediaApi.toggleMaximizeWindow()) as
      | FailureResponse
      | {
          success: true;
        };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function closeWindow(): Promise<void> {
  try {
    const response = (await window.mediaApi.closeWindow()) as FailureResponse | { success: true };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function openLicenseWindow(): Promise<void> {
  try {
    const response = (await window.mediaApi.openLicenseWindow()) as FailureResponse | { success: true };
    if (!response.success) {
      setError(response.error);
      return;
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function openExternalLink(url: string): Promise<void> {
  try {
    const response = (await window.mediaApi.openExternal(url)) as FailureResponse | { success: true };
    if (!response.success) {
      setError(response.error);
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function applySettings(settings: SettingsResult['settings'] | null | undefined): void {
  if (!settings) {
    return;
  }

  setLocale(settings.locale);
  store.locale = settings.locale;
  store.outputMode = settings.outputMode;
  document.documentElement.lang = settings.locale;
}

async function loadSettings(): Promise<void> {
  try {
    const response = (await window.mediaApi.getSettings()) as SettingsResult;
    if (!response.success || !response.settings) {
      return;
    }

    applySettings(response.settings);
  } catch {
    // Keep default locale when settings read fails.
  }
}

async function loadWindowState(): Promise<void> {
  try {
    const response = (await window.mediaApi.getWindowState()) as WindowStateResult;
    if (!response.success) {
      return;
    }

    applyWindowState({
      isMaximized: response.isMaximized,
      isCustomChrome: response.isCustomChrome,
      platform: response.platform,
      appVersion: response.appVersion,
    });
  } catch {
    // Keep defaults when state read fails.
  }
}

async function cancelRemux(): Promise<void> {
  if (store.activeQueueJobId === null) {
    return;
  }

  try {
    const response = (await window.mediaApi.cancel(store.activeQueueJobId)) as CancelResponse;
    if (!response.success) {
      setError(response.error ?? t('cancelRequestFailed'));
    }
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function handleStateEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<MediaStateEvent>;
  if (typeof payload?.jobId !== 'string' || !isJobState(payload.state)) {
    return;
  }

  const snapshot = ensureSnapshot(payload.jobId);
  snapshot.state = payload.state;

  if (payload.state === 'PROCESSING' && snapshot.progress === null) {
    snapshot.progress = {
      jobId: payload.jobId,
      percent: 0,
      currentTimeSec: 0,
      totalDurationSec: snapshot.mediaInfo?.durationSec ?? 0,
      speed: null,
      etaSec: null,
    };
  }

  if (payload.state === 'CANCELLED') {
    snapshot.progress = null;
    snapshot.errorMessage = null;
  }

  if (store.jobId === null || store.jobId === payload.jobId) {
    setVisibleJob(payload.jobId);
    rerenderPanels({
      dropZone: true,
      progressPanel: true,
      queuePanel: true,
    });
  }
}

function handleProgressEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<MediaProgressEvent>;
  if (
    typeof payload?.jobId !== 'string' ||
    typeof payload.percent !== 'number' ||
    typeof payload.currentTimeSec !== 'number' ||
    typeof payload.totalDurationSec !== 'number'
  ) {
    return;
  }

  const snapshot = ensureSnapshot(payload.jobId);
  snapshot.state = 'PROCESSING';
  snapshot.progress = {
    jobId: payload.jobId,
    percent: payload.percent,
    currentTimeSec: payload.currentTimeSec,
    totalDurationSec: payload.totalDurationSec,
    speed: payload.speed ?? null,
    etaSec: payload.etaSec ?? null,
  };

  if (store.jobId === null || store.jobId === payload.jobId) {
    setVisibleJob(payload.jobId);
    rerenderPanels({
      progressPanel: true,
      queuePanel: true,
    });
  }
}

function handleDoneEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<MediaDoneEvent>;
  if (
    typeof payload?.jobId !== 'string' ||
    typeof payload.outputPath !== 'string' ||
    typeof payload.sizeBefore !== 'number' ||
    typeof payload.sizeAfter !== 'number' ||
    typeof payload.processingTimeMs !== 'number'
  ) {
    return;
  }

  const snapshot = ensureSnapshot(payload.jobId, '', payload.outputPath);
  snapshot.state = 'DONE';
  snapshot.done = {
    jobId: payload.jobId,
    outputPath: payload.outputPath,
    sizeBefore: payload.sizeBefore,
    sizeAfter: payload.sizeAfter,
    processingTimeMs: payload.processingTimeMs,
  };
  snapshot.errorMessage = null;

  if (store.jobId === null || store.jobId === payload.jobId) {
    setVisibleJob(payload.jobId);
    rerenderPanels({
      dropZone: true,
      progressPanel: true,
      queuePanel: true,
      actionPanel: true,
    });
  }
}

function handleErrorEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<MediaErrorEvent>;
  if (typeof payload?.jobId !== 'string' || typeof payload.error !== 'string') {
    return;
  }

  const snapshot = ensureSnapshot(payload.jobId);
  snapshot.state = 'ERROR';
  snapshot.errorMessage = payload.error;

  if (store.jobId === null || store.jobId === payload.jobId) {
    setVisibleJob(payload.jobId);
    rerenderPanels({
      dropZone: true,
      progressPanel: true,
      queuePanel: true,
      actionPanel: true,
    });
  }
}

function handleQueueEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<MediaQueueEvent>;
  if (!Array.isArray(payload?.items)) {
    return;
  }

  const activeJobId =
    payload.activeJobId === null || typeof payload.activeJobId === 'string' ? payload.activeJobId : null;

  const queueItems: QueueItemEvent[] = [];
  for (const rawItem of payload.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      continue;
    }

    const item = rawItem as Partial<QueueItemEvent>;
    if (
      typeof item.jobId !== 'string' ||
      typeof item.inputPath !== 'string' ||
      typeof item.outputPath !== 'string' ||
      !isQueueItemState(item.state)
    ) {
      continue;
    }

    queueItems.push({
      jobId: item.jobId,
      inputPath: item.inputPath,
      outputPath: item.outputPath,
      thumbnailPath:
        typeof item.thumbnailPath === 'string' && item.thumbnailPath.trim().length > 0 ? item.thumbnailPath : null,
      state: item.state,
      error: item.error,
    });
  }

  const processingQueueItem = queueItems.find((item) => item.state === 'PROCESSING') ?? null;

  store.queueItems = queueItems;
  store.activeQueueJobId = activeJobId ?? processingQueueItem?.jobId ?? null;
  if (store.rowHighlightJobId && !queueItems.some((item) => item.jobId === store.rowHighlightJobId)) {
    store.rowHighlightJobId = null;
  }

  const hasRunnableItem = queueItems.some((item) => item.state === 'PENDING' || item.state === 'PROCESSING');
  if (!hasRunnableItem && activeJobId === null) {
    store.queueRunStartedAtMs = null;
  }

  for (const item of queueItems) {
    const snapshot = ensureSnapshot(item.jobId, item.inputPath, item.outputPath);

    if (item.state === 'PROCESSING') {
      snapshot.state = 'PROCESSING';
    } else if (item.state === 'DONE') {
      snapshot.state = 'DONE';
    } else if (item.state === 'ERROR') {
      snapshot.state = 'ERROR';
      if (item.error) {
        snapshot.errorMessage = item.error;
      }
    } else if (item.state === 'CANCELLED') {
      snapshot.state = 'CANCELLED';
    }
  }

  let nextVisibleJobId: string | null = store.jobId;
  const preferredVisibleJobId = activeJobId ?? processingQueueItem?.jobId ?? null;

  if (preferredVisibleJobId !== null) {
    nextVisibleJobId = preferredVisibleJobId;
  } else {
    if (nextVisibleJobId !== null && !queueItems.some((item) => item.jobId === nextVisibleJobId)) {
      nextVisibleJobId = null;
    }

    if (nextVisibleJobId === null && queueItems.length > 0) {
      nextVisibleJobId = queueItems[queueItems.length - 1].jobId;
    }
  }

  setVisibleJob(nextVisibleJobId);
  rerenderPanels({
    actionPanel: true,
    dropZone: true,
    progressPanel: true,
    queuePanel: true,
  });
}

function handleSettingsUpdatedEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<SettingsUpdatedEvent>;
  if (!payload?.settings) {
    return;
  }

  applySettings(payload.settings);
  renderApp();
}

function handleWindowStateEvent(rawPayload: unknown): void {
  const payload = rawPayload as Partial<WindowStatePayload>;
  if (
    typeof payload?.isMaximized !== 'boolean' ||
    typeof payload.isCustomChrome !== 'boolean' ||
    typeof payload.platform !== 'string' ||
    typeof payload.appVersion !== 'string'
  ) {
    return;
  }

  applyWindowState({
    isMaximized: payload.isMaximized,
    isCustomChrome: payload.isCustomChrome,
    platform: payload.platform,
    appVersion: payload.appVersion,
  });
  rerenderPanels({ windowChrome: true });
}

function renderToast(actions: RendererActions): HTMLElement {
  const toast = document.createElement('aside');
  toast.className = `toast ${store.toast.type}`;
  if (!store.toast.visible) {
    toast.classList.add('hidden');
    return toast;
  }

  const message = document.createElement('div');
  message.className = 'toast-message';
  message.textContent = store.toast.message;

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'toast-close';
  closeButton.textContent = '×';
  closeButton.ariaLabel = t('close');
  closeButton.addEventListener('click', actions.onDismissToast);

  toast.appendChild(message);
  toast.appendChild(closeButton);
  return toast;
}

function createSocialLinkButton(link: SocialLinkDef, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `social-link-btn has-tooltip ${className}`.trim();
  button.dataset.tooltip = t(link.tooltipKey);
  button.ariaLabel = t(link.tooltipKey);
  button.addEventListener('click', () => {
    void openExternalLink(link.href);
  });

  const icon = document.createElement('img');
  icon.className = 'social-link-icon';
  icon.src = link.iconSrc;
  icon.alt = '';
  icon.draggable = false;

  button.appendChild(icon);
  return button;
}

function renderAppSocialFooter(): HTMLElement {
  const footer = document.createElement('aside');
  footer.className = 'app-social-footer';

  for (const link of SOCIAL_LINKS) {
    footer.appendChild(createSocialLinkButton(link, 'social-link-btn--footer'));
  }

  return footer;
}

function renderAboutSocialLinks(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'about-social-links';

  for (const link of SOCIAL_LINKS) {
    wrap.appendChild(createSocialLinkButton(link, 'social-link-btn--about'));
  }

  return wrap;
}

function renderAboutDialog(actions: RendererActions): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = 'about-overlay';
  if (!store.aboutOpen) {
    overlay.classList.add('hidden');
    return overlay;
  }

  const dialog = document.createElement('div');
  dialog.className = 'about-dialog';

  const title = document.createElement('h2');
  title.textContent = t('aboutTitle');

  const appName = document.createElement('div');
  appName.className = 'about-app-name';
  appName.textContent = 'Stream Remux Cleaner';

  const version = document.createElement('div');
  version.className = 'about-version';
  version.textContent = `${t('aboutVersionLabel')} ${store.windowState.appVersion || '-'}`;

  const desc = document.createElement('p');
  desc.textContent = t('aboutDescription');

  const socialLinks = renderAboutSocialLinks();

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn ghost';
  closeBtn.textContent = t('close');
  closeBtn.addEventListener('click', actions.onCloseAbout);

  dialog.appendChild(title);
  dialog.appendChild(appName);
  dialog.appendChild(version);
  dialog.appendChild(desc);
  dialog.appendChild(socialLinks);
  dialog.appendChild(closeBtn);

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      actions.onCloseAbout();
    }
  });

  overlay.appendChild(dialog);
  return overlay;
}

function rerenderPanels(options: PanelUpdateOptions): void {
  const root = document.getElementById('app');
  const actions = currentActions;
  if (root === null || actions === null) {
    renderApp();
    return;
  }

  const shell = root.querySelector<HTMLElement>('.app-shell');
  if (shell === null) {
    renderApp();
    return;
  }

  const replaceInsideShell = (selector: string, nextNode: HTMLElement): boolean => {
    const currentNode = shell.querySelector<HTMLElement>(selector);
    if (currentNode === null) {
      return false;
    }

    currentNode.replaceWith(nextNode);
    return true;
  };

  if (options.windowChrome && !replaceInsideShell('.window-chrome', renderWindowChrome(store, actions))) {
    renderApp();
    return;
  }

  if (options.actionPanel && !replaceInsideShell('.toolbar', renderActionPanel(store, actions))) {
    renderApp();
    return;
  }

  if (options.dropZone && !replaceInsideShell('.drop-strip', renderDropZone(store, actions))) {
    renderApp();
    return;
  }

  if (options.progressPanel && !replaceInsideShell('.progress-inline', renderProgressPanel(store))) {
    renderApp();
    return;
  }

  if (options.queuePanel) {
    const currentQueuePanel = shell.querySelector<HTMLElement>('.queue-panel');
    if (currentQueuePanel === null) {
      renderApp();
      return;
    }

    const previousQueueList = currentQueuePanel.querySelector<HTMLElement>('.queue-list');
    const previousQueueScrollTop = previousQueueList?.scrollTop ?? 0;
    const nextQueuePanel = renderQueuePanel(store, actions);
    currentQueuePanel.replaceWith(nextQueuePanel);

    const currentQueueList = nextQueuePanel.querySelector<HTMLElement>('.queue-list');
    if (currentQueueList !== null) {
      currentQueueList.scrollTop = previousQueueScrollTop;
    }
  }

  if (options.socialFooter && !replaceInsideShell('.app-social-footer', renderAppSocialFooter())) {
    renderApp();
    return;
  }

  if (options.toast) {
    const currentToast = root.querySelector<HTMLElement>('.toast');
    if (currentToast === null) {
      renderApp();
      return;
    }
    currentToast.replaceWith(renderToast(actions));
  }

  if (options.aboutDialog) {
    const currentAbout = root.querySelector<HTMLElement>('.about-overlay');
    if (currentAbout === null) {
      renderApp();
      return;
    }
    currentAbout.replaceWith(renderAboutDialog(actions));
  }
}

function renderApp(): void {
  const root = document.getElementById('app');
  if (root === null) {
    return;
  }

  const previousQueueList = root.querySelector<HTMLElement>('.queue-list');
  const previousQueueScrollTop = previousQueueList?.scrollTop ?? 0;

  root.innerHTML = '';

  const shell = document.createElement('main');
  shell.className = 'app-shell';

  const actions: RendererActions = {
    onPickFiles: () => {
      void pickFiles();
    },
    onFilesDropped: (filePaths) => {
      if (!window.mediaApi) {
        setError(t('preloadUnavailable'));
        return;
      }

      if (filePaths.length === 0) {
        return;
      }

      void enqueueFiles(filePaths);
    },
    onStart: () => {
      void startQueueProcessing();
    },
    onCancel: () => {
      void cancelRemux();
    },
    onRemoveJob: (jobId) => {
      void removeQueueItem(jobId);
    },
    onOpenFolder: (jobId) => {
      void openJobFolder(jobId);
    },
    onReorderJob: (fromJobId, toJobId) => {
      void reorderQueue(fromJobId, toJobId);
    },
    onSelectJob: (jobId) => {
      setVisibleJob(jobId);
      rerenderPanels({
        dropZone: true,
        progressPanel: true,
        queuePanel: true,
      });
    },
    onSetLocale: (locale) => {
      void setLocaleFromChrome(locale);
    },
    onSetOutputMode: (outputMode) => {
      void setOutputModeFromChrome(outputMode);
    },
    onOpenAbout: () => {
      store.aboutOpen = true;
      renderApp();
    },
    onCloseAbout: () => {
      store.aboutOpen = false;
      renderApp();
    },
    onOpenLicense: () => {
      void openLicenseWindow();
    },
    onWindowMinimize: () => {
      void minimizeWindow();
    },
    onWindowToggleMaximize: () => {
      void toggleMaximizeWindow();
    },
    onWindowClose: () => {
      void closeWindow();
    },
    onDismissToast: () => {
      dismissToast();
    },
  };

  currentActions = actions;

  shell.appendChild(renderWindowChrome(store, actions));
  shell.appendChild(renderActionPanel(store, actions));
  shell.appendChild(renderDropZone(store, actions));
  shell.appendChild(renderProgressPanel(store));
  shell.appendChild(renderQueuePanel(store, actions));
  shell.appendChild(renderAppSocialFooter());
  root.appendChild(shell);
  root.appendChild(renderToast(actions));
  root.appendChild(renderAboutDialog(actions));

  const currentQueueList = root.querySelector<HTMLElement>('.queue-list');
  if (currentQueueList !== null) {
    currentQueueList.scrollTop = previousQueueScrollTop;
  }
}

function bindMediaEvents(): void {
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.MEDIA_STATE, handleStateEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.MEDIA_PROGRESS, handleProgressEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.MEDIA_DONE, handleDoneEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.MEDIA_ERROR, handleErrorEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.MEDIA_QUEUE, handleQueueEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.SETTINGS_UPDATED, handleSettingsUpdatedEvent));
  unsubscribers.push(window.mediaApi.on(IPC_CHANNELS.WINDOW_STATE, handleWindowStateEvent));

  window.addEventListener('beforeunload', () => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
    for (const cleanup of cleanupCallbacks) {
      cleanup();
    }
    if (toastTimerId !== null) {
      clearTimeout(toastTimerId);
    }
    if (rowHighlightTimerId !== null) {
      clearTimeout(rowHighlightTimerId);
    }
  });
}

async function bootstrapRenderer(): Promise<void> {
  if (!window.mediaApi) {
    setError(t('preloadUnavailable'));
    return;
  }

  await Promise.all([loadSettings(), loadWindowState()]);
  bindGlobalUiEvents();
  bindMediaEvents();
  renderApp();
}

void bootstrapRenderer();
