import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';

// Keep this preload self-contained for sandboxed renderer mode.
const IPC_CHANNELS = {
  MEDIA_ANALYZE: 'media:analyze',
  MEDIA_REMUX: 'media:remux',
  MEDIA_CANCEL: 'media:cancel',
  MEDIA_PICK_FILES: 'media:pick-files',
  MEDIA_QUEUE_REMOVE: 'media:queue:remove',
  MEDIA_QUEUE_REORDER: 'media:queue:reorder',
  MEDIA_OPEN_FOLDER: 'media:open-folder',
  APP_OPEN_LICENSE_WINDOW: 'app:open-license-window',
  APP_OPEN_EXTERNAL: 'app:open-external',
  WINDOW_GET_STATE: 'window:get-state',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggle-maximize',
  WINDOW_CLOSE: 'window:close',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET_LOCALE: 'settings:set-locale',
  SETTINGS_SET_OUTPUT_MODE: 'settings:set-output-mode',
  MEDIA_STATE: 'media:state',
  MEDIA_PROGRESS: 'media:progress',
  MEDIA_DONE: 'media:done',
  MEDIA_ERROR: 'media:error',
  MEDIA_QUEUE: 'media:queue',
  SETTINGS_UPDATED: 'settings:updated',
  WINDOW_STATE: 'window:state',
} as const;

const _IPC_EVENT_CHANNELS = [
  IPC_CHANNELS.MEDIA_STATE,
  IPC_CHANNELS.MEDIA_PROGRESS,
  IPC_CHANNELS.MEDIA_DONE,
  IPC_CHANNELS.MEDIA_ERROR,
  IPC_CHANNELS.MEDIA_QUEUE,
  IPC_CHANNELS.SETTINGS_UPDATED,
  IPC_CHANNELS.WINDOW_STATE,
] as const;

type MediaEventChannel = (typeof _IPC_EVENT_CHANNELS)[number];

const mediaApi = {
  analyze(filePath: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_ANALYZE, { filePath });
  },
  remux(jobId: string, inputPath: string, outputPath: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_REMUX, {
      jobId,
      inputPath,
      outputPath,
    });
  },
  cancel(jobId: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CANCEL, { jobId });
  },
  pickFiles() {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_PICK_FILES);
  },
  removeQueueItem(jobId: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_QUEUE_REMOVE, { jobId });
  },
  reorderQueue(fromJobId: string, toJobId: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_QUEUE_REORDER, { fromJobId, toJobId });
  },
  openFolder(filePath: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.MEDIA_OPEN_FOLDER, { filePath });
  },
  openLicenseWindow() {
    return ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_LICENSE_WINDOW);
  },
  openExternal(url: string) {
    return ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, { url });
  },
  getWindowState() {
    return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_STATE);
  },
  minimizeWindow() {
    return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE);
  },
  toggleMaximizeWindow() {
    return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE);
  },
  closeWindow() {
    return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE);
  },
  getSettings() {
    return ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET);
  },
  setLocale(locale: 'ko' | 'en') {
    return ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_LOCALE, { locale });
  },
  setOutputMode(outputMode: 'fixed' | 'overwrite') {
    return ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_OUTPUT_MODE, { outputMode });
  },
  getPathForFile(file: File) {
    return webUtils.getPathForFile(file);
  },
  on(channel: MediaEventChannel, listener: (payload: unknown) => void) {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => {
      listener(payload);
    };

    ipcRenderer.on(channel, wrapped);
    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('mediaApi', mediaApi);

declare global {
  interface Window {
    mediaApi: typeof mediaApi;
  }
}
