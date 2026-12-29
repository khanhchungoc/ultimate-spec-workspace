/**
 * Folders as columns (Finder style). It knows nothing about where it is shown: the dropdown under
 * the address bar uses it now, and a pinned pane or a page can mount the same element.
 */
import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SearchHeading } from '../search.ts';
import { createColumnDetails, type FileDetails } from './columnDetails.ts';
import { attachColumnDrag, columnDropAt } from './columnDrag.ts';
import { columnDirs, cutMiddle, movedPath, nearestExisting, typeAheadIndex } from './columnModel.ts';
import { columnHtml, emptyHtml, errorHtml, columnFileRowHtml, headingRowHtml, hiddenToggleHtml, loadingHtml } from './columnRows.ts';
import { attachColumnScrollbars } from './columnScrollbars.ts';
import { handleCopyLinkClick } from './copyLinkButton.ts';
import { wantsNewTab } from './contextMenu.ts';
import { isMarkdownFile, type FileRowRules } from './fileBrowser.ts';
import { attachFileManagement, baseName, parentDir, type FileManageContext } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import { jumpBehavior } from './motion.ts';

/** The parts of file management that the owner of the columns decides. */
export type ColumnFileActions = Pick<
  FileManageContext,
  'fileOp' | 'reload' | 'onBookmark' | 'onSearchFolder' | 'onRemoveWorkspaceFolder' | 'canReveal' | 'showNotice' | 'getWorkspaceRoot'
>;

export interface ColumnBrowserHost {
  rootName(): string;
  /** The folder's content when it is known, else undefined: then `loadFolder` reads it. */
  folder(dir: string): FileTreeNode[] | undefined;
  loadFolder(dir: string): Promise<FileTreeNode[]>;
  rows: FileRowRules;
  activePath(): string;
  /** Without a heading the columns stay open. Resolves when the file is on screen. */
  open(path: string, headingSlug: string | null): void | Promise<void>;
  openInNewTab?(path: string): void;
  headings(path: string): Promise<SearchHeading[]>;
  /** Shown in place of the headings for a file that has none. */
  details(path: string): Promise<FileDetails>;
  /** Calls `stale` when Git has news. Returns how to stop. */
  onDetailsStale?(stale: () => void): (() => void) | undefined;
  /** Undefined: the list is read only. */
  files?: ColumnFileActions;
  /** The close button and Escape. Without it there is no close button. */
  close?(): void;
  /** False: Escape does not close. Default true. */
  escapeCloses?(): boolean;
  /** The element around the address bar: its folders take drops while a row is dragged. */
  dropZone?(): HTMLElement | null;
  dragEnded?(): void;
  /** The selected folder ('' = the workspace), after each drawing. */
  folderShown?(dir: string): void;
}

export interface ColumnBrowser {
  el: HTMLElement;
  /** Show the columns down to this folder, with the folder selected. */
  show(dir: string): void;
  /** Show this file selected, with its headings if it is Markdown. Does not take the focus. */
  showFile(path: string): void;
  /** The open file has new text. */
  reloadHeadings(path: string): void;
  /** The open file was saved, or read again from disk. */
  reloadDetails(): void;
  /** A name is typed or a drag runs: the place must not change. */
  busy(): boolean;
  /** Draw again with the same place, selection, scroll and widths. `reread`: the files changed. */
  refresh(reread: boolean): void;
  focus(): void;
  destroy(): void;
}

/** Without names to fit: a folder that loads or is empty. */
const WIDTH = 230;
/** A new column fits its longest name, between these two. */
const MIN_FIT = 140;
const MAX_FIT = 300;
const MARK_ROOM = 20;
/** The user can go further by hand. */
const MIN_WIDTH = 120;
const MAX_WIDTH = 640;
const NARROW = 480;
const LOAD_DELAY_MS = 200;
/** Longer than a smooth scroll to the newest column. */
const REVEAL_MS = 400;
const HEADINGS_KEY = '#headings';

type Listing = FileTreeNode[] | 'loading' | 'error';

function createColumnShell(doc: Document, hasClose: boolean) {
  const el = doc.createElement('div');
  el.className = 'sb-colb';
  el.innerHTML =
    `<div class="sb-colb-panel"><div class="sb-colb-head"><span class="sb-colb-title sb-truncate"></span>` +
    (hasClose ? `<button type="button" class="sb-icon-btn is-sm sb-colb-close" aria-label="Close" title="Close">${iconSvg('close', 14)}</button>` : '') +
    `</div><button type="button" class="sb-colb-back" hidden></button><div class="sb-colb-view"><div class="sb-colb-cols sb-has-overlay-scrollbar"></div></div></div>`;
  return {
    el,
    cols: el.querySelector<HTMLElement>('.sb-colb-cols')!,
    title: el.querySelector<HTMLElement>('.sb-colb-title')!,
    back: el.querySelector<HTMLButtonElement>('.sb-colb-back')!,
    view: el.querySelector<HTMLElement>('.sb-colb-view')!,
  };
}

export function createColumnBrowser(doc: Document, host: ColumnBrowserHost): ColumnBrowser {
  const { el, cols, title, back, view } = createColumnShell(doc, Boolean(host.close));
  const bars = attachColumnScrollbars(view, cols);
  const details = createColumnDetails((path) => host.details(path), () => render());
  const unwatchDetails = host.onDetailsStale?.(() => details.invalidate());

  let dir = '';
  let cursor = '';
  let headingsOf = '';
  let headings: SearchHeading[] | 'loading' | 'error' = 'loading';
  let narrow = false;
  let hasFocus = false;
  /** On the way to the newest column. Ends there, or when the user takes over. */
  let revealing = false;
  let revealTimer: ReturnType<typeof setTimeout> | null = null;
  /** From the first drawing until the user takes over: the columns are in place without a slide. */
  let opening = false;
  let typed = '';
  let typedTimer: ReturnType<typeof setTimeout> | null = null;
  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set by the user. */
  const widths = new Map<string, number>();
  /** Fitted once when the column opens, so that nothing moves under the pointer later. */
  const fitted = new Map<string, number>();
  /** Remembered vertical scroll position per folder (and per file's headings) while open. */
  const savedScrolls = new Map<string, number>();
  let renderedHeadingsOf = '';
  const read = new Map<string, FileTreeNode[] | 'error'>();
  const stale = new Set<string>();
  const loading = new Set<string>();
  const shownHidden = new Set<string>();
  const selection = new Set<string>();

  // ---- data -------------------------------------------------------------------

  function load(folder: string): void {
    if (loading.has(folder)) return;
    loading.add(folder);
    void host
      .loadFolder(folder)
      .then((nodes) => read.set(folder, nodes), () => read.set(folder, 'error'))
      .finally(() => {
        loading.delete(folder);
        stale.delete(folder);
        render();
      });
  }

  /** What is known about a folder. An old answer stays on screen while a new one is read. */
  function peek(folder: string): Listing {
    return host.folder(folder) ?? read.get(folder) ?? 'loading';
  }

  function listing(folder: string): Listing {
    const known = host.folder(folder);
    if (known) return known;
    if (!read.has(folder) || stale.has(folder)) load(folder);
    return read.get(folder) ?? 'loading';
  }

  function nodeAt(path: string): FileTreeNode | undefined {
    const list = peek(parentDir(path));
    return Array.isArray(list) ? list.find((n) => n.path === path) : undefined;
  }

  /** False only when the folder above is known and does not have it. */
  const exists = (path: string): boolean => !Array.isArray(peek(parentDir(path))) || Boolean(nodeAt(path));

  async function loadHeadings(path: string): Promise<void> {
    const result = await host.headings(path).catch((): 'error' => 'error');
    if (headingsOf !== path) return;
    headings = result;
    render();
  }

  /** The last column shows the details of its file, not headings. */
  function showsDetails(): boolean {
    return Boolean(headingsOf) && (!isMarkdownFile(headingsOf) || (Array.isArray(headings) && headings.length === 0));
  }

  /** The one-column view stays on the list: details never take its place. */
  function lastColumn(): boolean {
    return Boolean(headingsOf) && !(narrow && showsDetails());
  }

  // ---- drawing ----------------------------------------------------------------

  const rowsIn = (column: Element): HTMLElement[] => Array.from(column.querySelectorAll<HTMLElement>('.sb-colb-row'));
  const columns = (): HTMLElement[] => Array.from(cols.querySelectorAll<HTMLElement>('.sb-colb-col'));
  const rowOfPath = (path: string): HTMLElement | undefined =>
    rowsIn(cols).find((r) => (r.dataset.openPath ?? r.dataset.toggleDir) === path);

  function fileColumn(folder: string): string {
    const list = listing(folder);
    const label = folder ? baseName(folder) : host.rootName();
    let body = loadingHtml;
    if (list === 'error') body = errorHtml(folder);
    else if (Array.isArray(list)) {
      const active = host.activePath();
      const row = (n: FileTreeNode): string =>
        columnFileRowHtml(n, {
          cursor: n.path === cursor,
          onPath: n.kind === 'dir' && (dir === n.path || dir.startsWith(`${n.path}/`)),
          open: n.path === active,
          headings: n.path === headingsOf,
          marker: host.rows.marker(n.path, n.kind === 'dir'),
          copy: true,
          drag: Boolean(host.files),
        });
      const visible = list.filter((n) => !host.rows.isHidden(n));
      const hidden = list.filter((n) => host.rows.isHidden(n));
      body = visible.map(row).join('');
      if (hidden.length) body += hiddenToggleHtml(folder, shownHidden.has(folder)) + (shownHidden.has(folder) ? hidden.map(row).join('') : '');
      if (!body) body = emptyHtml('This folder is empty');
    }
    return columnHtml(folder, folder, label, widths.get(folder) ?? fitted.get(folder) ?? WIDTH, body);
  }

  function headingColumn(): string {
    let body = loadingHtml;
    if (headings === 'error') body = emptyHtml('Could not read this file.');
    else if (Array.isArray(headings)) {
      const top = Math.min(...headings.map((h) => h.depth));
      body = headings.map((h, i) => headingRowHtml(h, top, i === 0, true)).join('');
    }
    return columnHtml(HEADINGS_KEY, null, `Headings of ${baseName(headingsOf)}`, widths.get(HEADINGS_KEY) ?? fitted.get(HEADINGS_KEY + headingsOf) ?? WIDTH, body);
  }

  function detailsColumn(): string {
    // Nothing to fit: the text wraps in the usual width.
    fitted.delete(HEADINGS_KEY + headingsOf);
    return columnHtml(HEADINGS_KEY, null, `Details of ${baseName(headingsOf)}`, widths.get(HEADINGS_KEY) ?? WIDTH, details.html(headingsOf), 'group');
  }

  function fileColumns(dirs: string[]): string {
    const last = lastColumn();
    if (!last || !showsDetails()) details.forget();
    const shown = narrow ? (last ? [] : dirs.slice(-1)) : dirs;
    return shown.map(fileColumn).join('') + (last ? (showsDetails() ? detailsColumn() : headingColumn()) : '');
  }

  function renderBack(): void {
    const shown = lastColumn() ? dir : dir ? parentDir(dir) : null;
    back.hidden = !narrow || shown === null;
    if (back.hidden) return;
    back.innerHTML = `${iconSvg('arrow-left', 14)}<span class="sb-truncate">${escapeHtml(shown ? baseName(shown) : host.rootName())}</span>`;
    back.title = `Back to ${shown ? baseName(shown) : host.rootName()}`;
    back.setAttribute('aria-label', back.title);
  }

  function render(): void {
    if (manage?.isEditing()) return;
    dir = nearestExisting(dir, exists);
    if (cursor && !exists(cursor)) cursor = dir;
    if (headingsOf && headingsOf !== cursor) headingsOf = '';

    const focused = doc.activeElement as HTMLElement | null;
    const lost = hasFocus && (!focused || focused === doc.body);
    const refocus = lost || Boolean(focused && cols.contains(focused));
    const slug = focused?.dataset?.colbSlug;
    const scrollKey = (c: HTMLElement, file: string): string => {
      const key = c.parentElement!.dataset.colbKey!;
      return key === HEADINGS_KEY ? `${HEADINGS_KEY}:${file}` : key;
    };
    const scrollLeft = cols.scrollLeft;
    // A column that still loads has no place to keep.
    for (const c of columns()) if (!c.querySelectorAll('.sb-search-spinner').length) savedScrolls.set(scrollKey(c, renderedHeadingsOf), c.scrollTop);

    narrow = el.clientWidth > 0 && el.clientWidth < NARROW;
    el.classList.toggle('is-narrow', narrow);
    cols.innerHTML = fileColumns(columnDirs(dir));
    renderedHeadingsOf = headingsOf;
    title.textContent = dir ? baseName(dir) : host.rootName();
    title.title = dir || host.rootName();
    host.folderShown?.(dir);
    renderBack();
    selection.clear();
    if (cursor) selection.add(cursor);
    ensureTabStop();
    if (!narrow) fitNewColumns();
    fitNames(cols);
    for (const c of columns()) c.scrollTop = savedScrolls.get(scrollKey(c, renderedHeadingsOf)) ?? 0;
    cols.scrollLeft = scrollLeft;
    bars.draw();
    // A column drawn for the first time starts at the open file, unless it has a selection to show.
    for (const c of columns()) {
      if (savedScrolls.has(scrollKey(c, renderedHeadingsOf)) || c.querySelector('.is-selected, .is-on-path')) continue;
      const row = c.querySelector('.is-open');
      if (row) centreRow(c, row);
    }
    if (refocus) (slug ? cols.querySelector<HTMLElement>(`[data-colb-slug="${CSS.escape(slug)}"]`) : null)?.focus({ preventScroll: true }) ?? focusCursor();
    // Drawing again stopped the scroll to a new column.
    if (revealing || opening) reveal();
  }

  /** Each column needs one row that Tab can reach, also when the selection is elsewhere. */
  function ensureTabStop(): void {
    if (cols.querySelector('.sb-colb-row[tabindex="0"]:not(.sb-colb-heading)')) return;
    const last = columns().filter((c) => c.dataset.dirChildren !== undefined).pop();
    // The open file first: the focus must not scroll away from it.
    const first = last?.querySelector<HTMLElement>('.sb-colb-row.is-open') ?? last?.querySelector<HTMLElement>('.sb-colb-row');
    if (first) first.tabIndex = 0;
  }

  function focusCursor(): void {
    const row = (cursor ? rowOfPath(cursor) : undefined) ?? cols.querySelector<HTMLElement>('.sb-colb-row[tabindex="0"]') ?? columns().pop();
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  const atEnd = (): boolean => cols.scrollLeft + cols.clientWidth >= cols.scrollWidth - 1;

  function centreRow(column: HTMLElement, row: Element): void {
    const at = row.getBoundingClientRect();
    const box = column.getBoundingClientRect();
    column.scrollTop += at.top - box.top - (box.height - at.height) / 2;
  }

  /** The newest column is the one to see. Call it last: any other scroll of the columns stops it. */
  function reveal(): void {
    for (const c of columns()) {
      const row = c.querySelector('.is-selected, .is-on-path');
      const at = row?.getBoundingClientRect();
      const box = c.getBoundingClientRect();
      if (at && (at.top < box.top || at.bottom > box.bottom)) centreRow(c, row!);
    }
    if (opening) {
      cols.scrollLeft = cols.scrollWidth;
      return;
    }
    revealing = !atEnd();
    cols.scrollTo?.({ left: cols.scrollWidth, behavior: jumpBehavior(cols) });
    if (revealTimer) clearTimeout(revealTimer);
    // The browser stops a smooth scroll when the page behind scrolls, as it does when a file opens.
    revealTimer = setTimeout(() => {
      if (revealing) cols.scrollLeft = cols.scrollWidth;
    }, REVEAL_MS);
  }

  // ---- names ------------------------------------------------------------------

  const canvas = doc.createElement('canvas');
  function measurer(label: HTMLElement): (text: string) => number {
    const context = canvas.getContext?.('2d');
    if (!context) return () => 0;
    const style = doc.defaultView!.getComputedStyle(label);
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return (text) => context.measureText(text).width;
  }

  function fitNames(scope: Element): void {
    const labels = Array.from(scope.querySelectorAll<HTMLElement>('[data-colb-name]'));
    // Read all widths before the first write.
    const room = labels.map((l) => l.clientWidth);
    labels.forEach((label, i) => {
      const name = label.dataset.colbName!;
      const text = cutMiddle(name, room[i], measurer(label));
      if (label.textContent !== text) label.textContent = text;
    });
  }

  function setWidth(wrap: HTMLElement, width: number): void {
    const next = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
    widths.set(wrap.dataset.colbKey!, next);
    wrap.style.setProperty('--sb-colb-width', `${next}px`);
    fitNames(wrap);
  }

  /** The width that shows every name of the column in full. 0: it has no names. */
  function fullWidth(wrap: HTMLElement): number {
    const labels = Array.from(wrap.querySelectorAll<HTMLElement>('[data-colb-name]'));
    // What a row needs besides its name, plus the name in full.
    const need = labels.map((label) => wrap.offsetWidth - label.clientWidth + measurer(label)(label.dataset.colbName!));
    return need.length ? Math.ceil(Math.max(...need)) + 2 : 0;
  }

  function fitNewColumns(): void {
    const wraps = Array.from(cols.querySelectorAll<HTMLElement>('.sb-colb-wrap'));
    const idOf = (wrap: HTMLElement): string => wrap.dataset.colbKey! + (wrap.dataset.colbKey === HEADINGS_KEY ? headingsOf : '');
    const shown = new Set(wraps.map(idOf));
    for (const id of fitted.keys()) if (!shown.has(id)) fitted.delete(id);
    const fresh = wraps.filter((w) => !widths.has(w.dataset.colbKey!) && !fitted.has(idOf(w)));
    const full = fresh.map(fullWidth);
    fresh.forEach((wrap, i) => {
      if (!full[i]) return;
      // A change mark that comes later must not cut the name.
      const mark = wrap.dataset.colbKey === HEADINGS_KEY || wrap.querySelector('.sb-tree-item-label + :not(.sb-colb-actions)') ? 0 : MARK_ROOM;
      const width = Math.max(MIN_FIT, Math.min(MAX_FIT, full[i] + mark));
      fitted.set(idOf(wrap), width);
      wrap.style.setProperty('--sb-colb-width', `${width}px`);
    });
  }

  function fitColumn(wrap: HTMLElement): void {
    const width = fullWidth(wrap);
    if (!width) return;
    setWidth(wrap, width);
    // Keep the edge in reach.
    wrap.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  // ---- moving around ------------------------------------------------------------

  function enter(folder: string, focusChild = false): void {
    dir = folder;
    cursor = folder;
    headingsOf = '';
    render();
    const list = peek(folder);
    if ((focusChild || narrow) && Array.isArray(list)) {
      const first = list.find((n) => !host.rows.isHidden(n));
      // In the one-column view a folder must not open by being selected.
      if (first) select(first.path);
    }
    focusCursor();
    reveal();
  }

  /** Selects a row. A folder shows its content in the next column, except in the one-column view. */
  function select(path: string, preview = true): void {
    if (previewTimer) clearTimeout(previewTimer);
    const node = nodeAt(path);
    const folder = node?.kind === 'dir';
    cursor = path;
    headingsOf = '';
    const next = folder && preview && !narrow ? path : parentDir(path);
    const wait = folder && preview && !narrow && !Array.isArray(peek(path));
    dir = wait ? parentDir(path) : next;
    render();
    focusCursor();
    if (!wait) return;
    previewTimer = setTimeout(() => {
      if (cursor !== path) return;
      dir = path;
      render();
      reveal();
    }, LOAD_DELAY_MS);
  }

  /** The file opens behind the columns, and a Markdown file shows its headings in the last column. */
  function openHere(path: string): void {
    if (isMarkdownFile(path)) showHeadings(path, 'row');
    else {
      select(path);
      showLast(path);
    }
    void Promise.resolve(host.open(path, null)).then(() => {
      // Unsaved text of the file is known only now.
      if (headingsOf === path && isMarkdownFile(path)) void loadHeadings(path);
      else render();
    });
  }

  /** The file selected, with its last column: the details, or the headings once they are read. */
  function showLast(path: string): void {
    cursor = path;
    dir = parentDir(path);
    headingsOf = path;
    headings = 'loading';
    render();
    reveal();
  }

  /** `focus`: the row of the file, or the first heading, or the focus stays where it is. */
  function showHeadings(path: string, focus: 'row' | 'heading' | 'none'): void {
    showLast(path);
    if (focus !== 'none') focusCursor();
    void loadHeadings(path).then(() => {
      if (headingsOf !== path) return;
      if (focus === 'heading') cols.querySelector<HTMLElement>('.sb-colb-heading')?.focus({ preventScroll: true });
      reveal();
    });
  }

  function goBack(): void {
    if (lastColumn()) {
      headingsOf = '';
      render();
    } else if (dir) {
      headingsOf = '';
      cursor = dir;
      dir = parentDir(dir);
      render();
    }
    focusCursor();
  }

  function activate(row: HTMLElement, newTab: boolean): void {
    const { openPath, toggleDir, colbSlug, colbHidden } = row.dataset;
    if (colbHidden !== undefined) {
      if (!shownHidden.delete(colbHidden)) shownHidden.add(colbHidden);
      render();
    } else if (colbSlug !== undefined) void host.open(headingsOf, colbSlug);
    else if (toggleDir !== undefined) enter(toggleDir);
    else if (openPath !== undefined) {
      if (newTab && host.openInNewTab) host.openInNewTab(openPath);
      else openHere(openPath);
    }
  }

  // ---- events -------------------------------------------------------------------
  function bindEvents(): void {
    cols.addEventListener('keydown', onKey);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !cols.contains(e.target as Node) && !(e.target as Element).closest('[role="menu"]')) onKey(e);
    });
    // The details have no menu of the folder: the browser's own stays, to copy their text.
    cols.addEventListener('contextmenu', (e) => {
      if ((e.target as Element).closest('[data-colb-details]')) e.stopPropagation();
    }, true);
    cols.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (handleCopyLinkClick(e, doc, host.files?.fileOp)) return;
      if (target.closest('input')) return;
      const retry = target.closest<HTMLElement>('[data-colb-retry]');
      if (retry) {
        read.delete(retry.dataset.colbRetry!);
        render();
        return;
      }
      const row = target.closest<HTMLElement>('.sb-colb-row');
      if (row) activate(row, wantsNewTab(e));
    });
    cols.addEventListener('auxclick', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('.sb-colb-row[data-open-path]');
      if (e.button !== 1 || !row) return;
      e.preventDefault();
      activate(row, true);
    });
    cols.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    cols.addEventListener('scroll', () => {
      if (atEnd()) revealing = false;
    }, { passive: true });
    for (const type of ['wheel', 'pointerdown', 'keydown']) {
      view.addEventListener(type, () => (revealing = opening = false), { passive: true, capture: true });
    }
    back.addEventListener('click', goBack);
    el.querySelector('.sb-colb-close')?.addEventListener('click', () => host.close?.());
    el.addEventListener('focusin', () => (hasFocus = true));
    el.addEventListener('focusout', (e) => {
      const next = e.relatedTarget as Node | null;
      if (next && !el.contains(next)) hasFocus = false;
    });
    cols.addEventListener('pointerdown', (e) => {
      const handle = (e.target as HTMLElement).closest<HTMLElement>('.sb-colb-resize');
      if (!handle || e.button !== 0) return;
      e.preventDefault();
      const wrap = handle.parentElement!;
      const start = e.clientX - wrap.getBoundingClientRect().width;
      const move = (ev: PointerEvent): void => setWidth(wrap, ev.clientX - start);
      const stop = (): void => {
        doc.removeEventListener('pointermove', move);
        doc.removeEventListener('pointerup', stop);
        doc.removeEventListener('pointercancel', stop);
      };
      doc.addEventListener('pointermove', move);
      doc.addEventListener('pointerup', stop);
      doc.addEventListener('pointercancel', stop);
    });
    cols.addEventListener('dblclick', (e) => {
      const handle = (e.target as HTMLElement).closest<HTMLElement>('.sb-colb-resize');
      if (handle) fitColumn(handle.parentElement!);
    });
  }

  function moveInColumn(row: HTMLElement, key: string): void {
    const column = row.closest('.sb-colb-col')!;
    const rows = rowsIn(column);
    const at = rows.indexOf(row);
    let next = -1;
    if (key === 'ArrowDown') next = Math.min(rows.length - 1, at + 1);
    else if (key === 'ArrowUp') next = Math.max(0, at - 1);
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = rows.length - 1;
    else {
      typed += key;
      if (typedTimer) clearTimeout(typedTimer);
      typedTimer = setTimeout(() => (typed = ''), 700);
      next = typeAheadIndex(rows.map((r) => r.querySelector<HTMLElement>('[data-colb-name]')?.dataset.colbName ?? ''), typed, at);
    }
    const target = rows[next];
    if (!target || target === row) return;
    const path = target.dataset.openPath ?? target.dataset.toggleDir;
    if (path !== undefined) return select(path);
    row.tabIndex = -1;
    target.tabIndex = 0;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'nearest' });
  }

  function goRight(row: HTMLElement): void {
    const { openPath, toggleDir } = row.dataset;
    if (toggleDir !== undefined) enter(toggleDir, true);
    else if (openPath !== undefined && isMarkdownFile(openPath)) showHeadings(openPath, 'heading');
  }

  function goLeft(row: HTMLElement): void {
    if (narrow || row.classList.contains('sb-colb-heading')) return goBack();
    const column = row.closest<HTMLElement>('[data-dir-children]')?.dataset.dirChildren;
    if (column) select(column);
  }

  /** True when the key was for the columns. */
  function handleKey(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement;
    if (e.key === 'Escape' && host.close) {
      // A pinned pane stays, and Escape must not clear its selection either.
      if (host.escapeCloses?.() !== false) host.close();
      return true;
    }
    const row = target.closest?.<HTMLElement>('.sb-colb-row');
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (!row) return false;
    if (e.key === 'ArrowRight') goRight(row);
    else if (e.key === 'ArrowLeft') goLeft(row);
    else if (e.key === 'Enter' || e.key === ' ') activate(row, false);
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || (e.key.length === 1 && !e.shiftKey) || /^[A-Z]$/.test(e.key)) {
      moveInColumn(row, e.key);
    } else return row.classList.contains('sb-colb-heading') && ['F2', 'Delete'].includes(e.key);
    return true;
  }

  // Added before file management, which would use Escape to clear the selection.
  const onKey = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.isComposing || manage?.isEditing() || !handleKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  bindEvents();

  /** Where to go after the reload that follows a rename, a new file or a paste. */
  let nextPlace: { dir: string; cursor: string; headingsOf: string } | null = null;

  /** Drawing can happen before the new file list is there, so the place waits for the reload. */
  async function fileOp(op: Parameters<ColumnFileActions['fileOp']>[0]) {
    const before = { dir, cursor, headingsOf };
    const result = await host.files!.fileOp(op);
    const made = result.paths?.[0];
    if (!made) return result;
    if (op.op === 'rename') {
      nextPlace = {
        dir: movedPath(before.dir, op.path, made),
        cursor: movedPath(before.cursor, op.path, made),
        headingsOf: movedPath(before.headingsOf, op.path, made),
      };
    } else if (op.op === 'newFile' || op.op === 'paste' || op.op === 'duplicate') {
      nextPlace = { dir: parentDir(made), cursor: made, headingsOf: '' };
    } else if (op.op === 'move' || op.op === 'copy') {
      // The columns stay where they are when the target already has one.
      const shown = columnDirs(before.dir).includes(op.targetDir);
      nextPlace = { dir: shown ? movedPath(before.dir, op.paths[0], made) : op.targetDir, cursor: made, headingsOf: '' };
    }
    return result;
  }

  const manage = host.files
    ? attachFileManagement({
        ...host.files,
        doc,
        hostEl: el,
        treeEl: cols,
        fileOp,
        reload: async () => {
          await host.files!.reload();
          invalidate();
          const place = nextPlace;
          nextPlace = null;
          if (place) ({ dir, cursor, headingsOf } = place);
          // A moved file that is open keeps its headings.
          if (place && cursor === host.activePath() && isMarkdownFile(cursor)) showHeadings(cursor, 'none');
          else render();
          // A delete takes the focused row and its dialog away.
          if (!doc.activeElement || doc.activeElement === doc.body) focusCursor();
        },
        selection,
        activePath: host.activePath,
        render,
        isExpanded: (folder) => columnDirs(dir).includes(folder),
        expandDir: (folder) => enter(folder),
        open: openHere,
        openInNewTab: host.openInNewTab,
        isPathHidden: (path) => {
          const node = nodeAt(path);
          return Boolean(node && host.rows.isHidden(node));
        },
        onToggleHide: (path) => {
          host.rows.toggleHidden(path);
          render();
        },
        dropAt: columnDropAt,
        hoverOpen: (folder) => {
          dir = folder;
          headingsOf = '';
          render();
          reveal();
        },
        onDrag: (dragging) => drag.change(dragging),
        dirAt: (target) => (target as HTMLElement | null)?.closest<HTMLElement>('[data-dir-children]')?.dataset.dirChildren ?? dir,
        menuBounds: () => ({ left: 0, top: 0, width: doc.defaultView!.innerWidth, height: doc.defaultView!.innerHeight }),
      })
    : null;

  const drag = attachColumnDrag(el, cols, {
    manage: () => manage,
    zone: () => host.dropZone?.() ?? null,
    ended() {
      // The dragged row was selected for the drag only.
      render();
      host.dragEnded?.();
    },
  });
  if (!manage) {
    // A read only list takes no files, and the browser must not open a dropped one.
    for (const type of ['dragover', 'drop']) el.addEventListener(type, (e) => e.preventDefault());
  }

  /** A row that lost the focus to a redraw gets it back, but not one that the user has left. */
  function forgetFocus(): void {
    if (!el.contains(doc.activeElement)) hasFocus = false;
  }

  function invalidate(): void {
    for (const folder of read.keys()) stale.add(folder);
  }

  function observeWidth(): ResizeObserver | null {
    if (typeof ResizeObserver !== 'function') return null;
    let width = 0;
    const made = new ResizeObserver(() => {
      const was = width;
      width = el.clientWidth;
      const next = width > 0 && width < NARROW;
      // Back from hidden, or from the one-column view, the scroll place is lost.
      const lost = width > 0 && (!was || (narrow && !next));
      if (next !== narrow) render();
      else if (!manage?.isEditing()) fitNames(cols);
      if (lost) reveal();
    });
    made.observe(el);
    return made;
  }
  const observer = observeWidth();

  return {
    el,
    show(folder) {
      opening = !cols.firstChild;
      narrow = el.clientWidth > 0 && el.clientWidth < NARROW;
      dir = folder;
      cursor = folder;
      headingsOf = '';
      render();
      focusCursor();
      reveal();
    },
    showFile(path) {
      opening = false;
      forgetFocus();
      if (cursor === path && headingsOf === path) return;
      narrow = el.clientWidth > 0 && el.clientWidth < NARROW;
      if (isMarkdownFile(path)) showHeadings(path, 'none');
      else showLast(path);
    },
    reloadHeadings(path) {
      if (headingsOf === path && isMarkdownFile(path)) void loadHeadings(path);
    },
    reloadDetails: () => details.invalidate(),
    busy: () => drag.active() || Boolean(manage?.isEditing()),
    refresh(reread) {
      forgetFocus();
      if (reread) {
        invalidate();
        if (isMarkdownFile(headingsOf)) void loadHeadings(headingsOf);
        details.invalidate();
      }
      render();
    },
    focus: focusCursor,
    destroy() {
      if (previewTimer) clearTimeout(previewTimer);
      if (typedTimer) clearTimeout(typedTimer);
      if (revealTimer) clearTimeout(revealTimer);
      observer?.disconnect();
      unwatchDetails?.();
      details.forget();
      drag.destroy();
      manage?.destroy();
      bars.destroy();
      el.remove();
    },
  };
}
