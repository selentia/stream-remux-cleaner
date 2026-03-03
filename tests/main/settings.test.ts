import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const settingsMocks = vi.hoisted(() => ({
  getLocale: vi.fn(),
  getPath: vi.fn(),
  mkdir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('electron', () => ({
  app: {
    getLocale: settingsMocks.getLocale,
    getPath: settingsMocks.getPath,
  },
}));

vi.mock('node:fs/promises', () => ({
  mkdir: settingsMocks.mkdir,
  readFile: settingsMocks.readFile,
  writeFile: settingsMocks.writeFile,
}));

describe('SettingsStore', () => {
  beforeEach(() => {
    vi.resetModules();
    settingsMocks.getLocale.mockReset();
    settingsMocks.getPath.mockReset();
    settingsMocks.mkdir.mockReset();
    settingsMocks.readFile.mockReset();
    settingsMocks.writeFile.mockReset();

    settingsMocks.getLocale.mockReturnValue('en-US');
    settingsMocks.getPath.mockReturnValue('C:\\appData');
    settingsMocks.mkdir.mockResolvedValue(undefined);
    settingsMocks.readFile.mockRejectedValue(new Error('ENOENT'));
    settingsMocks.writeFile.mockResolvedValue(undefined);
  });

  it('creates defaults from locale when file is missing', async () => {
    settingsMocks.getLocale.mockReturnValue('ko-KR');
    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    const settings = await store.getSettings();

    expect(settings).toEqual({ locale: 'ko', outputMode: 'fixed' });
    expect(settingsMocks.writeFile).toHaveBeenCalledTimes(1);
    const [settingsPath, writtenRaw] = settingsMocks.writeFile.mock.calls[0] as [string, string];
    expect(settingsPath).toBe(path.join('C:\\appData', 'settings.json'));
    expect(JSON.parse(writtenRaw)).toEqual({ locale: 'ko', outputMode: 'fixed' });
  });

  it('loads valid values from settings file', async () => {
    settingsMocks.readFile.mockResolvedValue('{ "locale": "en", "outputMode": "overwrite" }');
    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    const settings = await store.getSettings();

    expect(settings).toEqual({ locale: 'en', outputMode: 'overwrite' });
    expect(settingsMocks.writeFile).not.toHaveBeenCalled();
  });

  it('falls back for invalid fields while keeping valid defaults', async () => {
    settingsMocks.getLocale.mockReturnValue('ko');
    settingsMocks.readFile.mockResolvedValue('{ "locale": "invalid", "outputMode": "bad" }');
    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    const settings = await store.getSettings();

    expect(settings).toEqual({ locale: 'ko', outputMode: 'fixed' });
    expect(settingsMocks.writeFile).not.toHaveBeenCalled();
  });

  it('persists updates from setLocale and setOutputMode', async () => {
    settingsMocks.readFile.mockResolvedValue('{ "locale": "en", "outputMode": "fixed" }');
    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    await expect(store.setLocale('ko')).resolves.toEqual({ locale: 'ko', outputMode: 'fixed' });
    await expect(store.setOutputMode('overwrite')).resolves.toEqual({ locale: 'ko', outputMode: 'overwrite' });
    expect(settingsMocks.writeFile).toHaveBeenCalledTimes(2);
  });

  it('returns defensive copies from getSettings', async () => {
    settingsMocks.readFile.mockResolvedValue('{ "locale": "en", "outputMode": "fixed" }');
    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    const first = await store.getSettings();
    first.locale = 'ko';
    const second = await store.getSettings();

    expect(second.locale).toBe('en');
  });

  it('shares a single load when getSettings is called concurrently', async () => {
    let resolveRead: ((value: string) => void) | null = null;
    settingsMocks.readFile.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveRead = resolve;
        })
    );

    const { SettingsStore } = await import('../../src/main/settings');
    const store = new SettingsStore();

    const p1 = store.getSettings();
    const p2 = store.getSettings();

    expect(settingsMocks.readFile).toHaveBeenCalledTimes(1);
    resolveRead?.('{ "locale": "en", "outputMode": "fixed" }');

    const [s1, s2] = await Promise.all([p1, p2]);
    expect(s1).toEqual(s2);
  });
});
