/**
 * The story map of the Home page: one row for each epic, one small tile for each story.
 * It is an overview, so it has no levels to open: that is what the board is for.
 */
import { SPEC_LEVELS, type SpecItem, type SpecLevel } from '../specBoard.ts';
import {
  ALL_SPECS, STORY_STATES, canPin, mapRows, newestTime, storyState,
  type SpecModel, type SpecTimes, type StoryMapRow, type StoryState,
} from '../specView.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { specChange } from './boardCardParts.ts';
import { formatCompactMtime, type FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';
import { pinButtonHtml } from './pinButton.ts';

export interface StoryMapData {
  specs: SpecModel;
  /** Marked files, by path. */
  changes: ReadonlyMap<string, FileChangeState>;
  times: SpecTimes;
  /** Undefined if this workspace cannot save pins. */
  togglePin?: (key: string) => void;
}

const MAX_ROWS = 8;
/** Per row. The rest is on the board. */
const MAX_SHEETS = 120;
const MAX_CHANGED = 5;

const STATE_LABEL: Readonly<Record<StoryState, string>> = {
  closed: 'Closed', progress: 'In progress', open: 'Open', other: 'Other',
};
const PLURAL: Readonly<Record<SpecLevel, string>> = {
  initiative: 'initiatives', epic: 'epics', feature: 'features', story: 'stories',
};
const count = (n: number, level: SpecLevel): string => `${n} ${n === 1 ? level : PLURAL[level]}`;

/**
 * A solid, upright tile. The shape also tells the state, so color is not the only sign: half full is in progress.
 * A dot on the corner means changed.
 */
function sheetSvg(state: StoryState, changed: boolean, small: boolean): string {
  const r = small ? 6 : 5;
  const ink = state === 'closed' && !small ? 'M7.5 17.5l4 4 7-8' : '';
  return (
    `<svg class="sb-sheet is-${state}${small ? ' is-small' : ''}" viewBox="0 0 26 34" aria-hidden="true"><rect class="sb-sheet-page" width="26" height="34" rx="${r}"/>` +
    (state === 'progress' ? `<path class="sb-sheet-half" d="M0 17H26V${34 - r}a${r} ${r} 0 0 1-${r} ${r}H${r}a${r} ${r} 0 0 1-${r}-${r}z"/>` : '') +
    (ink ? `<path class="sb-sheet-ink" d="${ink}"/>` : '') +
    (changed ? `<circle class="sb-sheet-dot" cx="${small ? 23 : 24}" cy="${small ? 3 : 2}" r="${small ? 7.5 : 5}"/>` : '') +
    `</svg>`
  );
}

/** The size of the project, such as "2 epics, 7 stories". The legend of the map counts the statuses. */
export function specFactsText(specs: SpecModel): string {
  const items = [...specs.items.values()];
  return SPEC_LEVELS.flatMap((level) => {
    const n = items.filter((item) => item.level === level).length;
    return n > 0 || level === 'story' ? [count(n, level)] : [];
  }).join(', ');
}

/** `allRows` shows every row, not only the first ones. */
export function storyMapHtml({ specs, changes, times, togglePin }: StoryMapData, allRows = false): string {
  const { level, rows } = mapRows(specs, times);
  const visible = allRows ? rows : rows.slice(0, MAX_ROWS);
  const order = visible.some((row) => row.item && specs.pinned.has(row.item.key)) ? 'Pinned first, then latest change' : 'Latest change first';
  const pin = (item: SpecItem | null): string =>
    togglePin && item && canPin(specs, item) && specChange(specs, changes, item)?.kind !== 'deleted'
      ? pinButtonHtml(specs, item, `data-home-action="toggle-pin" data-key="${escapeHtml(item.key)}"`)
      : '';
  const stories = specs.all.stories;
  const states = new Map(stories.map((story) => [story, storyState(specs, story)]));
  const total = (state: StoryState): number => stories.filter((story) => states.get(story) === state).length;
  const changed = stories.filter((story) => specChange(specs, changes, story)).length;
  const size = stories.length <= 15 ? 'large' : stories.length <= 120 ? 'medium' : 'small';
  const step = Math.min(12, 400 / Math.max(1, stories.length));
  let n = 0;

  const sheet = (story: SpecItem): string => {
    const state = states.get(story)!;
    const change = specChange(specs, changes, story);
    const more = [specs.shortIds.get(story.key), story.status.trim() || 'No status', change ? 'changed' : ''].filter(Boolean).join(', ');
    // One Tab stop for the whole map. The arrow keys go from sheet to sheet.
    const tab = n === 0 ? 0 : -1;
    return (
      `<button type="button" class="sb-home-sheet" data-home-action="open-spec" data-key="${escapeHtml(story.key)}" data-more="${escapeHtml(more)}" ` +
      `aria-label="${escapeHtml(`${story.title}, ${more}`)}" tabindex="${tab}" style="--sheet-delay:${Math.round(n++ * step)}ms">${sheetSvg(state, Boolean(change), size === 'small')}</button>`
    );
  };
  const rowHtml = (row: StoryMapRow): string => {
    const sorted = STORY_STATES.flatMap((state) => row.stories.filter((story) => states.get(story) === state));
    const closed = sorted.filter((story) => states.get(story) === 'closed').length;
    const facts = sorted.length === 0
      ? ''
      : !level || sorted.every((story) => states.get(story) === 'other')
        ? count(sorted.length, 'story')
        : `${closed} of ${sorted.length} closed`;
    const detail = [facts, row.above && `in ${row.above}`].filter(Boolean).join(', ');
    const newest = level && row.item ? newestTime(specs, row.item, times) : 0;
    const scope = escapeHtml(row.item?.key ?? ALL_SPECS);
    const extra = sorted.length - MAX_SHEETS;
    return (
      `<li class="sb-home-map-row"><div class="sb-home-map-head"><button type="button" class="sb-home-map-name" data-home-action="open-board" data-scope="${scope}" title="${escapeHtml(row.title)}">` +
      `<span class="sb-home-map-title">${escapeHtml(row.title)}</span><span class="sb-home-map-detail">${escapeHtml(detail)}</span></button>${pin(row.item)}</div>` +
      `<div class="sb-home-sheets" role="group" aria-label="${escapeHtml(`Stories of ${row.title}`)}">` +
      (sorted.slice(0, MAX_SHEETS).map(sheet).join('') || '<span class="sb-home-map-detail">No stories yet</span>') +
      (extra > 0 ? `<button type="button" class="sb-home-section-action" data-home-action="open-board" data-scope="${scope}">+${extra} more</button>` : '') +
      `</div><span class="sb-home-map-time">${escapeHtml(formatCompactMtime(newest))}</span></li>`
    );
  };

  const noStatus = stories.length > 0 && total('other') === stories.length;
  const legend = [
    ...(noStatus ? [] : STORY_STATES.filter((state) => total(state) > 0).map((state) => `<li>${sheetSvg(state, false, true)}${STATE_LABEL[state]} ${total(state)}</li>`)),
    ...(changed > 0 ? [`<li>${sheetSvg(noStatus ? 'other' : 'open', true, true)}Changed ${changed}</li>`] : []),
  ].join('');
  return (
    `<section class="sb-home-section" aria-label="Story map"><div class="sb-home-section-head">` +
    `<h2 class="sb-home-section-title">Story map${level && times.size > 0 ? ` <span class="sb-home-map-order">${order}</span>` : ''}</h2>` +
    `<button type="button" class="sb-home-open-board" data-home-action="open-board" data-scope="${ALL_SPECS}">${iconSvg('board', 16)}Open board</button></div>` +
    `<ul class="sb-home-list sb-home-map is-${size}">${visible.map(rowHtml).join('')}</ul>` +
    (rows.length > MAX_ROWS
      ? `<button type="button" class="sb-home-section-action sb-home-more" data-home-action="toggle-rows" aria-expanded="${allRows}">${allRows ? 'Show fewer' : `Show all ${rows.length} ${PLURAL[level ?? 'story']}`}</button>`
      : '') +
    (legend ? `<ul class="sb-home-list sb-home-legend">${legend}</ul>` : '') +
    (noStatus ? '<p class="sb-home-empty">These stories have no status that the app knows, so the map shows only what exists and what changed.</p>' : '') +
    `</section>`
  );
}

/** The specs with a change mark, newest first. Empty if nothing changed. */
export function changedSpecsHtml({ specs, changes, times }: StoryMapData): string {
  const time = (item: SpecItem): number => (item.path && times.get(item.path)) || 0;
  const changed = [...specs.items.values()].filter((item) => specChange(specs, changes, item)).sort((a, b) => time(b) - time(a));
  if (changed.length === 0) return '';
  const rows = changed.slice(0, MAX_CHANGED).map((item) => {
    const icon = item.level === 'story'
      ? sheetSvg(storyState(specs, item), true, true)
      : `<span class="sb-home-item-icon" data-spec-tone="${item.level}" aria-hidden="true">${iconSvg(`spec-${item.level}`, 15)}</span>`;
    const label = [specs.shortIds.get(item.key), item.title].filter(Boolean).join(' ');
    const deleted = specChange(specs, changes, item)?.kind === 'deleted';
    return (
      `<li><button type="button" class="sb-home-file-row" data-home-action="open-spec" data-key="${escapeHtml(item.key)}" title="${escapeHtml(item.path ?? '')}">${icon}` +
      `<span class="sb-home-row-label sb-truncate">${escapeHtml(label)}</span><span class="sb-home-row-detail sb-truncate">${deleted ? 'Deleted' : escapeHtml(formatCompactMtime(time(item)))}</span></button></li>`
    );
  });
  const more = changed.length - rows.length;
  return (
    `<section class="sb-home-section" aria-label="Changed specs"><div class="sb-home-section-head"><h2 class="sb-home-section-title">Changed specs</h2></div>` +
    `<ul class="sb-home-list">${rows.join('')}</ul>` +
    (more > 0 ? `<button type="button" class="sb-home-section-action sb-home-more" data-home-action="open-board" data-scope="${ALL_SPECS}">${more} more on the board</button>` : '') +
    `</section>`
  );
}

/** Arrow keys between the sheets, and the label of the sheet under the pointer or with the focus. */
export function bindStoryMap(container: HTMLElement, titleOf: (key: string) => string): () => void {
  let tip: HTMLElement | null = null;
  const sheetAt = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.('.sb-home-sheet') as HTMLElement | null;

  function hideTip() {
    tip?.remove();
    tip = null;
  }
  function showTip(e: Event) {
    hideTip();
    const sheet = sheetAt(e.target);
    if (!sheet) return;
    tip = sheet.ownerDocument.createElement('div');
    tip.className = 'sb-home-tip';
    // The sheet has the same text as its label.
    tip.setAttribute('aria-hidden', 'true');
    // The top layer, so that no panel cuts it off.
    tip.setAttribute('popover', 'manual');
    const title = sheet.ownerDocument.createElement('b');
    title.textContent = titleOf(sheet.dataset.key ?? '');
    tip.append(title, sheet.dataset.more ?? '');
    container.append(tip);
    tip.showPopover?.();
    const at = sheet.getBoundingClientRect();
    const own = tip.getBoundingClientRect();
    const left = Math.min(at.left, sheet.ownerDocument.documentElement.clientWidth - own.width - 8);
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${at.top - own.height - 8 > 0 ? at.top - own.height - 8 : at.bottom + 8}px`;
  }
  function onKeydown(e: Event) {
    const { key } = e as KeyboardEvent;
    if (key === 'Escape') hideTip();
    const now = sheetAt(e.target);
    if (!now || (e as KeyboardEvent).altKey || (e as KeyboardEvent).ctrlKey || (e as KeyboardEvent).metaKey) return;
    const rows = [...container.querySelectorAll('.sb-home-sheets')]
      .map((row) => [...row.querySelectorAll<HTMLElement>('.sb-home-sheet')])
      .filter((row) => row.length > 0);
    const all = rows.flat();
    const r = rows.findIndex((row) => row.includes(now));
    const inRow = (row: HTMLElement[] | undefined) => row?.[Math.min(rows[r].indexOf(now), row.length - 1)];
    const next = {
      ArrowRight: all[all.indexOf(now) + 1], ArrowLeft: all[all.indexOf(now) - 1],
      ArrowDown: inRow(rows[r + 1]), ArrowUp: inRow(rows[r - 1]),
    }[key];
    if (!next) return;
    e.preventDefault();
    now.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }

  const listeners = [
    ['mouseover', showTip], ['mouseleave', hideTip], ['focusin', showTip], ['focusout', hideTip],
    ['click', hideTip], ['keydown', onKeydown],
  ] as const;
  for (const [type, listener] of listeners) container.addEventListener(type, listener);
  return () => {
    hideTip();
    for (const [type, listener] of listeners) container.removeEventListener(type, listener);
  };
}
