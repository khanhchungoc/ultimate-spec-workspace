/** The header, tabs, Board and List of the spec board and of a spec page. Every title, ID, status and path is untrusted text. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SpecVisual } from '../markdown/specVisuals.ts';
import { BOARD_COLUMNS, columnOf, openDependencies } from '../specBoard.ts';
import type { BoardColumn, DeliveryStage, ParentReason, SpecItem } from '../specBoard.ts';
import { statusKey } from '../specStatus.ts';
import { ALL_SPECS, SPEC_SORTS, SPEC_VIEWS, ancestorsOf, columnCounts, boardCards, itemColumn, priorityOf, searchSpecs, sortChildren, sortSpecs, specCrumbLabel } from '../specView.ts';
import type { PriorityLevel, SpecModel, SpecNode, SpecSort, SpecTimes, SpecView } from '../specView.ts';
import { contextMenuPoint, openContextMenu, wantsNewTab, type ContextMenuEntry, type ContextMenuItem } from './contextMenu.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import { parentDir } from './fileManage.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg, treeChevronHtml, treeFileIconHtml, TREE_SPACER_HTML, type IconName } from './icons.ts';
import { attachColumnResize } from './listColumns.ts';
import { animateFolderCollapse, animateFolderExpand } from './motion.ts';
import { renderPriorityBadgeHtml, renderSpecBreadcrumbHtml, renderSpecProgressHtml, renderStatusPillHtml } from './specFileHeader.ts';
import { moveSpecTab, specTabsHtml, type SpecTab } from './specTabs.ts';
import { levelIcon, specIconHtml, specItemIcon, type SpecFiles } from './specTree.ts';

export type { SpecTab };
type ColumnKey = BoardColumn | 'none';

export interface BoardPageState { query: string; /** Cards shown per column, by column */ shown: Readonly<Record<string, number>>; /** Keys of the open rows in the list, and of the cards that show what is inside */ expanded: readonly string[]; scrollTop?: number }
/** What the cards and list rows show about files, by path. */
export interface BoardPageMarks {
  model?: SpecModel | null;
  /** Files that are new or changed. The marks are the same as in the file list. A deleted story stays for a moment. */
  changes?: ReadonlyMap<string, FileChangeState>;
  /** Wireframes, diagrams and images of each spec. */
  visuals?: ReadonlyMap<string, readonly SpecVisual[]>;
  /** The other files in the folder of each item. */
  files?: SpecFiles;
}
export interface BoardPageData extends BoardPageMarks {
  /** Null while the specs are being read. */
  model: SpecModel | null;
  /** The specs could not be read. */
  failed?: boolean;
  /** SpecNode key. An unknown key falls back to ALL_SPECS. */
  scope: string;
  sort: SpecSort;
  /** For the sort by last update. Without it, the page does not offer that sort. */
  times?: SpecTimes;
  view: SpecTab;
  /** What the item of this page is about. Null if it has no text of its own. It changes only with the model or the scope. */
  about?: { summary: string } | null;
  /** Set for the page of a spec file. Without `tabs`, it has no Board and List, as for a story. */
  page?: { tabs: boolean };
  /** Widths of the list columns after the first one, in pixels. */
  widths?: readonly number[];
}
export interface BoardPageHost {
  /** Shows a file that belongs to an item over the board. */
  previewFile(path: string): void;
  /** Shows the wireframes, diagrams and images of a spec over the board. */
  openVisuals(key: string): void;
  /**
   * Shows a spec over the board. This is the only way from the board to a spec in the same tab. `heading` is the
   * anchor of an item inside the file, or null. `findOpener` finds what gets the focus after the sheet closes.
   */
  peekSpec?(path: string, heading: string | null, findOpener: () => HTMLElement | null): void;
  /** Shows another item's board. */
  openScope(scope: string): void;
  /** Right-click, middle-click and Ctrl+click. Without it, they do nothing special. */
  openFileInNewTab?(path: string, heading: string | null): void;
  openScopeInNewTab?(scope: string): void;
  copyPath?(path: string): void;
  onSortChange(sort: SpecSort): void;
  onViewChange(view: SpecTab): void;
  /** Ctrl+click or middle-click on a tab. */
  openTabInNewTab?(view: SpecTab): void;
  /** Opens the window that groups statuses into columns. */
  openColumns?(): void;
  /** Undefined: back to the first widths. */
  onWidthsChange?(widths: number[] | undefined): void;
  onStateChange?(state: BoardPageState): void;
}
export interface BoardPageController { update(data: BoardPageData): void; getState(): BoardPageState; destroy(): void }

const PAGE = 15;
const COLUMN_NAMES: Record<ColumnKey, string> = { open: 'Open', progress: 'In progress', closed: 'Closed', none: 'Uncategorized' };
const SORT_NAMES: Record<SpecSort, string> = { priority: 'Priority', id: 'ID', title: 'Title', updated: 'Last updated', blocked: 'Blocked first' };
const PRIORITY_NAMES = { high: 'High', medium: 'Medium', low: 'Low' } as const;
const CLUES: Record<ParentReason, string> = {
  setup: 'your folder setup',
  heading: 'the heading above it',
  field: 'a parent field in the file',
  label: 'a link labelled "Parent"',
  link: 'a link between the files',
  folder: 'the folder',
  title: 'the epic title field',
  number: 'the number in the ID',
};

/** What names a button on the page, to find it again after the page is drawn again. */
const FOCUS_KEYS = ['data-bp-copy', 'data-bp-tab', 'data-bp-peek', 'data-bp-visuals', 'data-bp-options', 'data-bp-scope', 'data-bp-toggle', 'data-bp-more', 'data-bp-file', 'data-bp-col-edge'] as const;

const hidden = (text: string): string => `<span class="sb-sr-only">${escapeHtml(text)}</span>`;
/** An icon without a word: a hint on hover and a label for screen readers. */
const mark = (icon: string, text: string, cls: string): string =>
  `<span class="sb-bp-mark ${cls}" title="${escapeHtml(text)}">${icon}${hidden(text)}</span>`;

/** The priority as an icon and a word. */
const priorityHtml = (priority: PriorityLevel): string => renderPriorityBadgeHtml(priority);
const progressHtml = renderSpecProgressHtml;

function scopeNode(model: SpecModel, scope: string): SpecNode {
  return model.nodes.get(scope) ?? model.all;
}

/** A deleted file takes all its items. Another change shows on the file's top item only. */
export function specChange(model: SpecModel | null | undefined, changes: BoardPageMarks['changes'], item: SpecItem | null): FileChangeState | undefined {
  const change = item?.path ? changes?.get(item.path) : undefined;
  return change && (change.kind === 'deleted' || !model?.unmarked.has(item!.key)) ? change : undefined;
}
const changeOf = (marks: BoardPageMarks, item: SpecItem | null) => specChange(marks.model, marks.changes, item);

/** The change of a file that the spec links to. A drawing in the text belongs to the spec itself. */
function visualChangeOf(marks: BoardPageMarks, item: SpecItem | null): FileChangeState | undefined {
  if (!item?.path || !marks.changes?.size) return undefined;
  for (const { path } of marks.visuals?.get(item.key) ?? []) {
    const change = path ? marks.changes.get(path) : undefined;
    if (change) return change;
  }
  return undefined;
}

const hasChangeBelow = (marks: BoardPageMarks, node: SpecNode): boolean =>
  node.children.some((child) => changeOf(marks, child.item) || visualChangeOf(marks, child.item) || hasChangeBelow(marks, child));

export function visualsHtml(marks: BoardPageMarks, item: SpecItem | null): string {
  const visuals = item ? marks.visuals?.get(item.key) : undefined;
  if (!visuals?.length) return '';
  const names = visuals.map((v) => v.name).join(', ');
  const change = changeMarkerHtml(false, visualChangeOf(marks, item) ?? null);
  return `<button type="button" class="sb-bp-visuals${change.cls}" data-bp-visuals="${escapeHtml(item!.key)}" title="${escapeHtml(`Show visuals: ${names}`)}">${iconSvg('diagram', 14)}Visuals${hidden(`: ${names}`)}${change.html}</button>`;
}

const filesOf = (marks: BoardPageMarks, item: SpecItem | null): readonly string[] => (item && marks.files?.get(item.key)?.files) || [];

/** Names the open file list of an item. In the List tab, the key of a parent already stands for its rows. */
const filesKey = (item: SpecItem): string => (item.level === 'story' ? item.key : `files ${item.key}`);

/** A button with a count that opens a list inside a card or below the title. */
const toggleHtml = (key: string, open: boolean, locked: boolean, icon: 'folder' | 'list-ul' | 'list-state', text: string, hint: string, of: string): string =>
  `<button type="button" class="sb-bp-visuals sb-bp-files-toggle" data-bp-toggle="${escapeHtml(key)}" aria-expanded="${open}"${locked ? ' disabled' : ''} title="${escapeHtml(hint)}">${iconSvg(icon, 14)}${text}${hidden(of)}${iconSvg('chevron-down', 14)}</button>`;

const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function filesButtonHtml(marks: BoardPageMarks, item: SpecItem | null, state: Pick<BoardPageState, 'expanded'>): string {
  const n = filesOf(marks, item).length;
  if (n === 0) return '';
  const key = filesKey(item!);
  return toggleHtml(key, state.expanded.includes(key), false, 'folder', counted(n, 'file', 'files'), `Files in the folder of this ${item!.level}`, ` in the folder of ${item!.title}`);
}

/** Names the open list of the items inside a card. */
const itemsKey = (item: SpecItem): string => `items ${item.key}`;

/** The stories and other items inside a card. With `found`, a search, the list is open and shows only the items that it found. */
function itemsHtml(marks: BoardPageMarks, item: SpecItem, state: BoardPageState, below: readonly SpecNode[], found: ReadonlySet<string> | null): { button: string; list: string } {
  if (below.length === 0) return { button: '', list: '' };
  const key = itemsKey(item);
  const matches = found ? below.filter((node) => found.has(node.key)) : [];
  const open = matches.length > 0 || state.expanded.includes(key);
  const onlyStories = below.every((node) => node.item?.level === 'story');
  const text = onlyStories ? counted(below.length, 'story', 'stories') : counted(below.length, 'item', 'items');
  return {
    button: toggleHtml(key, open, matches.length > 0, onlyStories ? 'list-state' : 'list-ul', text, `Items in this ${item.level}`, ` in ${item.title}`),
    list: open ? listOfParts(key, (matches.length > 0 ? matches : below).map((node) => childHtml(marks, node))) : '',
  };
}

/** The outer box has no space of its own, so its height can go to 0 when `key` opens or closes. */
const listOfParts = (key: string, parts: readonly string[]): string =>
  `<div class="sb-bp-fold" data-bp-fold="${escapeHtml(key)}"><ul class="sb-bp-files">${parts.map((part) => `<li>${part}</li>`).join('')}</ul></div>`;

/** The files of an item, without those that belong to its stories. */
function fileParts(marks: BoardPageMarks, item: SpecItem): string[] {
  const { folder, files } = marks.files!.get(item.key)!;
  return files.map((path) => fileHtml(folder, path));
}

export const filesHtml = (marks: BoardPageMarks, item: SpecItem | null, state: Pick<BoardPageState, 'expanded'>): string =>
  item && filesOf(marks, item).length > 0 && state.expanded.includes(filesKey(item)) ? listOfParts(filesKey(item), fileParts(marks, item)) : '';

/** An item below a card. A story shows its state and opens in the sheet. All others open their own board. */
function childHtml(marks: BoardPageMarks, node: SpecNode): string {
  const { key, item, title } = node;
  const { model } = marks;
  const isStory = item?.level === 'story' && item.path !== null;
  const icon = item ? specIconHtml(specItemIcon(item, model?.statuses ?? {})) : '';
  const hint = isStory ? item.status || 'No status' : 'Open the board of this item';
  const button = `<button type="button" class="sb-bp-file" ${isStory ? 'data-bp-peek' : 'data-bp-scope'}="${escapeHtml(key)}" title="${escapeHtml(hint)}">${icon}<span>${escapeHtml(title)}</span></button>`;
  return button + changeHtml(marks, item, node);
}

/** A file in the folder of an item. Folders inside it stand before the name, in gray. */
function fileHtml(folder: string, path: string): string {
  const inside = path.slice(folder.length + 1);
  const name = inside.slice(inside.lastIndexOf('/') + 1);
  const dir = inside.slice(0, inside.length - name.length);
  return `<button type="button" class="sb-bp-file" data-bp-file="${escapeHtml(path)}" title="${escapeHtml(inside)}">${treeFileIconHtml(path)}<span>${dir ? `<span class="sb-bp-dir">${escapeHtml(dir)}</span>` : ''}${escapeHtml(name)}</span></button>`;
}

/** What a click does with an item: `data-bp-peek` shows its spec in the sheet, `data-bp-scope` opens its board. */
type OpenAttribute = 'data-bp-peek' | 'data-bp-scope';

/** The mark of the item's own file, then a dot if something below it changed. */
function changeHtml(marks: BoardPageMarks, item: SpecItem | null, node?: SpecNode, opens: OpenAttribute = 'data-bp-peek', isBelow = Boolean(node && hasChangeBelow(marks, node))): string {
  if (!marks.changes?.size) return '';
  const own = changeMarkerHtml(false, changeOf(marks, item) ?? null);
  const below = changeMarkerHtml(true, isBelow ? { updating: false } : null);
  if (!own.html && !below.html) return '';
  return `<span class="sb-bp-change${own.cls}"${item?.path ? ` ${opens}="${escapeHtml(item.key)}"` : ''}>${own.html}${below.html}</span>`;
}

/** Shows on hover and on keyboard focus. The path starts at the workspace folder; an item without a file has the path of its folder. */
function copyHtml(item: SpecItem | null): string {
  if (!item) return '';
  const path = escapeHtml(item.path ?? item.key);
  return `<button type="button" class="sb-bp-copy sb-icon-btn is-lg" data-bp-copy="${path}" title="Copy path: ${path}" aria-label="Copy path of ${escapeHtml(item.title)}">${iconSvg('copy', 14)}</button>`;
}

/** The description of the item, then its visuals. */
function aboutHtml(node: SpecNode, data: BoardPageData): string {
  const { item } = node;
  if (!item) return '';
  const summary = data.about?.summary ? `<p class="sb-bp-summary">${escapeHtml(data.about.summary)}</p>` : '';
  const links = visualsHtml(data, item);
  if (!summary && !links) return '';
  return `<div class="sb-bp-about">${summary}${links ? `<div class="sb-bp-links">${links}</div>` : ''}</div>`;
}

function headHtml(model: SpecModel, node: SpecNode, data: BoardPageData): string {
  const { item } = node;
  let crumbs = '';
  if (node.key !== ALL_SPECS) {
    const trail = [model.all, ...ancestorsOf(model, node.key), node];
    crumbs = renderSpecBreadcrumbHtml(
      trail.map((n, idx) => ({ scope: n.key, crumb: specCrumbLabel(n), title: n.title, current: idx === trail.length - 1 })),
      { scopeAttr: 'data-bp-scope', navClass: 'sb-bp-path', itemClass: 'sb-bp-crumb', iconSize: 14 }
    );
  }
  const icon = item ? `<span class="sb-bp-level" data-spec-tone="${item.level}">${iconSvg(`spec-${item.level}`, 22)}${hidden(item.level)}</span>` : '';
  const status = item?.status ? renderStatusPillHtml(item.status) : '';
  const priority = item && priorityOf(item);
  const urgent = priority ? priorityHtml(priority) : '';
  return `<div class="sb-bp-trail">${crumbs}<h1 class="sb-bp-h1">${icon}<span class="sb-bp-title">${escapeHtml(node.title)}</span>${copyHtml(item)}${changeHtml(data, item)}</h1></div><div class="sb-bp-sub">${renderSpecProgressHtml(model, node)}${status}${urgent}</div>${aboutHtml(node, data)}`;
}

/** The last stage with a value, or the next one if that stage is done. */
function stageHtml(stages: readonly DeliveryStage[]): string {
  let now = -1;
  stages.forEach((stage, i) => { if (stage.state !== 'none') now = i; });
  if (now < 0 || (stages[now].state === 'done' && now < stages.length - 1)) now++;
  const hint = stages.map((s) => `${s.name}: ${s.value || 'Not started'}`).join(', ');
  const dots = stages.map((s) => `<i class="sb-bp-stage-${s.state}"></i>`).join('');
  return `<span class="sb-bp-stage" title="${escapeHtml(hint)}"><span aria-hidden="true">${dots}<span>${escapeHtml(stages[now].name)}</span></span>${hidden(hint)}</span>`;
}

function refHtml(model: SpecModel, key: string, blocks: boolean): string {
  const other = model.items.get(key)!;
  const label = model.linkIds.get(key) || other.title;
  return `<button type="button" class="sb-bp-ref" data-bp-peek="${escapeHtml(key)}" title="${escapeHtml(`${blocks ? 'Blocked by' : 'Open'} ${other.id} ${other.title}`)}">${escapeHtml(label)}</button>`;
}

function conflictHint(model: SpecModel, item: SpecItem): string {
  const name = (key: string | null): string => (key && model.items.get(key)?.title) || 'another item';
  const kept = item.parentReason ? ` from ${CLUES[item.parentReason]}` : '';
  return `Kept "${name(item.parent)}"${kept}. But ${CLUES[item.conflict!.reason]} names "${name(item.conflict!.parent)}".`;
}

/** `opens`: a click on the ID shows the spec. */
function idHtml(model: SpecModel, item: SpecItem, opens = false): string {
  const shortId = model.shortIds.get(item.key);
  const twins = model.duplicates.get(item.key);
  const id = shortId ? `<span class="sb-bp-id"${opens ? ` data-bp-peek="${escapeHtml(item.key)}"` : ''} title="${escapeHtml(item.id)}">${escapeHtml(shortId)}</span>` : '';
  if (!twins) return id;
  const folders = [...new Set(twins.map((k) => parentDir(model.items.get(k)?.path ?? k) || 'the workspace root'))];
  return id + mark(iconSvg('copy', 14), `Same ID in ${folders.join(', ')}`, 'sb-bp-dup');
}

/** The type of work, such as "Bug". A normal item shows nothing. */
const kindHtml = (item: SpecItem): string =>
  item.kind
    ? `<span class="sb-bp-kind">${hidden('Type: ')}${escapeHtml(item.kind[0].toUpperCase() + item.kind.slice(1))}</span>`
    : '';

/** A stop sign with the IDs that block the story, or the quiet "Depends on" of a story that has not started. On a card, only the stop sign. */
function dependencyHtml(model: SpecModel, item: SpecItem, onCard: boolean): string {
  const open = openDependencies(item, model.items, model.statuses);
  if (!open || (open.kind === 'waiting' && onCard)) return '';
  const blocked = open.kind === 'blocked';
  const refs = open.keys.map((k) => refHtml(model, k, blocked)).join(', ');
  return blocked
    ? `<span class="sb-bp-blocked">${iconSvg('stop', 14)}<span>${hidden('Blocked by ')}${refs}</span></span>`
    : `<span><span>Depends on ${refs}</span></span>`;
}

function conflictHtml(model: SpecModel, item: SpecItem): string {
  if (!item.conflict) return '';
  const hint = conflictHint(model, item);
  return `<span class="sb-bp-check" title="${escapeHtml(hint)}">${iconSvg('alert-warning', 14)}<span>Check parent</span>${hidden(hint)}</span>`;
}

const activeStages = (item: SpecItem, column: BoardColumn | null): readonly DeliveryStage[] | null =>
  column === 'progress' && item.stages?.length ? item.stages : null;

/**
 * A story, or a higher item with its stories inside. A click on a story shows it in a sheet, and a click on any
 * higher item opens its board. A click on the title or the ID of a higher item shows its spec in the sheet.
 */
function cardHtml(model: SpecModel, item: SpecItem, marks: BoardPageMarks, state: BoardPageState, found: ReadonlySet<string> | null): string {
  const isStory = item.level === 'story';
  const node = isStory ? undefined : model.nodes.get(item.key);
  const opens = isStory ? 'data-bp-peek' : 'data-bp-scope';
  const target = `${opens}="${escapeHtml(item.key)}"`;
  const change = changeOf(marks, item);
  const isReadable = Boolean(item.path) && change?.kind !== 'deleted';
  const title = isReadable && !isStory ? `<span class="sb-bp-full" data-bp-peek="${escapeHtml(item.key)}">${escapeHtml(item.title)}</span>` : escapeHtml(item.title);
  const column = itemColumn(model, item);
  const stages = activeStages(item, column);
  const level = levelIcon(item.level);
  const icon = `<span class="sb-bp-level" data-spec-tone="${level.tone}" title="${level.label}">${iconSvg(level.name, 16)}${hidden(`${level.label}: `)}</span>`;
  const meta: string[] = [];
  const priority = priorityOf(item);
  if (priority) meta.push(mark(iconSvg(`priority-${priority}`, 14), `${PRIORITY_NAMES[priority]} priority`, `sb-bp-${priority}`));
  meta.push(idHtml(model, item, isReadable && !isStory));
  meta.push(kindHtml(item));
  // The column title already says a status with the same name.
  if (isStory && item.status.trim() && statusKey(item.status) !== statusKey(COLUMN_NAMES[column ?? 'none'])) {
    meta.push(`<span class="sb-bp-state sb-truncate" title="${escapeHtml(item.status)}">${hidden('Status: ')}${escapeHtml(item.status)}</span>`);
  }
  if (stages) meta.push(stageHtml(stages));
  const inside = itemsHtml(marks, item, state, node?.children ?? [], found);
  const buttons = visualsHtml(marks, item) + inside.button + filesButtonHtml(marks, item, state);
  const extras = buttons ? `<div class="sb-bp-extras">${buttons}</div>` : '';

  const problems = [dependencyHtml(model, item, true), conflictHtml(model, item)].filter(Boolean);

  const progress = node ? progressHtml(model, node) : '';
  // Without a stage or a problem, the end of the ID line is free.
  const isShort = !stages && problems.length === 0;
  if (isShort) meta.push(extras);

  // The lines sit above the stretched title button so that hints work; they do the same as the card.
  return (
    `<li><article class="sb-bp-card"${change ? ` data-kind="${change.kind}"` : ''}>` +
    `<button type="button" class="sb-bp-cover" ${target}${isStory && isReadable ? ' aria-haspopup="dialog"' : ''}>${icon}<span>${title}</span></button>${change?.kind === 'deleted' ? '' : copyHtml(item)}${changeHtml(marks, item, node, opens)}` +
    `<div class="sb-bp-meta" ${target}>${meta.join('')}</div>` +
    (progress ? `<div class="sb-bp-meta sb-bp-line" ${target}>${progress}</div>` : '') +
    (!isShort && (problems.length || extras) ? `<div class="sb-bp-problems" ${target}>${problems.join('')}${extras}</div>` : '') +
    inside.list + filesHtml(marks, item, state) +
    `</article></li>`
  );
}

/** The cards of a node in this view. */
const cardsOf = (node: SpecNode, view: SpecTab): readonly SpecItem[] => (view === 'board' ? boardCards(node) : node.stories);

const matching = (cards: readonly SpecItem[], shown: ReadonlySet<string> | null): readonly SpecItem[] =>
  shown ? cards.filter((card) => shown.has(card.key)) : cards;

/** Keys of the rows that open, at any depth. */
const branchKeys = (node: SpecNode): string[] =>
  node.children.flatMap((child) => (child.children.length > 0 ? [child.key, ...branchKeys(child)] : []));

/** The rows that open only to show files. */
const leavesWithFiles = (marks: BoardPageMarks, node: SpecNode): string[] =>
  node.children.flatMap((child) => (child.children.length > 0 ? leavesWithFiles(marks, child) : filesOf(marks, child.item).length > 0 ? [child.key] : []));

/** A search shows the items it finds with everything above and below them, all open. */
function listHtml(model: SpecModel, scope: SpecNode, data: BoardPageData, state: BoardPageState, shown: ReadonlySet<string> | null): string {
  const marks: BoardPageMarks = data;
  const expanded = new Set(state.expanded);
  // Room for the arrow only if a row can open.
  const spacer = branchKeys(scope).length > 0 || leavesWithFiles(marks, scope).length > 0 ? TREE_SPACER_HTML : '';
  let hasProgress = false;
  const row = (node: SpecNode, depth: number): string => {
    const { item } = node;
    const isStory = item?.level === 'story';
    if (shown && !shown.has(node.key)) return '';
    const key = escapeHtml(node.key);
    const branch = node.children.length > 0;
    const locked = branch && shown !== null;
    // The files would only hide the match.
    const files = locked ? [] : filesOf(marks, item);
    const open = (branch || files.length > 0) && (locked || expanded.has(node.key));
    const twist = branch || files.length > 0
      ? `<button type="button" class="sb-bp-twist" data-bp-toggle="${key}" aria-expanded="${open}" aria-label="${branch ? 'Items' : 'Files'} in ${escapeHtml(node.title)}"${locked ? ' disabled' : ''}>${treeChevronHtml(open)}</button>`
      : spacer;
    const name = !isStory
      ? `<button type="button" class="sb-bp-name" data-bp-scope="${key}" title="Open the board of this item">${escapeHtml(node.title)}</button>`
      : item.path
      ? `<button type="button" class="sb-bp-name" data-bp-peek="${key}" aria-haspopup="dialog">${escapeHtml(node.title)}</button>`
      : `<span class="sb-bp-name">${escapeHtml(node.title)}</span>`;
    const priority = item && isStory ? priorityOf(item) : null;
    const stages = item && isStory ? activeStages(item, columnOf(item.status, model.statuses)) : null;
    const notes = item ? dependencyHtml(model, item, false) + conflictHtml(model, item) : '';
    const progress = isStory ? (stages ? stageHtml(stages) : '') : progressHtml(model, node) || '<span>No stories yet</span>';
    if (progress || notes) hasProgress = true;
    const icon = item ? specIconHtml(specItemIcon(item, model.statuses)) : '';
    // A row has no button for the visuals, so a changed wireframe shows as a dot.
    const isBelow = hasChangeBelow(marks, node) || visualChangeOf(marks, item) !== undefined;
    const status = item ? escapeHtml(item.status || (isStory ? 'No status' : '')) : '';
    return (
      `<tr${isStory ? '' : ' class="sb-bp-branch"'}>` +
      `<td><div class="sb-bp-item" style="--sb-depth:${depth}">${twist}${item ? (isStory ? '' : icon) + idHtml(model, item) : ''}${name}${item ? kindHtml(item) : ''}${copyHtml(item)}${changeHtml(marks, item, node, 'data-bp-peek', isBelow)}</div></td>` +
      `<td>${isStory ? `<span class="sb-bp-line sb-bp-status">${icon}<span>${status}</span></span>` : status}</td>` +
      `<td class="sb-bp-wide">${priority ? priorityHtml(priority) : ''}</td>` +
      `<td class="sb-bp-wide"><div class="sb-bp-line">${progress}${notes}</div></td>` +
      `</tr>` +
      (open ? rows(node, depth + 1) + (files.length > 0 ? fileParts(marks, item!) : []).map((part) => `<tr class="sb-bp-file-row"><td><div class="sb-bp-item" style="--sb-depth:${depth}">${part}</div></td><td></td><td class="sb-bp-wide"></td><td class="sb-bp-wide"></td></tr>`).join('') : '')
    );
  };
  const rows = (node: SpecNode, depth: number): string =>
    sortChildren(model, node, data.sort, data.times).map((child) => row(child, depth)).join('');
  /** The left edge of a column moves the border to the column before it. */
  const edge = (before: string): string =>
    `<span class="sb-bp-edge" role="separator" aria-orientation="vertical" tabindex="0" data-bp-col-edge="${before}" aria-label="Resize ${before}" title="Drag to resize. Double-click to reset."></span>`;
  const style = data.widths ? ` style="${data.widths.map((width, i) => `--sb-bp-w${i + 1}:${Math.round(width)}px`).join(';')}"` : '';
  const body = rows(scope, 0);
  // Without progress, its column gives its room to the names.
  return (
    `<table class="sb-bp-list${hasProgress ? '' : ' is-no-progress'}${branchKeys(scope).length > 0 ? '' : ' is-flat'}"${style}><thead><tr><th scope="col">Item</th><th scope="col" abbr="Status">${edge('Item')}Status</th>` +
    `<th scope="col" abbr="Priority" class="sb-bp-wide">${edge('Status')}Priority</th><th scope="col" abbr="Progress" class="sb-bp-wide">${edge('Priority')}Progress</th></tr></thead><tbody>${body}</tbody></table>`
  );
}

const columnTitle = (column: ColumnKey, total: number): string =>
  `<span data-spec-tone="${column}" title="${COLUMN_NAMES[column]}">${iconSvg(`state-${column}`, 16)}</span>${COLUMN_NAMES[column]} <span class="sb-bp-count">${total}</span>`;

function columnsHtml(model: SpecModel, columns: readonly ColumnKey[], cards: readonly SpecItem[], state: BoardPageState, marks: BoardPageMarks, found: ReadonlySet<string> | null): string {
  return columns.map((column) => {
    const own = cards.filter((card) => (itemColumn(model, card) ?? 'none') === column);
    const limit = state.shown[column] ?? PAGE;
    const rest = own.length - limit;
    return (
      `<section class="sb-bp-col${own.length ? '' : ' is-empty'}" data-bp-col="${column}">` +
      `<h2>${columnTitle(column, own.length)}</h2>` +
      `<ul data-bp-cell="${column}">${own.slice(0, limit).map((card) => cardHtml(model, card, marks, state, found)).join('')}</ul>` +
      (rest > 0 ? `<button type="button" class="sb-bp-more" data-bp-more="${column}">Show ${Math.min(rest, PAGE)} more${iconSvg('chevron-down', 14)}</button>` : '') +
      `</section>`
    );
  }).join('');
}

function resultsHtml(data: BoardPageData, state: BoardPageState): string {
  const { model } = data;
  if (data.view === 'spec') return '';
  if (!model) {
    return `<p class="sb-bp-empty" role="status">${data.failed ? 'The specs could not be read. Reload the page to try again.' : 'Reading specs…'}</p>`;
  }
  if (model.items.size === 0) return `<p class="sb-bp-empty">No specs found in this workspace.</p>`;
  const node = scopeNode(model, data.scope);
  if (data.view === 'files') {
    const parts = filesOf(data, node.item).length > 0 ? fileParts(data, node.item!) : [];
    return parts.length > 0 ? `<ul class="sb-bp-files">${parts.map((part) => `<li>${part}</li>`).join('')}</ul>` : '<p class="sb-bp-empty">No files</p>';
  }
  const isList = data.view === 'list';
  const cards = cardsOf(node, data.view);
  if (cards.length === 0 && !(isList && node.children.length > 0)) return `<p class="sb-bp-empty">No stories yet</p>`;
  const shown = searchSpecs(node, state.query);
  const found = sortSpecs(model, matching(cards, shown), data.sort, data.times);
  // The list also counts the parents that a search keeps. The board counts only cards.
  if (shown && (isList ? shown.size : found.length) === 0) {
    const all = node.key === ALL_SPECS ? '' : `<button type="button" class="sb-btn" data-bp-all>Search all specs</button>`;
    return `<p class="sb-bp-empty">No stories match this search.</p><button type="button" class="sb-btn" data-bp-clear>Clear search</button>${all}`;
  }
  if (isList) return listHtml(model, node, data, state, shown);
  const columns: ColumnKey[] = [...BOARD_COLUMNS];
  // Decided by the whole scope, so a search does not move the columns.
  if (columnCounts(model, cards).none > 0) columns.push('none');
  return `<div class="sb-bp-cols" style="--sb-bp-n:${columns.length}">${columnsHtml(model, columns, found, state, data, shown)}</div>`;
}

/** The rows that the one menu entry opens and closes, and those that are open now. */
interface Openable { keys: readonly string[]; open: readonly string[] }

function openableOf(data: BoardPageData, state: BoardPageState): Openable {
  const none: Openable = { keys: [], open: [] };
  if (!data.model || state.query.trim()) return none;
  const node = scopeNode(data.model, data.scope);
  if (data.view === 'board') {
    const keys = boardCards(node)
      .flatMap((card) => [
        ...(card.level !== 'story' && data.model!.nodes.get(card.key)!.children.length > 0 ? [itemsKey(card)] : []),
        ...(filesOf(data, card).length > 0 ? [filesKey(card)] : []),
      ]);
    return { keys, open: state.expanded.filter((key) => keys.includes(key)) };
  }
  const withFiles = leavesWithFiles(data, node);
  const branches = branchKeys(node);
  // "Expand all" stops at the stories, unless there are only stories.
  const keys = branches.length > 0 ? branches : withFiles;
  const all = new Set([...branches, ...withFiles]);
  return { keys, open: state.expanded.filter((key) => all.has(key)) };
}

/** The one menu entry for all rows: it closes them if any row is open, else it opens them. */
export function nextExpand(data: BoardPageData, state: BoardPageState): { label: string; icon: IconName; open: readonly string[] } | null {
  const { keys, open } = openableOf(data, state);
  if (keys.length === 0) return null;
  return open.length > 0 ? { label: 'Collapse all', icon: 'collapse-all', open: [] } : { label: 'Expand all', icon: 'expand-all', open: keys };
}

const hasTools = ({ model, scope, view }: BoardPageData): boolean => (view === 'board' || view === 'list') && !!model && scopeNode(model, scope).children.length > 0;

/** Board and List of an item without a file, plus Spec for the page of a spec, and Files. A story has no Board and List. */
function tabsHtml(data: BoardPageData): string {
  const { model, page, scope, view, changes } = data;
  if (!page && !model) return '';
  const item = model?.items.get(scope) ?? null, files = filesOf(data, item).length;
  const boards = page ? page.tabs : files > 0 || scopeNode(model!, scope).children.length > 0;
  const path = item?.path;
  return specTabsHtml(view, (page && item?.level) || null, (path && changes?.get(path)) || null, files, boards);
}

function countText(data: BoardPageData, state: BoardPageState): string {
  if (!data.model) return '';
  const node = scopeNode(data.model, data.scope);
  const shown = searchSpecs(node, state.query);
  if (!shown) return '';
  const found = matching(cardsOf(node, data.view), shown);
  const n = found.length;
  if (found.some((card) => card.level !== 'story')) return `${n} ${n === 1 ? 'item' : 'items'} found`;
  return `${n} ${n === 1 ? 'story' : 'stories'} found`;
}

/** One field for all levels, so the words can name an epic, a story or both. */
const SEARCH_LABEL = 'Search epics and stories by ID or title';

function toolsHtml(data: BoardPageData, state: BoardPageState): string {
  return (
    `<div class="sb-bp-tools">` +
    `<label class="sb-bp-find">${iconSvg('search', 14)}${hidden(SEARCH_LABEL)}<input type="search" data-bp-input="query" placeholder="Search by ID or title" value="${escapeHtml(state.query)}" autocomplete="off"></label>` +
    `<button type="button" class="sb-btn sb-btn-icon" data-bp-options aria-haspopup="menu" aria-expanded="false" title="Board options" aria-label="Board options">${iconSvg('more', 16)}</button>` +
    `<p class="sb-sr-only sb-bp-live" aria-live="polite">${countText(data, state)}</p>` +
    `</div>`
  );
}

/** The menu with what is not needed often: all rows at once, the sort order, and the window for the columns. */
export function boardOptions(data: BoardPageData, setSort: (sort: SpecSort) => void, openColumns?: () => void, expand?: ContextMenuItem): ContextMenuEntry[] {
  return [
    ...(expand ? [expand, 'separator' as const] : []),
    { heading: 'Sort by' },
    ...SPEC_SORTS.filter((sort) => sort !== 'updated' || data.times)
      .map((sort): ContextMenuItem => ({ label: SORT_NAMES[sort], icon: 'check', checked: sort === data.sort, run: () => setSort(sort) })),
    ...(openColumns ? ['separator' as const, { label: 'Columns…', icon: 'board' as const, run: openColumns }] : []),
  ];
}

/** The tabs, with the tools of Board and List at the right end. */
function tabRowHtml(data: BoardPageData, state: BoardPageState): string {
  const row = tabsHtml(data) + (hasTools(data) ? toolsHtml(data, state) : '');
  return row && `<div class="sb-bp-tabrow">${row}</div>`;
}

/** Pure HTML so tests need no browser. */
export function renderBoardPageHtml(data: BoardPageData, state: BoardPageState): string {
  const head = data.model && data.model.items.size > 0 ? headHtml(data.model, scopeNode(data.model, data.scope), data) : '';
  return (
    `<div class="sb-bp"><header class="sb-bp-head">${head}</header>` +
    tabRowHtml(data, state) +
    `<div class="sb-bp-results">${resultsHtml(data, state)}</div></div>`
  );
}

export function createBoardPage(
  container: HTMLElement,
  data: BoardPageData,
  host: BoardPageHost,
  initial?: Partial<BoardPageState>,
  /** What scrolls the page, if it is not the container. */
  scroller: { scrollTop: number } = container
): BoardPageController {
  let current = data;
  const state: BoardPageState = { query: initial?.query ?? '', shown: { ...initial?.shown }, expanded: initial?.expanded ?? [] };
  // Restored once there is content to scroll.
  let pendingScroll = initial?.scrollTop;

  const getState = (): BoardPageState => ({
    query: state.query,
    shown: { ...state.shown },
    expanded: state.expanded,
    scrollTop: pendingScroll ?? scroller.scrollTop,
  });
  const changed = (): void => host.onStateChange?.(getState());
  const restoreScroll = (): void => {
    if (pendingScroll === undefined || !current.model) return;
    scroller.scrollTop = pendingScroll;
    pendingScroll = undefined;
  };
  const renderAll = (): void => {
    container.innerHTML = renderBoardPageHtml(current, state);
  };
  const part = (selector: string): HTMLElement | null => container.querySelector<HTMLElement>(selector);
  /** Leaves the search field alone, so focus and caret stay. */
  const renderResults = (): void => {
    const results = part('.sb-bp-results');
    if (results) results.innerHTML = resultsHtml(current, state);
    const live = part('.sb-bp-live');
    if (live) live.textContent = countText(current, state);
  };
  const renderHead = (): void => {
    const head = part('.sb-bp-head');
    if (head && current.model) head.innerHTML = headHtml(current.model, scopeNode(current.model, current.scope), current);
  };
  const renderTabs = (): void => {
    const tabs = part('.sb-bp-tabs');
    if (tabs) tabs.outerHTML = tabsHtml(current);
  };
  /** The pressed button was drawn again, so its copy takes the focus. */
  const refocus = (attribute: string, value: string): void => {
    [...container.querySelectorAll<HTMLElement>(`[${attribute}]`)].find((el) => el.getAttribute(attribute) === value)?.focus();
  };
  const setQuery = (text: string): void => {
    state.query = text;
    renderResults();
    changed();
  };

  /** A press on the empty space of a list row counts for its name. */
  const rowTarget = (hit: Element): HTMLElement | null =>
    hit.closest('.sb-bp-list tbody tr')?.querySelector<HTMLElement>('button.sb-bp-name, .sb-bp-file') ?? null;
  /** The file or board that a press on this element opens. */
  const targetOf = (event: Event): { el: HTMLElement; path: string | null; open: (() => void) | null } | null => {
    // On a card, a press between the lines counts for the card.
    const hit = event.target as Element;
    const tab = hit.closest<HTMLElement>('[data-bp-tab]');
    if (tab) {
      const view = tab.getAttribute('data-bp-tab') as SpecTab;
      return { el: tab, path: null, open: host.openTabInNewTab ? () => host.openTabInNewTab!(view) : null };
    }
    const el = hit.closest<HTMLElement>('[data-bp-peek],[data-bp-scope],[data-bp-file],button,input') ??
      hit.closest('.sb-bp-card')?.querySelector<HTMLElement>('.sb-bp-cover') ?? rowTarget(hit);
    const key = el?.getAttribute('data-bp-peek');
    const scope = el?.getAttribute('data-bp-scope');
    const file = el?.getAttribute('data-bp-file');
    if (el && file) return { el, path: file, open: host.openFileInNewTab ? () => host.openFileInNewTab!(file, null) : null };
    if (el && key) {
      const item = current.model?.items.get(key);
      const path = item?.path;
      if (!path || current.changes?.get(path)?.kind === 'deleted') return null;
      return { el, path, open: host.openFileInNewTab ? () => host.openFileInNewTab!(path, item.heading) : null };
    }
    if (!el || !scope) return null;
    const item = current.model?.items.get(scope);
    return { el, path: item ? item.path ?? item.key : null, open: host.openScopeInNewTab ? () => host.openScopeInNewTab!(scope) : null };
  };
  const onContextMenu = (event: MouseEvent): void => {
    const target = targetOf(event);
    if (!target) return;
    const { el, path, open } = target;
    const items: ContextMenuItem[] = [];
    if (open) items.push({ label: 'Open in New Tab', icon: 'external', run: open });
    if (path && host.copyPath) items.push({ label: 'Copy Path', icon: 'link', run: () => host.copyPath!(path) });
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    // The lines of a card are not buttons, so the focus returns to the card's title.
    const opener = el.closest('.sb-bp-card')?.querySelector<HTMLElement>('.sb-bp-cover') ?? el;
    openContextMenu(container.ownerDocument, contextMenuPoint(event, opener), items, opener);
  };
  /** Without this, a middle press starts the scroll mode of the browser. */
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 1 && targetOf(event)?.open) event.preventDefault();
  };
  const onAuxClick = (event: MouseEvent): void => {
    const open = event.button === 1 ? targetOf(event)?.open : null;
    if (!open) return;
    event.preventDefault();
    open();
  };

  /** The item, if it has a file that still exists. */
  const readable = (key: string): (SpecItem & { path: string }) | null => {
    const item = current.model?.items.get(key);
    return item?.path && current.changes?.get(item.path)?.kind !== 'deleted' ? { ...item, path: item.path } : null;
  };
  /**
   * Moves the focus to the card or button that shows the sheet, so that it returns there after the sheet closes.
   * The result finds the same place if the board was drawn again in the meantime.
   */
  const openerOf = (el: HTMLElement): (() => HTMLElement | null) => {
    const coverOf = (inside: Element) => inside.closest('.sb-bp-card')?.querySelector<HTMLElement>('.sb-bp-cover') ?? null;
    const keyOf = (cover: Element | null) => cover?.getAttribute('data-bp-peek') ?? cover?.getAttribute('data-bp-scope');
    if (!el.closest('.sb-bp-card')) {
      // The change mark is no button, so the name beside it takes the focus.
      const own = el.matches('button') ? el : el.closest('tr, .sb-bp-h1')?.querySelector<HTMLElement>('.sb-bp-name, .sb-bp-title');
      own?.focus({ preventScroll: true });
      const name = own?.classList[0];
      const key = own?.getAttribute('data-bp-peek') ?? own?.getAttribute('data-bp-scope');
      return () => (name && [...container.querySelectorAll<HTMLElement>(`.${name}`)].find((b) => (b.getAttribute('data-bp-peek') ?? b.getAttribute('data-bp-scope')) === key)) || null;
    }
    const card = keyOf(coverOf(el));
    // A story inside a card keeps the focus itself.
    const inside = el.matches('.sb-bp-file') ? el.getAttribute('data-bp-peek') : null;
    if (inside) {
      el.focus({ preventScroll: true });
      return () => [...container.querySelectorAll<HTMLElement>('.sb-bp-file')].find((b) => b.getAttribute('data-bp-peek') === inside) ?? null;
    }
    const ref = el.matches('.sb-bp-ref') ? el.getAttribute('data-bp-peek') : null;
    (ref ? el : coverOf(el))?.focus({ preventScroll: true });
    return () => {
      const cover = [...container.querySelectorAll<HTMLElement>('.sb-bp-cover')].find((c) => keyOf(c) === card);
      const refs = ref ? [...(cover?.closest('.sb-bp-card')?.querySelectorAll<HTMLElement>('.sb-bp-ref') ?? [])] : [];
      return refs.find((r) => r.getAttribute('data-bp-peek') === ref) ?? cover ?? null;
    };
  };
  /** Enter on a card does what a click does. Ctrl+Enter (Cmd+Enter on a Mac) opens the Markdown file in a new tab. */
  const onKeyDown = (event: KeyboardEvent): void => {
    moveSpecTab(container, event);
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    const cover = (event.target as Element).closest('.sb-bp-cover');
    const key = cover?.getAttribute('data-bp-peek') ?? cover?.getAttribute('data-bp-scope');
    const item = key ? readable(key) : null;
    if (!item || !host.openFileInNewTab) return;
    event.preventDefault();
    host.openFileInNewTab(item.path, item.heading);
  };
  const expandEntry = (): ContextMenuItem | undefined => {
    const next = nextExpand(current, state);
    if (!next) return undefined;
    const run = (): void => {
      const { open } = openableOf(current, state);
      state.expanded = [...state.expanded.filter((key) => !open.includes(key)), ...next.open];
      renderResults();
      changed();
    };
    return { label: next.label, icon: next.icon, run };
  };
  const openOptions = (button: HTMLElement): void => {
    const box = button.getBoundingClientRect();
    const setSort = (sort: SpecSort): void => {
      if (sort === current.sort) return;
      current = { ...current, sort };
      renderResults();
      host.onSortChange(sort);
    };
    openContextMenu(container.ownerDocument, { x: box.right, y: box.bottom + 4, alignEnd: true }, boardOptions(current, setSort, host.openColumns && (() => host.openColumns!()), expandEntry()), button);
  };

  const onClick = (event: MouseEvent): void => {
    const newTab = wantsNewTab(event) ? targetOf(event)?.open : null;
    if (newTab) return newTab();
    const hit = event.target as Element;
    const el = hit.closest<HTMLElement>('[data-bp-copy],[data-bp-peek],[data-bp-file],[data-bp-visuals],[data-bp-scope],[data-bp-more],[data-bp-clear],[data-bp-all],[data-bp-tab],[data-bp-toggle],[data-bp-options]') ??
      rowTarget(hit);
    if (!el) return;
    const peek = el.getAttribute('data-bp-peek');
    const visuals = el.getAttribute('data-bp-visuals');
    const scope = el.getAttribute('data-bp-scope');
    const more = el.getAttribute('data-bp-more');
    const view = el.getAttribute('data-bp-tab') as SpecTab | null;
    const toggle = el.getAttribute('data-bp-toggle');
    const clear = el.getAttribute('data-bp-clear');
    const file = el.getAttribute('data-bp-file');
    const copy = el.getAttribute('data-bp-copy');
    if (copy !== null) {
      host.copyPath?.(copy);
      el.innerHTML = iconSvg('check', 14);
      el.classList.add('is-copied');
      setTimeout(() => {
        el.innerHTML = iconSvg('copy', 14);
        el.classList.remove('is-copied');
      }, 1500);
    } else if (file !== null) {
      host.previewFile(file);
    } else if (peek !== null) {
      const item = readable(peek);
      if (item) host.peekSpec?.(item.path, item.heading, openerOf(el));
    } else if (visuals !== null) {
      host.openVisuals(visuals);
    } else if (scope !== null) {
      host.openScope(scope);
    } else if (el.getAttribute('data-bp-options') !== null) {
      openOptions(el);
    } else if (view) {
      if (view !== current.view) host.onViewChange(view);
    } else if (toggle !== null) {
      const isOpen = state.expanded.includes(toggle);
      state.expanded = isOpen ? state.expanded.filter((key) => key !== toggle) : [...state.expanded, toggle];
      changed();
      const redraw = (): void => {
        renderHead();
        renderResults();
        refocus('data-bp-toggle', toggle);
      };
      // The rows of the List tab have no such box: they open and close at once.
      const fold = (): HTMLElement | null =>
        [...container.querySelectorAll<HTMLElement>('[data-bp-fold]')].find((box) => box.getAttribute('data-bp-fold') === toggle) ?? null;
      const closing = isOpen ? fold() : null;
      if (closing) {
        el.setAttribute('aria-expanded', 'false');
        // No redraw after the motion: the user can be in a sheet by then, and a redraw would move the focus.
        animateFolderCollapse(closing, () => closing.remove());
      } else {
        redraw();
        animateFolderExpand(fold(), { durationMs: 240 });
      }
    } else if (more !== null) {
      const before = state.shown[more] ?? PAGE;
      state.shown = { ...state.shown, [more]: before + PAGE };
      renderResults();
      // The pressed link is gone, so focus moves to the first new card.
      [...container.querySelectorAll<HTMLElement>('[data-bp-cell]')]
        .find((cell) => cell.getAttribute('data-bp-cell') === more)
        ?.querySelectorAll<HTMLElement>('.sb-bp-cover')[before]?.focus();
      changed();
    } else if (clear !== null) {
      const input = part('[data-bp-input="query"]') as HTMLInputElement | null;
      if (input) input.value = '';
      setQuery('');
      input?.focus();
    } else {
      host.openScope(ALL_SPECS);
    }
  };
  /** Marks the card or list row that blocks the story whose link is under the pointer or has focus. A story inside a card marks that card. */
  const onPoint = (event: Event): void => {
    const ref = (event.target as Element).closest('.sb-bp-blocked .sb-bp-ref');
    const key = ref?.getAttribute('data-bp-peek');
    container.querySelectorAll('.is-blocker').forEach((el) => el.classList.remove('is-blocker'));
    if (!key) return;
    const named = (selector: string, attribute: string, value: string | undefined): Element | undefined =>
      [...container.querySelectorAll(selector)].find((el) => el.getAttribute(attribute) === value);
    const { model, scope } = current;
    const holder = model && boardCards(scopeNode(model, scope)).find((card) => model.nodes.get(card.key)?.stories.some((s) => s.key === key))?.key;
    const blocker =
      (named('.sb-bp-cover', 'data-bp-peek', key) ?? named('.sb-bp-name', 'data-bp-peek', key))?.closest('.sb-bp-card, tr') ??
      (holder ? (named('.sb-bp-cover', 'data-bp-peek', holder) ?? named('.sb-bp-cover', 'data-bp-scope', holder))?.closest('.sb-bp-card') : null);
    blocker?.classList.add('is-blocker');
  };
  const onInput = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (input.getAttribute('data-bp-input') === 'query' && input.value !== state.query) setQuery(input.value);
  };

  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);
  container.addEventListener('auxclick', onAuxClick);
  container.addEventListener('mousedown', onMouseDown);
  container.addEventListener('contextmenu', onContextMenu);
  container.addEventListener('input', onInput);
  container.addEventListener('pointerover', onPoint);
  container.addEventListener('focusin', onPoint);
  const columns = attachColumnResize(container, (widths) => {
    current = { ...current, widths };
    renderResults();
    host.onWidthsChange?.(widths);
  });
  renderAll();
  restoreScroll();

  return {
    update(next) {
      const focused = container.ownerDocument?.activeElement;
      const focus = focused && container.contains(focused) ? FOCUS_KEYS.find((name) => focused.hasAttribute(name)) : undefined;
      const sameScope = next.scope === current.scope;
      if (sameScope && next.model === current.model && next.sort === current.sort && next.times === current.times && next.view === current.view && next.changes === current.changes && next.visuals === current.visuals && next.files === current.files && next.widths === current.widths && next.failed === current.failed && next.about?.summary === current.about?.summary && next.page?.tabs === current.page?.tabs) return;
      const keepTools = sameScope && next.view === current.view && hasTools(current) && hasTools(next);
      const scrollTop = scroller.scrollTop;
      current = next;
      if (!sameScope) state.shown = {};
      if (keepTools) {
        renderHead();
        renderTabs();
        renderResults();
      } else {
        renderAll();
      }
      // A file that changed in the background must not move the focus away.
      if (sameScope && focus && !container.contains(container.ownerDocument.activeElement)) {
        [...container.querySelectorAll<HTMLElement>(`[${focus}]`)]
          .find((el) => el.className === focused!.className && el.getAttribute(focus) === focused!.getAttribute(focus))
          ?.focus({ preventScroll: true });
      }
      scroller.scrollTop = sameScope ? scrollTop : 0;
      if (!sameScope) pendingScroll = undefined;
      restoreScroll();
      changed();
    },
    getState,
    destroy() {
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('auxclick', onAuxClick);
      container.removeEventListener('mousedown', onMouseDown);
      container.removeEventListener('contextmenu', onContextMenu);
      container.removeEventListener('input', onInput);
      container.removeEventListener('pointerover', onPoint);
      container.removeEventListener('focusin', onPoint);
      columns.destroy();
      container.innerHTML = '';
    },
  };
}
