import { describe, expect, it } from 'vitest';
import { buildProgressPayload, parseProgressLine, shouldEmitProgress } from '../../src/core/progress.parser';

describe('parseProgressLine', () => {
  it('parses out_time_ms values', () => {
    expect(parseProgressLine('out_time_ms=1234000')).toEqual({ outTimeMs: 1234000 });
    expect(parseProgressLine('out_time_ms=bad')).toEqual({ outTimeMs: null });
  });

  it('parses speed values', () => {
    expect(parseProgressLine('speed=1.75x')).toEqual({ speed: 1.75 });
    expect(parseProgressLine('speed=N/A')).toEqual({ speed: null });
  });

  it('parses progress status values', () => {
    expect(parseProgressLine('progress=continue')).toEqual({ progress: 'continue' });
    expect(parseProgressLine('progress=end')).toEqual({ progress: 'end' });
    expect(parseProgressLine('progress=unknown')).toEqual({ progress: null });
  });

  it('returns empty object for unsupported lines', () => {
    expect(parseProgressLine('frame=12')).toEqual({});
    expect(parseProgressLine('no-separator-line')).toEqual({});
  });
});

describe('buildProgressPayload', () => {
  it('builds payload with clamped percent and ETA', () => {
    const payload = buildProgressPayload(5_000_000, 10, 2);

    expect(payload).toEqual({
      percent: 50,
      currentTimeSec: 5,
      totalDurationSec: 10,
      speed: 2,
      etaSec: 2.5,
    });
  });

  it('returns null for invalid duration and normalizes invalid speed', () => {
    expect(buildProgressPayload(1_000_000, 0, 1)).toBeNull();
    expect(buildProgressPayload(1_000_000, Number.NaN, 1)).toBeNull();

    const payload = buildProgressPayload(1_000_000, 5, 0);
    expect(payload?.speed).toBeNull();
    expect(payload?.etaSec).toBeNull();
  });

  it('clamps progress percent to 0..100', () => {
    expect(buildProgressPayload(-1_000_000, 10, 1)?.percent).toBe(0);
    expect(buildProgressPayload(20_000_000, 10, 1)?.percent).toBe(100);
  });
});

describe('shouldEmitProgress', () => {
  it('requires at least 200ms interval', () => {
    expect(shouldEmitProgress(0, 199)).toBe(false);
    expect(shouldEmitProgress(0, 200)).toBe(true);
    expect(shouldEmitProgress(10, 210)).toBe(true);
  });
});
