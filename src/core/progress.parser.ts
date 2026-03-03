export type ProgressStatus = 'continue' | 'end';

export interface ParsedProgressTick {
  outTimeMs: number | null;
  speed: number | null;
  progress: ProgressStatus | null;
}

export interface ProgressEventPayload {
  percent: number;
  currentTimeSec: number;
  totalDurationSec: number;
  speed: number | null;
  etaSec: number | null;
}

export function parseProgressLine(line: string): Partial<ParsedProgressTick> {
  const separatorIndex = line.indexOf('=');
  if (separatorIndex < 0) {
    return {};
  }

  const key = line.slice(0, separatorIndex).trim();
  const value = line.slice(separatorIndex + 1).trim();

  if (key === 'out_time_ms') {
    const parsed = Number.parseInt(value, 10);
    return { outTimeMs: Number.isFinite(parsed) ? parsed : null };
  }

  if (key === 'speed') {
    const speedMatch = value.match(/([\d.]+)x/);
    if (speedMatch === null) {
      return { speed: null };
    }

    const parsed = Number.parseFloat(speedMatch[1]);
    return { speed: Number.isFinite(parsed) ? parsed : null };
  }

  if (key === 'progress') {
    if (value === 'continue' || value === 'end') {
      return { progress: value };
    }

    return { progress: null };
  }

  return {};
}

export function buildProgressPayload(
  outTimeMs: number,
  totalDurationSec: number,
  speed: number | null
): ProgressEventPayload | null {
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) {
    return null;
  }

  const currentTimeSec = Math.max(0, outTimeMs / 1_000_000);
  const rawPercent = (currentTimeSec / totalDurationSec) * 100;
  const clampedPercent = Math.max(0, Math.min(100, rawPercent));
  const percent = Number.parseFloat(clampedPercent.toFixed(2));

  const normalizedSpeed = speed !== null && Number.isFinite(speed) && speed > 0 ? speed : null;

  let etaSec: number | null = null;
  if (normalizedSpeed !== null) {
    const remainingSec = Math.max(0, totalDurationSec - currentTimeSec);
    etaSec = remainingSec / normalizedSpeed;
  }

  return {
    percent,
    currentTimeSec,
    totalDurationSec,
    speed: normalizedSpeed,
    etaSec,
  };
}

export function shouldEmitProgress(lastEmitAtMs: number, nowMs: number): boolean {
  return nowMs - lastEmitAtMs >= 200;
}
