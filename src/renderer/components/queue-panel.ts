import { getLocale, t } from '../i18n/index.js';
import { formatBytes, formatSecondsToClock } from '../state/formatters.js';
import type { JobSnapshot, QueueItemEvent, QueueItemState, RendererActions, RendererStore } from '../state/types';

function getFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || filePath;
}

function toFileUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(normalized)) {
    return encodeURI(`file:///${normalized}`);
  }

  return encodeURI(`file://${normalized}`);
}

function formatBitrateKbps(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return `${Math.floor(value / 1000)} kbps`;
}

function formatUiSeconds(seconds: number): string {
  const fixed = seconds.toFixed(2);
  if (getLocale() === 'ko') {
    return `${fixed}\uCD08`;
  }

  return `${fixed}s`;
}

function normalizeContainerName(container: string | null | undefined): string | null {
  if (typeof container !== 'string') {
    return null;
  }

  const normalized = container
    .split(',')
    .map((part) => part.trim())
    .find((part) => part.length > 0);

  if (!normalized) {
    return null;
  }

  const normalizedKey = normalized.toLowerCase().replace(/[\s_-]/g, '');
  const CONTAINER_NAME_MAP: Record<string, string> = {
    mpegts: 'MPEG-TS',
    mp4: 'MP4',
    mov: 'MOV',
    matroska: 'MKV',
    mkv: 'MKV',
  };

  return CONTAINER_NAME_MAP[normalizedKey] ?? normalized.toUpperCase();
}

function inferOutputContainer(outputPath: string | null | undefined): string | null {
  if (typeof outputPath !== 'string' || outputPath.trim().length === 0) {
    return null;
  }

  const normalized = outputPath.replace(/\\/g, '/');
  const fileName = normalized.split('/').pop() ?? '';
  const extension = fileName.includes('.') ? (fileName.split('.').pop()?.toLowerCase() ?? '') : '';
  if (extension.length === 0) {
    return null;
  }

  const EXTENSION_CONTAINER_MAP: Record<string, string> = {
    mp4: 'MP4',
    m4v: 'MP4',
    mov: 'MOV',
    ts: 'MPEG-TS',
    mts: 'MPEG-TS',
  };

  return EXTENSION_CONTAINER_MAP[extension] ?? extension.toUpperCase();
}

function getContainerChangeText(snapshot: JobSnapshot): string | null {
  const inputContainer = normalizeContainerName(snapshot.mediaInfo?.container);
  const outputContainer = inferOutputContainer(snapshot.done?.outputPath ?? snapshot.outputPath);

  if (inputContainer === null && outputContainer === null) {
    return null;
  }

  return `${inputContainer ?? t('unknown')} -> ${outputContainer ?? t('unknown')}`;
}

function formatCodecName(codec: string | null | undefined): string | null {
  if (typeof codec !== 'string') {
    return null;
  }

  const normalized = codec.trim().toLowerCase();
  if (normalized.length === 0) {
    return null;
  }

  const CODEC_NAME_MAP: Record<string, string> = {
    h264: 'H.264',
    avc: 'H.264',
    avc1: 'H.264',
    h265: 'H.265',
    hevc: 'H.265',
    aac: 'AAC',
  };

  return CODEC_NAME_MAP[normalized] ?? normalized.toUpperCase();
}

function getInputExtension(inputPath: string): string | null {
  const normalized = inputPath.replace(/\\/g, '/');
  const fileName = normalized.split('/').pop() ?? '';
  const extension = fileName.includes('.') ? (fileName.split('.').pop()?.toLowerCase() ?? '') : '';
  if (extension.length === 0) {
    return null;
  }

  return `.${extension}`;
}

function getMasqueradeDetailMessage(inputPath: string, mediaContainer: string | null | undefined): string {
  const extension = getInputExtension(inputPath) ?? t('unknown');
  const actualFormat = normalizeContainerName(mediaContainer) ?? t('unknown');

  if (getLocale() === 'ko') {
    return `${t('masqueradingMp4Detected')}\n(\uD655\uC7A5\uC790: ${extension} / \uC2E4\uC81C \uD615\uC2DD: ${actualFormat})`;
  }

  return `${t('masqueradingMp4Detected')}\n(Extension: ${extension} / Actual format: ${actualFormat})`;
}

type QueueStatusTextKey = 'statePending' | 'stateProcessing' | 'completed' | 'errorOccurred' | 'cancelled';

const QUEUE_STATUS_TEXT_KEY: Record<QueueItemState, QueueStatusTextKey> = {
  PENDING: 'statePending',
  PROCESSING: 'stateProcessing',
  DONE: 'completed',
  ERROR: 'errorOccurred',
  CANCELLED: 'cancelled',
};

function getQueueStatusText(state: QueueItemState): string {
  return t(QUEUE_STATUS_TEXT_KEY[state]);
}

type DiagnosticTone = 'info' | 'warn' | 'error';

function getDiagnosticIconSvg(tone: DiagnosticTone): string {
  if (tone === 'error') {
    return [
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
      '<path d="M8 1.4 15 13.6H1z" fill="currentColor" opacity="0.16"/>',
      '<path d="M8 1.4 15 13.6H1z" fill="none" stroke="currentColor" stroke-width="1.2"/>',
      '<path d="M8 5.1v4.1M8 11.7v.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
      '</svg>',
    ].join('');
  }

  if (tone === 'warn') {
    return [
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
      '<circle cx="8" cy="8" r="6.2" fill="currentColor" opacity="0.14"/>',
      '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.2"/>',
      '<path d="M8 4.7v4.1M8 11.3v.1" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
      '</svg>',
    ].join('');
  }

  return [
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
    '<circle cx="8" cy="8" r="6.2" fill="currentColor" opacity="0.14"/>',
    '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.2"/>',
    '<path d="M8 7v3.4M8 5.2v.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    '</svg>',
  ].join('');
}

function createDiagnosticItem(tone: DiagnosticTone, text: string): HTMLDivElement {
  const item = document.createElement('div');
  item.className = `diag-item diag-${tone}`;

  const icon = document.createElement('span');
  icon.className = 'diag-item-icon';
  icon.innerHTML = getDiagnosticIconSvg(tone);

  const body = document.createElement('span');
  body.className = 'diag-item-text';
  body.textContent = text;

  item.appendChild(icon);
  item.appendChild(body);
  return item;
}

function getQueueMetaText(item: QueueItemEvent, snapshot: JobSnapshot | undefined): string {
  if (item.state === 'DONE' && snapshot?.done) {
    const reduced = Math.max(0, snapshot.done.sizeBefore - snapshot.done.sizeAfter);
    const segments = [
      `${t('fileSize')} ${formatBytes(snapshot.done.sizeAfter)}`,
      `${t('processingTime')} ${formatSecondsToClock(snapshot.done.processingTimeMs / 1000)}`,
    ];
    if (reduced > 0) {
      segments.push(`${t('reduced')} ${formatBytes(reduced)}`);
    }
    return segments.join(', ');
  }

  if (item.state === 'ERROR') {
    return item.error ?? '';
  }

  const segments: string[] = [];
  const duration = snapshot?.mediaInfo?.durationSec ?? null;
  if (duration !== null && Number.isFinite(duration) && duration > 0) {
    segments.push(`${t('duration')} ${formatSecondsToClock(duration)}`);
  }

  if (snapshot?.progress !== null && snapshot?.progress !== undefined) {
    segments.push(`${snapshot.progress.percent.toFixed(1)}%`);
  }

  return segments.join(', ');
}

function getQueueActionIconSvg(iconType: 'folder' | 'remove'): string {
  if (iconType === 'folder') {
    return [
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
      '<path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h4.3l1.9 2.2H18.5A2.5 2.5 0 0 1 21 7.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
      '</svg>',
    ].join('');
  }

  return [
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
    '<path d="M6.2 5 5 6.2 9.8 11 5 15.8 6.2 17 11 12.2 15.8 17 17 15.8 12.2 11 17 6.2 15.8 5 11 9.8z"/>',
    '</svg>',
  ].join('');
}

function createQueueActionButton(
  iconType: 'folder' | 'remove',
  tooltip: string,
  className: string,
  onClick: () => void,
  disabled = false
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `queue-icon-btn ${className} has-tooltip`;
  button.innerHTML = getQueueActionIconSvg(iconType);
  button.dataset.tooltip = tooltip;
  button.ariaLabel = tooltip;
  button.disabled = disabled;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function appendDetailRow(detailsNode: HTMLElement, label: string, value: string | null): void {
  if (value === null || value.trim() === '') {
    return;
  }

  const labelNode = document.createElement('div');
  labelNode.className = 'label';
  labelNode.textContent = `${label}`;

  const valueNode = document.createElement('div');
  valueNode.className = 'value';
  valueNode.textContent = value;

  detailsNode.appendChild(labelNode);
  detailsNode.appendChild(valueNode);
}

function renderDoneSummary(snapshot: JobSnapshot): HTMLElement | null {
  if (!snapshot.done) {
    return null;
  }

  const summary = document.createElement('div');
  summary.className = 'queue-done-summary';

  const title = document.createElement('div');
  title.className = 'queue-done-title';
  title.textContent = t('doneSummaryTitle');
  summary.appendChild(title);

  const grid = document.createElement('div');
  grid.className = 'queue-done-grid';

  const startBefore = snapshot.mediaInfo?.startTimeSec ?? 0;
  const reducedBytes = Math.max(0, snapshot.done.sizeBefore - snapshot.done.sizeAfter);
  const containerChange = getContainerChangeText(snapshot);
  const rows: Array<[string, string]> = [
    [t('containerChange'), containerChange ?? `${t('unknown')} -> ${t('unknown')}`],
    [t('startTime'), `${formatUiSeconds(startBefore)} -> ${formatUiSeconds(0)}`],
    [t('sizeBefore'), formatBytes(snapshot.done.sizeBefore)],
    [t('sizeAfter'), formatBytes(snapshot.done.sizeAfter)],
    [t('reduced'), formatBytes(reducedBytes)],
    [t('processingTime'), formatSecondsToClock(snapshot.done.processingTimeMs / 1000)],
    [t('output'), snapshot.done.outputPath],
  ];

  for (const [label, value] of rows) {
    appendDetailRow(grid, label, value);
  }

  summary.appendChild(grid);
  return summary;
}

function renderQueueDetails(item: QueueItemEvent, snapshot: JobSnapshot | undefined): HTMLElement {
  const details = document.createElement('div');
  details.className = 'queue-details';

  if (item.state === 'DONE' && snapshot) {
    const doneSummary = renderDoneSummary(snapshot);
    if (doneSummary !== null) {
      details.appendChild(doneSummary);
    }

    return details;
  }

  const startTimeSec = snapshot?.mediaInfo?.startTimeSec;
  const startTimeText = typeof startTimeSec === 'number' && Number.isFinite(startTimeSec) ? formatUiSeconds(startTimeSec) : null;

  appendDetailRow(details, t('container'), normalizeContainerName(snapshot?.mediaInfo?.container));
  appendDetailRow(details, t('videoCodec'), formatCodecName(snapshot?.mediaInfo?.video?.codec));
  appendDetailRow(details, t('audioCodec'), formatCodecName(snapshot?.mediaInfo?.audio?.codec));
  appendDetailRow(details, t('startTime'), startTimeText);
  appendDetailRow(details, t('bitrate'), formatBitrateKbps(snapshot?.mediaInfo?.bitrate));
  appendDetailRow(details, t('output'), snapshot?.outputPath ?? item.outputPath);

  const diagnostics = snapshot?.diagnostics;
  if (diagnostics) {
    const diag = document.createElement('div');
    diag.className = 'queue-diagnostics';

    if (diagnostics.isMasqueradeMp4) {
      diag.appendChild(
        createDiagnosticItem('error', getMasqueradeDetailMessage(item.inputPath, snapshot?.mediaInfo?.container))
      );
    } else {
      if (diagnostics.isTsContainer) {
        diag.appendChild(createDiagnosticItem('warn', t('tsContainerDetected')));
      }
      diag.appendChild(createDiagnosticItem('info', t('noMasqueradingMp4Signal')));
    }

    diag.appendChild(
      createDiagnosticItem(
        diagnostics.needsTimelineReset ? 'warn' : 'info',
        diagnostics.needsTimelineReset ? t('timelineOffsetPresent') : t('timelineOffsetNotDetected')
      )
    );

    details.appendChild(diag);
  }

  return details;
}

export function renderQueuePanel(store: RendererStore, actions: RendererActions): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'queue-panel';

  if (store.queueItems.length === 0) {
    panel.classList.add('hidden');
    return panel;
  }

  const list = document.createElement('div');
  list.className = 'queue-list';

  for (const item of store.queueItems) {
    const snapshot = store.jobs[item.jobId];
    const isSelected = item.jobId === store.jobId;
    const canDrag = item.state !== 'PROCESSING';

    const row = document.createElement('div');
    row.className = `queue-row state-${item.state.toLowerCase()}`;
    if (isSelected) {
      row.classList.add('selected');
    }
    if (item.jobId === store.rowHighlightJobId) {
      row.classList.add('highlighted');
    }
    if (canDrag) {
      row.draggable = true;
    }

    row.addEventListener('click', () => {
      actions.onSelectJob(item.jobId);
    });

    row.addEventListener('dragstart', (event) => {
      if (!canDrag) {
        event.preventDefault();
        return;
      }

      store.draggingJobId = item.jobId;
      event.dataTransfer?.setData('text/plain', item.jobId);
      event.dataTransfer?.setData('application/x-job-id', item.jobId);
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
      }
      row.classList.add('dragging');
    });

    row.addEventListener('dragend', () => {
      store.draggingJobId = null;
      row.classList.remove('dragging');
    });

    row.addEventListener('dragover', (event) => {
      if (!canDrag) {
        return;
      }

      event.preventDefault();
      row.classList.add('drop-target');
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('drop-target');
    });

    row.addEventListener('drop', (event) => {
      row.classList.remove('drop-target');
      const fromJobId =
        store.draggingJobId ??
        event.dataTransfer?.getData('application/x-job-id') ??
        event.dataTransfer?.getData('text/plain') ??
        '';

      if (!fromJobId || fromJobId === item.jobId) {
        return;
      }

      actions.onReorderJob(fromJobId, item.jobId);
    });

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'queue-thumb-wrap';

    const thumb = document.createElement('img');
    thumb.className = 'queue-thumb';
    thumb.alt = '';

    const thumbHover = document.createElement('img');
    thumbHover.className = 'queue-thumb-hover';
    thumbHover.alt = '';

    const thumbnailUrl =
      typeof item.thumbnailPath === 'string' && item.thumbnailPath.trim().length > 0
        ? toFileUrl(item.thumbnailPath)
        : null;

    if (thumbnailUrl === null) {
      thumb.classList.add('hidden');
      thumbHover.classList.add('hidden');
      thumbWrap.classList.add('thumb-fallback');
      thumbWrap.textContent = t('noThumbnail');
    } else {
      thumb.src = thumbnailUrl;
      thumbHover.src = thumbnailUrl;

      thumb.addEventListener('error', () => {
        thumb.classList.add('hidden');
        thumbHover.classList.add('hidden');
        thumbWrap.classList.add('thumb-fallback');
        thumbWrap.textContent = t('noThumbnail');
      });

      thumbHover.addEventListener('error', () => {
        thumbHover.classList.add('hidden');
      });

      thumbWrap.appendChild(thumb);
      thumbWrap.appendChild(thumbHover);
    }

    const infoWrap = document.createElement('div');
    infoWrap.className = 'queue-info';

    const topLine = document.createElement('div');
    topLine.className = 'queue-topline';

    const fileNode = document.createElement('div');
    fileNode.className = 'queue-file';
    fileNode.textContent = getFileName(item.inputPath);
    topLine.appendChild(fileNode);

    const statusLine = document.createElement('div');
    statusLine.className = `queue-status-text state-${item.state.toLowerCase()}`;
    statusLine.textContent = getQueueStatusText(item.state);

    const metaLine = document.createElement('div');
    metaLine.className = 'queue-meta';
    metaLine.textContent = getQueueMetaText(item, snapshot);

    const actionLine = document.createElement('div');
    actionLine.className = 'queue-actions';
    actionLine.appendChild(
      createQueueActionButton('folder', t('openFolder'), 'queue-icon-btn--folder', () =>
        actions.onOpenFolder(item.jobId)
      )
    );
    actionLine.appendChild(
      createQueueActionButton(
        'remove',
        t('remove'),
        'queue-icon-btn--remove',
        () => actions.onRemoveJob(item.jobId),
        item.state === 'PROCESSING'
      )
    );

    infoWrap.appendChild(topLine);
    infoWrap.appendChild(statusLine);
    if (metaLine.textContent && metaLine.textContent.trim().length > 0) {
      infoWrap.appendChild(metaLine);
    }
    infoWrap.appendChild(actionLine);

    row.appendChild(thumbWrap);
    row.appendChild(infoWrap);
    list.appendChild(row);

    if (isSelected) {
      list.appendChild(renderQueueDetails(item, snapshot));
    }

    if (item.state === 'ERROR' && item.error) {
      const errorNode = document.createElement('div');
      errorNode.className = 'queue-error';
      errorNode.textContent = item.error;
      list.appendChild(errorNode);
    }
  }

  panel.appendChild(list);
  return panel;
}
