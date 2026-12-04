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
  onJumpToChange(path: string, entryId: string): void;
  onAcceptChange(path: string, entryId: string): void;
  onRejectChange(path: string, entryId: string): void;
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

export function fileCountsText(s: FileChangeSummary): string {
  if (s.status === 'added') return `New file · ${plural(s.linesAdded, 'line', 'lines')}`;
  if (s.status === 'deleted') return 'Deleted';
  return `${plural(s.changeCount, 'change', 'changes')} · +${s.linesAdded} −${s.linesRemoved}`;
}

function acceptTitle(s: FileChangeSummary): string {
  return s.status === 'deleted' ? 'Forget deleted file' : 'Accept file';
}

function rejectTitle(s: FileChangeSummary): string {
  if (s.status === 'added') return 'Delete file';
  if (s.status === 'deleted') return 'Restore file';
  return 'Reject file';
}

function isExpandable(s: FileChangeSummary): boolean {
  return s.status === 'changed' && s.lines.length > 0;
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

function fileRowHtml(item: ChangesListItem, active: boolean, expanded: ReadonlySet<string>): string {
  const s = item.summary;
  const p = escapeHtml(s.path);
  const pathAttr = `data-path="${p}"`;
  const canExpand = isExpandable(s);
  const isOpen = canExpand && expanded.has(s.path);
  const lock = item.changing ? STILL_CHANGING : undefined;
  const chevron = canExpand
    ? `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact sb-changes-chevron" data-act="toggle-file" ${pathAttr} ` +
      `aria-expanded="${isOpen}" aria-label="${isOpen ? 'Collapse' : 'Expand'} ${p}">${iconSvg(isOpen ? 'chevron-down' : 'chevron-right', 14)}</button>`
    : `<span class="sb-changes-chevron-spacer" aria-hidden="true"></span>`;
  let html =
    `<li class="sb-changes-file${active ? ' is-active' : ''}${item.changing ? ' is-changing' : ''}">` +
    `<div class="sb-changes-file-row">${chevron}` +
    `<button type="button" class="sb-changes-path" data-act="open-file" ${pathAttr} title="${p}">${p}</button>` +
    (item.open ? `<span class="sb-changes-open" title="Open in this tab">Open</span>` : '') +
    (item.changing ? `<span class="sb-changes-updating">Updating…</span>` : '') +
    `<span class="sb-changes-counts">${escapeHtml(fileCountsText(s))}</span>` +
    btn('accept-file', `${acceptTitle(s)}: ${s.path}`, 'check', pathAttr, acceptTitle(s)) +
    btn('reject-file', `${rejectTitle(s)}: ${s.path}`, 'close', pathAttr, lock ?? rejectTitle(s), !!lock) +
    `</div>`;
  if (isOpen) {
    html += `<ul class="sb-changes-lines">`;
    for (const line of s.lines) {
      const attrs = `${pathAttr} data-id="${escapeHtml(line.entryId)}"`;
      html +=
        `<li class="sb-changes-line is-${escapeHtml(line.kind)}">` +
        `<button type="button" class="sb-changes-line-text" data-act="jump" ${attrs} title="${escapeHtml(line.text)}">${escapeHtml(line.text)}</button>` +
        btn('accept-line', 'Accept change', 'check', attrs, 'Accept change') +
        btn('reject-line', 'Reject change', 'close', attrs, lock ?? 'Reject change', !!lock) +
        `</li>`;
    }
    html += `</ul>`;
  }
  return html + `</li>`;
}

/** Panel body HTML (header, Prev/Next row, file rows). All text is escaped. */
export function renderChangesPanelHtml(state: ChangesListState, expanded: ReadonlySet<string>): string {
  const { items, activePath } = state;
  const n = items.length;
  const idx = items.findIndex((i) => i.summary.path === activePath);
  const position = `${idx >= 0 ? idx + 1 : '–'} / ${n}`;
  const expandable = items.filter((i) => isExpandable(i.summary));
  const anyExpanded = expandable.some((i) => expanded.has(i.summary.path));
  const header =
    `<div class="sb-changes-header"><span class="sb-changes-title" id="sb-changes-title">Changes · ${plural(n, 'file', 'files')}</span>` +
    `<span class="sb-changes-spacer"></span>` +
    `<button type="button" class="sb-btn sb-btn-compact primary" data-act="accept-all">Accept all</button>` +
    `<button type="button" class="sb-btn sb-btn-compact" data-act="reject-all">Reject all</button>` +
    `<button type="button" class="sb-btn sb-btn-icon sb-btn-compact" data-act="close" title="Close" aria-label="Close changes list">${iconSvg('close', 14)}</button>` +
    `</div>`;
  const nav =
    `<div class="sb-changes-nav">` +
    `<button type="button" class="sb-btn sb-btn-compact" data-act="prev-file" aria-label="Previous file">${iconSvg('arrow-left', 14)}<span>Prev file</span></button>` +
    `<span class="sb-changes-position" aria-live="polite">${position}</span>` +
    `<button type="button" class="sb-btn sb-btn-compact" data-act="next-file" aria-label="Next file"><span>Next file</span>${iconSvg('arrow-right', 14)}</button>` +
    `<span class="sb-changes-spacer"></span>` +
    (expandable.length > 0
      ? `<button type="button" class="sb-btn sb-btn-compact" data-act="${anyExpanded ? 'collapse-all' : 'expand-all'}">${anyExpanded ? 'Collapse all' : 'Expand all'}</button>`
      : '') +
    `</div>`;
  const rows = items.map((i) => fileRowHtml(i, i.summary.path === activePath, expanded)).join('');
  return `${header}${nav}<ul class="sb-changes-body">${rows}</ul>`;
}

export function createChangesList(doc: Document, cb: ChangesListCallbacks): ChangesListController {
  const root = doc.createElement('div');
  root.className = 'sb-changes';
  root.hidden = true;

  const label = doc.createElement('button');
  label.type = 'button';
  label.className = 'sb-changes-label';
  label.setAttribute('aria-expanded', 'false');
  label.setAttribute('aria-controls', 'sb-changes-panel');
  label.innerHTML = `<span class="sb-changes-dot" aria-hidden="true"></span><span class="sb-changes-label-text"></span>`;
  const labelText = label.querySelector('.sb-changes-label-text') as HTMLElement;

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
  let lastActive: string | null = null;
  const expanded = new Set<string>();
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
    panel.innerHTML = renderChangesPanelHtml(state, expanded);
    const body = bodyEl();
    if (body) body.scrollTop = scroll;
    if (key) restoreFocus(key);
  }

  function applyOpen(next: boolean): void {
    const want = next && state.items.length > 0;
    if (want === panelOpen) return;
    panelOpen = want;
    panel.hidden = !want;
    label.setAttribute('aria-expanded', String(want));
    if (want) refreshPanel();
    else panel.innerHTML = '';
  }

  function render(next: ChangesListState): void {
    state = next;
    const paths = new Set(next.items.map((i) => i.summary.path));
    for (const p of Array.from(expanded)) if (!paths.has(p)) expanded.delete(p);
    // Default: the file shown in this tab starts expanded; later collapse sticks.
    if (next.activePath !== lastActive) {
      lastActive = next.activePath;
      const it = next.items.find((i) => i.summary.path === next.activePath);
      if (it && isExpandable(it.summary)) expanded.add(next.activePath);
    }
    const none = next.items.length === 0;
    root.hidden = none && toast.hidden;
    label.hidden = none;
    if (none) applyOpen(false);
    labelText.textContent = changesLabelText(next.items);
    label.classList.toggle('is-changing', next.items.some((i) => i.changing));
    refreshPanel();
  }

  function setAllExpanded(on: boolean): void {
    expanded.clear();
    if (on) for (const i of state.items) if (isExpandable(i.summary)) expanded.add(i.summary.path);
    refreshPanel();
  }

  panel.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest?.('[data-act]') as HTMLElement | null;
    if (!target || !panel.contains(target) || (target as HTMLButtonElement).disabled) return;
    const act = target.dataset.act;
    const path = target.dataset.path ?? '';
    const id = target.dataset.id ?? '';
    switch (act) {
      case 'close':
        applyOpen(false);
        label.focus();
        break;
      case 'accept-all': cb.onAcceptAll(); break;
      case 'reject-all': cb.onRejectAll(); break;
      case 'prev-file': cb.onPrevFile(); break;
      case 'next-file': cb.onNextFile(); break;
      case 'collapse-all': setAllExpanded(false); break;
      case 'expand-all': setAllExpanded(true); break;
      case 'toggle-file':
        if (expanded.has(path)) expanded.delete(path);
        else expanded.add(path);
        refreshPanel();
        break;
      case 'open-file': cb.onOpenFile(path); break;
      case 'accept-file': cb.onAcceptFile(path); break;
      case 'reject-file': cb.onRejectFile(path); break;
      case 'jump': cb.onJumpToChange(path, id); break;
      case 'accept-line': cb.onAcceptChange(path, id); break;
      case 'reject-line': cb.onRejectChange(path, id); break;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      applyOpen(false);
      label.focus();
    }
  });

  label.addEventListener('click', () => applyOpen(!panelOpen));

  function hideToast(): void {
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    toastTimer = undefined;
    toast.hidden = true;
    toast.innerHTML = '';
    root.hidden = state.items.length === 0;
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
      root.hidden = false;
      toastTimer = setTimeout(hideToast, ms);
    },
    destroy() {
      if (toastTimer !== undefined) clearTimeout(toastTimer);
      root.remove();
    },
  };
}
