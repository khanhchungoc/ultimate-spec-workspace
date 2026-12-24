/** The window that asks which folders hold initiatives, epics, features or stories. */
import { levelTally, type LevelChoice, type LevelChoices, type LevelRow } from '../specClues.ts';
import type { SpecItem } from '../specBoard.ts';
import { iconSvg } from './icons.ts';

/**
 * `ask` is for folders with weak clues. `setup` is for folders without any. `change` shows the saved choices,
 * and a folder can go back to automatic.
 */
export type LevelsMode = 'ask' | 'setup' | 'change';

export interface SpecLevelsRequest {
  rows: readonly LevelRow[];
  mode: LevelsMode;
  /** The items that these choices would show. */
  count(choices: LevelChoices): Promise<readonly SpecItem[]>;
}

export interface SpecLevelsAnswer {
  choices: LevelChoices;
  /** How many items the folder shows with them. */
  found: number;
}

const LEVELS: readonly [LevelChoice, string][] = [
  ['initiative', 'Initiatives'],
  ['epic', 'Epics'],
  ['feature', 'Features'],
  ['story', 'Stories'],
  ['ignore', 'Ignore'],
];
const TOP = 'Top-level files';
const PLURAL = { initiative: 'initiatives', epic: 'epics', feature: 'features', story: 'stories' };
/** Milliseconds after the last change before the count runs. */
const WAIT = 200;
/** More folders than this get a name filter. */
const FILTER_FROM = 16;

interface Folder {
  path: string;
  /** The part of the path below the folder above. Folders with nothing to ask and one subfolder are joined with it. */
  name: string;
  depth: number;
  row: LevelRow | null;
  above: Folder | null;
  below: Folder[];
}

/** The rows with the folders above them, in the order of a file tree. The top-level files come last. */
function folderTree(rows: readonly LevelRow[]): Folder[] {
  const make = (path: string, row: LevelRow | null): Folder => ({ path, name: '', depth: 0, row, above: null, below: [] });
  const root = make('', null);
  const byPath = new Map<string, Folder>([['', root]]);
  const at = (path: string): Folder => {
    let folder = byPath.get(path);
    if (!folder) {
      byPath.set(path, (folder = make(path, null)));
      at(path.slice(0, Math.max(0, path.lastIndexOf('/')))).below.push(folder);
    }
    return folder;
  };
  for (const row of rows) if (row.folder) at(row.folder).row = row;
  const out: Folder[] = [];
  const add = (folder: Folder, above: Folder | null): void => {
    while (!folder.row && folder.below.length === 1) folder = folder.below[0];
    folder.above = above;
    folder.depth = above ? above.depth + 1 : 0;
    folder.name = above ? folder.path.slice(above.path.length + 1) : folder.path;
    out.push(folder);
    addAll(folder, folder);
  };
  const addAll = (folder: Folder, above: Folder | null): void =>
    folder.below.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true })).forEach((one) => add(one, above));
  addAll(root, null);
  const top = rows.find((row) => !row.folder);
  if (top) out.push({ ...make('', top), name: TOP });
  return out;
}

let dialogCount = 0;
let closeCurrent: (() => void) | null = null;

/** Shows the window inside `container`. Null on Cancel, Escape or a click outside: nothing is saved. */
export function showSpecLevels(container: HTMLElement, req: SpecLevelsRequest): Promise<SpecLevelsAnswer | null> {
  closeCurrent?.();
  const doc = container.ownerDocument;
  const uid = `sb-levels-${++dialogCount}`;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const prevPosition = container.style.position;
  const needsPosition = (doc.defaultView?.getComputedStyle(container).position ?? 'static') === 'static';
  if (needsPosition) container.style.position = 'relative';

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  const backdrop = make('div', 'sb-dialog-backdrop');
  const box = make('div', 'sb-dialog sb-levels');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', `${uid}-title`);
  box.tabIndex = -1;

  const change = req.mode === 'change';
  const title = make('h2', 'sb-dialog-title', change ? 'Change levels' : req.mode === 'setup' ? 'Set up specs' : 'Open as Specs');
  title.id = `${uid}-title`;
  const message = make('p', 'sb-dialog-message', req.rows.length ? 'What does each folder hold?' : 'There are no folders to set up.');
  const list = make('ul', 'sb-levels-list');

  const folders = folderTree(req.rows);
  /** Open folders. A long list starts with only the way to the folders that hold specs. */
  const open = new Set<Folder>();
  for (const folder of folders) {
    if (req.rows.length >= FILTER_FROM && !folder.row?.guess && !folder.row?.saved) continue;
    for (let up = folder.above; up; up = up.above) open.add(up);
  }
  const entries = folders.map((folder, i) => {
    const { row, name, path } = folder;
    const item = make('li', row ? 'sb-levels-row' : 'sb-levels-group');
    item.style.paddingLeft = `calc(${folder.depth} * var(--space-16))`;
    const arrow = folder.below.length > 0 ? make('button', 'sb-levels-arrow') : null;
    if (arrow) {
      arrow.type = 'button';
      arrow.setAttribute('aria-label', `Folders in ${path}`);
      arrow.addEventListener('click', () => {
        if (!open.delete(folder)) open.add(folder);
        showRows();
      });
    }
    const about = make('div', 'sb-levels-about');
    about.id = `${uid}-row-${i}`;
    about.append(
      make('div', 'sb-levels-folder', name),
      ...(row ? [make('div', 'sb-dialog-hint', `${row.files} ${row.files === 1 ? 'file' : 'files'}${row.examples.length ? `: ${row.examples.join(', ')}` : ''}`)] : [])
    );
    about.title = [path, ...(row?.examples ?? [])].filter(Boolean).join('\n');
    item.append(arrow ?? make('span', 'sb-levels-arrow'), about);
    list.appendChild(item);
    if (!row) return { folder, item, arrow, select: null };
    const select = make('select', 'sb-levels-select');
    select.setAttribute('aria-label', `Level for ${row.folder || TOP}`);
    select.setAttribute('aria-describedby', about.id);
    // In a set-up, a folder without a guess starts as "Not specs", which saves nothing.
    const unknown = req.mode === 'setup' && !row.guess && !row.saved;
    const auto: [LevelChoice, string][] = change
      ? [['auto', row.guess && !row.saved ? `Automatic (${PLURAL[row.guess]})` : 'Automatic']]
      : unknown
        ? [['auto', 'Not specs']]
        : [];
    // "Ignore" for the top-level files would hide all files.
    const levels = unknown || !row.folder ? LEVELS.filter(([value]) => value !== 'ignore') : LEVELS;
    for (const [value, label] of [...auto, ...levels]) {
      const option = make('option', '', label);
      option.value = value;
      select.appendChild(option);
    }
    select.value = change ? (row.saved ?? 'auto') : (row.saved ?? row.guess ?? (unknown ? 'auto' : 'story'));
    item.append(select);
    return { folder, item, arrow, select };
  });
  const selects = entries.flatMap(({ folder, select }) => (select ? [{ folder: folder.path, select }] : []));

  const filter = req.rows.length >= FILTER_FROM ? make('input', 'sb-levels-filter') : null;
  if (filter) {
    filter.type = 'search';
    filter.placeholder = 'Filter folders';
    filter.setAttribute('aria-label', 'Filter folders');
    filter.addEventListener('input', () => showRows());
  }

  /** The filter shows each match with the folders above it. Without it, closed folders hide what is below. */
  function showRows(): void {
    const text = filter?.value.trim().toLowerCase() ?? '';
    const found = new Set<Folder>();
    for (const folder of text ? folders : []) {
      if (!folder.row || !(folder.path || TOP).toLowerCase().includes(text)) continue;
      for (let up: Folder | null = folder; up; up = up.above) found.add(up);
    }
    const isShown = ({ above }: Folder): boolean => !above || (open.has(above) && isShown(above));
    for (const { folder, item, arrow } of entries) {
      item.hidden = text ? !found.has(folder) : !isShown(folder);
      if (!arrow) continue;
      const isOpen = text ? folder.below.some((one) => found.has(one)) : open.has(folder);
      arrow.disabled = text !== '';
      arrow.setAttribute('aria-expanded', String(isOpen));
      arrow.innerHTML = iconSvg(isOpen ? 'chevron-down' : 'chevron-right', 14);
    }
  }
  showRows();

  const status = make('p', 'sb-levels-count');
  status.id = `${uid}-count`;
  status.setAttribute('role', 'status');
  const actions = make('div', 'sb-dialog-actions');
  const cancelBtn = make('button', 'sb-dialog-btn is-secondary', 'Cancel');
  const okBtn = make('button', 'sb-dialog-btn is-primary', change ? 'Save' : 'Open as Specs');
  cancelBtn.type = okBtn.type = 'button';
  okBtn.setAttribute('aria-describedby', status.id);
  actions.append(cancelBtn, okBtn);
  box.append(title, message, ...(filter ? [filter] : []), list, status, actions);
  backdrop.appendChild(box);

  const choices = (): LevelChoices => Object.fromEntries(selects.map((row) => [row.folder, row.select.value as LevelChoice]));
  const allIgnored = (): boolean => selects.length > 0 && selects.every((row) => row.select.value === 'ignore');

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Counts changes, so that an old count is not shown. */
    let asked = 0;
    let found = 0;
    let counted: Promise<void> = Promise.resolve();

    const setBlocked = (blocked: boolean) => okBtn.setAttribute('aria-disabled', String(blocked));

    async function recount() {
      timer = null;
      const mine = asked;
      let items: readonly SpecItem[] | null = null;
      try {
        items = await req.count(choices());
      } catch {
        // The levels can still be saved.
      }
      if (mine !== asked || settled) return;
      found = items?.length ?? 0;
      const ignored = allIgnored();
      status.textContent = !items
        ? 'Could not count the specs.'
        : items.length > 0
          ? levelTally(items)
          : ignored
            ? 'These folders are ignored. No specs will show.'
            : req.mode === 'setup' && selects.every((row) => row.select.value === 'auto')
              ? 'Choose what a folder holds.'
              : 'No specs found with these choices.';
      // "Change levels" can always save, for example to go back to automatic.
      setBlocked(Boolean(items) && found === 0 && !ignored && !change);
    }

    function changed(wait: number) {
      asked++;
      if (timer) clearTimeout(timer);
      if (!status.textContent) status.textContent = 'Counting…';
      if (!change) okBtn.textContent = allIgnored() ? 'Save' : 'Open as Specs';
      timer = setTimeout(() => (counted = recount()), wait);
    }

    const close = (answer: SpecLevelsAnswer | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (closeCurrent === cancel) closeCurrent = null;
      backdrop.remove();
      if (needsPosition) container.style.position = prevPosition;
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(answer);
    };
    const cancel = () => close(null);
    closeCurrent = cancel;

    async function submit() {
      // Count the latest choices first.
      for (let mine = -1; mine !== asked && !settled; ) {
        mine = asked;
        if (timer) {
          clearTimeout(timer);
          counted = recount();
        }
        await counted;
      }
      if (okBtn.getAttribute('aria-disabled') !== 'true') close({ choices: choices(), found });
    }

    for (const { select } of selects) select.addEventListener('change', () => changed(WAIT));
    okBtn.addEventListener('click', () => void submit());
    cancelBtn.addEventListener('click', cancel);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) cancel();
    });
    backdrop.addEventListener('keydown', (e) => {
      // Arrow keys and typing stay with the selects.
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter' && e.target !== cancelBtn && !entries.some(({ arrow }) => arrow && arrow === e.target)) {
        e.preventDefault();
        if (e.target !== filter) void submit();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const stops: HTMLElement[] = [
          ...(filter ? [filter] : []),
          ...entries.flatMap(({ item, arrow, select }) => (item.hidden ? [] : [arrow?.disabled ? null : arrow, select].filter((el) => el !== null))),
          cancelBtn,
          okBtn,
        ];
        const i = stops.indexOf(doc.activeElement as HTMLElement);
        const step = e.shiftKey ? -1 : 1;
        stops[i < 0 ? 0 : (i + step + stops.length) % stops.length].focus();
      }
    });

    container.appendChild(backdrop);
    setBlocked(!change);
    changed(0);
    (filter ?? selects[0]?.select ?? cancelBtn).focus();
  });
}
