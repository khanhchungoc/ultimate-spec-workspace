/**
 * The open file's path as separate items over the address bar, and the staircase menu of the
 * folders that do not fit. The first item is the workspace. The bar's button stays below: a press
 * on the file name or on the empty space reaches it, so only the folder buttons take the pointer.
 */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { pickCrumbTail } from './fileBrowserChrome.ts';
import { DRAG_TYPE } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import { placeBelow, watchPopup } from './popup.ts';

const SEPARATOR = '<span class="sb-crumb-sep" aria-hidden="true">›</span>';
const HINT = 'Search or paste a path';
const HINT_SHORT = 'Search';
/** A drag that rests on "…" this long opens the folders behind it. */
const HOLD_MS = 600;

/** The items of a path, or none for virtual pages and paths outside the workspace. */
export function pathCrumbSegments(displayPath: string): string[] {
  if (!displayPath || /^(?:[a-z]:|\/|__sb_)/i.test(displayPath) || displayPath.includes('://')) return [];
  const parts = displayPath.split('/').filter(Boolean);
  return parts.includes('..') ? [] : parts;
}

export interface PathCrumbs {
  setPath(displayPath: string): void;
  destroy(): void;
}

/** A right-click, or the menu key, on a folder or on the file name. */
export type PathMenuHandler = (relPath: string, isDir: boolean, event: MouseEvent, opener: HTMLElement) => void;

export function createPathCrumbs(
  field: HTMLElement,
  onOpenFolder: (relPath: string) => void,
  onMenu?: PathMenuHandler,
  rootName?: () => string
): PathCrumbs {
  const doc = field.ownerDocument;
  const layer = field.querySelector<HTMLElement>('.sb-addr-crumbs');
  let segments: string[] = [];
  let root = '';
  /** How many leading folders are behind "…". */
  let hidden = 0;
  let menu: HTMLElement | null = null;
  let unwatch: (() => void) | null = null;
  /** A press on the path is under way, and a new fit waits for its click. */
  let pressed = false;
  let waiting = false;

  const row = layer?.querySelector<HTMLElement>('.sb-crumb-row');
  const space = layer?.querySelector<HTMLElement>('.sb-crumb-space');
  const hint = layer?.querySelector<HTMLElement>('.sb-crumb-hint');

  function closeMenu(restoreFocus = false): void {
    if (!menu) return;
    unwatch?.();
    unwatch = null;
    menu.remove();
    menu = null;
    const more = row?.querySelector<HTMLButtonElement>('.sb-crumb-more');
    more?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) more?.focus();
    if (waiting) setTimeout(refit);
  }

  /** A fit that waited. Not while the menu is open: it would close it. */
  function refit(): void {
    if (waiting && !menu) fit();
  }

  function openMenu(more: HTMLButtonElement): void {
    const list = doc.createElement('div');
    list.className = 'sb-menu sb-crumb-menu';
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', 'Folders above');
    const rootItem = root
      ? `<button type="button" class="sb-menu-item sb-crumb-stair" role="menuitem" data-drill-drop-dir="" data-crumb="-1" style="--sb-stair:0" title="${escapeHtml(root)}">` +
        `${iconSvg('folder', 14)}<span class="sb-truncate">${escapeHtml(root)}</span></button>`
      : '';
    const offset = root ? 1 : 0;
    list.innerHTML =
      rootItem +
      segments
        .slice(0, hidden)
        .map(
          (name, i) =>
            `<button type="button" class="sb-menu-item sb-crumb-stair" role="menuitem" data-drill-drop-dir="${escapeHtml(segments.slice(0, i + 1).join('/'))}" data-crumb="${i}" style="--sb-stair:${i + offset}" title="${escapeHtml(name)}">` +
            `${iconSvg('folder', 14)}<span class="sb-truncate">${escapeHtml(name)}</span></button>`
        )
        .join('');
    list.addEventListener('click', (e) => openFolderOf(e.target as HTMLElement));
    // Outside the toolbar: it is a size container, which would move a fixed menu.
    (field.closest('.sb-root') ?? doc.body).appendChild(list);
    menu = list;
    more.setAttribute('aria-expanded', 'true');
    placeBelow(list, more, 'left', { width: 240, height: 28 * (hidden + offset) + 8 });
    const items = () => Array.from(list.querySelectorAll<HTMLElement>('.sb-crumb-stair'));
    unwatch = watchPopup({ doc, inside: [list, more], close: closeMenu, items, closeOnLeave: true });
    items()[0]?.focus();
  }

  function openFolderOf(target: HTMLElement): void {
    const file = target.closest<HTMLElement>('.sb-crumb-file');
    if (file) {
      closeMenu();
      onOpenFolder(segments.slice(0, -1).join('/'));
      return;
    }
    const item = target.closest<HTMLElement>('[data-crumb]');
    if (!item) return;
    const path = segments.slice(0, Number(item.dataset.crumb) + 1).join('/');
    closeMenu();
    onOpenFolder(path);
  }

  /** The row for `keep` items at the end (folders and the file), or for all of them. */
  function render(keep: number | null): void {
    const folders = segments.length - 1;
    hidden = keep === null ? 0 : folders - (keep - 1);
    const more = hidden
      ? `<button type="button" class="sb-crumb sb-crumb-more" aria-haspopup="menu" aria-expanded="false" aria-label="Show ${hidden} more folders" title="${escapeHtml(segments.slice(0, hidden).join('/'))}">…</button>${SEPARATOR}`
      : '';
    // Depth -1: the workspace, which stays when folders are behind "…".
    const home = root
      ? `<button type="button" class="sb-crumb sb-crumb-root" data-crumb="-1" title="${escapeHtml(root)}" aria-label="${escapeHtml(root)} (workspace root)">${iconSvg('folder', 14)}<span class="sb-truncate">${escapeHtml(root)}</span></button>${SEPARATOR}`
      : '';
    row!.innerHTML =
      home +
      more +
      segments
        .slice(hidden, -1)
        .map((name, i) => `<button type="button" class="sb-crumb" data-drill-drop-dir="${escapeHtml(segments.slice(0, hidden + i + 1).join('/'))}" data-crumb="${hidden + i}" title="${escapeHtml(name)}">${escapeHtml(name)}</button>${SEPARATOR}`)
        .join('') +
      `<button type="button" class="sb-crumb sb-crumb-file" title="${escapeHtml(segments[segments.length - 1])}">${escapeHtml(segments[segments.length - 1])}</button>`;
  }

  function fitHint(): void {
    if (!hint || !space) return;
    // The end of the space is where the bookmark and copy buttons show on hover.
    const room = space.clientWidth - 72;
    for (const text of [HINT, HINT_SHORT]) {
      hint.textContent = text;
      if (hint.scrollWidth <= room) return;
    }
    hint.textContent = '';
  }

  function fit(): void {
    if (!row || segments.length === 0) return;
    // Drawing between press and release would take the pressed item away, and no click would come.
    waiting = pressed;
    if (pressed) return;
    closeMenu();
    row.classList.add('is-measuring');
    const keep = pickCrumbTail(segments.length, (tail) => {
      render(tail);
      return row.scrollWidth <= row.clientWidth;
    });
    render(keep);
    row.classList.remove('is-measuring');
    fitHint();
  }

  /** The path item of a right-click. */
  function itemAt(e: MouseEvent): HTMLElement | null {
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>('.sb-crumb[data-crumb], .sb-crumb-file');
    if (item) return item;
    const file = row?.querySelector<HTMLElement>('.sb-crumb-file');
    if (!file || layer?.hidden) return null;
    const box = file.getBoundingClientRect();
    return e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom ? file : null;
  }

  // A right press on the file name must not focus the button below: the menu is of the path.
  field.addEventListener?.('mousedown', (e) => {
    if (onMenu && e.button === 2 && itemAt(e)) e.preventDefault();
  });
  field.addEventListener?.('contextmenu', (e) => {
    const item = onMenu ? itemAt(e) : null;
    if (!item || item.classList?.contains('sb-crumb-root')) return;
    e.preventDefault();
    const depth = item.dataset.crumb;
    onMenu!(segments.slice(0, depth === undefined ? segments.length : Number(depth) + 1).join('/'), depth !== undefined, e, item);
  });

  let hold: ReturnType<typeof setTimeout> | null = null;
  const stopHold = (): void => {
    if (hold) clearTimeout(hold);
    hold = null;
  };
  layer?.addEventListener('dragover', (e) => {
    const more = (e.target as HTMLElement).closest<HTMLButtonElement>('.sb-crumb-more');
    if (!more || !e.dataTransfer?.types.includes(DRAG_TYPE)) return stopHold();
    if (menu || hold) return;
    hold = setTimeout(() => {
      hold = null;
      openMenu(more);
      // The drop, or else the first mouse move, comes after the drag.
      const done = (): void => {
        doc.removeEventListener('drop', done, true);
        doc.removeEventListener('mousemove', done);
        setTimeout(() => closeMenu());
      };
      doc.addEventListener('drop', done, true);
      doc.addEventListener('mousemove', done);
    }, HOLD_MS);
  });
  layer?.addEventListener('dragleave', stopHold);

  // A press on a folder must not take the focus from the page.
  layer?.addEventListener('mousedown', (e) => e.preventDefault());
  // The press ends a text editor. Its toolbar then changes, and the bar gets wider or moves.
  layer?.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    const item = (down.target as HTMLElement).closest<HTMLElement>('.sb-crumb');
    pressed = true;
    const swallow = (e: Event): void => e.stopPropagation();
    const release = (up: PointerEvent): void => {
      doc.removeEventListener('pointerup', release, true);
      doc.removeEventListener('pointercancel', release, true);
      // The bar moved away from a pointer that did not move: the click still belongs to the pressed item.
      const missed = up.type === 'pointerup' && item && !item.contains(up.target as Node) && Math.hypot(up.clientX - down.clientX, up.clientY - down.clientY) < 4;
      if (missed) doc.addEventListener('click', swallow, true);
      // After the click.
      setTimeout(() => {
        doc.removeEventListener('click', swallow, true);
        pressed = false;
        if (missed) item.click();
        refit();
      });
    };
    doc.addEventListener('pointerup', release, true);
    doc.addEventListener('pointercancel', release, true);
  });
  layer?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const more = target.closest<HTMLButtonElement>('.sb-crumb-more');
    if (!more) openFolderOf(target);
    else if (menu) closeMenu();
    else openMenu(more);
  });

  // The size probe changes with the font size, the layer with the width of the bar.
  let observer: ResizeObserver | null = null;
  const probe = layer?.querySelector<HTMLElement>('.sb-crumb-probe');
  if (layer && probe && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => fit());
    observer.observe(layer);
    observer.observe(probe);
  }

  return {
    setPath(displayPath) {
      const next = pathCrumbSegments(displayPath);
      const name = next.length ? (rootName?.() ?? '') : '';
      const changed = next.join('/') !== segments.join('/') || name !== root;
      segments = next;
      root = name;
      field.classList?.toggle('has-crumbs', segments.length > 0);
      if (layer) layer.hidden = segments.length === 0;
      if (changed) {
        // Another path is drawn at once, also during a press.
        pressed = false;
        closeMenu();
        if (segments.length === 0 && row) row.innerHTML = '';
        fit();
      }
    },
    destroy() {
      stopHold();
      closeMenu();
      observer?.disconnect();
    },
  };
}
