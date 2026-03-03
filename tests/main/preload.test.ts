import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../src/types/ipc.channels';

const electronMocks = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
  getPathForFile: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: electronMocks.exposeInMainWorld,
  },
  ipcRenderer: {
    invoke: electronMocks.invoke,
    on: electronMocks.on,
    removeListener: electronMocks.removeListener,
  },
  webUtils: {
    getPathForFile: electronMocks.getPathForFile,
  },
}));

type ExposedMediaApi = {
  analyze: (filePath: string) => Promise<unknown>;
  remux: (jobId: string, inputPath: string, outputPath: string) => Promise<unknown>;
  cancel: (jobId: string) => Promise<unknown>;
  pickFiles: () => Promise<unknown>;
  removeQueueItem: (jobId: string) => Promise<unknown>;
  reorderQueue: (fromJobId: string, toJobId: string) => Promise<unknown>;
  openFolder: (filePath: string) => Promise<unknown>;
  openLicenseWindow: () => Promise<unknown>;
  openExternal: (url: string) => Promise<unknown>;
  getWindowState: () => Promise<unknown>;
  minimizeWindow: () => Promise<unknown>;
  toggleMaximizeWindow: () => Promise<unknown>;
  closeWindow: () => Promise<unknown>;
  getSettings: () => Promise<unknown>;
  setLocale: (locale: 'ko' | 'en') => Promise<unknown>;
  setOutputMode: (outputMode: 'fixed' | 'overwrite') => Promise<unknown>;
  getPathForFile: (file: File) => string;
  on: (channel: string, listener: (payload: unknown) => void) => () => void;
};

async function loadExposedApi(): Promise<ExposedMediaApi> {
  await import('../../src/main/preload');
  const [, api] = electronMocks.exposeInMainWorld.mock.calls[0];
  return api as ExposedMediaApi;
}

describe('preload mediaApi bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    electronMocks.exposeInMainWorld.mockReset();
    electronMocks.invoke.mockReset();
    electronMocks.on.mockReset();
    electronMocks.removeListener.mockReset();
    electronMocks.getPathForFile.mockReset();
  });

  it('exposes mediaApi on window', async () => {
    await loadExposedApi();
    expect(electronMocks.exposeInMainWorld).toHaveBeenCalledWith('mediaApi', expect.any(Object));
  });

  it('invokes analyze/remux/cancel through ipcRenderer.invoke', async () => {
    const api = await loadExposedApi();

    await api.analyze('C:\\input.mp4');
    await api.remux('job-1', 'C:\\input.mp4', 'C:\\output.mp4');
    await api.cancel('job-1');

    expect(electronMocks.invoke).toHaveBeenNthCalledWith(1, IPC_CHANNELS.MEDIA_ANALYZE, { filePath: 'C:\\input.mp4' });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(2, IPC_CHANNELS.MEDIA_REMUX, {
      jobId: 'job-1',
      inputPath: 'C:\\input.mp4',
      outputPath: 'C:\\output.mp4',
    });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(3, IPC_CHANNELS.MEDIA_CANCEL, { jobId: 'job-1' });
  });

  it('invokes all remaining command methods through ipcRenderer.invoke', async () => {
    const api = await loadExposedApi();

    await api.pickFiles();
    await api.removeQueueItem('job-2');
    await api.reorderQueue('job-1', 'job-3');
    await api.openFolder('C:\\out.mp4');
    await api.openLicenseWindow();
    await api.openExternal('https://example.com');
    await api.getWindowState();
    await api.minimizeWindow();
    await api.toggleMaximizeWindow();
    await api.closeWindow();
    await api.getSettings();
    await api.setLocale('ko');
    await api.setOutputMode('overwrite');

    expect(electronMocks.invoke).toHaveBeenNthCalledWith(1, IPC_CHANNELS.MEDIA_PICK_FILES);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(2, IPC_CHANNELS.MEDIA_QUEUE_REMOVE, { jobId: 'job-2' });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(3, IPC_CHANNELS.MEDIA_QUEUE_REORDER, {
      fromJobId: 'job-1',
      toJobId: 'job-3',
    });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(4, IPC_CHANNELS.MEDIA_OPEN_FOLDER, { filePath: 'C:\\out.mp4' });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(5, IPC_CHANNELS.APP_OPEN_LICENSE_WINDOW);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(6, IPC_CHANNELS.APP_OPEN_EXTERNAL, {
      url: 'https://example.com',
    });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(7, IPC_CHANNELS.WINDOW_GET_STATE);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(8, IPC_CHANNELS.WINDOW_MINIMIZE);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(9, IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(10, IPC_CHANNELS.WINDOW_CLOSE);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(11, IPC_CHANNELS.SETTINGS_GET);
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(12, IPC_CHANNELS.SETTINGS_SET_LOCALE, { locale: 'ko' });
    expect(electronMocks.invoke).toHaveBeenNthCalledWith(13, IPC_CHANNELS.SETTINGS_SET_OUTPUT_MODE, {
      outputMode: 'overwrite',
    });
  });

  it('subscribes and unsubscribes ipc listeners', async () => {
    const api = await loadExposedApi();
    const listener = vi.fn();

    const unsubscribe = api.on(IPC_CHANNELS.MEDIA_STATE, listener);

    expect(electronMocks.on).toHaveBeenCalledTimes(1);
    const [channel, wrapped] = electronMocks.on.mock.calls[0] as [string, (event: unknown, payload: unknown) => void];
    expect(channel).toBe(IPC_CHANNELS.MEDIA_STATE);

    wrapped({}, { jobId: 'job-1', state: 'READY' });
    expect(listener).toHaveBeenCalledWith({ jobId: 'job-1', state: 'READY' });

    unsubscribe();
    expect(electronMocks.removeListener).toHaveBeenCalledWith(IPC_CHANNELS.MEDIA_STATE, wrapped);
  });

  it('resolves dropped file path through webUtils', async () => {
    const api = await loadExposedApi();
    const file = { name: 'sample.mp4' } as unknown as File;

    electronMocks.getPathForFile.mockReturnValue('C:\\sample.mp4');

    const resolved = api.getPathForFile(file);
    expect(resolved).toBe('C:\\sample.mp4');
    expect(electronMocks.getPathForFile).toHaveBeenCalledWith(file);
  });
});
