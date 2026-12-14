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

const SPOTLIGHT_INTERACTIVE_SELECTOR = [
  '.spec-table-wrap',
  '.sb-edit-table-wrap',
  '.sb-table-spotlight-close',
  '.sb-table-spotlight-toolbar',
  '.sb-row-handle-btn',
  '.sb-col-handle-btn',
  '.sb-table-insert-marker',
  '.sb-table-ctx-menu',
  '.sb-link-popover',
  '.sb-actionbar',
  '.sb-actionbar-popover',
  '.sb-lightbox-backdrop',
  '.sb-link-modal-backdrop',
].join(', ');

function isInsideSpotlightContent(target: EventTarget | null): boolean {
  const el =
    target && typeof (target as Node).nodeType === 'number'
      ? (target as Node).nodeType === 1
        ? (target as Element)
        : (target as Node).parentElement
      : null;
  if (!el || typeof el.closest !== 'function') return false;
  return Boolean(el.closest(SPOTLIGHT_INTERACTIVE_SELECTOR));
}

/**
 * Opens a frameless full-width native modal `<dialog>` for viewing and editing a
 * Markdown table with a floating close button outside the table and light-dismiss.
 */
export function openTableSpotlightDialog(
  doc: Document,
  opts: TableSpotlightOptions
): TableSpotlightHandle {
  const dialog = doc.createElement('dialog');
  dialog.className = 'sb-table-spotlight-dialog';
  dialog.setAttribute('aria-labelledby', 'sb-table-spotlight-title');
  dialog.setAttribute('closedby', 'any');

  const shell = doc.createElement('div');
  shell.className = 'sb-table-spotlight-shell';

  // Keep title and dimensions available to assistive technologies without rendering a visible container header.
  const titleEl = doc.createElement('h1');
  titleEl.id = 'sb-table-spotlight-title';
  titleEl.className = 'sb-sr-only';
  titleEl.textContent = opts.title;

  const metaEl = doc.createElement('span');
  metaEl.className = 'sb-sr-only';
  metaEl.textContent = opts.meta;

  const actionsBar = doc.createElement('div');
  actionsBar.className = 'sb-table-spotlight-actions';

  const toolbarHostEl = doc.createElement('div');
  toolbarHostEl.className = 'sb-table-spotlight-toolbar';
  toolbarHostEl.hidden = true;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sb-btn sb-btn-icon sb-table-spotlight-close';
  closeBtn.setAttribute('aria-label', 'Close table spotlight');
  closeBtn.title = 'Close (Esc)';
  closeBtn.innerHTML = iconSvg('close', 16);

  actionsBar.append(toolbarHostEl, closeBtn);

  const bodyEl = doc.createElement('div');
  bodyEl.className = 'sb-table-spotlight-body';

  shell.append(titleEl, metaEl, actionsBar, bodyEl);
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

  // Track where pointer presses begin so dragging a text selection or column resize
  // from inside the table and releasing outside never closes spotlight.
  let pointerDownInsideContent = false;
  const recordPointerDown = (event: Event) => {
    pointerDownInsideContent = isInsideSpotlightContent(event.target);
  };
  dialog.addEventListener('pointerdown', recordPointerDown);
  dialog.addEventListener('mousedown', recordPointerDown);

  // Light-dismiss fallback (Safari / browsers without `closedby="any"`) and clicks
  // on transparent areas outside the table inside the frameless dialog.
  dialog.addEventListener('click', (event) => {
    const startedInside = pointerDownInsideContent;
    pointerDownInsideContent = false;
    if (startedInside) return;
    if (event.target === dialog || !isInsideSpotlightContent(event.target)) {
      requestClose();
    }
  });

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
