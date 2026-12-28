/** The column browser as a dropdown under the address bar, and the menu of a path item. */
import type { FileTreeNode, StorageAdapter } from '../adapter.ts';
import { toAbsPath } from '../bookmarks.ts';
import { extractHeadingsFromMarkdown } from '../search.ts';
import type { AppSession } from './appSession.ts';
import { createColumnBrowser, type ColumnBrowser, type ColumnBrowserHost } from './columnBrowser.ts';
import { contextMenuPoint, openContextMenu } from './contextMenu.ts';
import type { FileRowRules } from './fileBrowser.ts';
import { baseName, workspaceMarkdownLink } from './fileManage.ts';
import { watchPopup } from './popup.ts';
import { findDirNode } from './treeScroll.ts';

export interface FolderBrowserDeps {
  adapter: StorageAdapter;
  rootEl: HTMLElement;
  toolbarEl: HTMLElement;
  addressEl: HTMLElement;
  tree(): FileTreeNode[];
  /** Folders that were read after the tree (dependency and build folders). */
  lazyDirs: ReadonlyMap<string, FileTreeNode[]>;
  loadDir(dir: string): Promise<FileTreeNode[]>;
  rows(): FileRowRules;
  reload(): Promise<void>;
  openFile(path: string, headingSlug: string | null): void | Promise<void>;
  scrollToHeading(slug: string): void;
  bookmark(path: string, kind: 'file' | 'dir'): void;
  searchInFolder(dir: string): void;
  say(message: string): void;
  workspaceRoot(): string;
  canReveal: boolean;
  followInSidebar(dir: string): void;
}

export interface FolderBrowser {
  open(dir: string): void;
  /** The files changed (`reread`), or only their change marks. */
  refresh(reread: boolean): void;
  pathMenu(path: string, event: MouseEvent, opener: HTMLElement): void;
}

const HEIGHT = 380;
const GAP = 4;
const EDGE = 8;
/** Opened by the columns or by the app for them: a press there leaves the columns open. */
const MODAL = '[aria-modal="true"]';
const OWN_POPUPS = `${MODAL}, :has(> ${MODAL}), .sb-crumb-menu, .sb-page-menu, [role="status"]`;

function columnHost(session: AppSession, deps: FolderBrowserDeps, close: () => void): ColumnBrowserHost {
  const { adapter } = deps;
  const openInNewTab = adapter.openInNewTab?.bind(adapter);
  return {
    rootName: () => baseName(deps.workspaceRoot().replace(/[\\/]+$/, '').replace(/\\/g, '/')) || 'Workspace',
    folder(dir) {
      if (!dir) return deps.tree();
      const read = deps.lazyDirs.get(dir);
      const node = read ? undefined : findDirNode(deps.tree(), dir);
      return read ?? (node && !(node.lazy && !node.children?.length) ? (node.children ?? []) : undefined);
    },
    loadFolder: async (dir) => (adapter.listDir ? deps.loadDir(dir) : []),
    rows: {
      isHidden: (node) => deps.rows().isHidden(node),
      marker: (path, isDir) => deps.rows().marker(path, isDir),
      toggleHidden: (path) => deps.rows().toggleHidden(path),
    },
    activePath: () => session.activePath,
    open(path, headingSlug) {
      // The columns lie over the top of the page, where the heading comes.
      if (headingSlug) close();
      // The open file is not read again for one of its headings.
      if (headingSlug && path === session.activePath) deps.scrollToHeading(headingSlug);
      else return deps.openFile(path, headingSlug);
    },
    openInNewTab: openInNewTab && ((path) => void openInNewTab(path, null, session.activePath)),
    async headings(path) {
      const text = path === session.activePath ? session.currentText : await adapter.readFile(path);
      return extractHeadingsFromMarkdown(path, text);
    },
    files: adapter.fileOp && {
      fileOp: (op) => adapter.fileOp!(op),
      reload: deps.reload,
      onBookmark: deps.bookmark,
      onSearchFolder(dir) {
        close();
        deps.searchInFolder(dir);
      },
      onRemoveWorkspaceFolder: adapter.removeWorkspaceFolder && ((dir) => void adapter.removeWorkspaceFolder!(dir).then(deps.reload)),
      canReveal: deps.canReveal,
      showNotice: deps.say,
      getWorkspaceRoot: deps.workspaceRoot,
    },
    close,
  };
}

export function createFolderBrowser(session: AppSession, deps: FolderBrowserDeps): FolderBrowser {
  const { rootEl, adapter } = deps;
  const doc = rootEl.ownerDocument;
  let browser: ColumnBrowser | null = null;
  let stop: (() => void) | null = null;
  /** How many folders lead to the crumb that opened it. -1: opened another way. */
  let crumb = -1;

  function place(): void {
    if (!browser) return;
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

  function close(restoreFocus = false): void {
    if (!browser) return;
    stop?.();
    stop = null;
    browser.destroy();
    browser = null;
    if (!restoreFocus) return;
    const opener = deps.addressEl.querySelector<HTMLElement>(`.sb-crumb[data-crumb="${crumb}"]`);
    (opener ?? deps.addressEl.querySelector<HTMLElement>('.sb-crumb-more, .sb-crumb-file'))?.focus({ preventScroll: true });
  }

  function mount(): ColumnBrowser {
    const made = createColumnBrowser(doc, columnHost(session, deps, () => close(true)));
    made.el.classList.add('sb-colb-drop');
    rootEl.appendChild(made.el);
    browser = made;
    place();
    const unwatch = watchPopup({
      doc,
      inside: [made.el, deps.addressEl.querySelector<HTMLElement>('.sb-addr-crumbs')],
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
    return made;
  }

  return {
    open(dir) {
      crumb = session.activePath.startsWith(`${dir}/`) ? dir.split('/').length - 1 : -1;
      // Before the columns take the focus, so that the sidebar cannot take it from them.
      deps.followInSidebar(dir);
      (browser ?? mount()).show(dir);
    },
    refresh: (reread) => browser?.refresh(reread),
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
