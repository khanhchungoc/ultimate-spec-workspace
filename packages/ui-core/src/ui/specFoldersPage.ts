/**
 * Full-page Spec Folders configuration view rendered inside the main Spec Browser tab.
 * Lets users inspect files in the sidebar while assigning or ignoring folders and seeing a live spec preview.
 */
import { SPEC_LEVELS, type SpecLevel, type SpecLevelsMode } from '../../../shared/src/specs.ts';
import type { SpecItem } from '../specBoard.ts';
import { type LevelChoice, type LevelChoices, type LevelRow } from '../specClues.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';

export interface SpecFoldersPageRequest {
  rows: readonly LevelRow[];
  mode: SpecLevelsMode;
  /** Picked folder scope, or '' for the whole workspace. */
  dir: string;
  /** Returns the spec items that the current choices would show. */
  preview(choices: LevelChoices): Promise<readonly SpecItem[]>;
  onSave(choices: LevelChoices, found: number): Promise<void> | void;
  onCancel(): void;
}

export interface SpecFoldersPageController {
  destroy(): void;
}

export interface SpecFolderNode {
  path: string;
  /** Path segment below `above`. Empty intermediate folders with one child are joined. */
  name: string;
  depth: number;
  row: LevelRow | null;
  above: SpecFolderNode | null;
  below: SpecFolderNode[];
}

type FilterMode = 'all' | 'active' | 'modified';

const TOP_FILES_LABEL = 'Top-level files';
const PREVIEW_CAP = 30;
const DEBOUNCE_MS = 160;
const AUTO_COLLAPSE_FROM = 18;

const LEVEL_LABELS: Record<SpecLevel, string> = {
  initiative: 'Initiatives',
  epic: 'Epics',
  feature: 'Features',
  story: 'Stories',
};

const LEVEL_SINGULAR: Record<SpecLevel, string> = {
  initiative: 'Initiative',
  epic: 'Epic',
  feature: 'Feature',
  story: 'Story',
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

/** Counts detected items by level in hierarchy order. */
export function summarizeSpecCounts(items: readonly Pick<SpecItem, 'level'>[]): { level: SpecLevel; count: number }[] {
  return SPEC_LEVELS.map((level) => ({
    level,
    count: items.filter((item) => item.level === level).length,
  })).filter((entry) => entry.count > 0);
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

function pageHeading(mode: SpecLevelsMode): { title: string; subtitle: string; primaryLabel: string } {
  if (mode === 'setup') {
    return {
      title: 'Set up spec folders',
      subtitle: 'Choose which folders hold specs so Ultimate Spec Explorer can show them in the Specs sidebar and Spec Board. No files are edited or moved.',
      primaryLabel: 'Open as Specs',
    };
  }
  if (mode === 'ask') {
    return {
      title: 'Open folder as Specs',
      subtitle: 'Confirm what each folder holds so Ultimate Spec Explorer can organize the Specs sidebar and Spec Board. No files are edited or moved.',
      primaryLabel: 'Open as Specs',
    };
  }
  return {
    title: 'Configure spec folders',
    subtitle: 'Choose how Ultimate Spec Explorer reads Markdown folders. Changes update the Specs sidebar and Spec Board without editing or moving any files.',
    primaryLabel: 'Save & apply',
  };
}

function buildSelectOptions(doc: Document, node: SpecFolderNode): HTMLOptionElement[] {
  const options: [LevelChoice, string][] = [[ 'auto', formatAutoOptionLabel(node.row) ]];
  if (node.row) {
    for (const level of SPEC_LEVELS) options.push([level, LEVEL_LABELS[level]]);
    if (node.path !== '') options.push(['ignore', 'Ignore']);
  } else {
    options.push(['ignore', 'Ignore folder & subfolders']);
  }
  return options.map(([value, label]) => {
    const opt = doc.createElement('option');
    opt.value = value;
    opt.textContent = label;
    return opt;
  });
}

function renderPreviewBody(
  previewBodyEl: HTMLElement,
  items: readonly SpecItem[] | null,
  allIgnored: boolean,
  allAuto: boolean,
  mode: SpecLevelsMode
): void {
  if (!items) {
    previewBodyEl.innerHTML =
      `<div class="sb-sfp-preview-empty">` +
      `<p>Could not preview specs right now. You can still save your folder rules.</p>` +
      `</div>`;
    return;
  }
  if (items.length === 0) {
    const msg = allIgnored
      ? 'All folders are ignored. The Specs sidebar and Spec Board will be empty.'
      : mode === 'setup' && allAuto
        ? 'Choose a spec level (Initiatives, Epics, Features, or Stories) for at least one folder to preview your specs.'
        : 'No specs found with these folder rules.';
    previewBodyEl.innerHTML = `<div class="sb-sfp-preview-empty"><p>${escapeHtml(msg)}</p></div>`;
    return;
  }

  const counts = summarizeSpecCounts(items);
  const chipsHtml = counts
    .map(({ level, count }) => {
      const label = count === 1 ? LEVEL_SINGULAR[level] : LEVEL_LABELS[level];
      return `<span class="sb-sfp-chip is-${level}"><span class="sb-sfp-dot is-${level}" aria-hidden="true"></span><strong>${count}</strong> ${escapeHtml(label)}</span>`;
    })
    .join('');

  const shown = items.slice(0, PREVIEW_CAP);
  const listHtml = shown
    .map((item) => {
      const pathText = item.path ? `<span class="sb-sfp-item-path sb-truncate">${escapeHtml(item.path)}</span>` : '';
      return (
        `<li class="sb-sfp-preview-item">` +
        `<span class="sb-sfp-badge is-${item.level}">${escapeHtml(LEVEL_SINGULAR[item.level])}</span>` +
        `<span class="sb-sfp-item-text">` +
        `<span class="sb-sfp-item-title sb-truncate">${escapeHtml(item.title)}</span>` +
        pathText +
        `</span>` +
        `</li>`
      );
    })
    .join('');

  const moreHtml =
    items.length > PREVIEW_CAP
      ? `<p class="sb-sfp-preview-more">… and ${items.length - PREVIEW_CAP} more specs</p>`
      : '';

  previewBodyEl.innerHTML =
    `<div class="sb-sfp-chips">${chipsHtml}</div>` +
    `<ul class="sb-sfp-preview-list">${listHtml}</ul>` +
    moreHtml;
}

/** Mounts the Spec Folders configuration page into `container` (the main document area). */
export function createSpecFoldersPage(container: HTMLElement, req: SpecFoldersPageRequest): SpecFoldersPageController {
  const doc = container.ownerDocument;
  const copy = pageHeading(req.mode);
  const change = req.mode === 'change';
  const nodes = buildSpecFolderNodes(req.rows);

  const page = doc.createElement('div');
  page.className = 'sb-page sb-sfp';

  const scopeBadge = req.dir
    ? `<span class="sb-sfp-scope" title="${escapeHtml(req.dir)}">${iconSvg('folder', 13)}<span class="sb-truncate">${escapeHtml(req.dir)}</span></span>`
    : '';

  page.innerHTML =
    `<header class="sb-page-header sb-sfp-header">` +
    `<div class="sb-page-title-row">` +
    `<h1 class="sb-page-title">${escapeHtml(copy.title)}</h1>` +
    scopeBadge +
    `</div>` +
    `<p class="sb-sfp-subtitle">${escapeHtml(copy.subtitle)}</p>` +
    `<dl class="sb-sfp-legend">` +
    `<div class="sb-sfp-legend-item"><dt>Automatic</dt><dd>Detects specs from file names, headings, and folder names.</dd></div>` +
    `<div class="sb-sfp-legend-item"><dt>Spec level</dt><dd>Treats Markdown files in that folder as Initiatives, Epics, Features, or Stories.</dd></div>` +
    `<div class="sb-sfp-legend-item"><dt>Ignore</dt><dd>Hides that folder and all its subfolders from Specs and the Board.</dd></div>` +
    `</dl>` +
    `</header>` +
    `<form class="sb-sfp-form" novalidate>` +
    `<div class="sb-sfp-layout">` +
    `<section class="sb-sfp-main" aria-label="Folder rules">` +
    `<search class="sb-page-controls sb-sfp-toolbar">` +
    `<div class="sb-page-search">` +
    `<span class="sb-page-search-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
    `<input type="search" class="sb-page-search-input sb-sfp-filter" placeholder="Filter folders by name or path…" aria-label="Filter folders" autocomplete="off" spellcheck="false" />` +
    `<button type="button" class="sb-icon-btn is-sm sb-sfp-filter-clear" aria-label="Clear filter" title="Clear filter" hidden>${iconSvg('close', 12)}</button>` +
    `</div>` +
    `<div class="sb-seg sb-sfp-tabs" role="group" aria-label="Filter folder list">` +
    `<button type="button" class="sb-seg-btn" data-sfp-tab="all" aria-pressed="true">All</button>` +
    `<button type="button" class="sb-seg-btn" data-sfp-tab="active" aria-pressed="false">Specs</button>` +
    `<button type="button" class="sb-seg-btn" data-sfp-tab="modified" aria-pressed="false">Modified</button>` +
    `</div>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-sfp-expand-toggle">Expand all</button>` +
    `</search>` +
    `<ul class="sb-sfp-tree"></ul>` +
    `<p class="sb-sfp-empty" hidden>No folders match this filter.</p>` +
    `</section>` +
    `<aside class="sb-sfp-preview" aria-label="Live spec preview">` +
    `<div class="sb-sfp-preview-head">` +
    `<h2 class="sb-sfp-preview-title">Live spec preview</h2>` +
    `<span class="sb-sfp-preview-status" role="status" aria-live="polite">Checking…</span>` +
    `</div>` +
    `<div class="sb-sfp-preview-body"></div>` +
    `<p class="sb-sfp-preview-note">Saving updates the Specs sidebar and Spec Board immediately. Your files are not modified.</p>` +
    `</aside>` +
    `</div>` +
    `<footer class="sb-sfp-footer">` +
    `<div class="sb-sfp-footer-left">` +
    `<span class="sb-sfp-rules-summary"></span>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-sfp-reset-all" hidden>Reset all to Automatic</button>` +
    `</div>` +
    `<div class="sb-sfp-footer-actions">` +
    `<button type="button" class="sb-btn sb-sfp-cancel">Cancel</button>` +
    `<button type="submit" class="sb-btn sb-btn-primary sb-sfp-save">${escapeHtml(copy.primaryLabel)}</button>` +
    `</div>` +
    `</footer>` +
    `</form>`;

  container.innerHTML = '';
  container.appendChild(page);

  const q = <T extends HTMLElement>(sel: string) => page.querySelector(sel) as T;
  const formEl = q<HTMLFormElement>('.sb-sfp-form');
  const filterEl = q<HTMLInputElement>('.sb-sfp-filter');
  const filterClearEl = q<HTMLButtonElement>('.sb-sfp-filter-clear');
  const tabBtns = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-sfp-tab]'));
  const expandToggleEl = q<HTMLButtonElement>('.sb-sfp-expand-toggle');
  const treeEl = q<HTMLUListElement>('.sb-sfp-tree');
  const emptyEl = q<HTMLParagraphElement>('.sb-sfp-empty');
  const previewStatusEl = q<HTMLElement>('.sb-sfp-preview-status');
  const previewBodyEl = q<HTMLElement>('.sb-sfp-preview-body');
  const rulesSummaryEl = q<HTMLElement>('.sb-sfp-rules-summary');
  const resetAllEl = q<HTMLButtonElement>('.sb-sfp-reset-all');
  const cancelBtn = q<HTMLButtonElement>('.sb-sfp-cancel');
  const saveBtn = q<HTMLButtonElement>('.sb-sfp-save');

  const open = new Set<SpecFolderNode>();
  for (const node of nodes) {
    if (nodes.length >= AUTO_COLLAPSE_FROM && !node.row?.guess && !node.row?.saved) continue;
    for (let up = node.above; up; up = up.above) open.add(up);
  }

  let filterMode: FilterMode = 'all';
  let destroyed = false;
  let submitting = false;
  let seq = 0;
  let foundCount = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingPreview: Promise<void> = Promise.resolve();

  const entries = nodes.map((node, index) => {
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
        syncRows();
      });
    } else {
      const spacer = doc.createElement('span');
      spacer.className = 'sb-sfp-arrow';
      spacer.setAttribute('aria-hidden', 'true');
      li.appendChild(spacer);
    }
    if (arrow) li.appendChild(arrow);

    const icon = doc.createElement('span');
    icon.className = 'sb-sfp-folder-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = iconSvg(node.path === '' ? 'file' : 'folder', 14);
    li.appendChild(icon);

    const info = doc.createElement('div');
    info.className = 'sb-sfp-info';
    const infoId = `sb-sfp-info-${index}`;
    info.id = infoId;
    const nameEl = doc.createElement('div');
    nameEl.className = 'sb-sfp-name sb-truncate';
    nameEl.textContent = node.name;
    nameEl.title = node.path || TOP_FILES_LABEL;
    info.appendChild(nameEl);

    const metaEl = doc.createElement('div');
    metaEl.className = 'sb-sfp-meta sb-truncate';
    if (node.row) {
      const fileCount = `${node.row.files} ${node.row.files === 1 ? 'file' : 'files'}`;
      const examples = node.row.examples.length ? ` · ${node.row.examples.join(', ')}` : '';
      metaEl.textContent = `${fileCount}${examples}`;
      metaEl.title = [node.path, ...node.row.examples].filter(Boolean).join('\n');
    } else {
      metaEl.textContent = 'Folder group (applies Ignore to all subfolders)';
      metaEl.title = node.path;
    }
    info.appendChild(metaEl);

    const inheritedTag = doc.createElement('span');
    inheritedTag.className = 'sb-sfp-inherited';
    inheritedTag.hidden = true;
    info.appendChild(inheritedTag);
    li.appendChild(info);

    const controls = doc.createElement('div');
    controls.className = 'sb-sfp-row-controls';

    const select = doc.createElement('select');
    select.className = 'sb-select sb-sfp-select';
    select.setAttribute('aria-label', `Spec folder rule for ${node.path || TOP_FILES_LABEL}`);
    select.setAttribute('aria-describedby', infoId);
    for (const opt of buildSelectOptions(doc, node)) select.appendChild(opt);
    select.value = initialFolderChoice(node, req.mode);
    controls.appendChild(select);

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'sb-icon-btn is-sm sb-sfp-row-reset';
    resetBtn.title = 'Reset to Automatic';
    resetBtn.setAttribute('aria-label', `Reset ${node.path || TOP_FILES_LABEL} to Automatic`);
    resetBtn.innerHTML = iconSvg('close', 12);
    resetBtn.hidden = select.value === 'auto';
    resetBtn.addEventListener('click', () => {
      select.value = 'auto';
      onChoiceChange(DEBOUNCE_MS);
      select.focus();
    });
    controls.appendChild(resetBtn);

    li.appendChild(controls);
    treeEl.appendChild(li);

    select.addEventListener('change', () => onChoiceChange(DEBOUNCE_MS));
    return { node, li, arrow, select, resetBtn, inheritedTag };
  });

  const entryByPath = new Map(entries.map((entry) => [entry.node.path, entry]));
  const valueOf = (path: string): LevelChoice => (entryByPath.get(path)?.select.value as LevelChoice) ?? 'auto';

  function currentChoices(): LevelChoices {
    const out: Record<string, LevelChoice> = {};
    for (const { node, select } of entries) {
      out[node.path] = select.value as LevelChoice;
    }
    return out;
  }

  function countCustomRules(): number {
    return entries.filter(({ select }) => select.value !== 'auto').length;
  }

  function allIgnored(): boolean {
    const fileEntries = entries.filter(({ node }) => node.row !== null);
    if (fileEntries.length === 0) return false;
    return fileEntries.every(
      ({ node, select }) => select.value === 'ignore' || findIgnoredAncestor(node, valueOf) !== null
    );
  }

  function syncRows(): void {
    const query = filterEl.value.trim().toLowerCase();
    filterClearEl.hidden = !query;

    const customCount = countCustomRules();
    const activeCount = entries.filter(({ node, select }) => Boolean(node.row?.guess) || select.value !== 'auto').length;
    const labels: Record<FilterMode, string> = {
      all: `All (${entries.length})`,
      active: `Specs (${activeCount})`,
      modified: `Modified (${customCount})`,
    };
    for (const btn of tabBtns) {
      const mode = btn.dataset.sfpTab as FilterMode;
      btn.textContent = labels[mode];
      btn.setAttribute('aria-pressed', String(mode === filterMode));
    }

    const matched = new Set<SpecFolderNode>();
    const filtering = query !== '' || filterMode !== 'all';
    if (filtering) {
      for (const { node, select } of entries) {
        const label = (node.path || TOP_FILES_LABEL).toLowerCase();
        const textOk = !query || label.includes(query);
        const tabOk =
          filterMode === 'all' ||
          (filterMode === 'modified' && select.value !== 'auto') ||
          (filterMode === 'active' && (Boolean(node.row?.guess) || select.value !== 'auto'));
        if (!textOk || !tabOk) continue;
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

    for (const { node, li, arrow, select, resetBtn, inheritedTag } of entries) {
      const ignoredBy = findIgnoredAncestor(node, valueOf);
      const isCustom = select.value !== 'auto';
      li.classList.toggle('is-custom', isCustom && !ignoredBy);
      li.classList.toggle('is-ignored', select.value === 'ignore');
      li.classList.toggle('is-inherited-ignore', Boolean(ignoredBy));
      select.disabled = Boolean(ignoredBy);
      resetBtn.hidden = !isCustom || Boolean(ignoredBy);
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

    emptyEl.hidden = visibleCount > 0 || entries.length === 0;
    if (entries.length === 0) {
      emptyEl.textContent = 'No Markdown folders found in this workspace.';
      emptyEl.hidden = false;
    } else if (visibleCount === 0) {
      emptyEl.textContent =
        filterMode === 'modified' && customCount === 0
          ? 'No custom folder rules yet. All folders use Automatic.'
          : 'No folders match this filter.';
    }

    rulesSummaryEl.textContent =
      customCount === 0
        ? 'All folders use Automatic detection'
        : `${customCount} custom folder ${customCount === 1 ? 'rule' : 'rules'}`;
    resetAllEl.hidden = customCount === 0;
  }

  function setBlocked(blocked: boolean): void {
    saveBtn.setAttribute('aria-disabled', String(blocked));
  }

  async function runPreview(): Promise<void> {
    timer = null;
    const mine = seq;
    let items: readonly SpecItem[] | null = null;
    try {
      items = await req.preview(currentChoices());
    } catch {
      // Allow saving even if preview fails.
    }
    if (mine !== seq || destroyed) return;
    foundCount = items?.length ?? 0;
    const ignored = allIgnored();
    const allAuto = entries.every(({ select }) => select.value === 'auto');
    previewStatusEl.textContent = !items
      ? 'Preview unavailable'
      : items.length === 0
        ? '0 specs'
        : `${items.length} ${items.length === 1 ? 'spec' : 'specs'}`;
    renderPreviewBody(previewBodyEl, items, ignored, allAuto, req.mode);
    setBlocked(Boolean(items) && foundCount === 0 && !ignored && !change);
  }

  function onChoiceChange(wait: number): void {
    seq++;
    if (timer) clearTimeout(timer);
    syncRows();
    if (!change) saveBtn.textContent = allIgnored() ? 'Save' : copy.primaryLabel;
    previewStatusEl.textContent = 'Updating…';
    timer = setTimeout(() => {
      pendingPreview = runPreview();
    }, wait);
  }

  filterEl.addEventListener('input', () => syncRows());
  filterClearEl.addEventListener('click', () => {
    filterEl.value = '';
    syncRows();
    filterEl.focus();
  });

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      filterMode = btn.dataset.sfpTab as FilterMode;
      syncRows();
    });
  }

  expandToggleEl.addEventListener('click', () => {
    const expandable = entries.filter(({ arrow }) => arrow !== null);
    const allExpanded = expandable.every(({ node }) => open.has(node));
    open.clear();
    if (!allExpanded) expandable.forEach(({ node }) => open.add(node));
    syncRows();
  });

  resetAllEl.addEventListener('click', () => {
    for (const { select } of entries) select.value = 'auto';
    onChoiceChange(0);
  });

  cancelBtn.addEventListener('click', () => {
    if (!submitting) req.onCancel();
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    if (submitting) return;
    void (async () => {
      submitting = true;
      saveBtn.disabled = true;
      try {
        for (let mine = -1; mine !== seq && !destroyed; ) {
          mine = seq;
          if (timer) {
            clearTimeout(timer);
            pendingPreview = runPreview();
          }
          await pendingPreview;
        }
        if (destroyed || saveBtn.getAttribute('aria-disabled') === 'true') return;
        await req.onSave(currentChoices(), foundCount);
      } finally {
        submitting = false;
        if (!destroyed) saveBtn.disabled = false;
      }
    })();
  });

  syncRows();
  setBlocked(!change);
  onChoiceChange(0);

  return {
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      if (page.parentElement === container) page.remove();
    },
  };
}
