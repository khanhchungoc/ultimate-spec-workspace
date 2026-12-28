/** What the column browser needs from the app: the same for the dropdown, the pinned pane and Home. */
import type { FileTreeNode, StorageAdapter } from '../adapter.ts';
import { extractHeadingsFromMarkdown } from '../search.ts';
import type { AppSession } from './appSession.ts';
import type { ColumnBrowserHost } from './columnBrowser.ts';
import { readFileDetails } from './columnDetails.ts';
import type { FileRowRules } from './fileBrowser.ts';
import { baseName } from './fileManage.ts';
import { findDirNode } from './treeScroll.ts';

export interface ColumnHostDeps {
  adapter: StorageAdapter;
  rootEl: HTMLElement;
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
}

/** `leave`: the columns lie over the page, and close before what the user asked for. */
export function columnHost(session: AppSession, deps: ColumnHostDeps, leave: () => void = () => {}): ColumnBrowserHost {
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
      if (headingSlug) leave();
      // The open file is not read again for one of its headings.
      if (headingSlug && path === session.activePath) deps.scrollToHeading(headingSlug);
      else return deps.openFile(path, headingSlug);
    },
    openInNewTab: openInNewTab && ((path) => void openInNewTab(path, null, session.activePath)),
    async headings(path) {
      const text = path === session.activePath ? session.currentText : await adapter.readFile(path);
      return extractHeadingsFromMarkdown(path, text);
    },
    details: (path) => readFileDetails(adapter, path),
    onDetailsStale: (stale) => adapter.git?.onStatusChanged?.(stale),
    files: adapter.fileOp && {
      fileOp: (op) => adapter.fileOp!(op),
      reload: deps.reload,
      onBookmark: deps.bookmark,
      onSearchFolder(dir) {
        leave();
        deps.searchInFolder(dir);
      },
      onRemoveWorkspaceFolder: adapter.removeWorkspaceFolder && ((dir) => void adapter.removeWorkspaceFolder!(dir).then(deps.reload)),
      canReveal: deps.canReveal,
      showNotice: deps.say,
      getWorkspaceRoot: deps.workspaceRoot,
    },
    dropZone: () => deps.rootEl,
  };
}
