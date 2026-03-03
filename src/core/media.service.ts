import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm, rename } from 'node:fs/promises';
import path from 'node:path';
import type { ProbeJson } from '@core/probe.parser';
import {
  buildProgressPayload,
  parseProgressLine,
  shouldEmitProgress,
  type ProgressEventPayload,
} from '@core/progress.parser';

export interface JobContext {
  jobId: string;
  totalDurationSec: number;
}

export interface AnalyzeResult {
  rawProbe: ProbeJson;
}

export interface RemuxRequest {
  jobId: string;
  inputPath: string;
  outputPath: string;
  totalDurationSec: number;
}

export interface RemuxCallbacks {
  onProgress?: (payload: ProgressEventPayload) => void;
  onDone?: () => void;
  onError?: (errorMessage: string) => void;
}

interface ActiveProcess {
  jobId: string;
  process: ChildProcess;
}

interface OutputPlan {
  ffmpegOutputPath: string;
  finalOutputPath: string;
  tempOutputPath: string | null;
  requiresFinalize: boolean;
}

export class MediaService {
  private activeProcess: ActiveProcess | null = null;
  private isCancelling = false;

  public async extractThumbnail(inputPath: string, outputPath: string): Promise<void> {
    const ffmpegPath = this.resolveBundledBinaryPath('ffmpeg');
    const args = [
      '-ss',
      '1',
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=360:-1:force_original_aspect_ratio=decrease',
      '-y',
      outputPath,
    ];

    return new Promise<void>((resolve, reject) => {
      const child = this.spawnProcess(ffmpegPath, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      let stderrTail = '';
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        stderrTail = this.appendTail(stderrTail, chunk, 2048);
      });

      child.once('error', (error) => {
        reject(new Error(`ffmpeg thumbnail spawn failed: ${error.message}`));
      });

      child.once('close', (code, signal) => {
        if (code === 0) {
          resolve();
          return;
        }

        const reason = signal ? `signal ${signal}` : `code ${code ?? -1}`;
        const detail = stderrTail.trim();
        reject(
          new Error(
            detail ? `ffmpeg thumbnail failed with ${reason}: ${detail}` : `ffmpeg thumbnail failed with ${reason}`
          )
        );
      });
    });
  }

  public async runFfprobe(filePath: string): Promise<AnalyzeResult> {
    const ffprobePath = this.resolveBundledBinaryPath('ffprobe');
    const args = ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath];

    return new Promise<AnalyzeResult>((resolve, reject) => {
      const child = this.spawnProcess(ffprobePath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');

      child.stdout?.on('data', (chunk: string) => {
        stdout += chunk;
      });

      child.stderr?.on('data', (chunk: string) => {
        stderr += chunk;
      });

      child.once('error', (error) => {
        reject(new Error(`ffprobe spawn failed: ${error.message}`));
      });

      child.once('close', (code) => {
        if (code !== 0) {
          reject(new Error(`ffprobe exited with code ${code ?? -1}${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
          return;
        }

        try {
          const rawProbe = JSON.parse(stdout) as ProbeJson;
          resolve({ rawProbe });
        } catch (error) {
          reject(new Error(`Failed to parse ffprobe JSON: ${(error as Error).message}`));
        }
      });
    });
  }

  public async runRemux(request: RemuxRequest, callbacks: RemuxCallbacks = {}): Promise<void> {
    if (this.activeProcess !== null) {
      throw new Error('Another job is already active.');
    }
    this.isCancelling = false;

    const ffmpegPath = this.resolveBundledBinaryPath('ffmpeg');
    const outputPlan = this.resolveOutputPlan(request.inputPath, request.outputPath);
    const args = [
      '-i',
      request.inputPath,
      '-c',
      'copy',
      '-map',
      '0',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:2',
      '-nostats',
      outputPlan.ffmpegOutputPath,
    ];

    return new Promise<void>((resolve, reject) => {
      const child = this.spawnProcess(ffmpegPath, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      this.activeProcess = {
        jobId: request.jobId,
        process: child,
      };

      let stderrTail = '';
      let lineBuffer = '';
      let currentOutTimeMs: number | null = null;
      let currentSpeed: number | null = null;
      let lastEmitAtMs = 0;
      let lastPercent: number | null = null;
      let sawProgressEnd = false;
      let terminalEvent: 'none' | 'done' | 'error' | 'cancelled' = 'none';

      const cleanupTempOutput = async () => {
        if (outputPlan.tempOutputPath === null) {
          return;
        }

        try {
          await rm(outputPlan.tempOutputPath, { force: true });
        } catch {
          // Ignore cleanup failures after process termination.
        }
      };

      const finalizeOutput = async () => {
        if (!outputPlan.requiresFinalize || outputPlan.tempOutputPath === null) {
          return;
        }

        const backupPath = `${outputPlan.finalOutputPath}.backup-${Date.now()}`;
        let backupCreated = false;

        try {
          await rename(outputPlan.finalOutputPath, backupPath);
          backupCreated = true;
          await rename(outputPlan.tempOutputPath, outputPlan.finalOutputPath);
          await rm(backupPath, { force: true });
        } catch (error) {
          if (backupCreated) {
            try {
              await rm(outputPlan.finalOutputPath, { force: true });
            } catch {
              // Ignore intermediate cleanup failures.
            }

            try {
              await rename(backupPath, outputPlan.finalOutputPath);
            } catch {
              // Ignore restore failures; caller receives finalize error.
            }
          }

          throw error;
        }
      };

      const emitDoneOnce = () => {
        if (terminalEvent !== 'none') {
          return;
        }

        terminalEvent = 'done';
        callbacks.onDone?.();
      };

      const emitErrorOnce = (errorMessage: string) => {
        if (terminalEvent !== 'none') {
          return;
        }

        terminalEvent = 'error';
        callbacks.onError?.(errorMessage);
      };

      const emitProgress = (payload: ProgressEventPayload, force: boolean) => {
        const nowMs = Date.now();
        if (!force) {
          if (!shouldEmitProgress(lastEmitAtMs, nowMs)) {
            return;
          }

          if (lastPercent !== null && payload.percent === lastPercent) {
            return;
          }
        }

        lastEmitAtMs = nowMs;
        lastPercent = payload.percent;
        callbacks.onProgress?.(payload);
      };

      const buildFinalProgressPayload = (): ProgressEventPayload | null => {
        const fallbackOutTimeMs = currentOutTimeMs ?? Math.max(0, Math.round(request.totalDurationSec * 1_000_000));
        const payload = buildProgressPayload(fallbackOutTimeMs, request.totalDurationSec, currentSpeed);

        if (payload === null) {
          return null;
        }

        return {
          ...payload,
          percent: 100,
          etaSec: 0,
        };
      };

      const processProgressLine = (line: string) => {
        if (line.length === 0) {
          return;
        }

        const parsed = parseProgressLine(line);

        if ('outTimeMs' in parsed) {
          currentOutTimeMs = parsed.outTimeMs ?? null;
        }

        if ('speed' in parsed) {
          currentSpeed = parsed.speed ?? null;
        }

        if (!('progress' in parsed) || parsed.progress === null) {
          return;
        }

        if (parsed.progress === 'continue') {
          if (currentOutTimeMs === null) {
            return;
          }

          const payload = buildProgressPayload(currentOutTimeMs, request.totalDurationSec, currentSpeed);
          if (payload === null) {
            return;
          }

          emitProgress(payload, false);
          return;
        }

        sawProgressEnd = true;
        const finalPayload = buildFinalProgressPayload();
        if (finalPayload !== null) {
          emitProgress(finalPayload, true);
        }
      };

      const flushLineBuffer = () => {
        const remaining = lineBuffer.trim();
        if (remaining.length > 0) {
          processProgressLine(remaining);
        }
        lineBuffer = '';
      };

      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        stderrTail = this.appendTail(stderrTail, chunk, 4096);
        lineBuffer += chunk;

        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() ?? '';

        for (const line of lines) {
          processProgressLine(line.trim());
        }
      });

      const clearActiveProcess = () => {
        if (this.activeProcess?.process === child) {
          this.activeProcess = null;
        }
      };

      child.once('error', (error) => {
        clearActiveProcess();
        flushLineBuffer();
        this.isCancelling = false;
        void cleanupTempOutput();
        const errorMessage = `ffmpeg spawn failed: ${error.message}`;
        emitErrorOnce(errorMessage);
        reject(new Error(errorMessage));
      });

      child.once('close', async (code, signal) => {
        clearActiveProcess();
        flushLineBuffer();

        if (this.isCancelling) {
          this.isCancelling = false;
          await cleanupTempOutput();
          if (terminalEvent === 'none') {
            terminalEvent = 'cancelled';
          }
          reject(new Error('Remux cancelled'));
          return;
        }

        this.isCancelling = false;

        if (code === 0) {
          try {
            await finalizeOutput();
          } catch (error) {
            await cleanupTempOutput();
            const errorMessage = `Failed to finalize output file: ${(error as Error).message}`;
            emitErrorOnce(errorMessage);
            reject(new Error(errorMessage));
            return;
          }

          if (!sawProgressEnd) {
            const finalPayload = buildFinalProgressPayload();
            if (finalPayload !== null) {
              emitProgress(finalPayload, true);
            }
          }

          emitDoneOnce();
          resolve();
          return;
        }

        const reason = signal ? `signal ${signal}` : `code ${code ?? -1}`;
        const detail = stderrTail.trim();
        const errorMessage = detail ? `ffmpeg exited with ${reason}: ${detail}` : `ffmpeg exited with ${reason}`;

        await cleanupTempOutput();
        emitErrorOnce(errorMessage);
        reject(new Error(errorMessage));
      });
    });
  }

  public cancelJob(jobId: string): void {
    if (this.activeProcess === null) {
      return;
    }

    if (this.activeProcess.jobId !== jobId) {
      return;
    }

    this.isCancelling = true;
    this.activeProcess.process.kill('SIGTERM');
  }

  public hasActiveJob(): boolean {
    return this.activeProcess !== null;
  }

  private resolveOutputPlan(inputPath: string, outputPath: string): OutputPlan {
    if (!this.isSamePath(inputPath, outputPath)) {
      return {
        ffmpegOutputPath: outputPath,
        finalOutputPath: outputPath,
        tempOutputPath: null,
        requiresFinalize: false,
      };
    }

    const parsed = path.parse(outputPath);
    const tempOutputPath = path.join(parsed.dir, `${parsed.name}.remux-temp-${Date.now()}${parsed.ext || '.mp4'}`);

    return {
      ffmpegOutputPath: tempOutputPath,
      finalOutputPath: outputPath,
      tempOutputPath,
      requiresFinalize: true,
    };
  }

  private isSamePath(leftPath: string, rightPath: string): boolean {
    const normalize = (value: string) => path.normalize(path.resolve(value));
    const left = normalize(leftPath);
    const right = normalize(rightPath);

    if (process.platform === 'win32') {
      return left.toLowerCase() === right.toLowerCase();
    }

    return left === right;
  }

  private resolveBundledBinaryPath(binaryName: 'ffmpeg' | 'ffprobe'): string {
    if (process.platform !== 'win32') {
      throw new Error(`Unsupported platform: ${process.platform}. Windows is required.`);
    }

    const executableName = `${binaryName}.exe`;
    const candidates = [
      path.join(process.resourcesPath, 'bin', 'win', executableName),
      path.join(process.cwd(), 'resources', 'bin', 'win', executableName),
      path.join(__dirname, '..', '..', 'resources', 'bin', 'win', executableName),
    ];

    const existingPath = candidates.find((candidate) => existsSync(candidate));
    return existingPath ?? candidates[0];
  }

  private spawnProcess(command: string, args: string[], options: SpawnOptions): ChildProcess {
    const spawnOptions: SpawnOptions = {
      shell: false,
      windowsHide: true,
      ...options,
    };

    return spawn(command, args, spawnOptions);
  }

  private appendTail(current: string, incoming: string, maxLength: number): string {
    const combined = `${current}${incoming}`;
    if (combined.length <= maxLength) {
      return combined;
    }

    return combined.slice(combined.length - maxLength);
  }
}
