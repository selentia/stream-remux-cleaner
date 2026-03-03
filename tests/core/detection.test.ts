import { describe, expect, it } from 'vitest';
import { detectTsMasquerade, isMasqueradeMp4, isTsContainer, needsTimelineReset } from '../../src/core/detection';
import type { MediaInfo } from '../../src/core/probe.parser';

describe('detection', () => {
  it('detects TS containers by substring match', () => {
    expect(isTsContainer('mpegts')).toBe(true);
    expect(isTsContainer('hls,mpegts')).toBe(true);
    expect(isTsContainer('mov,mp4,m4a')).toBe(false);
  });

  it('detects masquerading mp4 files', () => {
    expect(isMasqueradeMp4('mp4', 'mpegts')).toBe(true);
    expect(isMasqueradeMp4('MP4', 'mpegts')).toBe(true);
    expect(isMasqueradeMp4('ts', 'mpegts')).toBe(false);
    expect(isMasqueradeMp4('mp4', 'mov,mp4,m4a')).toBe(false);
  });

  it('detects timeline reset need from positive start time', () => {
    expect(needsTimelineReset(0)).toBe(false);
    expect(needsTimelineReset(-1)).toBe(false);
    expect(needsTimelineReset(0.001)).toBe(true);
  });

  it('detects TS masquerade via container or extension mismatch', () => {
    const mediaTs: MediaInfo = {
      container: 'mpegts',
      durationSec: 1,
      startTimeSec: 0,
      bitrate: null,
    };
    const mediaMp4: MediaInfo = {
      container: 'mov,mp4,m4a',
      durationSec: 1,
      startTimeSec: 0,
      bitrate: null,
    };

    expect(detectTsMasquerade('ts', mediaTs)).toBe(true);
    expect(detectTsMasquerade('mp4', mediaTs)).toBe(true);
    expect(detectTsMasquerade('mp4', mediaMp4)).toBe(false);
  });
});
