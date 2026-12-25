/**
 * Picks one Markdown file or folder: a folder tree that turns into a flat list of results during a search.
 * It opens in place, below its button, so it cannot be cut off and does not close when the focus moves.
 */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { baseName, parentDir } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import { highlightHtml, isImeComposingEnter, middleTruncatePath } from './searchShared.ts';

export interface ExampleOption {
  path: string;
  kind: 'file' | 'folder';
  /** The title inside the file. */
  title?: string;
}

export type KindFilter = 'all' | 'file' | 'folder';

export interface PickerRow extends ExampleOption {
  depth: number;
  /** Null: nothing to open, as in the results of a search. */
  expanded: boolean | null;
}

const ROW_CAP = 200;

/** One collator for all rows: `localeCompare` makes a new one each time, and takes a second for 10,000 files. */
const byPath = new Intl.Collator('en', { numeric: true });
const compare = (a: ExampleOption, b: ExampleOption): number =>
  a.kind === b.kind ? byPath.compare(a.path, b.path) : a.kind === 'folder' ? -1 : 1;

/** The rows of the open folders below `base`. Folders come before files. */
export function treeRows(options: readonly ExampleOption[], open: ReadonlySet<string>, base = ''): PickerRow[] {
  const below = new Map<string, ExampleOption[]>();
  for (const option of options) {
    const list = below.get(parentDir(option.path));
    if (list) list.push(option);
    else below.set(parentDir(option.path), [option]);
  }
  const rows: PickerRow[] = [];
  const add = (dir: string, depth: number): void => {
    for (const option of (below.get(dir) ?? []).sort(compare)) {
      const expanded = option.kind === 'folder' ? open.has(option.path) : null;
      rows.push({ ...option, depth, expanded });
      if (expanded) add(option.path, depth + 1);
    }
  };
  add(base, 0);
  return rows;
}

/**
 * Each word must be somewhere in the path or the title. A match in the name or title comes before one in the folders
 * above. Between equal matches, files come first: a search for a folder name would else show only folders.
 */
export function searchRows(options: readonly ExampleOption[], query: string): PickerRow[] {
  const words = query.toLowerCase().replace(/\\/g, '/').split(/\s+/).filter(Boolean);
  const found: { option: ExampleOption; score: number }[] = [];
  for (const option of options) {
    const path = option.path.toLowerCase();
    const title = option.title?.toLowerCase() ?? '';
    if (!words.every((word) => path.includes(word) || title.includes(word))) continue;
    const name = baseName(path);
    // The end of a path is a pasted path.
    const score = name.startsWith(words[0]) || path.endsWith(`/${words[0]}`) || path === words[0] ? 0 : words.every((word) => name.includes(word) || title.includes(word)) ? 1 : 2;
    found.push({ option, score });
  }
  return found
    .sort((a, b) => a.score - b.score || Number(a.option.kind === 'folder') - Number(b.option.kind === 'folder') || a.option.path.length - b.option.path.length || compare(a.option, b.option))
    .map(({ option }) => ({ ...option, depth: 0, expanded: null }));
}

/** The folders to open first: those above the current pick, and a chain of folders that hold only one folder. */
export function firstOpenFolders(options: readonly ExampleOption[], current?: string, base = ''): Set<string> {
  const open = new Set<string>();
  for (let dir = parentDir(current ?? ''); dir; dir = parentDir(dir)) open.add(dir);
  for (let dir = base; ; ) {
    const inside = options.filter(({ path }) => parentDir(path) === dir);
    if (inside.length !== 1 || inside[0].kind !== 'folder') return open;
    dir = inside[0].path;
    open.add(dir);
  }
}

export interface ExamplePickerOptions {
  id: string;
  /** What the search field is for. */
  label: string;
  /** Picks a folder: the options have no files. */
  foldersOnly?: boolean;
  /** The folder to start in. All options are below it. */
  base?: string;
  /** Asked again on each draw: files can come in later. */
  options(): readonly ExampleOption[];
  /** Folders that the file list did not read, such as those that Git ignores. */
  unread: number;
  current?: string;
  /** A button above the list, for the most likely answer. */
  quick?: { label: string; title?: string; onPick(): void };
  onPick(option: ExampleOption): void;
  onClose(): void;
}

/** Makes the picker. Put `el` into the page, then call `start`. */
export function createExamplePicker(doc: Document, req: ExamplePickerOptions): { el: HTMLElement; start(): void; refresh(): void } {
  const el = doc.createElement('div');
  el.className = 'sb-sfp-picker';
  el.id = req.id;
  el.innerHTML =
    `<div class="sb-page-search">` +
    `<span class="sb-page-search-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
    `<input type="search" class="sb-page-search-input" role="combobox" aria-haspopup="tree" aria-expanded="true" aria-autocomplete="list" aria-controls="${req.id}-list" ` +
    `aria-label="${escapeHtml(req.label)}" placeholder="${req.foldersOnly ? 'Search folders…' : 'Search by name, title or folder…'}" autocomplete="off" spellcheck="false" />` +
    `</div>` +
    `<div class="sb-seg sb-sfp-picker-kinds" role="group" aria-label="Show" hidden>` +
    (['all', 'file', 'folder'] as const).map((kind) => `<button type="button" class="sb-seg-btn" data-kind="${kind}"></button>`).join('') +
    `</div>` +
    `<div class="sb-sfp-picker-list" id="${req.id}-list" role="tree" aria-label="${req.foldersOnly ? 'Folders' : 'Files and folders'}"></div>` +
    `<p class="sb-sfp-picker-note" role="status"></p>`;
  const input = el.querySelector('input')!;
  const list = el.querySelector<HTMLElement>('.sb-sfp-picker-list')!;
  const note = el.querySelector<HTMLElement>('.sb-sfp-picker-note')!;

  const kindsEl = el.querySelector<HTMLElement>('.sb-sfp-picker-kinds')!;
  const kindBtns = Array.from(kindsEl.querySelectorAll<HTMLButtonElement>('[data-kind]'));
  let kind: KindFilter = 'all';

  const { quick } = req;
  if (quick) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'sb-btn sb-btn-compact sb-sfp-picker-open';
    button.textContent = quick.label;
    button.title = quick.title ?? '';
    button.addEventListener('click', () => quick.onPick());
    kindsEl.before(button);
  }

  const open = firstOpenFolders(req.options(), req.current, req.base);
  let rows: PickerRow[] = [];
  /** The row that Enter picks. -1: none. */
  let active = -1;

  const rowHtml = (row: PickerRow, at: number, query: string): string => {
    const name = baseName(row.path);
    const dir = query ? parentDir(row.path) : '';
    // A search with more than one word marks nothing: the words can be far apart.
    const mark = (text: string): string => (query && !/\s/.test(query) ? highlightHtml(text, query) : escapeHtml(text));
    const title = row.title && row.title.toLowerCase() !== name.toLowerCase() ? `<span class="sb-sfp-picker-title">${mark(row.title)}</span>` : '';
    const arrow =
      row.expanded === null
        ? query ? '' : `<span class="sb-sfp-picker-arrow"></span>`
        : `<span class="sb-sfp-picker-arrow" data-toggle aria-hidden="true" title="${row.expanded ? 'Close' : 'Open'} folder">${iconSvg(row.expanded ? 'chevron-down' : 'chevron-right', 14)}</span>`;
    return (
      `<div class="sb-sfp-picker-row" role="treeitem" id="${req.id}-row-${at}" data-at="${at}" aria-level="${row.depth + 1}" aria-selected="${row.path === req.current}"` +
      `${row.expanded === null ? '' : ` aria-expanded="${row.expanded}"`} title="${escapeHtml(row.path)}" style="padding-inline-start: calc(${row.depth} * var(--space-16) + var(--space-6))">` +
      arrow +
      `<span class="sb-sfp-picker-icon${row.kind === 'folder' ? ' is-folder' : ''}" aria-hidden="true">${iconSvg(row.kind, 14)}</span>` +
      `<span class="sb-sfp-picker-text"><span class="sb-sfp-picker-name sb-truncate">${mark(name)}${title}</span>` +
      (dir ? `<span class="sb-sfp-picker-dir sb-truncate">${mark(middleTruncatePath(dir, 64))}</span>` : '') +
      `</span>` +
      `</div>`
    );
  };

  const setActive = (at: number, scroll = true): void => {
    list.querySelector('.is-active')?.classList.remove('is-active');
    active = at;
    const row = list.querySelector<HTMLElement>(`[data-at="${at}"]`);
    row?.classList.add('is-active');
    if (row) input.setAttribute('aria-activedescendant', row.id);
    else input.removeAttribute('aria-activedescendant');
    if (row && scroll) row.scrollIntoView({ block: 'nearest' });
  };

  /** `keep` is the path of the row to stay on. */
  const render = (keep?: string): void => {
    const query = input.value.trim();
    const options = req.options();
    const matches = query ? searchRows(options, query) : treeRows(options, open, req.base);
    const files = matches.filter((row) => row.kind === 'file').length;
    // Only a search has a filter: the tree needs its folders.
    kindsEl.hidden = !query || matches.length === 0 || Boolean(req.foldersOnly);
    for (const button of kindBtns) {
      const one = button.dataset.kind as KindFilter;
      button.setAttribute('aria-pressed', String(one === kind));
      button.textContent = one === 'all' ? `All ${matches.length}` : one === 'file' ? `Files ${files}` : `Folders ${matches.length - files}`;
    }
    const all = query && kind !== 'all' ? matches.filter((row) => row.kind === kind) : matches;
    // The current pick can be far down in a large folder.
    const at = keep ? all.findIndex(({ path }) => path === keep) : -1;
    rows = all.slice(0, Math.max(ROW_CAP, at + 1));
    list.innerHTML = rows.map((row, i) => rowHtml(row, i, query)).join('');
    list.hidden = rows.length === 0;
    input.setAttribute('aria-expanded', String(rows.length > 0));
    note.textContent =
      options.length === 0
        ? `There are no ${req.foldersOnly ? 'folders with ' : ''}Markdown files here.`
        : all.length === 0
          ? matches.length > 0
            ? `No ${kind === 'file' ? 'files' : 'folders'} match “${query}”.`
            : `No ${req.foldersOnly ? 'folder' : 'Markdown file or folder'} matches “${query}”.${req.unread > 0 ? ' Folders that Git ignores are not searched.' : ''}`
          : all.length > rows.length
            ? `${all.length - rows.length} more. Type to find them.`
            : '';
    setActive(query ? Math.min(0, rows.length - 1) : at);
  };

  kindsEl.addEventListener('mousedown', (e) => e.preventDefault());
  for (const button of kindBtns) {
    button.addEventListener('click', () => {
      kind = button.dataset.kind as KindFilter;
      render();
    });
  }

  const toggle = (row: PickerRow): void => {
    if (!open.delete(row.path)) open.add(row.path);
    const top = list.scrollTop;
    render(row.path);
    list.scrollTop = top;
  };

  // The search field keeps the focus, so the arrow keys work after a click on an arrow or the scrollbar.
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const row = rows[Number(target.closest<HTMLElement>('[data-at]')?.dataset.at ?? -1)];
    if (!row) return;
    if (target.closest('[data-toggle]')) toggle(row);
    else req.onPick({ path: row.path, kind: row.kind });
  });
  input.addEventListener('input', () => {
    render();
    list.scrollTop = 0;
    // The list can be longer now, and the save bar covers the bottom of the page.
    el.scrollIntoView({ block: 'nearest' });
  });
  input.addEventListener('keydown', (e) => {
    const row = rows[active];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length);
    } else if (row && row.expanded !== null && row.expanded === (e.key === 'ArrowLeft') && /^Arrow(Left|Right)$/.test(e.key)) {
      e.preventDefault();
      toggle(row);
    } else if (e.key === 'Enter') {
      // Never sends the form around it.
      e.preventDefault();
      if (row && !isImeComposingEnter(e)) req.onPick({ path: row.path, kind: row.kind });
    }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (input.value) {
      input.value = '';
      render(req.current);
    } else req.onClose();
  });

  return {
    el,
    start() {
      render(req.current);
      input.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest' });
    },
    refresh() {
      const at = rows[active]?.path;
      const top = list.scrollTop;
      render(at ?? req.current);
      const again = rows.findIndex(({ path }) => path === at);
      if (again >= 0) setActive(again, false);
      list.scrollTop = top;
    },
  };
}
