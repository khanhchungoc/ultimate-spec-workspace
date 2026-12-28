/**
 * Where the column browser is shown: a dropdown under the address bar, a pinned pane under the
 * toolbar, or inside Home. Also the menu of a path item.
 */
import { isSpecialView } from '../accessHistory.ts';
import { toAbsPath } from '../bookmarks.ts';
import type { AppSession } from './appSession.ts';
import { createColumnBrowser, type ColumnBrowser } from './columnBrowser.ts';
import { columnHost, type ColumnHostDeps } from './columnHost.ts';
import { contextMenuPoint, openContextMenu } from './contextMenu.ts';
import { workspaceMarkdownLink } from './fileManage.ts';
import type { FolderPane } from './folderPane.ts';
import { watchPopup } from './popup.ts';

export interface FolderBrowserDeps extends ColumnHostDeps {
  toolbarEl: HTMLElement;
  addressEl: HTMLElement;
  pane: FolderPane;
  followInSidebar(dir: string): void;
  /** Home can show its columns now: draw it again. */
  updateHome(): void;
}

export interface FolderBrowser {
  open(dir: string): void;
  /** The files changed (`reread`), or only their change marks. */
  refresh(reread: boolean): void;
  pathMenu(path: string, event: MouseEvent, opener: HTMLElement): void;
  /** The toolbar button. */
  togglePinned(): void;
  /** Makes the pane match the settings. */
  sync(): void;
  /** Another file is open, or the open one has new text. */
  follow(): void;
  /** The columns of Home, or null when Home has none now. */
  home(shown: boolean): HTMLElement | null;
}

const HEIGHT = 380;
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
  /** Set while it is a dropdown. */
  let stop: (() => void) | null = null;
  let homeBrowser: ColumnBrowser | null = null;
  /** The file list was read: before that, every folder would look empty. */
  let treeRead = false;
  /** How many folders lead to the crumb that opened it. -1: opened another way. */
  let crumb = -1;
  /** The open file that the pane shows, and its text and saved text then. */
  let followed = '';
  let followedText = '';
  let followedSaved = '';

  function place(): void {
    if (!browser || !stop) return;
    const root = rootEl.getBoundingClientRect();
    // As wide as the toolbar, so that an open sidebar beside it stays in view.
    const bar = deps.toolbarEl.getBoundingClientRect();
    const top = bar.bottom + GAP;
    const style = browser.el.style;
    style.left = `${bar.left + EDGE}px`;
    style.top = `${top}px`;
    style.width = `${bar.width - 2 * EDGE}px`;
    style.height = `${Math.max(160, Math.min(HEIGHT, root.bottom - top - EDGE))}px`;
  }

  function create(): ColumnBrowser {
    const leave = (): void => {
      if (stop) close();
    };
    browser = createColumnBrowser(doc, {
      ...columnHost(session, deps, leave),
      close: () => (stop ? close(true) : togglePinned()),
      escapeCloses: () => Boolean(stop),
      dragEnded: follow,
    });
    return browser;
  }

  function destroy(): void {
    stop?.();
    stop = null;
    browser?.destroy();
    browser = null;
    followed = '';
  }

  /** Closes the dropdown. */
  function close(restoreFocus = false): void {
    if (!browser || !stop) return;
    destroy();
    if (!restoreFocus) return;
    const opener = deps.addressEl.querySelector<HTMLElement>(`.sb-crumb[data-crumb="${crumb}"]`);
    (opener ?? deps.addressEl.querySelector<HTMLElement>('.sb-crumb-more, .sb-crumb-file'))?.focus({ preventScroll: true });
  }

  function dropDown(): ColumnBrowser {
    const made = create();
    made.el.classList.add('sb-colb-drop');
    rootEl.appendChild(made.el);
    const unwatch = watchPopup({
      doc,
      inside: [made.el, deps.addressEl.querySelector<HTMLElement>('.sb-addr-crumbs'), pane.button],
      keepOpen: (target) => Boolean(target.closest?.(OWN_POPUPS)),
      close: (escape) => {
        // Escape belongs to a dialog that is open over the columns.
        if (!escape || !doc.querySelector(MODAL)) close(escape);
      },
      items: () => [],
      onKey: () => true,
      keepOnTab: true,
    });
    // Text mode takes the place of the columns.
    const onFocus = (e: Event): void => {
      if ((e.target as Element).matches?.('.sb-addr-input')) close();
    };
    doc.addEventListener('focusin', onFocus);
    const view = doc.defaultView;
    view?.addEventListener('resize', place);
    stop = () => {
      unwatch();
      doc.removeEventListener('focusin', onFocus);
      view?.removeEventListener('resize', place);
    };
    place();
    return made;
  }

  /** The dropdown becomes the content of the pane, with its place, selection and widths. */
  function dock(): void {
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
  }

  function follow(): void {
    if (!browser || stop || !pane.shown() || browser.busy()) return;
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
    } else if (stop) dock();
    follow();
  }

  function togglePinned(): void {
    pane.setPinned(!pane.pinned());
    sync();
  }

  return {
    togglePinned,
    sync,
    follow,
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
    open(dir) {
      crumb = session.activePath.startsWith(`${dir}/`) ? dir.split('/').length - 1 : -1;
      // Before the columns take the focus, so that the sidebar cannot take it from them.
      deps.followInSidebar(dir);
      if (homeBrowser) return homeBrowser.show(dir);
      if (pane.shown() && !browser) pane.el.prepend(create().el);
      (browser ?? dropDown()).show(dir);
    },
    refresh(reread) {
      if (reread && !treeRead) {
        treeRead = true;
        sync();
        deps.updateHome();
        return;
      }
      browser?.refresh(reread);
      homeBrowser?.refresh(reread);
    },
    pathMenu(path, event, opener) {
      const copy = (text: string, what: string): void => {
        void adapter.copyToClipboard(text, text);
        deps.say(`Copied ${what}`);
      };
      const items = [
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
