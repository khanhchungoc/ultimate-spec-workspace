import type { OpenTabItem } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';

export interface OpenTabsMenuOptions {
  getTabs: () => OpenTabItem[] | Promise<OpenTabItem[]>;
  onSwitchTab: (tabId: string) => void | Promise<void>;
  onCloseTab?: (tabId: string) => void | Promise<void>;
}

export interface OpenTabsMenuHandle {
  open(): void;
  close(): void;
  isOpen(): boolean;
  refresh(): void;
  refreshCount(): void;
  destroy(): void;
}

export function formatOpenTabCountBadge(count: number): { text: string; label: string } {
  if (count >= 2) {
    return { text: String(count), label: `Open tabs (${count})` };
  }
  return { text: '', label: 'Open tabs' };
}

const VIEWPORT_MARGIN = 8;

function homeIconSvg(size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>`;
}

export function splitTabPath(filePath: string): { base: string; dir: string } {
  const sepIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (sepIdx < 0) return { base: filePath, dir: '' };
  return {
    base: filePath.slice(sepIdx + 1),
    dir: filePath.slice(0, sepIdx),
  };
}

export function renderOpenTabRowHtml(tab: OpenTabItem, canClose: boolean): string {
  const isHome = !tab.path;
  const { base, dir } = isHome ? { base: tab.title || 'Home', dir: '' } : splitTabPath(tab.path);
  const label = tab.title || base || 'Home';
  const titleAttr = isHome ? label : tab.path;
  const iconHtml = isHome
    ? `<span class="sb-nav-menu-icon" aria-hidden="true">${homeIconSvg(14)}</span>`
    : `<span class="sb-nav-menu-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(tab.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(tab.path), 14)}</span>`;
  const dirtyHtml = tab.dirty
    ? `<span class="sb-open-tab-dirty" role="img" aria-label="Unsaved changes" title="Unsaved changes"></span>`
    : '';
  const folderHtml = dir
    ? `<span class="sb-nav-menu-folder"><bdi>${escapeHtml(dir)}</bdi></span>`
    : '';
  const activeClass = tab.active ? ' is-active' : '';
  const currentAttr = tab.active ? ' aria-current="true"' : '';
  const closeHtml = canClose && tab.canClose !== false
    ? `<button type="button" role="menuitem" tabindex="-1" class="sb-open-tab-close sb-icon-btn is-lg" data-tab-close="${escapeHtml(tab.id)}" aria-label="Close ${escapeHtml(label)}" title="Close tab (Delete)">${iconSvg('close', 12)}</button>`
    : '';

  return (
    `<div class="sb-open-tab-row${activeClass}" role="none">` +
    `<button type="button" role="menuitem" tabindex="-1" class="sb-menu-item sb-nav-menu-item sb-open-tab-btn" data-tab-id="${escapeHtml(tab.id)}" title="${escapeHtml(titleAttr)}"${currentAttr}>` +
    `${iconHtml}` +
    `<span class="sb-nav-menu-label">${escapeHtml(label)}</span>` +
    `${dirtyHtml}` +
    `${folderHtml}` +
    `</button>` +
    `${closeHtml}` +
    `</div>`
  );
}

/**
 * Attaches an "Open tabs" dropdown switcher menu to `btn`.
 * Uses the native Popover API with CSS Anchor Positioning when available and
 * falls back to fixed viewport-clamped positioning.
 *
 * Keyboard: Up/Down/Home/End move between tabs, Right/Left move between a tab
 * and its close button, Delete closes the tab. Native `focusgroup` is not used,
 * because it would treat each close button as one more row.
 */
export function attachOpenTabsMenu(
  btn: HTMLButtonElement,
  opts: OpenTabsMenuOptions,
): OpenTabsMenuHandle {
  const doc = btn.ownerDocument;
  const win = doc.defaultView;
  const supportsPopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
  const supportsAnchorPos =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('position-area: block-end');

  const menuId = 'sb-open-tabs-menu';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', menuId);

  let activeMenu: HTMLElement | null = null;
  let openMenuCleanup: (() => void) | null = null;
  let requestSeq = 0;
  let focusFirstOnLoad = false;
  let destroyed = false;

  function positionMenu(menu: HTMLElement): void {
    if (supportsAnchorPos && supportsPopover) return;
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
    const menuRect = menu.getBoundingClientRect?.() ?? { width: 280, height: 180 };
    const menuW = menuRect.width || 280;
    const menuH = menuRect.height || 180;

    // Right-align under the toolbar button, clamped inside viewport.
    const desiredLeft = anchorRect.right - menuW;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(desiredLeft, viewW - VIEWPORT_MARGIN - menuW));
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
    requestSeq += 1;
    const menu = activeMenu;
    activeMenu = null;
    openMenuCleanup?.();
    openMenuCleanup = null;
    if (supportsPopover && typeof menu.hidePopover === 'function') {
      try {
        if (menu.matches?.(':popover-open')) menu.hidePopover();
      } catch {
        // Ignore if already detached.
      }
    }
    menu.remove?.();
    btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) btn.focus?.();
  }

  function getFocusableItems(menu: HTMLElement): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('.sb-open-tab-btn'));
  }

  function updateCountBadge(count: number): void {
    const badge = formatOpenTabCountBadge(count);
    const countEl = btn.querySelector('.sb-open-tabs-count') as HTMLElement | null;
    if (countEl) {
      countEl.textContent = badge.text;
      countEl.hidden = badge.text.length === 0;
    }
    btn.title = badge.label;
    btn.setAttribute('aria-label', badge.label);
  }

  /** A menu must hold menu items, so the list is not a menu while it shows a message. */
  function showMessage(listEl: HTMLElement | null, text: string): void {
    if (!listEl) return;
    const hadFocus = listEl.contains(doc.activeElement);
    listEl.removeAttribute('role');
    listEl.innerHTML = `<div class="sb-open-tabs-empty" role="status">${text}</div>`;
    if (hadFocus) btn.focus();
  }

  /** Drawing the rows again removes the focused one: go back to it, or to its neighbor if that tab closed. */
  function keepFocus(listEl: HTMLElement, draw: () => void): void {
    const focused = listEl.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    const rows = () => Array.from(listEl.querySelectorAll<HTMLElement>('.sb-open-tab-row'));
    const tabIdOf = (row: HTMLElement) => row.querySelector<HTMLElement>('.sb-open-tab-btn')?.dataset.tabId;
    const oldRow = focused?.closest<HTMLElement>('.sb-open-tab-row') ?? null;
    const oldIdx = oldRow ? rows().indexOf(oldRow) : -1;
    const oldId = oldRow ? tabIdOf(oldRow) : undefined;
    const onClose = Boolean(focused?.classList.contains('sb-open-tab-close'));
    draw();
    if (oldIdx < 0) return;
    const now = rows();
    const same = now.find((row) => tabIdOf(row) === oldId);
    const row = same ?? now[Math.min(oldIdx, now.length - 1)];
    const target =
      (same && onClose ? row?.querySelector<HTMLElement>('.sb-open-tab-close') : null) ??
      row?.querySelector<HTMLElement>('.sb-open-tab-btn');
    target?.focus();
  }

  function renderTabs(menu: HTMLElement, tabs: OpenTabItem[]): void {
    updateCountBadge(tabs.length);
    const listEl = menu.querySelector('.sb-open-tabs-list') as HTMLElement | null;
    if (!listEl) return;
    if (tabs.length === 0) {
      showMessage(listEl, 'No open tabs');
      positionMenu(menu);
      return;
    }
    const headerHtml = `<div class="sb-open-tabs-header" aria-hidden="true">Open tabs (${tabs.length})</div>`;
    const canClose = typeof opts.onCloseTab === 'function';
    listEl.setAttribute('role', 'menu');
    keepFocus(listEl, () => {
      listEl.innerHTML = headerHtml + tabs.map((tab) => renderOpenTabRowHtml(tab, canClose)).join('');
    });
    positionMenu(menu);
    if (focusFirstOnLoad) {
      focusFirstOnLoad = false;
      const items = getFocusableItems(menu);
      const activeItem = items.find((el) => el.getAttribute('aria-current') === 'true');
      (activeItem ?? items[0])?.focus?.();
    }
  }

  function loadTabs(menu: HTMLElement): void {
    const seq = ++requestSeq;
    const listEl = menu.querySelector('.sb-open-tabs-list') as HTMLElement | null;
    let result: OpenTabItem[] | Promise<OpenTabItem[]>;
    try {
      result = opts.getTabs();
    } catch {
      showMessage(listEl, 'Could not load open tabs');
      positionMenu(menu);
      return;
    }

    if (Array.isArray(result)) {
      renderTabs(menu, result);
      return;
    }

    if (listEl && !listEl.querySelector('.sb-open-tab-row')) {
      showMessage(listEl, 'Loading open tabs…');
    }
    positionMenu(menu);

    void result.then(
      (tabs) => {
        if (destroyed || seq !== requestSeq || activeMenu !== menu) return;
        renderTabs(menu, tabs);
      },
      () => {
        if (destroyed || seq !== requestSeq || activeMenu !== menu) return;
        showMessage(listEl, 'Could not load open tabs');
        positionMenu(menu);
      },
    );
  }

  function open(enterMenu = false): void {
    if (destroyed || btn.disabled) return;
    close(false);
    focusFirstOnLoad = enterMenu;

    const menu = doc.createElement('div');
    menu.id = menuId;
    menu.className = 'sb-menu sb-nav-menu sb-open-tabs-menu';
    if (supportsPopover) {
      menu.setAttribute('popover', 'auto');
    }

    const listEl = doc.createElement('div');
    listEl.className = 'sb-open-tabs-list';
    listEl.setAttribute('aria-label', 'Open tabs');
    menu.appendChild(listEl);

    // Place immediately after trigger so browsers avoid implicit aria-details.
    if (typeof btn.after === 'function') {
      btn.after(menu);
    } else {
      const hostEl =
        (typeof btn.closest === 'function' ? (btn.closest('.sb-root') as HTMLElement | null) : null) ??
        doc.body ??
        doc.documentElement;
      hostEl?.appendChild?.(menu);
    }

    activeMenu = menu;
    btn.setAttribute('aria-expanded', 'true');

    if (supportsPopover && typeof menu.showPopover === 'function') {
      try {
        (menu as HTMLElement & { showPopover(opts?: { source?: HTMLElement }): void }).showPopover({
          source: btn,
        });
      } catch {
        // Ignore if source option is unsupported by older runtime.
        menu.showPopover();
      }
    }

    loadTabs(menu);

    const onMenuClick = (e: Event): void => {
      const target = e.target as HTMLElement | null;
      const closeBtn = target?.closest?.('.sb-open-tab-close') as HTMLElement | null;
      if (closeBtn) {
        e.preventDefault();
        e.stopPropagation();
        const closeId = closeBtn.dataset.tabClose;
        if (closeId && opts.onCloseTab) {
          void Promise.resolve(opts.onCloseTab(closeId)).then(() => {
            if (!destroyed && activeMenu === menu) loadTabs(menu);
          });
        }
        return;
      }

      const tabBtn = target?.closest?.('.sb-open-tab-btn') as HTMLElement | null;
      if (!tabBtn) return;
      const tabId = tabBtn.dataset.tabId;
      close(false);
      if (tabId) void opts.onSwitchTab(tabId);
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
      // The trigger already handled this key press (it opened or entered the menu).
      if (e.defaultPrevented) return;
      const row = (doc.activeElement as HTMLElement | null)?.closest<HTMLElement>('.sb-open-tab-row');
      if (row && menu.contains(row) && ['ArrowRight', 'ArrowLeft', 'Delete'].includes(e.key)) {
        e.preventDefault();
        const closeBtn = row.querySelector<HTMLButtonElement>('.sb-open-tab-close');
        if (e.key === 'Delete') closeBtn?.click();
        else if (e.key === 'ArrowRight') closeBtn?.focus();
        else row.querySelector<HTMLButtonElement>('.sb-open-tab-btn')?.focus();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const items = getFocusableItems(menu);
      if (items.length === 0) return;
      e.preventDefault();
      const activeIdx = items.findIndex((el) => row?.contains(el));
      let nextIdx = 0;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;
      else if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
      else nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
      items[nextIdx]?.focus?.();
    };

    const onToggle = (e: Event): void => {
      const newState = (e as Event & { newState?: string }).newState;
      if (newState === 'closed' && activeMenu === menu) {
        close(false);
      }
    };

    const onWindowBlur = (): void => {
      close(false);
    };

    menu.addEventListener('click', onMenuClick);
    menu.addEventListener('toggle', onToggle);
    doc.addEventListener('pointerdown', onDocPointerDown, true);
    doc.addEventListener('focusin', onDocFocusIn);
    doc.addEventListener('keydown', onDocKeyDown);
    win?.addEventListener('blur', onWindowBlur);

    openMenuCleanup = () => {
      menu.removeEventListener('click', onMenuClick);
      menu.removeEventListener('toggle', onToggle);
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('focusin', onDocFocusIn);
      doc.removeEventListener('keydown', onDocKeyDown);
      win?.removeEventListener('blur', onWindowBlur);
    };
  }

  function onBtnClick(e: Event): void {
    e.stopPropagation();
    if (activeMenu) {
      close(false);
      return;
    }
    const detail = (e as MouseEvent).detail;
    // detail === 0 indicates keyboard activation (Enter/Space).
    open(detail === 0);
  }

  function onBtnKeyDown(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (activeMenu) {
        const items = getFocusableItems(activeMenu);
        items[0]?.focus?.();
      } else {
        open(true);
      }
    }
  }

  function refreshCount(): void {
    if (destroyed) return;
    let result: OpenTabItem[] | Promise<OpenTabItem[]>;
    try {
      result = opts.getTabs();
    } catch {
      return;
    }
    if (Array.isArray(result)) {
      updateCountBadge(result.length);
      return;
    }
    void result.then(
      (tabs) => {
        if (!destroyed) updateCountBadge(tabs.length);
      },
      () => undefined,
    );
  }

  btn.addEventListener('click', onBtnClick);
  btn.addEventListener('keydown', onBtnKeyDown);
  refreshCount();

  return {
    open: () => open(false),
    close: () => close(false),
    isOpen: () => activeMenu !== null,
    refresh(): void {
      if (activeMenu) loadTabs(activeMenu);
      else refreshCount();
    },
    refreshCount,
    destroy(): void {
      destroyed = true;
      close(false);
      btn.removeEventListener('click', onBtnClick);
      btn.removeEventListener('keydown', onBtnKeyDown);
    },
  };
}
