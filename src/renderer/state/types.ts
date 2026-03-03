import type { MediaEventChannel } from './ipc.channels.js';

export type RendererJobState = 'IDLE' | 'ANALYZING' | 'READY' | 'PROCESSING' | 'DONE' | 'ERROR' | 'CANCELLED';

export interface RendererMediaInfo {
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

export interface AnalyzeDiagnostics {
  isTsContainer: boolean;
  isMasqueradeMp4: boolean;
  needsTimelineReset: boolean;
}

export interface AnalyzeSuccessResponse {
  success: true;
  jobId: string;
  mediaInfo: RendererMediaInfo;
  diagnostics: AnalyzeDiagnostics;
}

export interface FailureResponse {
  success: false;
  error: string;
  code?: string;
  duplicateJobId?: string;
}

export type AnalyzeResponse = AnalyzeSuccessResponse | FailureResponse;

export interface RemuxSuccessResponse {
  success: true;
  jobId: string;
}

export type RemuxResponse = RemuxSuccessResponse | FailureResponse;

export interface CancelResponse {
  success: boolean;
  error?: string;
}

export interface PickFilesSuccessResponse {
  success: true;
  filePaths: string[];
}

export type PickFilesResponse = PickFilesSuccessResponse | FailureResponse;

export type AppLocale = 'ko' | 'en';
export type OutputMode = 'fixed' | 'overwrite';
export type ToastType = 'info' | 'error';

export interface ToastState {
  visible: boolean;
  message: string;
  type: ToastType;
}

export interface WindowStatePayload {
  isMaximized: boolean;
  isCustomChrome: boolean;
  platform: string;
  appVersion: string;
}

export type WindowStateResult = ({ success: true } & WindowStatePayload) | FailureResponse;

export interface SettingsResult {
  success: boolean;
  settings?: {
    locale: AppLocale;
    outputMode: OutputMode;
  };
  error?: string;
}

export interface SettingsUpdatedEvent {
  settings: {
    locale: AppLocale;
    outputMode: OutputMode;
  };
}

export interface MediaStateEvent {
  jobId: string;
  state: RendererJobState;
}

export interface MediaProgressEvent {
  jobId: string;
  percent: number;
  currentTimeSec: number;
  totalDurationSec: number;
  speed: number | null;
  etaSec: number | null;
}

export interface MediaDoneEvent {
  jobId: string;
  outputPath: string;
  sizeBefore: number;
  sizeAfter: number;
  processingTimeMs: number;
}

export interface MediaErrorEvent {
  jobId: string;
  error: string;
}

export type QueueItemState = 'PENDING' | 'PROCESSING' | 'DONE' | 'ERROR' | 'CANCELLED';

export interface QueueItemEvent {
  jobId: string;
  inputPath: string;
  outputPath: string;
  thumbnailPath?: string | null;
  state: QueueItemState;
  error?: string;
}

export interface MediaQueueEvent {
  items: QueueItemEvent[];
  activeJobId: string | null;
}

export interface JobSnapshot {
  inputPath: string;
  outputPath: string;
  state: RendererJobState;
  mediaInfo: RendererMediaInfo | null;
  diagnostics: AnalyzeDiagnostics | null;
  progress: MediaProgressEvent | null;
  done: MediaDoneEvent | null;
  errorMessage: string | null;
}

export interface RendererStore {
  state: RendererJobState;
  jobId: string | null;
  inputPath: string | null;
  outputPath: string | null;
  mediaInfo: RendererMediaInfo | null;
  diagnostics: AnalyzeDiagnostics | null;
  progress: MediaProgressEvent | null;
  done: MediaDoneEvent | null;
  errorMessage: string | null;
  dragOver: boolean;
  queueItems: QueueItemEvent[];
  activeQueueJobId: string | null;
  jobs: Record<string, JobSnapshot>;
  locale: AppLocale;
  outputMode: OutputMode;
  draggingJobId: string | null;
  queueRunStartedAtMs: number | null;
  windowState: WindowStatePayload;
  toast: ToastState;
  rowHighlightJobId: string | null;
  aboutOpen: boolean;
}

export interface RendererActions {
  onPickFiles: () => void;
  onFilesDropped: (filePaths: string[]) => void;
  onStart: () => void;
  onCancel: () => void;
  onSelectJob: (jobId: string) => void;
  onRemoveJob: (jobId: string) => void;
  onOpenFolder: (jobId: string) => void;
  onReorderJob: (fromJobId: string, toJobId: string) => void;
  onSetLocale: (locale: AppLocale) => void;
  onSetOutputMode: (outputMode: OutputMode) => void;
  onOpenAbout: () => void;
  onCloseAbout: () => void;
  onOpenLicense: () => void;
  onWindowMinimize: () => void;
  onWindowToggleMaximize: () => void;
  onWindowClose: () => void;
  onDismissToast: () => void;
}

export interface MediaApi {
  analyze: (filePath: string) => Promise<AnalyzeResponse>;
  remux: (jobId: string, inputPath: string, outputPath: string) => Promise<RemuxResponse>;
  cancel: (jobId: string) => Promise<CancelResponse>;
  pickFiles: () => Promise<PickFilesResponse>;
  removeQueueItem: (jobId: string) => Promise<{ success: true } | FailureResponse>;
  reorderQueue: (fromJobId: string, toJobId: string) => Promise<{ success: true } | FailureResponse>;
  openFolder: (filePath: string) => Promise<{ success: true } | FailureResponse>;
  openLicenseWindow: () => Promise<{ success: true } | FailureResponse>;
  openExternal: (url: string) => Promise<{ success: true } | FailureResponse>;
  getWindowState: () => Promise<WindowStateResult>;
  minimizeWindow: () => Promise<{ success: true } | FailureResponse>;
  toggleMaximizeWindow: () => Promise<{ success: true } | FailureResponse>;
  closeWindow: () => Promise<{ success: true } | FailureResponse>;
  getSettings: () => Promise<SettingsResult>;
  setLocale: (locale: AppLocale) => Promise<SettingsResult>;
  setOutputMode: (outputMode: OutputMode) => Promise<SettingsResult>;
  getPathForFile: (file: File) => string;
  on: (channel: MediaEventChannel, listener: (payload: unknown) => void) => () => void;
}

declare global {
  interface Window {
    mediaApi: MediaApi;
  }
}
