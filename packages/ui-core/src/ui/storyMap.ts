/**
 * The story map of the Home page: one row for each epic, one small sheet of paper for each story.
 * It is an overview, so it has no levels to open: that is what the board is for.
 */
import { SPEC_LEVELS, type SpecItem, type SpecLevel } from '../specBoard.ts';
import {
  ALL_SPECS, STORY_STATES, mapRows, newestTime, storyState,
  type SpecModel, type SpecTimes, type StoryMapRow, type StoryState,
} from '../specView.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { specChange } from './boardPage.ts';
import { formatCompactMtime, type FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';

export interface StoryMapData {
  specs: SpecModel;
  /** Marked files, by path. */
  changes: ReadonlyMap<string, FileChangeState>;
  times: SpecTimes;
}

const MAX_ROWS = 8;
/** Per row. The rest is on the board. */
const MAX_SHEETS = 120;
const MAX_CHANGED = 5;

const STATE_LABEL: Readonly<Record<StoryState, string>> = {
  closed: 'Closed', progress: 'In progress', open: 'Open', unknown: 'Unknown status', missing: 'No status',
};
const PLURAL: Readonly<Record<SpecLevel, string>> = {
  initiative: 'initiatives', epic: 'epics', feature: 'features', story: 'stories',
};
const count = (n: number, level: SpecLevel): string => `${n} ${n === 1 ? level : PLURAL[level]}`;

/** The shape also tells the state, so color is not the only sign. An orange corner means changed. */
function sheetSvg(state: StoryState, changed: boolean, small: boolean): string {
  const fold = small ? 13 : 9;
  const page = changed
    ? `M3 1H${25 - fold}L25 ${1 + fold}V31a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z`
    : 'M3 1H23a2 2 0 0 1 2 2V31a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z';
  const ink = small ? '' : state === 'closed' ? 'M8 20l4 4 7-8' : state === 'progress' ? 'M6 15h14M6 20h14M6 25h7' : '';
  return (
    `<svg class="sb-sheet is-${state}" viewBox="0 0 26 34" aria-hidden="true"><path class="sb-sheet-page" d="${page}"/>` +
    (ink ? `<path class="sb-sheet-ink" d="${ink}"/>` : '') +
    (changed ? `<path class="sb-sheet-fold" d="M${25 - fold} 1V${1 + fold}H25z"/>` : '') +
    `</svg>`
  );
}

/** Such as "2 epics, 7 stories, 2 closed". Nothing about closed stories if no story has a status. */
export function specFactsText(specs: SpecModel): string {
  const items = [...specs.items.values()];
  const { stories, closed } = specs.all;
  const hasStatus = stories.some((story) => storyState(specs, story) !== 'missing');
  return [
    ...SPEC_LEVELS.flatMap((level) => {
      const n = items.filter((item) => item.level === level).length;
      return n > 0 || level === 'story' ? [count(n, level)] : [];
    }),
    ...(hasStatus ? [`${closed} closed`] : []),
  ].join(', ');
}

/** `allRows` shows every row, not only the first ones. */
export function storyMapHtml({ specs, changes, times }: StoryMapData, allRows = false): string {
  const { level, rows } = mapRows(specs, times);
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
    const more = [specs.shortIds.get(story.key), story.status || STATE_LABEL[state], change ? 'changed' : ''].filter(Boolean).join(', ');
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
      : !level || sorted.every((story) => states.get(story) === 'missing')
        ? count(sorted.length, 'story')
        : `${closed} of ${sorted.length} closed`;
    const detail = [facts, row.above && `in ${row.above}`].filter(Boolean).join(', ');
    const newest = level && row.item ? newestTime(specs, row.item, times) : 0;
    const scope = escapeHtml(row.item?.key ?? ALL_SPECS);
    const extra = sorted.length - MAX_SHEETS;
    return (
      `<li class="sb-home-map-row"><button type="button" class="sb-home-map-name" data-home-action="open-board" data-scope="${scope}" title="${escapeHtml(row.title)}">` +
      `<span class="sb-home-map-title">${escapeHtml(row.title)}</span><span class="sb-home-map-detail">${escapeHtml(detail)}</span></button>` +
      `<div class="sb-home-sheets" role="group" aria-label="${escapeHtml(`Stories of ${row.title}`)}">` +
      (sorted.slice(0, MAX_SHEETS).map(sheet).join('') || '<span class="sb-home-map-detail">No stories yet</span>') +
      (extra > 0 ? `<button type="button" class="sb-home-section-action" data-home-action="open-board" data-scope="${scope}">+${extra} more</button>` : '') +
      `</div><span class="sb-home-map-time">${escapeHtml(formatCompactMtime(newest))}</span></li>`
    );
  };

  const noStatus = stories.length > 0 && total('missing') === stories.length;
  const legend = [
    ...(noStatus ? [] : STORY_STATES.filter((state) => total(state) > 0).map((state) => `<li>${sheetSvg(state, false, true)}${STATE_LABEL[state]} ${total(state)}</li>`)),
    ...(changed > 0 ? [`<li>${sheetSvg(noStatus ? 'missing' : 'open', true, true)}Changed ${changed}</li>`] : []),
  ].join('');
  return (
    `<section class="sb-home-section" aria-label="Story map"><div class="sb-home-section-head">` +
    `<h2 class="sb-home-section-title">Story map${level && times.size > 0 ? ' <span class="sb-home-map-order">Latest change first</span>' : ''}</h2>` +
    `<button type="button" class="sb-home-open-board" data-home-action="open-board" data-scope="${ALL_SPECS}">${iconSvg('board', 16)}Open board</button></div>` +
    `<ul class="sb-home-list sb-home-map is-${size}">${(allRows ? rows : rows.slice(0, MAX_ROWS)).map(rowHtml).join('')}</ul>` +
    (rows.length > MAX_ROWS
      ? `<button type="button" class="sb-home-section-action sb-home-more" data-home-action="toggle-rows" aria-expanded="${allRows}">${allRows ? 'Show fewer' : `Show all ${rows.length} ${PLURAL[level ?? 'story']}`}</button>`
      : '') +
    (legend ? `<ul class="sb-home-list sb-home-legend">${legend}</ul>` : '') +
    (noStatus ? '<p class="sb-home-empty">These stories have no status in their files, so the map shows only what exists and what changed.</p>' : '') +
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
      `<span class="sb-home-row-label">${escapeHtml(label)}</span><span class="sb-home-row-detail">${deleted ? 'Deleted' : escapeHtml(formatCompactMtime(time(item)))}</span></button></li>`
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
