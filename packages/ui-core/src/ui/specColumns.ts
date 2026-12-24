/** The window that asks in which column each status goes. */
import type { BoardColumn, StatusRow, StatusSetup } from '../specBoard.ts';
import { iconSvg } from './icons.ts';

export interface SpecColumnsAnswer {
  /** The column of every listed status, by key. Null is Uncategorized. */
  columns: StatusSetup;
  /** The user pressed "Reset to defaults", so older choices go too. */
  reset: boolean;
}

type Area = BoardColumn | 'none';
/** In the order of the screen and of the arrow keys. */
const AREAS: readonly [Area, string][] = [
  ['none', 'Uncategorized'],
  ['open', 'Open'],
  ['progress', 'In progress'],
  ['closed', 'Closed'],
];

let dialogCount = 0;
let closeCurrent: (() => void) | null = null;

/** Shows the window inside `container`. Null on Cancel, Escape or a click outside: nothing is saved. */
export function showSpecColumns(container: HTMLElement, rows: readonly StatusRow[]): Promise<SpecColumnsAnswer | null> {
  closeCurrent?.();
  const doc = container.ownerDocument;
  const uid = `sb-columns-${++dialogCount}`;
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
  const box = make('div', 'sb-dialog sb-columns');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', `${uid}-title`);
  box.tabIndex = -1;

  const title = make('h2', 'sb-dialog-title', 'Columns');
  title.id = `${uid}-title`;
  const hint = make('p', 'sb-dialog-hint', 'Drag a status to a column, or click it and then a column. The left and right arrow keys move it too.');
  hint.id = `${uid}-hint`;
  const say = make('p', 'sb-sr-only');
  say.setAttribute('aria-live', 'polite');

  const columns = new Map<string, Area>(rows.map((row) => [row.key, row.column ?? 'none']));
  let reset = false;
  /** The selected status, and the one in a drag that started here. */
  let held: string | null = null;
  let dragged: string | null = null;

  const chips = rows.map((row) => {
    const button = make('button', 'sb-columns-status', `${row.label} (${row.count})`);
    button.type = 'button';
    button.draggable = true;
    button.setAttribute('data-status', row.key);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-describedby', hint.id);
    return { row, button };
  });
  const keyOf = new Map<EventTarget, string>(chips.map(({ row, button }) => [button, row.key]));
  /** The statuses as they show: area by area. */
  const inOrder = () => AREAS.flatMap(([area]) => chips.filter(({ row }) => columns.get(row.key) === area));

  const areas = AREAS.map(([area, name]) => {
    const node = make('div', 'sb-columns-col');
    node.setAttribute('data-column', area);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-labelledby', `${uid}-${area}`);
    const heading = make('h3', 'sb-columns-title');
    heading.id = `${uid}-${area}`;
    const icon = make('span', '');
    icon.setAttribute('data-spec-tone', area);
    icon.innerHTML = iconSvg(`state-${area}`, 16);
    heading.append(icon, make('span', '', name));
    const list = make('div', 'sb-columns-list');
    const empty = make('p', 'sb-dialog-hint', 'No statuses.');
    node.append(heading, list, empty);
    return { area, name, node, list, empty };
  });

  function select(key: string | null) {
    held = key;
    for (const { row, button } of chips) button.setAttribute('aria-pressed', String(row.key === held));
  }

  /** Puts every status in its area. */
  function place() {
    for (const { area, list, empty } of areas) {
      const own = chips.filter(({ row }) => columns.get(row.key) === area);
      for (const { button } of own) list.appendChild(button);
      empty.hidden = own.length > 0;
    }
  }
  place();

  function move(key: string, to: Area) {
    columns.set(key, to);
    select(null);
    place();
    const { row, button } = chips.find((chip) => chip.row.key === key)!;
    say.textContent = `${row.label} moved to ${areas.find((one) => one.area === to)!.name}`;
    button.focus();
  }

  const over = (node: HTMLElement | null) => {
    for (const one of areas) one.node.setAttribute('data-over', String(one.node === node));
  };

  for (const { area, node } of areas) {
    node.addEventListener('click', (e) => {
      const hit = keyOf.get(e.target!);
      if (held && columns.get(held) !== area) move(held, area);
      else if (hit !== undefined) select(held === hit ? null : hit);
    });
    node.addEventListener('dragover', (e) => {
      if (dragged === null) return;
      e.preventDefault();
      over(node);
    });
    node.addEventListener('dragleave', (e) => {
      if (!node.contains(e.relatedTarget as Node | null)) node.setAttribute('data-over', 'false');
    });
    node.addEventListener('drop', (e) => {
      if (dragged === null) return;
      e.preventDefault();
      const key = dragged;
      dragged = null;
      over(null);
      move(key, area);
    });
  }
  for (const { row, button } of chips) {
    button.addEventListener('dragstart', (e) => {
      dragged = row.key;
      // Firefox needs data to start a drag.
      e.dataTransfer?.setData('text/plain', row.label);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    button.addEventListener('dragend', () => {
      dragged = null;
      over(null);
    });
  }

  const body = make('div', 'sb-columns-areas');
  body.append(...areas.map((one) => one.node));
  const actions = make('div', 'sb-dialog-actions');
  const resetBtn = make('button', 'sb-dialog-btn is-secondary sb-columns-reset', 'Reset to defaults');
  const cancelBtn = make('button', 'sb-dialog-btn is-secondary', 'Cancel');
  const okBtn = make('button', 'sb-dialog-btn is-primary', 'Save');
  resetBtn.type = cancelBtn.type = okBtn.type = 'button';
  actions.append(resetBtn, cancelBtn, okBtn);
  box.append(title, ...(rows.length ? [hint, body] : [make('p', 'sb-dialog-message', 'No statuses found in these specs.')]), say, actions);
  backdrop.appendChild(box);

  return new Promise((resolve) => {
    let settled = false;
    const close = (answer: SpecColumnsAnswer | null) => {
      if (settled) return;
      settled = true;
      if (closeCurrent === cancel) closeCurrent = null;
      backdrop.remove();
      if (needsPosition) container.style.position = prevPosition;
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(answer);
    };
    const cancel = () => close(null);
    closeCurrent = cancel;

    resetBtn.addEventListener('click', () => {
      reset = true;
      for (const { row } of chips) columns.set(row.key, row.fallback ?? 'none');
      select(null);
      place();
      say.textContent = 'All statuses are back to their defaults.';
    });
    okBtn.addEventListener('click', () =>
      close({ columns: Object.fromEntries([...columns].map(([key, area]) => [key, area === 'none' ? null : area])), reset })
    );
    cancelBtn.addEventListener('click', cancel);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) cancel();
    });
    backdrop.addEventListener('keydown', (e) => {
      // Keys stay in the window.
      e.stopPropagation();
      const key = keyOf.get(e.target!);
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (key !== undefined && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const to = AREAS[AREAS.findIndex(([area]) => area === columns.get(key)) + (e.key === 'ArrowLeft' ? -1 : 1)];
        if (to) move(key, to[0]);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const stops: HTMLElement[] = [...inOrder().map((chip) => chip.button), resetBtn, cancelBtn, okBtn];
        const i = stops.indexOf(doc.activeElement as HTMLElement);
        const step = e.shiftKey ? -1 : 1;
        stops[i < 0 ? 0 : (i + step + stops.length) % stops.length].focus();
      }
    });

    container.appendChild(backdrop);
    (inOrder()[0]?.button ?? cancelBtn).focus();
  });
}
