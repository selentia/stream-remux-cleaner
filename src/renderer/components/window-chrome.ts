import { t } from '../i18n/index.js';
import type { RendererActions, RendererStore } from '../state/types';

function closeChromeMenusFromNode(node: Element): void {
  const root = node.closest('.window-chrome');
  if (!root) {
    return;
  }

  const openMenus = root.querySelectorAll<HTMLDetailsElement>('.chrome-menu[open]');
  for (const menu of openMenus) {
    menu.open = false;
  }
}

function createSettingsIcon(): string {
  return [
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
    '<path fill="currentColor" fill-rule="evenodd" d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.3-.71-2.8.79-2.09 2.09l.17.31c.446.82.023 1.84-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1c.895.264 1.318 1.285.872 2.105l-.17.31c-.71 1.3.79 2.8 2.09 2.09l.31-.17c.82-.446 1.84-.023 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.3.71 2.8-.79 2.09-2.09l-.17-.31a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.71-1.3-.79-2.8-2.09-2.09l-.31.17a1.464 1.464 0 0 1-2.105-.872l-.1-.34zM8 10.93a2.93 2.93 0 1 0 0-5.86 2.93 2.93 0 0 0 0 5.86z" clip-rule="evenodd"/>',
    '</svg>',
  ].join('');
}

function createWindowControlIcon(type: 'minimize' | 'maximize' | 'restore' | 'close'): string {
  if (type === 'minimize') {
    return [
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
      '<path d="M4 8.5h8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square"/>',
      '</svg>',
    ].join('');
  }

  if (type === 'maximize') {
    return [
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
      '<rect x="3.5" y="3.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.4"/>',
      '</svg>',
    ].join('');
  }

  if (type === 'restore') {
    return [
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
      '<rect x="5.2" y="3.5" width="7.3" height="7.3" fill="none" stroke="currentColor" stroke-width="1.3"/>',
      '<path d="M3.5 5.3V12.5H10.7" fill="none" stroke="currentColor" stroke-width="1.3"/>',
      '</svg>',
    ].join('');
  }

  return [
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">',
    '<path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square"/>',
    '</svg>',
  ].join('');
}

function createWindowBrand(): HTMLElement {
  const brand = document.createElement('div');
  brand.className = 'window-brand no-drag';

  const icon = document.createElement('img');
  icon.className = 'window-brand-icon';
  icon.src = './assets/icons/app-icon.svg';
  icon.alt = '';
  icon.draggable = false;

  const title = document.createElement('span');
  title.className = 'window-brand-title';
  title.textContent = 'Stream Remux Cleaner';

  brand.addEventListener('pointerdown', () => {
    closeChromeMenusFromNode(brand);
  });

  brand.appendChild(icon);
  brand.appendChild(title);
  return brand;
}

function createChromeMenuItem(label: string, onClick: () => void, selected = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chrome-menu-item no-drag';
  if (selected) {
    button.classList.add('selected');
  }
  button.textContent = label;
  button.addEventListener('click', () => {
    onClick();
    const parentMenu = button.closest('details');
    if (parentMenu instanceof HTMLDetailsElement) {
      parentMenu.open = false;
    }
  });
  return button;
}

function createWindowControlButton(
  icon: 'minimize' | 'maximize' | 'restore' | 'close',
  tooltip: string,
  className: string,
  onClick: () => void
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `chrome-control ${className} no-drag has-tooltip`;
  button.innerHTML = createWindowControlIcon(icon);
  button.dataset.tooltip = tooltip;
  button.ariaLabel = tooltip;
  button.addEventListener('click', onClick);
  return button;
}

function createSettingsMenu(store: RendererStore, actions: RendererActions): HTMLDetailsElement {
  const details = document.createElement('details');
  details.className = 'chrome-menu chrome-settings no-drag';

  const summary = document.createElement('summary');
  summary.className = 'chrome-settings-trigger no-drag has-tooltip';
  summary.innerHTML = createSettingsIcon();
  summary.dataset.tooltip = t('menuOptions');
  summary.ariaLabel = t('menuOptions');
  details.appendChild(summary);
  const optionsBody = document.createElement('div');
  optionsBody.className = 'chrome-menu-body chrome-menu-body--right';

  const languageGroup = document.createElement('div');
  languageGroup.className = 'chrome-menu-group';
  const languageLabel = document.createElement('div');
  languageLabel.className = 'chrome-menu-group-label';
  languageLabel.textContent = t('menuLanguage');
  languageGroup.appendChild(languageLabel);
  languageGroup.appendChild(createChromeMenuItem(t('korean'), () => actions.onSetLocale('ko'), store.locale === 'ko'));
  languageGroup.appendChild(createChromeMenuItem(t('english'), () => actions.onSetLocale('en'), store.locale === 'en'));

  const outputGroup = document.createElement('div');
  outputGroup.className = 'chrome-menu-group';
  const outputLabel = document.createElement('div');
  outputLabel.className = 'chrome-menu-group-label';
  outputLabel.textContent = t('menuOutputMode');
  outputGroup.appendChild(outputLabel);
  outputGroup.appendChild(
    createChromeMenuItem(t('outputModeFixed'), () => actions.onSetOutputMode('fixed'), store.outputMode === 'fixed')
  );
  outputGroup.appendChild(
    createChromeMenuItem(
      t('outputModeOverwrite'),
      () => actions.onSetOutputMode('overwrite'),
      store.outputMode === 'overwrite'
    )
  );

  optionsBody.appendChild(languageGroup);

  const languageDivider = document.createElement('div');
  languageDivider.className = 'chrome-menu-divider';
  optionsBody.appendChild(languageDivider);

  optionsBody.appendChild(outputGroup);

  const outputDivider = document.createElement('div');
  outputDivider.className = 'chrome-menu-divider';
  optionsBody.appendChild(outputDivider);

  const actionsGroup = document.createElement('div');
  actionsGroup.className = 'chrome-menu-group chrome-menu-group--actions';
  const actionsLabel = document.createElement('div');
  actionsLabel.className = 'chrome-menu-group-label';
  actionsLabel.textContent = t('menuHelp');
  actionsGroup.appendChild(actionsLabel);
  actionsGroup.appendChild(createChromeMenuItem(t('menuAbout'), actions.onOpenAbout));
  actionsGroup.appendChild(createChromeMenuItem(t('menuLicense'), actions.onOpenLicense));
  optionsBody.appendChild(actionsGroup);
  details.appendChild(optionsBody);

  return details;
}

export function renderWindowChrome(store: RendererStore, actions: RendererActions): HTMLElement {
  const chrome = document.createElement('header');
  chrome.className = 'window-chrome';
  if (store.windowState.isMaximized) {
    chrome.classList.add('window-chrome-maximized');
  }

  if (!store.windowState.isCustomChrome) {
    chrome.classList.add('hidden');
    return chrome;
  }

  const topRow = document.createElement('div');
  topRow.className = 'window-chrome-top';
  topRow.appendChild(createWindowBrand());

  const controlRight = document.createElement('div');
  controlRight.className = 'window-chrome-right';
  controlRight.appendChild(createSettingsMenu(store, actions));
  controlRight.appendChild(
    createWindowControlButton('minimize', t('windowMinimize'), 'control-minimize', actions.onWindowMinimize)
  );
  controlRight.appendChild(
    createWindowControlButton(
      store.windowState.isMaximized ? 'restore' : 'maximize',
      store.windowState.isMaximized ? t('windowRestore') : t('windowMaximize'),
      'control-maximize',
      actions.onWindowToggleMaximize
    )
  );
  controlRight.appendChild(
    createWindowControlButton('close', t('windowClose'), 'control-close', actions.onWindowClose)
  );
  topRow.appendChild(controlRight);
  chrome.appendChild(topRow);

  return chrome;
}
