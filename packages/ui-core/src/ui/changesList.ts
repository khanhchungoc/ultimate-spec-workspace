import type { FileChangeSummary } from '../diff/changeSummary.ts';
import type { ChangesListItem } from './changesTracker.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { iconSvg } from './icons.ts';

export interface ChangesListState {
  items: ChangesListItem[];
  /** The file shown in this tab ('' when none). */
  activePath: string;
}

export interface ChangesListCallbacks {
  onOpenFile(path: string): void;
  onAcceptFile(path: string): void;
  onRejectFile(path: string): void;
  onAcceptAll(): void;
  onRejectAll(): void;
  onPrevFile(): void;
  onNextFile(): void;
}

export interface ChangesListController {
  /** Root element (label + panel); the app appends it to its root. */
  el: HTMLElement;
  render(state: ChangesListState): void;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  /** Shift right by this many px (file drawer open); 0 = default bottom-left spot. */
  setLeftOffset(px: number): void;
  /** Temporarily hide while another bottom-left bar (e.g. Version History compare) owns the corner. */
  setSuspended(suspended: boolean): void;
  /** Small toast inside the root with an Undo button; disappears after ms (default 5000). */
  showUndo(message: string, onUndo: () => void, ms?: number): void;
  destroy(): void;
}

const STILL_CHANGING = 'Still being changed';

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Label text: '' when none; "N files changing" while any file is still being written. */
export function changesLabelText(items: ChangesListItem[]): string {
  if (items.length === 0) return '';
  const changing = items.some((i) => i.changing);
  return `${plural(items.length, 'file', 'files')} ${changing ? 'changing' : 'changed'}`;
}

/** Right-hand badge: a count pill for changed files, a word for new / deleted files. */
export function fileBadgeHtml(s: FileChangeSummary): string {
  if (s.status === 'added') return `<span class="sb-changes-counts">New file</span>`;
  if (s.status === 'deleted') return `<span class="sb-changes-counts">Deleted</span>`;
  const label = plural(s.changeCount, 'change', 'changes');
  return `<span class="sb-changes-count" title="${label}" aria-label="${label}">${s.changeCount}</span>`;
}

function acceptTitle(s: FileChangeSummary): string {
  return s.status === 'deleted' ? 'Forget deleted file' : 'Accept file';
}

function rejectTitle(s: FileChangeSummary): string {
  if (s.status === 'added') return 'Delete file';
  if (s.status === 'deleted') return 'Restore file';
  return 'Reject file';
}

/** Split a path into file name and containing folder ('' at root). Separators are kept as written. */
export function splitPath(path: string): { name: string; folder: string } {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return i < 0 ? { name: path, folder: '' } : { name: path.slice(i + 1), folder: path.slice(0, i) };
}

function btn(
  act: string,
  label: string,
  icon: 'check' | 'close',
  attrs: string,
  title: string,
  disabled = false
): string {
  return (
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-icon-btn sb-changes-${act}" ` +
    `data-act="${act}" ${attrs} title="${escapeHtml(title)}" aria-label="${escapeHtml(label)}"` +
    `${disabled ? ' disabled' : ''}>${iconSvg(icon, 14)}</button>`
  );
}

function fileRowHtml(item: ChangesListItem, active: boolean): string {
  const s = item.summary;
  const p = escapeHtml(s.path);
  const pathAttr = `data-path="${p}"`;
  const lock = item.changing ? STILL_CHANGING : undefined;
  const { name, folder } = splitPath(s.path);
  const folderHtml = folder
    ? `<span class="sb-changes-folder sb-truncate" title="${escapeHtml(folder)}"><bdi>${escapeHtml(folder)}</bdi></span>`
    : '';
  return (
    `<li class="sb-changes-file${active ? ' is-active' : ''}${item.changing ? ' is-changing' : ''}">` +
    `<div class="sb-changes-file-row">` +
    `<div class="sb-changes-path-wrap">` +
    `<button type="button" class="sb-changes-path sb-truncate" data-act="open-file" ${pathAttr} title="${p}" aria-label="Open ${p}">${escapeHtml(name)}</button>` +
    folderHtml +
    `</div>` +
    (item.changing ? `<span class="sb-changes-updating">Updating…</span>` : '') +
    fileBadgeHtml(s) +
    `<span class="sb-changes-actions">` +
    btn('accept-file', `${acceptTitle(s)}: ${s.path}`, 'check', pathAttr, acceptTitle(s)) +
    btn('reject-file', `${rejectTitle(s)}: ${s.path}`, 'close', pathAttr, lock ?? rejectTitle(s), !!lock) +
    `</span></div></li>`
  );
}

/** Panel body HTML (header, Prev/Next row, file rows). All text is escaped. */
export function renderChangesPanelHtml(state: ChangesListState): string {
  const { items, activePath } = state;
  const n = items.length;
  const idx = items.findIndex((i) => i.summary.path === activePath);
  const position = `${idx >= 0 ? idx + 1 : '–'} / ${n}`;
  const header =
    `<div class="sb-changes-header"><span class="sb-changes-title" id="sb-changes-title">Changes <span class="sb-changes-count">${plural(n, 'file', 'files')}</span></span>` +
    `<span class="sb-changes-spacer"></span>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact" data-act="prev-file" title="Previous file (Alt+[)" aria-label="Previous file">${iconSvg('arrow-left', 14)}</button>` +
    `<span class="sb-changes-position" aria-live="polite">${position}</span>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact" data-act="next-file" title="Next file (Alt+])" aria-label="Next file">${iconSvg('arrow-right', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-hide" data-act="close" title="Minimise (Alt+Shift+C)" aria-label="Minimise changes list">${iconSvg('chevron-down', 14)}</button>` +
    `</div>`;
  const footer =
    `<div class="sb-changes-footer">` +
    `<button type="button" class="sb-changes-link" data-act="reject-all">Reject all</button>` +
    `<button type="button" class="sb-changes-link is-primary" data-act="accept-all">Accept all</button>` +
    `</div>`;
  const rows = items.map((i) => fileRowHtml(i, i.summary.path === activePath)).join('');
  return `${header}<ul class="sb-changes-body">${rows}</ul>${footer}`;
}

export function createChangesList(doc: Document, cb: ChangesListCallbacks): ChangesListController {
  const root = doc.createElement('div');
  root.className = 'sb-changes';
  root.hidden = true;

  const label = doc.createElement('div');
  label.className = 'sb-changes-label sb-changes-bar';
  label.setAttribute('role', 'region');
  label.setAttribute('aria-label', 'Changes bar');
  label.innerHTML =
    `<span class="sb-changes-dot" aria-hidden="true"></span>` +
    `<button type="button" class="sb-changes-bar-title" data-act="open" aria-expanded="false" aria-controls="sb-changes-panel" title="Expand changes list"><span class="sb-changes-label-text"></span></button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact" data-act="prev-file" title="Previous file (Alt+[)" aria-label="Previous file">${iconSvg('arrow-left', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-changes-position-btn" data-act="open" title="Show changes list" aria-label="Show changes list"></button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact" data-act="next-file" title="Next file (Alt+])" aria-label="Next file">${iconSvg('arrow-right', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-accept-file" data-act="accept-active" title="Accept changes" aria-label="Accept changes">${iconSvg('check', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-reject-file" data-act="reject-active" title="Reject changes" aria-label="Reject changes">${iconSvg('close', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-expand" data-act="open" title="Expand changes list" aria-label="Expand changes list">${iconSvg('chevron-up', 14)}</button>`;
  const labelText = label.querySelector('.sb-changes-label-text') as HTMLElement;
  const labelPos = label.querySelector('.sb-changes-position-btn') as HTMLElement | null;
  const labelToggle = label.querySelector('.sb-changes-bar-title') as HTMLElement | null;
  const labelAccept = label.querySelector('.sb-changes-accept-file') as HTMLButtonElement | null;
  const labelReject = label.querySelector('.sb-changes-reject-file') as HTMLButtonElement | null;

  const panel = doc.createElement('div');
  panel.className = 'sb-changes-panel';
  panel.id = 'sb-changes-panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', 'sb-changes-title');
  panel.hidden = true;

  const toast = doc.createElement('div');
  toast.className = 'sb-changes-toast';
  toast.setAttribute('role', 'status');
  toast.hidden = true;

  root.append(panel, toast, label);

  let state: ChangesListState = { items: [], activePath: '' };
  let panelOpen = false;
  let autoOpened = false;
  let suspended = false;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  function bodyEl(): HTMLElement | null {
    return panel.querySelector('.sb-changes-body');
  }

  function focusKey(): { act: string; path: string; id: string } | null {
    const a = doc.activeElement as HTMLElement | null;
    if (!a || !panel.contains(a) || !a.dataset?.act) return null;
    return { act: a.dataset.act, path: a.dataset.path ?? '', id: a.dataset.id ?? '' };
  }

  function restoreFocus(k: { act: string; path: string; id: string }): void {
    const all = Array.from(panel.querySelectorAll<HTMLElement>('[data-act]'));
    const hit = all.find(
      (e) => e.dataset.act === k.act && (e.dataset.path ?? '') === k.path && (e.dataset.id ?? '') === k.id
    );
    if (hit && !(hit as HTMLButtonElement).disabled) hit.focus();
  }

  function refreshPanel(): void {
    if (!panelOpen) return;
    const scroll = bodyEl()?.scrollTop ?? 0;
    const key = focusKey();
    panel.innerHTML = renderChangesPanelHtml(state);
    const body = bodyEl();
    if (body) body.scrollTop = scroll;
    if (key) restoreFocus(key);
  }

  function applyOpen(next: boolean): void {
    const want = next && state.items.length > 0;
    if (want === panelOpen) return;
    const fromLabel = Boolean(doc.activeElement && label.contains(doc.activeElement));
    panelOpen = want;
    panel.hidden = !want;
    // The panel header already says how many files changed: the bar only shows while minimised.
    label.hidden = want || state.items.length === 0;
    labelToggle?.setAttribute('aria-expanded', String(want));
    if (want) {
      refreshPanel();
      // The bar just disappeared: keep keyboard focus inside the list.
      if (fromLabel) panel.querySelector<HTMLElement>('.sb-changes-hide')?.focus();
    }
    else panel.innerHTML = '';
  }

  function render(next: ChangesListState): void {
    state = next;
    const none = next.items.length === 0;
    root.hidden = suspended || (none && toast.hidden);
    let didOpen = false;
    if (none) {
      autoOpened = false;
      applyOpen(false);
    } else if (!autoOpened) {
      // Slide into full view when changes first appear; stay minimised once the user dismisses it.
      autoOpened = true;
      applyOpen(true);
      didOpen = true;
    }
    label.hidden = none || panelOpen;
    labelText.textContent = changesLabelText(next.items);
    if (labelPos) {
      const idx = next.items.findIndex((i) => i.summary.path === next.activePath);
      labelPos.textContent = `${idx >= 0 ? idx + 1 : '–'} / ${next.items.length}`;
    }
    const activeItem = next.items.find((i) => i.summary.path === next.activePath);
    if (labelAccept) {
      labelAccept.disabled = !activeItem;
      const t = activeItem ? acceptTitle(activeItem.summary) : 'Open a changed file to accept';
      labelAccept.title = t;
      labelAccept.setAttribute('aria-label', t);
    }
    if (labelReject) {
      labelReject.disabled = !activeItem || activeItem.changing;
      const t = !activeItem
        ? 'Open a changed file to reject'
        : activeItem.changing
          ? 'Still being changed'
          : rejectTitle(activeItem.summary);
      labelReject.title = t;
      labelReject.setAttribute('aria-label', t);
    }
    label.classList.toggle('is-changing', next.items.some((i) => i.changing));
    if (!didOpen) refreshPanel();
  }

  panel.addEventListener('click', (e) => {
    const rawTarget = e.target as HTMLElement | null;
    const target = rawTarget?.closest?.('[data-act]') as HTMLElement | null;
    if (!target || !panel.contains(target)) {
      if (rawTarget?.closest?.('.sb-changes-header')) {
        applyOpen(false);
        labelToggle?.focus();
      }
      return;
    }
    if ((target as HTMLButtonElement).disabled) return;
    const act = target.dataset.act;
    const path = target.dataset.path ?? '';
    switch (act) {
      case 'close':
        applyOpen(false);
        labelToggle?.focus();
        break;
      case 'accept-all': cb.onAcceptAll(); break;
      case 'reject-all': cb.onRejectAll(); break;
      case 'prev-file': cb.onPrevFile(); break;
      case 'next-file': cb.onNextFile(); break;
      case 'open-file': cb.onOpenFile(path); break;
      case 'accept-file': cb.onAcceptFile(path); break;
      case 'reject-file': cb.onRejectFile(path); break;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      applyOpen(false);
      labelToggle?.focus();
    }
  });

  label.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest?.('[data-act]') as HTMLElement | null;
    if (target && (target as HTMLButtonElement).disabled) return;
    const act = target?.getAttribute('data-act');
    if (act === 'prev-file') cb.onPrevFile();
    else if (act === 'next-file') cb.onNextFile();
    else if (act === 'accept-active') {
      if (state.items.some((i) => i.summary.path === state.activePath)) cb.onAcceptFile(state.activePath);
    } else if (act === 'reject-active') {
      const item = state.items.find((i) => i.summary.path === state.activePath);
      if (item && !item.changing) cb.onRejectFile(state.activePath);
    } else applyOpen(!panelOpen);
  });

  function hideToast(): void {
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    toastTimer = undefined;
    toast.hidden = true;
    toast.innerHTML = '';
    root.hidden = suspended || state.items.length === 0;
  }

  return {
    el: root,
    render,
    open: () => applyOpen(true),
    close: () => applyOpen(false),
    toggle: () => applyOpen(!panelOpen),
    isOpen: () => panelOpen,
    setLeftOffset(px: number) {
      const v = Number.isFinite(px) && px > 0 ? Math.round(px) : 0;
      root.style.setProperty('--sb-changes-left-offset', `${v}px`);
    },
    setSuspended(next: boolean) {
      if (suspended === next) return;
      suspended = next;
      root.hidden = suspended || (state.items.length === 0 && toast.hidden);
    },
    showUndo(message, onUndo, ms = 5000) {
      hideToast();
      const text = doc.createElement('span');
      text.textContent = message;
      const undo = doc.createElement('button');
      undo.type = 'button';
      undo.className = 'sb-btn sb-btn-compact';
      undo.textContent = 'Undo';
      undo.addEventListener('click', () => {
        hideToast();
        onUndo();
      });
      toast.append(text, undo);
      toast.hidden = false;
      root.hidden = suspended;
      toastTimer = setTimeout(hideToast, ms);
    },
    destroy() {
      if (toastTimer !== undefined) clearTimeout(toastTimer);
      root.remove();
    },
  };
}
