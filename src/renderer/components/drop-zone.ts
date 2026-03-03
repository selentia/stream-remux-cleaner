import { t } from '../i18n/index.js';
import type { RendererActions, RendererStore } from '../state/types';

export function renderDropZone(store: RendererStore, actions: RendererActions): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'drop-strip';

  const disabled = false;
  if (disabled) {
    panel.classList.add('disabled');
  }
  if (store.dragOver && !disabled) {
    panel.classList.add('active');
  }

  const title = document.createElement('strong');
  title.className = 'drop-strip-title';
  const text = document.createElement('p');
  text.className = 'drop-strip-text';

  if (store.state === 'ANALYZING') {
    title.textContent = t('analyzing');
    text.textContent = t('analyzingHelp');
  } else if (store.state === 'PROCESSING') {
    title.textContent = t('processingInProgress');
    text.textContent = t('queueRunning');
  } else {
    title.textContent = t('dropTitle');
    text.textContent = t('supported');
  }

  panel.appendChild(title);
  panel.appendChild(text);

  panel.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (disabled) {
      return;
    }
    store.dragOver = true;
    panel.classList.add('active');
  });

  panel.addEventListener('dragleave', () => {
    store.dragOver = false;
    panel.classList.remove('active');
  });

  panel.addEventListener('drop', (event) => {
    event.preventDefault();
    store.dragOver = false;
    panel.classList.remove('active');

    if (disabled) {
      return;
    }

    const files = Array.from(event.dataTransfer?.files ?? []);
    const filePaths = files
      .map((file) => {
        const legacyPath = (file as File & { path?: string }).path;
        if (typeof legacyPath === 'string' && legacyPath.length > 0) {
          return legacyPath;
        }

        try {
          return window.mediaApi.getPathForFile(file);
        } catch {
          return '';
        }
      })
      .filter((value) => value.length > 0);

    actions.onFilesDropped(filePaths);
  });

  return panel;
}
