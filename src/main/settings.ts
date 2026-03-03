import { app } from 'electron';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

export type AppLocale = 'ko' | 'en';
export type OutputMode = 'fixed' | 'overwrite';

export interface AppSettings {
  locale: AppLocale;
  outputMode: OutputMode;
}

const SETTINGS_FILE_NAME = 'settings.json';

function getDefaultLocale(): AppLocale {
  const locale = app.getLocale().toLowerCase();
  return locale.startsWith('ko') ? 'ko' : 'en';
}

function isLocale(value: unknown): value is AppLocale {
  return value === 'ko' || value === 'en';
}

function isOutputMode(value: unknown): value is OutputMode {
  return value === 'fixed' || value === 'overwrite';
}

export class SettingsStore {
  private loaded = false;
  private loadingPromise: Promise<void> | null = null;
  private settings: AppSettings = {
    locale: 'en',
    outputMode: 'fixed',
  };

  public async getSettings(): Promise<AppSettings> {
    await this.ensureLoaded();
    return { ...this.settings };
  }

  public async setLocale(locale: AppLocale): Promise<AppSettings> {
    await this.ensureLoaded();
    this.settings = { ...this.settings, locale };
    await this.save();
    return { ...this.settings };
  }

  public async setOutputMode(outputMode: OutputMode): Promise<AppSettings> {
    await this.ensureLoaded();
    this.settings = { ...this.settings, outputMode };
    await this.save();
    return { ...this.settings };
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) {
      return;
    }

    if (this.loadingPromise !== null) {
      await this.loadingPromise;
      return;
    }

    this.loadingPromise = this.loadSettingsFromDisk();
    try {
      await this.loadingPromise;
    } finally {
      this.loadingPromise = null;
    }
  }

  private async loadSettingsFromDisk(): Promise<void> {
    this.settings = { locale: getDefaultLocale(), outputMode: 'fixed' };

    try {
      const filePath = this.getSettingsPath();
      const raw = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      if (isLocale(parsed.locale)) {
        this.settings.locale = parsed.locale;
      }
      if (isOutputMode(parsed.outputMode)) {
        this.settings.outputMode = parsed.outputMode;
      }
      this.loaded = true;
      return;
    } catch {
      // Create a default settings file when it is missing or invalid.
    }

    await this.save();
    this.loaded = true;
  }

  private async save(): Promise<void> {
    const filePath = this.getSettingsPath();
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(this.settings, null, 2), 'utf8');
  }

  private getSettingsPath(): string {
    return path.join(app.getPath('userData'), SETTINGS_FILE_NAME);
  }
}

export const settingsStore = new SettingsStore();
