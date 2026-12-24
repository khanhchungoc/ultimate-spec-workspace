/** The Board and List views of the read-only spec board. Every title, ID, status and path is untrusted text. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { statusTone } from '../markdown/renderer.ts';
import type { SpecVisual } from '../markdown/specVisuals.ts';
import { BOARD_COLUMNS, columnOf, openDependencies } from '../specBoard.ts';
import type { BoardColumn, DeliveryStage, ParentReason, SpecItem } from '../specBoard.ts';
import type { SpecFact } from '../specSummary.ts';
import { ALL_SPECS, SPEC_SORTS, SPEC_VIEWS, ancestorsOf, columnCounts, boardRows, isNoStoriesRow, itemsWithoutStories, priorityOf, searchSpecs, sortChildren, sortSpecs } from '../specView.ts';
import type { PriorityLevel, SpecModel, SpecNode, SpecSort, SpecTimes, SpecView } from '../specView.ts';
import { contextMenuPoint, openContextMenu, wantsNewTab, type ContextMenuItem } from './contextMenu.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import { parentDir } from './fileManage.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg, treeChevronHtml, treeFileIconHtml, TREE_SPACER_HTML } from './icons.ts';
import { attachColumnResize } from './listColumns.ts';
import { specIconHtml, specItemIcon, type SpecFiles } from './specTree.ts';

type ColumnKey = BoardColumn | 'none';

export interface BoardPageState { query: string; /** Cards shown per column, by the key of `cellKey` */ shown: Readonly<Record<string, number>>; /** Keys of the open rows in the list, and of the stories that show their files */ expanded: readonly string[]; /** Board rows that the user opened or closed */ rows: Readonly<Record<string, boolean>>; /** What was open in each view before all rows closed */ before: Readonly<Partial<Record<SpecView, readonly string[]>>>; scrollTop?: number }
/** What the cards and rows show about files, by path. */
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
  view: SpecView;
  /** What the item of this board is about. Null if it has no text of its own. It changes only with the model or the scope. */
  about?: { summary: string; facts: readonly SpecFact[] } | null;
  /** Widths of the list columns after the first one, in pixels. */
  widths?: readonly number[];
}
export interface BoardPageHost {
  /** `heading` is the anchor of an item inside the file, or null. */
  openFile(path: string, heading: string | null): void;
  /** Shows a file that belongs to an item over the board. */
  previewFile(path: string): void;
  /** Shows the wireframes, diagrams and images of a spec over the board. */
  openVisuals(key: string): void;
  /** Shows the text of a spec over the board. */
  openPreview?(key: string): void;
  /** Shows the spec of a card over the board. `findOpener` finds what gets the focus after it closes. */
  peekSpec?(path: string, heading: string | null, findOpener: () => HTMLElement | null): void;
  /** Shows another item's board. */
  openScope(scope: string): void;
  /** Right-click, middle-click and Ctrl+click. Without it, they do nothing special. */
  openFileInNewTab?(path: string, heading: string | null): void;
  openScopeInNewTab?(scope: string): void;
  copyPath?(path: string): void;
  onSortChange(sort: SpecSort): void;
  onViewChange(view: SpecView): void;
  /** Opens the window that groups statuses into columns. */
  openColumns?(): void;
  /** Undefined: back to the first widths. */
  onWidthsChange?(widths: number[] | undefined): void;
  onStateChange?(state: BoardPageState): void;
}
export interface BoardPageController { update(data: BoardPageData): void; getState(): BoardPageState; destroy(): void }

const PAGE = 15;
/** Cards shown first per column of a board row, so many rows fit. */
const ROW_PAGE = 5;
const COLUMN_NAMES: Record<ColumnKey, string> = { open: 'Open', progress: 'In progress', closed: 'Closed', none: 'Uncategorized' };
const SORT_NAMES: Record<SpecSort, string> = { priority: 'Priority', id: 'ID', title: 'Title', updated: 'Last updated', blocked: 'Blocked first' };
const VIEWS = { board: { name: 'Board', icon: 'blocks' }, list: { name: 'List', icon: 'list-ul' } } as const;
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
const FOCUS_KEYS = ['data-bp-copy', 'data-bp-peek', 'data-bp-open', 'data-bp-visuals', 'data-bp-preview', 'data-bp-scope', 'data-bp-row', 'data-bp-toggle', 'data-bp-more', 'data-bp-expand', 'data-bp-file', 'data-bp-col-edge'] as const;

const hidden = (text: string): string => `<span class="sb-sr-only">${escapeHtml(text)}</span>`;
/** An icon without a word: a hint on hover and a label for screen readers. */
const mark = (icon: string, text: string, cls: string): string =>
  `<span class="sb-bp-mark ${cls}" title="${escapeHtml(text)}">${icon}${hidden(text)}</span>`;

/** The priority as an icon and a word. */
const priorityHtml = (priority: PriorityLevel): string =>
  `<span class="sb-bp-line"><span class="sb-bp-mark sb-bp-${priority}">${iconSvg(`priority-${priority}`, 14)}</span>${PRIORITY_NAMES[priority]}</span>`;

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

function visualsHtml(marks: BoardPageMarks, item: SpecItem | null): string {
  const visuals = item ? marks.visuals?.get(item.key) : undefined;
  if (!visuals?.length) return '';
  const names = visuals.map((v) => v.name).join(', ');
  const change = changeMarkerHtml(false, visualChangeOf(marks, item) ?? null);
  return `<button type="button" class="sb-bp-visuals${change.cls}" data-bp-visuals="${escapeHtml(item!.key)}" title="${escapeHtml(`Show visuals: ${names}`)}">${iconSvg('diagram', 14)}Visuals${hidden(`: ${names}`)}${change.html}</button>`;
}

const filesOf = (marks: BoardPageMarks, item: SpecItem | null): readonly string[] => (item && marks.files?.get(item.key)?.files) || [];

/** Names the open file list of an item. In the List tab, the key of a parent already stands for its rows. */
const filesKey = (item: SpecItem): string => (item.level === 'story' ? item.key : `files ${item.key}`);

/** `below` are the items below a card, which stand before its files. */
function filesButtonHtml(marks: BoardPageMarks, item: SpecItem | null, state: BoardPageState, below: readonly SpecNode[] = []): string {
  if (below.length + filesOf(marks, item).length === 0) return '';
  const key = filesKey(item!);
  const text = below.length ? 'Items' : 'Files';
  return `<button type="button" class="sb-bp-visuals sb-bp-files-toggle" data-bp-toggle="${escapeHtml(key)}" aria-expanded="${state.expanded.includes(key)}" title="${text} in ${below.length ? '' : 'the folder of '}this ${item!.level}">${iconSvg('folder', 14)}${text}${hidden(` in ${below.length ? '' : 'the folder of '}${item!.title}`)}${iconSvg('chevron-down', 14)}</button>`;
}

/** The files of an item, without those that belong to its stories. */
function fileParts(marks: BoardPageMarks, item: SpecItem): string[] {
  const { folder, files } = marks.files!.get(item.key)!;
  return files.map((path) => fileHtml(folder, path));
}

function filesHtml(marks: BoardPageMarks, item: SpecItem | null, state: BoardPageState, below: readonly SpecNode[] = []): string {
  const hasFiles = filesOf(marks, item).length > 0;
  if (!item || (!hasFiles && below.length === 0) || !state.expanded.includes(filesKey(item))) return '';
  const parts = [...below.map((node) => childHtml(marks, node)), ...(hasFiles ? fileParts(marks, item) : [])];
  return `<ul class="sb-bp-files">${parts.map((part) => `<li>${part}</li>`).join('')}</ul>`;
}

/** An item below a card. It opens its own board. */
const childHtml = (marks: BoardPageMarks, { key, item, title }: SpecNode): string =>
  `<button type="button" class="sb-bp-file" data-bp-scope="${escapeHtml(key)}" title="Open the board of this item">${item ? specIconHtml(specItemIcon(item, marks.model?.statuses ?? {})) : ''}<span>${escapeHtml(title)}</span></button>`;

/** A file in the folder of an item. Folders inside it stand before the name, in gray. */
function fileHtml(folder: string, path: string): string {
  const inside = path.slice(folder.length + 1);
  const name = inside.slice(inside.lastIndexOf('/') + 1);
  const dir = inside.slice(0, inside.length - name.length);
  return `<button type="button" class="sb-bp-file" data-bp-file="${escapeHtml(path)}" title="${escapeHtml(inside)}">${treeFileIconHtml(path)}<span>${dir ? `<span class="sb-bp-dir">${escapeHtml(dir)}</span>` : ''}${escapeHtml(name)}</span></button>`;
}

/** What a click does with a spec: `data-bp-open` opens the full page, `data-bp-peek` shows the sheet over the board. */
type OpenAttribute = 'data-bp-open' | 'data-bp-peek';

/** The mark of the item's own file, then a dot if something below it changed. */
function changeHtml(marks: BoardPageMarks, item: SpecItem | null, node?: SpecNode, opens: OpenAttribute = 'data-bp-open'): string {
  if (!marks.changes?.size) return '';
  const own = changeMarkerHtml(false, changeOf(marks, item) ?? null);
  const below = changeMarkerHtml(true, node && hasChangeBelow(marks, node) ? { updating: false } : null);
  if (!own.html && !below.html) return '';
  return `<span class="sb-bp-change${own.cls}"${item?.path ? ` ${opens}="${escapeHtml(item.key)}"` : ''}>${own.html}${below.html}</span>`;
}

/** Shows on hover and on keyboard focus. The path starts at the workspace folder; an item without a file has the path of its folder. */
function copyHtml(item: SpecItem | null): string {
  if (!item) return '';
  const path = escapeHtml(item.path ?? item.key);
  return `<button type="button" class="sb-bp-copy" data-bp-copy="${path}" title="Copy path: ${path}" aria-label="Copy path of ${escapeHtml(item.title)}">${iconSvg('copy', 14)}</button>`;
}

/** The bar with the stories per column, and the count of closed stories. */
function progressHtml(model: SpecModel, node: SpecNode): string {
  if (node.stories.length === 0) return '';
  const counts = columnCounts(model, node.stories);
  const parts = (['closed', 'progress', 'open', 'none'] as const)
    .filter((c) => counts[c] > 0)
    .map((c) => `<i class="sb-bp-${c}" data-spec-tone="${c}" style="flex-grow:${counts[c]}"></i>`)
    .join('');
  return `<span class="sb-bp-bar" aria-hidden="true">${parts}</span><span>${node.closed} of ${node.stories.length} closed</span>`;
}

/** What the item is about, in four rows at most: the summary, then its metadata with links to the whole text, the visuals and the files. Open files are below. */
function aboutHtml(node: SpecNode, marks: BoardPageMarks, state: BoardPageState, about: BoardPageData['about']): string {
  const { item } = node;
  if (!about || !item) return '';
  const summary = about.summary ? `<p class="sb-bp-summary">${escapeHtml(about.summary)}</p>` : '';
  const facts = about.facts
    .map(({ name, value }) => `<div title="${escapeHtml(`${name}: ${value}`)}"><dt>${escapeHtml(name)}:</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join('');
  return (
    `<div class="sb-bp-about${summary || facts ? '' : ' is-bare'}">${summary}<div class="sb-bp-foot">${facts ? `<dl class="sb-bp-facts">${facts}</dl>` : ''}` +
    `<div class="sb-bp-links"><button type="button" class="sb-bp-read" data-bp-preview="${escapeHtml(item.key)}">Read full spec</button>` +
    `${visualsHtml(marks, item)}${filesButtonHtml(marks, item, state)}</div></div>${filesHtml(marks, item, state)}</div>`
  );
}

function headHtml(model: SpecModel, node: SpecNode, data: BoardPageData, state: BoardPageState): string {
  const { item } = node;
  let crumbs = '';
  if (node.key !== ALL_SPECS) {
    crumbs = [model.all, ...ancestorsOf(model, node.key)]
      .map((n) => `<li><button type="button" class="sb-bp-crumb" data-bp-scope="${escapeHtml(n.key)}" title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</button>${iconSvg('chevron-right', 16)}</li>`)
      .join('');
    crumbs = `<nav aria-label="Path"><ul class="sb-bp-path">${crumbs}</ul></nav>`;
  }
  const icon = item ? `<span class="sb-bp-level" data-spec-tone="${item.level}">${iconSvg(`spec-${item.level}`, 22)}${hidden(item.level)}</span>` : '';
  const title = item?.path
    ? `<button type="button" class="sb-bp-title" data-bp-open="${escapeHtml(item.key)}" title="Open the Markdown file">${escapeHtml(node.title)}</button>`
    : `<span>${escapeHtml(node.title)}</span>`;
  const id = item?.id ? `<span class="sb-bp-id">${escapeHtml(item.id)}</span>` : '';
  // The same pill as in the metadata of a file.
  const status = item?.status ? `<span class="spec-frontmatter-status" data-status="${statusTone(item.status)}">${escapeHtml(item.status)}</span>` : '';
  const priority = item && priorityOf(item);
  const urgent = priority ? priorityHtml(priority) : '';
  const about = aboutHtml(node, data, state, data.about);
  return `<div class="sb-bp-trail">${crumbs}<h1 class="sb-bp-h1">${icon}${id}${title}${copyHtml(item)}${changeHtml(data, item)}</h1></div><div class="sb-bp-sub">${status}${urgent}${progressHtml(model, node)}${about ? '' : visualsHtml(data, item) + filesButtonHtml(data, item, state)}</div>${about || filesHtml(data, item, state)}`;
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

function refHtml(model: SpecModel, key: string, blocks: boolean, opens: OpenAttribute): string {
  const other = model.items.get(key)!;
  const label = model.linkIds.get(key) || other.title;
  return `<button type="button" class="sb-bp-ref" ${opens}="${escapeHtml(key)}" title="${escapeHtml(`${blocks ? 'Blocked by' : 'Open'} ${other.id} ${other.title}`)}">${escapeHtml(label)}</button>`;
}

function conflictHint(model: SpecModel, item: SpecItem): string {
  const name = (key: string | null): string => (key && model.items.get(key)?.title) || 'another item';
  const kept = item.parentReason ? ` from ${CLUES[item.parentReason]}` : '';
  return `Kept "${name(item.parent)}"${kept}. But ${CLUES[item.conflict!.reason]} names "${name(item.conflict!.parent)}".`;
}

/** `opens`: a click on the ID opens the full page. */
function idHtml(model: SpecModel, item: SpecItem, opens = false): string {
  const shortId = model.shortIds.get(item.key);
  const twins = model.duplicates.get(item.key);
  const id = shortId ? `<span class="sb-bp-id"${opens ? ` data-bp-open="${escapeHtml(item.key)}"` : ''} title="${escapeHtml(item.id)}">${escapeHtml(shortId)}</span>` : '';
  if (!twins) return id;
  const folders = [...new Set(twins.map((k) => parentDir(model.items.get(k)?.path ?? k) || 'the workspace root'))];
  return id + mark(iconSvg('copy', 14), `Same ID in ${folders.join(', ')}`, 'sb-bp-dup');
}

/** The type of work, such as "Bug". A normal item shows nothing. */
const kindHtml = (item: SpecItem): string =>
  item.kind
    ? `<span class="sb-bp-kind">${hidden('Type: ')}${escapeHtml(item.kind[0].toUpperCase() + item.kind.slice(1))}</span>`
    : '';

/** A stop sign with the IDs that block the story, or the quiet "Depends on" of a story that has not started. On a card, only the stop sign, and an ID shows the sheet. */
function dependencyHtml(model: SpecModel, item: SpecItem, onCard: boolean): string {
  const open = openDependencies(item, model.items, model.statuses);
  if (!open || (open.kind === 'waiting' && onCard)) return '';
  const blocked = open.kind === 'blocked';
  const refs = open.keys.map((k) => refHtml(model, k, blocked, onCard ? 'data-bp-peek' : 'data-bp-open')).join(', ');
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
 * A story, or a higher item without stories. A click shows the spec in a sheet, and a click on the title or the ID
 * opens the full page. An item that is only a folder has no text, so its card opens its board.
 */
function cardHtml(model: SpecModel, item: SpecItem, marks: BoardPageMarks, state: BoardPageState): string {
  const isStory = item.level === 'story';
  const node = isStory ? undefined : model.nodes.get(item.key);
  const target = `${isStory || item.path ? 'data-bp-peek' : 'data-bp-scope'}="${escapeHtml(item.key)}"`;
  const change = changeOf(marks, item);
  const opensPage = Boolean(item.path) && change?.kind !== 'deleted';
  const title = opensPage ? `<span class="sb-bp-full" data-bp-open="${escapeHtml(item.key)}">${escapeHtml(item.title)}</span>` : escapeHtml(item.title);
  const column = columnOf(item.status, model.statuses);
  const stages = activeStages(item, column);
  const meta: string[] = isStory ? [] : [specIconHtml(specItemIcon(item, model.statuses))];
  const priority = priorityOf(item);
  if (priority) meta.push(mark(iconSvg(`priority-${priority}`, 14), `${PRIORITY_NAMES[priority]} priority`, `sb-bp-${priority}`));
  meta.push(idHtml(model, item, opensPage));
  meta.push(kindHtml(item));
  if (stages) meta.push(stageHtml(stages));
  const buttons = visualsHtml(marks, item) + filesButtonHtml(marks, item, state, node?.children);
  const extras = buttons ? `<div class="sb-bp-extras">${buttons}</div>` : '';

  const problems = [dependencyHtml(model, item, true), conflictHtml(model, item)].filter(Boolean);
  if (column === null || (column === 'progress' && !stages)) {
    problems.push(`<span>${escapeHtml(item.status)}</span>`);
  }

  // Without a stage or a problem, the end of the ID line is free.
  const isShort = !stages && problems.length === 0;
  if (isShort) meta.push(extras);

  // The lines sit above the stretched title button so that hints work; they do the same as the card.
  return (
    `<li><article class="sb-bp-card"${change ? ` data-kind="${change.kind}"` : ''}>` +
    `<button type="button" class="sb-bp-cover" ${target}${opensPage ? ' aria-haspopup="dialog"' : ''}>${title}</button>${change?.kind === 'deleted' ? '' : copyHtml(item)}${changeHtml(marks, item, node, 'data-bp-peek')}` +
    `<div class="sb-bp-meta" ${target}>${meta.join('')}</div>` +
    (!isShort && (problems.length || extras) ? `<div class="sb-bp-problems" ${target}>${problems.join('')}${extras}</div>` : '') +
    filesHtml(marks, item, state, node?.children) +
    `</article></li>`
  );
}

/** The cards of a node: its stories, and on the board also the items without stories. */
const cardsOf = (node: SpecNode, view: SpecView): readonly SpecItem[] =>
  view === 'board' ? [...node.stories, ...itemsWithoutStories(node)] : node.stories;

const matching = (cards: readonly SpecItem[], shown: ReadonlySet<string> | null): readonly SpecItem[] =>
  shown ? cards.filter((card) => shown.has(card.key)) : cards;

const rowsOf = ({ model, scope, sort, times }: BoardPageData): SpecNode[] =>
  model ? boardRows(model, scopeNode(model, scope), sort, times) : [];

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
      ? `<button type="button" class="sb-bp-name" data-bp-open="${key}">${escapeHtml(node.title)}</button>`
      : `<span class="sb-bp-name">${escapeHtml(node.title)}</span>`;
    const priority = item && isStory ? priorityOf(item) : null;
    const stages = item && isStory ? activeStages(item, columnOf(item.status, model.statuses)) : null;
    const notes = item ? dependencyHtml(model, item, false) + conflictHtml(model, item) : '';
    const progress = isStory ? (stages ? stageHtml(stages) : '') : progressHtml(model, node) || '<span>No stories yet</span>';
    if (progress || notes) hasProgress = true;
    const icon = item ? specIconHtml(specItemIcon(item, model.statuses)) : '';
    const status = item ? escapeHtml(item.status || (isStory ? 'No status' : '')) : '';
    return (
      `<tr${isStory ? '' : ' class="sb-bp-branch"'}>` +
      `<td><div class="sb-bp-item" style="--sb-depth:${depth}">${twist}${item ? (isStory ? '' : icon) + idHtml(model, item) : ''}${name}${item ? kindHtml(item) : ''}${copyHtml(item)}${visualsHtml(marks, item)}${changeHtml(marks, item, node)}</div></td>` +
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

/** Names one column, or one column of a board row, in the page state. */
const cellKey = (column: ColumnKey, row?: SpecNode): string => (row ? `${column} ${row.key}` : column);

const columnTitle = (column: ColumnKey, total: number): string =>
  `<span data-spec-tone="${column}" title="${COLUMN_NAMES[column]}">${iconSvg(`state-${column}`, 16)}</span>${COLUMN_NAMES[column]} <span class="sb-bp-count">${total}</span>`;

/** One set of columns. In a board row the titles show only in narrow panes, where the columns stack. */
function columnsHtml(model: SpecModel, columns: readonly ColumnKey[], stories: readonly SpecItem[], state: BoardPageState, marks: BoardPageMarks, row?: SpecNode): string {
  const tag = row ? 'h3' : 'h2';
  return columns.map((column) => {
    const own = stories.filter((s) => (columnOf(s.status, model.statuses) ?? 'none') === column);
    const cell = cellKey(column, row);
    const limit = state.shown[cell] ?? (row ? ROW_PAGE : PAGE);
    const rest = own.length - limit;
    return (
      `<section class="sb-bp-col${own.length ? '' : ' is-empty'}" data-bp-col="${column}">` +
      `<${tag}>${columnTitle(column, own.length)}</${tag}>` +
      `<ul data-bp-cell="${escapeHtml(cell)}">${own.slice(0, limit).map((s) => cardHtml(model, s, marks, state)).join('')}</ul>` +
      (rest > 0 ? `<button type="button" class="sb-bp-more" data-bp-more="${escapeHtml(cell)}">Show ${Math.min(rest, PAGE)} more${iconSvg('chevron-down', 14)}</button>` : '') +
      `</section>`
    );
  }).join('');
}

const inProgress = (model: SpecModel, row: SpecNode): boolean => columnCounts(model, row.stories).progress > 0;

/** Rows with work in progress start open. Without any, the first row does, so that the board shows some cards. Items without stories show only there, so their row starts open too. */
const isRowOpen = (model: SpecModel, rows: readonly SpecNode[], row: SpecNode, state: BoardPageState): boolean =>
  state.rows[row.key] ?? (isNoStoriesRow(row) || inProgress(model, row) || (row === rows[0] && !rows.some((one) => inProgress(model, one))));

/** A search shows only the rows with a match, all open. */
function rowHtml(model: SpecModel, columns: readonly ColumnKey[], rows: readonly SpecNode[], row: SpecNode, found: readonly SpecItem[], state: BoardPageState, marks: BoardPageMarks): string {
  const locked = state.query.trim() !== '';
  const inRow = new Set(row.stories);
  const stories = found.filter((story) => inRow.has(story));
  if (stories.length === 0) return '';
  const { item } = row;
  const key = escapeHtml(row.key);
  const title = escapeHtml(row.title);
  const open = locked || isRowOpen(model, rows, row, state);
  const name = model.nodes.has(row.key)
    ? `<button type="button" class="sb-bp-name" data-bp-scope="${key}" title="Open the board of this item">${title}</button>`
    : `<span class="sb-bp-name">${title}</span>`;
  return (
    `<section class="sb-bp-row"><div class="sb-bp-row-head">` +
    `<button type="button" class="sb-bp-twist" data-bp-row="${key}" aria-expanded="${open}" aria-label="${isNoStoriesRow(row) ? '' : 'Stories in '}${title}"${locked ? ' disabled' : ''}>${treeChevronHtml(open)}</button>` +
    `<h2>${item ? specIconHtml(specItemIcon(item, model.statuses)) + idHtml(model, item) : ''}${name}${copyHtml(item)}${changeHtml(marks, item, row)}</h2>` +
    `<div class="sb-bp-line">${progressHtml(model, row)}${filesButtonHtml(marks, item, state)}</div></div>` +
    filesHtml(marks, item, state) +
    (open ? `<div class="sb-bp-cols">${columnsHtml(model, columns, stories, state, marks, row)}</div>` : '') +
    `</section>`
  );
}

function resultsHtml(data: BoardPageData, state: BoardPageState): string {
  const { model } = data;
  if (!model) {
    return `<p class="sb-bp-empty" role="status">${data.failed ? 'The specs could not be read. Reload the page to try again.' : 'Reading specs…'}</p>`;
  }
  if (model.items.size === 0) return `<p class="sb-bp-empty">No specs found in this workspace.</p>`;
  const node = scopeNode(model, data.scope);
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
  const style = `style="--sb-bp-n:${columns.length}"`;
  const rows = rowsOf(data);
  if (rows.length === 0) return `<div class="sb-bp-cols" ${style}>${columnsHtml(model, columns, found, state, data)}</div>`;
  const counts = columnCounts(model, found);
  const titles = columns.map((column) => `<h2>${columnTitle(column, counts[column])}</h2>`).join('');
  return (
    `<div class="sb-bp-rows" ${style}><div class="sb-bp-cols sb-bp-heads">${titles}</div>` +
    `${rows.map((row) => rowHtml(model, columns, rows, row, found, state, data)).join('')}</div>`
  );
}

/** The rows that the one button opens and closes, and those that are open now. */
interface Openable { keys: readonly string[]; open: readonly string[] }

function openableOf(data: BoardPageData, state: BoardPageState): Openable {
  const none: Openable = { keys: [], open: [] };
  if (!data.model || state.query.trim()) return none;
  const node = scopeNode(data.model, data.scope);
  if (data.view === 'board') {
    const rows = rowsOf(data);
    return { keys: rows.map((row) => row.key), open: rows.filter((row) => isRowOpen(data.model!, rows, row, state)).map((row) => row.key) };
  }
  const withFiles = leavesWithFiles(data, node);
  const branches = branchKeys(node);
  // "Expand all" stops at the stories, unless there are only stories.
  const keys = branches.length > 0 ? branches : withFiles;
  const all = new Set([...branches, ...withFiles]);
  return { keys, open: state.expanded.filter((key) => all.has(key)) };
}

/** What the next press does: close all rows, then open the ones from before, then open all. */
function nextExpand(data: BoardPageData, state: BoardPageState): { act: 'none' | 'before' | 'all'; open: readonly string[] } | null {
  const { keys, open } = openableOf(data, state);
  if (keys.length === 0) return null;
  const isAll = (some: readonly string[]): boolean => keys.every((key) => some.includes(key));
  const known = new Set([...keys, ...(data.files?.keys() ?? [])]);
  const before = (state.before[data.view] ?? []).filter((key) => known.has(key));
  const isBefore = before.length === open.length && before.every((key) => open.includes(key));
  if (open.length === 0) return before.length > 0 && !isAll(before) ? { act: 'before', open: before } : { act: 'all', open: keys };
  if (isBefore && !isAll(open)) return { act: 'all', open: keys };
  return { act: 'none', open: [] };
}

const EXPANDS = {
  none: { label: 'Collapse all', icon: 'collapse-all' },
  before: { label: 'Expand the rows that were open before', icon: 'history' },
  all: { label: 'Expand all', icon: 'expand-all' },
} as const;

function expandHtml(data: BoardPageData, state: BoardPageState): string {
  const next = nextExpand(data, state);
  if (!next) return '';
  const { label, icon } = EXPANDS[next.act];
  return `<button type="button" class="sb-btn sb-btn-icon" data-bp-expand title="${label}" aria-label="${label}">${iconSvg(icon, 16)}</button>`;
}

const hasTools = ({ model, scope }: BoardPageData): boolean => !!model && scopeNode(model, scope).children.length > 0;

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
  const options = SPEC_SORTS.filter((s) => s !== 'updated' || data.times).map((s) => `<option value="${s}"${s === data.sort ? ' selected' : ''}>${SORT_NAMES[s]}</option>`).join('');
  const views = SPEC_VIEWS.map((v) =>
    `<button type="button" class="sb-seg-btn" data-bp-view="${v}" aria-pressed="${v === data.view}">${iconSvg(VIEWS[v].icon, 14)}${VIEWS[v].name}</button>`).join('');
  return (
    `<div class="sb-bp-tools">` +
    `<div class="sb-seg" role="group" aria-label="View">${views}</div>` +
    `<span class="sb-bp-actions">${expandHtml(data, state)}</span>` +
    `<label class="sb-bp-find">${iconSvg('search', 14)}${hidden(SEARCH_LABEL)}<input type="search" data-bp-input="query" placeholder="${SEARCH_LABEL}" value="${escapeHtml(state.query)}" autocomplete="off"></label>` +
    `<label class="sb-bp-sort">Sort by <select class="sb-select" data-bp-input="sort">${options}</select></label>` +
    `<button type="button" class="sb-btn" data-bp-columns aria-haspopup="dialog" title="Choose the column of each status">Columns</button>` +
    `<p class="sb-sr-only sb-bp-live" aria-live="polite">${countText(data, state)}</p>` +
    `</div>`
  );
}

/** Pure HTML so tests need no browser. */
export function renderBoardPageHtml(data: BoardPageData, state: BoardPageState): string {
  const head = data.model && data.model.items.size > 0 ? headHtml(data.model, scopeNode(data.model, data.scope), data, state) : '';
  return (
    `<div class="sb-bp"><header class="sb-bp-head">${head}</header>` +
    (hasTools(data) ? toolsHtml(data, state) : '') +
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
  const state: BoardPageState = { query: initial?.query ?? '', shown: { ...initial?.shown }, expanded: initial?.expanded ?? [], rows: { ...initial?.rows }, before: { ...initial?.before } };
  // Restored once there is content to scroll.
  let pendingScroll = initial?.scrollTop;

  const getState = (): BoardPageState => ({
    query: state.query,
    shown: { ...state.shown },
    expanded: state.expanded,
    rows: { ...state.rows },
    before: { ...state.before },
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
    const actions = part('.sb-bp-actions');
    if (actions) actions.innerHTML = expandHtml(current, state);
    const live = part('.sb-bp-live');
    if (live) live.textContent = countText(current, state);
  };
  const renderHead = (): void => {
    const head = part('.sb-bp-head');
    if (head && current.model) head.innerHTML = headHtml(current.model, scopeNode(current.model, current.scope), current, state);
  };
  const syncView = (): void => {
    for (const button of container.querySelectorAll('[data-bp-view]')) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-bp-view') === current.view));
    }
  };
  /** The pressed button was drawn again, so its copy takes the focus. */
  const refocus = (attribute: string, value: string): void => {
    [...container.querySelectorAll<HTMLElement>(`[${attribute}]`)].find((el) => el.getAttribute(attribute) === value)?.focus();
  };
  const rowsNow = (): SpecNode[] =>
    current.view === 'board' ? rowsOf(current) : [];
  const setQuery = (text: string): void => {
    state.query = text;
    renderResults();
    changed();
  };

  /** The file or board that a press on this element opens. */
  const targetOf = (event: Event): { el: HTMLElement; path: string | null; open: (() => void) | null } | null => {
    // On a card, a press between the lines counts for the card.
    const hit = event.target as Element;
    const el = hit.closest<HTMLElement>('[data-bp-open],[data-bp-peek],[data-bp-scope],[data-bp-file],button,input,select') ??
      hit.closest('.sb-bp-card')?.querySelector<HTMLElement>('.sb-bp-cover');
    const key = el?.getAttribute('data-bp-open') ?? el?.getAttribute('data-bp-peek');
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
  const openPage = (key: string): void => {
    const item = readable(key);
    if (!item) return;
    changed(); // Saves the scroll position for Back.
    host.openFile(item.path, item.heading);
  };
  /**
   * Moves the focus to the card, or to the ID of the blocking story, so that it returns there after the sheet closes.
   * The result finds the same place if the board was drawn again in the meantime.
   */
  const openerOf = (el: HTMLElement): (() => HTMLElement | null) => {
    const coverOf = (inside: Element) => inside.closest('.sb-bp-card')?.querySelector<HTMLElement>('.sb-bp-cover') ?? null;
    const card = coverOf(el)?.getAttribute('data-bp-peek');
    const ref = el.matches('.sb-bp-ref') ? el.getAttribute('data-bp-peek') : null;
    (ref ? el : coverOf(el))?.focus({ preventScroll: true });
    return () => {
      const cover = [...container.querySelectorAll<HTMLElement>('.sb-bp-cover')].find((c) => c.getAttribute('data-bp-peek') === card);
      const refs = ref ? [...(cover?.closest('.sb-bp-card')?.querySelectorAll<HTMLElement>('.sb-bp-ref') ?? [])] : [];
      return refs.find((r) => r.getAttribute('data-bp-peek') === ref) ?? cover ?? null;
    };
  };
  /** Enter on a card shows the sheet, as a click does. Ctrl+Enter (Cmd+Enter on a Mac) opens the full page. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    const key = (event.target as Element).closest('.sb-bp-cover')?.getAttribute('data-bp-peek');
    if (!key) return;
    event.preventDefault();
    openPage(key);
  };

  const onClick = (event: MouseEvent): void => {
    const newTab = wantsNewTab(event) ? targetOf(event)?.open : null;
    if (newTab) return newTab();
    const hit = event.target as Element;
    // A press on the summary box counts for its link, but not after the user selected text or beside a file in the list.
    const box = hit.closest('.sb-bp-files') || container.ownerDocument.getSelection?.()?.isCollapsed === false ? null : hit.closest('.sb-bp-about:not(.is-bare)');
    // A press on the empty space of a parent row counts for its arrow.
    const el = hit.closest<HTMLElement>('[data-bp-copy],[data-bp-open],[data-bp-peek],[data-bp-file],[data-bp-visuals],[data-bp-preview],[data-bp-scope],[data-bp-more],[data-bp-clear],[data-bp-all],[data-bp-view],[data-bp-toggle],[data-bp-row],[data-bp-expand],[data-bp-columns]') ??
      hit.closest('.sb-bp-row-head, .sb-bp-list tbody tr')?.querySelector('.sb-bp-twist:not(:disabled)') ??
      box?.querySelector<HTMLElement>('.sb-bp-read');
    if (!el) return;
    const open = el.getAttribute('data-bp-open');
    const peek = el.getAttribute('data-bp-peek');
    const visuals = el.getAttribute('data-bp-visuals');
    const preview = el.getAttribute('data-bp-preview');
    const scope = el.getAttribute('data-bp-scope');
    const more = el.getAttribute('data-bp-more');
    const view = SPEC_VIEWS.find((v) => v === el.getAttribute('data-bp-view'));
    const toggle = el.getAttribute('data-bp-toggle');
    const rowKey = el.getAttribute('data-bp-row');
    const expand = el.getAttribute('data-bp-expand');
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
    } else if (open !== null) {
      openPage(open);
    } else if (peek !== null) {
      const item = readable(peek);
      if (item) host.peekSpec?.(item.path, item.heading, openerOf(el));
    } else if (visuals !== null) {
      host.openVisuals(visuals);
    } else if (preview !== null) {
      host.openPreview?.(preview);
    } else if (scope !== null) {
      host.openScope(scope);
    } else if (el.getAttribute('data-bp-columns') !== null) {
      host.openColumns?.();
    } else if (view) {
      if (view === current.view) return;
      current = { ...current, view };
      syncView();
      renderResults();
      host.onViewChange(view);
    } else if (toggle !== null) {
      state.expanded = state.expanded.includes(toggle) ? state.expanded.filter((key) => key !== toggle) : [...state.expanded, toggle];
      renderHead();
      renderResults();
      refocus('data-bp-toggle', toggle);
      changed();
    } else if (rowKey !== null) {
      const rows = rowsNow();
      const row = rows.find((r) => r.key === rowKey);
      if (!row) return;
      state.rows = { ...state.rows, [rowKey]: !isRowOpen(current.model!, rows, row, state) };
      renderResults();
      refocus('data-bp-row', rowKey);
      changed();
    } else if (expand !== null) {
      const next = nextExpand(current, state);
      if (!next) return;
      const { keys, open: openNow } = openableOf(current, state);
      // Only a choice of the user is worth coming back to.
      if (next.act === 'none' && !keys.every((key) => openNow.includes(key))) state.before = { ...state.before, [current.view]: openNow };
      if (current.view === 'board') state.rows = { ...state.rows, ...Object.fromEntries(keys.map((key) => [key, next.open.includes(key)])) };
      else state.expanded = [...state.expanded.filter((key) => !openNow.includes(key)), ...next.open];
      renderResults();
      refocus('data-bp-expand', expand);
      changed();
    } else if (more !== null) {
      const before = state.shown[more] ?? (more.includes(' ') ? ROW_PAGE : PAGE);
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
  /** Marks the card or list row that blocks the story whose link is under the pointer or has focus. If the card is hidden, marks its board row. */
  const onPoint = (event: Event): void => {
    const ref = (event.target as Element).closest('.sb-bp-blocked .sb-bp-ref');
    const key = ref?.getAttribute('data-bp-open') ?? ref?.getAttribute('data-bp-peek');
    container.querySelectorAll('.is-blocker').forEach((el) => el.classList.remove('is-blocker'));
    if (!key) return;
    const named = (selector: string, attribute: string, value: string | undefined): Element | undefined =>
      [...container.querySelectorAll(selector)].find((el) => el.getAttribute(attribute) === value);
    const blocker =
      (named('.sb-bp-cover', 'data-bp-peek', key) ?? named('.sb-bp-name', 'data-bp-open', key))?.closest('.sb-bp-card, tr') ??
      named('.sb-bp-twist', 'data-bp-row', rowsNow().find((row) => row.stories.some((s) => s.key === key))?.key ?? '')?.closest('.sb-bp-row-head');
    blocker?.classList.add('is-blocker');
  };
  const onInput = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (input.getAttribute('data-bp-input') === 'query' && input.value !== state.query) setQuery(input.value);
  };
  const onChange = (event: Event): void => {
    const select = event.target as HTMLSelectElement;
    if (select.getAttribute('data-bp-input') !== 'sort') return;
    const sort = SPEC_SORTS.find((s) => s === select.value);
    if (!sort) return;
    current = { ...current, sort };
    renderResults();
    host.onSortChange(sort);
  };

  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);
  container.addEventListener('auxclick', onAuxClick);
  container.addEventListener('mousedown', onMouseDown);
  container.addEventListener('contextmenu', onContextMenu);
  container.addEventListener('input', onInput);
  container.addEventListener('change', onChange);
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
      if (sameScope && next.model === current.model && next.sort === current.sort && next.times === current.times && next.view === current.view && next.changes === current.changes && next.visuals === current.visuals && next.files === current.files && next.widths === current.widths && next.failed === current.failed) return;
      const keepTools = sameScope && hasTools(current) && hasTools(next);
      const scrollTop = scroller.scrollTop;
      current = next;
      if (!sameScope) state.shown = {};
      if (keepTools) {
        renderHead();
        const select = part('[data-bp-input="sort"]') as HTMLSelectElement | null;
        if (select) select.value = next.sort;
        syncView();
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
      container.removeEventListener('change', onChange);
      container.removeEventListener('pointerover', onPoint);
      container.removeEventListener('focusin', onPoint);
      columns.destroy();
      container.innerHTML = '';
    },
  };
}
