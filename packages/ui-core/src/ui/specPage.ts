/**
 * The page of a spec file: the header and tabs of the board above the file. Board, List and Files hide the file,
 * and Spec shows it. The file is loaded all the time, so a tab keeps unsaved edits.
 */
import type { SpecItem } from '../specBoard.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, boardCards, specFilePath, type SpecModel } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import type { SpecTab } from './specTabs.ts';
import type { NavigationHistory } from './navigationHistory.ts';
import { renderSpecBreadcrumbHtml } from './specFileHeader.ts';
import type { SpecBoard, SpecPageTarget } from './specBoardView.ts';

/** Set on the root while the file is hidden behind another tab. */
const HIDDEN_CLASS = 'sb-spec-board-tab';

export interface SpecPageDeps {
  rootEl: HTMLElement;
  docEl: HTMLElement;
  navHistory: NavigationHistory;
  readonly board: SpecBoard;
  renderDocument(): void;
  loadFile(path: string, headingSlug: string | null, options: { view: SpecTab | 'auto'; recordHistory: boolean }): Promise<void>;
  scrollToHeading(slug: string): void;
  commitEditor(): void;
  updateNavUi(): void;
}

/** The item that a page of this file is about: the one at `heading`, else the file's own item. */
export function pageItem(model: SpecModel, path: string, heading: string | null): SpecItem | null {
  let own: SpecItem | null = null;
  for (const item of model.items.values()) {
    if (item.path !== path || item.row) continue;
    if (heading !== null && item.heading === heading) return item;
    if (item.heading === null) own = item;
  }
  return own;
}

/** Every spec above a story has Board and List, also if nothing is below it yet. */
export function hasTabs(model: SpecModel, item: SpecItem): boolean {
  return item.level !== 'story' || (model.nodes.get(item.key)?.children.length ?? 0) > 0;
}

export function defaultTab(model: SpecModel, item: SpecItem): SpecTab {
  const node = model.nodes.get(item.key);
  return hasTabs(model, item) && node && boardCards(node).length > 0 ? 'board' : 'spec';
}

export function createSpecPage(session: AppSession, deps: SpecPageDeps) {
  const { rootEl, docEl, navHistory, renderDocument } = deps;
  let path = '';
  let heading: string | null = null;
  /** 'auto' until the specs are read. */
  let wanted: SpecTab | 'auto' = 'auto';
  /** The header of the open page is in the document. */
  let shown = false;
  /** Details starts closed on each spec page, and a click on it is not saved. */
  let detailsOpen = false;
  let wasReview = false;
  let pageEl: HTMLElement | null = null;

  const hidden = () => shown && wanted !== 'spec' && wanted !== 'auto';

  /** Call before the document is drawn: not every view draws the header again. */
  function clear(): void {
    rootEl.classList.remove(HIDDEN_CLASS);
    // Raw mode has no header. The file stays in front after it.
    if (session.isRawDocMode && shown) wanted = 'spec';
    shown = false;
  }

  /** A file is opened. `spot` is true if the user asked for a place in the text. */
  function open(next: string, headingSlug: string | null, view: SpecTab | 'auto' | undefined, spot: boolean): void {
    // A reload of the open file keeps the page as it is.
    if (next === path && !view && !spot) return;
    if (next !== path) detailsOpen = false;
    rootEl.classList.remove(HIDDEN_CLASS);
    shown = false;
    path = next;
    heading = headingSlug;
    wanted = view ?? (spot ? 'spec' : 'auto');
  }

  /** Puts the header at the start of `host`. True if the file shows below it. */
  function render(host: HTMLElement, filePath: string): boolean {
    const model = deps.board.model()!;
    const item = pageItem(model, filePath, filePath === path ? heading : null);
    const review = session.reviewMode && !wasReview;
    wasReview = session.reviewMode;
    if (!item) {
      // A file that only holds items: the path above it, and its name.
      shown = false;
      rootEl.classList.remove(HIDDEN_CLASS);
      host.appendChild(fileHead(model, filePath));
      return true;
    }
    path = filePath;
    if (wanted === 'auto') wanted = defaultTab(model, item);
    const offered = wanted === 'spec' || (wanted === 'files' ? deps.board.fileCount(item.key) > 0 : hasTabs(model, item));
    if (!offered || session.compareSession || review) wanted = 'spec';
    shown = true;
    const entry = navHistory.current();
    if (entry?.path === filePath) entry.view = wanted;
    pageEl ??= document.createElement('div');
    host.appendChild(pageEl);
    rootEl.classList.toggle(HIDDEN_CLASS, hidden());
    deps.board.renderItemPage(pageEl, item.key, wanted, hasTabs(model, item));
    return wanted === 'spec';
  }

  function fileHead(model: SpecModel, filePath: string): HTMLElement {
    const crumbs = specFilePath(model, filePath);
    const head = document.createElement('header');
    head.className = 'sb-spec-hdr';
    head.innerHTML = renderSpecBreadcrumbHtml(crumbs.map(({ scope, crumb, title }) => ({ scope, crumb, title })), { scopeAttr: 'data-spec-scope', navClass: 'sb-spec-hdr-path', itemClass: 'sb-spec-hdr-crumb' });
    head.addEventListener('click', (event) => {
      const scope = (event.target as HTMLElement).closest<HTMLElement>('[data-spec-scope]')?.dataset.specScope;
      if (scope) deps.board.open(scope || ALL_SPECS);
    });
    return head;
  }

  function select(tab: SpecTab): void {
    if (!shown || wanted === tab) return;
    deps.commitEditor();
    wanted = tab;
    renderDocument();
    if (tab === 'spec' && heading) deps.scrollToHeading(heading);
    pageEl?.querySelector<HTMLElement>(`[role="tab"][data-bp-tab="${tab}"]`)?.focus({ preventScroll: true });
  }

  /** Call before a jump to a place in the text. */
  function reveal(): void {
    if (!hidden()) return;
    wanted = 'spec';
    renderDocument();
  }

  /** Another item of the open file: draws its page without reading the file again. False for any other load. */
  function switchItem(next: string, headingSlug: string | null, view: SpecTab | 'auto' | undefined, record: boolean): boolean {
    if (!view || next !== session.activePath || next !== path || !deps.board.model()) return false;
    heading = headingSlug;
    wanted = view;
    if (record) navHistory.push(next, headingSlug, view);
    deps.commitEditor();
    renderDocument();
    if (wanted === 'spec' && headingSlug) deps.scrollToHeading(headingSlug);
    else docEl.scrollTop = 0;
    deps.updateNavUi();
    return true;
  }

  /** The specs were read, or changed. */
  function sync(): void {
    if (session.activeEditor) return;
    const model = deps.board.model();
    if (!model || specFilePath(model, session.activePath).length === 0) return;
    const top = docEl.querySelector<HTMLElement>(':scope > .sb-doc-top-accordions');
    // The first time, the header takes the place of the Details table.
    if (top && !shown && !top.querySelector('.sb-spec-hdr') && !top.contains(document.activeElement)) renderDocument();
  }

  /** The board of this spec is open: its page takes that place in the history. */
  function replaceBoard({ path: next, heading: nextHeading }: SpecPageTarget): void {
    const entry = navHistory.current();
    if (entry) Object.assign(entry, { path: next, headingSlug: nextHeading });
    void deps.loadFile(next, nextHeading, { view: 'auto', recordHistory: false });
  }

  /** The load of a board whose item has a file becomes the load of that file. */
  function redirect(next: string, headingSlug: string | null | undefined, view: SpecTab | 'auto' | undefined) {
    const target = next === BOARD_VIEW_PATH ? deps.board.pageOf(headingSlug || deps.board.scope()) : null;
    return target ? { path: target.path, headingSlug: target.heading, view: view ?? ('auto' as const) } : { path: next, headingSlug, view };
  }

  return {
    redirect,
    clear,
    open,
    render,
    select,
    reveal,
    switchItem,
    /** Undefined if the open file is not a spec page: the saved choice applies there. */
    detailsCollapsed: (): boolean | undefined => (shown ? !detailsOpen : undefined),
    /** False if the open file is not a spec page. */
    setDetailsCollapsed: (collapsed: boolean): boolean => {
      if (shown) detailsOpen = !collapsed;
      return shown;
    },
    sync,
    replaceBoard,
    /** True while another tab hides the file. */
    hidesFile: hidden,
    /** The tab of the open page, for a file that was renamed or a tab that the host replaces. */
    tab: (): SpecTab | 'auto' | undefined => (shown ? wanted : undefined),
    /** Where Back leads from a new host tab. */
    from: () => (shown ? { path, headingSlug: heading, view: wanted === 'auto' ? undefined : wanted } : undefined),
  };
}
