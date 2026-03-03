import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mediaMocks = vi.hoisted(() => ({
  spawn: vi.fn(),
  existsSync: vi.fn(),
  rm: vi.fn(),
  rename: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  spawn: mediaMocks.spawn,
}));

vi.mock('node:fs', () => ({
  existsSync: mediaMocks.existsSync,
}));

vi.mock('node:fs/promises', () => ({
  rm: mediaMocks.rm,
  rename: mediaMocks.rename,
}));

class MockReadableStream extends EventEmitter {
  public setEncoding = vi.fn();
}

class MockChildProcess extends EventEmitter {
  public stdout?: MockReadableStream;
  public stderr?: MockReadableStream;
  public kill = vi.fn();

  constructor({ useStdout = false, useStderr = false }: { useStdout?: boolean; useStderr?: boolean } = {}) {
    super();

    if (useStdout) {
      this.stdout = new MockReadableStream();
    }

    if (useStderr) {
      this.stderr = new MockReadableStream();
    }
  }
}

describe('MediaService', () => {
  beforeEach(() => {
    vi.resetModules();
    mediaMocks.spawn.mockReset();
    mediaMocks.existsSync.mockReset();
    mediaMocks.rm.mockReset();
    mediaMocks.rename.mockReset();

    mediaMocks.existsSync.mockReturnValue(false);
    mediaMocks.rm.mockResolvedValue(undefined);
    mediaMocks.rename.mockResolvedValue(undefined);

    (process as { resourcesPath?: string }).resourcesPath = 'C:\\resources';
  });

  it('parses ffprobe JSON output on success', async () => {
    const child = new MockChildProcess({ useStdout: true, useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const resultPromise = service.runFfprobe('C:\\video\\input.mp4');

    child.stdout?.emit('data', '{"format":{"format_name":"mpegts"}}');
    child.emit('close', 0);

    await expect(resultPromise).resolves.toEqual({
      rawProbe: {
        format: { format_name: 'mpegts' },
      },
    });

    expect(mediaMocks.spawn).toHaveBeenCalledTimes(1);
    const [command, args] = mediaMocks.spawn.mock.calls[0] as [string, string[]];
    expect(command).toMatch(/ffprobe(\.exe)?$/i);
    expect(args).toContain('C:\\video\\input.mp4');
  });

  it('returns ffprobe process errors with stderr detail', async () => {
    const child = new MockChildProcess({ useStdout: true, useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const resultPromise = service.runFfprobe('input.mp4');

    child.stderr?.emit('data', 'fatal error');
    child.emit('close', 1);

    await expect(resultPromise).rejects.toThrow('ffprobe exited with code 1: fatal error');
  });

  it('returns ffprobe spawn errors', async () => {
    const child = new MockChildProcess({ useStdout: true, useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const resultPromise = service.runFfprobe('input.mp4');

    child.emit('error', new Error('spawn failed'));

    await expect(resultPromise).rejects.toThrow('ffprobe spawn failed: spawn failed');
  });

  it('returns parse errors when ffprobe output is not json', async () => {
    const child = new MockChildProcess({ useStdout: true, useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const resultPromise = service.runFfprobe('input.mp4');

    child.stdout?.emit('data', 'not-json');
    child.emit('close', 0);

    await expect(resultPromise).rejects.toThrow('Failed to parse ffprobe JSON');
  });

  it('extracts thumbnail and reports failures', async () => {
    const successChild = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValueOnce(successChild);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const successPromise = service.extractThumbnail('in.mp4', 'thumb.jpg');
    successChild.emit('close', 0, null);
    await expect(successPromise).resolves.toBeUndefined();

    const failChild = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValueOnce(failChild);
    const failPromise = service.extractThumbnail('in.mp4', 'thumb.jpg');
    failChild.stderr?.emit('data', 'cannot decode frame');
    failChild.emit('close', 1, null);
    await expect(failPromise).rejects.toThrow('ffmpeg thumbnail failed with code 1: cannot decode frame');
  });

  it('reports thumbnail spawn errors', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.extractThumbnail('in.mp4', 'thumb.jpg');

    child.emit('error', new Error('spawn denied'));

    await expect(runPromise).rejects.toThrow('ffmpeg thumbnail spawn failed: spawn denied');
  });

  it('runs remux and emits completion progress', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const onProgress = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux(
      {
        jobId: 'job-1',
        inputPath: 'in.ts',
        outputPath: 'out.mp4',
        totalDurationSec: 10,
      },
      { onProgress, onDone, onError }
    );

    child.stderr?.emit('data', 'out_time_ms=5000000\nspeed=2.0x\nprogress=continue\n');
    child.emit('close', 0, null);
    await expect(runPromise).resolves.toBeUndefined();

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalled();
    const lastPayload = onProgress.mock.calls.at(-1)?.[0] as { percent: number; etaSec: number };
    expect(lastPayload.percent).toBe(100);
    expect(lastPayload.etaSec).toBe(0);
  });

  it('reports remux process spawn errors', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const onError = vi.fn();
    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux(
      {
        jobId: 'job-1',
        inputPath: 'in.ts',
        outputPath: 'out.mp4',
        totalDurationSec: 10,
      },
      { onError }
    );

    expect(service.hasActiveJob()).toBe(true);
    child.emit('error', new Error('exec blocked'));

    await expect(runPromise).rejects.toThrow('ffmpeg spawn failed: exec blocked');
    expect(onError).toHaveBeenCalledWith('ffmpeg spawn failed: exec blocked');
    expect(service.hasActiveJob()).toBe(false);
  });

  it('reports remux process close errors with stderr detail', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const onError = vi.fn();
    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux(
      {
        jobId: 'job-1',
        inputPath: 'in.ts',
        outputPath: 'out.mp4',
        totalDurationSec: 10,
      },
      { onError }
    );

    child.stderr?.emit('data', 'broken stream');
    child.emit('close', 1, null);

    await expect(runPromise).rejects.toThrow('ffmpeg exited with code 1: broken stream');
    expect(onError).toHaveBeenCalledWith('ffmpeg exited with code 1: broken stream');
  });

  it('rejects concurrent remux runs while one job is active', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();

    const first = service.runRemux({
      jobId: 'job-1',
      inputPath: 'in.ts',
      outputPath: 'out.mp4',
      totalDurationSec: 10,
    });

    await expect(
      service.runRemux({
        jobId: 'job-2',
        inputPath: 'in2.ts',
        outputPath: 'out2.mp4',
        totalDurationSec: 10,
      })
    ).rejects.toThrow('Another job is already active.');

    child.emit('close', 0, null);
    await expect(first).resolves.toBeUndefined();
  });

  it('cancels active remux jobs and rejects with cancel error', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux({
      jobId: 'job-1',
      inputPath: 'in.ts',
      outputPath: 'out.mp4',
      totalDurationSec: 10,
    });

    service.cancelJob('job-1');
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    child.emit('close', null, 'SIGTERM');

    await expect(runPromise).rejects.toThrow('Remux cancelled');
    expect(service.hasActiveJob()).toBe(false);
  });

  it('ignores cancel requests when job id does not match', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux({
      jobId: 'job-1',
      inputPath: 'in.ts',
      outputPath: 'out.mp4',
      totalDurationSec: 10,
    });

    service.cancelJob('job-2');
    expect(child.kill).not.toHaveBeenCalled();

    child.emit('close', 0, null);
    await expect(runPromise).resolves.toBeUndefined();
  });

  it('uses temp output and finalize rename when overwriting source path', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);
    const dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux({
      jobId: 'job-1',
      inputPath: 'same.mp4',
      outputPath: 'same.mp4',
      totalDurationSec: 5,
    });

    child.emit('close', 0, null);
    await expect(runPromise).resolves.toBeUndefined();

    const [, remuxArgs] = mediaMocks.spawn.mock.calls[0] as [string, string[]];
    const ffmpegOutputArg = remuxArgs.at(-1) as string;
    expect(ffmpegOutputArg).toContain('.remux-temp-');
    expect(ffmpegOutputArg).toMatch(/\.mp4$/i);

    expect(mediaMocks.rename).toHaveBeenCalledTimes(2);
    expect(mediaMocks.rename.mock.calls[0]?.[0]).toBe('same.mp4');
    expect(String(mediaMocks.rename.mock.calls[0]?.[1])).toContain('.backup-');
    expect(String(mediaMocks.rename.mock.calls[1]?.[0])).toContain('.remux-temp-');
    expect(mediaMocks.rename.mock.calls[1]?.[1]).toBe('same.mp4');

    expect(mediaMocks.rm).toHaveBeenCalledWith(expect.stringContaining('.backup-'), { force: true });
    dateNowSpy.mockRestore();
  });

  it('reports finalize failures and attempts rollback', async () => {
    const child = new MockChildProcess({ useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);
    const dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_100);

    mediaMocks.rename.mockResolvedValueOnce(undefined);
    mediaMocks.rename.mockRejectedValueOnce(new Error('rename target failed'));
    mediaMocks.rename.mockResolvedValueOnce(undefined);

    const onError = vi.fn();
    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runRemux(
      {
        jobId: 'job-1',
        inputPath: 'same.mp4',
        outputPath: 'same.mp4',
        totalDurationSec: 5,
      },
      { onError }
    );

    child.emit('close', 0, null);
    await expect(runPromise).rejects.toThrow('Failed to finalize output file: rename target failed');
    expect(onError).toHaveBeenCalledWith('Failed to finalize output file: rename target failed');

    expect(mediaMocks.rm).toHaveBeenCalledWith('same.mp4', { force: true });
    expect(mediaMocks.rename).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('.backup-'),
      'same.mp4'
    );

    dateNowSpy.mockRestore();
  });

  it('uses discovered bundled binary path when available', async () => {
    mediaMocks.existsSync.mockImplementation((candidate: string) => candidate.includes('resources\\bin\\win\\ffprobe.exe'));
    const child = new MockChildProcess({ useStdout: true, useStderr: true });
    mediaMocks.spawn.mockReturnValue(child);

    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();
    const runPromise = service.runFfprobe('input.mp4');

    child.stdout?.emit('data', '{}');
    child.emit('close', 0);

    await expect(runPromise).resolves.toEqual({ rawProbe: {} });
    const [command] = mediaMocks.spawn.mock.calls[0] as [string];
    expect(command).toContain('resources\\bin\\win\\ffprobe.exe');
  });

  it('handles helper branches for appendTail and unsupported platform guard', async () => {
    const { MediaService } = await import('../../src/core/media.service');
    const service = new MediaService();

    expect((service as any).appendTail('abc', 'def', 10)).toBe('abcdef');
    expect((service as any).appendTail('abc', 'defgh', 4)).toBe('efgh');

    const platformGetterSpy = vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    try {
      expect(() => (service as any).resolveBundledBinaryPath('ffmpeg')).toThrow(
        'Unsupported platform: linux. Windows is required.'
      );
    } finally {
      platformGetterSpy.mockRestore();
    }
  });
});
