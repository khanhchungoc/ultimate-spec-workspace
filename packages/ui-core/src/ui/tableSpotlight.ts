import { iconSvg } from './icons.ts';

export interface TableSpotlightHandle {
  dialog: HTMLDialogElement;
  bodyEl: HTMLElement;
  toolbarHostEl: HTMLElement;
  setMeta: (metaText: string) => void;
  setEditing: (editing: boolean) => void;
  close: () => void;
  isOpen: () => boolean;
}

export interface TableSpotlightOptions {
  title: string;
  meta: string;
  /** Element to mount in, so the dialog picks up the app's theme and spacing (default: page body). */
  host?: HTMLElement;
  onBeforeClose?: (reason: 'close-btn' | 'cancel') => boolean | void;
  onAfterClose?: () => void;
}

/**
 * Opens a full-screen native modal `<dialog>` for viewing and editing a
 * Markdown table with maximum viewport space.
 */
export function openTableSpotlightDialog(
  doc: Document,
  opts: TableSpotlightOptions
): TableSpotlightHandle {
  const dialog = doc.createElement('dialog');
  dialog.className = 'sb-table-spotlight-dialog';
  dialog.setAttribute('aria-labelledby', 'sb-table-spotlight-title');
  dialog.setAttribute('closedby', 'closerequest');

  const shell = doc.createElement('div');
  shell.className = 'sb-table-spotlight-shell';

  const header = doc.createElement('header');
  header.className = 'sb-table-spotlight-header';

  const titleGroup = doc.createElement('div');
  titleGroup.className = 'sb-table-spotlight-heading';

  const titleEl = doc.createElement('h1');
  titleEl.id = 'sb-table-spotlight-title';
  titleEl.className = 'sb-table-spotlight-title';
  titleEl.textContent = opts.title;

  const metaEl = doc.createElement('span');
  metaEl.className = 'sb-table-spotlight-meta';
  metaEl.textContent = opts.meta;

  titleGroup.append(titleEl, metaEl);

  const toolbarHostEl = doc.createElement('div');
  toolbarHostEl.className = 'sb-table-spotlight-toolbar';
  toolbarHostEl.hidden = true;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sb-btn sb-btn-icon sb-table-spotlight-close';
  closeBtn.setAttribute('aria-label', 'Close table spotlight');
  closeBtn.title = 'Close (Esc)';
  closeBtn.innerHTML = iconSvg('close', 16);

  header.append(titleGroup, toolbarHostEl, closeBtn);

  const bodyEl = doc.createElement('div');
  bodyEl.className = 'sb-table-spotlight-body';

  shell.append(header, bodyEl);
  dialog.appendChild(shell);

  let closed = false;
  const finalizeClose = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) {
      dialog.close();
    }
    dialog.remove();
    opts.onAfterClose?.();
  };

  const requestClose = () => {
    if (closed) return;
    const cancel = opts.onBeforeClose?.('close-btn');
    if (cancel === false) return;
    finalizeClose();
  };

  closeBtn.addEventListener('click', requestClose);

  // Intercept native Esc (`cancel`) when an inner cell editor handles Esc first,
  // otherwise commit active edits and close cleanly.
  dialog.addEventListener('cancel', (event) => {
    const cancel = opts.onBeforeClose?.('cancel');
    if (cancel === false) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    finalizeClose();
  });

  dialog.addEventListener('close', () => {
    if (!closed) {
      finalizeClose();
    }
  });

  (opts.host ?? doc.body ?? doc.documentElement).appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  closeBtn.focus?.();

  return {
    dialog,
    bodyEl,
    toolbarHostEl,
    setMeta: (metaText: string) => {
      metaEl.textContent = metaText;
    },
    setEditing: (editing: boolean) => {
      toolbarHostEl.hidden = !editing;
      if (!editing) {
        toolbarHostEl.innerHTML = '';
      }
    },
    close: requestClose,
    isOpen: () => !closed && dialog.isConnected,
  };
}
