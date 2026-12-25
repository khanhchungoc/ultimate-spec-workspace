/**
 * The examples of the Spec folders page: one row for each spec level. A press on a row opens the picker below it.
 * A file or folder from the Files list can also be dropped on a row.
 */
import {
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecLevel,
  type SpecTemplateRule,
  type TemplateClueKind,
} from '../../../shared/src/specs.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { factsOf, type ParsedFile } from '../specFile.ts';
import { cluesOf, describeRule, extractTemplateRule, fitExamples, inferParentRules } from '../specTemplates.ts';
import { baseName, parentDir } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import { middleTruncatePath } from './searchShared.ts';
import { createExamplePicker, type ExampleOption } from './specExamplePicker.ts';

export type SpecTemplates = Partial<Record<SpecLevel, SpecTemplateRule>>;

export interface TemplateSlotsHost {
  /** The Markdown files below `base`, and their folders. Asked again when needed: files can come in later. */
  options(): readonly ExampleOption[];
  /** The folder with all specs, '' for the workspace. */
  base(): string;
  /** The number of folders that the file list did not read. */
  unreadFolders?(): number;
  /** The parsed Markdown files. A rule can only learn from a file that was read. */
  readFiles(): Promise<readonly ParsedFile[]>;
  /** The Markdown file that was open before this page. */
  openFilePath?: string;
  initialTemplates?: Readonly<SpecTemplates>;
  initialParentRules?: readonly LearnedParentRule[];
  onChange(templates: SpecTemplates, parentRules: LearnedParentRule[]): void;
}

export interface TemplateSlotsController {
  /** How many specs each level has now. Null: not known yet. */
  setCounts(counts: Readonly<Partial<Record<SpecLevel, number>>> | null): void;
  clear(): void;
  /** Resolves when no example is being learned any more. */
  settled(): Promise<void>;
  isPicking(): boolean;
  closePicker(): void;
  assign(level: SpecLevel, option: ExampleOption): Promise<void>;
  /** The files of the workspace are not the same any more. */
  filesChanged(): void;
}

const DRAG_PATH_MIME = 'application/x-spec-browser-paths';

const LEVEL_META: Record<SpecLevel, { title: string; hint: string }> = {
  initiative: { title: 'Initiative', hint: 'A theme or program' },
  epic: { title: 'Epic', hint: 'A large goal with several features or stories' },
  feature: { title: 'Feature', hint: 'One function of the product' },
  story: { title: 'Story', hint: 'A user story, task or ticket' },
};

const CLUE_LABELS: Record<TemplateClueKind, string> = {
  fileName: 'Name',
  folderPattern: 'Location',
  frontmatterType: 'Type field',
  frontmatterKeys: 'Other fields',
  headingPrefix: 'Start of the title',
};

/** Parses a dropped path from the Files list. */
export function extractDroppedSpecPath(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  const rawJson = dt.getData(DRAG_PATH_MIME);
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].trim()) {
        return parsed[0].trim();
      }
    } catch {
      // Fall through to plain text.
    }
  }
  const plain = dt.getData('text/plain').split(/\r?\n/)[0]?.trim();
  return plain || null;
}

/** The option for a dropped path. The path can be absolute, as from the Explorer of VS Code. Null: it is no option. */
export function findDroppedOption(raw: string, options: readonly ExampleOption[]): ExampleOption | null {
  let path = raw.replace(/\\/g, '/');
  if (path.startsWith('file:')) {
    try {
      path = decodeURIComponent(path);
    } catch {
      return null;
    }
  }
  const absolute = /^(file:|\/|[a-z]:\/)/i.test(path);
  path = path.replace(/^\/+|\/+$/g, '');
  const exact = options.find((option) => option.path === path);
  if (exact || !absolute) return exact ?? null;
  return options
    .filter((option) => path.endsWith(`/${option.path}`))
    .reduce<ExampleOption | null>((best, option) => (best && best.path.length >= option.path.length ? best : option), null);
}

export interface SpecDropOptions {
  options(): readonly ExampleOption[];
  onPick(option: ExampleOption): void;
  /** `name` is what to call the dropped thing in a message. */
  onError(name: string): void;
}

/** Lets `el` take a file or folder from the Files list. */
export function acceptSpecDrop(el: HTMLElement, req: SpecDropOptions): void {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('is-drag-over');
  });
  el.addEventListener('dragleave', (e) => {
    // Also fires when the pointer goes from one part of the row to the next.
    if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('is-drag-over');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('is-drag-over');
    const raw = extractDroppedSpecPath(e.dataTransfer);
    const option = raw && findDroppedOption(raw, req.options());
    if (option) req.onPick(option);
    else req.onError(raw ? `“${baseName(raw.replace(/\\/g, '/'))}”` : 'This');
  });
}

/** Mounts one row for each level into `container`. */
export function mountSpecTemplateSlots(container: HTMLElement, host: TemplateSlotsHost): TemplateSlotsController {
  const doc = container.ownerDocument;
  let templates: SpecTemplates = { ...(host.initialTemplates ?? {}) };
  let parentRules: LearnedParentRule[] = [...(host.initialParentRules ?? [])];
  let counts: Readonly<Partial<Record<SpecLevel, number>>> | null = null;
  let picking: SpecLevel | null = null;
  let tuning: SpecLevel | null = null;

  const grid = doc.createElement('div');
  grid.className = 'sb-sfp-slots';
  const linksEl = doc.createElement('p');
  linksEl.className = 'sb-sfp-links';
  const errorEl = doc.createElement('p');
  errorEl.className = 'sb-sfp-slot-error';
  errorEl.setAttribute('role', 'alert');
  container.innerHTML = '';
  container.append(grid, errorEl, linksEl);

  const focusIn = (level: SpecLevel, selector: string): void =>
    grid.querySelector<HTMLElement>(`[data-sfp-slot="${level}"] ${selector}`)?.focus();

  let picker: ReturnType<typeof createExamplePicker> | null = null;
  let titles: ReadonlyMap<string, string> = new Map();
  /** One change after the other, so none is lost. */
  let queue: Promise<void> = Promise.resolve();
  /** Goes up with `clear`: a change from before it does not count. */
  let round = 0;

  type Make = (files: readonly ParsedFile[], rule: SpecTemplateRule | undefined) => SpecTemplateRule | null;

  function change(level: SpecLevel, make: Make): Promise<void> {
    const mine = round;
    queue = queue.then(async () => {
      const files = await host.readFiles().catch(() => []);
      if (mine !== round) return;
      const before = { ...templates };
      const rule = make(files, templates[level]);
      if (rule) templates[level] = rule;
      else delete templates[level];
      templates = fitExamples(templates, before);
      parentRules = inferParentRules(templates, files);
      counts = null;
      render();
      host.onChange({ ...templates }, [...parentRules]);
    });
    return queue;
  }

  async function assign(level: SpecLevel, option: ExampleOption): Promise<void> {
    picking = null;
    tuning = null;
    errorEl.textContent = '';
    await change(level, (files) => extractTemplateRule(option.path, option.kind, files));
    focusIn(level, '.sb-sfp-slot-main');
  }

  const titledOptions = (): ExampleOption[] => host.options().map((option) => ({ ...option, title: titles.get(option.path) }));

  /** The titles come from the text of the files, so the search has them a little later than the names. */
  async function readTitles(): Promise<void> {
    const files = await host.readFiles().catch(() => []);
    titles = new Map(files.map((file) => [file.path, file.fields.text('title') || factsOf(file).h1]));
    picker?.refresh();
  }

  const countText = (level: SpecLevel): string => {
    const count = counts?.[level] ?? 0;
    return !counts ? '' : count === 0 ? 'None found' : `${count} found`;
  };

  function openPicker(level: SpecLevel | null): void {
    picking = level;
    errorEl.textContent = '';
    render();
    if (level) void readTitles();
  }

  function mainHtml(level: SpecLevel, rule: SpecTemplateRule | undefined): string {
    const { title, hint } = LEVEL_META[level];
    const badge = `<span class="sb-sfp-badge is-${level}">${title}</span>`;
    const arrow = `<span class="sb-sfp-slot-arrow" aria-hidden="true">${iconSvg(picking === level ? 'chevron-down' : 'chevron-right', 14)}</span>`;
    if (!rule) {
      return `${badge}<span class="sb-sfp-slot-text"><span class="sb-sfp-slot-name">Choose an example…</span><span class="sb-sfp-slot-sub">${hint}</span></span>${arrow}`;
    }
    const dir = parentDir(rule.examplePath);
    return (
      `${badge}<span class="sb-sfp-slot-text">` +
      `<span class="sb-sfp-slot-name is-picked"><span class="sb-sfp-slot-icon${rule.exampleKind === 'folder' ? ' is-folder' : ''}" aria-hidden="true">${iconSvg(rule.exampleKind, 14)}</span>` +
      `<span class="sb-truncate">${escapeHtml(baseName(rule.examplePath))}</span></span>` +
      (dir ? `<span class="sb-sfp-slot-sub sb-truncate">${escapeHtml(middleTruncatePath(dir, 60))}</span>` : '') +
      `</span>${arrow}`
    );
  }

  /** What the example finds, and the clues to turn off. */
  function ruleRow(level: SpecLevel, rule: SpecTemplateRule): HTMLElement {
    const box = doc.createElement('div');
    box.className = 'sb-sfp-slot-rule';
    const text = doc.createElement('span');
    text.className = 'sb-sfp-slot-finds';
    text.textContent = describeRule(rule);
    const count = doc.createElement('span');
    count.className = 'sb-sfp-slot-count';
    count.dataset.sfpCount = level;
    count.textContent = countText(level);
    box.append(text, count);

    const clues = cluesOf(rule);
    if (clues.length < 2) return box;
    const active = new Set<TemplateClueKind>(rule.enabledClues ?? []);
    const tune = doc.createElement('button');
    tune.type = 'button';
    tune.className = 'sb-sfp-tune-btn';
    tune.textContent = 'Adjust';
    tune.setAttribute('aria-label', `Adjust what the ${LEVEL_META[level].title} example finds`);
    tune.setAttribute('aria-expanded', String(tuning === level));
    tune.addEventListener('click', () => {
      tuning = tuning === level ? null : level;
      render();
      focusIn(level, '.sb-sfp-tune-btn');
    });
    box.append(tune);
    if (tuning !== level) return box;

    const set = doc.createElement('fieldset');
    set.className = 'sb-sfp-clues';
    const legend = doc.createElement('legend');
    legend.textContent = 'Must be the same as in the example:';
    set.append(legend);
    for (const clue of clues) {
      const label = doc.createElement('label');
      const check = doc.createElement('input');
      check.type = 'checkbox';
      check.checked = active.has(clue);
      check.dataset.clue = clue;
      // Without any clue, only the example itself is found.
      check.disabled = check.checked && active.size === 1;
      check.addEventListener('change', () => {
        const on = check.checked;
        void change(level, (_files, now = rule) => {
          const next = clues.filter((one) => (one === clue ? on : now.enabledClues?.includes(one)));
          return { ...now, enabledClues: next.length > 0 ? next : now.enabledClues };
        }).then(() => focusIn(level, `[data-clue="${clue}"]`));
      });
      // Enter would save the page.
      check.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') e.preventDefault();
      });
      label.append(check, doc.createTextNode(CLUE_LABELS[clue]));
      set.append(label);
    }
    box.append(set);
    return box;
  }

  function slotCard(level: SpecLevel): { card: HTMLElement; start?: () => void } {
    const rule = templates[level];
    const { title } = LEVEL_META[level];
    const card = doc.createElement('div');
    card.className = 'sb-sfp-slot';
    card.dataset.sfpSlot = level;
    acceptSpecDrop(card, {
      options: host.options,
      onPick: (option) => void assign(level, option),
      onError: (name) => {
        errorEl.textContent = `${name} is not a Markdown file, or a folder with Markdown files, in ${host.base() ? `“${baseName(host.base())}”` : 'this workspace'}.`;
      },
    });

    const head = doc.createElement('div');
    head.className = 'sb-sfp-slot-head';
    const main = doc.createElement('button');
    main.type = 'button';
    main.className = 'sb-sfp-slot-main';
    main.title = rule?.examplePath ?? '';
    main.setAttribute('aria-expanded', String(picking === level));
    main.innerHTML = mainHtml(level, rule);
    main.addEventListener('click', () => {
      openPicker(picking === level ? null : level);
      if (picking !== level) focusIn(level, '.sb-sfp-slot-main');
    });
    head.append(main);
    if (rule) {
      const clear = doc.createElement('button');
      clear.type = 'button';
      clear.className = 'sb-icon-btn is-lg sb-sfp-slot-clear';
      clear.title = `Remove the ${title} example`;
      clear.setAttribute('aria-label', clear.title);
      clear.innerHTML = iconSvg('close', 14);
      clear.addEventListener('click', () => void change(level, () => null).then(() => focusIn(level, '.sb-sfp-slot-main')));
      head.append(clear);
    }
    card.append(head);

    if (picking === level) {
      const openFile = host.options().find(({ path }) => path === host.openFilePath);
      picker = createExamplePicker(doc, {
        id: `sb-sfp-pick-${level}`,
        label: `Search an example for ${title}`,
        base: host.base(),
        options: titledOptions,
        unread: host.unreadFolders?.() ?? 0,
        current: rule?.examplePath,
        quick: openFile && { label: `Use the open file: ${baseName(openFile.path)}`, title: openFile.path, onPick: () => void assign(level, openFile) },
        onPick: (option) => void assign(level, option),
        onClose: () => {
          openPicker(null);
          focusIn(level, '.sb-sfp-slot-main');
        },
      });
      main.setAttribute('aria-controls', picker.el.id);
      card.append(picker.el);
      return { card, start: picker.start };
    }
    if (rule) card.append(ruleRow(level, rule));
    return { card };
  }

  function render(): void {
    grid.innerHTML = '';
    picker = null;
    for (const level of SPEC_LEVELS) {
      const { card, start } = slotCard(level);
      grid.append(card);
      start?.();
    }
    linksEl.hidden = parentRules.length === 0;
    linksEl.textContent = parentRules.map((rule) => `${rule.summary}.`).join(' ');
  }

  render();

  return {
    setCounts(next) {
      counts = next;
      for (const el of Array.from(grid.querySelectorAll<HTMLElement>('[data-sfp-count]'))) {
        el.textContent = countText(el.dataset.sfpCount as SpecLevel);
      }
    },
    settled: () => queue,
    isPicking: () => picking !== null,
    closePicker() {
      if (picking) openPicker(null);
    },
    assign,
    filesChanged() {
      if (picking) void readTitles();
    },
    clear() {
      round++;
      for (const level of SPEC_LEVELS) delete templates[level];
      parentRules = [];
      picking = null;
      tuning = null;
      errorEl.textContent = '';
      render();
    },
  };
}
