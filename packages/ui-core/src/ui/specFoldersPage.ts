/**
 * Full-page 3-step Spec Folders wizard rendered inside the main Spec Browser tab.
 * Step 1: Include/ignore folders. Step 2: Automatic detection toggle or drag-and-drop example templates.
 * Step 3: Review learned parent-child links and save to local settings + `.spec-explorer.yaml`.
 */
import {
  SPEC_CONFIG_FILE,
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecLevel,
  type SpecLevelsMode,
  type SpecTemplateRule,
} from '../../../shared/src/specs.ts';
import type { SpecItem } from '../specBoard.ts';
import { type LevelChoice, type LevelChoices, type LevelRow } from '../specClues.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { ParsedFile } from '../specFile.ts';
import { iconSvg } from './icons.ts';
import { mountSpecTemplateSlots, type TemplatePickOption } from './specTemplateSlots.ts';

export interface SpecFoldersDraft {
  choices: LevelChoices;
  autoDetect: boolean;
  templates: Partial<Record<SpecLevel, SpecTemplateRule>>;
  parentRules: LearnedParentRule[];
}

export interface SpecFoldersPageRequest {
  rows: readonly LevelRow[];
  mode: SpecLevelsMode;
  /** Picked folder scope, or '' for the whole workspace. */
  dir: string;
  /** Initial detection mode (default true = Automatic). */
  initialAutoDetect?: boolean;
  initialTemplates?: Readonly<Partial<Record<SpecLevel, SpecTemplateRule>>>;
  initialParentRules?: readonly LearnedParentRule[];
  /** Candidate files and folders for the Step 2 example template picker. */
  pickOptions?: readonly TemplatePickOption[];
  parsedFiles?: readonly ParsedFile[];
  /** Currently open Markdown file path (if any), for "Use open file". */
  openFilePath?: string;
  /** Returns the spec items that the current draft would show. */
  preview(draft: SpecFoldersDraft): Promise<readonly SpecItem[]>;
  onSave(draft: SpecFoldersDraft, found: number): Promise<void> | void;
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
type WizardStep = 1 | 2 | 3;

const TOP_FILES_LABEL = 'Top-level files';
const PREVIEW_CAP = 35;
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
      subtitle: `Choose which folders to include and how to detect specs. Saving updates the Specs sidebar, Spec Board, and ${SPEC_CONFIG_FILE} without editing your Markdown files.`,
      primaryLabel: 'Open as Specs',
    };
  }
  if (mode === 'ask') {
    return {
      title: 'Open folder as Specs',
      subtitle: `Confirm what each folder holds so Ultimate Spec Explorer can organize the Specs sidebar and Spec Board. No Markdown files are edited or moved.`,
      primaryLabel: 'Open as Specs',
    };
  }
  return {
    title: 'Configure spec folders',
    subtitle: `Exclude noise folders or teach Ultimate Spec Explorer with example files and folders. Saving updates the Specs sidebar, Spec Board, and ${SPEC_CONFIG_FILE}.`,
    primaryLabel: 'Save & apply',
  };
}

function buildSelectOptions(doc: Document, node: SpecFolderNode): HTMLOptionElement[] {
  const options: [LevelChoice, string][] = [['auto', formatAutoOptionLabel(node.row)]];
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

/** Flattens detected items into parent-before-child display order with indentation depth. */
function orderPreviewTree(items: readonly SpecItem[]): { item: SpecItem; depth: number }[] {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const childrenOf = new Map<string, SpecItem[]>();
  const roots: SpecItem[] = [];
  for (const item of items) {
    if (item.parent && byKey.has(item.parent)) {
      let list = childrenOf.get(item.parent);
      if (!list) childrenOf.set(item.parent, (list = []));
      list.push(item);
    } else {
      roots.push(item);
    }
  }
  const out: { item: SpecItem; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (item: SpecItem, depth: number) => {
    if (seen.has(item.key)) return;
    seen.add(item.key);
    out.push({ item, depth });
    for (const child of childrenOf.get(item.key) ?? []) walk(child, Math.min(depth + 1, 3));
  };
  for (const r of roots) walk(r, 0);
  for (const item of items) walk(item, 0);
  return out;
}

function renderPreviewBody(
  previewBodyEl: HTMLElement,
  items: readonly SpecItem[] | null,
  allIgnored: boolean,
  allAuto: boolean,
  autoDetect: boolean,
  mode: SpecLevelsMode
): void {
  if (!items) {
    previewBodyEl.innerHTML =
      `<div class="sb-sfp-preview-empty"><p>Could not preview specs right now. You can still save your settings.</p></div>`;
    return;
  }
  if (items.length === 0) {
    const msg = allIgnored
      ? 'All folders are ignored. The Specs sidebar and Spec Board will be empty.'
      : !autoDetect
        ? 'Pick at least one example file or folder in Step 2 (or assign a folder in Step 1) to preview your specs.'
        : mode === 'setup' && allAuto
          ? 'Choose a spec level for at least one folder — or turn Automatic off in Step 2 to pick an example file.'
          : 'No specs found with these settings.';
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

  const ordered = orderPreviewTree(items);
  const shown = ordered.slice(0, PREVIEW_CAP);
  const listHtml = shown
    .map(({ item, depth }) => {
      const folderTag = item.path === null ? `<span class="sb-sfp-item-folder" aria-hidden="true">${iconSvg('folder', 12)}</span>` : '';
      const pathText = `<span class="sb-sfp-item-path sb-truncate">${escapeHtml(item.path ?? item.key)}</span>`;
      const indent = depth > 0 ? ` style="margin-inline-start: calc(${depth} * var(--space-12))"` : '';
      return (
        `<li class="sb-sfp-preview-item${depth > 0 ? ' is-child' : ''}"${indent}>` +
        `<span class="sb-sfp-badge is-${item.level}">${escapeHtml(LEVEL_SINGULAR[item.level])}</span>` +
        `<span class="sb-sfp-item-text">` +
        `<span class="sb-sfp-item-title sb-truncate">${folderTag}${escapeHtml(item.title)}</span>` +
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

function buildWizardTemplate(copy: ReturnType<typeof pageHeading>, dir: string): string {
  const scopeBadge = dir
    ? `<span class="sb-sfp-scope" title="${escapeHtml(dir)}">${iconSvg('folder', 13)}<span class="sb-truncate">${escapeHtml(dir)}</span></span>`
    : '';
  return (
    `<header class="sb-page-header sb-sfp-header">` +
    `<div class="sb-page-title-row"><h1 class="sb-page-title">${escapeHtml(copy.title)}</h1>${scopeBadge}</div>` +
    `<p class="sb-sfp-subtitle">${escapeHtml(copy.subtitle)}</p>` +
    `<nav class="sb-sfp-stepper" aria-label="Setup steps">` +
    `<button type="button" class="sb-sfp-step" data-sfp-step="1" aria-current="step"><span class="sb-sfp-step-num">1</span><span>Choose folders</span></button>` +
    `<button type="button" class="sb-sfp-step" data-sfp-step="2"><span class="sb-sfp-step-num">2</span><span>Detection mode</span></button>` +
    `<button type="button" class="sb-sfp-step" data-sfp-step="3"><span class="sb-sfp-step-num">3</span><span>Review &amp; save</span></button>` +
    `</nav>` +
    `</header>` +
    `<form class="sb-sfp-form" novalidate>` +
    `<div class="sb-sfp-layout">` +
    `<section class="sb-sfp-main" aria-label="Spec folder configuration">` +
    `<div class="sb-sfp-panel" data-sfp-panel="1">` +
    `<div class="sb-sfp-panel-head"><h2>Step 1: Include or ignore folders</h2><p>Ignore folders that hold notes, logs, or templates. This applies in both Automatic and Custom template modes.</p></div>` +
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
    `<div class="sb-sfp-step-nav"><span></span><button type="button" class="sb-btn sb-sfp-next" data-sfp-goto="2">Next: Detection mode →</button></div>` +
    `</div>` +
    `<div class="sb-sfp-panel" data-sfp-panel="2" hidden>` +
    `<div class="sb-sfp-panel-head"><h2>Step 2: Choose how specs are detected</h2><p>Keep Automatic detection on, or turn it off to pick example files or folders from your workspace.</p></div>` +
    `<div class="sb-sfp-auto-card">` +
    `<div class="sb-sfp-auto-copy"><strong>Automatic detection</strong><span>Detects specs from file names, headings, and folder names inside your included folders.</span></div>` +
    `<button type="button" class="sb-sfp-switch" role="switch" aria-checked="true" aria-label="Automatic detection"><span class="sb-sfp-switch-thumb" aria-hidden="true"></span></button>` +
    `</div>` +
    `<p class="sb-sfp-auto-note">Automatic detection is on. Turn it off if your workspace uses custom filenames, custom fields, or folder-only parents.</p>` +
    `<div class="sb-sfp-templates-wrap" hidden></div>` +
    `<div class="sb-sfp-step-nav">` +
    `<button type="button" class="sb-btn" data-sfp-goto="1">← Back to folders</button>` +
    `<button type="button" class="sb-btn sb-sfp-next" data-sfp-goto="3">Next: Review &amp; save →</button>` +
    `</div>` +
    `</div>` +
    `<div class="sb-sfp-panel" data-sfp-panel="3" hidden>` +
    `<div class="sb-sfp-panel-head"><h2>Step 3: Review &amp; save</h2><p>Check the summary below and the Live spec preview on the right before saving.</p></div>` +
    `<div class="sb-sfp-review"></div>` +
    `<div class="sb-sfp-step-nav"><button type="button" class="sb-btn" data-sfp-goto="2">← Back to detection</button><span></span></div>` +
    `</div>` +
    `</section>` +
    `<aside class="sb-sfp-preview" aria-label="Live spec preview">` +
    `<div class="sb-sfp-preview-head"><h2 class="sb-sfp-preview-title">Live spec preview</h2><span class="sb-sfp-preview-status" role="status" aria-live="polite">Checking…</span></div>` +
    `<div class="sb-sfp-preview-body"></div>` +
    `<p class="sb-sfp-preview-note">Saves to local settings and <code>${SPEC_CONFIG_FILE}</code> at the workspace root so your team can share it. Your Markdown files are not modified.</p>` +
    `</aside>` +
    `</div>` +
    `<footer class="sb-sfp-footer">` +
    `<div class="sb-sfp-footer-left"><span class="sb-sfp-rules-summary"></span><button type="button" class="sb-btn sb-btn-compact sb-sfp-reset-all" hidden>Reset all to Automatic</button></div>` +
    `<div class="sb-sfp-footer-actions"><button type="button" class="sb-btn sb-sfp-cancel">Cancel</button><button type="submit" class="sb-btn sb-sfp-save">${escapeHtml(copy.primaryLabel)}</button></div>` +
    `</footer>` +
    `</form>`
  );
}

/** Mounts the Spec Folders 3-step wizard page into `container` (the main document area). */
export function createSpecFoldersPage(container: HTMLElement, req: SpecFoldersPageRequest): SpecFoldersPageController {
  const doc = container.ownerDocument;
  const copy = pageHeading(req.mode);
  const change = req.mode === 'change';
  const nodes = buildSpecFolderNodes(req.rows);

  const page = doc.createElement('div');
  page.className = 'sb-page sb-sfp';
  page.innerHTML = buildWizardTemplate(copy, req.dir);
  container.innerHTML = '';
  container.appendChild(page);

  const q = <T extends HTMLElement>(sel: string) => page.querySelector(sel) as T;
  const formEl = q<HTMLFormElement>('.sb-sfp-form');
  const filterEl = q<HTMLInputElement>('.sb-sfp-filter');
  const filterClearEl = q<HTMLButtonElement>('.sb-sfp-filter-clear');
  const tabBtns = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-sfp-tab]'));
  const stepBtns = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-sfp-step]'));
  const panels = Array.from(page.querySelectorAll<HTMLElement>('[data-sfp-panel]'));
  const gotoBtns = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-sfp-goto]'));
  const expandToggleEl = q<HTMLButtonElement>('.sb-sfp-expand-toggle');
  const treeEl = q<HTMLUListElement>('.sb-sfp-tree');
  const emptyEl = q<HTMLParagraphElement>('.sb-sfp-empty');
  const autoSwitchEl = q<HTMLButtonElement>('.sb-sfp-switch');
  const autoNoteEl = q<HTMLElement>('.sb-sfp-auto-note');
  const templatesWrapEl = q<HTMLElement>('.sb-sfp-templates-wrap');
  const reviewEl = q<HTMLElement>('.sb-sfp-review');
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

  let step: WizardStep = 1;
  let filterMode: FilterMode = 'all';
  let autoDetect = req.initialAutoDetect !== false;
  let templates: Partial<Record<SpecLevel, SpecTemplateRule>> = { ...(req.initialTemplates ?? {}) };
  let parentRules: LearnedParentRule[] = [...(req.initialParentRules ?? [])];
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
    nameEl.textContent = node.name;
    nameEl.title = node.path || TOP_FILES_LABEL;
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
    for (const opt of buildSelectOptions(doc, node)) select.appendChild(opt);
    select.value = initialFolderChoice(node, req.mode);
    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'sb-icon-btn is-sm sb-sfp-row-reset';
    resetBtn.title = 'Reset to Automatic';
    resetBtn.setAttribute('aria-label', `Reset ${node.path || TOP_FILES_LABEL} to Automatic`);
    resetBtn.innerHTML = iconSvg('close', 12);
    resetBtn.hidden = select.value === 'auto';
    resetBtn.addEventListener('click', () => {
      select.value = 'auto';
      onDraftChange(DEBOUNCE_MS);
      select.focus();
    });
    controls.append(select, resetBtn);
    li.appendChild(controls);
    treeEl.appendChild(li);

    select.addEventListener('change', () => onDraftChange(DEBOUNCE_MS));
    return { node, li, arrow, select, resetBtn, inheritedTag };
  });

  const entryByPath = new Map(entries.map((entry) => [entry.node.path, entry]));
  const valueOf = (path: string): LevelChoice => (entryByPath.get(path)?.select.value as LevelChoice) ?? 'auto';

  const currentChoices = (): LevelChoices =>
    Object.fromEntries(entries.map(({ node, select }) => [node.path, select.value as LevelChoice]));

  const currentDraft = (): SpecFoldersDraft => ({
    choices: currentChoices(),
    autoDetect,
    templates: autoDetect ? {} : { ...templates },
    parentRules: autoDetect ? [] : [...parentRules],
  });

  const countCustomRules = (): number =>
    entries.filter(({ select }) => select.value !== 'auto').length +
    (autoDetect ? 0 : Object.keys(templates).length);

  const allIgnored = (): boolean => {
    const fileEntries = entries.filter(({ node }) => node.row !== null);
    return (
      fileEntries.length > 0 &&
      fileEntries.every(({ node, select }) => select.value === 'ignore' || findIgnoredAncestor(node, valueOf) !== null)
    );
  };

  const slotsCtrl = mountSpecTemplateSlots(templatesWrapEl, {
    options: req.pickOptions ?? [],
    parsedFiles: req.parsedFiles ?? [],
    openFilePath: req.openFilePath,
    initialTemplates: templates,
    initialParentRules: parentRules,
    onChange(nextTemplates, nextParents) {
      templates = nextTemplates;
      parentRules = nextParents;
      onDraftChange(DEBOUNCE_MS);
    },
  });

  function syncStep(): void {
    for (const btn of stepBtns) {
      const s = Number(btn.dataset.sfpStep) as WizardStep;
      btn.setAttribute('aria-current', s === step ? 'step' : 'false');
      btn.classList.toggle('is-done', s < step);
    }
    for (const panel of panels) {
      panel.hidden = Number(panel.dataset.sfpPanel) !== step;
    }
    if (step === 3) renderReview();
  }

  function syncAutoMode(): void {
    autoSwitchEl.setAttribute('aria-checked', String(autoDetect));
    autoNoteEl.hidden = !autoDetect;
    templatesWrapEl.hidden = autoDetect;
  }

  function renderReview(): void {
    const ignoredCount = entries.filter(({ select }) => select.value === 'ignore').length;
    const assignedCount = entries.filter(({ select }) => select.value !== 'auto' && select.value !== 'ignore').length;
    const pickedTemplates = SPEC_LEVELS.flatMap((lvl) => (templates[lvl] ? [{ lvl, rule: templates[lvl]! }] : []));
    const parentHtml =
      !autoDetect && parentRules.length > 0
        ? `<ul>${parentRules.map((r) => `<li>${escapeHtml(r.summary)}</li>`).join('')}</ul>`
        : `<p class="sb-sfp-review-muted">${autoDetect ? 'Using built-in parent-child detection.' : 'No parent-child link inferred yet (pick two related levels in Step 2, or built-in linking will be used).'}</p>`;
    const templateHtml =
      !autoDetect && pickedTemplates.length > 0
        ? `<ul>${pickedTemplates.map(({ lvl, rule }) => `<li><strong>${LEVEL_SINGULAR[lvl]}:</strong> ${escapeHtml(rule.examplePath)} — ${escapeHtml(rule.summary)}</li>`).join('')}</ul>`
        : `<p class="sb-sfp-review-muted">${autoDetect ? 'Automatic detection is enabled.' : 'No example files or folders picked yet.'}</p>`;

    reviewEl.innerHTML =
      `<div class="sb-sfp-review-card">` +
      `<h3>Folders</h3>` +
      `<p>${ignoredCount} ignored · ${assignedCount} manual folder ${assignedCount === 1 ? 'override' : 'overrides'}</p>` +
      `<h3>Detection mode</h3>` +
      `<p>${autoDetect ? 'Automatic detection (On)' : 'Custom example templates (Automatic Off)'}</p>` +
      templateHtml +
      `<h3>Parent-child relationships</h3>` +
      parentHtml +
      `<h3>Config file</h3>` +
      `<p>Saves to local settings and <code>${SPEC_CONFIG_FILE}</code> at the workspace root so teammates share this setup.</p>` +
      `</div>`;
  }

  function syncRows(): void {
    const query = filterEl.value.trim().toLowerCase();
    filterClearEl.hidden = !query;
    const customFolders = entries.filter(({ select }) => select.value !== 'auto').length;
    const activeCount = entries.filter(({ node, select }) => Boolean(node.row?.guess) || select.value !== 'auto').length;
    const labels: Record<FilterMode, string> = {
      all: `All (${entries.length})`,
      active: `Specs (${activeCount})`,
      modified: `Modified (${customFolders})`,
    };
    for (const btn of tabBtns) {
      const m = btn.dataset.sfpTab as FilterMode;
      btn.textContent = labels[m];
      btn.setAttribute('aria-pressed', String(m === filterMode));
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
        filterMode === 'modified' && customFolders === 0
          ? 'No custom folder rules yet. All folders use Automatic.'
          : 'No folders match this filter.';
    }

    const totalCustom = countCustomRules();
    rulesSummaryEl.textContent =
      totalCustom === 0 && autoDetect
        ? 'All folders use Automatic detection'
        : `${totalCustom} custom ${totalCustom === 1 ? 'rule' : 'rules'}${autoDetect ? '' : ' · Custom templates'}`;
    resetAllEl.hidden = totalCustom === 0 && autoDetect;
  }

  const setBlocked = (blocked: boolean): void => saveBtn.setAttribute('aria-disabled', String(blocked));

  async function runPreview(): Promise<void> {
    timer = null;
    const mine = seq;
    let items: readonly SpecItem[] | null = null;
    try {
      items = await req.preview(currentDraft());
    } catch {
      // Allow saving even if preview fails.
    }
    if (mine !== seq || destroyed) return;
    foundCount = items?.length ?? 0;
    const ignored = allIgnored();
    const allAuto = entries.every(({ select }) => select.value === 'auto') && autoDetect;
    previewStatusEl.textContent = !items
      ? 'Preview unavailable'
      : items.length === 0
        ? '0 specs'
        : `${items.length} ${items.length === 1 ? 'spec' : 'specs'}`;
    renderPreviewBody(previewBodyEl, items, ignored, allAuto, autoDetect, req.mode);
    setBlocked(Boolean(items) && foundCount === 0 && !ignored && !change);
  }

  function onDraftChange(wait: number): void {
    seq++;
    if (timer) clearTimeout(timer);
    syncRows();
    syncAutoMode();
    if (step === 3) renderReview();
    if (!change) saveBtn.textContent = allIgnored() ? 'Save' : copy.primaryLabel;
    previewStatusEl.textContent = 'Updating…';
    timer = setTimeout(() => {
      pendingPreview = runPreview();
    }, wait);
  }

  for (const btn of stepBtns) {
    btn.addEventListener('click', () => {
      step = Number(btn.dataset.sfpStep) as WizardStep;
      syncStep();
      page.scrollIntoView?.({ block: 'start' });
    });
  }
  for (const btn of gotoBtns) {
    btn.addEventListener('click', () => {
      step = Number(btn.dataset.sfpGoto) as WizardStep;
      syncStep();
      page.scrollIntoView?.({ block: 'start' });
    });
  }
  autoSwitchEl.addEventListener('click', () => {
    autoDetect = !autoDetect;
    onDraftChange(0);
  });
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
    autoDetect = true;
    slotsCtrl.clearAll();
    onDraftChange(0);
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
        await req.onSave(currentDraft(), foundCount);
      } finally {
        submitting = false;
        if (!destroyed) saveBtn.disabled = false;
      }
    })();
  });

  syncStep();
  syncAutoMode();
  syncRows();
  setBlocked(!change);
  onDraftChange(0);

  return {
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      if (page.parentElement === container) page.remove();
    },
  };
}
