/** The window that asks which folders hold initiatives, epics, features or stories. */
import { levelTally, type LevelChoice, type LevelChoices, type LevelRow } from '../specClues.ts';
import type { SpecItem } from '../specBoard.ts';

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

  const selects = req.rows.map((row, i) => {
    const item = make('li', 'sb-levels-row');
    const about = make('div', 'sb-levels-about');
    about.id = `${uid}-row-${i}`;
    about.append(
      make('div', 'sb-levels-folder', row.folder || TOP),
      make('div', 'sb-dialog-hint', `${row.files} ${row.files === 1 ? 'file' : 'files'}: ${row.examples.join(', ')}`)
    );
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
    item.append(about, select);
    list.appendChild(item);
    return { folder: row.folder, item, select };
  });

  const filter = req.rows.length >= FILTER_FROM ? make('input', 'sb-levels-filter') : null;
  if (filter) {
    filter.type = 'search';
    filter.placeholder = 'Filter folders';
    filter.setAttribute('aria-label', 'Filter folders');
    filter.addEventListener('input', () => {
      const text = filter.value.trim().toLowerCase();
      for (const row of selects) row.item.hidden = !(row.folder || TOP).toLowerCase().includes(text);
    });
  }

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
      } else if (e.key === 'Enter' && e.target !== cancelBtn) {
        e.preventDefault();
        if (e.target !== filter) void submit();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const stops: HTMLElement[] = [
          ...(filter ? [filter] : []),
          ...selects.flatMap((row) => (row.item.hidden ? [] : [row.select])),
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
