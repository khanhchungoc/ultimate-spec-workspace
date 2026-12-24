import * as vscode from 'vscode';
import * as crypto from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { workspaceName } from './workspaceName';
import { execFile } from 'child_process';
import { confirmInVsCodeModal, registerSpecFilesView, type SpecFilesView } from './specFilesView';
import { isSupportedChatHost, sendToChat } from './chatBridge';
import { createExternalChangeTracker, isChatEditingDiffScheme } from './chatDiffIntercept';
import { createSourceControlRedirectTracker, isGitUriScheme, resolveGitUriTargetPath } from './sourceControlRedirect';
import { createFileOps, MAX_IMPORT_BYTES, type ConfirmFn, type FileOp } from './fileOps';
import { createSpecTabRegistry, isFocusableTabInput, selectReusablePanel } from './tabRegistry';
import {
  createInsideCheck,
  createLimiter,
  createWriteApprovals,
  diagramSaveProblem,
  isProtectedConfigPath,
  isReallyInside,
  isTempWriteName,
  listFilesSync,
  outsideLinkTarget,
  safeWriteFile,
} from './safeFiles';
import { confirmInWebview, settleConfirm, cancelConfirms } from './webviewConfirm';
import { GIT_IGNORED_DIRS_ARGS, makeExcludeMatcher, makeLazyDirMatcher, parseIgnoredDirs, type LazyDirMatcher } from './explorerExclude';
import { externalFileToken, isInsideRoot, resolveExternalAssetPath, resolveExternalFilePath, removableRootIndex, statAsync, uniqueFolderPrefixes, walkSpecTree as walkSpecTreeCore, type FileTreeNode, type WalkSpecTreeOptions } from './specTree';
import { SAFE_EXTERNAL_EXTENSIONS, resolveSafeLocalFileUrl } from './externalFileUrl';
import { createBreadcrumbToggle, type SavedBreadcrumb } from './breadcrumbToggle';
import { currentSyntaxCss, invalidateSyntaxCssCache } from './syntaxThemeLoader';
import { createMessageRetryQueue, safePostMessage } from './webviewPost';
import { createWebviewOutbox, type WebviewOutbox } from './webviewOutbox';
import { createGitHistory, isValidHash } from './gitHistory';
import {
  discardGitChanges,
  openRepoScopes,
  getGitIdentity,
  getGitWorkingChanges,
  hasGitRemote,
  initGitRepo,
  mapRepoChangesToWorkspaceRoot,
  resolveGitRepoRoot,
  setGitIdentity,
  stageCommitAndPush,
  suggestCommitMessage,
  type GitWorkingChange,
} from './gitStatus';
import { createReviewedCopyStore, DEFAULT_MAX_BYTES, type ReviewedCopyStore } from './reviewedCopies';
import { createReviewSnipStore, MAX_SNIP_BYTES, type ReviewSnipStore } from './reviewSnips';
import {
  createUndoHistoryStore,
  type UndoHistorySnapshot,
  type UndoHistoryStore,
  type UndoHistoryWindow,
} from './undoHistoryStore';
import {
  createLocalHistoryStore,
  isLocalHistorySpecFile,
  isLocalSnapshotId,
  type LocalHistoryStore,
} from './localHistoryStore';
import { rebaselineAfterGitMove } from './gitSync';
import type { ReviewedScanResult, ScanFile } from './reviewedScan';
import { createReviewedScanCache } from './reviewedScanCache';
import {
  createTreeCache,
  createWorkspaceWatcherBatcher,
  isActiveFileWatchEvent,
  isSameRelPath,
  type WatchBatch,
  type WatchEventKind,
} from './workspaceWatcher';
import { migrateFlashDiffModeToSticky, migrateOutsideChangeHighlightsOff, SETTINGS_KEY } from './settingsMigration';
import {
  clearWorkspaceBookmarks,
  migrateWorkspaceBookmarks,
  readMergedSettings,
  saveSplitSettings,
} from './workspaceBookmarks';
import {
  areFileTreesEqual,
  clearPersistedWorkspaceIndex,
  loadPersistedWorkspaceIndex,
  savePersistedWorkspaceIndex,
  type PersistedRootSnapshot,
  type WorkspaceRootDescriptor,
} from './workspaceTreeIndex';
import { createRequestAborts, searchWorkspaceText } from './searchText';
import { readMarkdownFiles } from './readMarkdownFiles';
import { createSavedSpecs, type SavedSpecs } from './savedSpecs';
import { makeMover } from './linkRewrite';
import { followMovesInBookmarks } from './bookmarkMoves';
import {
  ALL_SKILL_RUNTIMES,
  decideSkillPrompt,
  getUserSkillDestinations,
  installBundledSkill,
  readSkillVersion,
  SKILL_RUNTIME_LABELS,
  type SkillInstallState,
  type SkillRuntime,
} from './diagramSkillInstaller';

/** Dependency, build and cache folders left out of the link scan (hidden "." folders are too, except .github). */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'bin', 'obj', '__pycache__', '.vscode-test', '.spec-review']);
/** The `git` program VS Code itself uses (its Git extension's setting), else `git` from PATH. */
async function resolveGitPath(): Promise<string> {
  try {
    const ext = vscode.extensions.getExtension<{ getAPI(v: 1): { git: { path: string } } }>('vscode.git');
    const api = ext ? (ext.isActive ? ext.exports : await ext.activate()).getAPI(1) : undefined;
    if (api?.git.path) return api.git.path;
  } catch {
    /* Git extension disabled or not ready: fall back to PATH */
  }
  return 'git';
}
const gitHistory = createGitHistory(resolveGitPath);
/** Git program for quick synchronous calls (file lists); set once VS Code's Git path is known. */
let syncGitPath = 'git';

/** Cached session-level check for whether this host supports VS Code's native chat input. */
let cachedCanSendToChatPromise: Promise<boolean> | null = null;

function getCanSendToChat(): Promise<boolean> {
  if (!cachedCanSendToChatPromise) {
    const pending = Promise.resolve()
      .then(() => vscode.commands.getCommands(true))
      .then((cmds) => isSupportedChatHost(vscode.env.appName, cmds))
      .catch(() => {
        if (cachedCanSendToChatPromise === pending) {
          cachedCanSendToChatPromise = null;
        }
        return false;
      });
    cachedCanSendToChatPromise = pending;
  }
  return cachedCanSendToChatPromise;
}

const TEXT_SPEC_EXTENSIONS = new Set(['.md', '.markdown', '.mmd', '.mermaid', '.html', '.txt', '.text', '.log', '.json', '.yaml', '.yml', '.xml', '.jsonl', '.ndjson', '.jsonc', '.toml', '.ini', '.feature', '.sql']);
const PREVIEWABLE_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.mmd',
  '.mermaid',
  '.html',
  '.txt',
  '.text',
  '.log',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.jsonl',
  '.ndjson',
  '.jsonc',
  '.toml',
  '.ini',
  '.feature',
  '.sql',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.bmp',
  '.ico',
  '.eml',
  '.msg',
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
  '.csv',
  '.tsv',
]);
/** File lists show every file, so every change is watched (skipped folders are filtered out). */
const WATCH_GLOB = '**/*';

/** Files the browser saved itself in the last second (shared by all panels and the sidebar). */
const recentlySaved = new Map<string, number>();
/** Markdown files modified outside Spec Browser (for example by AI chat) awaiting diff view on re-open. */
const externalMarkdownChanges = createExternalChangeTracker();
const savedKey = (resolvedPath: string) =>
  process.platform === 'win32' ? resolvedPath.toLowerCase() : resolvedPath;

function markRecentlySaved(resolvedPath: string) {
  recentlySaved.set(savedKey(resolvedPath), Date.now());
  externalMarkdownChanges.clear(normalizeFsKey(resolvedPath));
}

function wasRecentlySaved(resolvedPath: string): boolean {
  const key = savedKey(resolvedPath);
  const ts = recentlySaved.get(key);
  if (ts === undefined) return false;
  if (Date.now() - ts < 1000) return true;
  recentlySaved.delete(key);
  return false;
}

/**
 * Files and folders the browser itself moved, created or deleted (by absolute
 * path; anything inside a folder counts). Their watcher events are not
 * "outside changes", so they get no markers; the lists reload instead.
 */
const ownChanges = new Map<string, number>();
const OWN_CHANGE_MS = 3000;

function markOwnChange(absPath: string) {
  ownChanges.set(savedKey(path.resolve(absPath)), Date.now());
}

function wasOwnChange(fsPath: string): boolean {
  const key = savedKey(path.resolve(fsPath));
  const now = Date.now();
  for (const [p, ts] of ownChanges) {
    if (now - ts > OWN_CHANGE_MS) {
      ownChanges.delete(p);
      continue;
    }
    if (key === p || key.startsWith(p + path.sep)) return true;
  }
  return false;
}

let specFilesView: SpecFilesView | undefined;
let syncBreadcrumbs: (() => void) | undefined;
let settingsMigrationReady: Promise<unknown> = Promise.resolve();

function readSettings(context: vscode.ExtensionContext): Record<string, unknown> {
  return readMergedSettings(context.globalState, context.workspaceState, SETTINGS_KEY, DEFAULT_SETTINGS, {
    ideTheme: getIdeThemeKind(),
    ideContrast: getIdeContrastKind(),
  });
}

const DEFAULT_SETTINGS = {
  fontSize: 'medium',
  theme: 'auto',
  diffMode: 'sticky',
  outsideChangeHighlights: false,
};

interface ResolvedWorkspacePath {
  rootDir: string;
  resolved: string;
}

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function isPreviewableSpecFile(fileName: string): boolean {
  return PREVIEWABLE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

function getActiveEditorFileUri(): vscode.Uri | undefined {
  const textUri = vscode.window.activeTextEditor?.document.uri;
  if (textUri && textUri.scheme === 'file') return textUri;
  const input = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input as
    | { uri?: vscode.Uri }
    | undefined;
  if (input?.uri && input.uri.scheme === 'file') return input.uri;
  return undefined;
}

function workspaceRootPaths(fallbackRootDir: string): string[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.length ? folders.map((f) => f.uri.fsPath) : [fallbackRootDir];
}

/** Spec board reads: workspace files only, so a link that leads out of the workspace is left out. */
function readWorkspaceMarkdown(relPaths: unknown, fallbackRootDir: string) {
  const isInside = createInsideCheck(workspaceRootPaths(fallbackRootDir));
  return readMarkdownFiles(relPaths, (rel) => {
    const target = resolveWorkspacePath(rel, fallbackRootDir);
    return target && isInside(target.resolved) ? target.resolved : null;
  });
}

const approveLinkedWrite = createWriteApprovals();

/** A save through a link that leads out of the workspace is confirmed once per file per session. */
async function allowLinkedWrite(target: string, fallbackRootDir: string): Promise<boolean> {
  const real = outsideLinkTarget(target, workspaceRootPaths(fallbackRootDir));
  if (!real) return true;
  return approveLinkedWrite(normalizeFsKey(target), async () => {
    const choice = await vscode.window.showWarningMessage(
      `${path.basename(target)} is a link to a file outside the workspace. Save to that file?`,
      { modal: true, detail: real },
      'Save'
    );
    return choice === 'Save';
  });
}

const SAFE_PASTED_ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico',
]);

function sanitizePastedAssetFileName(rawName: string): string {
  const base = path.basename(rawName.replace(/\\/g, '/')).trim();
  if (!base || base === '.' || base === '..') return 'pasted.png';
  const dotIdx = base.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const rawExt = dotIdx > 0 ? base.slice(dotIdx).toLowerCase() : '';
  const stem = rawStem
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const ext = SAFE_PASTED_ASSET_EXTENSIONS.has(rawExt) ? rawExt : '.png';
  return `${stem || 'pasted'}${ext}`;
}

const workspaceTreeCache = createTreeCache<FileTreeNode[]>();
let extensionContextRef: vscode.ExtensionContext | undefined;
let workspaceIndexPath = '';
let savedSpecs: SavedSpecs | undefined;
let coldDiskCacheConsumed = false;
let fullTreeLoaded = false;
let fullTreePromise: Promise<FileTreeNode[]> | null = null;
let treeIndexGeneration = 0;

function invalidateWorkspaceTree(): void {
  treeIndexGeneration++;
  coldDiskCacheConsumed = true;
  fullTreeLoaded = false;
  fullTreePromise = null;
  workspaceTreeCache.invalidate();
  specFilesView?.setIndexing(false);
}

/** Without paths, a whole folder changed. */
function postFilesRewritten(paths?: string[]): void {
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'filesRewritten', paths });
  specFilesView?.filesRewritten(paths);
}

/** Reload and Refresh: scans the folders and reads the files again, for all tabs, whatever was kept. */
async function refreshFiles(): Promise<void> {
  void savedSpecs?.clear();
  invalidateWorkspaceTree();
  await ensureFullWorkspaceTree(primaryRoot());
  postFilesRewritten();
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
  specFilesView?.treeChanged();
}

function pushSyntaxColors() {
  if (specBrowserWebviews.size === 0) return;
  const css = currentSyntaxCss();
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'syntaxColors', css });
}

function getIdeThemeKind(): 'light' | 'dark' {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight
    ? 'light'
    : 'dark';
}

function getIdeContrastKind(): 'standard' | 'high' {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.HighContrast || kind === vscode.ColorThemeKind.HighContrastLight
    ? 'high'
    : 'standard';
}

/** VS Code's `files.exclude` for a folder: the file lists hide what its Explorer hides. */
/** One matcher per root folder, rebuilt when `files.exclude` changes (watcher events ask for it often). */
const excludeMatchers = new Map<string, (relPath: string) => boolean>();

interface LazyDirCacheEntry {
  at: number;
  matcher: LazyDirMatcher;
  /** Sorted ignored dirs signature from Git, or null when fallback matcher is active. */
  ignoredSig: string | null;
}

/** Per root folder: which folders are read only when opened, and when that was worked out. */
const lazyDirMatchers = new Map<string, LazyDirCacheEntry>();
const lazyDirInFlight = new Map<string, Promise<void>>();
let lazyDirGeneration = 0;
/** Tabs and the sidebar reload together: one Git call serves them all. */
const LAZY_DIRS_REUSE_MS = 2000;

function buildLazyMatcher(rootPath: string, ignoredDirs: Set<string> | null): LazyDirMatcher {
  const rootUri = vscode.Uri.file(rootPath);
  const searchExclude = vscode.workspace.getConfiguration('search', rootUri).get<Record<string, unknown>>('exclude');
  return makeLazyDirMatcher({
    rootPath,
    ignoredDirs,
    isSearchExcluded: makeExcludeMatcher(searchExclude, process.platform === 'win32'),
  });
}

function refreshLazyDirsAsync(rootPath: string, opts: { suppressReload?: boolean } = {}): Promise<void> {
  const existing = lazyDirInFlight.get(rootPath);
  if (existing) return existing;
  const gen = lazyDirGeneration;
  const promise = new Promise<void>((resolve) => {
    execFile(
      syncGitPath,
      [...GIT_IGNORED_DIRS_ARGS],
      {
        cwd: rootPath,
        encoding: 'utf8',
        timeout: 8000,
        maxBuffer: 20 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout) => {
        lazyDirInFlight.delete(rootPath);
        if (gen !== lazyDirGeneration) {
          resolve();
          return;
        }
        const ignoredDirs = !err && typeof stdout === 'string' ? parseIgnoredDirs(stdout) : null;
        const nextSig = ignoredDirs ? Array.from(ignoredDirs).sort().join('\0') : null;
        const prev = lazyDirMatchers.get(rootPath);
        const changed = !prev || prev.ignoredSig !== nextSig;
        const matcher = buildLazyMatcher(rootPath, ignoredDirs);
        lazyDirMatchers.set(rootPath, { at: Date.now(), matcher, ignoredSig: nextSig });
        if (!opts.suppressReload && changed && (prev?.ignoredSig !== null || Boolean(nextSig))) {
          invalidateWorkspaceTree();
          for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
          specFilesView?.treeChanged();
        }
        resolve();
      }
    );
  });
  lazyDirInFlight.set(rootPath, promise);
  return promise;
}

async function ensureLazyDirsLoadedAsync(rootPath: string): Promise<LazyDirMatcher> {
  const cached = lazyDirMatchers.get(rootPath);
  if (cached && cached.ignoredSig !== null && Date.now() - cached.at < LAZY_DIRS_REUSE_MS) {
    return cached.matcher;
  }
  await refreshLazyDirsAsync(rootPath, { suppressReload: true });
  return lazyDirMatchers.get(rootPath)?.matcher ?? buildLazyMatcher(rootPath, null);
}

/**
 * Folders under `rootPath` that the file lists read only when opened: those Git ignores plus
 * `search.exclude` (as VS Code's search skips them), or the fallback name list outside Git.
 * Never blocks the extension host: returns the cached matcher or fallback immediately while
 * refreshing from Git asynchronously, invalidating the tree cache if the ignored set changed.
 */
function lazyDirsFor(rootPath: string, fresh = false): LazyDirMatcher {
  const cached = lazyDirMatchers.get(rootPath);
  if (cached) {
    if (fresh && Date.now() - cached.at >= LAZY_DIRS_REUSE_MS) {
      void refreshLazyDirsAsync(rootPath);
    }
    return cached.matcher;
  }
  const fallback = buildLazyMatcher(rootPath, null);
  lazyDirMatchers.set(rootPath, { at: 0, matcher: fallback, ignoredSig: null });
  void refreshLazyDirsAsync(rootPath);
  return fallback;
}

function explorerExcludeFor(folderUri?: vscode.Uri): (relPath: string) => boolean {
  const key = folderUri?.toString() ?? '';
  let matcher = excludeMatchers.get(key);
  if (!matcher) {
    const patterns = vscode.workspace.getConfiguration('files', folderUri).get<Record<string, unknown>>('exclude');
    const excluded = makeExcludeMatcher(patterns, process.platform === 'win32');
    matcher = (relPath) => isTempWriteName(relPath) || excluded(relPath);
    excludeMatchers.set(key, matcher);
  }
  return matcher;
}

/**
 * Lists a folder and everything below it. Folders Git ignores (`lazyDirsFor`) are
 * listed but not read (`lazy`); with `depth` 1 only this folder's own entries are read and every
 * sub-folder is lazy (used to open a lazy folder one level at a time).
 */
async function walkSpecTree(
  dirPath: string,
  rootPath: string,
  prefix = '',
  isExcluded = explorerExcludeFor(vscode.Uri.file(rootPath)),
  depth = Infinity,
  lazy: LazyDirMatcher | null = depth > 1 ? lazyDirsFor(rootPath, true) : null,
  opts?: WalkSpecTreeOptions
): Promise<FileTreeNode[]> {
  return walkSpecTreeCore(dirPath, rootPath, prefix, isExcluded, depth, lazy, undefined, opts);
}

/** Every file in the workspace (absolute paths), searched for links on moves. */
async function listWorkspaceFiles(fallbackRootDir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(full);
      } else if (entry.isFile()) {
        out.push(full);
      }
    }
  };
  const folders = vscode.workspace.workspaceFolders;
  if (folders?.length) {
    for (const f of folders) await walk(f.uri.fsPath);
  } else {
    await walk(fallbackRootDir);
  }
  return out;
}

/** Like resolveWorkspacePath, but '' (and a bare folder name in a multi-root workspace) is a root folder. */
function resolveWorkspaceDirOrPath(relPath: string, fallbackRootDir: string): string | null {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!relPath) return folders.length > 1 ? null : (folders[0]?.uri.fsPath ?? fallbackRootDir);
  if (folders.length > 1) {
    const root = folderByPrefix(relPath);
    if (root) return root.uri.fsPath;
  }
  return resolveWorkspacePath(relPath, fallbackRootDir)?.resolved ?? null;
}

/** Workspace folders with the path prefix that names each one in a multi-root workspace. */
function prefixedFolders(): { folder: vscode.WorkspaceFolder; prefix: string }[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const prefixes = uniqueFolderPrefixes(folders.map((f) => f.name));
  return folders.map((folder, i) => ({ folder, prefix: prefixes[i] }));
}

function folderByPrefix(prefix: string): vscode.WorkspaceFolder | undefined {
  return prefixedFolders().find((f) => f.prefix === prefix)?.folder;
}

function getWorkspaceRootDescriptors(fallbackRootDir: string): WorkspaceRootDescriptor[] {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return [{ rootPath: fallbackRootDir, prefix: '' }];
  }
  if (folders.length === 1) {
    return [{ rootPath: folders[0].uri.fsPath, prefix: '' }];
  }
  return prefixedFolders().map((f) => ({ rootPath: f.folder.uri.fsPath, prefix: f.prefix }));
}

function getCurrentExpandedDirs(): Set<string> {
  const out = new Set<string>();
  const stored = extensionContextRef?.globalState.get<Record<string, unknown>>('baSpecBrowser.settings', {});
  const saved = stored && typeof stored === 'object' ? (stored.expandedDirs as unknown) : undefined;
  if (Array.isArray(saved)) {
    for (const d of saved) {
      if (typeof d === 'string' && d) out.add(d);
    }
  }
  if (activeDefaultViewerPath) {
    const slash = activeDefaultViewerPath.lastIndexOf('/');
    if (slash > 0) out.add(activeDefaultViewerPath.slice(0, slash));
  }
  return out;
}

async function buildWorkspaceTree(
  roots: readonly WorkspaceRootDescriptor[],
  opts: WalkSpecTreeOptions,
  useLoadedLazy = false
): Promise<FileTreeNode[]> {
  if (roots.length === 1) {
    const r = roots[0];
    const lazy = useLoadedLazy ? (lazyDirMatchers.get(r.rootPath)?.matcher ?? buildLazyMatcher(r.rootPath, null)) : lazyDirsFor(r.rootPath, false);
    return walkSpecTree(r.rootPath, r.rootPath, '', explorerExcludeFor(vscode.Uri.file(r.rootPath)), Infinity, lazy, opts);
  }
  const nodes: FileTreeNode[] = [];
  for (const r of roots) {
    const lazy = useLoadedLazy ? (lazyDirMatchers.get(r.rootPath)?.matcher ?? buildLazyMatcher(r.rootPath, null)) : lazyDirsFor(r.rootPath, false);
    const children = await walkSpecTree(r.rootPath, r.rootPath, r.prefix, explorerExcludeFor(vscode.Uri.file(r.rootPath)), Infinity, lazy, opts);
    nodes.push({ name: r.prefix, path: r.prefix, kind: 'dir', workspaceRoot: true, children });
  }
  return nodes;
}

function scheduleBackgroundWorkspaceIndex(fallbackRootDir: string, baselineTree?: FileTreeNode[]): Promise<FileTreeNode[]> {
  if (fullTreePromise) return fullTreePromise;
  const gen = treeIndexGeneration;
  specFilesView?.setIndexing(true);
  const promise = (async () => {
    const roots = getWorkspaceRootDescriptors(fallbackRootDir);
    await Promise.all(roots.map((r) => ensureLazyDirsLoadedAsync(r.rootPath)));
    if (gen !== treeIndexGeneration) return baselineTree ?? [];

    const expandedDirs = getCurrentExpandedDirs();
    const fullTree = await buildWorkspaceTree(
      roots,
      {
        expandedDirs,
        shallow: false,
        includeOsHidden: 'expanded',
        concurrency: 8,
        yieldEvery: 25,
      },
      true
    );
    if (gen !== treeIndexGeneration) return fullTree;

    fullTreeLoaded = true;
    if (workspaceIndexPath) {
      const persistedRoots: PersistedRootSnapshot[] = roots.map((r, i) => {
        const cachedLazy = lazyDirMatchers.get(r.rootPath);
        const ignoredDirs =
          cachedLazy && cachedLazy.ignoredSig !== null
            ? (cachedLazy.ignoredSig ? cachedLazy.ignoredSig.split('\0') : [])
            : null;
        const rootTree = roots.length === 1 ? fullTree : (fullTree[i]?.children ?? []);
        return { rootPath: r.rootPath, prefix: r.prefix, ignoredDirs, tree: rootTree };
      });
      void savePersistedWorkspaceIndex(workspaceIndexPath, { version: 1, roots: persistedRoots }).catch(() => undefined);
    }

    const changed = !baselineTree || !areFileTreesEqual(baselineTree, fullTree);
    if (changed) {
      workspaceTreeCache.set(fullTree);
      for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
      specFilesView?.treeChanged();
    }
    return fullTree;
  })().finally(() => {
    if (fullTreePromise === promise) fullTreePromise = null;
    if (gen === treeIndexGeneration) specFilesView?.setIndexing(false);
  });
  fullTreePromise = promise;
  return promise;
}

function listWorkspaceTree(fallbackRootDir: string): Promise<FileTreeNode[]> {
  return workspaceTreeCache.get(async () => {
    const gen = treeIndexGeneration;
    const roots = getWorkspaceRootDescriptors(fallbackRootDir);
    if (!coldDiskCacheConsumed && workspaceIndexPath) {
      coldDiskCacheConsumed = true;
      const persisted = await loadPersistedWorkspaceIndex(workspaceIndexPath, roots);
      if (gen !== treeIndexGeneration) return [];
      if (persisted) {
        for (const r of persisted.roots) {
          if (!lazyDirMatchers.has(r.rootPath)) {
            const ignored = r.ignoredDirs ? new Set(r.ignoredDirs) : null;
            const sig = ignored ? Array.from(ignored).sort().join('\0') : null;
            lazyDirMatchers.set(r.rootPath, {
              at: 0,
              matcher: buildLazyMatcher(r.rootPath, ignored),
              ignoredSig: sig,
            });
          }
        }
        const tree =
          roots.length === 1
            ? persisted.roots[0].tree
            : persisted.roots.map((r) => ({
                name: r.prefix,
                path: r.prefix,
                kind: 'dir' as const,
                workspaceRoot: true,
                children: r.tree,
              }));
        fullTreeLoaded = true;
        void scheduleBackgroundWorkspaceIndex(fallbackRootDir, tree);
        return tree;
      }
    }
    coldDiskCacheConsumed = true;

    const expandedDirs = getCurrentExpandedDirs();
    const shallowTree = await buildWorkspaceTree(roots, {
      expandedDirs,
      shallow: true,
      includeOsHidden: true,
      concurrency: 8,
      yieldEvery: 25,
    });
    if (gen === treeIndexGeneration) {
      fullTreeLoaded = false;
      void scheduleBackgroundWorkspaceIndex(fallbackRootDir, shallowTree);
    }
    return shallowTree;
  });
}

async function ensureFullWorkspaceTree(fallbackRootDir: string): Promise<FileTreeNode[]> {
  const tree = await listWorkspaceTree(fallbackRootDir);
  if (fullTreeLoaded) return tree;
  if (fullTreePromise) return await fullTreePromise;
  return await scheduleBackgroundWorkspaceIndex(fallbackRootDir, tree);
}

/** One level of a folder the lists show as lazy (its sub-folders are lazy too). */
async function listWorkspaceDir(relPath: string, fallbackRootDir: string): Promise<FileTreeNode[]> {
  const target = resolveWorkspacePath(relPath, fallbackRootDir);
  if (!target || !(await statAsync(target.resolved))?.isDirectory()) return [];
  const folders = vscode.workspace.workspaceFolders ?? [];
  const prefix = folders.length > 1 ? (normalizeSlashes(relPath).split('/')[0] ?? '') : '';
  return walkSpecTree(target.resolved, target.rootDir, prefix, explorerExcludeFor(vscode.Uri.file(target.rootDir)), 1);
}

function toWorkspaceRelPath(uri: vscode.Uri, fallbackRootDir: string): string {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    if (!isInsideRoot(uri.fsPath, fallbackRootDir)) return '';
    return normalizeSlashes(path.relative(fallbackRootDir, uri.fsPath));
  }
  if (folders.length === 1) {
    const rootDir = folders[0].uri.fsPath;
    if (!isInsideRoot(uri.fsPath, rootDir)) return '';
    return normalizeSlashes(path.relative(rootDir, uri.fsPath));
  }

  const owner = vscode.workspace.getWorkspaceFolder(uri)?.uri.toString();
  const prefixed = prefixedFolders();
  const matched =
    prefixed.find((f) => f.folder.uri.toString() === owner) ??
    prefixed.find((f) => isInsideRoot(uri.fsPath, f.folder.uri.fsPath));
  if (!matched) return '';
  const rel = normalizeSlashes(path.relative(matched.folder.uri.fsPath, uri.fsPath));
  return rel ? `${matched.prefix}/${rel}` : matched.prefix;
}

function resolveWorkspacePath(relPath: string, fallbackRootDir: string): ResolvedWorkspacePath | null {
  if (!relPath || path.isAbsolute(relPath)) return null;
  const folders = vscode.workspace.workspaceFolders;

  if (!folders || folders.length <= 1) {
    const rootDir = folders?.[0]?.uri.fsPath ?? fallbackRootDir;
    const resolved = path.resolve(rootDir, relPath);
    return isInsideRoot(resolved, rootDir) ? { rootDir, resolved } : null;
  }

  const normalized = normalizeSlashes(relPath);
  const slashIdx = normalized.indexOf('/');
  if (slashIdx <= 0) return null;

  const folderName = normalized.slice(0, slashIdx);
  const innerRel = normalized.slice(slashIdx + 1);
  if (!innerRel || path.isAbsolute(innerRel)) return null;

  const folder = folderByPrefix(folderName);
  if (!folder) return null;

  const rootDir = folder.uri.fsPath;
  const resolved = path.resolve(rootDir, innerRel);
  return isInsideRoot(resolved, rootDir) ? { rootDir, resolved } : null;
}

async function resolveReadablePath(
  relPath: string,
  docRelativePath: string | undefined,
  fallbackRootDir: string,
  currentRelPath: string
): Promise<ResolvedWorkspacePath | null> {
  if (!relPath || path.isAbsolute(relPath)) return null;

  if (docRelativePath) {
    const docTarget = resolveWorkspacePath(docRelativePath, fallbackRootDir);
    if (docTarget) {
      const docRelResolved = path.resolve(path.dirname(docTarget.resolved), relPath);
      if (isInsideRoot(docRelResolved, docTarget.rootDir) && (await statAsync(docRelResolved))) {
        return { rootDir: docTarget.rootDir, resolved: docRelResolved };
      }
      const rootRelResolved = path.resolve(docTarget.rootDir, relPath);
      if (isInsideRoot(rootRelResolved, docTarget.rootDir) && (await statAsync(rootRelResolved))) {
        return { rootDir: docTarget.rootDir, resolved: rootRelResolved };
      }
    }
    const direct = resolveWorkspacePath(relPath, fallbackRootDir);
    if (direct && (await statAsync(direct.resolved))) {
      return direct;
    }
    return null;
  }

  const direct = resolveWorkspacePath(relPath, fallbackRootDir);
  if (direct && (await statAsync(direct.resolved))) {
    return direct;
  }

  if (currentRelPath) {
    const docTarget = resolveWorkspacePath(currentRelPath, fallbackRootDir);
    if (docTarget) {
      const resolved = path.resolve(path.dirname(docTarget.resolved), relPath);
      if (isInsideRoot(resolved, docTarget.rootDir)) {
        return { rootDir: docTarget.rootDir, resolved };
      }
    }
  }

  return direct;
}

async function readHtmlDiagramsFromDisk(
  docAbsPath: string,
  rootDir: string,
  paths: string[]
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const docDir = path.dirname(docAbsPath);
  const entries = await Promise.all(
    paths.map(async (rel): Promise<[string, string] | null> => {
      const resolved = path.resolve(docDir, rel);
      if (!isInsideRoot(resolved, rootDir)) return null;
      const stat = await statAsync(resolved);
      if (!stat?.isFile()) return null;
      try {
        return [rel, await fs.promises.readFile(resolved, 'utf8')];
      } catch {
        return null;
      }
    })
  );
  for (const entry of entries) {
    if (entry) out[entry[0]] = entry[1];
  }
  return out;
}

/** A workspace-relative path the file lists hide (VS Code's `files.exclude`). */
function hasSkippedDirSegment(relPath: string): boolean {
  const rel = normalizeSlashes(relPath);
  const folders = vscode.workspace.workspaceFolders ?? [];
  let folderUri: vscode.Uri | undefined = folders[0]?.uri;
  let inner = rel;
  if (folders.length > 1) {
    const [name, ...rest] = rel.split('/');
    folderUri = folderByPrefix(name)?.uri;
    if (!rest.length) return false;
    inner = rest.join('/');
  }
  // Changes inside folders Git ignores (npm install, builds) never reach the lists.
  if (folderUri && lazyDirsFor(folderUri.fsPath).isInsideLazyDir(inner)) return true;
  return explorerExcludeFor(folderUri)(inner);
}

/**
 * Watcher events for folders (not files): the lists just reload. A deleted
 * path cannot be checked, so one without an extension counts as a folder.
 */
async function isFolderEventAsync(fsPath: string, kind: WatchEventKind): Promise<boolean> {
  if (kind === 'deleted') return !path.extname(fsPath);
  const stat = await statAsync(fsPath);
  return stat?.isDirectory() ?? false;
}

function normalizeFsKey(fsPath: string): string {
  const resolved = path.resolve(fsPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const openCustomEditorPanels = new Map<string, vscode.WebviewPanel>();
const pendingHeadingByPath = new Map<string, string>();
/** Every open spec browser webview, to keep their file lists in step. */
const specBrowserWebviews = new Set<vscode.Webview>();
/** Every live spec browser panel, used to pick a reusable tab safely. */
const aliveSpecPanels = new Set<vscode.WebviewPanel>();
const specTabRegistry = createSpecTabRegistry<vscode.WebviewPanel>();

/** Most recently used spec tabs that stay loaded while hidden; older ones unload and reload on return. */
const LOADED_TAB_LIMIT = 10;
/** Asks a tab's page whether it can unload now. VS Code cannot unload one tab itself, so the host blanks its page. */
const requestTabUnload = new Map<vscode.WebviewPanel, () => void>();
let tabUnloadTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleTabUnload(): void {
  clearTimeout(tabUnloadTimer);
  tabUnloadTimer = setTimeout(() => {
    for (const panel of specTabRegistry.getPanelsBeyondTopN(LOADED_TAB_LIMIT)) requestTabUnload.get(panel)?.();
  }, 1000);
}
const dirtySpecPanels = new Set<vscode.WebviewPanel>();
const externalTabRefs = new Map<string, vscode.Tab>();
let openTabsBroadcastTimer: ReturnType<typeof setTimeout> | undefined;
function broadcastOpenTabsChanged(): void {
  if (specBrowserWebviews.size === 0) return;
  if (openTabsBroadcastTimer) clearTimeout(openTabsBroadcastTimer);
  openTabsBroadcastTimer = setTimeout(() => {
    openTabsBroadcastTimer = undefined;
    for (const webview of specBrowserWebviews) {
      postToSpec(webview, { type: 'openTabsChanged' });
    }
  }, 80);
}
/** Most recently active/visible spec browser panel (for single-tab reuse). */
let lastActiveSpecPanel: vscode.WebviewPanel | undefined;
/** Fan-out subscribers for the single shared workspace FileSystemWatcher. */
const watchBatchListeners = new Set<(batch: WatchBatch) => void>();
/** Per spec browser page: holds state-carrying messages while the page is hidden or still loading. */
const specOutboxes = new WeakMap<object, WebviewOutbox>();

function getPanelViewColumn(panel: vscode.WebviewPanel): vscode.ViewColumn | undefined {
  try {
    return panel.viewColumn;
  } catch {
    return undefined;
  }
}

function isCustomEditorPanel(panel: vscode.WebviewPanel): boolean {
  for (const candidate of openCustomEditorPanels.values()) {
    if (candidate === panel) return true;
  }
  return false;
}

function getReusableSpecPanel(
  targetViewColumn: vscode.ViewColumn | undefined,
  excludePanel?: vscode.WebviewPanel
): vscode.WebviewPanel | undefined {
  return selectReusablePanel({
    standalonePanel,
    lastActivePanel: lastActiveSpecPanel,
    isCustomEditor: isCustomEditorPanel,
    isAlive: (panel) => aliveSpecPanels.has(panel),
    getViewColumn: getPanelViewColumn,
    targetViewColumn,
    excludePanel,
  });
}

function evictStalePanel(panel: vscode.WebviewPanel): void {
  aliveSpecPanels.delete(panel);
  dirtySpecPanels.delete(panel);
  specTabRegistry.unregister(panel);
  if (standalonePanel === panel) standalonePanel = undefined;
  if (boardPanel === panel) boardPanel = undefined;
  if (lastActiveSpecPanel === panel) lastActiveSpecPanel = undefined;
  for (const [k, v] of openCustomEditorPanels) {
    if (v === panel) openCustomEditorPanels.delete(k);
  }
  if (reviewOwner === panel) {
    reviewSessions.delete(panel);
    syncReviewOwner();
  }
}

/** Reveals a panel and returns false (evicting stale references) if it was already disposed. */
function tryRevealPanel(
  panel: vscode.WebviewPanel,
  viewColumn?: vscode.ViewColumn,
  preserveFocus?: boolean
): boolean {
  try {
    panel.reveal(viewColumn, preserveFocus);
    return true;
  } catch {
    evictStalePanel(panel);
    return false;
  }
}

function isReuseSingleTabEnabled(): boolean {
  return vscode.workspace.getConfiguration('baSpecBrowser').get<boolean>('reuseSingleTab', false);
}

/** Posts to a spec browser tab, holding or dropping the message while its page is not running. */
function postToSpec(target: vscode.Webview | vscode.WebviewPanel, message: unknown): void {
  let key: object | undefined;
  try {
    key = 'webview' in target ? target.webview : target;
  } catch {
    key = undefined; // closed panel: "Webview is disposed"
  }
  const outbox = key ? specOutboxes.get(key) : undefined;
  if (outbox) outbox.post(message);
  else safePostMessage(target, message);
}
/** Each open panel's "show this file at its new place" hook, for moves and renames. */
const moveFollowers = new Set<(moves: { from: string; to: string }[]) => void>();

/** Each spec's "last reviewed" copy (extension storage, outside the workspace); unset without a workspace. */
let reviewedCopies: ReviewedCopyStore | undefined;
let reviewSnipStore: ReviewSnipStore | undefined;
/** Disk-backed undo history per file (extension storage, outside the workspace); unset without a workspace. */
let undoHistoryStore: UndoHistoryStore | undefined;
let localHistoryStore: LocalHistoryStore | undefined;
/** Starts deferred background services (Git move watcher, skill install prompt) on first use or idle. */
let startWorkspaceServices: (() => void) | undefined;

/**
 * After a file operation: every file list reloads; tabs showing a moved file follow it. Tabs
 * re-read the reviewed copies of files whose links were updated (the store runs this after the moves).
 */
function afterFileOp(moves: { from: string; to: string }[], linksUpdated: string[] = []) {
  invalidateWorkspaceTree();
  if (moves.length || linksUpdated.length) reviewedScanCache.invalidate();
  const root = primaryRoot();
  for (const m of moves) {
    const fromRel = toWorkspaceRelPath(vscode.Uri.file(m.from), root);
    const toRel = toWorkspaceRelPath(vscode.Uri.file(m.to), root);
    if (fromRel && toRel) void reviewedCopies?.move(fromRel, toRel).catch(() => undefined);
  }
  for (const abs of linksUpdated) {
    const rel = toWorkspaceRelPath(vscode.Uri.file(abs), root);
    if (!rel) continue;
    for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reviewedCopyChanged', path: rel });
  }
  // Local history and undo history follow too. Each move is registered at once, so a tab that
  // reads the new path just after this waits for it.
  for (const m of moves) {
    for (const file of listFilesSync(m.to)) {
      const fromRel = toWorkspaceRelPath(vscode.Uri.file(path.join(m.from, path.relative(m.to, file))), root);
      const toRel = toWorkspaceRelPath(vscode.Uri.file(file), root);
      if (!fromRel || !toRel) continue;
      if (isLocalHistorySpecFile(fromRel)) void localHistoryStore?.move(fromRel, toRel).catch(() => undefined);
      void undoHistoryStore?.move(fromRel, toRel).catch(() => undefined);
    }
  }
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
  // File-browser operations refresh their own cached tree after the operation completes.
  // Avoid a second sidebar reload here; it made new files appear after a visible pause.
  if (moves.length) moveFollowers.forEach((follow) => follow(moves));
}

/** Where a moved file went (a file itself, or inside a moved folder), or null. */
function movedTo(absPath: string, moves: { from: string; to: string }[]): string | null {
  const key = normalizeFsKey(absPath);
  for (const m of moves) {
    const from = normalizeFsKey(m.from);
    if (key === from) return m.to;
    if (key.startsWith(from + path.sep)) return path.join(m.to, path.relative(m.from, absPath));
  }
  return null;
}

/**
 * Several spec browser panels can be in review mode at once; each keeps its
 * own state in `reviewSessions`. The "owner" is the review panel the user used
 * most recently (turned review on, or switched to). Only the owner's note
 * counts reach the sidebar, whole-file note requests go to it, and files
 * opened from the sidebar, links or Explorer load inside it instead of a new
 * tab. When the owner exits or closes, the previous review panel takes over.
 */
type ReviewSyncState = { active: boolean; counts: Record<string, number> };
const REVIEW_INACTIVE: ReviewSyncState = { active: false, counts: {} };
const reviewSessions = new Map<vscode.WebviewPanel, ReviewSyncState>();
/** Review panels, least to most recently used; the last one is the owner. */
const reviewUseOrder: vscode.WebviewPanel[] = [];
let reviewOwner: vscode.WebviewPanel | undefined;
let snipSessionCounter = 0;

function syncReviewOwner() {
  const next = reviewUseOrder[reviewUseOrder.length - 1];
  const changed = next !== reviewOwner;
  reviewOwner = next;
  return changed;
}

function pushOwnerState() {
  specFilesView?.reviewStateChanged(reviewOwner ? (reviewSessions.get(reviewOwner) ?? REVIEW_INACTIVE) : REVIEW_INACTIVE);
}

/** Makes a review-active panel the owner (no-op for panels not in review). */
function promoteReviewOwner(panel: vscode.WebviewPanel) {
  if (!reviewSessions.has(panel)) return;
  const i = reviewUseOrder.indexOf(panel);
  if (i >= 0) reviewUseOrder.splice(i, 1);
  reviewUseOrder.push(panel);
  if (syncReviewOwner()) pushOwnerState();
}

function setReviewSync(panel: vscode.WebviewPanel, state: unknown) {
  const s = state as Partial<ReviewSyncState> | undefined;
  if (s?.active) {
    const wasActive = reviewSessions.has(panel);
    reviewSessions.set(panel, { active: true, counts: s.counts && typeof s.counts === 'object' ? s.counts : {} });
    if (!wasActive) {
      reviewUseOrder.push(panel);
      syncReviewOwner();
    }
  } else {
    if (!reviewSessions.delete(panel)) return;
    const i = reviewUseOrder.indexOf(panel);
    if (i >= 0) reviewUseOrder.splice(i, 1);
    syncReviewOwner();
  }
  if (panel === reviewOwner || !s?.active) pushOwnerState();
}

function requestFileNote(
  relPath: string,
  anchor?: { top: number; left: number; bottom: number; right: number }
) {
  if (!reviewOwner || !relPath) return;
  reviewOwner.reveal(undefined, false);
  postToSpec(reviewOwner, { type: 'addFileNote', path: relPath, ...(anchor ? { anchor } : {}) });
}

/** Folders opened or closed in one file list: show the same in every other one. */
/** A reviewed copy was saved or forgotten in one tab: the other tabs refresh that file's changes. */
function broadcastReviewedCopyChanged(relPath: string, except: vscode.Webview | undefined) {
  for (const webview of specBrowserWebviews) {
    if (webview !== except) postToSpec(webview, { type: 'reviewedCopyChanged', path: relPath });
  }
}

function flattenMarkdownFiles(nodes: FileTreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.kind === 'dir') flattenMarkdownFiles(node.children ?? [], out);
    else if (node.path.toLowerCase().endsWith('.md')) out.push(node.path);
  }
  return out;
}

function flattenTreeFiles(nodes: FileTreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.kind === 'dir') flattenTreeFiles(node.children ?? [], out);
    else out.push(node.path);
  }
  return out;
}

/** Incremental cache for workspace reviewed-copy scans, updated per-file from the shared watcher. */
const reviewedScanCache = createReviewedScanCache();

const STAT_CONCURRENCY = 16;

function scanWorkspaceReviewedCopies(store: ReviewedCopyStore, fallbackRootDir: string): Promise<ReviewedScanResult> {
  return reviewedScanCache.getOrScan(store, async () => {
    const tree = await ensureFullWorkspaceTree(fallbackRootDir);
    const mdPaths = flattenMarkdownFiles(tree);
    const files: ScanFile[] = [];
    for (let i = 0; i < mdPaths.length; i += STAT_CONCURRENCY) {
      const batch = mdPaths.slice(i, i + STAT_CONCURRENCY);
      const resolved = await Promise.all(
        batch.map(async (rel) => {
          const target = resolveWorkspacePath(rel, fallbackRootDir);
          if (!target) return null;
          const stat = await statAsync(target.resolved);
          if (!stat?.isFile()) return null;
          return {
            key: rel,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            read: () => fs.promises.readFile(target.resolved, 'utf8'),
          } satisfies ScanFile;
        })
      );
      for (const item of resolved) {
        if (item) files.push(item);
      }
    }
    return files;
  });
}

async function updateReviewedScanPath(relPath: string, deleted: boolean, baselineIfMissing = true): Promise<void> {
  if (!reviewedCopies || !reviewedScanCache.has() || !relPath.toLowerCase().endsWith('.md')) return;
  const store = reviewedCopies;
  if (deleted) {
    await reviewedScanCache.updatePath(store, relPath, null, { baselineIfMissing });
    return;
  }
  const target = resolveWorkspacePath(relPath, primaryRoot());
  if (!target) {
    await reviewedScanCache.updatePath(store, relPath, null, { baselineIfMissing });
    return;
  }
  const stat = await statAsync(target.resolved);
  if (!stat?.isFile()) {
    await reviewedScanCache.updatePath(store, relPath, null, { baselineIfMissing });
    return;
  }
  await reviewedScanCache.updatePath(store, relPath, {
    key: relPath,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    read: () => fs.promises.readFile(target.resolved, 'utf8'),
  }, { baselineIfMissing });
}

function broadcastExpandedDirs(dirs: unknown, except?: vscode.Webview, excludeSidebar = false) {
  for (const webview of specBrowserWebviews) {
    if (webview !== except) postToSpec(webview, { type: 'expandedDirs', dirs });
  }
  if (!excludeSidebar) specFilesView?.expandedDirsChanged(dirs);
}

function broadcastSettingsChanged(settings: Record<string, unknown>, excludeWebview?: vscode.Webview) {
  for (const webview of specBrowserWebviews) {
    if (webview !== excludeWebview) postToSpec(webview, { type: 'settingsChanged', settings });
  }
  specFilesView?.settingsChanged();
}

async function saveExpandedDirs(context: vscode.ExtensionContext, dirs: string[], excludeSidebar = false) {
  const stored = context.globalState.get<Record<string, unknown>>('baSpecBrowser.settings', {});
  await context.globalState.update('baSpecBrowser.settings', { ...stored, expandedDirs: dirs });
  broadcastExpandedDirs(dirs, undefined, excludeSidebar);
}

async function saveUserSettings(
  context: vscode.ExtensionContext,
  nextSettings: Record<string, unknown>,
  excludeWebview?: vscode.Webview
) {
  await settingsMigrationReady;
  const before = JSON.stringify(readSettings(context).expandedDirs ?? []);
  await saveSplitSettings(context.globalState, context.workspaceState, SETTINGS_KEY, nextSettings);
  const dirs = nextSettings?.expandedDirs ?? [];
  if (JSON.stringify(dirs) !== before) broadcastExpandedDirs(dirs, excludeWebview);
  broadcastSettingsChanged(readSettings(context), excludeWebview);
  syncBreadcrumbs?.();
}

const ACCESS_HISTORY_KEY = 'baSpecBrowser.accessHistory';

export interface AccessHistoryEntry {
  id: string;
  path: string;
  headingSlug?: string | null;
  visitedAt: number;
  edited?: boolean;
}

function isAccessHistoryEntry(value: unknown): value is AccessHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string' || typeof entry.path !== 'string') return false;
  if (typeof entry.visitedAt !== 'number' || !Number.isFinite(entry.visitedAt)) return false;
  if (entry.headingSlug !== undefined && entry.headingSlug !== null && typeof entry.headingSlug !== 'string') {
    return false;
  }
  if (entry.edited !== undefined && typeof entry.edited !== 'boolean') return false;
  return true;
}

function readAccessHistory(context: vscode.ExtensionContext): AccessHistoryEntry[] {
  const stored = context.workspaceState.get<unknown>(ACCESS_HISTORY_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.filter(isAccessHistoryEntry);
}

function broadcastAccessHistoryChanged(entries: AccessHistoryEntry[], excludeWebview?: vscode.Webview) {
  for (const webview of specBrowserWebviews) {
    if (webview !== excludeWebview) postToSpec(webview, { type: 'accessHistoryChanged', entries });
  }
}

async function saveAccessHistory(
  context: vscode.ExtensionContext,
  entries: AccessHistoryEntry[],
  excludeWebview?: vscode.Webview
) {
  const valid = Array.isArray(entries) ? entries.filter(isAccessHistoryEntry) : [];
  await context.workspaceState.update(ACCESS_HISTORY_KEY, valid);
  broadcastAccessHistoryChanged(valid, excludeWebview);
}

function followMovesInAccessHistory(
  entries: AccessHistoryEntry[],
  mover: ReturnType<typeof makeMover>
): AccessHistoryEntry[] | null {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  let changed = false;
  const next = entries.map((entry) => {
    const normalized = normalizeSlashes(entry.path);
    const to = mover(normalized);
    if (!to || to === entry.path) return entry;
    changed = true;
    return { ...entry, path: to };
  });
  return changed ? next : null;
}

function openOrRevealPanel(
  context: vscode.ExtensionContext,
  targetUri?: vscode.Uri,
  opts?: { preserveFocus?: boolean; headingSlug?: string | null }
) {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const fallbackRoot = workspaceFolder
    ? workspaceFolder.uri.fsPath
    : targetUri
      ? path.dirname(targetUri.fsPath)
      : process.cwd();
  const initialRel =
    targetUri && isPreviewableSpecFile(targetUri.fsPath)
      ? toWorkspaceRelPath(targetUri, fallbackRoot)
      : '';

  if (targetUri && !reviewOwner) {
    const targetFsKey = normalizeFsKey(targetUri.fsPath);
    const alreadyOpen = specTabRegistry.findByFile(targetFsKey);
    if (alreadyOpen && aliveSpecPanels.has(alreadyOpen) && tryRevealPanel(alreadyOpen, undefined, Boolean(opts?.preserveFocus))) {
      if (opts?.headingSlug) {
        postToSpec(alreadyOpen, {
          type: 'switchFile',
          path: initialRel,
          headingSlug: opts.headingSlug,
        });
      }
      return;
    }
  }

  if (
    standalonePanel &&
    getPanelViewColumn(standalonePanel) === vscode.ViewColumn.One &&
    tryRevealPanel(standalonePanel, undefined, Boolean(opts?.preserveFocus))
  ) {
    if (initialRel) {
      standalonePanel.title = path.basename(initialRel);
      postToSpec(standalonePanel, {
        type: 'switchFile',
        path: initialRel,
        headingSlug: opts?.headingSlug ?? null,
      });
    }
    return;
  }

  if (targetUri && opts?.headingSlug) {
    pendingHeadingByPath.set(normalizeFsKey(targetUri.fsPath), opts.headingSlug);
  }

  startWorkspaceServices?.();

  const panel = vscode.window.createWebviewPanel(
    'baSpecBrowser.panel',
    initialRel ? path.basename(initialRel) : 'Ultimate Spec Explorer',
    { viewColumn: vscode.ViewColumn.One, preserveFocus: Boolean(opts?.preserveFocus) },
    { enableScripts: true, retainContextWhenHidden: true }
  );
  standalonePanel = panel;

  bindSpecBrowserWebview(context, panel, fallbackRoot, initialRel, true, () => {
    if (standalonePanel === panel) standalonePanel = undefined;
  });
}

/** A new tab with Home, or with the board of `boardScope`. */
function openNewHomePanel(context: vscode.ExtensionContext, boardScope?: string) {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const fallbackRoot = workspaceFolder ? workspaceFolder.uri.fsPath : process.cwd();
  startWorkspaceServices?.();
  const panel = vscode.window.createWebviewPanel(
    'baSpecBrowser.panel',
    'Ultimate Spec Explorer',
    { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
    { enableScripts: true, retainContextWhenHidden: true }
  );
  standalonePanel = panel;
  if (boardScope) {
    boardPanel = panel;
    shownBoards.set(panel, boardScope);
  }
  bindSpecBrowserWebview(context, panel, fallbackRoot, '', true, () => {
    if (standalonePanel === panel) standalonePanel = undefined;
  });
}

/** Opens a file in its own spec tab. If a spec tab already shows the file, goes to that tab. */
async function openUriInNewTab(context: vscode.ExtensionContext, targetUri: vscode.Uri): Promise<void> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(targetUri);
  const rootDir = workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(targetUri.fsPath);
  const rel = toWorkspaceRelPath(targetUri, rootDir) || path.basename(targetUri.fsPath);
  await openSpecFileInNewTab(context, { rootDir, resolved: targetUri.fsPath }, rel, null, { forceNewTab: true });
}

/** Opens a file in the reusable spec tab (when enabled) or in its own tab when `forceNewTab` is set. */
async function openSpecFileInNewTab(
  context: vscode.ExtensionContext,
  target: ResolvedWorkspacePath,
  fallbackRel: string,
  headingSlug: string | null,
  opts?: { forceNewTab?: boolean; preserveFocus?: boolean; inBoardTab?: boolean }
): Promise<void> {
  const ext = path.extname(target.resolved).toLowerCase();
  const targetUri = vscode.Uri.file(target.resolved);
  const targetRel =
    toWorkspaceRelPath(targetUri, target.rootDir) ||
    normalizeSlashes(path.relative(target.rootDir, target.resolved)) ||
    normalizeSlashes(fallbackRel);
  const fsKey = normalizeFsKey(target.resolved);
  const forceNewTab = Boolean(opts?.forceNewTab);
  const preserveFocus = Boolean(opts?.preserveFocus);

  // A review session is open: previewable files load inside it, others open as usual plus a notice there.
  const owner = reviewOwner;
  if (owner && tryRevealPanel(owner, undefined, preserveFocus)) {
    if (ext === '.md' || isPreviewableSpecFile(target.resolved)) {
      postToSpec(owner, { type: 'switchFile', path: targetRel, headingSlug });
    } else {
      await vscode.commands.executeCommand('vscode.open', targetUri, { preview: false, preserveFocus });
      postToSpec(owner, { type: 'reviewNotice', path: targetRel });
    }
    return;
  }

  const alreadyOpen = specTabRegistry.findByFile(fsKey);
  if (alreadyOpen && aliveSpecPanels.has(alreadyOpen) && tryRevealPanel(alreadyOpen, undefined, preserveFocus)) {
    if (headingSlug) {
      postToSpec(alreadyOpen, { type: 'switchFile', path: targetRel, headingSlug });
    }
    return;
  }

  // A story from the Specs sidebar takes the tab of the spec board, so Back returns to the board.
  if (opts?.inBoardTab && boardPanel && isPreviewableSpecFile(target.resolved) && tryRevealPanel(boardPanel, undefined, preserveFocus)) {
    postToSpec(boardPanel, { type: 'switchFile', path: targetRel, headingSlug });
    return;
  }

  if (!forceNewTab && isReuseSingleTabEnabled() && (ext === '.md' || isPreviewableSpecFile(target.resolved))) {
    const existing = getReusableSpecPanel(vscode.ViewColumn.One);
    if (existing && tryRevealPanel(existing, undefined, preserveFocus)) {
      try {
        existing.title = path.basename(target.resolved);
      } catch {
        // Ignore title update errors if panel is closing
      }
      postToSpec(existing, { type: 'switchFile', path: targetRel, headingSlug });
      return;
    }
    openOrRevealPanel(context, targetUri, { headingSlug, preserveFocus });
    return;
  }

  if (ext === '.md' || ext === '.mmd' || ext === '.mermaid') {
    if (headingSlug) {
      pendingHeadingByPath.set(fsKey, headingSlug);
    }
    const existingPanel = openCustomEditorPanels.get(fsKey);
    await vscode.commands.executeCommand(
      'vscode.openWith',
      targetUri,
      'baSpecBrowser.editor',
      { preview: false, preserveFocus }
    );
    if (existingPanel && aliveSpecPanels.has(existingPanel)) {
      const showingDifferentFile = specTabRegistry.getFile(existingPanel)?.fsKey !== fsKey;
      if (headingSlug || showingDifferentFile) {
        pendingHeadingByPath.delete(fsKey);
        postToSpec(existingPanel, {
          type: 'switchFile',
          path: targetRel,
          headingSlug,
        });
      }
    }
  } else if (isPreviewableSpecFile(target.resolved)) {
    if (headingSlug) {
      pendingHeadingByPath.set(fsKey, headingSlug);
    }
    const panel = vscode.window.createWebviewPanel(
      'baSpecBrowser.panel',
      path.basename(target.resolved),
      { viewColumn: vscode.ViewColumn.Active, preserveFocus },
      { enableScripts: true, retainContextWhenHidden: true }
    );
    bindSpecBrowserWebview(context, panel, target.rootDir, targetRel, true);
  } else {
    await vscode.commands.executeCommand('vscode.open', targetUri, {
      preview: false,
      preserveFocus,
    });
  }
}

function bindSpecBrowserWebview(
  context: vscode.ExtensionContext,
  webviewPanel: vscode.WebviewPanel,
  fallbackRootDir: string,
  initialRelPath: string,
  retainsContext: boolean,
  onDispose?: () => void,
  externalFilePath?: string,
  customEditorFsKey?: string
): void {
  startWorkspaceServices?.();
  let currentRelPath = initialRelPath;
  const resolvePanelPath = (rel: string): ResolvedWorkspacePath | null =>
    (externalFilePath ? resolveExternalFilePath(rel, externalFilePath) : null) ??
    resolveWorkspacePath(rel, fallbackRootDir);
  const resolvePanelReadablePath = async (
    rel: string,
    docRel: string | undefined
  ): Promise<ResolvedWorkspacePath | null> =>
    (externalFilePath ? resolveExternalAssetPath(rel, docRel ?? currentRelPath, externalFilePath) : null) ??
    resolveReadablePath(rel, docRel, fallbackRootDir, currentRelPath);
  // Cache webview before disposal: VS Code's panel.webview getter throws afterward.
  const panelWebview = webviewPanel.webview;
  const searches = createRequestAborts();
  /** Diagram files as last sent to this page, by path: a save must not overwrite a newer version. */
  const sentDiagrams = new Map<string, string>();
  const noteSentDiagram = (absPath: string, content: string) => {
    if (/\.(html?|mmd|mermaid)$/i.test(absPath)) sentDiagrams.set(normalizeFsKey(absPath), content);
  };
  const readDiagramsForPage = async (docAbsPath: string, rootDir: string, paths: string[]) => {
    const diagrams = await readHtmlDiagramsFromDisk(docAbsPath, rootDir, paths);
    for (const [rel, content] of Object.entries(diagrams)) {
      noteSentDiagram(path.resolve(path.dirname(docAbsPath), rel), content);
    }
    return diagrams;
  };
  let disposed = false;
  let readyFallback: ReturnType<typeof setTimeout> | undefined;
  let pendingInitialHeading: string | null = null;
  const retryQueue = createMessageRetryQueue((message) => sendReliable(message));
  const sendReliable = (message: unknown): void => {
    if (disposed) return;
    safePostMessage(webviewPanel, message, () => {
      if (!disposed) retryQueue.enqueue(message);
    });
  };
  // The page starts "not ready" and says so itself (`viewReady`). A tab that is not kept loaded while
  // hidden is not ready again whenever it is hidden, because VS Code reloads its page on return.
  const outbox = createWebviewOutbox(sendReliable);
  specOutboxes.set(panelWebview, outbox);
  // Each panel saves review snips in its own app-data session folder so sessions never clear each other's images.
  const snipSessionId = `s-${process.pid}-${++snipSessionCounter}`;
  const removeSnipFolder = () => {
    void reviewSnipStore?.removeSession(snipSessionId).catch(() => undefined);
  };
  let lastHtmlDiagramDoc = '';
  let lastHtmlDiagramPaths: string[] = [];
  let unsavedState: UnsavedState | null = null;
  const localResourceRoots = [vscode.Uri.joinPath(context.extensionUri, 'media')];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    localResourceRoots.push(folder.uri);
  }
  if (localResourceRoots.length === 1) {
    localResourceRoots.push(vscode.Uri.file(fallbackRootDir));
  }
  if (externalFilePath) {
    localResourceRoots.push(vscode.Uri.file(path.dirname(path.resolve(externalFilePath))));
  }

  // Required by Cursor & VS Code
  webviewPanel.webview.options = {
    enableScripts: true,
    localResourceRoots,
  };

  specBrowserWebviews.add(webviewPanel.webview);
  aliveSpecPanels.add(webviewPanel);
  const initialTarget = initialRelPath ? resolvePanelPath(initialRelPath) : null;
  const tabUndoKeys = new Map<string, string>();
  if (initialRelPath && initialTarget) {
    tabUndoKeys.set(initialRelPath, normalizeFsKey(initialTarget.resolved));
  }
  specTabRegistry.register(
    webviewPanel,
    initialTarget ? normalizeFsKey(initialTarget.resolved) : undefined,
    initialRelPath
  );
  if (webviewPanel.active || webviewPanel.visible) {
    lastActiveSpecPanel = webviewPanel;
  }
  const followMoves = (moves: { from: string; to: string }[]) => {
    // Closing the tab clears undo history under the file's current path.
    for (const [rel] of [...tabUndoKeys]) {
      const old = resolveWorkspacePath(rel, fallbackRootDir);
      const to = old ? movedTo(old.resolved, moves) : null;
      const toRel = to ? toWorkspaceRelPath(vscode.Uri.file(to), fallbackRootDir) : '';
      if (!to || !toRel) continue;
      tabUndoKeys.delete(rel);
      tabUndoKeys.set(toRel, normalizeFsKey(to));
    }
    const target = currentRelPath ? resolveWorkspacePath(currentRelPath, fallbackRootDir) : null;
    const dest = target ? movedTo(target.resolved, moves) : null;
    if (!dest) return;
    const rel = toWorkspaceRelPath(vscode.Uri.file(dest), fallbackRootDir);
    if (!rel) return;
    const movedFrom = currentRelPath;
    // A hidden tab loads the moved file when it comes back, even if the message below is held up.
    currentRelPath = rel;
    if (unsavedState) unsavedState = { ...unsavedState, path: rel };
    const movedTarget = resolveWorkspacePath(rel, fallbackRootDir);
    if (movedTarget) {
      specTabRegistry.setFile(webviewPanel, normalizeFsKey(movedTarget.resolved), rel);
    }
    postToSpec(webviewPanel, { type: 'switchFile', path: rel, opts: { movedFrom } });
  };
  moveFollowers.add(followMoves);

  const onWatchBatch = (batch: WatchBatch) => {
    if (disposed || !outbox.isReady()) return;
    if (batch.events.length > 0) {
      postToSpec(webviewPanel, {
        type: 'fileActivityBatch',
        events: batch.events,
        changedDirs: batch.changedDirs,
      });
    }
    void (async () => {
      const winCase = process.platform === 'win32';
      for (const ev of batch.events) {
        if (disposed || !outbox.isReady()) return;
        if (ev.kind !== 'changed' && ev.kind !== 'created') continue;
        const changedRel = ev.path;
        const target = resolveWorkspacePath(changedRel, fallbackRootDir);
        if (!target) continue;
        const ext = path.extname(target.resolved).toLowerCase();
        try {
          if (isActiveFileWatchEvent(ev, currentRelPath, winCase)) {
            if (!TEXT_SPEC_EXTENSIONS.has(ext)) {
              postToSpec(webviewPanel, {
                type: 'externalChange',
                path: currentRelPath,
                content: '',
              });
              continue;
            }
            const content = await fs.promises.readFile(target.resolved, 'utf8');
            let htmlDiagrams: Record<string, string> | undefined;
            if (ext === '.md' && isSameRelPath(lastHtmlDiagramDoc, currentRelPath, winCase) && lastHtmlDiagramPaths.length > 0) {
              const docTarget = resolveWorkspacePath(currentRelPath, fallbackRootDir);
              if (docTarget) {
                htmlDiagrams = await readDiagramsForPage(
                  docTarget.resolved,
                  docTarget.rootDir,
                  lastHtmlDiagramPaths
                );
              }
            }
            if (disposed || !outbox.isReady()) return;
            postToSpec(webviewPanel, {
              type: 'externalChange',
              path: currentRelPath,
              content,
              ...(htmlDiagrams ? { htmlDiagrams } : {}),
            });
            continue;
          }

          if (ext === '.html' && currentRelPath && isSameRelPath(lastHtmlDiagramDoc, currentRelPath, winCase) && lastHtmlDiagramPaths.length > 0) {
            const docTarget = resolveWorkspacePath(currentRelPath, fallbackRootDir);
            if (docTarget && (await statAsync(docTarget.resolved))) {
              const docDir = path.dirname(docTarget.resolved);
              const changedAbs = path.resolve(target.resolved);
              const matchesActiveDiagram = lastHtmlDiagramPaths.some((diagRel) => {
                const candidate = path.resolve(docDir, diagRel);
                return process.platform === 'win32'
                  ? candidate.toLowerCase() === changedAbs.toLowerCase()
                  : candidate === changedAbs;
              });
              if (matchesActiveDiagram) {
                const [content, htmlDiagrams] = await Promise.all([
                  fs.promises.readFile(docTarget.resolved, 'utf8'),
                  readDiagramsForPage(
                    docTarget.resolved,
                    docTarget.rootDir,
                    lastHtmlDiagramPaths
                  ),
                ]);
                if (disposed || !outbox.isReady()) return;
                postToSpec(webviewPanel, {
                  type: 'externalChange',
                  path: currentRelPath,
                  content,
                  htmlDiagrams,
                });
                continue;
              }
            }
          }
        } catch {
          // Ignore transient read errors during external writes
        }
      }
    })();
  };
  watchBatchListeners.add(onWatchBatch);

  const themeSub = vscode.window.onDidChangeActiveColorTheme(() => {
    postToSpec(webviewPanel, {
      type: 'themeChanged',
      theme: getIdeThemeKind(),
    });
  });

  const msgSub = webviewPanel.webview.onDidReceiveMessage(async (msg) => {
    const id = msg.id;
    const reply = (ok: boolean, data?: unknown, error?: string) => {
      sendReliable({ type: 'response', id, ok, data, error });
    };

    try {
      switch (msg.type) {
        case 'getBootstrap': {
          // If the page requests bootstrap again after previously becoming ready (e.g. after moving windows),
          // hold state messages until the reloaded page sends `viewReady`.
          if (outbox.isReady()) outbox.setNotReady();
          const canSendToChatPending = getCanSendToChat();
          await settingsMigrationReady;
          const settings = readSettings(context);
          const workspaceRoot = fallbackRootDir;
          const accessHistory = readAccessHistory(context);
          const theme = getIdeThemeKind();
          let activePath = currentRelPath;
          const shownBoard = activePath ? undefined : shownBoards.get(webviewPanel);
          if (!activePath && !shownBoard) {
            const activeDoc = vscode.window.activeTextEditor?.document;
            if (activeDoc && activeDoc.fileName.toLowerCase().endsWith('.md')) {
              const rel = toWorkspaceRelPath(activeDoc.uri, fallbackRootDir);
              if (rel && resolveWorkspacePath(rel, fallbackRootDir)) {
                currentRelPath = rel;
                activePath = rel;
              }
            }
          }
          const target = activePath ? resolvePanelPath(activePath) : null;
          const fsKey = target ? normalizeFsKey(target.resolved) : '';
          if (fsKey && pendingHeadingByPath.has(fsKey)) {
            pendingInitialHeading = pendingHeadingByPath.get(fsKey) ?? null;
            pendingHeadingByPath.delete(fsKey);
          }
          const initialHeading = pendingInitialHeading;
          if (activePath && fsKey) {
            webviewPanel.title = path.basename(activePath);
            specFilesView?.setActiveFile(activePath);
            specTabRegistry.setFile(webviewPanel, fsKey, activePath);
          }
          let initialFileText: string | undefined;
          let initialReviewedCopy: unknown;
          if (target) {
            const ext = path.extname(target.resolved).toLowerCase();
            const isTextSpec =
              ext === '.md' ||
              ext === '.mmd' ||
              ext === '.mermaid' ||
              ext === '.html' ||
              ext === '.htm' ||
              ext === '.svg' ||
              ext === '.txt';
            if (isTextSpec) {
              const [textRes, reviewedRes] = await Promise.all([
                fs.promises.readFile(target.resolved, 'utf8').catch(() => undefined),
                settings.outsideChangeHighlights === true && ext === '.md' && reviewedCopies && activePath
                  ? Promise.resolve(reviewedCopies.get(activePath)).catch(() => undefined)
                  : Promise.resolve(undefined),
              ]);
              initialFileText = textRes;
              initialReviewedCopy = reviewedRes;
            }
          }
          const canSendToChat = await canSendToChatPending;
          reply(true, {
            settings,
            workspaceRoot,
            workspaceName: workspaceName({
              // An unsaved workspace has a made-up name.
              workspaceFile: vscode.workspace.workspaceFile?.scheme === 'untitled' ? undefined : vscode.workspace.workspaceFile?.path,
              folders: workspaceRootPaths(fallbackRootDir),
              home: os.homedir(),
              exists: fs.existsSync,
            }),
            accessHistory,
            theme,
            activePath: shownBoard ? BOARD_VIEW_PATH : activePath,
            initialHeading: shownBoard ?? initialHeading,
            initialFileText,
            initialReviewedCopy,
            backBoard: backBoards.get(webviewPanel),
            canSendToChat,
          });
          break;
        }
        case 'getActivePath': {
          if (currentRelPath) {
            reply(true, currentRelPath);
            break;
          }
          const activeDoc = vscode.window.activeTextEditor?.document;
          if (activeDoc && activeDoc.fileName.toLowerCase().endsWith('.md')) {
            const rel = toWorkspaceRelPath(activeDoc.uri, fallbackRootDir);
            const activeTarget = rel ? resolveWorkspacePath(rel, fallbackRootDir) : null;
            if (rel && activeTarget) {
              currentRelPath = rel;
              webviewPanel.title = path.basename(rel);
              specTabRegistry.setFile(webviewPanel, normalizeFsKey(activeTarget.resolved), rel);
              reply(true, rel);
              break;
            }
          }
          reply(true, '');
          break;
        }
        case 'listTree':
          reply(true, await listWorkspaceTree(fallbackRootDir));
          break;
        case 'listDir':
          reply(true, await listWorkspaceDir(String(msg.relativePath ?? ''), fallbackRootDir));
          break;
        case 'readFile': {
          const rel = String(msg.relativePath ?? msg.path ?? currentRelPath);
          const target = resolvePanelPath(rel);
          if (!target || !(await statAsync(target.resolved))?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          const text = await fs.promises.readFile(target.resolved, 'utf8');
          noteSentDiagram(target.resolved, text);
          reply(true, text);
          break;
        }
        case 'readMarkdownFiles':
          reply(true, await readWorkspaceMarkdown(msg.relativePaths, fallbackRootDir));
          break;
        case 'refreshFiles':
          await refreshFiles();
          reply(true);
          break;
        case 'loadSpecs':
          reply(true, await savedSpecs?.load(msg.setup, msg.relativePaths));
          break;
        case 'saveSpecs':
          reply(true);
          await savedSpecs?.save(msg.setup, msg.files, msg.found);
          break;
        case 'readTextFile': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          if (!target || !(await statAsync(target.resolved))?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          const text = await fs.promises.readFile(target.resolved, 'utf8');
          noteSentDiagram(target.resolved, text);
          reply(true, text);
          break;
        }
        case 'readBinary': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          if (!target || !(await statAsync(target.resolved))?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          reply(true, (await fs.promises.readFile(target.resolved)).toString('base64'));
          break;
        }
        case 'getAssetUrl': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          if (!target || !(await statAsync(target.resolved))?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          reply(true, webviewPanel.webview.asWebviewUri(vscode.Uri.file(target.resolved)).toString());
          break;
        }
        case 'getFileInfo': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          const stat = target ? await statAsync(target.resolved) : undefined;
          if (!stat?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          reply(true, {
            name: path.basename(target!.resolved),
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
          break;
        }
        case 'openExternal': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          const stat = target ? await statAsync(target.resolved) : undefined;
          if (!target || !stat?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          const ext = path.extname(target.resolved).toLowerCase();
          if (!SAFE_EXTERNAL_EXTENSIONS.has(ext)) {
            reply(
              false,
              undefined,
              `Blocked opening "${path.basename(target.resolved)}" externally: unsupported or unsafe file type (${ext || 'no extension'})`
            );
            break;
          }
          await vscode.env.openExternal(vscode.Uri.file(target.resolved));
          reply(true);
          break;
        }
        case 'openExternalUrl': {
          const rawUrl = msg.url;
          if (typeof rawUrl !== 'string') {
            reply(false, undefined, 'Blocked external URL with disallowed scheme');
            break;
          }
          const trimmed = rawUrl.trim();
          if (/^file:/i.test(trimmed)) {
            const resolved = resolveSafeLocalFileUrl(trimmed);
            if (!resolved.ok) {
              void vscode.window.showWarningMessage(resolved.error);
              reply(false, undefined, resolved.error);
              break;
            }
            const stat = await statAsync(resolved.fsPath);
            if (!stat?.isFile()) {
              const errMsg = `File not found: ${resolved.fsPath}`;
              void vscode.window.showWarningMessage(errMsg);
              reply(false, undefined, errMsg);
              break;
            }
            if (!isReallyInside(resolved.fsPath, workspaceRootPaths(fallbackRootDir))) {
              const choice = await vscode.window.showWarningMessage(
                `Open ${path.basename(resolved.fsPath)}? It is outside the workspace.`,
                { modal: true, detail: resolved.fsPath },
                'Open'
              );
              if (choice !== 'Open') {
                reply(true);
                break;
              }
            }
            const opened = await vscode.env.openExternal(vscode.Uri.file(resolved.fsPath));
            if (!opened) {
              const errMsg = `Could not open file: ${resolved.fsPath}`;
              void vscode.window.showWarningMessage(errMsg);
              reply(false, undefined, errMsg);
              break;
            }
            reply(true);
            break;
          }
          if (!/^(https?:|mailto:)/i.test(trimmed)) {
            reply(false, undefined, 'Blocked external URL with disallowed scheme');
            break;
          }
          await vscode.env.openExternal(vscode.Uri.parse(trimmed));
          reply(true);
          break;
        }
        case 'saveFile': {
          const rel = String(msg.relativePath ?? msg.path ?? currentRelPath);
          const target = resolvePanelPath(rel);
          if (!target || isProtectedConfigPath(target.resolved, target.rootDir)) {
            reply(false, undefined, `Blocked save to protected or outside-workspace path: ${rel}`);
            break;
          }
          if (!(await allowLinkedWrite(target.resolved, target.rootDir))) {
            reply(false, undefined, `Not saved: ${rel}`);
            break;
          }
          markRecentlySaved(target.resolved);
          const content = String(msg.content ?? '');
          await safeWriteFile(target.resolved, content);
          void localHistoryStore?.record(rel, content, 'save').catch(() => undefined);
          reply(true);
          break;
        }
        case 'openFile': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const boardScope = typeof msg.boardScope === 'string' ? msg.boardScope.slice(0, 2000) : '';
          shownBoards.delete(webviewPanel);
          if (!rel) {
            if (boardScope) {
              shownBoards.set(webviewPanel, boardScope);
              boardPanel = webviewPanel;
            } else if (boardPanel === webviewPanel) {
              boardPanel = undefined;
            }
            currentRelPath = '';
            unsavedState = null;
            if (dirtySpecPanels.delete(webviewPanel)) broadcastOpenTabsChanged();
            pendingInitialHeading = null;
            lastHtmlDiagramDoc = '';
            lastHtmlDiagramPaths = [];
            webviewPanel.title = 'Ultimate Spec Explorer';
            specTabRegistry.clearFile(webviewPanel);
            reply(true);
            break;
          }
          const target = resolvePanelPath(rel);
          if (!target) {
            reply(false, undefined, 'Path outside workspace');
            break;
          }
          const nextRel = normalizeSlashes(rel);
          const nextFsKey = normalizeFsKey(target.resolved);
          if (customEditorFsKey && !externalFilePath && nextFsKey !== customEditorFsKey && reviewOwner !== webviewPanel) {
            const viewColumn = getPanelViewColumn(webviewPanel) ?? vscode.ViewColumn.Active;
            const panel = vscode.window.createWebviewPanel(
              'baSpecBrowser.panel',
              path.basename(nextRel),
              { viewColumn, preserveFocus: false },
              { enableScripts: true, retainContextWhenHidden: true }
            );
            // The new page asks for the heading when it loads.
            if (typeof msg.headingSlug === 'string' && msg.headingSlug) {
              pendingHeadingByPath.set(nextFsKey, msg.headingSlug);
            }
            if (boardScope) backBoards.set(panel, boardScope);
            if (boardPanel === webviewPanel) boardPanel = panel;
            bindSpecBrowserWebview(context, panel, fallbackRootDir, nextRel, true);
            reply(true);
            setTimeout(() => {
              try {
                webviewPanel.dispose();
              } catch {
                // Ignore disposal errors if the tab was already closed.
              }
            }, 0);
            break;
          }
          if (nextRel !== currentRelPath) {
            unsavedState = null;
            if (dirtySpecPanels.delete(webviewPanel)) broadcastOpenTabsChanged();
          }
          currentRelPath = nextRel;
          pendingInitialHeading = null;
          lastHtmlDiagramDoc = '';
          lastHtmlDiagramPaths = [];
          webviewPanel.title = path.basename(currentRelPath);
          specFilesView?.setActiveFile(currentRelPath);
          specTabRegistry.setFile(webviewPanel, nextFsKey, currentRelPath);
          reply(true);
          break;
        }
        case 'openInNewTab': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const headingSlug = msg.headingSlug ? String(msg.headingSlug) : null;
          if (rel === BOARD_VIEW_PATH) {
            openNewHomePanel(context, (headingSlug ?? ':all').slice(0, 2000));
            reply(true);
            break;
          }
          const target = await resolvePanelReadablePath(rel, docRel);
          if (!target || !(await statAsync(target.resolved))) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          await openSpecFileInNewTab(context, target, rel, headingSlug, { forceNewTab: true });
          reply(true);
          break;
        }
        case 'consumeInitialHeading': {
          const rel = String(msg.relativePath ?? currentRelPath ?? '');
          const target = rel
            ? await resolvePanelReadablePath(rel, undefined)
            : null;
          const fsKey = target ? normalizeFsKey(target.resolved) : '';
          const slug = fsKey ? (pendingHeadingByPath.get(fsKey) ?? null) : null;
          if (fsKey) pendingHeadingByPath.delete(fsKey);
          reply(true, slug);
          break;
        }
        case 'openSourceFile': {
          const rel = String(msg.relativePath ?? msg.path ?? '');
          const docRel = msg.docRelativePath ? String(msg.docRelativePath) : undefined;
          const target = await resolvePanelReadablePath(rel, docRel);
          if (!target || !(await statAsync(target.resolved))) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          const sourceUri = vscode.Uri.file(target.resolved);
          // HTML: always the text editor, even when the spec browser is the user's default for .html.
          if (path.extname(target.resolved).toLowerCase() === '.html') {
            await vscode.commands.executeCommand('vscode.openWith', sourceUri, 'default');
          } else {
            await vscode.commands.executeCommand('vscode.open', sourceUri);
          }
          reply(true);
          break;
        }
        case 'readHtmlDiagrams': {
          const docRel = String(msg.docRelativePath ?? currentRelPath);
          const docTarget = resolvePanelPath(docRel);
          if (!docTarget) {
            reply(true, {});
            break;
          }
          const paths: string[] = Array.isArray(msg.paths) ? msg.paths.map(String) : [];
          lastHtmlDiagramDoc = normalizeSlashes(docRel);
          lastHtmlDiagramPaths = paths;
          reply(true, await readDiagramsForPage(docTarget.resolved, docTarget.rootDir, paths));
          break;
        }
        case 'saveHtmlDiagram': {
          const docRel = String(msg.docRelativePath ?? currentRelPath);
          const docTarget = resolvePanelPath(docRel);
          const rel = String(msg.relativePath ?? '');
          if (!docTarget || !rel) {
            vscode.window.showErrorMessage(`Blocked save outside workspace: ${rel}`);
            reply(false, undefined, 'Blocked save outside workspace');
            break;
          }
          const docDir = path.dirname(docTarget.resolved);
          const resolved = path.resolve(docDir, rel);
          if (!isInsideRoot(resolved, docTarget.rootDir) || isProtectedConfigPath(resolved, docTarget.rootDir)) {
            vscode.window.showErrorMessage(`Blocked save to protected or outside-workspace path: ${rel}`);
            reply(false, undefined, 'Blocked save to protected or outside-workspace path');
            break;
          }
          const html = String(msg.html ?? '');
          const problem = diagramSaveProblem(
            resolved,
            sentDiagrams.get(normalizeFsKey(resolved)),
            await fs.promises.readFile(resolved, 'utf8').catch(() => null),
            html
          );
          if (problem) {
            vscode.window.showErrorMessage(problem);
            reply(false, undefined, problem);
            break;
          }
          if (!(await allowLinkedWrite(resolved, docTarget.rootDir))) {
            reply(false, undefined, `Not saved: ${rel}`);
            break;
          }
          markRecentlySaved(resolved);
          await safeWriteFile(resolved, html);
          noteSentDiagram(resolved, html);
          vscode.window.showInformationMessage(`Saved HTML diagram: ${rel}`);
          safePostMessage(webviewPanel, { type: 'diagramSaved', relativePath: rel });
          reply(true);
          break;
        }
        case 'exportHtmlFile': {
          const suggested = String(msg.suggestedFileName ?? 'spec-review.html').replace(/[\\/]+/g, '');
          const html = String(msg.html ?? '');
          const baseFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
          const defaultUri = baseFolder
            ? vscode.Uri.file(path.join(baseFolder, suggested || 'spec-review.html'))
            : undefined;
          const uri = await vscode.window.showSaveDialog({
            defaultUri,
            saveLabel: 'Export HTML',
            filters: { 'HTML files': ['html', 'htm'] },
          });
          if (!uri) {
            reply(true, false);
            break;
          }
          await vscode.workspace.fs.writeFile(uri, Buffer.from(html, 'utf8'));
          vscode.window.showInformationMessage(`Exported HTML: ${path.basename(uri.fsPath)}`);
          reply(true, true);
          break;
        }
        case 'pickHtmlFile': {
          const uris = await vscode.window.showOpenDialog({
            canSelectMany: false,
            openLabel: 'Import HTML Comments',
            filters: { 'HTML files': ['html', 'htm'] },
          });
          const uri = uris?.[0];
          if (!uri) {
            reply(true, null);
            break;
          }
          const bytes = await vscode.workspace.fs.readFile(uri);
          const content = Buffer.from(bytes).toString('utf8');
          reply(true, { name: path.basename(uri.fsPath), content });
          break;
        }
        case 'copyToClipboard': {
          await vscode.env.clipboard.writeText(String(msg.text ?? ''));
          if (msg.label) {
            vscode.window.showInformationMessage(`Copied quote @${msg.label}`);
          }
          reply(true);
          break;
        }
        case 'saveExportedFile': {
          const rawName = String(msg.filename ?? 'diagram').trim();
          const safeName = path.basename(rawName.replace(/[\\/]+/g, '_')) || 'diagram';
          const dataUrl = String(msg.dataUrl ?? '');
          const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
          if (!match || dataUrl.length > 24 * 1024 * 1024) {
            reply(false, undefined, 'Invalid export payload');
            break;
          }
          const ext = path.extname(safeName).replace(/^\./, '').toLowerCase();
          const filters: Record<string, string[]> | undefined = ext
            ? { [`${ext.toUpperCase()} Files`]: [ext], 'All Files': ['*'] }
            : undefined;
          const defaultUri = vscode.Uri.file(path.join(fallbackRootDir, safeName));
          const targetUri = await vscode.window.showSaveDialog({ defaultUri, filters });
          if (!targetUri) {
            reply(true, false);
            break;
          }
          const bytes = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
          await vscode.workspace.fs.writeFile(targetUri, bytes);
          vscode.window.showInformationMessage(`Exported ${path.basename(targetUri.fsPath)}`);
          reply(true, true);
          break;
        }
        case 'sendToChat': {
          const filePaths = Array.isArray(msg.filePaths)
            ? msg.filePaths.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
            : undefined;
          const outcome = await sendToChat(
            {
              appName: vscode.env.appName,
              getCommands: () => vscode.commands.getCommands(true),
              executeCommand: (cmd, ...args) => vscode.commands.executeCommand(cmd, ...args),
              writeClipboard: (text) => vscode.env.clipboard.writeText(text),
              resolveFileUri: (filePath) => {
                const snipPath = reviewSnipStore?.resolveSnipPath(filePath);
                if (snipPath) return vscode.Uri.file(snipPath);
                const resolvedTarget = resolveWorkspacePath(filePath, fallbackRootDir);
                return resolvedTarget ? vscode.Uri.file(resolvedTarget.resolved) : null;
              },
            },
            {
              text: String(msg.text ?? ''),
              filePaths,
              preserveFocus: msg.preserveFocus !== false,
            }
          );
          reply(true, outcome);
          break;
        }
        case 'saveReviewSnip': {
          const name = String(msg.fileName ?? '');
          if (!reviewSnipStore) {
            reply(false, undefined, 'Snip storage unavailable');
            break;
          }
          const b64 = typeof msg.pngBase64 === 'string' ? msg.pngBase64 : '';
          const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
          const estimated = Math.floor((b64.length * 3) / 4) - padding;
          if (estimated > MAX_SNIP_BYTES) {
            reply(false, undefined, 'Snip image exceeds the 10 MB size limit');
            break;
          }
          try {
            const savedPath = await reviewSnipStore.save(snipSessionId, name, Buffer.from(b64, 'base64'));
            reply(true, savedPath);
          } catch (err) {
            reply(false, undefined, err instanceof Error ? err.message : 'Invalid snip name');
          }
          break;
        }
        case 'savePastedAsset': {
          const docRel = String(msg.docRelativePath ?? currentRelPath);
          const docTarget = resolvePanelPath(docRel);
          if (!docTarget) {
            reply(false, undefined, 'Blocked save outside workspace');
            break;
          }
          const safeName = sanitizePastedAssetFileName(String(msg.fileName ?? ''));
          const b64 = typeof msg.base64 === 'string' ? msg.base64 : '';
          const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
          const estimated = Math.floor((b64.length * 3) / 4) - padding;
          if (estimated > MAX_IMPORT_BYTES) {
            reply(false, undefined, `Pasted image "${safeName}" exceeds the 50 MB size limit`);
            break;
          }
          const bytes = Buffer.from(b64, 'base64');
          if (bytes.byteLength > MAX_IMPORT_BYTES) {
            reply(false, undefined, `Pasted image "${safeName}" exceeds the 50 MB size limit`);
            break;
          }
          const docDir = path.dirname(docTarget.resolved);
          const assetsDir = path.resolve(docDir, 'assets');
          if (!isInsideRoot(assetsDir, docTarget.rootDir) || isProtectedConfigPath(assetsDir, docTarget.rootDir)) {
            reply(false, undefined, 'Blocked save to protected or outside-workspace path');
            break;
          }
          await fs.promises.mkdir(assetsDir, { recursive: true });
          const dotIdx = safeName.lastIndexOf('.');
          const stem = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
          const ext = dotIdx > 0 ? safeName.slice(dotIdx) : '';
          let finalName = safeName;
          let targetPath = path.resolve(assetsDir, finalName);
          for (let i = 2; await statAsync(targetPath); i++) {
            finalName = `${stem}-${i}${ext}`;
            targetPath = path.resolve(assetsDir, finalName);
          }
          if (!isInsideRoot(targetPath, docTarget.rootDir) || isProtectedConfigPath(targetPath, docTarget.rootDir)) {
            reply(false, undefined, 'Blocked save to protected or outside-workspace path');
            break;
          }
          markRecentlySaved(targetPath);
          await fs.promises.writeFile(targetPath, bytes);
          reply(true, `assets/${finalName}`);
          break;
        }
        case 'clearReviewSnips': {
          removeSnipFolder();
          reply(true);
          break;
        }
        case 'viewReady':
          clearTimeout(readyFallback);
          pendingInitialHeading = null;
          outbox.setReady();
          if (!webviewPanel.visible) safePostMessage(webviewPanel, { type: 'tabVisibility', visible: false });
          scheduleTabUnload();
          // Asked for after the page subscribed but before it was ready: the outbox does not hold it.
          if (pendingOpenBoard !== null) {
            postToSpec(webviewPanel, { type: 'openBoard', scope: pendingOpenBoard });
            pendingOpenBoard = null;
          }
          break;
        case 'unloadReady':
          // The user may have come back to the tab while the page was answering.
          if (disposed || unloaded || webviewPanel.visible || dirtySpecPanels.has(webviewPanel)) break;
          unloaded = true;
          outbox.setNotReady();
          webviewPanel.webview.html = UNLOADED_TAB_HTML;
          break;
        case 'reviewStateChanged': {
          setReviewSync(webviewPanel, msg.state);
          reply(true);
          break;
        }
        case 'dirtyStateChanged': {
          const dirty = msg.dirty === true;
          const relPath = typeof msg.path === 'string' ? normalizeSlashes(msg.path) : '';
          // A page leaving a file reports it clean; that says nothing about the file now shown.
          if (!dirty && relPath && currentRelPath && relPath !== normalizeSlashes(currentRelPath)) break;
          if (dirty && relPath) {
            if (currentRelPath && relPath !== normalizeSlashes(currentRelPath)) {
              break;
            }
            unsavedState = {
              path: relPath,
              content: typeof msg.content === 'string' ? msg.content : null,
              baseText: typeof msg.baseText === 'string' ? msg.baseText : null,
            };
            dirtySpecPanels.add(webviewPanel);
            // Take an active preview tab out of preview mode so single-clicking another file does not close it.
            if (!disposed && webviewPanel.active && vscode.window.tabGroups.activeTabGroup?.activeTab?.isPreview) {
              void Promise.resolve(vscode.commands.executeCommand('workbench.action.keepEditor')).catch(() => undefined);
            }
          } else {
            unsavedState = null;
            dirtySpecPanels.delete(webviewPanel);
          }
          broadcastOpenTabsChanged();
          break;
        }
        case 'getOpenTabs': {
          // Most recently used Spec Browser panels first.
          const panels = specTabRegistry.getAllPanels().slice().reverse();
          const tabs = panels
            .filter((panel) => aliveSpecPanels.has(panel))
            .map((panel) => {
              const id = specTabRegistry.getId(panel) ?? '';
              const entry = specTabRegistry.getFile(panel);
              const relPath = entry?.relPath ? normalizeSlashes(entry.relPath) : '';
              return {
                id,
                path: relPath,
                title: relPath ? path.posix.basename(relPath) : 'Home',
                active: panel === webviewPanel,
                dirty: dirtySpecPanels.has(panel),
              };
            })
            .filter((tab) => tab.id.length > 0);
          externalTabRefs.clear();
          const groups = vscode.window.tabGroups.all;
          for (let gIdx = 0; gIdx < groups.length; gIdx++) {
            const group = groups[gIdx];
            for (let tIdx = 0; tIdx < group.tabs.length; tIdx++) {
              const tab = group.tabs[tIdx];
              const input = tab.input;
              if (
                input instanceof vscode.TabInputCustom &&
                (input.viewType === 'baSpecBrowser.editor' || input.viewType === 'baSpecBrowser.htmlEditor')
              ) {
                continue;
              }
              // Only tabs that switchToTab can focus are listed (no terminals or other webviews).
              if (!isFocusableTabInput(input)) continue;
              const id = `vscode-tab:${gIdx}:${tIdx}`;
              externalTabRefs.set(id, tab);
              const uri =
                input instanceof vscode.TabInputText ||
                input instanceof vscode.TabInputCustom ||
                input instanceof vscode.TabInputNotebook
                  ? input.uri
                  : input instanceof vscode.TabInputTextDiff || input instanceof vscode.TabInputNotebookDiff
                    ? input.modified
                    : undefined;
              const relPath = uri
                ? toWorkspaceRelPath(uri, fallbackRootDir) || normalizeSlashes(uri.fsPath)
                : '';
              tabs.push({
                id,
                path: relPath,
                title: tab.label || (relPath ? path.posix.basename(relPath) : 'Tab'),
                active: Boolean(tab.isActive && group.isActive),
                dirty: Boolean(tab.isDirty),
              });
            }
          }
          reply(true, tabs);
          break;
        }
        case 'switchToTab': {
          const tabId = typeof msg.tabId === 'string' ? msg.tabId : '';
          const target = specTabRegistry.findById(tabId);
          if (target && aliveSpecPanels.has(target)) {
            target.reveal(getPanelViewColumn(target), false);
            reply(true);
            break;
          }
          const extTab = externalTabRefs.get(tabId);
          if (extTab && vscode.window.tabGroups.all.some((g) => g.tabs.includes(extTab))) {
            const input = extTab.input;
            const viewColumn = extTab.group.viewColumn;
            if (input instanceof vscode.TabInputText) {
              await vscode.window.showTextDocument(input.uri, { viewColumn, preview: false, preserveFocus: false });
            } else if (input instanceof vscode.TabInputCustom) {
              await vscode.commands.executeCommand('vscode.openWith', input.uri, input.viewType, {
                viewColumn,
                preview: false,
                preserveFocus: false,
              });
            } else if (input instanceof vscode.TabInputTextDiff) {
              await vscode.commands.executeCommand('vscode.diff', input.original, input.modified, extTab.label, {
                viewColumn,
                preview: false,
                preserveFocus: false,
              });
            } else if (input instanceof vscode.TabInputNotebook) {
              await vscode.commands.executeCommand('vscode.openWith', input.uri, input.notebookType, {
                viewColumn,
                preview: false,
                preserveFocus: false,
              });
            } else if (input && typeof input === 'object' && 'uri' in input) {
              await vscode.commands.executeCommand('vscode.open', (input as { uri: vscode.Uri }).uri, {
                viewColumn,
                preview: false,
                preserveFocus: false,
              });
            }
          }
          reply(true);
          break;
        }
        case 'closeTab': {
          const tabId = typeof msg.tabId === 'string' ? msg.tabId : '';
          const target = specTabRegistry.findById(tabId);
          if (target && aliveSpecPanels.has(target)) {
            target.dispose();
            reply(true);
            break;
          }
          const extTab = externalTabRefs.get(tabId);
          if (extTab && vscode.window.tabGroups.all.some((g) => g.tabs.includes(extTab))) {
            await vscode.window.tabGroups.close(extTab);
          }
          reply(true);
          break;
        }
        case 'openMergeEditor': {
          const rel = String(msg.relativePath ?? currentRelPath);
          const target = resolvePanelPath(rel);
          if (target && (await statAsync(target.resolved))) {
            await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(target.resolved), 'default');
          }
          reply(true);
          break;
        }
        case 'openNativeDiff': {
          const rel = String(msg.relativePath ?? currentRelPath);
          await openNativeDiffForPath(rel, fallbackRootDir);
          reply(true);
          break;
        }
        case 'gitGetStatus':
          reply(true, await readWorkspaceGitStatus(fallbackRootDir));
          break;
        case 'gitGetSetupState':
          reply(true, await getGitSetupStateWorkspace(fallbackRootDir));
          break;
        case 'gitInitFolders':
          reply(
            true,
            await initGitFoldersWorkspace(
              fallbackRootDir,
              Array.isArray(msg.paths) ? msg.paths.map(String) : [],
              typeof msg.dontAskAgain === 'boolean' ? msg.dontAskAgain : undefined
            )
          );
          break;
        case 'gitSetSetupDontAsk':
          await extensionContextRef?.globalState.update('baSpecBrowser.gitSetupDontAsk', Boolean(msg.value));
          reply(true);
          break;
        case 'gitSuggestCommitMessage':
          reply(
            true,
            await suggestCommitMessageWorkspace(
              fallbackRootDir,
              typeof msg.repoRoot === 'string' ? msg.repoRoot : undefined
            )
          );
          break;
        case 'gitCommitAndPush':
          reply(
            true,
            await commitAndPushWorkspace(
              fallbackRootDir,
              msg as { generateMessage?: boolean; message?: string; repoRoot?: string }
            )
          );
          break;
        case 'gitDiscardChanges':
          reply(
            true,
            await discardChangesWorkspace(
              fallbackRootDir,
              typeof msg.path === 'string' ? msg.path : undefined,
              typeof msg.repoRoot === 'string' ? msg.repoRoot : undefined
            )
          );
          break;
        case 'getFileMtimes':
          reply(true, await collectFileMtimes(fallbackRootDir));
          break;
        case 'getSettings':
          await settingsMigrationReady;
          reply(true, readSettings(context));
          break;
        case 'saveSettings': {
          const next =
            msg.settings && typeof msg.settings === 'object'
              ? (msg.settings as Record<string, unknown>)
              : {};
          await saveUserSettings(context, next, webviewPanel.webview);
          reply(true);
          break;
        }
        case 'getAccessHistory':
          reply(true, readAccessHistory(context));
          break;
        case 'saveAccessHistory': {
          const next = Array.isArray(msg.entries) ? msg.entries : [];
          await saveAccessHistory(context, next, webviewPanel.webview);
          reply(true);
          break;
        }
        case 'getWorkspaceRoot':
          // Same root as the sidebar, so bookmarks resolve alike in both.
          reply(true, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? fallbackRootDir);
          break;
        case 'searchText': {
          const signal = searches.start(id);
          try {
            const query = String(msg.query ?? '');
            const limit = Number(msg.limit) || 50;
            const tree = await ensureFullWorkspaceTree(fallbackRootDir);
            const files: string[] = [];
            for (const rel of flattenTreeFiles(tree)) {
              const target = resolvePanelPath(rel);
              if (target) files.push(target.resolved);
            }
            const hits = await searchWorkspaceText(fallbackRootDir, files, query, {
              limit,
              scope: msg.scope,
              withinPath: msg.withinPath,
              signal,
            });
            // A cancelled search did not finish: never report it as "no matches".
            if (signal.aborted) reply(false, undefined, 'Search cancelled');
            else reply(true, hits);
          } finally {
            searches.done(id);
          }
          break;
        }
        case 'cancelSearch':
          searches.cancel(msg.requestId);
          break;
        case 'takePendingSearchFolder':
          reply(true, pendingSearchFolder);
          pendingSearchFolder = null;
          break;
        case 'takePendingOpenBoard':
          reply(true, pendingOpenBoard);
          pendingOpenBoard = null;
          break;
        case 'revealFolder': {
          const relPath = String(msg.relativePath ?? '');
          try {
            await vscode.commands.executeCommand('baSpecBrowser.files.focus');
          } catch {
            /* sidebar view command unavailable */
          }
          specFilesView?.revealFolder(relPath);
          reply(true);
          break;
        }
        case 'getTheme':
          reply(true, getIdeThemeKind());
          break;
        case 'addWorkspaceFolder': {
          const selected = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: 'Add Folder to Workspace' });
          if (selected?.[0]) vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri: selected[0] });
          reply(true);
          break;
        }
        case 'removeWorkspaceFolder': {
          const dirPath = typeof msg.dirPath === 'string' && msg.dirPath ? msg.dirPath : undefined;
          await removeWorkspaceFolderByName(dirPath);
          reply(true);
          break;
        }
        case 'getReviewedCopy':
        case 'saveReviewedCopy': {
          const rel = String(msg.relativePath ?? '');
          if (!reviewedCopies || !rel || !resolvePanelPath(rel)) {
            reply(true, null);
            break;
          }
          if (msg.type === 'getReviewedCopy') {
            reply(true, await reviewedCopies.get(rel));
          } else {
            if (typeof msg.text !== 'string' || msg.text.length > DEFAULT_MAX_BYTES) {
              reply(true, null);
              break;
            }
            await reviewedCopies.set(rel, msg.text);
            void updateReviewedScanPath(rel, false, false);
            broadcastReviewedCopyChanged(rel, webviewPanel.webview);
            reply(true, null);
          }
          break;
        }
        case 'deleteReviewedCopy': {
          const rel = String(msg.relativePath ?? '');
          if (reviewedCopies && rel && resolvePanelPath(rel)) {
            await reviewedCopies.delete(rel);
            void undoHistoryStore?.delete(rel).catch(() => undefined);
            void updateReviewedScanPath(rel, false, false);
            broadcastReviewedCopyChanged(rel, webviewPanel.webview);
          }
          reply(true, null);
          break;
        }
        case 'scanReviewedCopies':
          reply(
            true,
            reviewedCopies
              ? await scanWorkspaceReviewedCopies(reviewedCopies, fallbackRootDir)
              : { changed: [], deleted: [], untracked: 0 }
          );
          break;
        case 'gitGetLog':
        case 'gitGetSelectionLog':
        case 'gitGetFileAtCommit':
        case 'gitGetCommentOrigin': {
          const rel = String(msg.relativePath ?? '');
          const target = resolvePanelPath(rel);
          if (!target || !(await statAsync(target.resolved))?.isFile()) {
            reply(false, undefined, `File not found: ${rel}`);
            break;
          }
          if (msg.type === 'gitGetLog') {
            const skip = Number(msg.skip) || 0;
            const logRes = await gitHistory.getLog(target.resolved, skip, Number(msg.limit) || undefined);
            if (logRes.status === 'ok' && skip === 0) {
              if (!logRes.changedSinceHead && logRes.commits.length > 0) {
                void localHistoryStore?.clear(rel).catch(() => undefined);
                reply(true, { ...logRes, localSnapshots: [] });
              } else {
                const localSnapshots = localHistoryStore ? await localHistoryStore.list(rel) : [];
                reply(true, { ...logRes, localSnapshots });
              }
            } else {
              reply(true, logRes);
            }
          } else if (msg.type === 'gitGetSelectionLog') {
            reply(
              true,
              await gitHistory.getSelectionLog(
                target.resolved,
                Number(msg.startLine),
                Number(msg.endLine),
                Number(msg.skip) || 0,
                Number(msg.limit) || undefined
              )
            );
          } else if (msg.type === 'gitGetFileAtCommit') {
            const hashStr = String(msg.hash ?? '');
            if (isLocalSnapshotId(hashStr)) {
              const content = await localHistoryStore?.getContent(rel, hashStr);
              if (content === null || content === undefined) {
                reply(false, undefined, 'Local snapshot not found.');
              } else {
                reply(true, content);
              }
              break;
            }
            if (!isValidHash(msg.hash)) {
              reply(false, undefined, 'Not a valid commit id.');
              break;
            }
            reply(true, await gitHistory.getFileAtCommit(target.resolved, msg.hash));
          } else {
            reply(true, await gitHistory.getOrigin(target.resolved, String(msg.commentId ?? '')));
          }
          break;
        }
        case 'loadUndoHistory': {
          const rel = String(msg.relativePath ?? '');
          if (!undoHistoryStore || !rel || !resolveWorkspacePath(rel, fallbackRootDir)) {
            reply(true, null);
            break;
          }
          reply(true, await undoHistoryStore.load(rel));
          break;
        }
        case 'saveUndoHistory': {
          if (disposed) {
            reply(true);
            break;
          }
          const rel = String(msg.relativePath ?? '');
          const snap = msg.snapshot as Partial<UndoHistorySnapshot> | undefined;
          const target = rel ? resolveWorkspacePath(rel, fallbackRootDir) : null;
          if (
            undoHistoryStore &&
            rel &&
            target &&
            snap &&
            Array.isArray(snap.entries) &&
            typeof snap.index === 'number'
          ) {
            tabUndoKeys.set(rel, normalizeFsKey(target.resolved));
            await undoHistoryStore.save(rel, {
              entries: snap.entries.map(String),
              index: snap.index,
            });
          }
          reply(true);
          break;
        }
        case 'loadUndoWindow': {
          const rel = String(msg.relativePath ?? '');
          if (!undoHistoryStore || !rel || !resolveWorkspacePath(rel, fallbackRootDir)) {
            reply(true, null);
            break;
          }
          const rawOpts =
            msg.opts && typeof msg.opts === 'object' ? (msg.opts as Record<string, unknown>) : {};
          reply(
            true,
            await undoHistoryStore.loadWindow(rel, {
              targetIndex: typeof rawOpts.targetIndex === 'number' ? rawOpts.targetIndex : undefined,
              expectedCurrentText:
                typeof rawOpts.expectedCurrentText === 'string'
                  ? rawOpts.expectedCurrentText
                  : undefined,
              windowSize: typeof rawOpts.windowSize === 'number' ? rawOpts.windowSize : undefined,
            })
          );
          break;
        }
        case 'saveUndoWindow': {
          if (disposed) {
            reply(true);
            break;
          }
          const rel = String(msg.relativePath ?? '');
          const win = msg.window as Partial<UndoHistoryWindow> | undefined;
          const target = rel ? resolveWorkspacePath(rel, fallbackRootDir) : null;
          if (
            undoHistoryStore &&
            rel &&
            target &&
            win &&
            Array.isArray(win.entries) &&
            typeof win.startIndex === 'number' &&
            typeof win.index === 'number' &&
            typeof win.total === 'number'
          ) {
            tabUndoKeys.set(rel, normalizeFsKey(target.resolved));
            const res = await undoHistoryStore.saveWindow(rel, {
              entries: win.entries.map(String),
              startIndex: win.startIndex,
              index: win.index,
              total: win.total,
            });
            reply(true, res);
            break;
          }
          reply(true);
          break;
        }
        case 'clearAllLocalData': {
          await clearAllLocalData(context);
          reply(true);
          break;
        }
        case 'fileOp': {
          const op = msg.op as FileOp;
          const confirm: ConfirmFn =
            op?.op === 'delete'
              ? confirmInVsCodeModal
              : (req) => confirmInWebview(webviewPanel.webview, req);
          reply(true, await runFileOp(op, confirm));
          break;
        }
        case 'confirmDialogResult':
          settleConfirm(msg.dialogId, msg.choice, webviewPanel.webview);
          break;
        default:
          reply(false, undefined, `Unknown message type: ${msg.type}`);
      }
    } catch (err) {
      reply(false, undefined, err instanceof Error ? err.message : String(err));
    }
  });

  webviewPanel.webview.html = getWebviewHtml(webviewPanel.webview, context.extensionUri);

  let unloaded = false;
  requestTabUnload.set(webviewPanel, () => {
    if (disposed || unloaded || webviewPanel.visible || !outbox.isReady()) return;
    safePostMessage(webviewPanel, { type: 'unloadRequest' });
  });

  // Switching between spec browser tabs moves the sidebar's highlight too.
  // A hidden or closed tab is no longer "shown": a sidebar click then opens it again.
  const viewStateSub = webviewPanel.onDidChangeViewState((e) => {
    // A closed panel's `active` / `visible` throw "Webview is disposed".
    if (disposed) return;
    if (!retainsContext) {
      if (!e.webviewPanel.visible) {
        clearTimeout(readyFallback);
        outbox.setNotReady();
      } else if (!outbox.isReady()) {
        // Safety net: if the page was not reloaded after all, it never says `viewReady`; do not hold messages forever.
        clearTimeout(readyFallback);
        readyFallback = setTimeout(() => outbox.setReady(), 5000);
      }
    }
    // Retried only when shown: a late "hidden" must not reach a tab the user is looking at.
    if (e.webviewPanel.visible) postToSpec(webviewPanel, { type: 'tabVisibility', visible: true });
    else if (outbox.isReady()) safePostMessage(webviewPanel, { type: 'tabVisibility', visible: false });
    if (unloaded && e.webviewPanel.visible) {
      unloaded = false;
      webviewPanel.webview.html = getWebviewHtml(webviewPanel.webview, context.extensionUri);
    }
    if (e.webviewPanel.active || e.webviewPanel.visible) {
      retryQueue.flush();
      lastActiveSpecPanel = webviewPanel;
      specTabRegistry.touch(webviewPanel);
      if (gitStatusDirtyWhileHidden) {
        gitStatusDirtyWhileHidden = false;
        scheduleGitStatusBroadcast(primaryRoot());
      }
      for (const stalePanel of specTabRegistry.getPanelsBeyondTopN(2)) {
        safePostMessage(stalePanel, { type: 'trimMemory' });
      }
      scheduleTabUnload();
    }
    if (e.webviewPanel.active) promoteReviewOwner(webviewPanel);
    if (!currentRelPath) return;
    if (e.webviewPanel.active) specFilesView?.setActiveFile(currentRelPath);
    else specFilesView?.setActiveShown(currentRelPath, e.webviewPanel.visible);
  });

  webviewPanel.onDidDispose(() => {
    disposed = true;
    const pendingUnsaved = unsavedState;
    unsavedState = null;
    searches.abortAll();
    clearTimeout(readyFallback);
    retryQueue.clear();
    specOutboxes.delete(panelWebview);
    specBrowserWebviews.delete(panelWebview);
    aliveSpecPanels.delete(webviewPanel);
    const disposedEntry = specTabRegistry.getFile(webviewPanel);
    dirtySpecPanels.delete(webviewPanel);
    specTabRegistry.unregister(webviewPanel);
    requestTabUnload.delete(webviewPanel);
    if (disposedEntry?.relPath && disposedEntry.fsKey) {
      tabUndoKeys.set(disposedEntry.relPath, disposedEntry.fsKey);
    }
    if (undoHistoryStore) {
      for (const [rel, fsKey] of tabUndoKeys) {
        if (!specTabRegistry.findByFile(fsKey)) {
          void undoHistoryStore.delete(rel).catch(() => undefined);
        }
      }
    }
    if (lastActiveSpecPanel === webviewPanel) lastActiveSpecPanel = undefined;
    if (boardPanel === webviewPanel) boardPanel = undefined;
    watchBatchListeners.delete(onWatchBatch);
    cancelConfirms(panelWebview);
    if (currentRelPath) specFilesView?.clearActiveFile(currentRelPath);
    moveFollowers.delete(followMoves);
    setReviewSync(webviewPanel, REVIEW_INACTIVE);
    removeSnipFolder();
    viewStateSub.dispose();
    themeSub.dispose();
    msgSub.dispose();
    onDispose?.();
    if (pendingUnsaved) {
      void promptUnsavedOnDispose(pendingUnsaved, fallbackRootDir, externalFilePath);
    }
  });
}

interface UnsavedState {
  path: string;
  content: string | null;
  /** The disk version `content` was edited from. */
  baseText: string | null;
}

/** The tab is already gone, so text the user did not save or discard opens as an unsaved editor. */
async function openUnsavedText(fileName: string, content: string): Promise<void> {
  const language = path.extname(fileName).toLowerCase() === '.md' ? 'markdown' : undefined;
  const doc = await vscode.workspace.openTextDocument({ content, ...(language ? { language } : {}) });
  await vscode.window.showTextDocument(doc, { preview: false });
  void vscode.window.showInformationMessage(`Your unsaved version of ${fileName} is open in a new editor.`);
}

async function promptUnsavedOnDispose(
  unsaved: UnsavedState,
  fallbackRootDir: string,
  externalFilePath?: string
): Promise<void> {
  const fileName = path.basename(unsaved.path) || unsaved.path;
  if (unsaved.content !== null) {
    const choice = await vscode.window.showWarningMessage(
      `Do you want to save the changes you made to ${fileName}?`,
      { modal: true },
      'Save',
      'Discard'
    );
    if (choice === 'Discard') return;
    const target =
      (externalFilePath ? resolveExternalFilePath(unsaved.path, externalFilePath) : null) ??
      resolveWorkspacePath(unsaved.path, fallbackRootDir);
    if (choice !== 'Save' || !target) {
      await openUnsavedText(fileName, unsaved.content);
      return;
    }
    const disk = await fs.promises.readFile(target.resolved, 'utf8').catch(() => null);
    if (disk !== null && disk !== unsaved.baseText && disk !== unsaved.content) {
      const overwrite = await vscode.window.showWarningMessage(
        `${fileName} changed on disk while you were editing it.`,
        { modal: true, detail: 'Overwrite replaces those changes with your version.' },
        'Overwrite',
        'Open My Version'
      );
      if (overwrite !== 'Overwrite') {
        await openUnsavedText(fileName, unsaved.content);
        return;
      }
    }
    try {
      if (
        isProtectedConfigPath(target.resolved, target.rootDir) ||
        !(await allowLinkedWrite(target.resolved, target.rootDir))
      ) {
        await openUnsavedText(fileName, unsaved.content);
        return;
      }
      await safeWriteFile(target.resolved, unsaved.content);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(`Could not save ${fileName}: ${message}`);
      await openUnsavedText(fileName, unsaved.content);
    }
    return;
  }
  await vscode.window.showWarningMessage(
    `${fileName} was closed with unsaved changes that could not be saved automatically.`,
    { modal: true }
  );
}

let standalonePanel: vscode.WebviewPanel | undefined;
/** The tab that showed the spec board last. It can show a story now. Home or closing the tab ends it. */
let boardPanel: vscode.WebviewPanel | undefined;
/** The board that each tab shows now. */
const shownBoards = new WeakMap<vscode.WebviewPanel, string>();
/** Tabs that took the place of a tab with a board, and that board: Back opens it. */
const backBoards = new WeakMap<vscode.WebviewPanel, string>();
/** Mirrors `BOARD_VIEW_PATH` in `packages/ui-core/src/specView.ts`. */
const BOARD_VIEW_PATH = '__sb_board__';
/** Folder for a "Search in This Folder" request that arrived before the panel's page loaded. */
let pendingSearchFolder: string | null = null;
/** Board item the sidebar asked for before a page could take it. */
let pendingOpenBoard: string | null = null;
let activeDefaultViewerPath = '';

function syncActiveDefaultViewer() {
  const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
  const input = tab?.input;
  const uri = input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : undefined;
  const rel = uri ? toWorkspaceRelPath(uri, primaryRoot()) : '';
  if (rel === activeDefaultViewerPath) return;
  if (activeDefaultViewerPath) specFilesView?.clearActiveFile(activeDefaultViewerPath);
  activeDefaultViewerPath = rel;
  if (rel) specFilesView?.setActiveFile(rel);
}

function hasOpenSpecTab() {
  return Boolean(standalonePanel) || openCustomEditorPanels.size > 0 || specBrowserWebviews.size > 0;
}

/** Root for paths when no workspace folder is open (shared by the sidebar and file operations). */
const primaryRoot = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();

/** Reuses the cached workspace tree (which respects .gitignore and files.exclude) for link scanning. */
async function listCachedWorkspaceFiles(fallbackRootDir: string): Promise<string[]> {
  const tree = await ensureFullWorkspaceTree(fallbackRootDir);
  const files: string[] = [];
  for (const rel of flattenTreeFiles(tree)) {
    const target = resolveWorkspacePath(rel, fallbackRootDir);
    if (target) files.push(target.resolved);
  }
  return files;
}

/** File management for every file list (drawer and sidebar). */
const runFileOp = createFileOps({
  resolve: (rel) => resolveWorkspaceDirOrPath(rel, primaryRoot()),
  toRel: (abs) => toWorkspaceRelPath(vscode.Uri.file(abs), primaryRoot()),
  rootOf: (abs) => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(abs))?.uri.fsPath ?? primaryRoot(),
  listWorkspaceFiles: () => listCachedWorkspaceFiles(primaryRoot()),
  isProtected: (abs) =>
    isProtectedConfigPath(abs, vscode.workspace.getWorkspaceFolder(vscode.Uri.file(abs))?.uri.fsPath ?? primaryRoot()),
  markOwnChange,
  afterChange: afterFileOp,
  async updateReviewedCopies(files) {
    if (!reviewedCopies) return;
    const root = primaryRoot();
    const entries: { key: string; text: string }[] = [];
    for (const f of files) {
      const key = toWorkspaceRelPath(vscode.Uri.file(f.oldAbs), root);
      const copy = key ? await reviewedCopies.get(key) : null;
      const fixed = copy === null ? null : f.fix(copy);
      if (key && fixed !== null) entries.push({ key, text: fixed });
    }
    const store = reviewedCopies;
    return async () => {
      if (entries.length) await store.setMany(entries);
    };
  },
  onDelete(absPaths) {
    if (!undoHistoryStore) return;
    const root = primaryRoot();
    for (const abs of absPaths) {
      const rel = toWorkspaceRelPath(vscode.Uri.file(abs), root);
      if (rel) void undoHistoryStore.delete(rel).catch(() => undefined);
    }
  },
});

async function clearAllLocalData(context: vscode.ExtensionContext): Promise<void> {
  await Promise.all([
    reviewedCopies?.clearAll().catch(() => undefined),
    undoHistoryStore?.clearAll().catch(() => undefined),
    localHistoryStore?.clearAll().catch(() => undefined),
    clearPersistedWorkspaceIndex(workspaceIndexPath),
    savedSpecs?.clear(),
  ]);
  invalidateWorkspaceTree();
  reviewedScanCache.invalidate();
  await saveAccessHistory(context, []);
  await clearWorkspaceBookmarks(context.workspaceState);
  await context.globalState.update(SETTINGS_KEY, undefined);
  broadcastExpandedDirs([]);
  broadcastSettingsChanged(readSettings(context));
  syncBreadcrumbs?.();
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
  specFilesView?.treeChanged();
}

const SKILL_STATE_KEY = 'baSpecBrowser.ultimateDiagramSkill';

function readSkillState(context: vscode.ExtensionContext): SkillInstallState {
  const raw = context.globalState.get<SkillInstallState>(SKILL_STATE_KEY);
  return raw && typeof raw === 'object' ? { ...raw } : {};
}

function bundledSkillPath(context: vscode.ExtensionContext): string {
  return path.join(context.extensionPath, 'resources', 'ultimate-diagram');
}

async function runDiagramSkillInstall(
  context: vscode.ExtensionContext,
  opts: { force?: boolean; targets?: SkillRuntime[] } = {}
): Promise<void> {
  const skillDir = bundledSkillPath(context);
  const bundledVersion = readSkillVersion(skillDir);
  if (!bundledVersion) {
    vscode.window.showErrorMessage(
      'Ultimate Diagram skill files are not bundled in this extension build.'
    );
    return;
  }

  let targets = opts.targets;
  if (!targets) {
    const dests = getUserSkillDestinations();
    const picked = await vscode.window.showQuickPick(
      ALL_SKILL_RUNTIMES.map((runtime) => ({
        label: SKILL_RUNTIME_LABELS[runtime],
        description: dests[runtime],
        runtime,
        picked: false,
      })),
      {
        canPickMany: true,
        title: `Install Ultimate Diagram Skill v${bundledVersion}`,
        placeHolder: 'Select AI assistant(s) to install the skill into',
      }
    );
    if (!picked || picked.length === 0) return;
    targets = picked.map((p) => p.runtime);
  }

  const result = installBundledSkill(skillDir, { force: opts.force, targets });
  const prevState = readSkillState(context);
  await context.globalState.update(SKILL_STATE_KEY, {
    ...prevState,
    installedVersion: result.bundledVersion,
    promptedVersion: result.bundledVersion,
    dismissed: false,
  } satisfies SkillInstallState);

  const changed = result.installedCount + result.updatedCount;
  const skippedSymlinks = result.outcomes
    .filter((o) => o.status === 'skipped-symlink')
    .map((o) => SKILL_RUNTIME_LABELS[o.runtime]);

  if (result.errorCount > 0 && changed === 0) {
    const firstErr = result.outcomes.find((o) => o.status === 'error')?.error ?? 'Unknown error';
    vscode.window.showErrorMessage(
      `Could not install Ultimate Diagram skill v${result.bundledVersion}: ${firstErr}`
    );
    return;
  }

  const parts: string[] = [];
  if (changed > 0) {
    const verb = result.updatedCount > 0 && result.installedCount === 0 ? 'Updated' : 'Installed';
    parts.push(`${verb} Ultimate Diagram skill v${result.bundledVersion} for ${changed} AI assistant${changed === 1 ? '' : 's'}`);
  } else {
    parts.push(`Ultimate Diagram skill v${result.bundledVersion} is already up to date`);
  }
  if (skippedSymlinks.length > 0) {
    parts.push(`kept local symlink for ${skippedSymlinks.join(', ')}`);
  }
  if (result.errorCount > 0) {
    parts.push(`${result.errorCount} runtime${result.errorCount === 1 ? '' : 's'} failed`);
  }

  vscode.window.showInformationMessage(`${parts.join(' · ')}. Ask your AI agent to use /ultimate-diagram.`);
}

async function maybePromptDiagramSkillInstall(context: vscode.ExtensionContext): Promise<void> {
  const config = vscode.workspace.getConfiguration('baSpecBrowser');
  if (config.get<boolean>('promptDiagramSkillInstall', false) === false) return;

  const skillDir = bundledSkillPath(context);
  const bundledVersion = readSkillVersion(skillDir);
  const state = readSkillState(context);
  const decision = decideSkillPrompt(bundledVersion, state);
  if (decision.kind === 'none') return;

  if (decision.kind === 'install') {
    const choice = await vscode.window.showInformationMessage(
      `Try the Ultimate Diagram skill (v${decision.bundledVersion}) — let your AI assistant generate beautiful, editable diagrams (flowcharts, sequence, ERD, use case, C4, Gantt) right inside your specs.`,
      'Install Skill',
      'Later',
      "Don't Ask Again"
    );
    if (choice === 'Install Skill') {
      await runDiagramSkillInstall(context);
    } else if (choice === "Don't Ask Again") {
      await context.globalState.update(SKILL_STATE_KEY, {
        ...state,
        dismissed: true,
        promptedVersion: decision.bundledVersion,
      } satisfies SkillInstallState);
    } else if (choice === 'Later') {
      await context.globalState.update(SKILL_STATE_KEY, {
        ...state,
        promptedVersion: decision.bundledVersion,
      } satisfies SkillInstallState);
    }
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    `Ultimate Diagram skill v${decision.bundledVersion} is ready (you have v${decision.currentVersion}). Update across your AI assistants?`,
    'Update Skill',
    'Later',
    "Don't Ask Again"
  );
  if (choice === 'Update Skill') {
    await runDiagramSkillInstall(context);
  } else if (choice === "Don't Ask Again") {
    await context.globalState.update(SKILL_STATE_KEY, {
      ...state,
      dismissed: true,
      promptedVersion: decision.bundledVersion,
    } satisfies SkillInstallState);
  } else if (choice === 'Later') {
    await context.globalState.update(SKILL_STATE_KEY, {
      ...state,
      promptedVersion: decision.bundledVersion,
    } satisfies SkillInstallState);
  }
}

/**
 * Files that arrive through Git (pull, merge, checkout, rebase) are not the author's edits: when a
 * repository's HEAD moves by anything but a local commit, their reviewed copies are refreshed.
 */
type GitRepo = {
  rootUri: vscode.Uri;
  state: { HEAD?: { commit?: string }; onDidChange: vscode.Event<void> };
};
type GitApi = { repositories: GitRepo[]; onDidOpenRepository: vscode.Event<GitRepo> };

function watchGitMoves(context: vscode.ExtensionContext) {
  const ext = vscode.extensions.getExtension<{ getAPI(v: 1): GitApi }>('vscode.git');
  if (!ext) return;
  void (async () => {
    let api: GitApi;
    try {
      api = (ext.isActive ? ext.exports : await ext.activate()).getAPI(1);
    } catch {
      return; // Git extension disabled: pulled files stay in the changes list
    }
    const watch = (repo: GitRepo) => {
      const root = repo.rootUri.fsPath;
      const stateKey = `baSpecBrowser.lastHead:${root}`;
      let head = context.workspaceState.get<string>(stateKey);
      let queue: Promise<unknown> = Promise.resolve();
      // Runs after each move, and once at start for moves made while VS Code was closed.
      const check = () => {
        const next = repo.state.HEAD?.commit;
        if (!next || next === head) return;
        const prev = head;
        head = next;
        void context.workspaceState.update(stateKey, next);
        if (!prev || !reviewedCopies) return;
        const store = reviewedCopies;
        queue = queue
          .then(async () => {
            const keys = await rebaselineAfterGitMove({
              gitPath: await resolveGitPath(),
              repoRoot: root,
              oldHead: prev,
              newHead: next,
              store,
              keyOf: (abs) => toWorkspaceRelPath(vscode.Uri.file(abs), primaryRoot()) || null,
            });
            if (keys.length === 0) return;
            reviewedScanCache.invalidate();
            for (const key of keys) broadcastReviewedCopyChanged(key, undefined);
          })
          .catch(() => undefined);
      };
      context.subscriptions.push(
        repo.state.onDidChange(() => {
          check();
          scheduleGitStatusBroadcast(primaryRoot());
        })
      );
      check();
    };
    api.repositories.forEach(watch);
    context.subscriptions.push(
      api.onDidOpenRepository((repo) => {
        gitRepoRootCache.clear();
        watch(repo);
      })
    );
  })();
}

const gitRepoRootCache = new Map<string, string | null>();
let gitStatusBroadcastTimer: ReturnType<typeof setTimeout> | undefined;
let gitStatusInFlight: Promise<void> | null = null;
let gitStatusNeedsRerun = false;
let gitStatusDirtyWhileHidden = false;
let lastBroadcastGitStatusKey: string | null = null;

function serializeGitChangesKey(changes: readonly GitWorkingChange[]): string {
  if (changes.length === 0) return '';
  return changes
    .map((c) => `${c.path}\0${c.status}\0${c.staged ? '1' : '0'}\0${c.repoRoot ?? ''}\0${c.repoName ?? ''}`)
    .sort()
    .join('\n');
}

function findOpenGitRepoRoot(dirPath: string): string | null {
  try {
    const ext = vscode.extensions.getExtension<{
      getAPI?(v: 1): { repositories: Array<{ rootUri: vscode.Uri }> };
    }>('vscode.git');
    const repos = ext?.isActive ? ext.exports?.getAPI?.(1)?.repositories : undefined;
    if (!repos?.length) return null;
    const resolvedDir = path.resolve(dirPath);
    const dirKey = process.platform === 'win32' ? resolvedDir.toLowerCase() : resolvedDir;
    let best: string | null = null;
    for (const repo of repos) {
      const repoPath = path.resolve(repo.rootUri.fsPath);
      const repoKey = process.platform === 'win32' ? repoPath.toLowerCase() : repoPath;
      const prefix = repoKey.endsWith(path.sep) ? repoKey : repoKey + path.sep;
      if (dirKey === repoKey || dirKey.startsWith(prefix)) {
        if (!best || repoPath.length > best.length) best = repoPath;
      }
    }
    return best;
  } catch {
    return null;
  }
}

async function resolveCachedGitRepoRoot(gitPath: string, dirPath: string): Promise<string | null> {
  const key = path.resolve(dirPath);
  if (gitRepoRootCache.has(key)) {
    const cached = gitRepoRootCache.get(key) ?? null;
    if (cached !== null) return cached;
    if (!(await statAsync(path.join(key, '.git')))) return null;
  }
  const fromExt = findOpenGitRepoRoot(key);
  if (fromExt) {
    gitRepoRootCache.set(key, fromExt);
    return fromExt;
  }
  const resolved = await resolveGitRepoRoot(gitPath, key).catch(() => null);
  gitRepoRootCache.set(key, resolved);
  return resolved;
}

function runGitStatusBroadcast(fallbackRootDir: string): void {
  if (specBrowserWebviews.size === 0 && !specFilesView?.isVisible()) {
    gitStatusDirtyWhileHidden = true;
    return;
  }
  if (gitStatusInFlight) {
    gitStatusNeedsRerun = true;
    return;
  }
  gitStatusDirtyWhileHidden = false;
  const p = readWorkspaceGitStatus(fallbackRootDir)
    .then((changes) => {
      const key = serializeGitChangesKey(changes);
      if (key === lastBroadcastGitStatusKey) return;
      lastBroadcastGitStatusKey = key;
      for (const webview of specBrowserWebviews) {
        postToSpec(webview, { type: 'gitStatusChanged', changes });
      }
      specFilesView?.gitStatusChanged(changes);
    })
    .catch(() => undefined)
    .finally(() => {
      if (gitStatusInFlight === p) gitStatusInFlight = null;
      if (gitStatusNeedsRerun) {
        gitStatusNeedsRerun = false;
        scheduleGitStatusBroadcast(fallbackRootDir);
      }
    });
  gitStatusInFlight = p;
}

function scheduleGitStatusBroadcast(fallbackRootDir: string): void {
  if (specBrowserWebviews.size === 0 && !specFilesView?.isVisible()) {
    gitStatusDirtyWhileHidden = true;
    return;
  }
  if (gitStatusBroadcastTimer) clearTimeout(gitStatusBroadcastTimer);
  gitStatusBroadcastTimer = setTimeout(() => {
    gitStatusBroadcastTimer = undefined;
    runGitStatusBroadcast(fallbackRootDir);
  }, 300);
}

type WorkspaceGitTarget = { repoRoot: string; workspaceRoot: string; prefix: string };

async function collectWorkspaceGitTargets(
  gitPath: string,
  fallbackRootDir: string
): Promise<WorkspaceGitTarget[]> {
  const roots = getWorkspaceRootDescriptors(fallbackRootDir);
  const targets: WorkspaceGitTarget[] = [];
  const seenTargets = new Set<string>();
  const addTarget = (repoRoot: string, workspaceRoot: string, prefix: string) => {
    const key = `${repoRoot}\0${workspaceRoot}\0${prefix}`;
    if (seenTargets.has(key)) return;
    seenTargets.add(key);
    targets.push({ repoRoot, workspaceRoot, prefix });
  };

  await Promise.all(
    roots.map(async (r) => {
      const folderPrefix = roots.length > 1 ? r.prefix : '';
      const repoRoot = await resolveCachedGitRepoRoot(gitPath, r.rootPath);
      if (repoRoot) {
        addTarget(repoRoot, r.rootPath, folderPrefix);
        return;
      }
      let childDirs: fs.Dirent[] = [];
      try {
        const entries = await fs.promises.readdir(r.rootPath, { withFileTypes: true });
        childDirs = entries.filter(
          (e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)
        );
      } catch {
        childDirs = [];
      }
      const CONCURRENCY = 8;
      for (let i = 0; i < childDirs.length; i += CONCURRENCY) {
        const batch = childDirs.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (d) => {
            const childAbs = path.join(r.rootPath, d.name);
            const childRepo = await resolveCachedGitRepoRoot(gitPath, childAbs);
            if (!childRepo) return;
            const childPrefix = folderPrefix ? `${folderPrefix}/${d.name}` : d.name;
            addTarget(childRepo, childAbs, childPrefix);
          })
        );
      }
    })
  );

  return targets;
}

function filterTargetsByRepoRoot(
  targets: readonly WorkspaceGitTarget[],
  repoRoot?: string
): { uniqueRepos: string[]; matchedTarget?: WorkspaceGitTarget } {
  const cleanRepo = typeof repoRoot === 'string' && repoRoot.trim() ? path.resolve(repoRoot.trim()) : '';
  if (!cleanRepo) {
    return { uniqueRepos: Array.from(new Set(targets.map((t) => path.resolve(t.repoRoot)))) };
  }
  const repoKey = process.platform === 'win32' ? cleanRepo.toLowerCase() : cleanRepo;
  const matched = targets.find((t) => {
    const k = path.resolve(t.repoRoot);
    return (process.platform === 'win32' ? k.toLowerCase() : k) === repoKey;
  });
  if (!matched) return { uniqueRepos: [] };
  return { uniqueRepos: [path.resolve(matched.repoRoot)], matchedTarget: matched };
}

async function generateVsCodeCommitMessage(repoRoot: string): Promise<string> {
  const gitExt = vscode.extensions.getExtension('vscode.git') as
    | { exports?: { getAPI?(v: number): { repositories: Array<{ rootUri: vscode.Uri; inputBox: { value: string } }> } } }
    | undefined;
  const resolvedRoot = path.resolve(repoRoot);
  const rootKey = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
  const repoObj = gitExt?.exports?.getAPI?.(1)?.repositories?.find((r) => {
    const k = path.resolve(r.rootUri.fsPath);
    return (process.platform === 'win32' ? k.toLowerCase() : k) === rootKey;
  });
  if (!repoObj) return '';

  const previousInput = repoObj.inputBox.value;
  try {
    repoObj.inputBox.value = '';
    const cmdResult = await Promise.race([
      vscode.commands.executeCommand('git.generateCommitMessage', repoObj.rootUri),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 10_000)),
    ]);
    const fromBox = repoObj.inputBox.value.trim();
    if (fromBox) return fromBox;
    if (typeof cmdResult === 'string' && cmdResult.trim()) return cmdResult.trim();
    return '';
  } catch {
    // Ignore if no commit-message generator (e.g. Copilot) is installed.
    return '';
  } finally {
    repoObj.inputBox.value = previousInput;
  }
}

async function readWorkspaceGitStatus(fallbackRootDir: string): Promise<GitWorkingChange[]> {
  const gitPath = await resolveGitPath();
  if (!gitPath) return [];
  const targets = await collectWorkspaceGitTargets(gitPath, fallbackRootDir);

  if (targets.length === 0) return [];
  const uniqueRepos = Array.from(new Set(targets.map((t) => t.repoRoot)));
  const rawByRepo = new Map<string, GitWorkingChange[]>();
  await Promise.all(
    uniqueRepos.map(async (repoRoot) => {
      rawByRepo.set(repoRoot, await getGitWorkingChanges(gitPath, repoRoot));
    })
  );

  const byPath = new Map<string, GitWorkingChange>();
  for (const t of targets) {
    const raw = rawByRepo.get(t.repoRoot) ?? [];
    const resolvedRepo = path.resolve(t.repoRoot);
    const repoName = t.prefix || path.basename(resolvedRepo);
    for (const c of mapRepoChangesToWorkspaceRoot(raw, t.repoRoot, t.workspaceRoot, t.prefix)) {
      if (!byPath.has(c.path)) {
        byPath.set(c.path, { ...c, repoRoot: resolvedRepo, repoName });
      }
    }
  }
  return Array.from(byPath.values());
}

async function openNativeDiffForPath(relPath: string, fallbackRootDir: string): Promise<void> {
  const target = resolveWorkspacePath(relPath, fallbackRootDir);
  if (!target) return;
  const uri = vscode.Uri.file(target.resolved);
  try {
    await vscode.commands.executeCommand('git.openChange', uri);
  } catch {
    if (await statAsync(target.resolved)) {
      await vscode.commands.executeCommand('vscode.open', uri);
    }
  }
}

async function suggestCommitMessageWorkspace(
  fallbackRootDir: string,
  repoRoot?: string
): Promise<{ message: string; error?: string }> {
  const gitPath = await resolveGitPath();
  if (!gitPath) return { message: '', error: 'Git is not available' };
  const targets = await collectWorkspaceGitTargets(gitPath, fallbackRootDir);
  const { uniqueRepos } = filterTargetsByRepoRoot(targets, repoRoot);
  if (uniqueRepos.length === 0) {
    return { message: '', error: repoRoot ? 'Repository not found in workspace' : 'Workspace is not a Git repository' };
  }

  const repoEntries = await Promise.all(
    uniqueRepos.map(async (root) => ({
      repoRoot: root,
      changes: await getGitWorkingChanges(gitPath, root, '', openRepoScopes(targets, root)),
    }))
  );
  const dirtyRepos = repoEntries.filter((r) => r.changes.length > 0);
  if (dirtyRepos.length === 0) {
    return { message: '', error: 'No changes to commit' };
  }
  if (dirtyRepos.some((r) => r.changes.some((c) => c.status === 'conflicted'))) {
    return { message: '', error: 'Resolve merge conflicts before committing' };
  }

  const primaryRepoRoot = dirtyRepos[0].repoRoot;
  const allChanges = dirtyRepos.flatMap((r) => r.changes);
  let suggested = await generateVsCodeCommitMessage(primaryRepoRoot);
  if (!suggested) {
    suggested = suggestCommitMessage(allChanges);
  }
  return { message: suggested };
}

async function commitAndPushWorkspace(
  fallbackRootDir: string,
  opts?: { generateMessage?: boolean; message?: string; repoRoot?: string }
): Promise<{ committed: boolean; pushed: boolean; noRemote?: boolean; message?: string; error?: string }> {
  const gitPath = await resolveGitPath();
  if (!gitPath) return { committed: false, pushed: false, error: 'Git is not available' };
  const targets = await collectWorkspaceGitTargets(gitPath, fallbackRootDir);
  const { uniqueRepos } = filterTargetsByRepoRoot(targets, opts?.repoRoot);
  if (uniqueRepos.length === 0) {
    return {
      committed: false,
      pushed: false,
      error: opts?.repoRoot ? 'Repository not found in workspace' : 'Workspace is not a Git repository',
    };
  }

  const repoEntries = await Promise.all(
    uniqueRepos.map(async (root) => ({
      repoRoot: root,
      changes: await getGitWorkingChanges(gitPath, root, '', openRepoScopes(targets, root)),
    }))
  );
  const dirtyRepos = repoEntries.filter((r) => r.changes.length > 0);
  if (dirtyRepos.length === 0) {
    return { committed: false, pushed: false, error: 'No changes to commit' };
  }
  if (dirtyRepos.some((r) => r.changes.some((c) => c.status === 'conflicted'))) {
    return { committed: false, pushed: false, error: 'Resolve merge conflicts before committing' };
  }

  const primaryRepoRoot = dirtyRepos[0].repoRoot;
  const allChanges = dirtyRepos.flatMap((r) => r.changes);

  const id = await getGitIdentity(gitPath, primaryRepoRoot);
  if (!id.name || !id.email) {
    const enteredName = await vscode.window.showInputBox({
      title: 'Commit & Push',
      prompt: 'Enter your name (required by Git for commits)',
      placeHolder: 'Alex Morgan',
      ignoreFocusOut: true,
    });
    if (!enteredName?.trim()) {
      return { committed: false, pushed: false, error: 'Commit canceled' };
    }
    const cleanName = enteredName.trim();
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'user';
    const enteredEmail = await vscode.window.showInputBox({
      title: 'Commit & Push',
      prompt: 'Enter your email (optional — press Enter for a local-only placeholder)',
      value: `${slug}@local.spec`,
      ignoreFocusOut: true,
    });
    const cleanEmail = enteredEmail?.trim() || `${slug}@local.spec`;
    await setGitIdentity(gitPath, primaryRepoRoot, cleanName, cleanEmail, true);
  }

  let message = typeof opts?.message === 'string' ? opts.message.trim() : '';
  const gitExt = vscode.extensions.getExtension('vscode.git') as
    | { exports?: { getAPI?(v: number): { repositories: Array<{ rootUri: vscode.Uri; inputBox: { value: string } }> } } }
    | undefined;
  const vscodeRepos = gitExt?.exports?.getAPI?.(1)?.repositories ?? [];

  if (!message && opts?.generateMessage) {
    let suggested = await generateVsCodeCommitMessage(primaryRepoRoot);
    if (!suggested) {
      suggested = suggestCommitMessage(allChanges);
    }
    const entered = await vscode.window.showInputBox({
      title: 'Commit & Push',
      prompt: 'Enter a commit message',
      value: suggested,
      valueSelection: [0, suggested.length],
      placeHolder: 'Update specs',
      ignoreFocusOut: true,
      validateInput: (val) => (val.trim() ? null : 'Commit message is required'),
    });
    if (!entered?.trim()) {
      return { committed: false, pushed: false, error: 'Commit canceled' };
    }
    message = entered.trim();
  }

  if (!message) return { committed: false, pushed: false, error: 'Commit message is required' };
  const remotes = await Promise.all(dirtyRepos.map((r) => hasGitRemote(gitPath, r.repoRoot)));
  const anyRemote = remotes.some(Boolean);
  if (anyRemote && extensionContextRef) {
    const warned = extensionContextRef.globalState.get<boolean>('baSpecBrowser.pushWarningShown', false);
    if (!warned) {
      const picked = await vscode.window.showWarningMessage(
        'This repository has a remote connected. Committing here will also push your changes to the remote.',
        { modal: true },
        'Commit & Push'
      );
      if (picked !== 'Commit & Push') {
        return { committed: false, pushed: false, error: 'Commit & Push canceled' };
      }
      await extensionContextRef.globalState.update('baSpecBrowser.pushWarningShown', true);
    }
  }

  let anyCommitted = false;
  let allPushed = true;
  let allNoRemote = true;
  const errors: string[] = [];

  for (let i = 0; i < dirtyRepos.length; i++) {
    const repo = dirtyRepos[i].repoRoot;
    const remoteExists = remotes[i];
    const result = await stageCommitAndPush(gitPath, repo, message, {
      push: remoteExists,
      scopes: openRepoScopes(targets, repo),
    });
    if (result.committed) {
      anyCommitted = true;
      const obj = vscodeRepos.find((r) => path.resolve(r.rootUri.fsPath) === path.resolve(repo));
      if (obj) obj.inputBox.value = '';
    }
    if (!result.noRemote) allNoRemote = false;
    if (!result.pushed && !result.noRemote) allPushed = false;
    if (result.error) errors.push(result.error);
  }

  scheduleGitStatusBroadcast(fallbackRootDir);
  if (!anyCommitted) {
    return { committed: false, pushed: false, message, error: errors[0] ?? 'git commit failed' };
  }
  if (allNoRemote) {
    return { committed: true, pushed: false, noRemote: true, message };
  }
  return {
    committed: true,
    pushed: allPushed,
    message,
    ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
  };
}

async function discardChangesWorkspace(
  fallbackRootDir: string,
  relPath?: string,
  targetRepoRoot?: string
): Promise<{ discarded: boolean; canceled?: boolean; error?: string }> {
  const gitPath = await resolveGitPath();
  if (!gitPath) return { discarded: false, error: 'Git is not available' };

  const cleanRel = typeof relPath === 'string' ? relPath.trim() : '';
  const roots = getWorkspaceRootDescriptors(fallbackRootDir);

  if (cleanRel) {
    const target = resolveWorkspacePath(cleanRel, fallbackRootDir);
    const dirAbs = target?.resolved ?? resolveWorkspaceDirOrPath(cleanRel, fallbackRootDir);
    if (!dirAbs) return { discarded: false, error: 'Path not found in workspace' };

    const st = await statAsync(dirAbs);
    const isDir = Boolean(st?.isDirectory());
    const probeDir = isDir ? dirAbs : path.dirname(dirAbs);

    const matchingRoot =
      target?.rootDir ??
      roots.find((r) => {
        const key = path.resolve(r.rootPath);
        const dirKey = path.resolve(dirAbs);
        return dirKey === key || dirKey.startsWith(key + path.sep);
      })?.rootPath ??
      fallbackRootDir;

    const repoRoot =
      (await resolveCachedGitRepoRoot(gitPath, probeDir)) ??
      (await resolveCachedGitRepoRoot(gitPath, matchingRoot));
    if (!repoRoot) return { discarded: false, error: 'Folder is not in a Git repository' };

    const repoRel = normalizeSlashes(path.relative(repoRoot, dirAbs));
    if (repoRel.startsWith('..')) {
      return { discarded: false, error: 'Path is outside the Git repository' };
    }

    const name = path.basename(cleanRel) || cleanRel;
    const detail = isDir
      ? 'This will revert modified files and delete untracked files in this folder. This cannot be undone.'
      : 'This will revert any uncommitted edits or remove this untracked file. This cannot be undone.';
    const picked = await vscode.window.showWarningMessage(
      `Discard all changes ${isDir ? 'in folder ' : 'to '}"${name}"?`,
      { modal: true, detail },
      'Discard Changes'
    );
    if (picked !== 'Discard Changes') {
      return { discarded: false, canceled: true };
    }

    const res = await discardGitChanges(gitPath, repoRoot, repoRel);
    if (!res.discarded) return res;
  } else {
    const targets = await collectWorkspaceGitTargets(gitPath, fallbackRootDir);
    const { uniqueRepos: repoRoots, matchedTarget } = filterTargetsByRepoRoot(targets, targetRepoRoot);
    if (repoRoots.length === 0) {
      return {
        discarded: false,
        error: targetRepoRoot ? 'Repository not found in workspace' : 'Workspace is not a Git repository',
      };
    }

    const repoLabel = matchedTarget
      ? matchedTarget.prefix || path.basename(path.resolve(matchedTarget.repoRoot))
      : '';
    const promptTitle = repoLabel
      ? `Discard all uncommitted changes in "${repoLabel}"?`
      : 'Discard all uncommitted changes?';
    const picked = await vscode.window.showWarningMessage(
      promptTitle,
      {
        modal: true,
        detail:
          'This will revert all modified files and delete all untracked files in the folders you have open. This cannot be undone.',
      },
      'Discard All Changes'
    );
    if (picked !== 'Discard All Changes') {
      return { discarded: false, canceled: true };
    }

    for (const repoRoot of repoRoots) {
      for (const scope of openRepoScopes(targets, repoRoot)) {
        const res = await discardGitChanges(gitPath, repoRoot, scope);
        if (!res.discarded) return res;
      }
    }
  }

  invalidateWorkspaceTree();
  reviewedScanCache.invalidate();
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
  specFilesView?.treeChanged();
  scheduleGitStatusBroadcast(fallbackRootDir);
  return { discarded: true };
}

const GIT_SETUP_DONT_ASK_KEY = 'baSpecBrowser.gitSetupDontAsk';

async function getGitSetupStateWorkspace(fallbackRootDir: string): Promise<{
  gitInstalled: boolean;
  dontAskAgain: boolean;
  trackedRoots: string[];
  untrackedFolders: Array<{ path: string; name: string }>;
}> {
  const dontAskAgain = Boolean(extensionContextRef?.globalState.get<boolean>(GIT_SETUP_DONT_ASK_KEY, false));
  const gitPath = await resolveGitPath();
  if (!gitPath) {
    return { gitInstalled: false, dontAskAgain, trackedRoots: [], untrackedFolders: [] };
  }
  const roots = getWorkspaceRootDescriptors(fallbackRootDir);
  const trackedRoots: string[] = [];
  const untrackedFolders: Array<{ path: string; name: string }> = [];

  await Promise.all(
    roots.map(async (r) => {
      const rootRel = roots.length > 1 ? r.prefix : '';
      const repoRoot = await resolveCachedGitRepoRoot(gitPath, r.rootPath);
      if (repoRoot) {
        trackedRoots.push(rootRel);
        return;
      }
      let childDirs: fs.Dirent[] = [];
      try {
        const entries = await fs.promises.readdir(r.rootPath, { withFileTypes: true });
        childDirs = entries.filter(
          (e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)
        );
      } catch {
        childDirs = [];
      }
      if (childDirs.length > 0) {
        const CONCURRENCY = 8;
        for (let i = 0; i < childDirs.length; i += CONCURRENCY) {
          const batch = childDirs.slice(i, i + CONCURRENCY);
          await Promise.all(
            batch.map(async (d) => {
              const childAbs = path.join(r.rootPath, d.name);
              const childRel = rootRel ? `${rootRel}/${d.name}` : d.name;
              const childRepo = await resolveCachedGitRepoRoot(gitPath, childAbs);
              if (childRepo) trackedRoots.push(childRel);
              else untrackedFolders.push({ path: childRel, name: childRel });
            })
          );
        }
      } else {
        untrackedFolders.push({ path: rootRel, name: r.prefix || path.basename(r.rootPath) });
      }
    })
  );

  return { gitInstalled: true, dontAskAgain, trackedRoots, untrackedFolders };
}

async function removeWorkspaceFolderByName(dirPath?: string): Promise<void> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) return;
  let folder: vscode.WorkspaceFolder | undefined;
  if (dirPath) {
    // An ordinary folder that happens to carry a workspace folder's name is not that folder.
    folder = folders[removableRootIndex(prefixedFolders().map((f) => f.prefix), dirPath)];
  } else {
    const picked = await vscode.window.showQuickPick(
      folders.map((f) => ({ label: f.name, description: f.uri.fsPath, folder: f })),
      { placeHolder: 'Choose workspace folder to remove' }
    );
    folder = picked?.folder;
  }
  if (!folder) return;
  const choice = await vscode.window.showWarningMessage(
    `Remove "${folder.name}" from the workspace?`,
    { modal: true, detail: 'The folder and its files stay on disk.' },
    'Remove Folder'
  );
  if (choice !== 'Remove Folder') return;
  const key = folder.uri.toString();
  const idx = (vscode.workspace.workspaceFolders ?? []).findIndex((f) => f.uri.toString() === key);
  if (idx !== -1) vscode.workspace.updateWorkspaceFolders(idx, 1);
}

async function initGitFoldersWorkspace(
  fallbackRootDir: string,
  relPaths: string[],
  dontAskAgain?: boolean
): Promise<{ initialized: string[]; error?: string }> {
  if (dontAskAgain && extensionContextRef) {
    await extensionContextRef.globalState.update(GIT_SETUP_DONT_ASK_KEY, true);
  }
  if (relPaths.length === 0) return { initialized: [] };
  const gitPath = await resolveGitPath();
  if (!gitPath) return { initialized: [], error: 'Git is not installed' };

  const roots = getWorkspaceRootDescriptors(fallbackRootDir);
  const resolveDirAbs = (rel: string): string | null => {
    if (!rel) return roots[0]?.rootPath ?? fallbackRootDir;
    return resolveWorkspaceDirOrPath(rel, fallbackRootDir);
  };

  const firstAbs = resolveDirAbs(relPaths[0]);
  if (!firstAbs) return { initialized: [], error: 'Folder not found in workspace' };

  const id = await getGitIdentity(gitPath, firstAbs);
  if (!id.name || !id.email) {
    const enteredName = await vscode.window.showInputBox({
      title: 'Turn on Version History',
      prompt: 'Enter your name (shown on saved document versions and comments)',
      placeHolder: 'Alex Morgan',
      ignoreFocusOut: true,
    });
    if (!enteredName?.trim()) return { initialized: [], error: 'Setup canceled' };
    const cleanName = enteredName.trim();
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'user';
    const enteredEmail = await vscode.window.showInputBox({
      title: 'Turn on Version History',
      prompt: 'Enter your email (optional — press Enter for a local-only placeholder)',
      value: `${slug}@local.spec`,
      ignoreFocusOut: true,
    });
    const cleanEmail = enteredEmail?.trim() || `${slug}@local.spec`;
    await setGitIdentity(gitPath, firstAbs, cleanName, cleanEmail, true);
  }

  const initialized: string[] = [];
  for (const rel of relPaths) {
    const abs = resolveDirAbs(rel);
    if (!abs) continue;
    const res = await initGitRepo(gitPath, abs);
    if (!res.ok) {
      return { initialized, error: res.error ?? `Failed to initialize ${rel || 'workspace'}` };
    }
    initialized.push(rel);
  }

  gitRepoRootCache.clear();
  invalidateWorkspaceTree();
  for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
  specFilesView?.treeChanged();
  scheduleGitStatusBroadcast(fallbackRootDir);
  return { initialized };
}

async function collectFileMtimes(fallbackRootDir: string): Promise<Record<string, number>> {
  const absFiles = await listWorkspaceFiles(fallbackRootDir);
  const root = primaryRoot();
  const out: Record<string, number> = {};
  const CONCURRENCY = 32;
  for (let i = 0; i < absFiles.length; i += CONCURRENCY) {
    const batch = absFiles.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (abs) => {
        const st = await statAsync(abs);
        if (!st) return;
        const rel = toWorkspaceRelPath(vscode.Uri.file(abs), root);
        if (rel) out[rel] = st.mtimeMs;
      })
    );
  }
  return out;
}

export function activate(context: vscode.ExtensionContext) {
  extensionContextRef = context;
  coldDiskCacheConsumed = false;
  cachedCanSendToChatPromise = null;
  const workspaceRoots = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
  settingsMigrationReady = (async () => {
    await migrateFlashDiffModeToSticky(context.globalState);
    await migrateOutsideChangeHighlightsOff(context.globalState);
    await migrateWorkspaceBookmarks(
      context.globalState,
      context.workspaceState,
      SETTINGS_KEY,
      workspaceRoots,
      process.platform === 'win32'
    );
    return true;
  })().catch(() => false);
  void resolveGitPath().then((gitPath) => {
    if (gitPath !== syncGitPath) {
      syncGitPath = gitPath;
      lazyDirGeneration++;
      lazyDirMatchers.clear();
      lazyDirInFlight.clear();
    }
  });
  const snipRootBase =
    context.globalStorageUri?.fsPath ??
    context.storageUri?.fsPath ??
    path.join(os.tmpdir(), `ultimate-spec-explorer-${process.getuid?.() ?? 'user'}`);
  reviewSnipStore = createReviewSnipStore(path.join(snipRootBase, 'review-snips'));
  void reviewSnipStore.pruneExpired().catch(() => undefined);
  if (context.storageUri) {
    workspaceIndexPath = path.join(context.storageUri.fsPath, 'workspace-tree-cache.json');
    const locate = (rel: string) => resolveWorkspacePath(rel, primaryRoot())?.resolved ?? null;
    savedSpecs = createSavedSpecs(path.join(context.storageUri.fsPath, 'found-specs.json'), {
      // This small file names the page code by its hash, so it changes with the code that finds specs.
      build: fs.promises.readFile(path.join(context.extensionUri.fsPath, 'media', 'ui-core.js'), 'utf8').catch(() => ''),
      locate,
      resolve: (rel) => {
        const file = locate(rel);
        return file && isReallyInside(file, workspaceRootPaths(primaryRoot())) ? file : null;
      },
      onStale: postFilesRewritten,
    });
    reviewedCopies = createReviewedCopyStore(path.join(context.storageUri.fsPath, 'reviewed-copies'));
    undoHistoryStore = createUndoHistoryStore(path.join(context.storageUri.fsPath, 'undo-history'));
    localHistoryStore = createLocalHistoryStore(path.join(context.storageUri.fsPath, 'local-history'));
    void localHistoryStore.pruneExpired().catch(() => undefined);
  }

  let workspaceServicesStarted = false;
  let deferredServicesTimer: ReturnType<typeof setTimeout> | undefined;
  const ensureWorkspaceServicesStarted = () => {
    if (workspaceServicesStarted) return;
    workspaceServicesStarted = true;
    if (deferredServicesTimer) {
      clearTimeout(deferredServicesTimer);
      deferredServicesTimer = undefined;
    }
    watchGitMoves(context);
    void maybePromptDiagramSkillInstall(context);
  };
  startWorkspaceServices = ensureWorkspaceServicesStarted;
  deferredServicesTimer = setTimeout(() => {
    deferredServicesTimer = undefined;
    ensureWorkspaceServicesStarted();
  }, 5000);
  deferredServicesTimer.unref?.();
  context.subscriptions.push({
    dispose: () => {
      if (deferredServicesTimer) {
        clearTimeout(deferredServicesTimer);
        deferredServicesTimer = undefined;
      }
      startWorkspaceServices = undefined;
    },
  });

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.text = '$(spec-browser) Spec Browser';
  statusBarItem.command = 'baSpecBrowser.home';
  statusBarItem.tooltip = 'Open Ultimate Spec Explorer in a new tab';
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);
  // Bookmarks follow files and folders moved or renamed in a file list.
  const followBookmarks = (moves: { from: string; to: string }[]) => {
    void settingsMigrationReady.then(() => {
      const current = readSettings(context);
      const slashed = moves.map((m) => ({ from: m.from.replace(/\\/g, '/'), to: m.to.replace(/\\/g, '/') }));
      const bookmarks = followMovesInBookmarks(current.bookmarks, makeMover(slashed, process.platform === 'win32'));
      if (bookmarks) void saveUserSettings(context, { ...current, bookmarks });
    });
  };
  moveFollowers.add(followBookmarks);
  context.subscriptions.push({ dispose: () => moveFollowers.delete(followBookmarks) });

  // Access history follows files and folders moved or renamed in a file list.
  const followAccessHistory = (moves: { from: string; to: string }[]) => {
    const root = primaryRoot();
    const relMoves: { from: string; to: string }[] = [];
    for (const m of moves) {
      const fromRel = toWorkspaceRelPath(vscode.Uri.file(m.from), root);
      const toRel = toWorkspaceRelPath(vscode.Uri.file(m.to), root);
      if (fromRel && toRel) relMoves.push({ from: fromRel, to: toRel });
    }
    if (relMoves.length === 0) return;
    const next = followMovesInAccessHistory(
      readAccessHistory(context),
      makeMover(relMoves, process.platform === 'win32')
    );
    if (next) void saveAccessHistory(context, next);
  };
  moveFollowers.add(followAccessHistory);
  context.subscriptions.push({ dispose: () => moveFollowers.delete(followAccessHistory) });

  // A checkout or install can change many files at once: read only a few at a time.
  const historyReads = createLimiter(8);

  // Single shared workspace file watcher + debounced batcher fanned out to all tabs and the sidebar.
  const watcherBatcher = createWorkspaceWatcherBatcher({
    debounceMs: 250,
    shouldIgnore: (rel) => !rel,
    onBatch: (batch) => {
      if (batch.treeChanged) invalidateWorkspaceTree();
      for (const ev of batch.events) {
        if (ev.path.toLowerCase().endsWith('.md')) {
          void updateReviewedScanPath(ev.path, ev.kind === 'deleted', false);
        }
        if (ev.kind === 'deleted') {
          // Snapshots of a file deleted outside stay recoverable until they expire.
          void localHistoryStore?.retain(ev.path).catch(() => undefined);
        } else if (localHistoryStore && isLocalHistorySpecFile(ev.path)) {
          const resolved = resolveWorkspacePath(ev.path, primaryRoot());
          if (resolved) {
            void historyReads(async () => {
              const text = await fs.promises.readFile(resolved.resolved, 'utf8');
              await localHistoryStore?.record(ev.path, text, 'external');
            }).catch(() => undefined);
          }
        }
      }
      specFilesView?.onWatchBatch(batch);
      scheduleGitStatusBroadcast(primaryRoot());
      for (const listener of watchBatchListeners) listener(batch);
    },
  });

  const handleWorkspaceWatchEvent = async (uri: vscode.Uri, kind: WatchEventKind) => {
    if (specBrowserWebviews.size === 0 && !specFilesView?.isVisible() && !reviewedScanCache.has()) {
      if (kind !== 'changed') invalidateWorkspaceTree();
      return;
    }
    const rel = toWorkspaceRelPath(uri, primaryRoot());
    if (!rel || hasSkippedDirSegment(rel)) return;
    if (wasOwnChange(uri.fsPath) || (kind !== 'deleted' && wasRecentlySaved(uri.fsPath))) {
      // Not an outside change, but the spec board still needs the new text.
      if (kind !== 'deleted' && rel.toLowerCase().endsWith('.md')) postFilesRewritten([rel]);
      return;
    }
    if (kind !== 'changed' && (await isFolderEventAsync(uri.fsPath, kind))) {
      invalidateWorkspaceTree();
      reviewedScanCache.invalidate();
      postFilesRewritten();
      for (const webview of specBrowserWebviews) postToSpec(webview, { type: 'reload' });
      specFilesView?.treeChanged();
      return;
    }
    if (uri.fsPath.toLowerCase().endsWith('.md')) {
      const fsKey = normalizeFsKey(uri.fsPath);
      if (kind === 'deleted') externalMarkdownChanges.clear(fsKey);
      else externalMarkdownChanges.markChanged(fsKey);
    }
    watcherBatcher.push(rel, kind);
  };

  const sharedWatcher = vscode.workspace.createFileSystemWatcher(WATCH_GLOB);
  context.subscriptions.push(
    sharedWatcher,
    sharedWatcher.onDidCreate((uri) => void handleWorkspaceWatchEvent(uri, 'created')),
    sharedWatcher.onDidChange((uri) => void handleWorkspaceWatchEvent(uri, 'changed')),
    sharedWatcher.onDidDelete((uri) => void handleWorkspaceWatchEvent(uri, 'deleted')),
    { dispose: () => watcherBatcher.dispose() }
  );

  // The file lists follow VS Code's Explorer: re-list when its hidden-files setting changes.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('files.exclude')) {
        excludeMatchers.clear();
        invalidateWorkspaceTree();
        afterFileOp([]);
      }
      if (e.affectsConfiguration('search.exclude')) {
        lazyDirGeneration++;
        lazyDirMatchers.clear();
        lazyDirInFlight.clear();
        invalidateWorkspaceTree();
      }
      if (
        e.affectsConfiguration('workbench.colorTheme') ||
        e.affectsConfiguration('editor.tokenColorCustomizations') ||
        e.affectsConfiguration('window.autoDetectColorScheme')
      ) {
        invalidateSyntaxCssCache();
        pushSyntaxColors();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      gitRepoRootCache.clear();
      lastBroadcastGitStatusKey = null;
      invalidateWorkspaceTree();
      reviewedScanCache.invalidate();
      scheduleGitStatusBroadcast(primaryRoot());
    }),
    // Code colours follow the VS Code theme's token colours (read from the theme file, not VS Code's tokenizer).
    vscode.window.onDidChangeActiveColorTheme(() => {
      invalidateSyntaxCssCache();
      pushSyntaxColors();
    })
  );
  syncActiveDefaultViewer();

  const sourceControlRedirect = createSourceControlRedirectTracker();
  const openSourceControlTargetInNewTab = async (
    gitUri: vscode.Uri,
    targetFsPath: string,
    fsKey: string
  ): Promise<void> => {
    try {
      const diskStat = await statAsync(targetFsPath);
      if (!diskStat?.isFile()) {
        sourceControlRedirect.clear(fsKey);
        await vscode.commands.executeCommand('vscode.openWith', gitUri, 'default', {
          preview: false,
          preserveFocus: false,
        });
        return;
      }

      const fileUri = vscode.Uri.file(targetFsPath);
      const workspaceFolder = vscode.workspace.getWorkspaceFolder(fileUri);
      const isExternal = !workspaceFolder && (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
      const fallbackRoot = workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(targetFsPath);
      const relPath = isExternal
        ? externalFileToken(targetFsPath)
        : toWorkspaceRelPath(fileUri, fallbackRoot);
      const isMd = !isExternal && relPath.toLowerCase().endsWith('.md');

      externalMarkdownChanges.clear(fsKey);

      const alreadyOpen = specTabRegistry.findByFile(fsKey);
      if (alreadyOpen && aliveSpecPanels.has(alreadyOpen) && tryRevealPanel(alreadyOpen, undefined, false)) {
        sourceControlRedirect.clear(fsKey);
        if (isMd) {
          postToSpec(alreadyOpen, {
            type: 'switchFile',
            path: relPath,
            headingSlug: null,
            opts: { compareHead: true },
          });
        }
        return;
      }

      sourceControlRedirect.beginOpeningTarget(fsKey);
      await vscode.commands.executeCommand('vscode.openWith', fileUri, 'baSpecBrowser.editor', {
        preview: false,
        preserveFocus: false,
      });
    } catch {
      sourceControlRedirect.clear(fsKey);
    }
  };

  const specEditorProvider: vscode.CustomTextEditorProvider = {
    resolveCustomTextEditor(document, webviewPanel) {
      if (isGitUriScheme(document.uri.scheme)) {
        const targetFsPath = resolveGitUriTargetPath(document.uri);
        const fsKey = normalizeFsKey(targetFsPath);
        if (sourceControlRedirect.beginClosingDiff(fsKey)) {
          let opened = false;
          const finishRedirect = () => {
            if (opened) return;
            opened = true;
            clearTimeout(fallbackTimer);
            disposeSub.dispose();
            // Let VS Code finish disposing both halves of the side-by-side diff before opening the tab.
            setTimeout(() => void openSourceControlTargetInNewTab(document.uri, targetFsPath, fsKey), 50);
          };
          const disposeSub = webviewPanel.onDidDispose(finishRedirect);
          const fallbackTimer = setTimeout(finishRedirect, 150);
        }
        setTimeout(() => webviewPanel.dispose(), 0);
        return;
      }

      const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
      const isExternal = !workspaceFolder && (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
      const fallbackRoot = workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(document.uri.fsPath);
      const externalFilePath = isExternal ? document.uri.fsPath : undefined;
      const relPath = isExternal
        ? externalFileToken(document.uri.fsPath)
        : toWorkspaceRelPath(document.uri, fallbackRoot);
      const fsKey = normalizeFsKey(document.uri.fsPath);

      if (sourceControlRedirect.isClosingDiff(fsKey)) {
        setTimeout(() => webviewPanel.dispose(), 0);
        return;
      }

      const fromSourceControl = sourceControlRedirect.consumeOpeningTarget(fsKey);

      // Redirect into active review session or an already-open tab for this file.
      // Files opened from outside Spec Explorer (such as agent chat, IDE Explorer, or Quick Open)
      // open in a new tab when not already open, even when single-tab reuse is enabled.
      const owner = isExternal || fromSourceControl ? undefined : reviewOwner;
      const shouldCompareExternal =
        !isExternal && relPath.toLowerCase().endsWith('.md') && externalMarkdownChanges.has(fsKey);
      if (owner && owner !== webviewPanel && tryRevealPanel(owner, undefined, false)) {
        const headingSlug = pendingHeadingByPath.get(fsKey) ?? null;
        pendingHeadingByPath.delete(fsKey);
        const compareOpts = shouldCompareExternal && externalMarkdownChanges.consume(fsKey)
          ? { compareHead: true }
          : undefined;
        postToSpec(owner, { type: 'switchFile', path: relPath, headingSlug, ...(compareOpts ? { opts: compareOpts } : {}) });
        setTimeout(() => webviewPanel.dispose(), 0);
        return;
      }

      if (!owner) {
        const alreadyOpen = specTabRegistry.findByFile(fsKey);
        if (alreadyOpen && aliveSpecPanels.has(alreadyOpen) && alreadyOpen !== webviewPanel && tryRevealPanel(alreadyOpen, undefined, false)) {
          const headingSlug = pendingHeadingByPath.get(fsKey) ?? null;
          pendingHeadingByPath.delete(fsKey);
          const compareOpts = fromSourceControl && !isExternal && relPath.toLowerCase().endsWith('.md')
            ? { compareHead: true }
            : shouldCompareExternal && externalMarkdownChanges.consume(fsKey)
              ? { compareHead: true }
              : undefined;
          if (headingSlug || compareOpts) {
            postToSpec(alreadyOpen, {
              type: 'switchFile',
              path: relPath,
              headingSlug,
              ...(compareOpts ? { opts: compareOpts } : {}),
            });
          }
          setTimeout(() => webviewPanel.dispose(), 0);
          return;
        }
      }

      openCustomEditorPanels.set(fsKey, webviewPanel);
      bindSpecBrowserWebview(
        context,
        webviewPanel,
        fallbackRoot,
        relPath,
        true,
        () => {
          if (openCustomEditorPanels.get(fsKey) === webviewPanel) {
            openCustomEditorPanels.delete(fsKey);
          }
        },
        externalFilePath,
        fsKey
      );
      if (fromSourceControl && !isExternal && relPath.toLowerCase().endsWith('.md')) {
        postToSpec(webviewPanel, {
          type: 'switchFile',
          path: relPath,
          headingSlug: null,
          opts: { compareHead: true },
        });
      }
    },
  };
  // Markdown opens here by default; HTML is opt-in through "Open With", hence the second view type.
  const specViewTypes = ['baSpecBrowser.editor', 'baSpecBrowser.htmlEditor'];
  for (const viewType of specViewTypes) {
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(viewType, specEditorProvider, {
        supportsMultipleEditorsPerDocument: false,
        webviewOptions: { retainContextWhenHidden: true },
      })
    );
  }

  // VS Code's own file-path breadcrumb bar sits above the viewer; hide it only while a viewer tab is active.
  const crumbState = 'baSpecBrowser.hiddenBreadcrumbs';
  const crumbs = () => vscode.workspace.getConfiguration('breadcrumbs');
  const breadcrumbToggle = createBreadcrumbToggle({
    featureOn: () => readSettings(context).autoHideBreadcrumbs !== false,
    viewerActive: () => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      if (input instanceof vscode.TabInputCustom && specViewTypes.includes(input.viewType)) return true;
      return input instanceof vscode.TabInputWebview && input.viewType.includes('baSpecBrowser.panel');
    },
    enabled: () => crumbs().get<boolean>('enabled', true),
    globalValue: () => crumbs().inspect<boolean>('enabled')?.globalValue,
    write: async (value) => {
      try {
        await crumbs().update('enabled', value, vscode.ConfigurationTarget.Global);
      } catch {
        // Ignore failures when user settings.json is read-only or managed by policy.
      }
    },
    saved: () => context.globalState.get<SavedBreadcrumb>(crumbState),
    save: (state) => context.globalState.update(crumbState, state),
  });
  const handledChatDiffTabs = new WeakSet<vscode.Tab>();
  async function maybeRedirectChatDiffTab() {
    const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
    if (!tab || handledChatDiffTabs.has(tab)) return;
    const input = tab.input;
    if (!(input instanceof vscode.TabInputTextDiff)) return;
    if (!isChatEditingDiffScheme(input.original.scheme)) return;
    if (input.modified.scheme !== 'file' || !input.modified.fsPath.toLowerCase().endsWith('.md')) return;
    const root = primaryRoot();
    const relPath = toWorkspaceRelPath(input.modified, root);
    if (!relPath) return;
    const target = resolveWorkspacePath(relPath, root);
    if (!target) return;
    handledChatDiffTabs.add(tab);

    let compareBaseText: string | undefined;
    try {
      const origDoc = await vscode.workspace.openTextDocument(input.original);
      compareBaseText = origDoc.getText();
    } catch {
      // Fall back to Git HEAD compare if the chat snapshot document cannot be read.
    }

    const fsKey = normalizeFsKey(target.resolved);
    externalMarkdownChanges.clear(fsKey);
    await openSpecFileInNewTab(context, target, relPath, null);
    const panel =
      (reviewOwner && aliveSpecPanels.has(reviewOwner) ? reviewOwner : undefined) ??
      specTabRegistry.findByFile(fsKey) ??
      getReusableSpecPanel(vscode.ViewColumn.One);
    if (panel) {
      postToSpec(panel, {
        type: 'switchFile',
        path: relPath,
        headingSlug: null,
        opts: compareBaseText !== undefined
          ? { compareHead: true, compareBaseText, compareLabel: 'Before AI edit' }
          : { compareHead: true },
      });
    }
  }

  const onTabChange = () => {
    syncActiveDefaultViewer();
    void breadcrumbToggle.sync();
    void maybeRedirectChatDiffTab();
    broadcastOpenTabsChanged();
  };
  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs(onTabChange),
    vscode.window.tabGroups.onDidChangeTabGroups(onTabChange),
    { dispose: () => void breadcrumbToggle.restore() }
  );
  syncBreadcrumbs = () => void breadcrumbToggle.sync(); // viewer settings panel toggles the feature
  void breadcrumbToggle.sync(); // also repairs a setting left off by a crash

  const sidebarRoot = primaryRoot;
  const openBoard = (scope: string) => {
    // The tab of the board, or else the page that a file click would reuse.
    const filePanel = isReuseSingleTabEnabled()
      ? getReusableSpecPanel(vscode.ViewColumn.One)
      : standalonePanel && getPanelViewColumn(standalonePanel) === vscode.ViewColumn.One
        ? standalonePanel
        : undefined;
    const panel = boardPanel ?? filePanel;
    pendingOpenBoard = scope;
    if (!panel || !tryRevealPanel(panel)) {
      openOrRevealPanel(context);
    } else if (specOutboxes.get(panel.webview)?.isReady()) {
      pendingOpenBoard = null;
      postToSpec(panel, { type: 'openBoard', scope });
    }
  };
  context.subscriptions.push(vscode.commands.registerCommand('baSpecBrowser.board', () => openBoard(':all')));
  specFilesView = registerSpecFilesView(context, {
    listTree: () => listWorkspaceTree(sidebarRoot()),
    listDir: (relPath) => listWorkspaceDir(relPath, sidebarRoot()),
    readMarkdownFiles: (relPaths) => readWorkspaceMarkdown(relPaths, sidebarRoot()),
    savedSpecs: () => savedSpecs,
    refreshFiles,
    openBoard,
    fileOp: runFileOp,
    addWorkspaceFolder: async () => {
      const selected = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: 'Add Folder to Workspace' });
      if (selected?.[0]) vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri: selected[0] });
    },
    removeWorkspaceFolder: (dirPath) => removeWorkspaceFolderByName(dirPath),
    openInBrowser: async (relPath, headingSlug, opts) => {
      const target = resolveWorkspacePath(relPath, sidebarRoot());
      if (!target) return;
      const fsKey = normalizeFsKey(target.resolved);
      if (opts?.compareHead) externalMarkdownChanges.clear(fsKey);
      await openSpecFileInNewTab(context, target, relPath, headingSlug, {
        preserveFocus: !headingSlug,
        inBoardTab: opts?.inBoardTab,
      });
      if (opts?.compareHead) {
        const panel =
          (reviewOwner && aliveSpecPanels.has(reviewOwner) ? reviewOwner : undefined) ??
          specTabRegistry.findByFile(fsKey) ??
          getReusableSpecPanel(vscode.ViewColumn.One);
        if (panel) postToSpec(panel, { type: 'switchFile', path: relPath, headingSlug, opts });
      }
    },
    openNativeDiff: (relPath) => openNativeDiffForPath(relPath, sidebarRoot()),
    getGitStatus: () => readWorkspaceGitStatus(sidebarRoot()),
    getGitSetupState: () => getGitSetupStateWorkspace(sidebarRoot()),
    initGitFolders: (paths, dontAskAgain) => initGitFoldersWorkspace(sidebarRoot(), paths, dontAskAgain),
    setGitSetupDontAsk: (value) =>
      Promise.resolve(extensionContextRef?.globalState.update(GIT_SETUP_DONT_ASK_KEY, value)).then(() => undefined),
    suggestCommitMessage: (repoRoot) => suggestCommitMessageWorkspace(sidebarRoot(), repoRoot),
    commitAndPush: (opts) => commitAndPushWorkspace(sidebarRoot(), opts),
    discardChanges: (relPath, repoRoot) => discardChangesWorkspace(sidebarRoot(), relPath, repoRoot),
    getFileMtimes: () => collectFileMtimes(sidebarRoot()),
    openInNewTab: async (relPath, headingSlug) => {
      const target = resolveWorkspacePath(relPath, sidebarRoot());
      if (target) await openSpecFileInNewTab(context, target, relPath, headingSlug, { forceNewTab: true });
    },
    getSettings: async () => {
      await settingsMigrationReady;
      return readSettings(context);
    },
    saveSettings: (settings) => saveUserSettings(context, settings),
    saveExpandedDirs: (dirs) => saveExpandedDirs(context, dirs, true),
    getWorkspaceRoot: () => sidebarRoot(),
    copyToClipboard: async (text) => {
      await vscode.env.clipboard.writeText(text);
    },
    showNotice: (message) => {
      if (message) void vscode.window.showInformationMessage(message);
    },
    onViewVisible: () => {
      ensureWorkspaceServicesStarted();
      if (gitStatusDirtyWhileHidden) {
        gitStatusDirtyWhileHidden = false;
        scheduleGitStatusBroadcast(primaryRoot());
      }
      if (!hasOpenSpecTab()) {
        openOrRevealPanel(context, undefined, { preserveFocus: true });
      }
    },
    getTheme: getIdeThemeKind,
    getReviewState: () => (reviewOwner ? (reviewSessions.get(reviewOwner) ?? REVIEW_INACTIVE) : REVIEW_INACTIVE),
    addFileNote: requestFileNote,
    searchInFolder: (relPath) => {
      const panelWasOpen = standalonePanel !== undefined && getPanelViewColumn(standalonePanel) === vscode.ViewColumn.One;
      pendingSearchFolder = relPath;
      openOrRevealPanel(context);
      if (panelWasOpen && standalonePanel) {
        pendingSearchFolder = null;
        postToSpec(standalonePanel, { type: 'searchInFolder', path: relPath });
      }
    },
  });

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.open', (uri?: vscode.Uri) => {
      openOrRevealPanel(context, uri);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.openInNewTab', async (uri?: vscode.Uri) => {
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!targetUri) {
        openOrRevealPanel(context);
        return;
      }
      await openUriInNewTab(context, targetUri);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.home', async (uri?: vscode.Uri) => {
      const targetUri =
        uri && uri.scheme === 'file' ? uri : getActiveEditorFileUri();
      if (targetUri && isPreviewableSpecFile(targetUri.fsPath)) {
        await openUriInNewTab(context, targetUri);
        return;
      }
      openNewHomePanel(context);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.focusMode', async (uri?: vscode.Uri) => {
      await vscode.commands.executeCommand('workbench.action.closeSidebar');
      openOrRevealPanel(context, uri);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.installDiagramSkill', async () => {
      await runDiagramSkillInstall(context, { force: true });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('baSpecBrowser.clearLocalData', async () => {
      const picked = await vscode.window.showWarningMessage(
        'Clear all Ultimate Spec Explorer local data (reviewed copies, undo history, access history, settings, and bookmarks)?',
        { modal: true },
        'Clear All Data'
      );
      if (picked !== 'Clear All Data') return;
      await clearAllLocalData(context);
      void vscode.window.showInformationMessage('Ultimate Spec Explorer local data cleared.');
    })
  );
}

export function deactivate(): Promise<void> {
  cachedCanSendToChatPromise = null;
  return Promise.all([reviewedCopies?.flush(), undoHistoryStore?.flush(), localHistoryStore?.flush()]).then(() => undefined);
}

/** Shown in place of an unloaded tab's page; the background avoids a flash on return. */
const UNLOADED_TAB_HTML =
  '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\';" />' +
  '<style>html,body{background:var(--vscode-editor-background);margin:0;}</style></head><body></body></html>';

function getWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const v = String(Date.now());
  const jsUri = `${webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'ui-core.js'))}?v=${v}`;
  const cssUri = `${webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'ui-core.css'))}?v=${v}`;
  const nonce = crypto.randomBytes(16).toString('base64');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}'; worker-src ${webview.cspSource} blob:; img-src ${webview.cspSource} data: blob:; frame-src 'self' data: blob:; font-src ${webview.cspSource} data:; media-src ${webview.cspSource} data: blob:; connect-src ${webview.cspSource} data: blob:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ultimate Spec Explorer</title>
  <style>html,body{background:var(--vscode-editor-background);margin:0;}</style>
  <link rel="stylesheet" href="${cssUri}" />
  <style id="sb-syntax-theme">${currentSyntaxCss()}</style>
</head>
<body>
  <div id="app"></div>
  <script type="module" nonce="${nonce}">
    import { mountSpecBrowser, showConfirmDialog } from '${jsUri}';

    const vscode = acquireVsCodeApi();
    let reqId = 0;
    const pending = new Map();
    const externalListeners = new Set();
    const switchFileListeners = new Set();
    const diagramSavedListeners = new Set();
    const themeChangedListeners = new Set();
    const fileActivityListeners = new Set();
    const fileActivityBatchListeners = new Set();
    const filesRewrittenListeners = new Set();
    const expandedDirsListeners = new Set();
    const addFileNoteListeners = new Set();
    const reviewNoticeListeners = new Set();
    const treeChangedListeners = new Set();
    const openTabsChangedListeners = new Set();
    const reviewedCopyListeners = new Set();
    const settingsChangedListeners = new Set();
    const accessHistoryChangedListeners = new Set();
    const searchInFolderListeners = new Set();
    const openBoardListeners = new Set();
    const trimMemoryListeners = new Set();
    const unloadRequestListeners = new Set();
    const tabVisibilityListeners = new Set();
    const gitStatusListeners = new Set();

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'response' && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.ok) resolve(msg.data);
        else reject(new Error(msg.error || 'Request failed'));
      } else if (msg.type === 'externalChange') {
        externalListeners.forEach((cb) => cb(msg));
      } else if (msg.type === 'fileActivity') {
        fileActivityListeners.forEach((cb) => cb(msg.path, msg.kind));
      } else if (msg.type === 'fileActivityBatch') {
        fileActivityBatchListeners.forEach((cb) => cb(msg.events, msg.changedDirs));
      } else if (msg.type === 'filesRewritten') {
        filesRewrittenListeners.forEach((cb) => cb(msg.paths));
      } else if (msg.type === 'gitStatusChanged') {
        gitStatusListeners.forEach((cb) => cb(msg.changes));
      } else if (msg.type === 'reviewedCopyChanged') {
        reviewedCopyListeners.forEach((cb) => cb(msg.path));
      } else if (msg.type === 'switchFile') {
        switchFileListeners.forEach((cb) => cb(msg.path, msg.headingSlug, msg.opts));
      } else if (msg.type === 'diagramSaved') {
        diagramSavedListeners.forEach((cb) => cb(msg.relativePath));
      } else if (msg.type === 'syntaxColors') {
        document.getElementById('sb-syntax-theme').textContent = msg.css || '';
      } else if (msg.type === 'themeChanged') {
        themeChangedListeners.forEach((cb) => cb(msg.theme));
      } else if (msg.type === 'settingsChanged') {
        settingsChangedListeners.forEach((cb) => cb(msg.settings));
      } else if (msg.type === 'accessHistoryChanged') {
        accessHistoryChangedListeners.forEach((cb) => cb(msg.entries));
      } else if (msg.type === 'searchInFolder') {
        searchInFolderListeners.forEach((cb) => cb(msg.path));
      } else if (msg.type === 'openBoard') {
        openBoardListeners.forEach((cb) => cb(msg.scope));
      } else if (msg.type === 'expandedDirs') {
        expandedDirsListeners.forEach((cb) => cb(msg.dirs));
      } else if (msg.type === 'addFileNote') {
        addFileNoteListeners.forEach((cb) => cb(msg.path, msg.anchor));
      } else if (msg.type === 'reviewNotice') {
        reviewNoticeListeners.forEach((cb) => cb(msg.path));
      } else if (msg.type === 'reload') {
        treeChangedListeners.forEach((cb) => cb());
      } else if (msg.type === 'openTabsChanged') {
        openTabsChangedListeners.forEach((cb) => cb());
      } else if (msg.type === 'trimMemory') {
        trimMemoryListeners.forEach((cb) => cb());
      } else if (msg.type === 'tabVisibility') {
        tabVisibilityListeners.forEach((cb) => cb(msg.visible));
      } else if (msg.type === 'unloadRequest') {
        if (unloadRequestListeners.size && [...unloadRequestListeners].every((cb) => cb())) {
          vscode.postMessage({ type: 'unloadReady' });
        }
      } else if (msg.type === 'confirmDialog') {
        const host = document.querySelector('.sb-root') || document.body;
        showConfirmDialog(host, msg.request).then((choice) =>
          vscode.postMessage({ type: 'confirmDialogResult', dialogId: msg.dialogId, choice })
        );
      }
    });

    function callHost(type, payload) {
      return new Promise((resolve, reject) => {
        const id = ++reqId;
        pending.set(id, { resolve, reject });
        vscode.postMessage({ type, id, ...(payload || {}) });
      });
    }

    function callBootstrap() {
      const delays = [1000, 2000, 4000, 8000];
      return new Promise((resolve, reject) => {
        let settled = false;
        let attempt = 0;
        let timer;
        const activeIds = new Set();
        const cleanup = () => {
          clearTimeout(timer);
          document.removeEventListener('visibilitychange', onRecover);
          window.removeEventListener('focus', onRecover);
          for (const id of activeIds) pending.delete(id);
          activeIds.clear();
        };
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          cleanup();
          fn(value);
        };
        const send = () => {
          if (settled) return;
          const id = ++reqId;
          activeIds.add(id);
          pending.set(id, {
            resolve: (data) => finish(resolve, data),
            reject: (err) => finish(reject, err),
          });
          vscode.postMessage({ type: 'getBootstrap', id });
          clearTimeout(timer);
          if (attempt < delays.length) {
            timer = setTimeout(send, delays[attempt]);
            attempt += 1;
          }
        };
        const onRecover = () => {
          if (!settled && document.visibilityState === 'visible') {
            send();
          }
        };
        document.addEventListener('visibilitychange', onRecover);
        window.addEventListener('focus', onRecover);
        send();
      });
    }

    function decodeBase64ToBytes(b64) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes;
    }

    const adapter = {
      capabilities: { gitHistory: true, gitFetch: false, gitPush: false, sidebarFileBrowser: true, hostShowsFilePath: true, openInTextEditor: true },
      git: {
        getLog: (relativePath, opts) => callHost('gitGetLog', { relativePath, skip: opts?.skip, limit: opts?.limit }),
        getSelectionLog: (relativePath, opts) =>
          callHost('gitGetSelectionLog', {
            relativePath,
            startLine: opts.startLine,
            endLine: opts.endLine,
            skip: opts.skip,
            limit: opts.limit,
          }),
        getFileAtCommit: (relativePath, hash) => callHost('gitGetFileAtCommit', { relativePath, hash }),
        getStatus: () => callHost('gitGetStatus'),
        getSetupState: () => callHost('gitGetSetupState'),
        initFolders: (paths, dontAskAgain) => callHost('gitInitFolders', { paths, dontAskAgain }),
        setSetupDontAsk: (value) => callHost('gitSetSetupDontAsk', { value }),
        onStatusChanged: (cb) => {
          gitStatusListeners.add(cb);
          return () => gitStatusListeners.delete(cb);
        },
        suggestCommitMessage: (repoRoot) => callHost('gitSuggestCommitMessage', { repoRoot }),
        commitAndPush: (opts) => callHost('gitCommitAndPush', opts),
        discardChanges: (path, repoRoot) => callHost('gitDiscardChanges', { path, repoRoot }),
      },
      gitComments: {
        getOrigin: (relativePath, commentId) => callHost('gitGetCommentOrigin', { relativePath, commentId }),
      },
      getReviewedCopy: (relativePath) => callHost('getReviewedCopy', { relativePath }),
      saveReviewedCopy: (relativePath, text) => callHost('saveReviewedCopy', { relativePath, text }),
      deleteReviewedCopy: (relativePath) => callHost('deleteReviewedCopy', { relativePath }),
      scanReviewedCopies: () => callHost('scanReviewedCopies'),
      onReviewedCopyChanged: (cb) => {
        reviewedCopyListeners.add(cb);
        return () => reviewedCopyListeners.delete(cb);
      },
      getBootstrap: () => callBootstrap(),
      getActivePath: () => callHost('getActivePath'),
      listTree: (rootPath) => callHost('listTree', { rootPath }),
      listDir: (relativePath) => callHost('listDir', { relativePath }),
      readFile: (relativePath) => callHost('readFile', { relativePath }),
      readMarkdownFiles: (relativePaths) => callHost('readMarkdownFiles', { relativePaths }),
      savedSpecs: {
        load: (setup, relativePaths) => callHost('loadSpecs', { setup, relativePaths }),
        save: (setup, files, found) => callHost('saveSpecs', { setup, files, found }),
      },
      refreshFiles: () => callHost('refreshFiles'),
      readTextFile: (relativePath, docRelativePath) => callHost('readTextFile', { relativePath, docRelativePath }),
      readBinary: (relativePath, docRelativePath) =>
        callHost('readBinary', { relativePath, docRelativePath }).then(decodeBase64ToBytes),
      getAssetUrl: (relativePath, docRelativePath) => callHost('getAssetUrl', { relativePath, docRelativePath }),
      getFileInfo: (relativePath, docRelativePath) => callHost('getFileInfo', { relativePath, docRelativePath }),
      openExternal: (relativePath, docRelativePath) => callHost('openExternal', { relativePath, docRelativePath }),
      saveFile: (relativePath, content) => callHost('saveFile', { relativePath, content }),
      openFile: (relativePath, opts) => callHost('openFile', { relativePath, headingSlug: opts?.headingSlug, boardScope: opts?.boardScope }),
      openInNewTab: (relativePath, headingSlug, docRelativePath) =>
        callHost('openInNewTab', { relativePath, headingSlug, docRelativePath }),
      consumeInitialHeading: (relativePath) => callHost('consumeInitialHeading', { relativePath }),
      openSourceFile: (relativePath, docRelativePath) => callHost('openSourceFile', { relativePath, docRelativePath }),
      readHtmlDiagrams: (docRelativePath, paths) => callHost('readHtmlDiagrams', { docRelativePath, paths }),
      saveHtmlDiagram: (docRelativePath, relativePath, html) => callHost('saveHtmlDiagram', { docRelativePath, relativePath, html }),
      exportHtmlFile: (suggestedFileName, html) => callHost('exportHtmlFile', { suggestedFileName, html }),
      pickHtmlFile: () => callHost('pickHtmlFile', {}),
      copyToClipboard: (text, label) => callHost('copyToClipboard', { text, label }),
      saveExportedFile: (filename, dataUrl) => callHost('saveExportedFile', { filename, dataUrl }),
      sendToChat: (payload) => callHost('sendToChat', payload),
      openMergeEditor: (relativePath) => callHost('openMergeEditor', { relativePath }),
      openNativeDiff: (relativePath) => callHost('openNativeDiff', { relativePath }),
      getFileMtimes: () => callHost('getFileMtimes'),
      getSettings: () => callHost('getSettings'),
      saveSettings: (settings) => callHost('saveSettings', { settings }),
      getAccessHistory: () => callHost('getAccessHistory'),
      saveAccessHistory: (entries) => callHost('saveAccessHistory', { entries }),
      getWorkspaceRoot: () => callHost('getWorkspaceRoot'),
      // An AbortSignal cannot be posted: it stays here and a cancel message carries the request's id.
      searchText: (query, opts) => {
        const signal = opts?.signal;
        const cancelled = () => new DOMException('Search cancelled', 'AbortError');
        if (signal?.aborted) return Promise.reject(cancelled());
        const result = callHost('searchText', {
          query,
          limit: opts?.limit,
          scope: opts?.scope,
          withinPath: opts?.withinPath,
        });
        if (!signal) return result;
        const requestId = reqId;
        const onAbort = () => {
          vscode.postMessage({ type: 'cancelSearch', requestId });
          pending.get(requestId)?.reject(cancelled());
          pending.delete(requestId);
        };
        signal.addEventListener('abort', onAbort, { once: true });
        return result.finally(() => signal.removeEventListener('abort', onAbort));
      },
      revealFolder: (relativePath) => callHost('revealFolder', { relativePath }),
      onSettingsChanged: (cb) => {
        settingsChangedListeners.add(cb);
        return () => settingsChangedListeners.delete(cb);
      },
      onAccessHistoryChanged: (cb) => {
        accessHistoryChangedListeners.add(cb);
        return () => accessHistoryChangedListeners.delete(cb);
      },
      onSearchInFolder: (cb) => {
        searchInFolderListeners.add(cb);
        callHost('takePendingSearchFolder').then((folder) => { if (folder) cb(folder); }, () => {});
        return () => searchInFolderListeners.delete(cb);
      },
      onOpenBoard: (cb) => {
        openBoardListeners.add(cb);
        callHost('takePendingOpenBoard').then((scope) => { if (typeof scope === 'string') cb(scope); }, () => {});
        return () => openBoardListeners.delete(cb);
      },
      onTrimMemory: (cb) => {
        trimMemoryListeners.add(cb);
        return () => trimMemoryListeners.delete(cb);
      },
      onTabVisibility: (cb) => {
        tabVisibilityListeners.add(cb);
        return () => tabVisibilityListeners.delete(cb);
      },
      onUnloadRequest: (cb) => {
        unloadRequestListeners.add(cb);
        return () => unloadRequestListeners.delete(cb);
      },
      getTheme: () => callHost('getTheme'),
      onExternalChange: (cb) => {
        externalListeners.add(cb);
        return () => externalListeners.delete(cb);
      },
      onFileActivity: (cb) => {
        fileActivityListeners.add(cb);
        return () => fileActivityListeners.delete(cb);
      },
      onFileActivityBatch: (cb) => {
        fileActivityBatchListeners.add(cb);
        return () => fileActivityBatchListeners.delete(cb);
      },
      onSwitchFile: (cb) => {
        switchFileListeners.add(cb);
        return () => switchFileListeners.delete(cb);
      },
      onDiagramSaved: (cb) => {
        diagramSavedListeners.add(cb);
        return () => diagramSavedListeners.delete(cb);
      },
      onThemeChanged: (cb) => {
        themeChangedListeners.add(cb);
        return () => themeChangedListeners.delete(cb);
      },
      onExpandedDirsChanged: (cb) => {
        expandedDirsListeners.add(cb);
        return () => expandedDirsListeners.delete(cb);
      },
      reviewStateChanged: (state) => void callHost('reviewStateChanged', { state }),
      // VS Code unloads hidden tabs: the tab's state is kept here and the host is told when the page is ready again.
      getViewState: () => (vscode.getState() || {}).view,
      saveViewState: (view) => vscode.setState({ ...(vscode.getState() || {}), view }),
      loadUndoHistory: (relativePath) => callHost('loadUndoHistory', { relativePath }),
      saveUndoHistory: (relativePath, snapshot) => callHost('saveUndoHistory', { relativePath, snapshot }),
      loadUndoWindow: (relativePath, opts) => callHost('loadUndoWindow', { relativePath, opts }),
      saveUndoWindow: (relativePath, window) => callHost('saveUndoWindow', { relativePath, window }),
      openExternalUrl: (url) => callHost('openExternalUrl', { url }),
      clearAllLocalData: () => callHost('clearAllLocalData'),
      dirtyStateChanged: (state) => vscode.postMessage({ type: 'dirtyStateChanged', ...state }),
      viewReady: () => vscode.postMessage({ type: 'viewReady' }),
      saveReviewSnip: (fileName, pngBase64) => callHost('saveReviewSnip', { fileName, pngBase64 }),
      savePastedAsset: (docRelativePath, fileName, base64) =>
        callHost('savePastedAsset', { docRelativePath, fileName, base64 }),
      clearReviewSnips: () => callHost('clearReviewSnips'),
      onAddFileNoteRequest: (cb) => {
        addFileNoteListeners.add(cb);
        return () => addFileNoteListeners.delete(cb);
      },
      onReviewNotice: (cb) => {
        reviewNoticeListeners.add(cb);
        return () => reviewNoticeListeners.delete(cb);
      },
      fileOp: (op) => callHost('fileOp', { op }),
      getOpenTabs: () => callHost('getOpenTabs'),
      switchToTab: (tabId) => callHost('switchToTab', { tabId }),
      closeTab: (tabId) => callHost('closeTab', { tabId }),
      addWorkspaceFolder: () => callHost('addWorkspaceFolder'),
      removeWorkspaceFolder: (dirPath) => callHost('removeWorkspaceFolder', dirPath ? { dirPath } : {}),
      onFilesRewritten: (cb) => {
        filesRewrittenListeners.add(cb);
        return () => filesRewrittenListeners.delete(cb);
      },
      onTreeChanged: (cb) => {
        treeChangedListeners.add(cb);
        return () => treeChangedListeners.delete(cb);
      },
      onOpenTabsChanged: (cb) => {
        openTabsChangedListeners.add(cb);
        return () => openTabsChangedListeners.delete(cb);
      }
    };

    mountSpecBrowser(document.getElementById('app'), adapter);
  </script>
</body>
</html>`;
}
