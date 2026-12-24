/**
 * The Specs section below the files: title row, filter, loading state and resize.
 * The file list (`fileBrowser.ts`) draws the rows into `treeEl`.
 */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';
import { attachOverlayScrollbar, type OverlayScrollbarHandle } from './overlayScrollbar.ts';
import { attachPaneResize, clampPaneHeight, paneLimits } from './paneResize.ts';

export interface SpecSectionHost {
  /** Room for the section and the file list above it. */
  available(): number;
  /** Folded or resized: save and lay out. */
  save(patch: { specsOpen?: boolean; specsHeight?: number }): void;
  layout(): void;
  filterChanged(): void;
  showAll(): void;
  retry(): void;
  collapseAll(): void;
  /** Absent: no bookmarks. */
  bookmarkFolder?(): void;
  changeLevels(): void;
  /** "Set up specs…" in a workspace without specs. */
  setUp(): void;
  /** Height that the file list cannot give up. */
  listMin(): number;
  /** The section took all of the file list. */
  listSqueezed(on: boolean): void;
}

/** `none` and `setup` are a workspace without specs; `setup` can make some. */
export type SpecStatus = 'loading' | 'error' | 'empty' | 'none' | 'setup' | 'no-match' | null;

export interface SpecSectionView {
  /** The picked folder ('' for all specs). */
  folder: string;
  status: SpecStatus;
  /** Label of the collapse entry; '' when there is nothing to open or close. */
  collapseLabel: string;
  /** A folder is picked or levels are saved, so the levels can be changed. */
  levels: boolean;
  /** Without specs, the section is only as high as its content. */
  hasSpecs: boolean;
}

export interface SpecSection {
  readonly el: HTMLElement;
  readonly treeEl: HTMLElement;
  readonly searchEl: HTMLInputElement;
  isOpen(): boolean;
  setOpen(open: boolean): void;
  setHeight(height: number | undefined): void;
  update(view: SpecSectionView): void;
  /** Sets the height from the room left. Saved as `FULL_HEIGHT` when it takes all of it. */
  layout(): void;
  syncScrollbar(): void;
}

const STATUS_HTML: Record<Exclude<SpecStatus, null>, string> = {
  loading: '<span class="sb-search-spinner" aria-hidden="true"></span><span>Looking for specs…</span>',
  error: '<span>Could not read the specs.</span><button type="button" class="sb-btn sb-btn-compact" data-specs-retry>Try again</button>',
  empty: '<span>No specs in this folder</span>',
  none: '<span>No specs found</span>',
  setup: '<span>No specs found</span><button type="button" class="sb-btn sb-btn-compact" data-specs-setup>Set up specs…</button>',
  'no-match': '<span>No matching specs</span>',
};

/** A saved height for "all of the room", so that it stays full when the window gets taller. */
export const FULL_HEIGHT = 100_000;

export function createSpecSection(doc: Document, host: SpecSectionHost): SpecSection {
  const el = doc.createElement('section');
  el.className = 'sb-fb-specs';
  el.setAttribute('aria-label', 'Specs');
  el.innerHTML =
    `<div class="sb-fb-specs-bar" role="separator" aria-orientation="horizontal" aria-label="Resize specs" tabindex="0"></div>` +
    `<div class="sb-fb-specs-head">` +
    `<button type="button" class="sb-fb-specs-toggle" aria-expanded="true"><span class="sb-fb-specs-chevron" aria-hidden="true"></span><span class="sb-fb-specs-title">Specs</span></button>` +
    `<span class="sb-fb-specs-folder"></span>` +
    `<button type="button" class="sb-fb-specs-btn sb-fb-specs-all" title="Show all specs" aria-label="Show all specs" hidden>${iconSvg('close', 13)}</button>` +
    `<button type="button" class="sb-fb-specs-btn sb-fb-specs-find" title="Filter specs" aria-label="Filter specs" aria-expanded="false">${iconSvg('search', 13)}</button>` +
    `<button type="button" class="sb-fb-specs-btn sb-fb-specs-more" title="Specs actions" aria-label="Specs actions" aria-haspopup="menu" aria-expanded="false">${iconSvg('more', 13)}</button>` +
    `<div class="sb-menu sb-fb-specs-menu" role="menu" hidden></div>` +
    `</div>` +
    `<div class="sb-fb-specs-search" hidden><input class="sb-drawer-search sb-fb-specs-input" type="text" placeholder="Filter specs" aria-label="Filter specs" autocomplete="off" spellcheck="false" /></div>` +
    `<div class="sb-fb-specs-status" role="status"></div>` +
    `<div class="sb-fb-specs-list"><div class="sb-tree sb-fb-spec-tree"></div>` +
    `<div class="sb-tree-scrollbar" aria-hidden="true" hidden><div class="sb-tree-scrollbar-thumb"></div></div></div>`;
  const q = <T extends HTMLElement>(selector: string) => el.querySelector(selector) as T;
  const barEl = q('.sb-fb-specs-bar');
  const toggleEl = q<HTMLButtonElement>('.sb-fb-specs-toggle');
  const chevronEl = q('.sb-fb-specs-chevron');
  const folderEl = q('.sb-fb-specs-folder');
  const allEl = q<HTMLButtonElement>('.sb-fb-specs-all');
  const findEl = q<HTMLButtonElement>('.sb-fb-specs-find');
  const moreEl = q<HTMLButtonElement>('.sb-fb-specs-more');
  const menuEl = q('.sb-fb-specs-menu');
  const searchWrapEl = q('.sb-fb-specs-search');
  const searchEl = q<HTMLInputElement>('.sb-fb-specs-input');
  const statusEl = q('.sb-fb-specs-status');
  const listEl = q('.sb-fb-specs-list');
  const treeEl = q('.sb-fb-spec-tree');
  const trackEl = el.querySelector('.sb-tree-scrollbar') as HTMLElement | null;
  const thumbEl = el.querySelector('.sb-tree-scrollbar-thumb') as HTMLElement | null;
  const scrollbar: OverlayScrollbarHandle | null =
    trackEl && thumbEl ? attachOverlayScrollbar({ scroller: treeEl, trackEl, thumbEl }) : null;

  let open = true;
  let height: number | undefined;
  let view: SpecSectionView = { folder: '', status: 'loading', collapseLabel: '', levels: false, hasSpecs: false };

  function layout() {
    if (!open || !view.hasSpecs) {
      el.style.height = '';
      host.listSqueezed(false);
      return;
    }
    const avail = host.available();
    if (avail <= 0) return;
    const listMin = host.listMin();
    const h = clampPaneHeight(height ?? avail / 2, avail, listMin);
    el.style.height = `${h}px`;
    host.listSqueezed(h >= avail - listMin);
    const { min, max } = paneLimits(avail, listMin);
    barEl.setAttribute('aria-valuemin', String(min));
    barEl.setAttribute('aria-valuemax', String(max));
    barEl.setAttribute('aria-valuenow', String(h));
  }

  function closeSearch() {
    searchWrapEl.hidden = true;
    findEl.setAttribute('aria-expanded', 'false');
    if (!searchEl.value) return;
    searchEl.value = '';
    host.filterChanged();
  }

  function closeMenu() {
    menuEl.hidden = true;
    moreEl.setAttribute('aria-expanded', 'false');
  }

  function sync() {
    el.classList.toggle('is-collapsed', !open);
    toggleEl.setAttribute('aria-expanded', String(open));
    chevronEl.innerHTML = iconSvg(open ? 'chevron-down' : 'chevron-right', 14);
    const rows = open && view.hasSpecs;
    barEl.hidden = !rows;
    listEl.hidden = !rows;
    findEl.hidden = !rows;
    if (!rows) searchWrapEl.hidden = true;
    else if (searchEl.value) searchWrapEl.hidden = false;
    statusEl.hidden = !open || view.status === null;
    const name = view.folder.split('/').pop() ?? '';
    folderEl.textContent = name;
    folderEl.title = view.folder;
    allEl.hidden = !view.folder;
    moreEl.hidden = !view.collapseLabel && !view.levels && !(view.folder && host.bookmarkFolder);
  }

  function setOpen(next: boolean) {
    open = next;
    closeMenu();
    sync();
    layout();
  }

  toggleEl.addEventListener('click', () => {
    setOpen(!open);
    host.save({ specsOpen: open });
    host.layout();
  });
  allEl.addEventListener('click', () => host.showAll());
  findEl.addEventListener('click', () => {
    if (!searchWrapEl.hidden) {
      closeSearch();
      return;
    }
    searchWrapEl.hidden = false;
    findEl.setAttribute('aria-expanded', 'true');
    searchEl.focus();
  });
  searchEl.addEventListener('input', () => host.filterChanged());
  searchEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closeSearch();
    findEl.focus();
  });
  statusEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-specs-retry]')) host.retry();
    else if (target.closest('[data-specs-setup]')) host.setUp();
  });

  moreEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menuEl.hidden) {
      closeMenu();
      return;
    }
    const item = (action: string, label: string) =>
      `<button type="button" class="sb-menu-item" role="menuitem" data-specs-action="${action}">${escapeHtml(label)}</button>`;
    menuEl.innerHTML =
      (view.collapseLabel ? item('collapse', view.collapseLabel) : '') +
      (view.folder && host.bookmarkFolder ? item('bookmark', 'Bookmark folder') : '') +
      (view.levels ? item('levels', 'Change levels…') : '');
    menuEl.hidden = false;
    moreEl.setAttribute('aria-expanded', 'true');
    (menuEl.querySelector('button') as HTMLButtonElement | null)?.focus();
  });
  menuEl.addEventListener('click', (e) => {
    const action = ((e.target as HTMLElement).closest('[data-specs-action]') as HTMLElement | null)?.dataset.specsAction;
    if (!action) return;
    closeMenu();
    moreEl.focus();
    if (action === 'collapse') host.collapseAll();
    else if (action === 'levels') host.changeLevels();
    else host.bookmarkFolder?.();
  });
  menuEl.addEventListener('keydown', (e) => {
    const buttons = Array.from(menuEl.querySelectorAll('button'));
    const i = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      moreEl.focus();
    }
  });
  doc.addEventListener('click', (e) => {
    if (!menuEl.hidden && !menuEl.contains(e.target as Node)) closeMenu();
  });

  attachPaneResize(barEl, el, {
    available: () => host.available(),
    current: () => el.offsetHeight || height || host.available() / 2,
    set: (next) => {
      height = next;
      layout();
      host.layout();
    },
    done: () => {
      const avail = host.available();
      if (height !== undefined && avail > 0 && height >= paneLimits(avail, host.listMin()).max) height = FULL_HEIGHT;
      host.save({ specsHeight: height });
    },
    enabled: () => open && view.hasSpecs,
    listMin: () => host.listMin(),
  });

  // Open from the start, with the spinner until the first answer.
  statusEl.innerHTML = STATUS_HTML.loading;
  sync();

  return {
    el,
    treeEl,
    searchEl,
    isOpen: () => open,
    setOpen,
    setHeight(next) {
      height = next;
      layout();
    },
    update(next) {
      const statusChanged = next.status !== view.status;
      view = next;
      // Only a new state is written, so screen readers hear it once.
      if (statusChanged) statusEl.innerHTML = next.status ? STATUS_HTML[next.status] : '';
      if (next.status === 'empty') statusEl.textContent = next.folder ? 'No specs in this folder' : 'No specs found';
      sync();
    },
    layout,
    syncScrollbar: () => scrollbar?.sync(),
  };
}
