import {
  app,
  BrowserWindow,
  Menu,
  dialog,
  type MenuItemConstructorOptions,
} from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { applyLocaleSetting, applyOutputModeSetting, hasInProgressQueueWork, registerIpcHandlers } from '@main/ipc';
import { settingsStore, type AppLocale, type OutputMode } from '@main/settings';
import { IPC_CHANNELS } from '@app-types/ipc.channels';

const DEFAULT_WINDOW_WIDTH = 680;
const DEFAULT_WINDOW_HEIGHT = 920;
const MIN_WINDOW_WIDTH = 660;
const MIN_WINDOW_HEIGHT = 820;
const IS_CUSTOM_CHROME_PLATFORM = process.platform !== 'darwin';
const APP_ICON_RELATIVE_PATH = path.join('dist', 'renderer', 'assets', 'icons', 'app-icon.svg');
const WINDOWS_BUILD_ICON_RELATIVE_PATH = path.join('build', 'icon.ico');
let mainWindow: BrowserWindow | null = null;
let allowAppQuit = false;
let closeConfirmDialogOpen = false;

interface CloseConfirmLocaleText {
  title: string;
  message: string;
  detail: string;
  continueLabel: string;
  quitLabel: string;
}

async function loadRenderer(mainWindow: BrowserWindow): Promise<void> {
  const devRendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devRendererUrl) {
    await mainWindow.loadURL(devRendererUrl);
    return;
  }

  const rendererEntry = path.join(__dirname, '..', 'renderer', 'index.html');
  await mainWindow.loadFile(rendererEntry);
}

function resolveAppIconPath(): string | undefined {
  // On packaged Windows builds, let the executable's .ico resource control the app icon.
  if (process.platform === 'win32' && app.isPackaged) {
    return undefined;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          path.join(process.cwd(), WINDOWS_BUILD_ICON_RELATIVE_PATH),
          path.join(app.getAppPath(), WINDOWS_BUILD_ICON_RELATIVE_PATH),
          path.join(process.cwd(), APP_ICON_RELATIVE_PATH),
          path.join(process.cwd(), 'src', 'renderer', 'assets', 'icons', 'app-icon.svg'),
        ]
      : [
          path.join(app.getAppPath(), APP_ICON_RELATIVE_PATH),
          path.join(__dirname, '..', 'renderer', 'assets', 'icons', 'app-icon.svg'),
          path.join(process.cwd(), APP_ICON_RELATIVE_PATH),
          path.join(process.cwd(), 'src', 'renderer', 'assets', 'icons', 'app-icon.svg'),
        ];

  return candidates.find((candidate) => existsSync(candidate));
}

function restoreMainWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  mainWindow.focus();
}

function getCloseConfirmLocaleText(locale: AppLocale): CloseConfirmLocaleText {
  if (locale === 'ko') {
    return {
      title: '\uC791\uC5C5\uC774 \uC9C4\uD589 \uC911\uC785\uB2C8\uB2E4',
      message: '\uC9C0\uAE08 \uC885\uB8CC\uD558\uBA74 \uC9C4\uD589 \uC911\uC778 \uC791\uC5C5\uC774 \uC911\uB2E8\uB429\uB2C8\uB2E4.',
      detail: '\uC815\uB9D0 \uC885\uB8CC\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?',
      continueLabel: '\uACC4\uC18D \uC791\uC5C5',
      quitLabel: '\uC885\uB8CC',
    };
  }

  return {
    title: 'Processing in progress',
    message: 'Closing now will stop the active processing task.',
    detail: 'Do you want to quit anyway?',
    continueLabel: 'Keep processing',
    quitLabel: 'Quit',
  };
}

async function getCurrentLocale(): Promise<AppLocale> {
  try {
    const settings = await settingsStore.getSettings();
    return settings.locale;
  } catch {
    return 'en';
  }
}

async function confirmCloseWhileProcessing(parentWindow: BrowserWindow): Promise<boolean> {
  if (!hasInProgressQueueWork()) {
    return true;
  }

  try {
    const locale = await getCurrentLocale();
    const text = getCloseConfirmLocaleText(locale);
    const result = await dialog.showMessageBox(parentWindow, {
      type: 'warning',
      title: text.title,
      message: text.message,
      detail: text.detail,
      buttons: [text.continueLabel, text.quitLabel],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    return result.response === 1;
  } catch {
    return false;
  }
}

function buildMenuTemplate(locale: AppLocale, outputMode: OutputMode): MenuItemConstructorOptions[] {
  const isKo = locale === 'ko';
  const aboutLabel = isKo ? '정보' : 'About';
  const aboutTitle = isKo ? '프로그램 정보' : 'About';
  const aboutDetail = isKo
    ? `Stream Remux Cleaner\n버전 ${app.getVersion()}\n영상 파일을 편집/재생하기 좋은 상태로 정리해 주는 프로그램입니다.`
    : `Stream Remux Cleaner\nVersion ${app.getVersion()}\nThis program cleans video files so they are easier to edit and play.`;

  return [
    {
      label: isKo ? '옵션' : 'Options',
      submenu: [
        {
          label: isKo ? '언어' : 'Language',
          submenu: [
            {
              label: isKo ? '한국어' : 'Korean',
              type: 'radio',
              checked: locale === 'ko',
              click: () => {
                void setLocaleFromMenu('ko');
              },
            },
            {
              label: isKo ? '영어' : 'English',
              type: 'radio',
              checked: locale === 'en',
              click: () => {
                void setLocaleFromMenu('en');
              },
            },
          ],
        },
        {
          label: isKo ? '출력 파일 방식' : 'Output naming mode',
          submenu: [
            {
              label: isKo ? '*.fixed.mp4 생성' : 'Create *.fixed.mp4',
              type: 'radio',
              checked: outputMode === 'fixed',
              click: () => {
                void setOutputModeFromMenu('fixed');
              },
            },
            {
              label: isKo ? '원본 파일 덮어쓰기' : 'Overwrite original file',
              type: 'radio',
              checked: outputMode === 'overwrite',
              click: () => {
                void setOutputModeFromMenu('overwrite');
              },
            },
          ],
        },
      ],
    },
    {
      label: isKo ? '도움말' : 'Help',
      submenu: [
        {
          label: aboutLabel,
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: aboutTitle,
              message: 'Stream Remux Cleaner',
              detail: aboutDetail,
              buttons: ['OK'],
            });
          },
        },
      ],
    },
  ];
}

async function refreshApplicationMenu(): Promise<void> {
  if (IS_CUSTOM_CHROME_PLATFORM) {
    Menu.setApplicationMenu(null);
    return;
  }

  const settings = await settingsStore.getSettings();
  const menu = Menu.buildFromTemplate(buildMenuTemplate(settings.locale, settings.outputMode));
  Menu.setApplicationMenu(menu);
}

function emitWindowState(mainWindow: BrowserWindow): void {
  if (mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send(IPC_CHANNELS.WINDOW_STATE, {
    isMaximized: mainWindow.isMaximized(),
    isCustomChrome: IS_CUSTOM_CHROME_PLATFORM,
    platform: process.platform,
    appVersion: app.getVersion(),
  });
}

async function setLocaleFromMenu(locale: AppLocale): Promise<void> {
  try {
    await applyLocaleSetting(() => mainWindow, locale);
    await refreshApplicationMenu();
  } catch {
    // Ignore menu update failures to keep UI responsive.
  }
}

async function setOutputModeFromMenu(outputMode: OutputMode): Promise<void> {
  try {
    await applyOutputModeSetting(() => mainWindow, outputMode);
    await refreshApplicationMenu();
  } catch {
    // Ignore menu update failures to keep UI responsive.
  }
}

async function createMainWindow(): Promise<BrowserWindow> {
  const preloadPath = path.join(__dirname, 'preload.js');
  const iconPath = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    frame: !IS_CUSTOM_CHROME_PLATFORM,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const currentWindow = mainWindow;
  currentWindow.on('close', (event) => {
    if (allowAppQuit || !hasInProgressQueueWork()) {
      return;
    }

    event.preventDefault();
    if (closeConfirmDialogOpen) {
      return;
    }

    closeConfirmDialogOpen = true;
    void confirmCloseWhileProcessing(currentWindow)
      .then((shouldQuit) => {
        if (!shouldQuit) {
          return;
        }

        allowAppQuit = true;
        app.quit();
      })
      .finally(() => {
        closeConfirmDialogOpen = false;
      });
  });

  if (IS_CUSTOM_CHROME_PLATFORM) {
    currentWindow.setMenuBarVisibility(false);
    currentWindow.setAutoHideMenuBar(true);
    currentWindow.on('maximize', () => {
      emitWindowState(currentWindow);
    });
    currentWindow.on('unmaximize', () => {
      emitWindowState(currentWindow);
    });
    currentWindow.webContents.on('did-finish-load', () => {
      emitWindowState(currentWindow);
    });
  }

  currentWindow.on('closed', () => {
    mainWindow = null;
  });

  await loadRenderer(currentWindow);
  return currentWindow;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  allowAppQuit = true;
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!app.isReady()) {
      return;
    }

    if (mainWindow === null || mainWindow.isDestroyed()) {
      void createMainWindow()
        .catch(() => {
          // Ignore restore failures for second-instance handoff.
        });
      return;
    }

    restoreMainWindow();
  });

  app.whenReady().then(async () => {
    registerIpcHandlers(() => mainWindow);
    await refreshApplicationMenu();
    await createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 || mainWindow === null) {
        void createMainWindow();
        return;
      }

      restoreMainWindow();
    });
  });

  app.on('before-quit', () => {
    allowAppQuit = true;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
