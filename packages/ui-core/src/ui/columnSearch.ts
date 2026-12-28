/**
 * The search box of the column browser, in the dropdown and in the pinned pane. It takes the place
 * of the title, with the folder that it searches as a label in the box. Typed text shows results in
 * place of the columns, limited to the folder that the columns have selected.
 */
import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { parsePasted } from '../pastedPath.ts';
import type { SearchScope, SuggestGroup, SuggestGroupKind, SuggestItem } from '../search.ts';
import type { ColumnBrowser } from './columnBrowser.ts';
import { baseName } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import {
  isImeComposingEnter,
  renderRecentSearchesHtml,
  SEARCH_DEBOUNCE_MS,
  type FolderBrowseOptions,
  type SearchStatus,
  type SuggestRow,
} from './searchShared.ts';
import { buildSuggestSections, mergeGroups, renderSearchFooterHtml, renderSuggestionsHtml } from './suggestList.ts';

export interface ColumnSearchHost {
  /** `within`: the folder that limits the search, '' for the whole workspace. */
  getSuggestions(query: string, within: string): SuggestGroup[];
  searchText?(query: string, within: string, signal: AbortSignal): Promise<SuggestGroup[]>;
  /** Direct children of a folder for browsing in the results (omit to disable folder expansion). */
  getFolderChildren?(dirPath: string): readonly FileTreeNode[] | undefined;
  loadFolderChildren?(dirPath: string): Promise<readonly FileTreeNode[]>;
  getScope(): SearchScope;
  setScope(scope: SearchScope): void;
  recentQueries(): readonly string[];
  recordQuery(query: string): void;
  onSelect(item: SuggestItem): void;
  onSelectInNewTab?(item: SuggestItem): void;
  /** A bookmark under the box: opens it, and gives what the columns show. Null: `onSelect` takes it. */
  openBookmarkInColumns?(item: SuggestItem): { path: string; isDir: boolean } | null;
  /** Open typed or pasted text that reads as a path. False: nothing to open, so search for it. */
  onOpenPath(path: string): boolean | void;
  /** What to suggest for while the text is a pasted link or breadcrumb. */
  cleanQuery?(query: string): string;
  onFullSearch?(query: string, withinPath?: string): void;
}

export interface ColumnSearch {
  focus(): void;
  /** Text is in the box: the columns and the scope must not change under it. */
  active(): boolean;
  /** Empties the box and shows the columns. */
  reset(): void;
  /** The columns have another folder selected. */
  setFolder(dir: string): void;
  destroy(): void;
}

/** Bookmarks offered beside the empty box. */
const QUICK_BOOKMARKS = 8;

let nextInstanceId = 1;

export function createColumnSearch(
  browser: ColumnBrowser,
  host: ColumnSearchHost,
  /** `picked`: something is opened. `cleared`: the columns are back. */
  opts: { rootName(): string; picked(): void; cleared(): void }
): ColumnSearch {
  const instId = nextInstanceId++;
  const listboxId = `sb-colb-results-${instId}`;
  const optionPrefix = `sb-colb-opt-${instId}`;
  const doc = browser.el.ownerDocument;

  const field = doc.createElement('div');
  field.className = 'sb-colb-field';
  field.innerHTML =
    `<span class="sb-addr-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
    `<span class="sb-colb-scope"><span class="sb-truncate"></span>` +
    `<button type="button" class="sb-colb-widen sb-icon-btn is-sm" aria-label="Search the whole workspace" title="Search the whole workspace">${iconSvg('close', 12)}</button></span>` +
    `<input type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${listboxId}" autocomplete="off" spellcheck="false" />`;
  const quick = doc.createElement('div');
  quick.className = 'sb-colb-quick';
  quick.hidden = true;
  const results = doc.createElement('div');
  results.id = listboxId;
  results.className = 'sb-colb-results';
  results.setAttribute('role', 'listbox');
  results.setAttribute('aria-label', 'Search results');
  results.hidden = true;

  const panel = browser.el.querySelector<HTMLElement>('.sb-colb-panel')!;
  const view = panel.querySelector<HTMLElement>('.sb-colb-view')!;
  const head = panel.querySelector<HTMLElement>('.sb-colb-head')!;
  // One row: Back (in a narrow panel), the box, Close.
  head.classList.add('is-search');
  head.querySelector('.sb-colb-title')!.after(field);
  head.prepend(panel.querySelector('.sb-colb-back')!);
  head.after(quick);
  view.after(results);
  const input = field.querySelector('input')!;
  const scopeEl = field.querySelector<HTMLElement>('.sb-colb-scope')!;
  const scopeName = scopeEl.querySelector('span')!;
  const widenBtn = field.querySelector<HTMLButtonElement>('.sb-colb-widen')!;

  /** The folder of the columns, and the one the typed text searches. */
  let folder = '';
  let within = '';
  let searching = false;
  let syncGroups: SuggestGroup[] = [];
  let asyncGroups: SuggestGroup[] = [];
  let flatRows: SuggestRow[] = [];
  let activeIndex = -1;
  let status: SearchStatus = 'idle';
  const expandedGroups = new Set<SuggestGroupKind>();
  const expandedFolders = new Set<string>();
  const loadingFolders = new Set<string>();
  const failedFolders = new Set<string>();
  let folderLoadSeq = 0;
  let searchSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let searchAbort: AbortController | null = null;

  /** Recent searches and bookmarks, in one row under the empty box. */
  let bookmarks: SuggestItem[] = [];
  function renderQuick(): void {
    bookmarks = (host.getSuggestions('', '').find((g) => g.kind === 'bookmarks')?.items ?? []).slice(0, QUICK_BOOKMARKS);
    const chips = bookmarks
      .map((item, i) => `<button type="button" class="sb-addr-recent-chip${item.missing ? ' is-missing' : ''}" data-bookmark="${i}" title="${escapeHtml(item.path)}">${escapeHtml(item.label)}</button>`)
      .join('');
    quick.innerHTML =
      renderRecentSearchesHtml(host.recentQueries()) +
      (chips ? `<div class="sb-addr-recents" role="group" aria-label="Bookmarks"><span class="sb-addr-recents-label">Bookmarks</span>${chips}</div>` : '');
    quick.hidden = searching || !quick.innerHTML;
  }

  /** The label of the box: the folder of the columns, or the one that the typed text searches. */
  function renderScope(): void {
    const dir = searching ? within : folder;
    const name = dir ? baseName(dir) : opts.rootName();
    scopeName.textContent = name;
    scopeEl.title = dir || name;
    widenBtn.hidden = !dir;
    input.placeholder = dir ? 'Search in this folder' : 'Search the whole workspace';
    input.setAttribute('aria-label', dir ? `Search in ${name}` : input.placeholder);
  }

  function clearPendingSearch(): void {
    if (searchTimer !== null) clearTimeout(searchTimer);
    searchTimer = null;
    searchAbort?.abort();
    searchAbort = null;
    searchSeq++;
  }

  function clearExpandedFolders(): void {
    expandedFolders.clear();
    loadingFolders.clear();
    failedFolders.clear();
    folderLoadSeq++;
  }

  function folderBrowse(): FolderBrowseOptions | undefined {
    if (!host.getFolderChildren) return undefined;
    return { expandedFolders, getFolderChildren: (dir) => host.getFolderChildren!(dir), loadingFolders, failedFolders };
  }

  function render(): void {
    const merged = mergeGroups(syncGroups, asyncGroups);
    const browse = folderBrowse();
    flatRows = buildSuggestSections(merged, expandedGroups, browse).flatMap((section) => section.rows);
    if (activeIndex >= flatRows.length) activeIndex = flatRows.length - 1;
    results.innerHTML =
      renderSuggestionsHtml(merged, activeIndex, optionPrefix, input.value, {
        status,
        folderSearch: true,
        expanded: expandedGroups,
        folderBrowse: browse,
      }) + renderSearchFooterHtml(host.getScope(), { showFullSearch: Boolean(host.onFullSearch) });
    updateActiveDescendant();
  }

  function updateActiveDescendant(): void {
    if (searching && activeIndex >= 0 && activeIndex < flatRows.length) {
      const optId = `${optionPrefix}-${activeIndex}`;
      input.setAttribute('aria-activedescendant', optId);
      results.querySelector<HTMLElement>(`#${optId}`)?.scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function setActiveIndex(next: number): void {
    activeIndex = next;
    results.querySelectorAll<HTMLElement>('.sb-addr-item').forEach((item) => {
      const on = Number(item.dataset.addrIdx) === activeIndex;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-selected', String(on));
    });
    updateActiveDescendant();
  }

  function refresh(): void {
    clearPendingSearch();
    expandedGroups.clear();
    clearExpandedFolders();
    const wanted = host.cleanQuery?.(input.value) ?? input.value;
    syncGroups = host.getSuggestions(wanted, within);
    asyncGroups = [];
    activeIndex = -1;
    status = 'idle';
    const trimmed = wanted.trim();
    if (!host.searchText || trimmed.length < 2) return render();
    const seq = ++searchSeq;
    status = 'searching';
    render();
    searchTimer = setTimeout(() => {
      searchTimer = null;
      searchAbort = new AbortController();
      host.searchText!(trimmed, within, searchAbort.signal).then(
        (extra) => {
          if (seq !== searchSeq) return;
          asyncGroups = extra;
          status = 'complete';
          render();
        },
        (err: unknown) => {
          // A cancelled search is neither a failure nor an empty result.
          if (seq !== searchSeq || (err as Error)?.name === 'AbortError') return;
          status = 'error';
          render();
        }
      );
    }, SEARCH_DEBOUNCE_MS);
  }

  /** Columns or results, by what is in the box. */
  function showResults(shown: boolean): void {
    if (shown === searching) return;
    searching = shown;
    // The columns keep their size while they are hidden, so that they come back as they were.
    if (shown) view.style.height = `${view.offsetHeight}px`;
    else view.style.height = '';
    browser.el.classList.toggle('is-searching', shown);
    results.hidden = !shown;
    input.setAttribute('aria-expanded', String(shown));
    if (shown) within = folder;
    renderScope();
    if (shown) {
      quick.hidden = true;
      return;
    }
    clearPendingSearch();
    clearExpandedFolders();
    updateActiveDescendant();
    results.innerHTML = '';
    renderQuick();
    opts.cleared();
  }

  function onInput(): void {
    showResults(input.value !== '');
    if (searching) refresh();
  }

  function setQuery(query: string): void {
    input.value = query;
    onInput();
    input.focus({ preventScroll: true });
  }

  function reset(): void {
    input.value = '';
    showResults(false);
    renderQuick();
  }

  /** Shows a folder of the results in the columns, which then limit the search to it. */
  function goTo(dir: string): void {
    within = dir;
    browser.show(dir);
    renderScope();
    input.focus({ preventScroll: true });
  }

  function select(item: SuggestItem, newTab = false): void {
    host.recordQuery(input.value);
    reset();
    opts.picked();
    if (newTab && host.onSelectInNewTab) host.onSelectInNewTab(item);
    else host.onSelect(item);
  }

  /** The columns stay open and go to the bookmark, when the app can show it there. */
  function pickBookmark(item: SuggestItem): void {
    const target = host.openBookmarkInColumns?.(item);
    if (!target) return select(item);
    if (target.isDir) browser.show(target.path);
    else browser.showFile(target.path);
  }

  const fileItem = (row: { path: string; label: string }): SuggestItem => ({
    group: 'files',
    id: `file:${row.path}`,
    label: row.label,
    path: row.path,
    kind: 'file',
    score: 0,
  });

  function expandGroup(kind: SuggestGroupKind): void {
    expandedGroups.add(kind);
    render();
  }

  function toggleFolder(expandKey: string, dirPath: string): void {
    if (!host.getFolderChildren) return;
    if (expandedFolders.delete(expandKey)) return render();
    expandedFolders.add(expandKey);
    if (host.getFolderChildren(dirPath) === undefined && host.loadFolderChildren && !loadingFolders.has(dirPath)) {
      loadingFolders.add(dirPath);
      failedFolders.delete(dirPath);
      const seq = folderLoadSeq;
      const done = (failed: boolean): void => {
        loadingFolders.delete(dirPath);
        if (seq !== folderLoadSeq) return;
        if (failed) failedFolders.add(dirPath);
        render();
      };
      host.loadFolderChildren(dirPath).then(() => done(false), () => done(true));
    }
    render();
  }

  function activateRow(row: SuggestRow): void {
    if (row.type === 'more') expandGroup(row.group);
    else if (row.type === 'tree-dir') toggleFolder(row.expandKey, row.path);
    else if (row.type === 'tree-file') select(fileItem(row));
    else select(row.item);
  }

  function enter(): void {
    const active = activeIndex >= 0 ? flatRows[activeIndex] : undefined;
    if (active) return activateRow(active);
    const q = input.value.trim();
    if (!q) return;
    const items = flatRows.flatMap((row) => (row.type === 'item' ? [row.item] : []));
    const exactFile = items.find((it) => it.group === 'files' && it.path === q);
    if (exactFile) return select(exactFile);
    const limit = within || undefined;
    reset();
    opts.picked();
    // Opened as a path, a link or a breadcrumb.
    if (parsePasted(q) && host.onOpenPath(q) !== false) return;
    host.recordQuery(q);
    if (host.onFullSearch) host.onFullSearch(q, limit);
    else if (items.length > 0) host.onSelect(items[0]);
    else host.onOpenPath(q);
  }

  input.addEventListener('input', onInput);
  // A bookmark or a search can be newer than the row under the box.
  input.addEventListener('focus', () => {
    if (!searching) renderQuick();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!isImeComposingEnter(e)) enter();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!searching) {
        if (e.key === 'ArrowDown') browser.focus();
      } else if (flatRows.length > 0) {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex(activeIndex < 0 && step < 0 ? flatRows.length - 1 : (activeIndex + step + flatRows.length) % flatRows.length);
      }
    }
  });
  // Escape empties the box first. With an empty box it goes on to the dropdown, which closes.
  const onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !searching || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    setQuery('');
  };
  for (const part of [field, quick, results]) part.addEventListener('keydown', onEscape);
  widenBtn.addEventListener('click', () => {
    goTo('');
    if (searching) refresh();
  });
  // A press on the icon or the label is a press on the box.
  field.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button, input')) input.focus({ preventScroll: true });
  });

  quick.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('.sb-addr-recent-chip');
    if (!chip) return;
    if (chip.dataset.bookmark !== undefined) pickBookmark(bookmarks[Number(chip.dataset.bookmark)]);
    else setQuery(chip.dataset.recentQuery ?? '');
  });

  // Keep the box focused until the click comes.
  results.addEventListener('mousedown', (e) => e.preventDefault());

  const rowAt = (target: HTMLElement): SuggestRow | undefined => {
    const option = target.closest<HTMLElement>('.sb-addr-item');
    return option ? flatRows[Number(option.dataset.addrIdx)] : undefined;
  };

  results.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const toggle = target.closest<HTMLElement>('.sb-addr-folder-toggle');
    if (toggle) {
      e.stopPropagation();
      const key = toggle.dataset.toggleDirKey;
      if (key) toggleFolder(key, toggle.dataset.toggleDirPath ?? '');
      return;
    }
    const folderSearch = target.closest<HTMLElement>('.sb-addr-folder-search');
    if (folderSearch) {
      e.stopPropagation();
      setQuery('');
      return goTo(folderSearch.dataset.folderPath ?? '');
    }
    const scope = target.closest('[data-scope-toggle]');
    if (scope) {
      host.setScope(scope.getAttribute('aria-checked') === 'true' ? 'spec' : 'full');
      return refresh();
    }
    if (target.closest('.sb-addr-view-all')) {
      const q = input.value.trim();
      const limit = within || undefined;
      if (q) host.recordQuery(q);
      reset();
      opts.picked();
      host.onFullSearch?.(q, limit);
      return;
    }
    const row = rowAt(target);
    if (row) activateRow(row);
  });

  results.addEventListener('auxclick', (e) => {
    const target = e.target as HTMLElement;
    if (e.button !== 1 || target.closest('.sb-addr-folder-toggle, .sb-addr-folder-search')) return;
    const row = rowAt(target);
    const item = row?.type === 'tree-file' ? fileItem(row) : row?.type === 'item' && row.item.kind !== 'dir' ? row.item : null;
    if (!item) return;
    e.preventDefault();
    e.stopPropagation();
    select(item, true);
  });

  return {
    focus: () => input.focus({ preventScroll: true }),
    active: () => searching,
    reset,
    setFolder(dir) {
      folder = dir;
      renderScope();
    },
    destroy() {
      clearPendingSearch();
      clearExpandedFolders();
    },
  };
}
