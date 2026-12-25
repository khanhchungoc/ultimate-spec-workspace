/**
 * The exceptions of the Spec folders page: a folder list to ignore folders, or to set the level of their files.
 * It is closed at first, because most setups do not need it.
 */
import { SPEC_LEVELS, type SpecLevel, type SpecLevelsMode } from '../../../shared/src/specs.ts';
import type { LevelChoice, LevelChoices, LevelRow } from '../specClues.ts';
import { iconSvg } from './icons.ts';
import { middleTruncatePath } from './searchShared.ts';

export interface SpecFolderNode {
  path: string;
  /** Path segment below `above`. Empty intermediate folders with one child are joined. */
  name: string;
  depth: number;
  row: LevelRow | null;
  above: SpecFolderNode | null;
  below: SpecFolderNode[];
}

const TOP_FILES_LABEL = 'Top-level files';
const AUTO_COLLAPSE_FROM = 18;
/** With fewer folders, a filter is only in the way. */
const FILTER_FROM = 8;

export const LEVEL_LABELS: Record<SpecLevel, string> = {
  initiative: 'Initiatives',
  epic: 'Epics',
  feature: 'Features',
  story: 'Stories',
};

/** Builds the folder hierarchy from flat level rows, joining empty single-child parents. */
export function buildSpecFolderNodes(rows: readonly LevelRow[]): SpecFolderNode[] {
  const make = (path: string, row: LevelRow | null): SpecFolderNode => ({
    path,
    name: '',
    depth: 0,
    row,
    above: null,
    below: [],
  });
  const root = make('', null);
  const byPath = new Map<string, SpecFolderNode>([['', root]]);
  const at = (path: string): SpecFolderNode => {
    let node = byPath.get(path);
    if (!node) {
      byPath.set(path, (node = make(path, null)));
      at(path.slice(0, Math.max(0, path.lastIndexOf('/')))).below.push(node);
    }
    return node;
  };
  for (const row of rows) if (row.folder) at(row.folder).row = row;

  const out: SpecFolderNode[] = [];
  const visit = (node: SpecFolderNode, above: SpecFolderNode | null): void => {
    while (!node.row && node.below.length === 1) node = node.below[0];
    node.above = above;
    node.depth = above ? above.depth + 1 : 0;
    node.name = above ? node.path.slice(above.path.length + 1) : node.path;
    out.push(node);
    visitChildren(node, node);
  };
  const visitChildren = (node: SpecFolderNode, above: SpecFolderNode | null): void =>
    node.below
      .sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))
      .forEach((child) => visit(child, above));

  visitChildren(root, null);
  const top = rows.find((row) => !row.folder);
  if (top) out.push({ ...make('', top), name: TOP_FILES_LABEL });
  return out;
}

/** Returns the nearest ancestor folder set to `ignore`, or null if none is ignored. */
export function findIgnoredAncestor(
  node: SpecFolderNode,
  valueOf: (path: string) => LevelChoice
): SpecFolderNode | null {
  for (let up = node.above; up; up = up.above) {
    if (valueOf(up.path) === 'ignore') return up;
  }
  return null;
}

/** Formats the Automatic option label so users know what auto-detection currently sees. */
export function formatAutoOptionLabel(row: LevelRow | null): string {
  if (!row) return 'Automatic';
  if (row.guess) return `Automatic (${LEVEL_LABELS[row.guess]})`;
  return 'Automatic (not specs)';
}

/** Initial dropdown value for a folder node based on mode and saved/guessed state. */
export function initialFolderChoice(node: SpecFolderNode, mode: SpecLevelsMode): LevelChoice {
  const row = node.row;
  if (!row) return 'auto';
  if (mode === 'change') return row.saved ?? 'auto';
  if (row.saved) return row.saved;
  if (row.guess) return row.guess;
  return mode === 'setup' ? 'auto' : 'story';
}

/** With examples, the examples give the level, so a folder can only be left out. */
function buildSelectOptions(doc: Document, node: SpecFolderNode, autoDetect: boolean, autoLabel: string): HTMLOptionElement[] {
  const options: [LevelChoice, string][] = [['auto', autoDetect ? autoLabel : 'Include']];
  if (autoDetect && node.row) for (const level of SPEC_LEVELS) options.push([level, LEVEL_LABELS[level]]);
  if (node.path !== '') options.push(['ignore', 'Ignore']);
  return options.map(([value, label]) => {
    const opt = doc.createElement('option');
    opt.value = value;
    opt.textContent = label;
    return opt;
  });
}

export interface SpecFolderTreeOptions {
  mode: SpecLevelsMode;
  autoDetect: boolean;
  /** False: the guesses come from examples, so they say nothing about Automatic. */
  hasGuesses: boolean;
  onChange(): void;
}

export interface SpecFolderTree {
  /** Shows other folders. The choices stay for folders that come back. */
  setRows(rows: readonly LevelRow[]): void;
  setAutoDetect(auto: boolean): void;
  choices(): LevelChoices;
  reset(): void;
  allAuto(): boolean;
  allIgnored(): boolean;
  isFiltering(): boolean;
}

const TREE_TEMPLATE =
  `<summary class="sb-sfp-exceptions-head"><span class="sb-sfp-exceptions-arrow" aria-hidden="true">${iconSvg('chevron-right', 14)}</span>` +
  `<h2 class="sb-sfp-section-title">Exceptions</h2><span class="sb-sfp-exceptions-count"></span></summary>` +
  `<p class="sb-sfp-folders-hint"></p>` +
  `<search class="sb-page-controls sb-sfp-toolbar">` +
  `<div class="sb-page-search">` +
  `<span class="sb-page-search-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
  `<input type="search" class="sb-page-search-input sb-sfp-filter" placeholder="Filter folders…" aria-label="Filter folders" autocomplete="off" spellcheck="false" />` +
  `<button type="button" class="sb-icon-btn is-sm sb-sfp-filter-clear" aria-label="Clear filter" title="Clear filter" hidden>${iconSvg('close', 12)}</button>` +
  `</div>` +
  `<button type="button" class="sb-btn sb-sfp-expand-toggle">Expand all</button>` +
  `</search>` +
  `<ul class="sb-sfp-tree" role="list"></ul>` +
  `<p class="sb-sfp-empty" hidden></p>`;

/** Mounts the list into `container`, a `details` element. */
export function mountSpecFolderTree(container: HTMLElement, req: SpecFolderTreeOptions): SpecFolderTree {
  const doc = container.ownerDocument;
  container.innerHTML = TREE_TEMPLATE;
  const q = <T extends HTMLElement>(sel: string) => container.querySelector(sel) as T;
  const countEl = q<HTMLElement>('.sb-sfp-exceptions-count');
  const hintEl = q<HTMLElement>('.sb-sfp-folders-hint');
  const toolbarEl = q<HTMLElement>('.sb-sfp-toolbar');
  const filterEl = q<HTMLInputElement>('.sb-sfp-filter');
  const filterClearEl = q<HTMLButtonElement>('.sb-sfp-filter-clear');
  const expandToggleEl = q<HTMLButtonElement>('.sb-sfp-expand-toggle');
  const treeEl = q<HTMLUListElement>('.sb-sfp-tree');
  const emptyEl = q<HTMLParagraphElement>('.sb-sfp-empty');

  let autoDetect = req.autoDetect;
  const open = new Set<SpecFolderNode>();
  /** The choices of all folders that were shown before. */
  const kept = new Map<string, { choice: LevelChoice; before: LevelChoice }>();

  const makeEntry = (node: SpecFolderNode, index: number) => {
    const li = doc.createElement('li');
    li.className = node.row ? 'sb-sfp-row' : 'sb-sfp-row is-group';
    li.style.paddingInlineStart = `calc(${node.depth} * var(--space-16) + var(--space-8))`;

    const arrow = node.below.length > 0 ? doc.createElement('button') : null;
    if (arrow) {
      arrow.type = 'button';
      arrow.className = 'sb-sfp-arrow';
      arrow.setAttribute('aria-label', `Toggle subfolders in ${node.path}`);
      arrow.addEventListener('click', () => {
        if (!open.delete(node)) open.add(node);
        sync();
      });
      li.appendChild(arrow);
    } else {
      const spacer = doc.createElement('span');
      spacer.className = 'sb-sfp-arrow';
      spacer.setAttribute('aria-hidden', 'true');
      li.appendChild(spacer);
    }

    const icon = doc.createElement('span');
    icon.className = 'sb-sfp-folder-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = iconSvg(node.path === '' ? 'file' : 'folder', 14);
    li.appendChild(icon);

    const info = doc.createElement('div');
    info.className = 'sb-sfp-info';
    info.id = `sb-sfp-info-${index}`;
    const nameEl = doc.createElement('div');
    nameEl.className = 'sb-sfp-name sb-truncate';
    nameEl.textContent = middleTruncatePath(node.name, 40);
    nameEl.title = node.path || TOP_FILES_LABEL;
    const metaEl = doc.createElement('div');
    metaEl.className = 'sb-sfp-meta sb-truncate';
    if (node.row) {
      const fileCount = `${node.row.files} ${node.row.files === 1 ? 'file' : 'files'}`;
      const examples = node.row.examples.length ? ` · ${node.row.examples.join(', ')}` : '';
      metaEl.textContent = `${fileCount}${examples}`;
      metaEl.title = [node.path, ...node.row.examples].filter(Boolean).join('\n');
    } else {
      metaEl.textContent = 'Only subfolders';
      metaEl.title = node.path;
    }
    const inheritedTag = doc.createElement('span');
    inheritedTag.className = 'sb-sfp-inherited';
    inheritedTag.hidden = true;
    info.append(nameEl, metaEl, inheritedTag);
    li.appendChild(info);

    const controls = doc.createElement('div');
    controls.className = 'sb-sfp-row-controls';
    const select = doc.createElement('select');
    select.className = 'sb-select sb-sfp-select';
    select.setAttribute('aria-label', `Spec folder rule for ${node.path || TOP_FILES_LABEL}`);
    select.setAttribute('aria-describedby', info.id);
    controls.append(select);
    li.appendChild(controls);

    const old = kept.get(node.path);
    const entry = { node, li, arrow, select, inheritedTag, choice: old?.choice ?? initialFolderChoice(node, req.mode), before: old?.before ?? ('auto' as LevelChoice) };
    select.addEventListener('change', () => {
      const next = select.value as LevelChoice;
      // "Include" brings back the level from before "Ignore": it counts again in Automatic.
      if (next === 'ignore') entry.before = entry.choice;
      entry.choice = !autoDetect && next === 'auto' ? entry.before : next;
      sync();
      req.onChange();
    });
    return entry;
  };

  let entries: ReturnType<typeof makeEntry>[] = [];
  let entryByPath = new Map<string, (typeof entries)[number]>();
  const valueOf = (path: string): LevelChoice => entryByPath.get(path)?.choice ?? 'auto';

  const allIgnored = (): boolean => {
    const fileEntries = entries.filter(({ node }) => node.row !== null);
    return (
      fileEntries.length > 0 &&
      fileEntries.every(({ node, choice }) => choice === 'ignore' || findIgnoredAncestor(node, valueOf) !== null)
    );
  };

  /** The choices of a folder depend on the mode. */
  function syncMode(): void {
    hintEl.textContent = autoDetect
      ? 'Ignore folders without specs, or set the type where Automatic is wrong.'
      : 'Your examples set the type. Ignore folders without specs.';
    for (const entry of entries) {
      entry.select.innerHTML = '';
      const autoLabel = req.hasGuesses ? formatAutoOptionLabel(entry.node.row) : 'Automatic';
      for (const opt of buildSelectOptions(doc, entry.node, autoDetect, autoLabel)) entry.select.appendChild(opt);
      // The files at the top cannot be ignored, so with examples there is nothing to choose.
      entry.select.hidden = !autoDetect && entry.node.path === '';
    }
  }

  function sync(): void {
    const query = filterEl.value.trim().toLowerCase();
    filterClearEl.hidden = !query;
    const matched = new Set<SpecFolderNode>();
    const filtering = query !== '';
    if (filtering) {
      for (const { node } of entries) {
        if (!(node.path || TOP_FILES_LABEL).toLowerCase().includes(query)) continue;
        for (let up: SpecFolderNode | null = node; up; up = up.above) matched.add(up);
      }
    }

    const isAncestorOpen = (node: SpecFolderNode): boolean =>
      !node.above || (open.has(node.above) && isAncestorOpen(node.above));

    let visibleCount = 0;
    const expandable = entries.filter(({ arrow }) => arrow !== null);
    const allExpanded = expandable.length > 0 && expandable.every(({ node }) => open.has(node));
    expandToggleEl.hidden = expandable.length === 0;
    expandToggleEl.textContent = allExpanded ? 'Collapse all' : 'Expand all';

    for (const { node, li, arrow, select, choice, inheritedTag } of entries) {
      const ignoredBy = findIgnoredAncestor(node, valueOf);
      select.value = autoDetect || choice === 'ignore' ? choice : 'auto';
      li.classList.toggle('is-custom', select.value !== 'auto' && !ignoredBy);
      li.classList.toggle('is-ignored', choice === 'ignore');
      li.classList.toggle('is-inherited-ignore', Boolean(ignoredBy));
      select.disabled = Boolean(ignoredBy);
      if (ignoredBy) {
        inheritedTag.textContent = `Ignored by ${ignoredBy.name}`;
        inheritedTag.hidden = false;
      } else {
        inheritedTag.textContent = '';
        inheritedTag.hidden = true;
      }

      const show = filtering ? matched.has(node) : isAncestorOpen(node);
      li.hidden = !show;
      if (show) visibleCount++;
      if (arrow) {
        const expanded = filtering ? node.below.some((child) => matched.has(child)) : open.has(node);
        arrow.disabled = filtering;
        arrow.setAttribute('aria-expanded', String(expanded));
        arrow.innerHTML = iconSvg(expanded ? 'chevron-down' : 'chevron-right', 14);
      }
    }

    toolbarEl.hidden = entries.length < FILTER_FROM;
    emptyEl.hidden = visibleCount > 0;
    treeEl.hidden = visibleCount === 0;
    emptyEl.textContent = entries.length === 0 ? 'No folders with Markdown files here.' : 'No folders match this filter.';
    const set = entries.filter(({ choice }) => (autoDetect ? choice !== 'auto' : choice === 'ignore')).length;
    countEl.textContent = set === 0 ? 'Optional' : `${set} ${set === 1 ? 'folder' : 'folders'} set`;
  }

  filterEl.addEventListener('input', () => sync());
  filterEl.addEventListener('keydown', (e) => {
    // Enter would save the page.
    if (e.key === 'Enter') e.preventDefault();
  });
  filterClearEl.addEventListener('click', () => {
    filterEl.value = '';
    sync();
    filterEl.focus();
  });
  expandToggleEl.addEventListener('click', () => {
    const expandable = entries.filter(({ arrow }) => arrow !== null);
    const allExpanded = expandable.every(({ node }) => open.has(node));
    open.clear();
    if (!allExpanded) expandable.forEach(({ node }) => open.add(node));
    sync();
  });

  return {
    setRows(rows) {
      for (const { node, choice, before } of entries) kept.set(node.path, { choice, before });
      const nodes = buildSpecFolderNodes(rows);
      open.clear();
      for (const node of nodes) {
        if (nodes.length >= AUTO_COLLAPSE_FROM && !node.row?.guess && !node.row?.saved) continue;
        for (let up = node.above; up; up = up.above) open.add(up);
      }
      entries = nodes.map(makeEntry);
      entryByPath = new Map(entries.map((entry) => [entry.node.path, entry]));
      treeEl.innerHTML = '';
      treeEl.append(...entries.map(({ li }) => li));
      syncMode();
      sync();
    },
    setAutoDetect(auto) {
      autoDetect = auto;
      syncMode();
      sync();
    },
    choices: () => Object.fromEntries(entries.map(({ node, choice }) => [node.path, choice])),
    reset() {
      kept.clear();
      for (const entry of entries) entry.choice = entry.before = 'auto';
      sync();
    },
    allAuto: () => entries.every(({ choice }) => choice === 'auto'),
    allIgnored,
    isFiltering: () => filterEl.value !== '',
  };
}
