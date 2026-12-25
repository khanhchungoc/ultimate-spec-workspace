/**
 * The first step of the Spec folders page: the folder that holds all specs. Everything outside it is ignored.
 * Also the question that comes after a drag from the VS Code sidebar: what to use the file or folder for.
 */
import { SPEC_LEVELS, type SpecLevel } from '../../../shared/src/specs.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { baseName, parentDir } from './fileManage.ts';
import { iconSvg } from './icons.ts';
import { middleTruncatePath } from './searchShared.ts';
import { createExamplePicker, type ExampleOption } from './specExamplePicker.ts';
import { acceptSpecDrop } from './specTemplateSlots.ts';

export interface SpecScopeOptions {
  dir: string;
  /** All folders with Markdown files. Asked again when needed: files can come in later. */
  folders(): readonly ExampleOption[];
  unreadFolders(): number;
  onPick(dir: string): void;
}

export interface SpecScopeStep {
  pick(dir: string): void;
  isPicking(): boolean;
  filesChanged(): void;
}

/** Mounts the row with the folder. A press opens the picker below it. */
export function mountSpecScopeStep(container: HTMLElement, req: SpecScopeOptions): SpecScopeStep {
  const doc = container.ownerDocument;
  let dir = req.dir;
  let picker: ReturnType<typeof createExamplePicker> | null = null;

  const card = doc.createElement('div');
  card.className = 'sb-sfp-slot sb-sfp-scope';
  const errorEl = doc.createElement('p');
  errorEl.className = 'sb-sfp-slot-error';
  errorEl.setAttribute('role', 'alert');
  container.append(card, errorEl);

  const pick = (next: string): void => {
    errorEl.textContent = '';
    const isNew = next !== dir;
    dir = next;
    show(false);
    if (isNew) req.onPick(next);
  };

  function show(picking: boolean): void {
    const main = doc.createElement('button');
    main.type = 'button';
    main.className = 'sb-sfp-slot-main';
    main.title = dir;
    main.setAttribute('aria-expanded', String(picking));
    const above = parentDir(dir);
    main.innerHTML =
      `<span class="sb-sfp-slot-icon is-folder" aria-hidden="true">${iconSvg('folder', 16)}</span>` +
      `<span class="sb-sfp-slot-text"><span class="sb-sfp-slot-name is-picked"><span class="sb-truncate">${dir ? escapeHtml(baseName(dir)) : 'Whole workspace'}</span></span>` +
      `<span class="sb-sfp-slot-sub sb-truncate">${dir ? `${above ? `${escapeHtml(middleTruncatePath(above, 50))} · ` : ''}Other folders are ignored` : 'Choose a folder if all specs are in one place'}</span></span>` +
      `<span class="sb-sfp-slot-arrow" aria-hidden="true">${iconSvg(picking ? 'chevron-down' : 'chevron-right', 14)}</span>`;
    const close = (): void => {
      show(false);
      card.querySelector<HTMLElement>('.sb-sfp-slot-main')?.focus();
    };
    main.addEventListener('click', () => (picking ? close() : show(true)));
    card.innerHTML = '';
    card.append(main);
    picker = null;
    if (!picking) return;
    picker = createExamplePicker(doc, {
      id: 'sb-sfp-pick-scope',
      label: 'Search the folder with your specs',
      foldersOnly: true,
      options: req.folders,
      unread: req.unreadFolders(),
      current: dir || undefined,
      quick: dir ? { label: 'Use the whole workspace', onPick: () => pickAndFocus('') } : undefined,
      onPick: (option) => pickAndFocus(option.path),
      onClose: close,
    });
    main.setAttribute('aria-controls', picker.el.id);
    card.append(picker.el);
    picker.start();
  }

  function pickAndFocus(next: string): void {
    pick(next);
    card.querySelector<HTMLElement>('.sb-sfp-slot-main')?.focus();
  }

  acceptSpecDrop(card, {
    options: req.folders,
    onPick: (option) => pick(option.path),
    onError: (name) => {
      errorEl.textContent = `${name} is not a folder with Markdown files in this workspace.`;
    },
  });
  show(false);

  return { pick, isPicking: () => picker !== null, filesChanged: () => picker?.refresh() };
}

/** Asks what to use a dragged file or folder for. `null` as the answer is the folder with all specs. */
export function showSpecOffer(el: HTMLElement, option: ExampleOption, levels: Record<SpecLevel, string>, onAnswer: (use: SpecLevel | null) => void): void {
  const doc = el.ownerDocument;
  const close = (): void => {
    el.innerHTML = '';
    el.hidden = true;
  };
  const button = (label: string, use: SpecLevel | null): HTMLButtonElement => {
    const made = doc.createElement('button');
    made.type = 'button';
    made.className = 'sb-btn';
    made.textContent = label;
    made.addEventListener('click', () => {
      close();
      onAnswer(use);
    });
    return made;
  };
  const text = doc.createElement('span');
  text.className = 'sb-sfp-offer-text';
  text.innerHTML = `Use <strong>${escapeHtml(baseName(option.path))}</strong> as an example of:`;
  text.title = option.path;
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.className = 'sb-icon-btn is-lg sb-sfp-offer-close';
  cancel.title = 'Do not use it';
  cancel.setAttribute('aria-label', cancel.title);
  cancel.innerHTML = iconSvg('close', 14);
  cancel.addEventListener('click', close);
  el.innerHTML = '';
  el.append(text, ...SPEC_LEVELS.map((level) => button(levels[level], level)));
  if (option.kind === 'folder') el.append(button('Folder with all specs', null));
  el.append(cancel);
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}
