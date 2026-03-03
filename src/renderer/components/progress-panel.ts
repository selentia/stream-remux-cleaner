import { t } from '../i18n/index.js';
import { clampNumber, formatSecondsToClock, median, normalizePercent } from '../state/formatters.js';
import type { MediaProgressEvent, QueueItemState, RendererStore } from '../state/types';

const ETA_SPEED_MIN = 0.1;
const ETA_SPEED_MAX = 400;
const TERMINAL_QUEUE_STATES = new Set<QueueItemState>(['DONE', 'ERROR', 'CANCELLED']);

function formatQueueProgressSentence(activePosition: number, totalCount: number): string {
  return `${t('processingInProgress')} ${activePosition}/${totalCount}`;
}

function clampEtaSpeed(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return clampNumber(value, ETA_SPEED_MIN, ETA_SPEED_MAX);
}

function normalizeEtaSec(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return null;
  }

  return value;
}

function collectCompletedSpeedSamples(store: RendererStore): number[] {
  const samples: number[] = [];

  for (const item of store.queueItems) {
    if (item.state !== 'DONE') {
      continue;
    }

    const snapshot = store.jobs[item.jobId];
    const durationSec = snapshot?.mediaInfo?.durationSec ?? null;
    const processingTimeMs = snapshot?.done?.processingTimeMs ?? null;
    if (
      durationSec === null ||
      processingTimeMs === null ||
      !Number.isFinite(durationSec) ||
      !Number.isFinite(processingTimeMs) ||
      durationSec <= 0 ||
      processingTimeMs <= 0
    ) {
      continue;
    }

    const sample = clampEtaSpeed(durationSec / (processingTimeMs / 1000));
    if (sample !== null) {
      samples.push(sample);
    }
  }

  return samples;
}

function getSpeedEstimate(store: RendererStore, activeProgress: MediaProgressEvent): number | null {
  const liveSpeed = clampEtaSpeed(activeProgress.speed);
  const historicalSpeed = median(collectCompletedSpeedSamples(store));

  if (liveSpeed !== null && historicalSpeed !== null) {
    return clampEtaSpeed(Math.max(liveSpeed, historicalSpeed));
  }

  return liveSpeed ?? historicalSpeed;
}

function getQueueCounts(store: RendererStore): { totalCount: number; doneCount: number } {
  const totalCount = store.queueItems.length;
  const doneCount = store.queueItems.filter((item) => TERMINAL_QUEUE_STATES.has(item.state)).length;
  return { totalCount, doneCount };
}

function getPendingDurationSec(store: RendererStore, activeJobId: string | null): number {
  return store.queueItems.reduce((sum, item) => {
    if (item.state !== 'PENDING' || item.jobId === activeJobId) {
      return sum;
    }

    const duration = store.jobs[item.jobId]?.mediaInfo?.durationSec ?? 0;
    return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0);
}

function getCurrentEtaSec(activeProgress: MediaProgressEvent, speedEstimate: number | null): number | null {
  const emittedEta = normalizeEtaSec(activeProgress.etaSec);
  if (emittedEta !== null) {
    return emittedEta;
  }

  if (speedEstimate === null) {
    return null;
  }

  const remainingCurrentSec = Math.max(0, activeProgress.totalDurationSec - activeProgress.currentTimeSec);
  return normalizeEtaSec(remainingCurrentSec / speedEstimate);
}

function getTotalEtaSec(
  currentEtaSec: number | null,
  pendingDurationSec: number,
  speedEstimate: number | null
): number | null {
  if (pendingDurationSec <= 0) {
    return currentEtaSec;
  }

  if (currentEtaSec === null || speedEstimate === null) {
    return null;
  }

  return normalizeEtaSec(currentEtaSec + pendingDurationSec / speedEstimate);
}

function getFallbackActiveJobId(store: RendererStore): string | null {
  if (store.activeQueueJobId !== null) {
    return store.activeQueueJobId;
  }

  const processingItem = store.queueItems.find((item) => item.state === 'PROCESSING');
  return processingItem?.jobId ?? null;
}

function hasPendingOrProcessingItems(store: RendererStore): boolean {
  return store.queueItems.some((item) => item.state === 'PENDING' || item.state === 'PROCESSING');
}

function isQueueRunning(store: RendererStore): boolean {
  if (store.activeQueueJobId !== null) {
    return true;
  }

  if (store.queueItems.some((item) => item.state === 'PROCESSING')) {
    return true;
  }

  return store.queueRunStartedAtMs !== null && store.queueItems.some((item) => item.state === 'PENDING');
}

function renderEtaStats(panel: HTMLElement, currentEtaSec: number | null, totalEtaSec: number | null): void {
  const stats = document.createElement('div');
  stats.className = 'progress-inline-stats';

  const currentEta = document.createElement('span');
  currentEta.textContent = `${t('queueEtaCurrent')}: ${
    currentEtaSec === null ? t('etaCalculating') : formatSecondsToClock(currentEtaSec)
  }`;

  const totalEta = document.createElement('span');
  totalEta.textContent = `${t('queueEtaTotal')}: ${totalEtaSec === null ? t('etaCalculating') : formatSecondsToClock(totalEtaSec)}`;

  stats.appendChild(currentEta);
  stats.appendChild(totalEta);
  panel.appendChild(stats);
}

export function renderProgressPanel(store: RendererStore): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'progress-inline';

  if (store.state === 'ANALYZING') {
    const analyzingText = document.createElement('div');
    analyzingText.className = 'progress-inline-note';
    analyzingText.textContent = t('analyzing');
    panel.appendChild(analyzingText);
    return panel;
  }

  const { totalCount, doneCount } = getQueueCounts(store);
  const activePosition = totalCount === 0 ? 0 : Math.min(totalCount, doneCount + 1);

  const activeJobId = getFallbackActiveJobId(store);
  const activeSnapshot = activeJobId ? (store.jobs[activeJobId] ?? null) : null;
  const activeProgress = activeSnapshot?.progress ?? null;

  if (activeSnapshot === null || activeProgress === null) {
    if (!isQueueRunning(store) || !hasPendingOrProcessingItems(store) || totalCount === 0) {
      panel.classList.add('hidden');
      return panel;
    }

    const waitingLabel = document.createElement('div');
    waitingLabel.className = 'progress-inline-label';
    waitingLabel.textContent = `${t('statePending')} ${activePosition}/${totalCount}`;
    panel.appendChild(waitingLabel);

    const progressBar = document.createElement('div');
    progressBar.className = 'progress-inline-bar';

    const progressFill = document.createElement('div');
    progressFill.className = 'progress-inline-fill';
    const aggregatePercent = totalCount > 0 ? (doneCount / totalCount) * 100 : 0;
    progressFill.style.width = `${normalizePercent(aggregatePercent)}%`;
    progressBar.appendChild(progressFill);
    panel.appendChild(progressBar);

    renderEtaStats(panel, null, null);
    return panel;
  }

  const label = document.createElement('div');
  label.className = 'progress-inline-label';
  label.textContent = `${formatQueueProgressSentence(activePosition, totalCount)} (${activeProgress.percent.toFixed(1)}%)`;
  panel.appendChild(label);

  const progressBar = document.createElement('div');
  progressBar.className = 'progress-inline-bar';

  const progressFill = document.createElement('div');
  progressFill.className = 'progress-inline-fill';
  progressFill.style.width = `${normalizePercent(activeProgress.percent)}%`;
  progressBar.appendChild(progressFill);
  panel.appendChild(progressBar);

  const speedEstimate = getSpeedEstimate(store, activeProgress);
  const pendingDurationSec = getPendingDurationSec(store, activeJobId);
  const currentEtaSec = getCurrentEtaSec(activeProgress, speedEstimate);
  const totalEtaSec = getTotalEtaSec(currentEtaSec, pendingDurationSec, speedEstimate);

  renderEtaStats(panel, currentEtaSec, totalEtaSec);
  return panel;
}
