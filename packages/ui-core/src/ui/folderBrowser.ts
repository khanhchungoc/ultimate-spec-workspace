/**
 * Where the column browser is shown: a dropdown under the address bar, a pinned pane under the
 * toolbar, or inside Home. Also the menu of a path item.
 */
import { isSpecialView } from '../accessHistory.ts';
import { toAbsPath } from '../bookmarks.ts';
import type { AppSession } from './appSession.ts';
import { createColumnBrowser, type ColumnBrowser } from './columnBrowser.ts';
import { attachDropResize } from './columnDropResize.ts';
import { columnHost, type ColumnHostDeps } from './columnHost.ts';
import { createColumnSearch, type ColumnSearch, type ColumnSearchHost } from './columnSearch.ts';
import { contextMenuPoint, openContextMenu } from './contextMenu.ts';
import { workspaceMarkdownLink } from './fileManage.ts';
import type { FolderPane } from './folderPane.ts';
import { watchPopup } from './popup.ts';

export interface FolderBrowserDeps extends ColumnHostDeps {
  toolbarEl: HTMLElement;
  addressEl: HTMLElement;
  pane: FolderPane;
  followInSidebar(dir: string): void;
  search: ColumnSearchHost;
  /** Home can show its columns now: draw it again. */
  updateHome(): void;
  /** Called after the dropdown closes (or docks into the pinned pane). */
  onClose?(): void;
}

export interface FolderBrowser {
  /** The columns at this folder, with the cursor in their search box. False: there is no place for them. */
  open(dir: string): boolean;
  /** True while the floating folder dropdown is open. */
  isOpen(): boolean;
  /** The files changed (`reread`), or only their change marks. */
  refresh(reread: boolean): void;
  pathMenu(path: string, isDir: boolean, event: MouseEvent, opener: HTMLElement): void;
  /** The toolbar button. */
  togglePinned(): void;
  /** Makes the pane match the settings. */
  sync(): void;
  /** Another file is open, or the open one has new text. */
  follow(): void;
  /** The columns of Home, or null when Home has none now. */
  home(shown: boolean): HTMLElement | null;
}

const GAP = 4;
const EDGE = 8;
/** Opened by the columns or by the app for them: a press there leaves the columns open. */
const MODAL = '[aria-modal="true"]';
const OWN_POPUPS = `${MODAL}, :has(> ${MODAL}), .sb-crumb-menu, .sb-page-menu, [role="status"]`;

export function createFolderBrowser(session: AppSession, deps: FolderBrowserDeps): FolderBrowser {
  const { rootEl, adapter, pane } = deps;
  const doc = rootEl.ownerDocument;
  /** The dropdown, or the content of the pane. */
  let browser: ColumnBrowser | null = null;
  let search: ColumnSearch | null = null;
  /** Asked for before the file list was read. */
  let pending: string | null = null;
  /** Set while it is a dropdown. */
  let stop: (() => void) | null = null;
  let homeBrowser: ColumnBrowser | null = null;
  /** The file list was read: before that, every folder would look empty. */
  let treeRead = false;
  /** The path item that opened it (-1: the workspace). Null: opened another way. */
  let crumb: number | null = null;
  const trigger = (): HTMLElement | null => deps.addressEl.querySelector<HTMLElement>('.sb-addr-open');
  /** The open file that the pane shows, and its text and saved text then. */
  let followed = '';
  let followedText = '';
  let followedSaved = '';

  /** Set with `stop`: gives the dropdown its height. */
  let resize: ReturnType<typeof attachDropResize> | null = null;
  const dropTop = (): number => deps.toolbarEl.getBoundingClientRect().bottom + GAP;
  const dropRoom = (): number =>
    Math.max(160, Math.min(rootEl.getBoundingClientRect().bottom, doc.defaultView!.innerHeight) - dropTop() - EDGE);

  function place(): void {
    if (!browser || !stop) return;
    // As wide as the toolbar, so that an open sidebar beside it stays in view.
    const bar = deps.toolbarEl.getBoundingClientRect();
    const style = browser.el.style;
    style.left = `${bar.left + EDGE}px`;
    style.top = `${dropTop()}px`;
    style.width = `${bar.width - 2 * EDGE}px`;
    resize?.apply();
  }

  function create(): ColumnBrowser {
    const leave = (): void => {
      if (stop) close();
    };
    let box: ColumnSearch | null = null;
    browser = createColumnBrowser(doc, {
      ...columnHost(session, deps, leave),
      close: () => (stop ? close(true) : togglePinned()),
      escapeCloses: () => Boolean(stop),
      dragEnded: follow,
      folderShown: (dir) => box?.setFolder(dir),
    });
    box = search = createColumnSearch(browser, deps.search, { rootName: deps.rootName, picked: leave, cleared: follow });
    box.setFolder('');
    return browser;
  }

  function destroy(): void {
    const wasOpen = Boolean(stop);
    stop?.();
    stop = null;
    search?.destroy();
    search = null;
    browser?.destroy();
    browser = null;
    followed = '';
    if (wasOpen) deps.onClose?.();
  }

  /** Closes the dropdown. */
  function close(restoreFocus = false): void {
    if (!browser || !stop) return;
    destroy();
    if (!restoreFocus) return;
    const opener = crumb === null ? null : deps.addressEl.querySelector<HTMLElement>(`.sb-crumb[data-crumb="${crumb}"]`);
    const other = crumb === null ? null : deps.addressEl.querySelector<HTMLElement>('.sb-crumb-more');
    (opener ?? other ?? trigger())?.focus({ preventScroll: true });
  }

  function dropDown(): ColumnBrowser {
    const made = create();
    made.el.classList.add('sb-colb-drop');
    rootEl.appendChild(made.el);
    const unwatch = watchPopup({
      doc,
      inside: [made.el, deps.addressEl.querySelector<HTMLElement>('.sb-addr-crumbs'), trigger(), pane.button],
      keepOpen: (target) => Boolean(target.closest?.(OWN_POPUPS)),
      close: (escape) => {
        // Escape belongs to a dialog that is open over the columns.
        if (!escape || !doc.querySelector(MODAL)) close(escape);
      },
      items: () => [],
      onKey: () => true,
      keepOnTab: true,
    });
    // It may grow while it is open, but never shrinks: nothing jumps under the pointer.
    let peak = 0;
    const grown = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (made.el.offsetHeight <= peak) return;
          peak = made.el.offsetHeight;
          made.el.style.setProperty('--sb-colb-peak', `${peak}px`);
        })
      : null;
    grown?.observe(made.el);
    resize = attachDropResize(made.el, session, {
      room: dropRoom,
      save: () => void adapter.saveSettings(session.settings),
      reset: () => {
        peak = 0;
        made.el.style.removeProperty('--sb-colb-peak');
      },
    });
    trigger()?.setAttribute('aria-expanded', 'true');
    const view = doc.defaultView;
    // In VS Code a press outside the page sends no event here: the page only loses the focus.
    const onBlur = (): void => {
      if (!made.busy() && !doc.querySelector(MODAL)) close();
    };
    view?.addEventListener('blur', onBlur);
    view?.addEventListener('resize', place);
    stop = () => {
      unwatch();
      grown?.disconnect();
      trigger()?.setAttribute('aria-expanded', 'false');
      view?.removeEventListener('resize', place);
      view?.removeEventListener('blur', onBlur);
      made.el.querySelector(':scope > .sb-colb-drop-resize')?.remove();
      resize = null;
    };
    // `stop` is set, so this sizes the new dropdown.
    place();
    return made;
  }

  /** The dropdown becomes the content of the pane, with its place, selection and widths. */
  function dock(): void {
    const wasOpen = Boolean(stop);
    stop?.();
    stop = null;
    browser!.el.classList.remove('sb-colb-drop');
    browser!.el.removeAttribute('style');
    // Moving an element loses its scroll places.
    const scrolled = Array.from(browser!.el.querySelectorAll('.sb-colb-cols, .sb-colb-col'), (el) => [el, el.scrollLeft, el.scrollTop] as const);
    pane.el.prepend(browser!.el);
    for (const [el, left, top] of scrolled) {
      el.scrollLeft = left;
      el.scrollTop = top;
    }
    browser!.refresh(false);
    if (wasOpen) deps.onClose?.();
  }

  function follow(): void {
    if (!browser || stop || !pane.shown() || browser.busy() || search?.active()) return;
    const path = session.activePath;
    if (!path || isSpecialView(path)) return;
    if (path !== followed) browser.showFile(path);
    else {
      if (session.currentText !== followedText) browser.reloadHeadings(path);
      if (session.savedText !== followedSaved) browser.reloadDetails();
    }
    followedSaved = session.savedText;
    followed = path;
    followedText = session.currentText;
  }

  function sync(): void {
    // Home has the columns itself: not twice.
    const shown = pane.pinned() && !homeBrowser;
    pane.show(shown);
    // Unpinned, by the button or in another tab.
    if (!pane.pinned() && browser && !stop) return destroy();
    if (!shown || !treeRead) return;
    if (!browser) {
      const made = create();
      pane.el.prepend(made.el);
      // Without a file to follow, it shows the workspace.
      made.refresh(false);
      search!.reset();
    } else if (stop) dock();
    follow();
  }

  function togglePinned(): void {
    pane.setPinned(!pane.pinned());
    sync();
  }

  function open(dir: string): boolean {
    // A bar that is not on screen cannot carry a dropdown.
    if (deps.addressEl.getClientRects().length === 0) return false;
    if (!treeRead) {
      pending = dir;
      return true;
    }
    const depth = dir ? dir.split('/').length - 1 : -1;
    crumb = !dir || session.activePath.startsWith(`${dir}/`) ? depth : null;
    // Before the columns take the focus, so that the sidebar cannot take it from them.
    if (dir) deps.followInSidebar(dir);
    if (pane.shown() && !browser) pane.el.prepend(create().el);
    const target = browser ?? dropDown();
    search!.reset();
    target.show(dir);
    search!.focus();
    return true;
  }

  return {
    togglePinned,
    sync,
    follow,
    isOpen: () => Boolean(stop),
    home(shown) {
      if (!shown || !treeRead) {
        if (!homeBrowser) return null;
        homeBrowser.destroy();
        homeBrowser = null;
        sync();
        return null;
      }
      if (!homeBrowser) {
        close();
        homeBrowser = createColumnBrowser(doc, columnHost(session, deps));
        homeBrowser.refresh(false);
        sync();
      }
      return homeBrowser.el;
    },
    open,
    refresh(reread) {
      if (reread && !treeRead) {
        treeRead = true;
        sync();
        deps.updateHome();
        if (pending !== null) open(pending);
        pending = null;
        return;
      }
      browser?.refresh(reread);
      homeBrowser?.refresh(reread);
    },
    pathMenu(path, isDir, event, opener) {
      const copy = (text: string, what: string): void => {
        void adapter.copyToClipboard(text, text);
        deps.say(`Copied ${what}`);
      };
      const items = [
        ...(isDir ? [{ label: 'Search in This Folder', icon: 'search' as const, run: () => void open(path) }] : []),
        {
          label: 'Copy Full Path',
          icon: 'copy' as const,
          run() {
            // The host knows the path on disk.
            if (!adapter.fileOp) return copy(toAbsPath(deps.workspaceRoot(), path), 'full path');
            void adapter.fileOp({ op: 'copyPath', paths: [path] });
            deps.say('Copied full path');
          },
        },
        { label: 'Copy Relative Path', icon: 'link' as const, run: () => copy(path, 'relative path') },
        { label: 'Copy Markdown Link', icon: 'cite' as const, run: () => copy(workspaceMarkdownLink(path), 'Markdown link') },
      ];
      openContextMenu(doc, contextMenuPoint(event, opener), items, opener);
    },
  };
}
