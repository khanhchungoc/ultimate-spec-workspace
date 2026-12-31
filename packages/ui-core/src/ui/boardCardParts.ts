/** What a card or list row shows about the files and the items inside it. Every title, status and path is untrusted text. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SpecVisual } from '../markdown/specVisuals.ts';
import type { SpecItem } from '../specBoard.ts';
import { canPin } from '../specView.ts';
import type { SpecModel, SpecNode } from '../specView.ts';
import type { BoardTicket } from './boardTickets.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg, treeFileIconHtml } from './icons.ts';
import { pinButtonHtml } from './pinButton.ts';
import { specIconHtml, specItemIcon, type SpecFiles } from './specTree.ts';
import type { TicketStatusLookup } from './ticketStatus.ts';

/** What the cards and list rows show about files, by path. */
export interface BoardPageMarks {
  model?: SpecModel | null;
  /** Files that are new or changed. The marks are the same as in the file list. A deleted story stays for a moment. */
  changes?: ReadonlyMap<string, FileChangeState>;
  /** Wireframes, diagrams and images of each spec. */
  visuals?: ReadonlyMap<string, readonly SpecVisual[]>;
  /** The Jira issue or ADO work item of each spec. */
  tickets?: ReadonlyMap<string, BoardTicket>;
  /** The live status of a ticket. Without it, a ticket is only a small link mark. */
  ticketStatus?: TicketStatusLookup;
  /** The other files in the folder of each item. */
  files?: SpecFiles;
  /** This workspace can save pins. */
  pinning?: boolean;
}
/** The open lists. */
type OpenKeys = { expanded: readonly string[] };

export const hidden = (text: string): string => `<span class="sb-sr-only">${escapeHtml(text)}</span>`;
/** An icon without a word: a hint on hover and a label for screen readers. */
export const mark = (icon: string, text: string, cls: string): string =>
  `<span class="sb-bp-mark ${cls}" title="${escapeHtml(text)}">${icon}${hidden(text)}</span>`;

/** A deleted file takes all its items. Another change shows on the file's top item only. */
export function specChange(model: SpecModel | null | undefined, changes: BoardPageMarks['changes'], item: SpecItem | null): FileChangeState | undefined {
  const change = item?.path ? changes?.get(item.path) : undefined;
  return change && (change.kind === 'deleted' || !model?.unmarked.has(item!.key)) ? change : undefined;
}
export const changeOf = (marks: BoardPageMarks, item: SpecItem | null) => specChange(marks.model, marks.changes, item);

/** The change of a file that the spec links to. A drawing in the text belongs to the spec itself. */
export function visualChangeOf(marks: BoardPageMarks, item: SpecItem | null): FileChangeState | undefined {
  if (!item?.path || !marks.changes?.size) return undefined;
  for (const { path } of marks.visuals?.get(item.key) ?? []) {
    const change = path ? marks.changes.get(path) : undefined;
    if (change) return change;
  }
  return undefined;
}

export const hasChangeBelow = (marks: BoardPageMarks, node: SpecNode): boolean =>
  node.children.some((child) => changeOf(marks, child.item) || visualChangeOf(marks, child.item) || hasChangeBelow(marks, child));

export function visualsHtml(marks: BoardPageMarks, item: SpecItem | null): string {
  const visuals = item ? marks.visuals?.get(item.key) : undefined;
  if (!visuals?.length) return '';
  const names = visuals.map((v) => v.name).join(', ');
  const change = changeMarkerHtml(false, visualChangeOf(marks, item) ?? null);
  return `<button type="button" class="sb-bp-visuals${change.cls}" data-bp-visuals="${escapeHtml(item!.key)}" title="${escapeHtml(`Show visuals: ${names}`)}">${iconSvg('diagram', 14)}Visuals${hidden(`: ${names}`)}${change.html}</button>`;
}

export const filesOf = (marks: BoardPageMarks, item: SpecItem | null): readonly string[] => (item && marks.files?.get(item.key)?.files) || [];

/** Names the open file list of an item. In the List tab, the key of a parent already stands for its rows. */
export const filesKey = (item: SpecItem): string => (item.level === 'story' ? item.key : `files ${item.key}`);

/** A button with a count that opens a list inside a card or below the title. */
const toggleHtml = (key: string, open: boolean, locked: boolean, icon: 'folder' | 'list-ul' | 'list-state', text: string, hint: string, of: string): string =>
  `<button type="button" class="sb-bp-visuals sb-bp-files-toggle" data-bp-toggle="${escapeHtml(key)}" aria-expanded="${open}"${locked ? ' disabled' : ''} title="${escapeHtml(hint)}">${iconSvg(icon, 14)}${text}${hidden(of)}${iconSvg('chevron-down', 14)}</button>`;

const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function filesButtonHtml(marks: BoardPageMarks, item: SpecItem | null, state: OpenKeys): string {
  const n = filesOf(marks, item).length;
  if (n === 0) return '';
  const key = filesKey(item!);
  return toggleHtml(key, state.expanded.includes(key), false, 'folder', counted(n, 'file', 'files'), `Files in the folder of this ${item!.level}`, ` in the folder of ${item!.title}`);
}

/** Names the open list of the items inside a card. */
export const itemsKey = (item: SpecItem): string => `items ${item.key}`;

/** The stories and other items inside a card. With `found`, a search, the list is open and shows only the items that it found. */
export function itemsHtml(marks: BoardPageMarks, item: SpecItem, state: OpenKeys, below: readonly SpecNode[], found: ReadonlySet<string> | null): { button: string; list: string } {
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
export const listOfParts = (key: string, parts: readonly string[]): string =>
  `<div class="sb-bp-fold" data-bp-fold="${escapeHtml(key)}"><ul class="sb-bp-files">${parts.map((part) => `<li>${part}</li>`).join('')}</ul></div>`;

/** The files of an item, without those that belong to its stories. */
export function fileParts(marks: BoardPageMarks, item: SpecItem): string[] {
  const { folder, files } = marks.files!.get(item.key)!;
  return files.map((path) => fileHtml(folder, path));
}

export const filesHtml = (marks: BoardPageMarks, item: SpecItem | null, state: OpenKeys): string =>
  item && filesOf(marks, item).length > 0 && state.expanded.includes(filesKey(item)) ? listOfParts(filesKey(item), fileParts(marks, item)) : '';

/** An item below a card. A story shows its state and opens in the sheet. All others open their own board. */
export function childHtml(marks: BoardPageMarks, node: SpecNode): string {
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

/** One mark: that of the item's own file, or a dot if only something below it changed. */
export function changeHtml(marks: BoardPageMarks, item: SpecItem | null, node?: SpecNode, opens: OpenAttribute = 'data-bp-peek', isBelow = Boolean(node && hasChangeBelow(marks, node))): string {
  if (!marks.changes?.size) return '';
  const own = changeMarkerHtml(false, changeOf(marks, item) ?? null);
  const below = changeMarkerHtml(true, isBelow && !own.html ? { updating: false } : null);
  if (!own.html && !below.html) return '';
  return `<span class="sb-bp-change${own.cls}"${item?.path ? ` ${opens}="${escapeHtml(item.key)}"` : ''}>${own.html}${below.html}</span>`;
}

/** What the button says, and its hint. */
function ticketText(ticket: BoardTicket, lookup: TicketStatusLookup | undefined): { text: string; hint: string; state: string } {
  const name = ticket.platform === 'jira' ? 'Jira' : 'ADO';
  if (!ticket.url) {
    return { text: 'Several tickets', state: 'several', hint: `Several ${ticket.mixed ? 'Jira/ADO' : name} tickets. Open the spec to choose.` };
  }
  const found = lookup && ticket.ref ? lookup(ticket.ref) : null;
  if (!found) return { text: '', state: '', hint: `Linked to ${name}` };
  if (found.state === 'ok') return { text: `${name}: ${found.status}`, state: found.state, hint: `${name}: ${found.status}. Open the ticket.` };
  if (found.state === 'loading') return { text: `${name}: …`, state: found.state, hint: `${name}: reading the status. Open the ticket.` };
  return { text: 'Status unavailable', state: found.state, hint: `${name} status unavailable. ${found.reason} Open the ticket.` };
}

/**
 * The mark of a spec with a ticket: its status where the host can read one, else a small link. A click opens the ticket,
 * or the spec if it names several. No ticket number.
 */
export function ticketHtml(marks: BoardPageMarks, item: SpecItem | null): string {
  const ticket = item && marks.tickets?.get(item.key);
  if (!ticket || changeOf(marks, item)?.kind === 'deleted') return '';
  const { text, hint, state } = ticketText(ticket, marks.ticketStatus);
  const label = marks.ticketStatus && text;
  const action = ticket.url ? 'data-bp-ticket' : 'data-bp-peek';
  const look = label ? 'sb-bp-ticket is-label' : 'sb-bp-ticket sb-icon-btn is-sm';
  const inside = `${iconSvg('external', 11)}${label ? `<span class="sb-truncate">${escapeHtml(label)}</span>` : ''}`;
  return `<button type="button" class="${look}"${label ? ` data-state="${state}"` : ''} ${action}="${escapeHtml(item.key)}" title="${escapeHtml(hint)}" aria-label="${escapeHtml(hint)}">${inside}</button>`;
}

/** The pin button of a parent, on a card or a list row. A deleted item has none. */
export function pinHtml(marks: BoardPageMarks, item: SpecItem | null): string {
  if (!marks.pinning || !marks.model || !item || !canPin(marks.model, item) || changeOf(marks, item)?.kind === 'deleted') return '';
  return pinButtonHtml(marks.model, item, `data-bp-pin="${escapeHtml(item.key)}"`);
}
