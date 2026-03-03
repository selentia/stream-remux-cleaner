import { describe, expect, it } from 'vitest';
import {
  buildOutputPath,
  clampNumber,
  formatBytes,
  formatSecondsToClock,
  median,
  normalizePercent,
} from '../../src/renderer/state/formatters';

describe('formatters', () => {
  it('formats seconds to HH:MM:SS', () => {
    expect(formatSecondsToClock(0)).toBe('00:00:00');
    expect(formatSecondsToClock(3661.7)).toBe('01:01:01');
    expect(formatSecondsToClock(-1)).toBe('--:--:--');
    expect(formatSecondsToClock(Number.NaN)).toBe('--:--:--');
  });

  it('formats bytes with binary units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB');
  });

  it('builds output path for fixed and overwrite modes', () => {
    expect(buildOutputPath('movie.mp4', 'fixed')).toBe('movie.fixed.mp4');
    expect(buildOutputPath('/video/input.ts', 'fixed')).toBe('/video/input.fixed.mp4');
    expect(buildOutputPath('C:\\video\\input.ts', 'fixed')).toBe('C:\\video\\input.fixed.mp4');
    expect(buildOutputPath('/video/input.ts', 'overwrite')).toBe('/video/input.ts');
  });

  it('normalizes percent into 0..100 range', () => {
    expect(normalizePercent(undefined)).toBe(0);
    expect(normalizePercent(-10)).toBe(0);
    expect(normalizePercent(25)).toBe(25);
    expect(normalizePercent(150)).toBe(100);
  });

  it('clamps number and handles non-finite input', () => {
    expect(clampNumber(10, 0, 5)).toBe(5);
    expect(clampNumber(-1, 0, 5)).toBe(0);
    expect(clampNumber(3, 0, 5)).toBe(3);
    expect(clampNumber(Number.NaN, 1, 9)).toBe(1);
  });

  it('calculates median values', () => {
    expect(median([])).toBeNull();
    expect(median([Number.NaN])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([10, 2, 6, 4])).toBe(5);
  });
});
