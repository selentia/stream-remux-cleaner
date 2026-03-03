export interface ProbeFormat {
  format_name?: string;
  duration?: string;
  start_time?: string;
  bit_rate?: string;
}

export interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  bit_rate?: string;
}

export interface ProbeJson {
  format?: ProbeFormat;
  streams?: ProbeStream[];
}

export interface MediaInfo {
  container: string;
  durationSec: number;
  startTimeSec: number;
  bitrate: number | null;
  video?: {
    codec: string;
    width: number;
    height: number;
    fps: number;
  };
  audio?: {
    codec: string;
    bitrate: number | null;
  };
}

function toNumberOr(defaultValue: number, value?: string): number {
  if (value === undefined) {
    return defaultValue;
  }

  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function toIntOrNull(value?: string): number | null {
  if (value === undefined) {
    return null;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseFps(rFrameRate?: string): number {
  if (rFrameRate === undefined) {
    return 0;
  }

  const [numRaw, denRaw] = rFrameRate.split('/');
  const num = Number.parseInt(numRaw, 10);
  const den = Number.parseInt(denRaw ?? '1', 10);

  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
    return 0;
  }

  return num / den;
}

export function parseProbeResult(probeJson: ProbeJson): MediaInfo {
  const format = probeJson.format ?? {};
  const streams = probeJson.streams ?? [];
  const videoStream = streams.find((stream) => stream.codec_type === 'video');
  const audioStream = streams.find((stream) => stream.codec_type === 'audio');

  return {
    container: format.format_name ?? '',
    durationSec: toNumberOr(0, format.duration),
    startTimeSec: toNumberOr(0, format.start_time),
    bitrate: toIntOrNull(format.bit_rate),
    video:
      videoStream === undefined
        ? undefined
        : {
            codec: videoStream.codec_name ?? '',
            width: videoStream.width ?? 0,
            height: videoStream.height ?? 0,
            fps: parseFps(videoStream.r_frame_rate),
          },
    audio:
      audioStream === undefined
        ? undefined
        : {
            codec: audioStream.codec_name ?? '',
            bitrate: toIntOrNull(audioStream.bit_rate),
          },
  };
}
