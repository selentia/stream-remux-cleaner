import type { MediaInfo } from '@core/probe.parser';

export function isTsContainer(container: string): boolean {
  return container.includes('mpegts');
}

export function isMasqueradeMp4(fileExtension: string, container: string): boolean {
  const normalizedExt = fileExtension.toLowerCase();
  return normalizedExt === 'mp4' && container === 'mpegts';
}

export function needsTimelineReset(startTimeSec: number): boolean {
  return startTimeSec > 0;
}

export function detectTsMasquerade(fileExtension: string, mediaInfo: MediaInfo): boolean {
  return isTsContainer(mediaInfo.container) || isMasqueradeMp4(fileExtension, mediaInfo.container);
}
