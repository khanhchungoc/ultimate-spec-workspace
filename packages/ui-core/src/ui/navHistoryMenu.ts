import { SPEC_FOLDERS_VIEW_PATH } from '../../../shared/src/specs.ts';
import { HISTORY_VIEW_PATH } from '../accessHistory.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { SEARCH_VIEW_PATH } from '../search.ts';
import { BOARD_VIEW_PATH } from '../specView.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';
import { placeBelow, watchPopup } from './popup.ts';
import type { NavigationEntry } from './navigationHistory.ts';

export interface NavHistoryMenuItem {
  index: number;
  entry: NavigationEntry;
}

export interface NavHistoryMenuOptions {
  direction: 'back' | 'forward';
  getItems: () => NavHistoryMenuItem[];
  onJump: (index: number) => void;
  onOpenFullHistory: () => void;
  /** Name of the item whose board an entry shows. */
  boardLabel?: (scope: string) => string;
}

export interface NavHistoryMenuHandle {
  close(): void;
  destroy(): void;
}

const LONG_PRESS_MS = 350;
const MAX_MENU_ITEMS = 15;

function homeIconSvg(size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>`;
}

function splitNavPath(filePath: string): { base: string; dir: string } {
  const sepIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (sepIdx < 0) return { base: filePath, dir: '' };
  return {
    base: filePath.slice(sepIdx + 1),
    dir: filePath.slice(0, sepIdx),
  };
}

function renderMenuItemHtml(item: NavHistoryMenuItem, boardLabel?: (scope: string) => string): string {
  const { index, entry } = item;

  if (entry.path === '') {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Home">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${homeIconSvg(14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">Home</span>` +
      `</button>`
    );
  }

  if (entry.path === HISTORY_VIEW_PATH) {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Browsing History">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('reopen', 14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">Browsing History</span>` +
      `</button>`
    );
  }

  if (entry.path === SEARCH_VIEW_PATH) {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Search">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">Search</span>` +
      `</button>`
    );
  }

  if (entry.path === BOARD_VIEW_PATH) {
    const label = escapeHtml(boardLabel?.(entry.headingSlug ?? '') ?? 'Board');
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="${label}">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('spec-initiative', 14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">${label}</span>` +
      `</button>`
    );
  }

  if (entry.path === SPEC_FOLDERS_VIEW_PATH) {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Spec folders">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('folder', 14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">Spec folders</span>` +
      `</button>`
    );
  }

  const { base, dir } = splitNavPath(entry.path);
  const fullTarget = entry.headingSlug ? `${entry.path}#${entry.headingSlug}` : entry.path;
  const slugHtml = entry.headingSlug
    ? `<span class="sb-nav-menu-slug sb-truncate">#${escapeHtml(entry.headingSlug)}</span>`
    : '';
  const folderHtml = dir
    ? `<span class="sb-nav-menu-folder sb-truncate"><bdi>${escapeHtml(dir)}</bdi></span>`
    : '';

  return (
    `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="${escapeHtml(fullTarget)}">` +
    `<span class="sb-nav-menu-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(entry.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(entry.path), 14)}</span>` +
    `<span class="sb-nav-menu-label sb-truncate">${escapeHtml(base)}</span>` +
    `${slugHtml}` +
    `${folderHtml}` +
    `</button>`
  );
}

/**
 * Attaches a Back/Forward history popover menu to `btn`.
 * Opens on right-click (`contextmenu`) or 350ms press-and-hold (`pointerdown`).
 */
export function attachNavHistoryMenu(
  btn: HTMLButtonElement,
  opts: NavHistoryMenuOptions,
): NavHistoryMenuHandle {
  const doc = btn.ownerDocument;
  const win = doc.defaultView;

  let activeMenu: HTMLElement | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let clearSuppressTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressNextClick = false;
  let docHoldListening = false;
  let openMenuCleanup: (() => void) | null = null;
  let destroyed = false;

  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');

  function clearHoldTimer(): void {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (docHoldListening) {
      doc.removeEventListener('pointerup', onDocPointerRelease);
      doc.removeEventListener('pointercancel', onDocPointerRelease);
      docHoldListening = false;
    }
  }

  function scheduleSuppressReset(): void {
    if (!suppressNextClick) return;
    if (clearSuppressTimer !== null) clearTimeout(clearSuppressTimer);
    clearSuppressTimer = setTimeout(() => {
      suppressNextClick = false;
      clearSuppressTimer = null;
    }, 0);
  }

  function onDocPointerRelease(): void {
    clearHoldTimer();
    scheduleSuppressReset();
  }

  function close(restoreFocus = false): void {
    if (!activeMenu) return;
    openMenuCleanup?.();
    openMenuCleanup = null;
    activeMenu.remove?.();
    activeMenu = null;
    btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) btn.focus?.();
  }

  function openMenu(itemsOverride?: NavHistoryMenuItem[]): void {
    if (destroyed || btn.disabled) return;
    const items = itemsOverride ?? opts.getItems();
    if (items.length === 0) return;

    close(false);

    const visibleItems = items.slice(0, MAX_MENU_ITEMS);
    const menu = doc.createElement('div');
    menu.className = 'sb-menu sb-nav-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', opts.direction === 'back' ? 'Back history' : 'Forward history');

    menu.innerHTML =
      visibleItems.map((item) => renderMenuItemHtml(item, opts.boardLabel)).join('') +
      `<hr class="sb-menu-sep" />` +
      `<button type="button" class="sb-menu-item sb-nav-menu-item sb-nav-menu-full" role="menuitem" data-nav-full-history="true">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('reopen', 14)}</span>` +
      `<span class="sb-nav-menu-label sb-truncate">Show full history (Alt+H)</span>` +
      `</button>`;

    const hostEl =
      (typeof btn.closest === 'function' ? (btn.closest('.sb-root') as HTMLElement | null) : null) ??
      doc.body ??
      doc.documentElement;
    hostEl?.appendChild?.(menu);
    activeMenu = menu;
    btn.setAttribute('aria-expanded', 'true');
    placeBelow(menu, btn, 'left', { width: 260, height: 200 });

    const onMenuClick = (e: Event): void => {
      const target = e.target as HTMLElement | null;
      const itemEl = target?.closest?.('.sb-nav-menu-item') as HTMLElement | null;
      if (!itemEl) return;

      if (itemEl.dataset.navFullHistory === 'true') {
        close(false);
        opts.onOpenFullHistory();
        return;
      }

      const rawIdx = itemEl.dataset.navIndex;
      if (rawIdx === undefined) return;
      const idx = Number(rawIdx);
      close(false);
      if (Number.isInteger(idx)) opts.onJump(idx);
    };

    menu.addEventListener('click', onMenuClick);
    openMenuCleanup = watchPopup({
      doc,
      inside: [menu, btn],
      close,
      items: () => Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')),
      closeOnLeave: true,
    });
  }

  function onContextMenu(e: Event): void {
    if (destroyed || btn.disabled) return;
    const items = opts.getItems();
    if (items.length === 0) return;
    e.preventDefault();
    clearHoldTimer();
    suppressNextClick = false;
    openMenu(items);
  }

  function onPointerDown(e: PointerEvent): void {
    if (destroyed || btn.disabled) return;
    suppressNextClick = false;
    if (clearSuppressTimer !== null) {
      clearTimeout(clearSuppressTimer);
      clearSuppressTimer = null;
    }
    if (typeof e.button === 'number' && e.button !== 0) return;
    if (opts.getItems().length === 0) return;

    clearHoldTimer();
    if (!docHoldListening) {
      doc.addEventListener('pointerup', onDocPointerRelease);
      doc.addEventListener('pointercancel', onDocPointerRelease);
      docHoldListening = true;
    }
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (destroyed || btn.disabled || opts.getItems().length === 0) return;
      suppressNextClick = true;
      openMenu();
    }, LONG_PRESS_MS);
  }

  function onPointerUpOrCancel(): void {
    clearHoldTimer();
    scheduleSuppressReset();
  }

  function onPointerLeave(): void {
    clearHoldTimer();
  }

  function onBtnClickCapture(e: Event): void {
    if (!suppressNextClick) return;
    suppressNextClick = false;
    if (clearSuppressTimer !== null) {
      clearTimeout(clearSuppressTimer);
      clearSuppressTimer = null;
    }
    e.preventDefault();
    e.stopPropagation();
    (e as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
  }

  btn.addEventListener('contextmenu', onContextMenu);
  btn.addEventListener('pointerdown', onPointerDown as EventListener);
  btn.addEventListener('pointerup', onPointerUpOrCancel);
  btn.addEventListener('pointercancel', onPointerUpOrCancel);
  btn.addEventListener('pointerleave', onPointerLeave);
  btn.addEventListener('click', onBtnClickCapture, true);

  return {
    close: () => close(false),
    destroy(): void {
      destroyed = true;
      clearHoldTimer();
      if (clearSuppressTimer !== null) {
        clearTimeout(clearSuppressTimer);
        clearSuppressTimer = null;
      }
      suppressNextClick = false;
      close(false);
      btn.removeEventListener('contextmenu', onContextMenu);
      btn.removeEventListener('pointerdown', onPointerDown as EventListener);
      btn.removeEventListener('pointerup', onPointerUpOrCancel);
      btn.removeEventListener('pointercancel', onPointerUpOrCancel);
      btn.removeEventListener('pointerleave', onPointerLeave);
      btn.removeEventListener('click', onBtnClickCapture, true);
    },
  };
}
