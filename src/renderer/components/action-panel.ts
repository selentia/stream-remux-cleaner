import { t } from '../i18n/index.js';
import type { RendererActions, RendererStore } from '../state/types';

function getToolbarButtonIcon(iconType: 'add' | 'start' | 'cancel'): string {
  if (iconType === 'add') {
    return [
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
      '<path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h4.3l1.9 2.2H18.5A2.5 2.5 0 0 1 21 7.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
      '</svg>',
    ].join('');
  }

  if (iconType === 'start') {
    return [
      '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">',
      '<path d="M4.5 3.5v13l11-6.5z"/>',
      '</svg>',
    ].join('');
  }

  return [
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">',
    '<path d="M4.5 4.5h11v11h-11z"/>',
    '</svg>',
  ].join('');
}

function createActionButton(
  label: string,
  tooltip: string,
  className: string,
  iconType: 'add' | 'start' | 'cancel',
  onClick: () => void,
  disabled = false
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `btn ${className} has-tooltip`;
  button.disabled = disabled;
  button.dataset.tooltip = tooltip;
  button.ariaLabel = tooltip;
  button.innerHTML = `<span class="btn-icon">${getToolbarButtonIcon(iconType)}</span><span>${label}</span>`;
  button.addEventListener('click', onClick);
  return button;
}

export function renderActionPanel(store: RendererStore, actions: RendererActions): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'toolbar';

  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'toolbar-actions';

  actionsWrap.appendChild(
    createActionButton(t('addFiles'), t('addFilesTooltip'), 'primary', 'add', actions.onPickFiles)
  );

  const hasStartableItem = store.queueItems.some((item) => {
    if (item.state !== 'PENDING') {
      return false;
    }

    const snapshot = store.jobs[item.jobId];
    return snapshot?.mediaInfo !== null && snapshot?.mediaInfo !== undefined;
  });

  actionsWrap.appendChild(
    store.activeQueueJobId !== null
      ? createActionButton(t('cancel'), t('cancelTooltip'), 'danger', 'cancel', actions.onCancel)
      : createActionButton(
          t('startQueue'),
          t('startQueueTooltip'),
          'ghost',
          'start',
          actions.onStart,
          !hasStartableItem
        )
  );

  panel.appendChild(actionsWrap);
  return panel;
}
