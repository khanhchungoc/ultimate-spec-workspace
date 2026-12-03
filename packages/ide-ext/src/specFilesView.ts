import * as vscode from 'vscode';
import {
  UPDATING_WINDOW_MS,
  createFileActivityTracker,
  mergeDeletedFiles,
  type FileActivityKind,
  type FileTreeNodeLike,
} from './generated/fileActivity';

/**
 * "Spec files" view in its own activity bar container (left bar, like the
 * Explorer). Native tree, so it follows the user's theme, file icons and keys.
 * Outside changes show VS Code's source-control letters (A / M / D) and a
 * spinning icon while a file is still being written.
 */

const URI_SCHEME = 'ba-spec-file'; // private scheme: decorations never leak into the Explorer
const VIEW_ID = 'baSpecBrowser.files';

const MARKERS: Record<FileActivityKind, { badge: string; label: string; color: string }> = {
  created: { badge: 'A', label: 'New file', color: 'gitDecoration.addedResourceForeground' },
  changed: { badge: 'M', label: 'Updated', color: 'gitDecoration.modifiedResourceForeground' },
  deleted: { badge: 'D', label: 'Deleted', color: 'gitDecoration.deletedResourceForeground' },
};

export interface SpecFilesViewDeps {
  listTree(): FileTreeNodeLike[];
  /** Workspace-relative path for a file URI, or '' when it is outside / skipped. */
  toRelPath(uri: vscode.Uri): string;
  /** True for files the browser itself just saved (not an outside change). */
  wasRecentlySaved(fsPath: string): boolean;
  openInBrowser(relPath: string): void;
  watchGlob: string;
}

export interface SpecFilesView {
  /** Clears a file's marker once it is opened in the browser. */
  markSeen(relPath: string): void;
}

const toUri = (relPath: string) => vscode.Uri.from({ scheme: URI_SCHEME, path: `/${relPath}` });

export function registerSpecFilesView(
  context: vscode.ExtensionContext,
  deps: SpecFilesViewDeps
): SpecFilesView {
  const tracker = createFileActivityTracker();
  const treeChanged = new vscode.EventEmitter<void>();
  const decorationsChanged = new vscode.EventEmitter<vscode.Uri[]>();

  const provider: vscode.TreeDataProvider<FileTreeNodeLike> = {
    onDidChangeTreeData: treeChanged.event,
    getChildren(node) {
      if (node) return node.children ?? [];
      return mergeDeletedFiles(deps.listTree(), tracker.deletedPaths());
    },
    getTreeItem(node) {
      const isDir = node.kind === 'dir';
      const item = new vscode.TreeItem(
        node.name,
        isDir ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
      );
      item.id = node.path;
      item.resourceUri = toUri(node.path);
      if (isDir) {
        item.iconPath = vscode.ThemeIcon.Folder;
        return item;
      }
      const state = tracker.stateOf(node.path);
      item.iconPath = state?.updating ? new vscode.ThemeIcon('sync~spin') : vscode.ThemeIcon.File;
      item.tooltip = node.path;
      if (state?.kind === 'deleted') {
        item.description = 'deleted';
        item.tooltip = `${node.path}\nDeleted outside the browser. Click to dismiss.`;
        item.command = { command: 'baSpecBrowser.dismissDeleted', title: 'Dismiss', arguments: [node.path] };
      } else {
        item.command = { command: 'baSpecBrowser.openFromTree', title: 'Open', arguments: [node.path] };
      }
      return item;
    },
  };

  const decorations: vscode.FileDecorationProvider = {
    onDidChangeFileDecorations: decorationsChanged.event,
    provideFileDecoration(uri) {
      if (uri.scheme !== URI_SCHEME) return undefined;
      const state = tracker.stateOf(uri.path.slice(1));
      if (!state) return undefined;
      const marker = MARKERS[state.kind];
      return {
        badge: marker.badge,
        tooltip: state.updating ? `${marker.label}, updating now` : marker.label,
        color: new vscode.ThemeColor(marker.color),
        propagate: true, // folders show a dot, as in the Explorer
      };
    },
  };

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => treeChanged.fire(), 200);
  };
  const settleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const onFileEvent = (uri: vscode.Uri, kind: FileActivityKind) => {
    if (kind !== 'deleted' && deps.wasRecentlySaved(uri.fsPath)) return;
    const rel = deps.toRelPath(uri);
    if (!rel) return;
    tracker.record(rel, '', kind);
    decorationsChanged.fire([toUri(rel)]);
    scheduleRefresh();
    // Stop the spinner once writes go quiet.
    clearTimeout(settleTimers.get(rel));
    settleTimers.set(
      rel,
      setTimeout(() => {
        settleTimers.delete(rel);
        decorationsChanged.fire([toUri(rel)]);
        scheduleRefresh();
      }, UPDATING_WINDOW_MS + 50)
    );
  };

  const markSeen = (relPath: string) => {
    if (!tracker.stateOf(relPath)) return;
    tracker.markSeen(relPath);
    decorationsChanged.fire([toUri(relPath)]);
    scheduleRefresh();
  };

  const watcher = vscode.workspace.createFileSystemWatcher(deps.watchGlob);
  context.subscriptions.push(
    treeChanged,
    decorationsChanged,
    watcher,
    watcher.onDidChange((uri) => onFileEvent(uri, 'changed')),
    watcher.onDidCreate((uri) => onFileEvent(uri, 'created')),
    watcher.onDidDelete((uri) => onFileEvent(uri, 'deleted')),
    vscode.window.createTreeView(VIEW_ID, { treeDataProvider: provider, showCollapseAll: true }),
    vscode.window.registerFileDecorationProvider(decorations),
    vscode.commands.registerCommand('baSpecBrowser.openFromTree', (relPath: string) => {
      markSeen(relPath);
      deps.openInBrowser(relPath);
    }),
    vscode.commands.registerCommand('baSpecBrowser.dismissDeleted', (relPath: string) => markSeen(relPath)),
    vscode.commands.registerCommand('baSpecBrowser.refreshFiles', () => treeChanged.fire()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => treeChanged.fire())
  );

  return { markSeen };
}
