import { describe, expect, it } from 'vitest';
import { parseProbeResult } from '../../src/core/probe.parser';

describe('parseProbeResult', () => {
  it('parses format and stream information', () => {
    const result = parseProbeResult({
      format: {
        format_name: 'mpegts',
        duration: '12.5',
        start_time: '0.75',
        bit_rate: '4200000',
      },
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1920,
          height: 1080,
          r_frame_rate: '30000/1001',
        },
        {
          codec_type: 'audio',
          codec_name: 'aac',
          bit_rate: '192000',
        },
      ],
    });

    expect(result).toEqual({
      container: 'mpegts',
      durationSec: 12.5,
      startTimeSec: 0.75,
      bitrate: 4200000,
      video: {
        codec: 'h264',
        width: 1920,
        height: 1080,
        fps: 30000 / 1001,
      },
      audio: {
        codec: 'aac',
        bitrate: 192000,
      },
    });
  });

  it('returns safe defaults when fields are missing', () => {
    const result = parseProbeResult({});

    expect(result).toEqual({
      container: '',
      durationSec: 0,
      startTimeSec: 0,
      bitrate: null,
      video: undefined,
      audio: undefined,
    });
  });

  it('handles invalid numbers and invalid fps gracefully', () => {
    const result = parseProbeResult({
      format: {
        duration: 'NaN',
        start_time: 'x',
        bit_rate: 'abc',
      },
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h265',
          r_frame_rate: '30000/0',
        },
        {
          codec_type: 'audio',
          codec_name: 'opus',
          bit_rate: 'nope',
        },
      ],
    });

    expect(result.durationSec).toBe(0);
    expect(result.startTimeSec).toBe(0);
    expect(result.bitrate).toBeNull();
    expect(result.video?.fps).toBe(0);
    expect(result.audio?.bitrate).toBeNull();
  });
});
