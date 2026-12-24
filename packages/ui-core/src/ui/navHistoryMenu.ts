import { HISTORY_VIEW_PATH } from '../accessHistory.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { SEARCH_VIEW_PATH } from '../search.ts';
import { BOARD_VIEW_PATH } from '../specView.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';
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
const VIEWPORT_MARGIN = 8;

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
      `<span class="sb-nav-menu-label">Home</span>` +
      `</button>`
    );
  }

  if (entry.path === HISTORY_VIEW_PATH) {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Browsing History">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('reopen', 14)}</span>` +
      `<span class="sb-nav-menu-label">Browsing History</span>` +
      `</button>`
    );
  }

  if (entry.path === SEARCH_VIEW_PATH) {
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="Search">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
      `<span class="sb-nav-menu-label">Search</span>` +
      `</button>`
    );
  }

  if (entry.path === BOARD_VIEW_PATH) {
    const label = escapeHtml(boardLabel?.(entry.headingSlug ?? '') ?? 'Board');
    return (
      `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="${label}">` +
      `<span class="sb-nav-menu-icon" aria-hidden="true">${iconSvg('spec-initiative', 14)}</span>` +
      `<span class="sb-nav-menu-label">${label}</span>` +
      `</button>`
    );
  }

  const { base, dir } = splitNavPath(entry.path);
  const fullTarget = entry.headingSlug ? `${entry.path}#${entry.headingSlug}` : entry.path;
  const slugHtml = entry.headingSlug
    ? `<span class="sb-nav-menu-slug">#${escapeHtml(entry.headingSlug)}</span>`
    : '';
  const folderHtml = dir
    ? `<span class="sb-nav-menu-folder"><bdi>${escapeHtml(dir)}</bdi></span>`
    : '';

  return (
    `<button type="button" class="sb-menu-item sb-nav-menu-item" role="menuitem" data-nav-index="${index}" title="${escapeHtml(fullTarget)}">` +
    `<span class="sb-nav-menu-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(entry.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(entry.path), 14)}</span>` +
    `<span class="sb-nav-menu-label">${escapeHtml(base)}</span>` +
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

  function positionMenu(menu: HTMLElement): void {
    const anchorRect = btn.getBoundingClientRect?.() ?? {
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      width: 0,
      height: 0,
    };
    const viewW = win?.innerWidth ?? 1024;
    const viewH = win?.innerHeight ?? 768;
    const menuRect = menu.getBoundingClientRect?.() ?? { width: 260, height: 200 };
    const menuW = menuRect.width || 260;
    const menuH = menuRect.height || 200;

    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchorRect.left, viewW - VIEWPORT_MARGIN - menuW));
    let top = anchorRect.bottom + 4;
    if (top + menuH > viewH - VIEWPORT_MARGIN) {
      const above = anchorRect.top - 4 - menuH;
      if (above >= VIEWPORT_MARGIN) top = above;
      else top = Math.max(VIEWPORT_MARGIN, viewH - VIEWPORT_MARGIN - menuH);
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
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
      `<span class="sb-nav-menu-label">Show full history (Alt+H)</span>` +
      `</button>`;

    const hostEl =
      (typeof btn.closest === 'function' ? (btn.closest('.sb-root') as HTMLElement | null) : null) ??
      doc.body ??
      doc.documentElement;
    hostEl?.appendChild?.(menu);
    activeMenu = menu;
    btn.setAttribute('aria-expanded', 'true');
    positionMenu(menu);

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

    const onDocPointerDown = (e: Event): void => {
      const target = e.target as Node | null;
      if (target && (menu.contains?.(target) || btn.contains?.(target))) return;
      close(false);
    };

    const onDocFocusIn = (e: Event): void => {
      const target = e.target as Node | null;
      if (target && (menu.contains?.(target) || target === btn)) return;
      close(false);
    };

    const onDocKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key === 'Tab') {
        close(false);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const menuButtons = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      if (menuButtons.length === 0) return;
      e.preventDefault();
      const activeIdx = menuButtons.indexOf(doc.activeElement as HTMLButtonElement);
      let nextIdx = 0;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = menuButtons.length - 1;
      else if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % menuButtons.length;
      else nextIdx = activeIdx <= 0 ? menuButtons.length - 1 : activeIdx - 1;
      menuButtons[nextIdx]?.focus?.();
    };

    const onWindowBlur = (): void => {
      close(false);
    };

    menu.addEventListener('click', onMenuClick);
    doc.addEventListener('pointerdown', onDocPointerDown, true);
    doc.addEventListener('focusin', onDocFocusIn);
    doc.addEventListener('keydown', onDocKeyDown);
    win?.addEventListener('blur', onWindowBlur);

    openMenuCleanup = () => {
      menu.removeEventListener('click', onMenuClick);
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('focusin', onDocFocusIn);
      doc.removeEventListener('keydown', onDocKeyDown);
      win?.removeEventListener('blur', onWindowBlur);
    };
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
