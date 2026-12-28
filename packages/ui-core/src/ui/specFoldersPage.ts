/**
 * The Spec folders page, shown inside the main Spec Browser tab: the folder with all specs, how they are found
 * (automatically or from examples), exceptions, and a live preview. Saves to the settings and to `.spec-explorer.yaml`.
 */
import {
  SPEC_CONFIG_FILE,
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecLevel,
  type SpecLevelsMode,
} from '../../../shared/src/specs.ts';
import type { SpecItem } from '../specBoard.ts';
import type { LevelChoices, LevelRow } from '../specClues.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { ParsedFile } from '../specFile.ts';
import { iconSvg } from './icons.ts';
import type { ExampleOption } from './specExamplePicker.ts';
import { LEVEL_LABELS, mountSpecFolderTree } from './specFolderTree.ts';
import { mountSpecLinkNote, type SpecLinkNote } from './specLinkNote.ts';
import { mountSpecScopeStep, showSpecOffer } from './specScopeStep.ts';
import { findDroppedOption, mountSpecTemplateSlots, type SpecTemplates } from './specTemplateSlots.ts';

export interface SpecFoldersDraft {
  /** The folder with all specs, '' for the whole workspace. */
  dir: string;
  choices: LevelChoices;
  autoDetect: boolean;
  templates: SpecTemplates;
  parentRules: LearnedParentRule[];
}

export interface SpecFoldersPageRequest {
  /** The folders below `dir` for the list of exceptions. */
  rows(dir: string): readonly LevelRow[];
  mode: SpecLevelsMode;
  /** The folder with all specs at first, '' for the whole workspace. */
  dir: string;
  /** Initial detection mode (default true = Automatic). */
  initialAutoDetect?: boolean;
  initialTemplates?: Readonly<SpecTemplates>;
  initialParentRules?: readonly LearnedParentRule[];
  /** All Markdown files of the workspace, and their folders. */
  pickOptions?(): readonly ExampleOption[];
  /** The number of folders that the file list did not read. */
  unreadFolders?(): number;
  /** Reads the files that are not read yet, and returns all files of this folder pick, parsed. */
  readFiles?(dir: string): Promise<readonly ParsedFile[]>;
  /** Set when the folder is, or is inside, a link that leads outside the workspace. */
  linkNote?(dir: string): SpecLinkNote | null;
  allowLink?(link: string): Promise<void>;
  disallowLink?(link: string): Promise<void>;
  /** The Markdown file that was open before this page. */
  openFilePath?: string;
  /** Returns the spec items that the current draft would show. */
  preview(draft: SpecFoldersDraft): Promise<readonly SpecItem[]>;
  onSave(draft: SpecFoldersDraft, found: number): Promise<void> | void;
  onCancel(): void;
}

export interface SpecFoldersPageController {
  /** Files came or went. False: the user did nothing here yet, so the page can be made again. */
  filesChanged(): boolean;
  /** A file or folder was dragged here from the VS Code sidebar. Asks what to use it for. */
  offer(path: string): void;
  destroy(): void;
}

const PREVIEW_CAP = 100;
const DEBOUNCE_MS = 160;

const LEVEL_SINGULAR: Record<SpecLevel, string> = {
  initiative: 'Initiative',
  epic: 'Epic',
  feature: 'Feature',
  story: 'Story',
};

/** Counts detected items by level in hierarchy order. */
export function summarizeSpecCounts(items: readonly Pick<SpecItem, 'level'>[]): { level: SpecLevel; count: number }[] {
  return SPEC_LEVELS.map((level) => ({
    level,
    count: items.filter((item) => item.level === level).length,
  })).filter((entry) => entry.count > 0);
}

function pageHeading(mode: SpecLevelsMode): { title: string; primaryLabel: string } {
  if (mode === 'setup') return { title: 'Set up spec folders', primaryLabel: 'Open as Specs' };
  if (mode === 'ask') return { title: 'Open folder as Specs', primaryLabel: 'Open as Specs' };
  return { title: 'Configure spec folders', primaryLabel: 'Save & apply' };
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

function emptyPreviewText(allIgnored: boolean, allAuto: boolean, autoDetect: boolean, hasExamples: boolean): string {
  if (allIgnored) return 'All folders are ignored, so there are no specs.';
  if (!autoDetect) return hasExamples ? 'Nothing matches your examples.' : 'Choose an example to see your specs here.';
  return allAuto ? 'No specs found. Choose “From my examples”, or set a type for a folder in “Exceptions”.' : 'No specs found with these settings.';
}

/** `empty` is the text for a list without specs. */
function renderPreviewBody(previewBodyEl: HTMLElement, items: readonly SpecItem[] | null, empty: string): void {
  if (!items || items.length === 0) {
    const text = items ? empty : 'The preview is not available now. You can still save.';
    previewBodyEl.innerHTML = `<p class="sb-sfp-preview-empty">${escapeHtml(text)}</p>`;
    return;
  }
  const counts = summarizeSpecCounts(items)
    .map(({ level, count }) => {
      const label = count === 1 ? LEVEL_SINGULAR[level] : LEVEL_LABELS[level];
      return `<span class="sb-sfp-count"><span class="sb-sfp-dot is-${level}" aria-hidden="true"></span>${count} ${label}</span>`;
    })
    .join('');
  const rows = orderPreviewTree(items)
    .slice(0, PREVIEW_CAP)
    .map(({ item, depth }) => {
      const folder = item.path === null ? `<span class="sb-sfp-item-folder" aria-hidden="true">${iconSvg('folder', 13)}</span>` : '';
      return (
        `<li class="sb-sfp-preview-item" title="${escapeHtml(item.path ?? item.key)}" style="padding-inline-start: calc(${depth} * var(--space-16))">` +
        `<span class="sb-sfp-badge is-${item.level}">${LEVEL_SINGULAR[item.level]}</span>${folder}` +
        `<span class="sb-sfp-item-title sb-truncate">${escapeHtml(item.title)}</span></li>`
      );
    })
    .join('');
  const more = items.length > PREVIEW_CAP ? `<p class="sb-sfp-preview-more">${items.length - PREVIEW_CAP} more</p>` : '';
  previewBodyEl.innerHTML = `<div class="sb-sfp-counts">${counts}</div><ul class="sb-sfp-preview-list" role="list">${rows}</ul>${more}`;
}

function buildPageTemplate(copy: ReturnType<typeof pageHeading>): string {
  const mode = (value: string, title: string, text: string): string =>
    `<label class="sb-sfp-mode"><input type="radio" name="sb-sfp-mode" value="${value}" class="sb-sfp-mode-${value}" />` +
    `<span><strong>${title}</strong><span class="sb-sfp-mode-text">${text}</span></span></label>`;
  return (
    `<header class="sb-page-header sb-sfp-header">` +
    `<div class="sb-page-title-row"><h1 class="sb-page-title">${escapeHtml(copy.title)}</h1></div>` +
    `</header>` +
    `<form class="sb-sfp-form" novalidate>` +
    `<div class="sb-sfp-layout">` +
    `<div class="sb-sfp-main">` +
    `<div class="sb-sfp-offer" role="group" aria-label="Dragged from the file list" hidden></div>` +
    `<section class="sb-sfp-section">` +
    `<h2 class="sb-sfp-section-title">1. Where are your specs?</h2>` +
    `<div class="sb-sfp-scope-wrap"></div>` +
    `<div class="sb-sfp-link" hidden></div>` +
    `</section>` +
    `<fieldset class="sb-sfp-section">` +
    `<legend class="sb-sfp-section-title">2. How to find them</legend>` +
    `<div class="sb-sfp-modes">` +
    mode('auto', 'Automatic', 'From the names and content of files and folders.') +
    mode('examples', 'From my examples', 'You show one of each type. The rest is found by similarity.') +
    `</div>` +
    `<div class="sb-sfp-templates-wrap" hidden></div>` +
    `</fieldset>` +
    `<details class="sb-sfp-section sb-sfp-exceptions"></details>` +
    `</div>` +
    `<aside class="sb-sfp-preview" aria-label="Preview">` +
    `<div class="sb-sfp-preview-head"><h2 class="sb-sfp-section-title">Preview</h2><span class="sb-sfp-preview-status" role="status">Checking…</span></div>` +
    `<div class="sb-sfp-preview-body"></div>` +
    `</aside>` +
    `</div>` +
    `<footer class="sb-sfp-footer">` +
    `<p class="sb-sfp-footer-note">Saved in <code>${SPEC_CONFIG_FILE}</code> for your team. Your Markdown files do not change.</p>` +
    `<div class="sb-sfp-footer-actions"><button type="button" class="sb-btn sb-sfp-reset-all" hidden>Reset to automatic</button><button type="button" class="sb-btn sb-sfp-cancel">Cancel</button><button type="submit" class="sb-btn primary sb-sfp-save">${escapeHtml(copy.primaryLabel)}</button></div>` +
    `</footer>` +
    `</form>`
  );
}

/** Mounts the Spec Folders page into `container` (the main document area). */
export function createSpecFoldersPage(container: HTMLElement, req: SpecFoldersPageRequest): SpecFoldersPageController {
  const doc = container.ownerDocument;
  const copy = pageHeading(req.mode);
  const change = req.mode === 'change';

  const page = doc.createElement('div');
  page.className = 'sb-page sb-sfp';
  page.innerHTML = buildPageTemplate(copy);
  container.innerHTML = '';
  container.appendChild(page);

  const q = <T extends HTMLElement>(sel: string) => page.querySelector(sel) as T;
  const formEl = q<HTMLFormElement>('.sb-sfp-form');
  const autoRadioEl = q<HTMLInputElement>('.sb-sfp-mode-auto');
  const examplesRadioEl = q<HTMLInputElement>('.sb-sfp-mode-examples');
  const exceptionsEl = q<HTMLDetailsElement>('.sb-sfp-exceptions');
  const offerEl = q<HTMLElement>('.sb-sfp-offer');
  const templatesWrapEl = q<HTMLElement>('.sb-sfp-templates-wrap');
  const previewStatusEl = q<HTMLElement>('.sb-sfp-preview-status');
  const previewBodyEl = q<HTMLElement>('.sb-sfp-preview-body');
  const resetAllEl = q<HTMLButtonElement>('.sb-sfp-reset-all');
  const cancelBtn = q<HTMLButtonElement>('.sb-sfp-cancel');
  const saveBtn = q<HTMLButtonElement>('.sb-sfp-save');

  let dir = req.dir;
  let autoDetect = req.initialAutoDetect !== false;
  let templates: SpecTemplates = { ...(req.initialTemplates ?? {}) };
  let parentRules: LearnedParentRule[] = [...(req.initialParentRules ?? [])];
  let destroyed = false;
  let submitting = false;
  let seq = 0;
  let foundCount = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingPreview: Promise<void> = Promise.resolve();

  const currentDraft = (): SpecFoldersDraft => ({
    dir,
    choices: tree.choices(),
    autoDetect,
    templates: autoDetect ? {} : { ...templates },
    parentRules: autoDetect ? [] : [...parentRules],
  });

  const allOptions = (): readonly ExampleOption[] => req.pickOptions?.() ?? [];

  const tree = mountSpecFolderTree(exceptionsEl, {
    mode: req.mode,
    autoDetect,
    // The guesses come from the saved specs. Those that examples found say nothing about Automatic.
    hasGuesses: autoDetect,
    onChange: () => onDraftChange(DEBOUNCE_MS),
  });
  // This page then opened to ask about these folders.
  exceptionsEl.open = req.mode === 'ask';

  const scope = mountSpecScopeStep(q<HTMLElement>('.sb-sfp-scope-wrap'), {
    dir,
    folders: () => allOptions().filter(({ kind }) => kind === 'folder'),
    unreadFolders: () => req.unreadFolders?.() ?? 0,
    onPick(next) {
      dir = next;
      slotsCtrl.closePicker();
      tree.setRows(req.rows(dir));
      showLinkNote();
      onDraftChange(0);
    },
  });

  // An answer counts as a choice of the user, so the page is not made again when the files come in.
  const answer = (run?: (link: string) => Promise<void>) =>
    run && ((link: string) => {
      onDraftChange(DEBOUNCE_MS);
      return run(link);
    });
  const showLinkNote = mountSpecLinkNote(q<HTMLElement>('.sb-sfp-link'), {
    note: () => req.linkNote?.(dir) ?? null,
    allow: answer(req.allowLink),
    disallow: answer(req.disallowLink),
  });

  const slotsCtrl = mountSpecTemplateSlots(templatesWrapEl, {
    options: () => (dir ? allOptions().filter(({ path }) => path.startsWith(`${dir}/`)) : allOptions()),
    base: () => dir,
    unreadFolders: req.unreadFolders,
    readFiles: async () => (await req.readFiles?.(dir)) ?? [],
    openFilePath: req.openFilePath,
    initialTemplates: templates,
    initialParentRules: parentRules,
    onChange(nextTemplates, nextParents) {
      templates = nextTemplates;
      parentRules = nextParents;
      if (destroyed) return;
      onDraftChange(DEBOUNCE_MS);
    },
  });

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
    const ignored = tree.allIgnored();
    slotsCtrl.setCounts(items && Object.fromEntries(summarizeSpecCounts(items).map(({ level, count }) => [level, count])));
    previewStatusEl.textContent = !items
      ? 'Preview unavailable'
      : items.length === 0
        ? '0 specs'
        : `${items.length} ${items.length === 1 ? 'spec' : 'specs'}`;
    renderPreviewBody(previewBodyEl, items, emptyPreviewText(ignored, tree.allAuto(), autoDetect, Object.keys(templates).length > 0));
    setBlocked(Boolean(items) && foundCount === 0 && !ignored && !change);
  }

  function onDraftChange(wait: number): void {
    seq++;
    if (timer) clearTimeout(timer);
    resetAllEl.hidden = autoDetect && tree.allAuto();
    if (!change) saveBtn.textContent = tree.allIgnored() ? 'Save' : copy.primaryLabel;
    previewStatusEl.textContent = 'Updating…';
    timer = setTimeout(() => {
      pendingPreview = runPreview();
    }, wait);
  }

  function syncMode(): void {
    autoRadioEl.checked = autoDetect;
    examplesRadioEl.checked = !autoDetect;
    templatesWrapEl.hidden = autoDetect;
  }

  const setMode = (auto: boolean): void => {
    autoDetect = auto;
    syncMode();
    tree.setAutoDetect(auto);
    onDraftChange(0);
  };
  autoRadioEl.addEventListener('change', () => setMode(true));
  examplesRadioEl.addEventListener('change', () => setMode(false));
  resetAllEl.addEventListener('click', () => {
    tree.reset();
    templates = {};
    parentRules = [];
    slotsCtrl.clear();
    setMode(true);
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
        await slotsCtrl.settled();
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

  syncMode();
  showLinkNote();
  tree.setRows(req.rows(dir));
  setBlocked(!change);
  onDraftChange(0);

  return {
    filesChanged() {
      // The first preview is not a change of the user.
      if (seq <= 1 && !submitting && !slotsCtrl.isPicking() && !scope.isPicking() && !tree.isFiltering() && offerEl.hidden) return false;
      slotsCtrl.filesChanged();
      scope.filesChanged();
      tree.setRows(req.rows(dir));
      showLinkNote();
      if (!submitting) onDraftChange(DEBOUNCE_MS);
      return true;
    },
    offer(path) {
      const option = findDroppedOption(path, allOptions());
      if (!option) return;
      showSpecOffer(offerEl, option, LEVEL_SINGULAR, (level) => {
        if (level === null) return scope.pick(option.path);
        if (autoDetect) setMode(false);
        void slotsCtrl.assign(level, option);
      });
    },
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      if (page.parentElement === container) page.remove();
    },
  };
}
