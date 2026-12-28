/** What the header of a spec shows with the help of the spec board: readable names of linked specs, visuals and files. */
import { resolveFrontmatterLink } from '../markdown/frontmatterLinks.ts';
import { parseLocalMarkdownLink } from '../markdown/linkSlicer.ts';
import type { SpecItem } from '../specBoard.ts';
import type { SpecModel } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { filesButtonHtml, filesHtml, visualsHtml, type BoardPageMarks } from './boardPage.ts';
import { animateFolderCollapse, animateFolderExpand } from './motion.ts';

/** "ID Title" of the spec that a front matter value points to, or null for every other value. */
export function specRefLabel(model: SpecModel, docPath: string, files: readonly string[], key: string, text: string): string | null {
  const link = resolveFrontmatterLink(key, text, docPath, files);
  if (!link || /^[a-z][a-z0-9+.-]*:/i.test(link.href)) return null;
  const { targetPath, headingSlug } = parseLocalMarkdownLink(link.href, docPath);
  for (const item of model.items.values()) {
    if (item.row || item.path !== targetPath || item.heading !== (headingSlug || null)) continue;
    return item.id && !item.title.startsWith(item.id) ? `${item.id} ${item.title}` : item.title;
  }
  return null;
}

/** Puts spec names over the paths in the metadata rows. The written path stays as the hint. */
export function labelSpecRefs(header: HTMLElement, model: SpecModel, docPath: string, files: readonly string[]): void {
  header.querySelectorAll<HTMLElement>('[data-spec-key]').forEach((row) => {
    const value = row.querySelector<HTMLElement>('dd');
    if (!value) return;
    const linked = [...value.querySelectorAll<HTMLElement>('a, .spec-frontmatter-tag')].filter((el) => !el.querySelector('a'));
    for (const el of linked.length > 0 ? linked : value.children.length === 0 ? [value] : []) {
      if (el.dataset.specValue !== undefined) continue;
      const raw = (el.textContent ?? '').trim();
      const label = specRefLabel(model, docPath, files, row.dataset.specKey!, raw);
      if (!label) continue;
      el.dataset.specValue = raw;
      el.title = raw;
      el.textContent = label;
    }
  });
}

interface SpecHeaderData {
  marks: BoardPageMarks & { model: SpecModel };
  knownFiles: readonly string[];
  /** Keys of the open file lists. */
  openFiles: Set<string>;
}

interface SpecHeaderHost {
  previewFile(path: string): void;
  openVisuals(key: string): void;
  /** Fills the open header again with fresh data. */
  redraw(): void;
}

/** Only writes what changed, so that a button with the focus stays. */
function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.innerHTML = html;
}

function onExtrasClick(event: Event, header: HTMLElement, openFiles: Set<string>, host: SpecHeaderHost): void {
  const el = (event.target as Element).closest<HTMLElement>('[data-bp-visuals],[data-bp-toggle],[data-bp-file]');
  if (!el) return;
  const { bpVisuals, bpToggle, bpFile } = el.dataset;
  if (bpFile !== undefined) return host.previewFile(bpFile);
  if (bpVisuals !== undefined) return host.openVisuals(bpVisuals);
  const fold = () => header.querySelector<HTMLElement>('[data-bp-fold]');
  if (openFiles.delete(bpToggle!)) {
    el.setAttribute('aria-expanded', 'false');
    const closing = fold();
    if (closing) animateFolderCollapse(closing, () => host.redraw());
    return;
  }
  openFiles.add(bpToggle!);
  host.redraw();
  header.querySelector<HTMLElement>('[data-bp-toggle]')?.focus({ preventScroll: true });
  animateFolderExpand(fold(), { durationMs: 240 });
}

/** Safe to call again on the same header when the board has new data. */
function decorateSpecHeader(header: HTMLElement, path: string, data: SpecHeaderData, host: SpecHeaderHost): void {
  const { marks, knownFiles, openFiles } = data;
  labelSpecRefs(header, marks.model, path, knownFiles);
  const actions = header.querySelector<HTMLElement>('.sb-spec-hdr-actions');
  if (!actions) return;
  let buttons = actions.querySelector<HTMLElement>('.sb-spec-hdr-extras');
  let list = header.querySelector<HTMLElement>('.sb-spec-hdr-files');
  if (!buttons || !list) {
    buttons = header.ownerDocument.createElement('span');
    buttons.className = 'sb-spec-hdr-extras';
    actions.insertBefore(buttons, actions.querySelector('[data-spec-hdr-edit]'));
    list = header.ownerDocument.createElement('div');
    list.className = 'sb-spec-hdr-files';
    actions.after(list);
    header.addEventListener('click', (event) => onExtrasClick(event, header, openFiles, host));
  }
  const item = [...marks.model.items.values()].find((it) => it.path === path && it.heading === null) ?? null;
  const state = { expanded: [...openFiles] };
  setHtml(buttons, visualsHtml(marks, item) + filesButtonHtml(marks, item, state));
  setHtml(list, filesHtml(marks, item, state));
}

export interface SpecHeaderDeps {
  docEl: HTMLElement;
  model(): SpecModel | null;
  marks(model: SpecModel): BoardPageMarks & { model: SpecModel };
  /** The specs whose visuals are not found yet, or null. */
  withoutVisuals(): readonly SpecItem[] | null;
  /** Reads the texts and finds the visuals. False if nothing new came. */
  loadVisuals(items: readonly SpecItem[]): Promise<boolean>;
  /** True for the pages of the board itself. */
  isBoardPage(path: string): boolean;
  previewFile(path: string): void;
  openVisuals(key: string): void;
}

/** The headers of spec tabs and previews, filled from the spec board. */
export function createSpecHeader(session: AppSession, deps: SpecHeaderDeps) {
  /** Open file lists. They stay open when the header is drawn again. */
  const openFiles = new Set<string>();
  /** The specs whose texts were asked for. */
  let textsFor: readonly SpecItem[] | null = null;

  function decorateHeader(header: HTMLElement, path: string): void {
    const model = deps.model();
    if (!model) return;
    const pending = deps.withoutVisuals();
    if (pending && pending !== textsFor) {
      textsFor = pending;
      void deps.loadVisuals(pending).then((found) => found && decorateOpenHeader());
    }
    const { previewFile, openVisuals } = deps;
    const data = { marks: deps.marks(model), knownFiles: session.knownFiles, openFiles };
    decorateSpecHeader(header, path, data, { previewFile, openVisuals, redraw: decorateOpenHeader });
  }

  function decorateOpenHeader(): void {
    const header = deps.docEl.querySelector?.<HTMLElement>('.sb-spec-hdr:not(.is-sheet)');
    if (header && !deps.isBoardPage(session.activePath)) decorateHeader(header, session.activePath);
  }

  /** A preview gets the spec names only. */
  function decorateSheet(body: HTMLElement, path: string): void {
    const header = body.querySelector<HTMLElement>('.sb-spec-hdr');
    const model = deps.model();
    if (header && model) labelSpecRefs(header, model, path, session.knownFiles);
  }

  return { decorateHeader, decorateOpenHeader, decorateSheet };
}
