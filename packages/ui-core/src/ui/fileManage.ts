import type { FileOp, FileOpResult } from '../adapter.ts';
import { bytesToBase64 } from '../base64.ts';
import {
  TREE_BASE_PAD,
  TREE_ICON,
  TREE_INDENT,
  getFileTreeIconName,
  iconSvg,
  type IconName,
} from './icons.ts';

/**
 * File management for the shared file browser: multi-select, right-click
 * menu, keyboard shortcuts, drag and drop (inside the list and from the
 * computer), paste of files copied on the computer, and renaming / creating in place. The host does the real work
 * (and asks before deleting or updating links); this is only the UI.
 */

const DRAG_TYPE = 'application/x-spec-browser-paths';
const AUTO_EXPAND_MS = 600;
const DRAG_SCROLL_EDGE_PX = 48;
const DRAG_SCROLL_MAX_PX = 14;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

/** Vertical scroll delta (px per frame) when dragging near the top or bottom edge of the file tree. */
export function dragScrollStep(
  clientY: number,
  rect: { top: number; bottom: number },
  stickyHeight = 0
): number {
  const height = rect.bottom - rect.top;
  if (height <= 0 || !Number.isFinite(clientY)) return 0;
  const sticky = Math.max(0, stickyHeight);
  const rawTopEdge = rect.top + sticky + DRAG_SCROLL_EDGE_PX;
  const rawBottomEdge = rect.bottom - DRAG_SCROLL_EDGE_PX;
  const mid = rect.top + height / 2;
  const topEdge = rawTopEdge >= rawBottomEdge ? Math.min(rawTopEdge, mid) : rawTopEdge;
  const bottomEdge = rawTopEdge >= rawBottomEdge ? Math.max(rawBottomEdge, mid) : rawBottomEdge;
  if (clientY < topEdge) {
    const ratio = Math.min(1, Math.max(0.2, (topEdge - clientY) / DRAG_SCROLL_EDGE_PX));
    return -Math.round(DRAG_SCROLL_MAX_PX * ratio);
  }
  if (clientY > bottomEdge) {
    const ratio = Math.min(1, Math.max(0.2, (clientY - bottomEdge) / DRAG_SCROLL_EDGE_PX));
    return Math.round(DRAG_SCROLL_MAX_PX * ratio);
  }
  return 0;
}

export function parentDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : '';
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Relative path from a folder to a target ('' = root), always with './' or '../'. */
export function relativePath(fromDir: string, target: string): string {
  const from = fromDir ? fromDir.split('/') : [];
  const to = target.split('/');
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  const up = from.length - i;
  const rest = to.slice(i).join('/');
  return up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`;
}

/**
 * "Copy relative path": a Markdown link from the open file's folder, ready to
 * paste into that spec. Images become image embeds.
 */
export function markdownLinkFor(target: string, openFile: string): string {
  const name = baseName(target);
  const href = encodeURI(relativePath(parentDir(openFile), target));
  return `${IMAGE_FILE.test(target) ? '!' : ''}[${name}](${href})`;
}

/**
 * Workspace-root-relative Markdown link for sidebar "Cite to AI", independent
 * of whichever file is currently open.
 */
export function workspaceMarkdownLink(target: string, heading?: { text: string; slug: string }): string {
  if (!heading) return `[${baseName(target)}](${encodeURI(target)})`;
  // Brackets in the heading would end the link text.
  return `[${heading.text.replace(/[[\]]/g, '')}](${encodeURI(target)}#${encodeURI(heading.slug)})`;
}

/**
 * Convert a workspace root and workspace-relative path into a `file://` URI
 * for IDE drop targets (VS Code, Cursor, Kiro, Antigravity). Returns null when
 * `workspaceRoot` is not an absolute filesystem path (for example, in the web app).
 */
export function toFileUri(workspaceRoot: string, relPath: string): string | null {
  if (!workspaceRoot) return null;
  const root = workspaceRoot.replace(/\\/g, '/');
  const rel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const encodeSegments = (pathStr: string) =>
    pathStr
      .split('/')
      .filter((s) => s.length > 0)
      .map((s) => encodeURIComponent(s))
      .join('/');

  // Windows UNC path: //server/share/...
  if (root.startsWith('//')) {
    const rest = root.slice(2).replace(/\/+$/, '');
    const slashIdx = rest.indexOf('/');
    const host = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
    if (!host) return null;
    const sharePart = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);
    const combined = [sharePart, rel].filter(Boolean).join('/');
    const encoded = encodeSegments(combined);
    return encoded ? `file://${host}/${encoded}` : `file://${host}`;
  }

  // Windows drive path: C:/... or C:
  if (/^[A-Za-z]:(?:\/|$)/.test(root)) {
    const drive = root.slice(0, 2);
    const rest = root.slice(2).replace(/^\/+|\/+$/g, '');
    const combined = [rest, rel].filter(Boolean).join('/');
    const encoded = encodeSegments(combined);
    return encoded ? `file:///${drive}/${encoded}` : `file:///${drive}/`;
  }

  // POSIX absolute path: /...
  if (root.startsWith('/')) {
    const rest = root.replace(/^\/+|\/+$/g, '');
    const combined = [rest, rel].filter(Boolean).join('/');
    const encoded = encodeSegments(combined);
    return encoded ? `file:///${encoded}` : 'file:///';
  }

  return null;
}

/**
 * Parse an RFC 2483 `text/uri-list` payload into `file://` URIs, skipping blank
 * lines, `#` comments, and non-file schemes.
 */
export function parseFileUriList(raw: string): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^file:\/\//i.test(trimmed)) out.push(trimmed);
  }
  return out;
}

/** Checks a typed file or folder name; returns a problem to show, or null. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Type a name';
  if (n === '.' || n === '..' || /[\\/:*?"<>|]/.test(n)) return 'A name cannot contain \\ / : * ? " < > |';
  return null;
}

const MENU_MARGIN = 4;

/**
 * Where a right-click menu goes inside its box (all values in box coordinates).
 * Below-right of the pointer when it fits; otherwise flipped above and/or to the left.
 * If it fits neither way on an axis it is clamped inside the box, and `maxHeight` is set
 * when it is taller than the box so it scrolls.
 */
export function placeMenu(a: { x: number; y: number; w: number; h: number; boxW: number; boxH: number }): {
  left: number;
  top: number;
  maxHeight?: number;
} {
  const m = MENU_MARGIN;
  const axis = (p: number, size: number, box: number) => {
    if (p + size <= box - m) return p;
    if (p - size >= m) return p - size;
    return Math.max(m, box - size - m);
  };
  const maxH = a.boxH - 2 * m;
  const h = Math.min(a.h, maxH);
  return {
    left: axis(a.x, a.w, a.boxW),
    top: axis(a.y, h, a.boxH),
    maxHeight: a.h > maxH ? Math.max(0, maxH) : undefined,
  };
}

export type FileMenuAction =
  | 'openInNewTab'
  | 'openWith'
  | 'newFile'
  | 'newFolder'
  | 'addFiles'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'copyPath'
  | 'copyRelativePath'
  | 'bookmark'
  | 'searchFolder'
  | 'openAsSpecs'
  | 'openAsSpecsAsk'
  | 'setUpAsSpecs'
  | 'showAllSpecs'
  | 'lookForSpecs'
  | 'lookForSpecsAgain'
  | 'splitFolder'
  | 'removeWorkspaceFolder'
  | 'initGit'
  | 'reveal'
  | 'rename'
  | 'delete'
  | 'hideFromView'
  | 'unhideFromView';

/** What the folder menu offers for specs; `looking` changes in place when the search ends. */
export type SpecsMenuState = 'open' | 'ask' | 'setup' | 'showAll' | 'looking' | 'failed' | 'look';

const SPECS_ITEMS: Record<SpecsMenuState | 'none', { label: string; icon: IconName }> = {
  open: { label: 'Open as Specs', icon: 'blocks' },
  ask: { label: 'Open as Specs…', icon: 'blocks' },
  setup: { label: 'Set Up as Specs…', icon: 'blocks' },
  showAll: { label: 'Show All Specs', icon: 'blocks' },
  look: { label: 'Look for Specs', icon: 'search' },
  failed: { label: 'Look for Specs Again', icon: 'reopen' },
  looking: { label: 'Looking for specs…', icon: 'blocks' },
  none: { label: 'No specs found', icon: 'blocks' },
};

export interface FileManageContext {
  doc: Document;
  /** The file browser element (menus are placed inside it). */
  hostEl: HTMLElement;
  treeEl: HTMLElement;
  /** Optional second split folder pane; enables drag-and-drop moves and copies across panes. */
  splitTreeEl?: HTMLElement | null;
  getSplitDir?: () => string;
  fileOp(op: FileOp): Promise<FileOpResult>;
  /** Selected file and folder paths (read by the tree when it renders). */
  selection: Set<string>;
  activePath(): string;
  render(): void;
  reload(): Promise<void>;
  isExpanded(dirPath: string): boolean;
  expandDir(dirPath: string): void;
  open(path: string): void;
  /** Open a file in a new tab (falls back to `open` when omitted). */
  openInNewTab?(path: string): void;
  /** Bookmark a file or folder from the tree context menu. */
  onBookmark?: (path: string, kind: 'file' | 'dir') => void;
  /** Limit the address-bar search to a folder. */
  onSearchFolder?: (dirPath: string) => void;
  /** Open a folder in a split pane inside the sidebar. */
  onSplitFolder?: (dirPath: string) => void;
  /** Remove a root parent folder from the workspace. */
  onRemoveWorkspaceFolder?: (dirPath: string) => void;
  isDirGitTracked?: (dirPath: string) => boolean;
  onInitGit?: (dirPath: string) => void;
  /** Check whether a path is currently hidden by the user. */
  isPathHidden?: (path: string) => boolean;
  /** Toggle whether a file or folder is hidden from the sidebar view. */
  onToggleHide?: (path: string) => void;
  /** Delegate the right-click menu to VS Code's native `webview/context` menu. */
  nativeContextMenu?: boolean;
  /** Whether OS reveal ("Reveal in File Explorer / Finder") is supported. Defaults to true. */
  canReveal?: boolean;
  /** A file or folder was dragged out of the list, and nothing took it. */
  onDragOut?: (path: string) => void;
  /** Absolute workspace root path on disk, used to emit file:// URIs on drag. */
  getWorkspaceRoot?: () => string;
  /** Folder currently shown in folder browser mode ('' in regular mode or at workspace root). */
  getCurrentDir?: () => string;
  /** True when folder browser (drill-down) mode is active. */
  isDrillDown?: () => boolean;
  /** Surface a short status or error message to the user. */
  showNotice?: (message: string) => void;
  /** Rows of the Specs section are board items: nothing can be created, moved, renamed or deleted there. */
  specTreeEl?: HTMLElement | null;
  /** The whole section: its keys and drops never act on files. */
  specSectionEl?: HTMLElement | null;
  /** Null: the folder has no specs. Only looks up what is in memory. */
  specsMenu?: (dirPath: string) => SpecsMenuState | null;
  onSpecsMenu?: (state: SpecsMenuState, dirPath: string) => void;
  /** False: the split view is not available. */
  canSplit?: () => boolean;
  /** No drag and drop: rows do not move and files from the computer are not taken. */
  noDrag?: boolean;
  /** The folder of the column under a right-click on empty space. */
  dirAt?: (target: EventTarget | null) => string;
  /** The area the menu must stay in. Default: the host element. */
  menuBounds?: () => { left: number; top: number; width: number; height: number };
}

export interface FileManageController {
  /** The search for specs ended or failed: update a waiting row in the open menu. */
  syncSpecsMenu(): void;
  /** Click on a row: true when it was a selection click (do not open). */
  handleClick(e: MouseEvent): boolean;
  /** True while a name is being typed (the tree must not re-render). */
  isEditing(): boolean;
  /** Keyboard focus moved to a row: select it, unless it is already part of the selection. */
  selectRow(target: EventTarget | null): void;
  /** Run a context menu action (used by VS Code's native `webview/context` commands). */
  runMenuAction(action: FileMenuAction, targetPath?: string | null): void;
  /** Remove the menu and the listeners on the page, for a list that goes away. */
  destroy(): void;
}

type Row = { el: HTMLElement; path: string; isDir: boolean };

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl+';
const REVEAL_LABEL = isMac
  ? 'Reveal in Finder'
  : typeof navigator !== 'undefined' && /Win/.test(navigator.platform || navigator.userAgent)
    ? 'Reveal in File Explorer'
    : 'Reveal in File Manager';

function rowOf(target: EventTarget | null): Row | null {
  const el = (target as HTMLElement | null)?.closest?.(
    '.sb-tree-item[data-toggle-dir], .sb-tree-item[data-open-path]'
  ) as HTMLElement | null;
  if (!el) return null;
  const isDir = el.dataset.toggleDir !== undefined;
  return { el, path: (isDir ? el.dataset.toggleDir : el.dataset.openPath) ?? '', isDir };
}

/** The file or folder behind a Specs row (groups have none). */
function specRowOf(target: EventTarget | null): Row | null {
  const el = (target as HTMLElement | null)?.closest?.('.sb-tree-item[data-spec-path]') as HTMLElement | null;
  return el ? { el, path: el.dataset.specPath ?? '', isDir: el.dataset.specDir !== undefined } : null;
}

function crumbRowOf(target: EventTarget | null): Row | null {
  const el = (target as HTMLElement | null)?.closest?.('.sb-fb-drill-crumb[data-drill-nav]') as HTMLElement | null;
  const nav = el?.dataset.drillNav;
  if (!el || !nav) return null;
  return { el, path: nav, isDir: true };
}

function menuRowOf(target: EventTarget | null): Row | null {
  return rowOf(target) ?? crumbRowOf(target);
}

/** The folder is one the user added to the workspace (the host marks its tree node). */
const isWorkspaceRoot = (row: Row) => row.el.dataset.workspaceRoot !== undefined;

const targetDirOf = (row: Row | null) => (row ? (row.isDir ? row.path : parentDir(row.path)) : '');

async function fileToBase64(file: File): Promise<string> {
  return bytesToBase64(new Uint8Array(await file.arrayBuffer()));
}

export interface DropFsEntry {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly name: string;
  file?(success: (file: File) => void, error?: (err: unknown) => void): void;
  createReader?(): {
    readEntries(success: (entries: DropFsEntry[]) => void, error?: (err: unknown) => void): void;
  };
}

export interface SyncDropPayload {
  entries: DropFsEntry[];
  plainFiles: File[];
  uris: string[];
}

/**
 * Snapshot all OS file sources synchronously during the `drop` or `paste` event before any
 * `await`, because Chromium clears `DataTransferItemList` after dispatch.
 */
export function collectDropPayload(dt: DataTransfer): SyncDropPayload {
  const rawUriList = dt.getData?.('text/uri-list') || dt.getData?.('application/vnd.code.uri-list') || '';
  const uris = parseFileUriList(rawUriList);
  const entries: DropFsEntry[] = [];
  const plainFiles: File[] = [];

  const fileItems = dt.items ? Array.from(dt.items).filter((item) => item.kind === 'file') : [];
  if (fileItems.length > 0) {
    for (const item of fileItems) {
      const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => DropFsEntry | null }).webkitGetAsEntry?.();
      if (entry) {
        entries.push(entry);
        continue;
      }
      const file = item.getAsFile?.();
      if (file) plainFiles.push(file);
    }
  } else {
    plainFiles.push(...Array.from(dt.files ?? []));
  }

  return { entries, plainFiles, uris };
}

function readAllDirectoryEntries(entry: DropFsEntry): Promise<DropFsEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = entry.createReader?.();
    if (!reader) return resolve([]);
    const out: DropFsEntry[] = [];
    const nextBatch = () => {
      reader.readEntries(
        (batch) => {
          if (!batch.length) return resolve(out);
          out.push(...batch);
          nextBatch();
        },
        (err) => reject(err)
      );
    };
    nextBatch();
  });
}

function readEntryFile(entry: DropFsEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!entry.file) return reject(new Error(`Cannot read dropped file "${entry.name}"`));
    entry.file(resolve, reject);
  });
}

/** Recursively expand dropped file and folder entries into relative paths. */
export async function resolveDroppedItems(
  entries: DropFsEntry[],
  plainFiles: File[]
): Promise<{ files: { name: string; file: File }[]; dirs: string[] }> {
  const files: { name: string; file: File }[] = [];
  const dirs: string[] = [];

  async function walk(entry: DropFsEntry, prefix: string): Promise<void> {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      dirs.push(rel);
      const children = await readAllDirectoryEntries(entry);
      for (const child of children) {
        await walk(child, rel);
      }
      return;
    }
    if (entry.isFile) {
      const file = await readEntryFile(entry);
      files.push({ name: rel, file });
    }
  }

  for (const entry of entries) {
    await walk(entry, '');
  }
  for (const file of plainFiles) {
    files.push({ name: file.name, file });
  }
  return { files, dirs };
}

export function attachFileManagement(ctx: FileManageContext): FileManageController {
  const { doc, treeEl, selection } = ctx;
  let anchor = '';
  let editing = false;
  let emptyDir = '';
  const gone = new AbortController();
  const { signal } = gone;
  let dragPaths: string[] = [];

  // ---- busy bar: thin sliding bar at the top of the tree while any operation is pending ----

  const busyEl = doc.createElement('div');
  busyEl.className = 'sb-fb-busy';
  busyEl.setAttribute('role', 'progressbar');
  busyEl.setAttribute('aria-label', 'Working');
  busyEl.hidden = true;
  busyEl.innerHTML = '<div class="sb-fb-busy-bar"></div>';
  (treeEl.parentElement ?? ctx.hostEl).appendChild(busyEl);
  let pending = 0;

  function fileOp(op: FileOp): Promise<FileOpResult> {
    pending++;
    busyEl.hidden = false;
    const done = () => {
      if (--pending <= 0) {
        pending = 0;
        busyEl.hidden = true;
      }
    };
    let p: Promise<FileOpResult>;
    try {
      p = ctx.fileOp(op);
    } catch (err) {
      done();
      throw err;
    }
    p.then(done, done);
    return p;
  }

  // ---- selection ------------------------------------------------------------

  const visibleRows = (root: HTMLElement = treeEl): Row[] =>
    Array.from(
      root.querySelectorAll<HTMLElement>('.sb-tree-item[data-toggle-dir], .sb-tree-item[data-open-path]')
    ).map((el) => rowOf(el) as Row);

  function select(paths: string[]) {
    selection.clear();
    paths.forEach((p) => selection.add(p));
    anchor = paths[paths.length - 1] ?? '';
    syncSelectionClasses();
  }

  function syncSelectionClasses() {
    const roots = ctx.splitTreeEl ? [treeEl, ctx.splitTreeEl] : [treeEl];
    for (const root of roots) {
      const els = Array.from(
        root.querySelectorAll<HTMLElement>('.sb-tree-item[data-toggle-dir], .sb-tree-item[data-open-path]')
      );
      for (const el of els) {
        const row = rowOf(el);
        if (!row) continue;
        row.el.classList.toggle('is-selected', selection.has(row.path));
        row.el.setAttribute('aria-selected', String(selection.has(row.path)));
      }
    }
  }

  /** The rows an action applies to: the selection when the row is in it, else that row. */
  const specTreeEl = ctx.specTreeEl ?? null;
  const inSpecs = (target: EventTarget | Node | null) => Boolean(ctx.specSectionEl?.contains?.(target as Node | null));
  const pathsFor = (row: Row) => (selection.has(row.path) && !inSpecs(row.el) ? [...selection] : [row.path]);

  function handleClick(e: MouseEvent): boolean {
    const row = rowOf(e.target);
    if (!row) {
      if ((e.target as HTMLElement).closest('.sb-tree-item')) return false;
      select([]);
      return false;
    }
    if (doc.activeElement !== row.el && !row.el.contains(doc.activeElement)) {
      row.el.focus?.({ preventScroll: true });
    }
    if (e.metaKey || e.ctrlKey) {
      if (selection.has(row.path)) selection.delete(row.path);
      else selection.add(row.path);
      anchor = row.path;
      syncSelectionClasses();
      return true;
    }
    if (e.shiftKey && anchor) {
      // The range runs over the rows of the pane that was clicked.
      const pane = ctx.splitTreeEl?.contains(row.el) ? ctx.splitTreeEl : treeEl;
      const rows = visibleRows(pane).map((r) => r.path);
      const a = rows.indexOf(anchor);
      const b = rows.indexOf(row.path);
      if (a !== -1 && b !== -1) {
        selection.clear();
        rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((p) => selection.add(p));
        syncSelectionClasses();
        return true;
      }
    }
    select([row.path]);
    return false;
  }

  function selectRow(target: EventTarget | null) {
    const row = rowOf(target);
    if (row && !selection.has(row.path)) select([row.path]);
  }

  // ---- running operations -----------------------------------------------------

  async function run(op: FileOp, after?: (paths: string[]) => void) {
    const result = await fileOp(op).catch(() => ({ paths: [] as string[] }));
    await ctx.reload();
    if (result.paths.length) {
      if (!ctx.isDrillDown?.()) {
        result.paths.forEach((p) => {
          const dir = parentDir(p);
          if (dir && !ctx.isExpanded(dir)) ctx.expandDir(dir);
        });
      }
      select(result.paths);
      after?.(result.paths);
    }
  }

  const copyRelative = (paths: string[]) =>
    void fileOp({ op: 'copyText', text: paths.map((p) => markdownLinkFor(p, ctx.activePath())).join('\n') });

  // ---- typing a name in place -----------------------------------------------

  function nameInput(initial: string, onDone: (value: string | null) => void): HTMLInputElement {
    const input = doc.createElement('input');
    input.className = 'sb-fb-name-input';
    input.type = 'text';
    input.value = initial;
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Name');
    let finished = false;
    const finish = (value: string | null) => {
      if (finished) return;
      finished = true;
      editing = false;
      onDone(value);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        const problem = nameProblem(input.value);
        if (problem) {
          input.setCustomValidity(problem);
          input.reportValidity();
          return;
        }
        finish(input.value.trim());
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
      } else {
        input.setCustomValidity('');
      }
    });
    input.addEventListener('blur', () => finish(nameProblem(input.value) ? null : input.value.trim()));
    for (const type of ['click', 'mousedown', 'dblclick', 'contextmenu']) {
      input.addEventListener(type, (e) => e.stopPropagation());
    }
    return input;
  }

  function focusName(input: HTMLInputElement, isDir: boolean) {
    input.focus();
    const dot = input.value.lastIndexOf('.');
    input.setSelectionRange(0, !isDir && dot > 0 ? dot : input.value.length);
  }

  function startRename(target: Row) {
    // The list may have been drawn again while the menu was open.
    const row = target.el.isConnected === false ? findRowByPath(target.path) : target;
    if (!row) return;
    const isCrumb = row.el.classList.contains('sb-fb-drill-crumb');
    const label = row.el.querySelector('.sb-tree-item-label') as HTMLElement | null;
    if (!label && !isCrumb) return;
    editing = true;
    row.el.draggable = false;
    const oldName = baseName(row.path);
    const input = nameInput(oldName, (value) => {
      if (isCrumb) {
        input.remove();
        row.el.hidden = false;
      }
      if (!value || value === oldName) {
        ctx.render();
        return;
      }
      void run({ op: 'rename', path: row.path, newName: value });
    });
    if (isCrumb) {
      row.el.hidden = true;
      row.el.after(input);
    } else {
      label!.replaceChildren(input);
    }
    focusName(input, row.isDir);
  }

  let lastContextPane: HTMLElement | null = null;
  let lastMenuTriggerEl: HTMLElement | null = null;

  const targetDirForPane = (row: Row | null, pane: HTMLElement | null = lastContextPane): string => {
    if (row) return targetDirOf(row);
    if (pane && pane === ctx.splitTreeEl) return ctx.getSplitDir?.() ?? '';
    return ctx.dirAt ? emptyDir : '';
  };

  function findCreateTarget(dir: string, preferredRoot: HTMLElement | null): { container: HTMLElement; dirRow: HTMLElement | null } | null {
    const roots: HTMLElement[] = [];
    if (preferredRoot) roots.push(preferredRoot);
    if (!roots.includes(treeEl)) roots.push(treeEl);
    if (ctx.splitTreeEl && !roots.includes(ctx.splitTreeEl)) roots.push(ctx.splitTreeEl);

    if (!dir) {
      for (const root of roots) {
        const inner = root.querySelector('.sb-tree-inner') as HTMLElement | null;
        if (inner) return { container: inner, dirRow: null };
      }
      return null;
    }

    for (const root of roots) {
      const escaped = CSS.escape(dir);
      const children = root.querySelector(`.sb-tree-children[data-dir-children="${escaped}"]`) as HTMLElement | null;
      if (children) {
        const dirRow = root.querySelector(`.sb-tree-dir[data-toggle-dir="${escaped}"]`) as HTMLElement | null;
        return { container: children, dirRow };
      }
      if (root === ctx.splitTreeEl && ctx.getSplitDir?.() === dir) {
        const inner = root.querySelector('.sb-tree-inner') as HTMLElement | null;
        if (inner) return { container: inner, dirRow: null };
      }
      if (root === treeEl && ctx.isDrillDown?.() && ctx.getCurrentDir?.() === dir) {
        const inner = root.querySelector('.sb-tree-inner') as HTMLElement | null;
        if (inner) return { container: inner, dirRow: null };
      }
    }
    return null;
  }

  function startCreate(dir: string, kind: 'file' | 'folder', preferredRoot: HTMLElement | null = lastContextPane) {
    const inSplitRoot = Boolean(preferredRoot && preferredRoot === ctx.splitTreeEl && ctx.getSplitDir?.() === dir);
    const inDrillRoot = Boolean(ctx.isDrillDown?.() && ctx.getCurrentDir?.() === dir);
    if (dir && !inSplitRoot && !inDrillRoot && !ctx.isExpanded(dir)) ctx.expandDir(dir);
    else ctx.render();
    const target = findCreateTarget(dir, preferredRoot);
    if (!target) return;
    const { container, dirRow } = target;
    const depth = dirRow ? Number(dirRow.style.getPropertyValue('--sb-depth') || 0) + 1 : 0;
    const row = doc.createElement('div');
    row.className = 'sb-tree-item sb-fb-new-row';
    row.style.paddingLeft = `calc(${TREE_BASE_PAD}px + ${depth} * var(--sb-indent, ${TREE_INDENT}px))`;
    row.style.setProperty('--sb-depth', String(depth));
    const icon = kind === 'folder' ? 'folder' : getFileTreeIconName('new.md');
    row.innerHTML = `<span class="sb-tree-type-icon" aria-hidden="true">${iconSvg(icon, TREE_ICON)}</span><span class="sb-tree-item-label"></span>`;
    editing = true;
    const input = nameInput('', (value) => {
      if (!value) {
        row.remove();
        ctx.render();
        return;
      }
      const finish = () => row.remove();
      if (kind === 'folder') {
        void run({ op: 'newFolder', dir, name: value }, ([p]) => {
          finish();
          ctx.expandDir(p);
        });
      } else {
        void run({ op: 'newFile', dir, name: value }, ([p]) => {
          finish();
          ctx.open(p);
        });
      }
    });
    input.placeholder = kind === 'folder' ? 'Folder name' : 'File name (.md added if none)';
    row.querySelector('.sb-tree-item-label')?.append(input);
    container.prepend(row);
    input.focus();
  }

  // ---- actions (shared by the menu and the keyboard) --------------------------

  const actions = {
    openInNewTab: (row: Row) => {
      if (row.isDir) return;
      if (ctx.openInNewTab) ctx.openInNewTab(row.path);
      else ctx.open(row.path);
    },
    openWith: (row: Row) => {
      if (!row.isDir) void fileOp({ op: 'openWith', path: row.path });
    },
    newFile: (row: Row | null) => startCreate(targetDirForPane(row), 'file'),
    newFolder: (row: Row | null) => startCreate(targetDirForPane(row), 'folder'),
    addFiles: (row: Row | null) => void run({ op: 'pickImport', targetDir: targetDirForPane(row) }),
    cut: (row: Row) => void fileOp({ op: 'clipboard', paths: pathsFor(row), cut: true }),
    copy: (row: Row) => void fileOp({ op: 'clipboard', paths: pathsFor(row), cut: false }),
    paste: (row: Row | null) => pasteFromMenu(targetDirForPane(row)),
    duplicate: (row: Row) => void run({ op: 'duplicate', paths: pathsFor(row) }),
    copyPath: (row: Row) => void fileOp({ op: 'copyPath', paths: pathsFor(row) }),
    copyRelativePath: (row: Row) => copyRelative(pathsFor(row)),
    bookmark: (row: Row) => ctx.onBookmark?.(row.path, row.isDir ? 'dir' : 'file'),
    searchFolder: (row: Row) => {
      if (row.isDir) ctx.onSearchFolder?.(row.path);
    },
    openAsSpecs: (row: Row) => ctx.onSpecsMenu?.('open', row.path),
    openAsSpecsAsk: (row: Row) => ctx.onSpecsMenu?.('ask', row.path),
    setUpAsSpecs: (row: Row) => ctx.onSpecsMenu?.('setup', row.path),
    showAllSpecs: (row: Row) => ctx.onSpecsMenu?.('showAll', row.path),
    lookForSpecs: (row: Row) => ctx.onSpecsMenu?.('look', row.path),
    lookForSpecsAgain: (row: Row) => ctx.onSpecsMenu?.('failed', row.path),
    splitFolder: (row: Row) => {
      if (row.isDir) ctx.onSplitFolder?.(row.path);
    },
    removeWorkspaceFolder: (row: Row) => {
      if (row.isDir && isWorkspaceRoot(row)) ctx.onRemoveWorkspaceFolder?.(row.path);
    },
    initGit: (row: Row) => {
      if (row.isDir) ctx.onInitGit?.(row.path);
    },
    reveal: (row: Row) => void fileOp({ op: 'reveal', path: row.path }),
    rename: (row: Row) => startRename(row),
    delete: (row: Row) => void run({ op: 'delete', paths: pathsFor(row) }),
    hideFromView: (row: Row) => ctx.onToggleHide?.(row.path),
    unhideFromView: (row: Row) => ctx.onToggleHide?.(row.path),
  };

  // ---- right-click menu -------------------------------------------------------

  const menuEl = doc.createElement('div');
  menuEl.className = 'sb-menu sb-table-ctx-menu sb-fb-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.hidden = true;
  ctx.hostEl.appendChild(menuEl);

  type Item =
    | { label: string; icon: IconName; keys?: string; run: () => void; danger?: boolean }
    | { kind: 'specs'; state: SpecsMenuState }
    | { kind: 'more'; items: Array<{ label: string; icon: IconName; run: () => void }> }
    | 'sep';

  /** The row of the open menu that still waits for the search. */
  let waiting: { dir: string; el: HTMLButtonElement; row: Row } | null = null;

  function specsButton(row: Row, state: SpecsMenuState | 'none'): HTMLButtonElement {
    const waits = state === 'looking' || state === 'none';
    const btn = makeMenuButton(row, {
      ...SPECS_ITEMS[state],
      run: () => (state === 'none' || state === 'looking' ? undefined : ctx.onSpecsMenu?.(state, row.path)),
      stayOpen: waits,
    });
    btn.dataset.specsItem = state;
    if (waits) btn.setAttribute('aria-disabled', 'true');
    if (state === 'looking') {
      const icon = btn.querySelector('.sb-fb-menu-icon');
      if (icon) icon.innerHTML = '<span class="sb-search-spinner"></span>';
    }
    // A screen reader hears the answer that replaces the waiting row.
    if (waits) btn.setAttribute('aria-live', 'polite');
    return btn;
  }

  function syncSpecsMenu() {
    if (!waiting || menuEl.hidden) return;
    const state = ctx.specsMenu?.(waiting.dir) ?? 'none';
    if (state === 'looking') return;
    const next = specsButton(waiting.row, state);
    const focused = doc.activeElement === waiting.el;
    waiting.el.replaceWith(next);
    if (focused) next.focus();
    waiting = null;
  }

  function closeMenu() {
    waiting = null;
    if (menuEl.hidden) return;
    menuEl.hidden = true;
    menuEl.replaceChildren();
  }

  function makeMenuButton(
    row: Row | null,
    spec: { label: string; icon: IconName; keys?: string; run: () => void; danger?: boolean; stayOpen?: boolean }
  ): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'sb-menu-item';
    btn.setAttribute('role', 'menuitem');
    btn.tabIndex = -1;
    if (spec.danger) btn.classList.add('is-danger');
    btn.innerHTML = `<span class="sb-fb-menu-main"><span class="sb-fb-menu-icon" aria-hidden="true">${iconSvg(spec.icon, 14)}</span><span class="sb-fb-menu-label"></span></span>${spec.keys ? `<kbd class="sb-fb-menu-keys"></kbd>` : ''}`;
    const labelEl = btn.querySelector('.sb-fb-menu-label') as HTMLElement | null;
    if (labelEl) labelEl.textContent = spec.label;
    if (spec.keys) {
      const keysEl = btn.querySelector('.sb-fb-menu-keys') as HTMLElement | null;
      if (keysEl) keysEl.textContent = spec.keys;
    }
    btn.addEventListener('click', () => {
      if (spec.stayOpen) return;
      closeMenu();
      row?.el.focus();
      spec.run();
    });
    return btn;
  }

  function specMenuItems(row: Row): Item[] {
    const items: Item[] = [];
    if (!row.isDir) {
      if (ctx.openInNewTab) items.push({ label: 'Open in New Tab', icon: 'external', run: () => actions.openInNewTab(row) });
      if (ctx.canReveal !== false) items.push({ label: 'Open With…', icon: 'file-code', run: () => actions.openWith(row) });
      if (items.length > 0) items.push('sep');
    }
    items.push({ label: 'Copy Path', icon: 'link', run: () => actions.copyRelativePath(row) });
    if (ctx.onBookmark) items.push({ label: 'Bookmark', icon: 'bookmark', run: () => actions.bookmark(row) });
    if (ctx.canReveal !== false) items.push({ label: REVEAL_LABEL, icon: 'folder-open', run: () => actions.reveal(row) });
    return items;
  }

  function openMenu(row: Row | null, x: number, y: number, container: HTMLElement = treeEl) {
    lastContextPane = container;
    lastMenuTriggerEl = row?.el ?? null;
    closeMenu();
    const specs = container === specTreeEl;
    if (!specs) {
      if (row && !selection.has(row.path)) select([row.path]);
      if (!row) select([]);
    }
    const many = row ? pathsFor(row).length > 1 : false;
    const items: Item[] = specs
      ? specMenuItems(row as Row)
      : [
          { label: 'New File…', icon: 'file-plus', run: () => actions.newFile(row) },
          { label: 'New Folder…', icon: 'folder-plus', run: () => actions.newFolder(row) },
          'sep',
        ];
    if (specs) {
      // Complete already: a board item offers only what does not change files.
    } else if (row) {
      if (!many && !row.isDir && ctx.canReveal !== false) {
        items.push(
          { label: 'Open With…', icon: 'file-code', run: () => actions.openWith(row) },
          'sep'
        );
      }
      items.push(
        { label: 'Cut', icon: 'scissors', keys: `${MOD}X`, run: () => actions.cut(row) },
        { label: 'Copy', icon: 'copy', keys: `${MOD}C`, run: () => actions.copy(row) },
        { label: 'Paste', icon: 'clipboard-paste', keys: `${MOD}V`, run: () => actions.paste(row) },
        'sep',
        { label: 'Copy Path', icon: 'link', run: () => actions.copyRelativePath(row) },
        'sep'
      );
      if (!many) {
        const groupStart = items.length;
        if (ctx.onBookmark) items.push({ label: 'Bookmark', icon: 'bookmark', run: () => actions.bookmark(row) });
        const specsState = row.isDir ? ctx.specsMenu?.(row.path) : null;
        if (specsState) items.push({ kind: 'specs', state: specsState });
        if (ctx.onSplitFolder && row.isDir && ctx.canSplit?.() !== false) items.push({ label: 'Open in Split View', icon: 'split-vertical', run: () => actions.splitFolder(row) });
        if (ctx.onSearchFolder && row.isDir) items.push({ label: 'Search in This Folder', icon: 'search', run: () => actions.searchFolder(row) });
        if (ctx.canReveal !== false) items.push({ label: REVEAL_LABEL, icon: 'folder-open', run: () => actions.reveal(row) });
        if (items.length > groupStart) items.push('sep');
      }
      if (!many) items.push({ label: 'Rename…', icon: 'edit', keys: 'F2', run: () => actions.rename(row) });
      items.push({
        label: many ? `Delete ${pathsFor(row).length} Items` : 'Delete',
        icon: 'trash',
        keys: isMac ? '⌘⌫' : 'Delete',
        run: () => actions.delete(row),
        danger: true,
      });
      if (!many) {
        const moreItems: Array<{ label: string; icon: IconName; run: () => void }> = [];
        if (ctx.onToggleHide) {
          const isHidden = ctx.isPathHidden?.(row.path) ?? false;
          moreItems.push({
            label: isHidden ? 'Show in View' : 'Hide from View',
            icon: isHidden ? 'eye' : 'eye-off',
            run: () => (isHidden ? actions.unhideFromView(row) : actions.hideFromView(row)),
          });
        }
        if (ctx.onInitGit && row.isDir && ctx.isDirGitTracked && !ctx.isDirGitTracked(row.path)) {
          moreItems.push({ label: 'Turn on Version History', icon: 'git-branch', run: () => actions.initGit(row) });
        }
        if (ctx.onRemoveWorkspaceFolder && row.isDir && isWorkspaceRoot(row)) {
          moreItems.push({ label: 'Remove Folder from Workspace', icon: 'folder-minus', run: () => actions.removeWorkspaceFolder(row) });
        }
        if (moreItems.length > 0) {
          items.push('sep', { kind: 'more', items: moreItems });
        }
      }
    } else {
      items.push({ label: 'Paste', icon: 'clipboard-paste', keys: `${MOD}V`, run: () => actions.paste(null) });
    }

    const nodes: HTMLElement[] = [];
    for (const item of items) {
      if (item === 'sep') {
        const sep = doc.createElement('div');
        sep.className = 'sb-menu-sep';
        sep.setAttribute('role', 'separator');
        nodes.push(sep);
        continue;
      }
      if ('kind' in item && item.kind === 'specs') {
        const btn = specsButton(row as Row, item.state);
        if (item.state === 'looking') waiting = { dir: (row as Row).path, el: btn, row: row as Row };
        nodes.push(btn);
        continue;
      }
      if ('kind' in item) {
        const moreBtn = doc.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'sb-menu-item sb-fb-menu-more';
        moreBtn.setAttribute('role', 'menuitem');
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.tabIndex = -1;
        moreBtn.innerHTML = `<span class="sb-fb-menu-main"><span class="sb-fb-menu-icon" aria-hidden="true">${iconSvg('more', 14)}</span><span class="sb-fb-menu-label">Show more</span></span><span class="sb-fb-menu-chevron" aria-hidden="true">${iconSvg('chevron-right', 12)}</span>`;
        const subWrap = doc.createElement('div');
        subWrap.className = 'sb-fb-menu-sub';
        subWrap.hidden = true;
        for (const sub of item.items) {
          subWrap.appendChild(makeMenuButton(row, sub));
        }
        moreBtn.addEventListener('click', () => {
          const expanding = subWrap.hidden;
          subWrap.hidden = !expanding;
          moreBtn.setAttribute('aria-expanded', String(expanding));
          if (expanding) {
            (subWrap.querySelector('button') as HTMLButtonElement | null)?.focus();
          }
        });
        nodes.push(moreBtn, subWrap);
        continue;
      }
      nodes.push(makeMenuButton(row, item));
    }
    menuEl.replaceChildren(...nodes);
    menuEl.hidden = false;
    // Placed inside the file browser so it stays in the drawer / sidebar.
    const box = ctx.hostEl.getBoundingClientRect();
    const bounds = ctx.menuBounds?.() ?? box;
    const pos = placeMenu({
      x: x - bounds.left,
      y: y - bounds.top,
      w: menuEl.offsetWidth,
      h: menuEl.offsetHeight,
      boxW: bounds.width,
      boxH: bounds.height,
    });
    menuEl.style.left = `${pos.left + bounds.left - box.left}px`;
    menuEl.style.top = `${pos.top + bounds.top - box.top}px`;
    menuEl.style.maxHeight = pos.maxHeight === undefined ? '' : `${pos.maxHeight}px`;
    menuEl.style.overflowY = pos.maxHeight === undefined ? '' : 'auto';
    (menuEl.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  menuEl.addEventListener('keydown', (e) => {
    const buttons = Array.from(menuEl.querySelectorAll('button'));
    const i = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      const target = lastMenuTriggerEl && lastMenuTriggerEl.isConnected !== false
        ? lastMenuTriggerEl
        : (treeEl.querySelector<HTMLElement>('.sb-tree-item.is-selected') ??
           ctx.splitTreeEl?.querySelector<HTMLElement>('.sb-tree-item.is-selected'));
      target?.focus();
    }
  });
  doc.addEventListener('mousedown', (e) => {
    if (!menuEl.contains(e.target as Node)) closeMenu();
  }, { signal });
  doc.defaultView?.addEventListener('blur', closeMenu, { signal });
  treeEl.addEventListener('scroll', closeMenu, { passive: true });
  specTreeEl?.addEventListener('scroll', closeMenu, { passive: true });

  if (ctx.splitTreeEl) {
    ctx.splitTreeEl.addEventListener('scroll', closeMenu, { passive: true });
  }

  function findRowByPath(targetPath: string, pane: HTMLElement | null = null): Row | null {
    if (specTreeEl && pane === specTreeEl) {
      const specEls = Array.from(specTreeEl.querySelectorAll<HTMLElement>('.sb-tree-item[data-spec-path]'));
      return specEls.map(specRowOf).find((r) => r?.path === targetPath) ?? null;
    }
    const row = visibleRows().find((r) => r.path === targetPath);
    if (row) return row;
    if (!targetPath) return null;
    if (ctx.splitTreeEl) {
      const splitEls = Array.from(
        ctx.splitTreeEl.querySelectorAll<HTMLElement>('.sb-tree-item[data-toggle-dir], .sb-tree-item[data-open-path]')
      );
      for (const el of splitEls) {
        const splitRow = rowOf(el);
        if (splitRow?.path === targetPath) return splitRow;
      }
    }
    for (const root of [treeEl, ctx.splitTreeEl]) {
      if (!root) continue;
      const crumbs = root.querySelectorAll('.sb-fb-drill-crumb[data-drill-nav]') as NodeListOf<HTMLElement>;
      for (const el of Array.from(crumbs)) {
        if (el.dataset.drillNav === targetPath) {
          return { el, path: targetPath, isDir: true };
        }
      }
    }
    return null;
  }

  function runMenuAction(action: FileMenuAction, targetPath?: string | null): void {
    const row = targetPath ? findRowByPath(targetPath, lastContextPane) : null;
    if (targetPath && !row) return;
    switch (action) {
      case 'newFile':
      case 'newFolder':
      case 'addFiles':
      case 'paste':
        actions[action](row);
        return;
      case 'openInNewTab':
      case 'openWith':
      case 'cut':
      case 'copy':
      case 'duplicate':
      case 'bookmark':
      case 'searchFolder':
      case 'openAsSpecs':
      case 'openAsSpecsAsk':
      case 'setUpAsSpecs':
      case 'showAllSpecs':
      case 'lookForSpecs':
      case 'lookForSpecsAgain':
      case 'splitFolder':
      case 'removeWorkspaceFolder':
      case 'initGit':
      case 'reveal':
      case 'rename':
      case 'delete':
      case 'hideFromView':
      case 'unhideFromView':
        if (row) actions[action](row);
        return;
      case 'copyPath':
      case 'copyRelativePath':
        if (row) actions.copyRelativePath(row);
        return;
    }
  }

  function prepareNativeContext(target: EventTarget | null, container: HTMLElement): void {
    lastContextPane = container;
    const specs = container === specTreeEl;
    // No native option belongs to section 'none', so empty space and groups show no menu.
    container.dataset.vscodeContext = JSON.stringify({
      webviewSection: specs ? 'none' : 'empty',
      preventDefaultContextMenuItems: true,
    });
    if (specs) {
      const specRow = specRowOf(target);
      lastMenuTriggerEl = specRow?.el ?? null;
      if (specRow) {
        specRow.el.dataset.vscodeContext = JSON.stringify({
          webviewSection: 'spec',
          targetPath: specRow.path,
          isDir: specRow.isDir,
          multiSelect: false,
          preventDefaultContextMenuItems: true,
        });
      }
      return;
    }
    const row = menuRowOf(target);
    lastMenuTriggerEl = row?.el ?? null;
    if (!row) {
      if ((target as HTMLElement | null)?.closest?.('.sb-tree-item, .sb-fb-drill-crumb')) return;
      select([]);
      return;
    }
    if (!selection.has(row.path)) select([row.path]);
    row.el.dataset.vscodeContext = JSON.stringify({
      webviewSection: 'row',
      targetPath: row.path,
      isDir: row.isDir,
      ...(row.isDir && isWorkspaceRoot(row) ? { isRootDir: true } : {}),
      // The native menu cannot change while open, so it shows what is known at the click.
      ...(row.isDir && ctx.specsMenu ? { specsMenu: ctx.specsMenu(row.path) ?? '' } : {}),
      ...(row.isDir && ctx.canSplit ? { canSplit: ctx.canSplit() } : {}),
      ...(row.isDir && ctx.isDirGitTracked ? { isGitTracked: ctx.isDirGitTracked(row.path) } : {}),
      ...(ctx.isPathHidden ? { isUserHidden: ctx.isPathHidden(row.path) } : {}),
      multiSelect: selection.size > 1,
      preventDefaultContextMenuItems: true,
    });
  }

  function bindContextMenu(container: HTMLElement): void {
    if (ctx.nativeContextMenu) {
      container.dataset.vscodeContext = JSON.stringify({
        webviewSection: 'empty',
        preventDefaultContextMenuItems: true,
      });
      container.addEventListener('mousedown', (e) => {
        if (e.button !== 2 || editing) return;
        prepareNativeContext(e.target, container);
      });
    }

    container.addEventListener('contextmenu', (e) => {
      if (editing) return;
      if (ctx.nativeContextMenu) {
        prepareNativeContext(e.target, container);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const specs = container === specTreeEl;
      const row = specs ? specRowOf(e.target) : menuRowOf(e.target);
      if (!row) emptyDir = ctx.dirAt?.(e.target) ?? '';
      if (!row && specs) return;
      if (!row && (e.target as HTMLElement).closest?.('.sb-tree-item, .sb-fb-drill-crumb')) return; // headings, deleted rows, home/ellipsis crumbs
      let { clientX: x, clientY: y } = e;
      if (x === 0 && y === 0 && row) {
        // Opened from the keyboard (menu key / Shift+F10).
        const r = row.el.getBoundingClientRect();
        x = r.left + 24;
        y = r.bottom;
      }
      openMenu(row, x, y, container);
    });
  }

  bindContextMenu(treeEl);
  if (ctx.splitTreeEl) bindContextMenu(ctx.splitTreeEl);
  if (specTreeEl) bindContextMenu(specTreeEl);

  // ---- keyboard -------------------------------------------------------------

  const isEditableTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    if (typeof el.closest !== 'function') return false;
    return Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
  };

  /** The row a key press acts on: the focused row, else the selection, else the open file. */
  const keyRow = (target: EventTarget | null): Row | null => {
    const active = ctx.activePath();
    return (
      rowOf(target) ??
      (selection.size > 0 ? findRowByPath([...selection][0]) : null) ??
      (active ? findRowByPath(active) : null)
    );
  };

  const handleTreeKeyDown = (e: KeyboardEvent) => {
    if (editing || e.isComposing || isEditableTarget(e.target) || !menuEl.hidden || inSpecs(e.target)) return;
    const row = keyRow(e.target);
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const key = e.key.toLowerCase();
    let handled = true;
    if (e.key === 'Escape' && selection.size > 0) select([]);
    else if (!row) handled = false;
    else if (e.key === 'F2') actions.rename(row);
    else if (e.key === 'Delete' || (isMac && e.metaKey && e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey)) {
      actions.delete(row);
    } else if (mod && !e.shiftKey && !e.altKey && key === 'c') actions.copy(row);
    else if (mod && !e.shiftKey && !e.altKey && key === 'x') actions.cut(row);
    // Ctrl/Cmd+V is left alone: only the `paste` event it leads to can read files copied on the computer.
    else if (mod && !e.shiftKey && !e.altKey && key === 'd') actions.duplicate(row);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  treeEl.addEventListener('keydown', handleTreeKeyDown);
  ctx.hostEl.addEventListener?.('keydown', (e) => {
    if (treeEl.contains?.(e.target as Node | null)) return;
    handleTreeKeyDown(e);
  });
  if (ctx.nativeContextMenu) {
    // In the VS Code sidebar webview, focus can rest on document.body after a modal closes
    // or when the view is refocused; forward non-editable keydown events to the file list.
    doc.addEventListener?.('keydown', (e) => {
      const target = e.target as Node | null;
      if (treeEl.contains?.(target) || ctx.hostEl.contains?.(target)) return;
      handleTreeKeyDown(e);
    }, { signal });
  }

  // ---- paste ------------------------------------------------------------------

  /** Folder of a Paste picked in the menu, while the browser is asked for a `paste` event. */
  let menuPasteDir: string | null = null;

  function pasteFromMenu(dir: string) {
    menuPasteDir = dir;
    doc.defaultView?.focus?.();
    doc.execCommand?.('paste');
    if (menuPasteDir === null) return;
    // Browser tabs refuse this: only items copied in the list can be pasted from the menu there.
    menuPasteDir = null;
    void run({ op: 'paste', targetDir: dir });
  }

  /** Folder a paste goes to, or null when the paste is not for the file list. */
  function pasteDir(): string | null {
    if (menuPasteDir !== null) return menuPasteDir;
    const active = doc.activeElement;
    if (editing || isEditableTarget(active) || !menuEl.hidden || inSpecs(active)) return null;
    const onPage = !active || active === doc.body;
    if (onPage ? !ctx.nativeContextMenu : !ctx.hostEl.contains(active)) return null;
    const row = keyRow(active);
    if (row) return targetDirOf(row);
    return defaultDirFor(splitTreeEl?.contains(active) ? splitTreeEl : treeEl);
  }

  // Outside text fields, Chromium only runs a paste command when `beforepaste` is cancelled.
  doc.addEventListener('beforepaste', (e) => {
    if (pasteDir() !== null) e.preventDefault();
  }, { signal });
  // Capture: the page's own paste handler (into the open document) must not run as well.
  doc.addEventListener(
    'paste',
    (e) => {
      const dir = pasteDir();
      if (dir === null) return;
      menuPasteDir = null;
      e.preventDefault();
      e.stopImmediatePropagation();
      const copied = e.clipboardData ? collectDropPayload(e.clipboardData) : null;
      // Pictures and Office content also offer a loose image file: only real files have an entry.
      if (copied && (copied.entries.length > 0 || copied.uris.length > 0)) {
        void importPayload({ ...copied, plainFiles: [] }, dir);
      } else {
        void run({ op: 'paste', targetDir: dir });
      }
    },
    { capture: true, signal }
  );

  // ---- drag and drop ------------------------------------------------------------

  let dropEl: HTMLElement | null = null;
  let expandTimer: ReturnType<typeof setTimeout> | null = null;
  let expandFor = '';
  const stickyEl = (treeEl.parentElement?.querySelector?.('.sb-tree-sticky') as HTMLElement | null) ?? null;
  let dragScrollVelocity = 0;
  let dragScrollRaf: number | null = null;

  const splitTreeEl = ctx.splitTreeEl ?? null;
  let activeScrollEl: HTMLElement = treeEl;

  function stopDragScroll() {
    dragScrollVelocity = 0;
    if (dragScrollRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(dragScrollRaf);
    }
    dragScrollRaf = null;
  }

  function stepDragScroll() {
    dragScrollRaf = null;
    if (dragScrollVelocity === 0) return;
    activeScrollEl.scrollTop += dragScrollVelocity;
    if (typeof requestAnimationFrame === 'function') {
      dragScrollRaf = requestAnimationFrame(stepDragScroll);
    }
  }

  function updateDragScroll(clientY: number, container: HTMLElement = treeEl): number {
    if (!Number.isFinite(clientY) || typeof container.getBoundingClientRect !== 'function') {
      stopDragScroll();
      return 0;
    }
    activeScrollEl = container;
    const rect = container.getBoundingClientRect();
    const stickyH = container === treeEl && stickyEl && !stickyEl.hidden ? stickyEl.offsetHeight || 0 : 0;
    const next = dragScrollStep(clientY, rect, stickyH);
    dragScrollVelocity = next;
    if (next === 0) {
      stopDragScroll();
      return 0;
    }
    if (dragScrollRaf === null && typeof requestAnimationFrame === 'function') {
      dragScrollRaf = requestAnimationFrame(stepDragScroll);
    }
    return next;
  }

  /** Past the edge of the list (search row, split bar, sections below), it keeps scrolling. */
  function scrollPastEdge(e: DragEvent) {
    if (!isListDrag(e.dataTransfer) && !isFileDrag(e.dataTransfer)) return;
    const rect = activeScrollEl.getBoundingClientRect();
    if (e.clientY < rect.top || e.clientY > rect.bottom) updateDragScroll(e.clientY, activeScrollEl);
    else stopDragScroll();
  }

  const defaultDirFor = (container: HTMLElement = treeEl) =>
    container === splitTreeEl ? (ctx.getSplitDir?.() ?? '') : (ctx.getCurrentDir?.() ?? '');

  function setDropTarget(el: HTMLElement | null, dir: string, container: HTMLElement = treeEl) {
    if (dropEl !== el) {
      dropEl?.classList.remove('is-drop-target');
      el?.classList.add('is-drop-target');
      dropEl = el;
    }
    const isRootDrop = el === null && dir === defaultDirFor(container);
    treeEl.classList.toggle('is-drop-root', isRootDrop && container === treeEl);
    splitTreeEl?.classList.toggle('is-drop-root', isRootDrop && container === splitTreeEl);
  }

  function clearDrop() {
    setDropTarget(null, '\u0000', treeEl);
    treeEl.classList.remove('is-drop-root');
    splitTreeEl?.classList.remove('is-drop-root');
    if (expandTimer) clearTimeout(expandTimer);
    expandTimer = null;
    expandFor = '';
  }

  const isFileDrag = (dt: DataTransfer | null) => {
    if (!dt) return false;
    const types = Array.from(dt.types ?? []);
    if (
      types.includes('Files') ||
      types.includes('text/uri-list') ||
      types.includes('application/vnd.code.uri-list')
    ) {
      return true;
    }
    if (dt.items && Array.from(dt.items).some((item) => item.kind === 'file')) return true;
    return Boolean(dt.files && dt.files.length > 0);
  };
  const isListDrag = (dt: DataTransfer | null) => Boolean(dt && Array.from(dt.types ?? []).includes(DRAG_TYPE));

  /** Folder a drop lands in, and the row to highlight for it. */
  function dropTargetAt(target: EventTarget | null, container: HTMLElement = treeEl): { dir: string; el: HTMLElement | null } {
    const targetEl = target as HTMLElement | null;
    const crumb = targetEl?.closest?.('[data-drill-drop-dir]') as HTMLElement | null;
    if (crumb && crumb.dataset.drillDropDir !== undefined) {
      return { dir: crumb.dataset.drillDropDir, el: crumb };
    }
    const stickyRow = targetEl?.closest?.('[data-sticky-dir]') as HTMLElement | null;
    if (stickyRow && stickyRow.dataset.stickyDir !== undefined) {
      return { dir: stickyRow.dataset.stickyDir, el: stickyRow };
    }
    const row = rowOf(target);
    if (!row) return { dir: defaultDirFor(container), el: null };
    if (row.isDir) return { dir: row.path, el: row.el };
    const dir = parentDir(row.path);
    const dirEl = dir ? (container.querySelector(`.sb-tree-dir[data-toggle-dir="${CSS.escape(dir)}"]`) as HTMLElement | null) : null;
    return { dir, el: dirEl };
  }

  /** A folder cannot go into itself; a move to where it already is does nothing. */
  const canDropInto = (dir: string, paths: string[], copying: boolean) =>
    paths.every((p) => dir !== p && !dir.startsWith(`${p}/`)) &&
    (copying || paths.some((p) => parentDir(p) !== dir));

  function handleDragStart(e: DragEvent, container: HTMLElement) {
    const row = rowOf(e.target);
    if (!row || editing || !e.dataTransfer) return;
    closeMenu();
    if (!selection.has(row.path)) select([row.path]);
    dragPaths = pathsFor(row);
    activeScrollEl = container;
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragPaths));
    e.dataTransfer.setData('text/plain', dragPaths.join('\n'));
    const root = ctx.getWorkspaceRoot?.() ?? '';
    const fileUris = root
      ? dragPaths.map((p) => toFileUri(root, p)).filter((u): u is string => Boolean(u))
      : [];
    if (fileUris.length > 0) {
      const uriList = fileUris.join('\r\n');
      e.dataTransfer.setData('text/uri-list', uriList);
      e.dataTransfer.setData('application/vnd.code.uri-list', uriList);
      e.dataTransfer.setData('ResourceURLs', JSON.stringify(fileUris));
    }
    e.dataTransfer.effectAllowed = 'copyMove';
    container.classList.add('is-dragging');
  }

  function handleDragEnd(e: DragEvent) {
    // VS Code does not give a drop to another page. "none" means that nothing took the drop.
    const isInside = e.clientX > 0 && e.clientY > 0 && e.clientX < window.innerWidth && e.clientY < window.innerHeight;
    if (dragPaths[0] && e.dataTransfer?.dropEffect === 'none' && !isInside) ctx.onDragOut?.(dragPaths[0]);
    dragPaths = [];
    treeEl.classList.remove('is-dragging');
    splitTreeEl?.classList.remove('is-dragging');
    stopDragScroll();
    clearDrop();
  }

  function handleDragEnter(e: DragEvent, externalOnly: boolean) {
    const dt = e.dataTransfer;
    const fromList = isListDrag(dt);
    if (externalOnly ? fromList || !isFileDrag(dt) : !fromList && !isFileDrag(dt)) return;
    e.preventDefault();
    e.stopPropagation();
    if (dt && !fromList) dt.dropEffect = 'copy';
  }

  function handleDragOver(e: DragEvent, externalOnly: boolean, container: HTMLElement = treeEl) {
    const dt = e.dataTransfer;
    const fromList = isListDrag(dt);
    if (externalOnly ? fromList || !isFileDrag(dt) : !fromList && !isFileDrag(dt)) return;
    if (inSpecs(e.target)) {
      // Refuse the drop here: without this, the browser would open the dropped file.
      e.preventDefault();
      if (dt) dt.dropEffect = 'none';
      return;
    }
    const scrollStep = externalOnly ? 0 : updateDragScroll(e.clientY, container);
    const { dir, el } = externalOnly ? { dir: defaultDirFor(container), el: null } : dropTargetAt(e.target, container);
    const copying = !fromList || e.altKey;
    if (fromList && dragPaths.length && !canDropInto(dir, dragPaths, copying)) {
      clearDrop();
      if (scrollStep !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (dt) dt.dropEffect = copying ? 'copy' : 'move';
    setDropTarget(el, dir, container);
    // Hovering a closed folder opens it in tree mode, so files can go deeper.
    const row = externalOnly || ctx.isDrillDown?.() ? null : rowOf(e.target);
    if (row?.isDir && !ctx.isExpanded(row.path)) {
      if (expandFor !== row.path) {
        if (expandTimer) clearTimeout(expandTimer);
        expandFor = row.path;
        expandTimer = setTimeout(() => ctx.expandDir(row.path), AUTO_EXPAND_MS);
      }
    } else if (expandTimer) {
      clearTimeout(expandTimer);
      expandTimer = null;
      expandFor = '';
    }
  }

  /** Copies files and folders from the computer (dropped or pasted) into a folder. */
  async function importPayload({ entries, plainFiles, uris }: SyncDropPayload, dir: string): Promise<void> {
    try {
      if (entries.length > 0 || plainFiles.length > 0) {
        const { files, dirs } = await resolveDroppedItems(entries, plainFiles);
        if (files.length > 0 || dirs.length > 0) {
          const payload = await Promise.all(
            files.map(async (f) => ({ name: f.name, base64: await fileToBase64(f.file) }))
          );
          const op: FileOp =
            dirs.length > 0
              ? { op: 'import', targetDir: dir, files: payload, dirs }
              : { op: 'import', targetDir: dir, files: payload };
          await run(op);
          return;
        }
      }
      if (uris.length > 0) {
        await run({ op: 'importUris', targetDir: dir, uris });
      }
    } catch (err) {
      if (uris.length > 0) {
        await run({ op: 'importUris', targetDir: dir, uris });
        return;
      }
      ctx.showNotice?.(err instanceof Error ? err.message : 'Could not import the files.');
    }
  }

  function handleDrop(e: DragEvent, externalOnly: boolean, container: HTMLElement = treeEl) {
    const dt = e.dataTransfer;
    if (!dt || inSpecs(e.target)) return;
    const listData = dt.getData?.(DRAG_TYPE);
    if (externalOnly && listData) return;
    const { dir } = externalOnly ? { dir: defaultDirFor(container) } : dropTargetAt(e.target, container);
    stopDragScroll();
    clearDrop();
    treeEl.classList.remove('is-dragging');
    splitTreeEl?.classList.remove('is-dragging');
    if (listData) {
      e.preventDefault();
      e.stopPropagation();
      let paths: string[] = [];
      try {
        paths = (JSON.parse(listData) as unknown[]).map(String);
      } catch {
        return;
      }
      const copying = e.altKey;
      if (!paths.length || !canDropInto(dir, paths, copying)) return;
      void run({ op: copying ? 'copy' : 'move', paths, targetDir: dir });
      return;
    }
    if (isFileDrag(dt)) {
      e.preventDefault();
      e.stopPropagation();
      void importPayload(collectDropPayload(dt), dir);
    }
  }

  if (!ctx.noDrag) bindDragAndDrop();

  function bindDragAndDrop(): void {
    treeEl.addEventListener('dragstart', (e) => handleDragStart(e, treeEl));
    treeEl.addEventListener('dragend', handleDragEnd);
    treeEl.addEventListener('dragenter', (e) => handleDragEnter(e, false));
    treeEl.addEventListener('dragover', (e) => handleDragOver(e, false, treeEl));
    treeEl.addEventListener('dragleave', (e) => {
      const related = e.relatedTarget as Node | null;
      if (!treeEl.contains(related) && !stickyEl?.contains(related)) {
        clearDrop();
        stopDragScroll();
      }
    });
    treeEl.addEventListener('drop', (e) => handleDrop(e, false, treeEl));

    if (splitTreeEl) {
      splitTreeEl.addEventListener('dragstart', (e) => handleDragStart(e, splitTreeEl));
      splitTreeEl.addEventListener('dragend', handleDragEnd);
      splitTreeEl.addEventListener('dragenter', (e) => handleDragEnter(e, false));
      splitTreeEl.addEventListener('dragover', (e) => handleDragOver(e, false, splitTreeEl));
      splitTreeEl.addEventListener('dragleave', (e) => {
        const related = e.relatedTarget as Node | null;
        if (!splitTreeEl.contains(related)) {
          clearDrop();
          stopDragScroll();
        }
      });
      splitTreeEl.addEventListener('drop', (e) => handleDrop(e, false, splitTreeEl));
    }

    if (stickyEl) {
      stickyEl.addEventListener('dragenter', (e) => handleDragEnter(e, false));
      stickyEl.addEventListener('dragover', (e) => handleDragOver(e, false, treeEl));
      stickyEl.addEventListener('dragleave', (e) => {
        const related = e.relatedTarget as Node | null;
        if (!stickyEl.contains(related) && !treeEl.contains(related)) {
          clearDrop();
          stopDragScroll();
        }
      });
      stickyEl.addEventListener('drop', (e) => handleDrop(e, false, treeEl));
    }

    if (ctx.hostEl && ctx.hostEl !== treeEl) {
      ctx.hostEl.addEventListener('dragenter', (e) => handleDragEnter(e, true));
      ctx.hostEl.addEventListener('dragover', (e) => {
        scrollPastEdge(e);
        handleDragOver(e, true);
      });
      ctx.hostEl.addEventListener('dragleave', (e) => {
        const related = e.relatedTarget as Node | null;
        if (!ctx.hostEl.contains(related)) {
          clearDrop();
          stopDragScroll();
        }
      });
      ctx.hostEl.addEventListener('drop', (e) => handleDrop(e, true));
    }
  }

  return {
    syncSpecsMenu,
    handleClick,
    selectRow,
    isEditing: () => editing,
    runMenuAction,
    destroy() {
      gone.abort();
      menuEl.remove();
      busyEl.remove();
    },
  };
}
