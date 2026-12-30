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
const LOADING_CLASS = 'sb-spec-doc-loading';

function defaultSchedulePaint(run: () => void): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const raf = requestAnimationFrame(() => {
    if (!cancelled) {
      timer = setTimeout(() => {
        timer = null;
        if (!cancelled) run();
      }, 0);
    }
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
    if (timer !== null) clearTimeout(timer);
  };
}

export interface SpecPageDeps {
  rootEl: HTMLElement;
  docEl: HTMLElement;
  /** What scrolls the page. */
  scroller?: { scrollTop: number };
  navHistory: NavigationHistory;
  readonly board: SpecBoard;
  renderDocument(): void;
  renderTab(): void;
  loadFile(path: string, headingSlug: string | null, options: { view: SpecTab | 'auto'; recordHistory: boolean }): Promise<void>;
  scrollToHeading(slug: string): void;
  commitEditor(): void;
  updateNavUi(): void;
  isCodeView?: () => boolean;
  schedulePaint?: (run: () => void) => () => void;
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
  const { rootEl, docEl, navHistory, renderDocument, renderTab } = deps;
  const schedulePaint = deps.schedulePaint ?? defaultSchedulePaint;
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
  const scroller = deps.scroller ?? { scrollTop: 0 };
  /** Where each tab of the open item was scrolled to. */
  const places = new Map<SpecTab, number>();
  /** Back to where the tab was. False on its first visit. */
  const restorePlace = (tab: SpecTab): boolean => {
    const at = places.get(tab);
    if (at !== undefined) scroller.scrollTop = at;
    return at !== undefined;
  };
  /** File path whose Markdown body was skipped while hidden behind Board/List/Files. */
  let deferredPath = '';
  let buildSeq = 0;
  let cancelBuild: (() => void) | null = null;
  let loadingEl: HTMLElement | null = null;

  const hidden = () => shown && wanted !== 'spec' && wanted !== 'auto';
  const isDeferred = () => deferredPath !== '' && deferredPath === session.activePath;

  function clearLoading(): void {
    loadingEl?.remove?.();
    loadingEl = null;
    docEl.querySelector?.(`.${LOADING_CLASS}`)?.remove();
  }

  function cancelPendingBuild(): void {
    buildSeq += 1;
    cancelBuild?.();
    cancelBuild = null;
    clearLoading();
  }

  /** True if `filePath` opens on a non-Spec tab so its Markdown body can wait until Spec is selected. */
  function shouldDefer(filePath: string): boolean {
    if (session.compareSession || session.isRawDocMode) return false;
    if (session.reviewMode && !wasReview) return false;
    const model = deps.board.model();
    if (!model || specFilePath(model, filePath).length === 0) return false;
    const item = pageItem(model, filePath, filePath === path ? heading : null);
    if (!item) return false;
    const tab = wanted === 'auto' ? defaultTab(model, item) : wanted;
    const offered = tab === 'spec' || (tab === 'files' ? deps.board.fileCount(item.key) > 0 : hasTabs(model, item));
    return offered && tab !== 'spec';
  }

  function scheduleDeferredBuild(targetHeading: string | null): void {
    cancelPendingBuild();
    const seq = buildSeq;
    const targetPath = path;
    const el = document.createElement('div');
    el.className = LOADING_CLASS;
    el.setAttribute?.('role', 'status');
    el.setAttribute?.('aria-live', 'polite');
    el.innerHTML = '<span class="sb-search-spinner" aria-hidden="true"></span><span>Loading spec…</span>';
    loadingEl = el;
    docEl.appendChild(el);
    cancelBuild = schedulePaint(() => {
      cancelBuild = null;
      if (seq !== buildSeq || session.activePath !== targetPath || path !== targetPath || hidden() || session.isRawDocMode || deps.isCodeView?.()) {
        clearLoading();
        return;
      }
      deferredPath = '';
      clearLoading();
      renderDocument();
      if (!hidden() && !restorePlace('spec') && targetHeading) deps.scrollToHeading(targetHeading);
    });
  }

  /** Call before the document is drawn: not every view draws the header again. */
  function clear(): void {
    deferredPath = '';
    cancelPendingBuild();
    rootEl.classList.remove(HIDDEN_CLASS);
    // Raw mode has no header. The file stays in front after it.
    if (session.isRawDocMode && shown) wanted = 'spec';
    shown = false;
  }

  /** A file is opened. `spot` is true if the user asked for a place in the text. */
  function open(next: string, headingSlug: string | null, view: SpecTab | 'auto' | undefined, spot: boolean): void {
    if (next !== path) {
      places.clear();
      detailsOpen = false;
      deferredPath = '';
    }
    cancelPendingBuild();
    // A reload of the open file keeps the page as it is.
    if (next === path && !view && !spot) return;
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
      pageEl?.remove?.();
      if (!host.querySelector?.('.sb-spec-hdr')) {
        const details = host.querySelector?.('.sb-doc-details-wrap') ?? null;
        const head = fileHead(model, filePath);
        if (details && host.insertBefore) host.insertBefore(head, details);
        else host.appendChild(head);
      }
      return true;
    }
    if (path !== filePath) places.clear();
    path = filePath;
    if (wanted === 'auto') wanted = defaultTab(model, item);
    const offered = wanted === 'spec' || (wanted === 'files' ? deps.board.fileCount(item.key) > 0 : hasTabs(model, item));
    if (!offered || session.compareSession || review) wanted = 'spec';
    shown = true;
    const entry = navHistory.current();
    if (entry?.path === filePath) entry.view = wanted;
    host.querySelector?.('.sb-spec-hdr')?.remove();
    pageEl ??= document.createElement('div');
    if (pageEl.parentElement !== host) {
      const details = host.querySelector?.('.sb-doc-details-wrap') ?? null;
      if (details && host.insertBefore) host.insertBefore(pageEl, details);
      else host.appendChild(pageEl);
    }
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
    places.set(wanted as SpecTab, scroller.scrollTop);
    wanted = tab;
    if (tab !== 'spec') cancelPendingBuild();
    const wasDeferred = isDeferred();
    renderTab();
    if (wasDeferred && isDeferred() && !hidden()) {
      scroller.scrollTop = 0;
      scheduleDeferredBuild(heading);
    } else if (!restorePlace(tab)) {
      if (tab === 'spec' && heading) deps.scrollToHeading(heading);
      else scroller.scrollTop = 0;
    }
    pageEl?.querySelector<HTMLElement>(`[role="tab"][data-bp-tab="${tab}"]`)?.focus({ preventScroll: true });
  }

  /** Call before a jump to a place in the text. Builds synchronously if the body is still deferred. */
  function reveal(): void {
    const deferred = isDeferred();
    if (!hidden() && !deferred) return;
    wanted = 'spec';
    if (deferred) {
      deferredPath = '';
      cancelPendingBuild();
      renderDocument();
      return;
    }
    renderTab();
  }

  /** Another item of the open file: draws its page without reading the file again. False for any other load. */
  function switchItem(next: string, headingSlug: string | null, view: SpecTab | 'auto' | undefined, record: boolean): boolean {
    if (!view || next !== session.activePath || next !== path || !deps.board.model()) return false;
    places.clear();
    heading = headingSlug;
    wanted = view;
    if (record) navHistory.push(next, headingSlug, view);
    deps.commitEditor();
    if (view !== 'spec') cancelPendingBuild();
    const wasDeferred = isDeferred();
    renderTab();
    if (wasDeferred && isDeferred() && !hidden()) scheduleDeferredBuild(headingSlug);
    else if (wanted === 'spec' && headingSlug) deps.scrollToHeading(headingSlug);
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

  /** Mounts/reuses `.sb-doc-top-accordions` for a deferred spec page without building the document body. */
  function mountDeferred(sameFile: boolean): void {
    const existingTop = sameFile ? docEl.querySelector<HTMLElement>(':scope > .sb-doc-top-accordions') : null;
    const topEl = existingTop ?? document.createElement('div');
    if (!existingTop) topEl.className = 'sb-doc-top-accordions';
    topEl.hidden = false;
    topEl.querySelector?.('.sb-doc-details-wrap')?.remove();
    docEl.replaceChildren?.(topEl);
    render(topEl, session.activePath);
    deferredPath = session.activePath;
  }

  return {
    redirect,
    clear,
    open,
    render,
    select,
    reveal,
    switchItem,
    shouldDefer,
    mountDeferred,
    markDeferred: (filePath: string) => {
      deferredPath = filePath;
    },
    isDeferred,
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
