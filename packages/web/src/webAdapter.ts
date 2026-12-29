import type { SpecPageView } from '../../shared/src/specs.ts';
import type {
  ExternalChangeEvent,
  FileMetadata,
  FileOp,
  FileOpResult,
  FileTreeNode,
  FindReferencesResult,
  OpenTabItem,
  ReviewedScanResult,
  StorageAdapter,
  UserSettings,
} from '../../ui-core/src/adapter.ts';
import type { ConfirmDialogRequest } from '../../ui-core/src/ui/confirmDialog.ts';
import {
  getFileExtension,
  isSpecBrowserFile,
  SPEC_TEXT_EXTENSIONS,
} from '../../ui-core/src/previews/previewTypes.ts';
import { slugifyHeading } from '../../ui-core/src/markdown/linkSlicer.ts';
import { BOARD_VIEW_PATH } from '../../ui-core/src/specView.ts';
import { makeMover, rewriteLinks, type Move } from '../../shared/src/linkRewrite.ts';
import {
  createLinkScanner,
  isBinaryExtension as isLinkBinaryExtension,
  isLinkingExtension,
  LINKING_EXTENSIONS,
  looksBinary,
  MAX_SCAN_BYTES,
  type ScanFile,
} from '../../shared/src/linkScan.ts';
import { createReferenceScanner } from '../../shared/src/references.ts';
import {
  isSpecSearchFile,
  MAX_SEARCH_FILE_BYTES,
  MAX_SEARCH_FILES,
  stripSimpleMarkdown,
  type TextHit,
} from '../../ui-core/src/search.ts';
import { isSpecInput, isSpecSidecar } from '../../ui-core/src/specSidecars.ts';
import { SPEC_CONFIG_FILE } from '../../shared/src/specs.ts';
import { MAX_REVIEWED, MAX_REVIEWED_CHARS } from './savedFolder.ts';
import { joinPath, normalizePath, parentDir, type FolderStore } from './folderStore.ts';

/**
 * Folders the file list never shows or walks: the same build/tool folders the
 * VS Code host skips, plus VS Code's default hidden files.
 */
const SKIP_NAMES = new Set([
  'node_modules', '.git', 'dist', 'out', 'bin', 'obj', '__pycache__', '.vscode-test', '.spec-review',
  '.svn', '.hg', 'CVS', '.DS_Store', 'Thumbs.db',
  '.venv', 'venv', '.next', '.nuxt', '.gradle', '.terraform',
]);
const SNIP_DIR = '.spec-review/snips';
/** Closed files are compared at most this often. */
const SWEEP_EVERY_MS = 5000;
const SCAN_BATCH = 20;
const DEFAULT_SETTINGS: UserSettings = { fontSize: 'medium', theme: 'auto', diffMode: 'sticky', outsideChangeHighlights: false };
const MAX_SNIPPET_CHARS = 160;
/** Spec board reads: same limit as the VS Code host. */
const MAX_MARKDOWN_BYTES = 1024 * 1024;
/** Settings that belong to the opened folder, not to the browser. */
const FOLDER_SETTING_KEYS = ['specsOpen', 'specsHeight', 'specFolders', 'specStatuses', 'specSort', 'specView', 'specScope', 'pinnedSpecs', 'remoteComments'] as const;
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
const SAFE_PASTED_ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico',
]);

function sanitizePastedAssetFileName(rawName: string): string {
  const base = rawName.replace(/\\/g, '/').split('/').pop()?.trim() ?? '';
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

export interface AccessHistoryEntry {
  id: string;
  path: string;
  headingSlug?: string | null;
  visitedAt: number;
  edited?: boolean;
}

/** Everything the web host needs from the page around it (the browser, or fakes in tests). */
export interface WebHostEnv {
  /** File in the page address when it loaded ('' for none). */
  initialPath: string;
  initialView?: SpecPageView;
  initialHeading: string | null;
  /** Saved settings text (JSON) or null. */
  loadSettings(): string | null;
  storeSettings(json: string): void;
  /** Saved access history text (JSON) for a workspace, or null. */
  loadAccessHistory?(workspaceKey: string): string | null;
  storeAccessHistory?(workspaceKey: string, value: string): void;
  getTheme(): 'light' | 'dark';
  onThemeChange(cb: (theme: 'light' | 'dark') => void): void;
  copyText(text: string): Promise<void>;
  /** The open file changed: update the page address and title. */
  showingFile(path: string): void;
  /** Open a file in another browser tab of this site. */
  openTab(path: string, headingSlug: string | null, view?: SpecPageView): void;
  /** Optional open tabs switcher hooks. */
  getOpenTabs?(): OpenTabItem[] | Promise<OpenTabItem[]>;
  switchToTab?(tabId: string): void | Promise<void>;
  closeTab?(tabId: string): void | Promise<void>;
  onDirtyChange?(path: string, dirty: boolean): void;
  /** Open-tab list or unsaved markers changed; returns an unsubscribe. */
  onOpenTabsChanged?(cb: () => void): () => void;
  /** Stable id of the opened folder, keying what is kept per folder. Default: the folder name. */
  workspaceKey?: string;
  /** Tell other tabs of this folder that a file's reviewed copy changed. */
  announceReviewed?(path: string): void;
  /** Another tab of this folder saved or forgot a reviewed copy; returns an unsubscribe. */
  onReviewedElsewhere?(cb: (path: string) => void): () => void;
  /** Hand a file to the browser to show or download (PDF, Word...). */
  openRaw(name: string, bytes: Uint8Array): void;
  /** Open an external http(s)/mailto URL in a new browser tab. */
  openExternalUrl?(url: string): void;
  /** Address the page can use to show a file (images). `path` tells same-named files apart. */
  assetUrl(name: string, bytes: Uint8Array, path: string): string;
  /** True when the folder was opened in read-only mode (write permission denied or blocked by policy). */
  readOnly?: boolean;
  /** Clear browser-persisted settings and access history (localStorage). */
  clearLocalStorage?(): void | Promise<void>;
  /** Forget the remembered folder handle in IndexedDB. */
  forgetFolder?(): Promise<void>;
  /** Browser storage for each file's "last reviewed" copy (absent: none kept). Keys are opaque. */
  reviewedCopies?: {
    get(key: string): Promise<string | null>;
    set(key: string, text: string): Promise<void>;
    delete?(key: string): Promise<void>;
    clear?(): Promise<void>;
    /** Stored keys that start with `prefix`. */
    keys?(prefix: string): Promise<string[]>;
    /** Number of stored copies. */
    size?(): Promise<number>;
  };
  /** Clock in ms (tests inject one). Default: Date.now. */
  now?(): number;
  /** Show a confirmation dialog (returns chosen button id, or null on cancel). */
  confirm?(req: ConfirmDialogRequest): Promise<string | null>;
  /** Pick files from the user's computer to import into the workspace. */
  pickImportFiles?(): Promise<{ name: string; bytes: Uint8Array }[]>;
  /** Surface a file-operation error message to the user. */
  showError?(message: string): void;
}

export interface WebAdapter extends StorageAdapter {
  /**
   * Look for edits made outside the browser. The open file (and its diagrams)
   * is cheap to check; `withTree` also re-reads the whole file list.
   */
  checkForChanges(withTree?: boolean): Promise<void>;
  /** The page address changed (back/forward): show that file. */
  navigate(path: string, headingSlug: string | null): void;
  getAccessHistory(): Promise<AccessHistoryEntry[]>;
  saveAccessHistory(entries: AccessHistoryEntry[]): Promise<void>;
  onAccessHistoryChanged(callback: (entries: AccessHistoryEntry[]) => void): () => void;
  savePastedAsset(docRelativePath: string, fileName: string, base64: string): Promise<string>;
}

type Listener<A extends unknown[]> = (...args: A) => void;
function listeners<A extends unknown[]>() {
  const set = new Set<Listener<A>>();
  return {
    add(cb: Listener<A>) {
      set.add(cb);
      return () => void set.delete(cb);
    },
    emit: (...args: A) => set.forEach((cb) => cb(...args)),
  };
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

/** The text of a UTF-8 file, or null when rewriting it as UTF-8 would damage it. */
function decodeExact(bytes: Uint8Array): string | null {
  try {
    return strictDecoder.decode(bytes);
  } catch {
    return null;
  }
}
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

function flattenFiles(nodes: FileTreeNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === 'file') out.add(n.path);
    else if (n.children) flattenFiles(n.children, out);
  }
  return out;
}

function isMarkdownDoc(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown');
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Search aborted', 'AbortError');
}

function formatSnippet(line: string): string {
  const trimmed = line.trim();
  if (trimmed.length <= MAX_SNIPPET_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_SNIPPET_CHARS - 1)}…`;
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

export function createWebAdapter(store: FolderStore, env: WebHostEnv): WebAdapter {
  let currentPath = normalizePath(env.initialPath) ?? '';
  let pendingHeading: { path: string; slug: string } | null =
    currentPath && env.initialHeading ? { path: currentPath, slug: env.initialHeading } : null;
  /** Last-modified times of files on screen, to spot outside edits. */
  const known = new Map<string, { modifiedAt: number; size: number }>();
  let diagramDoc = '';
  let diagramPaths: string[] = [];
  let lastTree: Set<string> | null = null;
  /** Closed Markdown files: "modified:size" last seen, and when the last sweep ran. */
  const seen = new Map<string, string>();
  let lastSweep = -Infinity;
  let sweepWait = SWEEP_EVERY_MS;
  let sweeping = false;
  const workspaceKey = env.workspaceKey ?? store.name;
  const readOnly = Boolean(env.readOnly);
  const now = () => (env.now ? env.now() : Date.now());
  const isMarkdown = (path: string) => path.toLowerCase().endsWith('.md');
  const copyKey = (rel: string) => `${workspaceKey}\u0000${inside(rel)}`;
  const assertWritable = () => {
    if (readOnly) throw new Error('Folder opened in read-only mode');
  };
  let clipboard: { paths: string[]; cut: boolean } = { paths: [], cut: false };

  const external = listeners<[ExternalChangeEvent]>();
  const activity = listeners<[string, 'created' | 'changed' | 'deleted']>();
  const diagramSaved = listeners<[string]>();
  const switchFile = listeners<[string, string | null, { movedFrom: string }?]>();
  const themeChanged = listeners<['light' | 'dark']>();
  const treeChanged = listeners<[]>();
  const rewritten = listeners<[string[]]>();
  const settingsChanged = listeners<[UserSettings]>();
  const accessHistoryChanged = listeners<[AccessHistoryEntry[]]>();
  env.onThemeChange((t) => themeChanged.emit(t));

  const exists = async (path: string | null) => path !== null && (await store.info(path)) !== null;

  function inside(rel: string): string {
    const path = normalizePath(rel);
    if (path === null || !path) throw new Error(`Path outside the opened folder: ${rel}`);
    return path;
  }

  function insideDir(rel: string): string {
    if (rel === '') return '';
    const path = normalizePath(rel);
    if (path === null) throw new Error(`Path outside the opened folder: ${rel}`);
    return path;
  }

  function checkName(name: string): string {
    const n = name.trim();
    if (!n || n === '.' || n === '..' || /[\\/:*?"<>|]/.test(n)) {
      throw new Error(`"${name}" is not a valid file name`);
    }
    return n;
  }

  async function isDirPath(path: string): Promise<boolean> {
    if (!path) return true;
    if ((await store.info(path)) !== null) return false;
    try {
      await store.list(path);
      return true;
    } catch {
      return false;
    }
  }

  async function pathExists(path: string): Promise<boolean> {
    return (await store.info(path)) !== null || (await isDirPath(path));
  }

  const isInsidePath = (child: string, parent: string) =>
    child === parent || child.startsWith(`${parent}/`);

  /** `strict`: reject when part of the folder cannot be read (needed before the source is removed). */
  async function collectEntries(path: string, strict = false): Promise<{ files: string[]; dirs: string[] }> {
    if ((await store.info(path)) !== null) return { files: [path], dirs: [] };
    const files: string[] = [];
    const dirs: string[] = [path];
    let entries;
    try {
      entries = await store.list(path, { strict });
    } catch {
      if (strict) throw new Error(`Cannot read everything in "${path}". Nothing was moved or copied.`);
      return { files, dirs: [] };
    }
    for (const e of entries) {
      const child = `${path}/${e.name}`;
      if (e.kind === 'dir') {
        const sub = await collectEntries(child, strict);
        files.push(...sub.files);
        dirs.push(...sub.dirs);
      } else {
        files.push(child);
      }
    }
    return { files, dirs };
  }

  async function freeName(dir: string, name: string, suffix = ' copy'): Promise<string> {
    const first = joinPath(dir, name);
    if (!first) throw new Error(`Invalid path: ${name}`);
    if (!(await pathExists(first))) return first;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 1; ; i++) {
      const candidate = joinPath(dir, `${stem}${suffix}${i > 1 ? ` ${i}` : ''}${ext}`);
      if (candidate && !(await pathExists(candidate))) return candidate;
    }
  }

  function decodeBase64(b64: string, name: string): Uint8Array {
    const estimated = Math.ceil((b64.length * 3) / 4);
    if (estimated > MAX_IMPORT_BYTES) {
      throw new Error(`File "${name}" exceeds the 50 MB import size limit`);
    }
    const bin = atob(b64);
    if (bin.length > MAX_IMPORT_BYTES) {
      throw new Error(`File "${name}" exceeds the 50 MB import size limit`);
    }
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function remember(path: string) {
    const info = await store.info(path);
    if (info) known.set(path, { modifiedAt: info.modifiedAt, size: info.size });
  }

  async function readText(path: string): Promise<string> {
    // Stat before reading: a write in between then shows as a change at the next check.
    const info = await store.info(path);
    const text = decoder.decode(await store.readBytes(path));
    if (info) known.set(path, { modifiedAt: info.modifiedAt, size: info.size });
    return text;
  }

  /** Rewrites links in a file, keeping its BOM. Files that are not UTF-8 are left alone. */
  async function rewriteFile(path: string, fix: (text: string) => string | null) {
    const bytes = await store.readBytes(path);
    const text = decodeExact(bytes);
    if (text === null) return;
    const next = fix(text);
    if (next === null) return;
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    await store.writeBytes(path, encoder.encode(bom ? `\uFEFF${next}` : next));
  }

  /** Same lookup order as the VS Code host: next to the document, then from the folder top. */
  async function resolveReadable(rel: string, docRel?: string): Promise<string> {
    if (/^([a-z]+:|\/|\\)/i.test(rel)) throw new Error(`File not found: ${rel}`);
    const doc = docRel ? normalizePath(docRel) : null;
    if (doc) {
      const nextToDoc = joinPath(parentDir(doc), rel);
      if (await exists(nextToDoc)) return nextToDoc!;
    }
    const direct = normalizePath(rel);
    if (await exists(direct)) return direct!;
    if (!docRel && currentPath) {
      const nextToCurrent = joinPath(parentDir(currentPath), rel);
      if (await exists(nextToCurrent)) return nextToCurrent!;
    }
    throw new Error(`File not found: ${rel}`);
  }

  /**
   * A folder that cannot be read shows no children, so one bad folder never empties its
   * siblings. The top folder is the exception: failing there must reach the user.
   */
  async function walk(dir: string, signal?: AbortSignal): Promise<FileTreeNode[]> {
    throwIfAborted(signal);
    let entries;
    try {
      entries = await store.list(dir);
    } catch (err) {
      if (dir) return [];
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Could not read the folder "${store.name}": ${reason}`);
    }
    const files: FileTreeNode[] = [];
    const dirs = await Promise.all(
      entries.flatMap((e) => {
        if (SKIP_NAMES.has(e.name)) return [];
        const path = dir ? `${dir}/${e.name}` : e.name;
        if (e.kind !== 'dir') {
          files.push({ name: e.name, path, kind: 'file' });
          return [];
        }
        return [walk(path, signal).then((children): FileTreeNode => ({ name: e.name, path, kind: 'dir', children }))];
      })
    );
    const byName = (a: FileTreeNode, b: FileTreeNode) => a.name.localeCompare(b.name);
    return [...dirs.sort(byName), ...files.sort(byName)];
  }

  /** Saved settings text as an object; broken text reads as empty. */
  function storedSettings(): Record<string, any> {
    try {
      const parsed = JSON.parse(env.loadSettings() ?? '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  async function readDiagrams(doc: string, paths: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const rel of paths) {
      const path = joinPath(parentDir(doc), rel);
      if (path && (await exists(path))) out[rel] = await readText(path);
    }
    return out;
  }

  /**
   * Cheap pass over closed Markdown files: only last-modified time and size, never contents.
   * Waits at least 10 times as long as the last pass took, and never runs twice at once.
   */
  async function sweepClosedFiles() {
    if (!lastTree || sweeping) return;
    const started = now();
    if (started - lastSweep < sweepWait) return;
    sweeping = true;
    try {
      await statClosedFiles(lastTree);
    } finally {
      lastSweep = now();
      sweepWait = Math.max(SWEEP_EVERY_MS, 10 * (lastSweep - started));
      sweeping = false;
    }
  }

  const stampOf = (info: { modifiedAt: number; size: number }): string => `${info.modifiedAt}:${info.size}`;

  async function statClosedFiles(tree: Set<string>) {
    const paths = [...tree].filter((p) => (isMarkdown(p) || isSpecSidecar(p) || p === SPEC_CONFIG_FILE) && p !== currentPath);
    for (const path of [...seen.keys()]) if (!paths.includes(path)) seen.delete(path);
    for (const path of paths) {
      let info;
      try {
        info = await store.info(path);
      } catch {
        continue;
      }
      if (!info) {
        seen.delete(path);
        continue;
      }
      const stamp = stampOf(info);
      const before = seen.get(path);
      seen.set(path, stamp);
      if (before !== undefined && before !== stamp) activity.emit(path, 'changed');
    }
  }

  async function scanReviewedCopies(): Promise<ReviewedScanResult> {
    const copies = env.reviewedCopies;
    const result: ReviewedScanResult = { changed: [], deleted: [], untracked: 0 };
    if (!copies) return result;
    const all = [...flattenFiles(await walk(''))];
    const markdown = all.filter(isMarkdown);
    const lf = (t: string) => t.replace(/\r\n/g, '\n');
    let stored = copies.size ? await copies.size() : 0;
    for (let i = 0; i < markdown.length; i += SCAN_BATCH) {
      await Promise.all(
        markdown.slice(i, i + SCAN_BATCH).map(async (path) => {
          try {
            const info = await store.info(path);
            if (!info) return;
            if (info.size > MAX_REVIEWED_CHARS) {
              result.untracked++;
              return;
            }
            const text = decoder.decode(await store.readBytes(path));
            if (text.length > MAX_REVIEWED_CHARS) {
              result.untracked++;
              return;
            }
            const copy = await copies.get(copyKey(path));
            if (copy !== null) {
              if (lf(copy) !== lf(text)) result.changed.push(path);
            } else if (stored < MAX_REVIEWED) {
              await copies.set(copyKey(path), text);
              stored++;
            } else {
              result.untracked++;
            }
          } catch {
            // Unreadable file: skipped this time.
          }
        })
      );
      await new Promise((r) => setTimeout(r, 0));
    }
    if (copies.keys) {
      const prefix = `${workspaceKey}\u0000`;
      const present = new Set(all);
      for (const key of await copies.keys(prefix)) {
        const path = key.slice(prefix.length);
        if (!present.has(path)) result.deleted.push(path);
      }
    }
    result.changed.sort();
    result.deleted.sort();
    return result;
  }

  async function searchText(
    query: string,
    opts?: { limit?: number; scope?: 'spec' | 'full'; withinPath?: string; signal?: AbortSignal }
  ): Promise<TextHit[]> {
    const signal = opts?.signal;
    throwIfAborted(signal);
    const trimmed = query.trim();
    if (!trimmed) return [];
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    const scope = opts?.scope ?? 'spec';
    const withinPath = opts?.withinPath ? normalizePath(opts.withinPath) : null;
    if (opts?.withinPath && withinPath === null) return [];
    const needle = trimmed.toLowerCase();
    const files = [...flattenFiles(await walk('', signal))].filter((file) => {
      if (withinPath && file !== withinPath && !file.startsWith(`${withinPath}/`)) return false;
      if (isLinkBinaryExtension(file)) return false;
      return scope === 'full' || isSpecSearchFile(file);
    });
    const hits: TextHit[] = [];
    let scanned = 0;
    const SEARCH_CONCURRENCY = 8;

    const scanCandidate = async (path: string): Promise<{ counted: boolean; fileHits: TextHit[] }> => {
      let bytes: Uint8Array;
      try {
        throwIfAborted(signal);
        const info = await store.info(path);
        if (!info || info.size > MAX_SEARCH_FILE_BYTES) return { counted: false, fileHits: [] };
        throwIfAborted(signal);
        bytes = await store.readBytes(path);
      } catch {
        throwIfAborted(signal);
        return { counted: false, fileHits: [] };
      }
      if (bytes.length > MAX_SEARCH_FILE_BYTES || looksBinary(bytes)) {
        return { counted: false, fileHits: [] };
      }

      const fileHits: TextHit[] = [];
      const text = decoder.decode(bytes);
      const lines = text.split(/\r?\n/);
      const trackHeadings = isMarkdownDoc(path);
      const headingStack: Array<{ level: number; text: string; slug: string }> = [];
      let fenceChar: '`' | '~' | null = null;
      let fenceLen = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (trackHeadings) {
          if (fenceChar) {
            const closeMatch = line.match(/^\s*(`+|~+)\s*$/);
            if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
              fenceChar = null;
              fenceLen = 0;
            }
          } else {
            const openMatch = line.match(/^\s*(`{3,}|~{3,})/);
            if (openMatch) {
              fenceChar = openMatch[1][0] as '`' | '~';
              fenceLen = openMatch[1].length;
            } else {
              const headingMatch = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
              if (headingMatch) {
                const level = headingMatch[1].length;
                const rawText = headingMatch[2].trim();
                const slug = slugifyHeading(rawText);
                if (slug) {
                  const headingText = stripSimpleMarkdown(rawText) || rawText;
                  while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
                    headingStack.pop();
                  }
                  headingStack.push({ level, text: headingText, slug });
                }
              }
            }
          }
        }

        if (line.toLowerCase().includes(needle)) {
          const hit: TextHit = {
            path,
            line: i + 1,
            snippet: formatSnippet(line),
          };
          if (headingStack.length > 0) {
            hit.headingSlug = headingStack[headingStack.length - 1].slug;
            hit.headingTrail = headingStack.map((h) => h.text);
          }
          fileHits.push(hit);
          if (fileHits.length >= limit) break;
        }
      }

      return { counted: true, fileHits };
    };

    for (let idx = 0; idx < files.length; ) {
      if (hits.length >= limit || scanned >= MAX_SEARCH_FILES) break;
      const batchSize = Math.min(SEARCH_CONCURRENCY, files.length - idx, Math.max(1, MAX_SEARCH_FILES - scanned));
      const batch = files.slice(idx, idx + batchSize);
      idx += batchSize;
      const results = await Promise.all(batch.map((path) => scanCandidate(path)));
      throwIfAborted(signal);
      for (const res of results) {
        if (hits.length >= limit || scanned >= MAX_SEARCH_FILES) break;
        if (res.counted) scanned++;
        for (const hit of res.fileHits) {
          hits.push(hit);
          if (hits.length >= limit) break;
        }
      }
    }

    return hits;
  }

  async function findReferences(
    relativePath: string,
    opts?: { signal?: AbortSignal }
  ): Promise<FindReferencesResult> {
    const signal = opts?.signal;
    throwIfAborted(signal);
    const targetPath = normalizePath(relativePath);
    if (!targetPath) return { groups: [], totalMatches: 0 };

    const files = [...flattenFiles(await walk('', signal))].filter(
      (file) => isLinkingExtension(file) && !isLinkBinaryExtension(file)
    );
    const scanner = createReferenceScanner({ targetPath });
    const SCAN_CONCURRENCY = 8;
    let hitCap = false;

    const readCandidate = async (path: string): Promise<{ path: string; text: string } | null> => {
      try {
        throwIfAborted(signal);
        const info = await store.info(path);
        if (!info || info.size > MAX_SCAN_BYTES) return null;
        throwIfAborted(signal);
        const bytes = await store.readBytes(path);
        if (bytes.length > MAX_SCAN_BYTES || looksBinary(bytes)) return null;
        return { path, text: decoder.decode(bytes) };
      } catch {
        throwIfAborted(signal);
        return null;
      }
    };

    for (let idx = 0; idx < files.length && !hitCap; idx += SCAN_CONCURRENCY) {
      throwIfAborted(signal);
      const batch = files.slice(idx, idx + SCAN_CONCURRENCY);
      const results = await Promise.all(batch.map(readCandidate));
      throwIfAborted(signal);
      for (const item of results) {
        if (!item) continue;
        if (!scanner.scanFile(item)) {
          hitCap = true;
          break;
        }
      }
    }

    return scanner.finish();
  }

  async function changed(path: string): Promise<boolean> {
    const info = await store.info(path);
    const before = known.get(path);
    if (!info) return before !== undefined;
    return before !== undefined && (info.modifiedAt !== before.modifiedAt || info.size !== before.size);
  }

  return {
    capabilities: {
      gitHistory: false,
      gitFetch: false,
      gitPush: false,
      dockedFilePanel: true,
      ...(readOnly ? { readOnly: true } : {}),
    },

    getActivePath: async () => currentPath,
    async listTree() {
      const tree = await walk('');
      lastTree = flattenFiles(tree);
      return tree;
    },
    readFile: async (rel) => readText(inside(rel)),
    async readMarkdownFiles(paths) {
      const out: ({ path: string; text: string } | null)[] = [];
      // In batches, so a long list does not open every file at once.
      for (let i = 0; i < paths.length; i += SCAN_BATCH) {
        const batch = paths.slice(i, i + SCAN_BATCH).map(async (requested) => {
          const path = normalizePath(requested);
          if (!path || !isSpecInput(path)) return null;
          try {
            const info = await store.info(path);
            if (!info || info.size > MAX_MARKDOWN_BYTES) return null;
            // What the spec board shows. Without it, an edit before the first sweep stays unnoticed.
            if (!seen.has(path)) seen.set(path, stampOf(info));
            // Not `readText`: these files are not on screen, so they are not watched for changes.
            return { path: requested, text: decoder.decode(await store.readBytes(path)) };
          } catch {
            return null;
          }
        });
        out.push(...(await Promise.all(batch)));
      }
      return out.filter((file) => file !== null);
    },
    readTextFile: async (rel, docRel) => readText(await resolveReadable(rel, docRel)),
    readBinary: async (rel, docRel) => store.readBytes(await resolveReadable(rel, docRel)),
    async getAssetUrl(rel, docRel) {
      const path = await resolveReadable(rel, docRel);
      return env.assetUrl(baseName(path), await store.readBytes(path), path);
    },
    async getFileInfo(rel, docRel): Promise<FileMetadata> {
      const path = await resolveReadable(rel, docRel);
      const info = (await store.info(path))!;
      return { name: baseName(path), size: info.size, modifiedAt: new Date(info.modifiedAt).toISOString() };
    },
    async openExternal(rel, docRel) {
      const path = await resolveReadable(rel, docRel);
      env.openRaw(baseName(path), await store.readBytes(path));
    },
    async openExternalUrl(url) {
      const trimmed = url.trim();
      if (!/^(?:https?:\/\/|mailto:)/i.test(trimmed)) {
        throw new Error(`Blocked external URL with unsupported scheme: ${url}`);
      }
      env.openExternalUrl?.(trimmed);
    },
    async openSourceFile(rel, docRel) {
      const path = await resolveReadable(rel, docRel);
      env.openRaw(baseName(path), await store.readBytes(path));
    },
    async saveFile(rel, content) {
      assertWritable();
      const path = inside(rel);
      await store.writeBytes(path, encoder.encode(content));
      await remember(path);
      // The app wrote the pins itself: the next sweep must not call that a change.
      if (path === SPEC_CONFIG_FILE) seen.delete(path);
      rewritten.emit([path]);
    },
    async openFile(rel) {
      currentPath = rel ? inside(rel) : '';
      diagramDoc = '';
      diagramPaths = [];
      env.showingFile(currentPath);
    },
    initialView: env.initialView,
    async openInNewTab(rel, headingSlug, docRel, view) {
      if (!rel) return env.openTab('', null);
      if (rel === BOARD_VIEW_PATH) return env.openTab(rel, headingSlug ?? null);
      const path = await resolveReadable(rel, docRel);
      if (isSpecBrowserFile(path)) env.openTab(path, headingSlug ?? null, view);
      else env.openRaw(baseName(path), await store.readBytes(path));
    },
    ...(env.getOpenTabs && env.switchToTab
      ? {
          getOpenTabs: async () => env.getOpenTabs!(),
          switchToTab: async (tabId: string) => {
            await env.switchToTab!(tabId);
          },
          ...(env.closeTab
            ? {
                closeTab: async (tabId: string) => {
                  await env.closeTab!(tabId);
                },
              }
            : {}),
        }
      : {}),
    ...(env.onDirtyChange
      ? {
          dirtyStateChanged(state) {
            env.onDirtyChange!(state.path ? inside(state.path) : '', state.dirty);
          },
        }
      : {}),
    ...(env.onOpenTabsChanged
      ? { onOpenTabsChanged: (cb: () => void) => env.onOpenTabsChanged!(cb) }
      : {}),
    ...(env.onReviewedElsewhere
      ? {
          onReviewedCopyChanged: (cb: (path: string) => void) =>
            env.onReviewedElsewhere!((rel) => {
              const path = normalizePath(rel);
              if (path) cb(path);
            }),
        }
      : {}),
    async getFileMtimes() {
      const out: Record<string, number> = {};
      const files = [...(lastTree ?? flattenFiles(await walk('')))].filter(isMarkdownDoc);
      for (let i = 0; i < files.length; i += SCAN_BATCH) {
        await Promise.all(
          files.slice(i, i + SCAN_BATCH).map(async (path) => {
            try {
              const info = await store.info(path);
              if (info) out[path] = info.modifiedAt;
            } catch {
              // Unreadable file: no time for it.
            }
          })
        );
      }
      return out;
    },
    async consumeInitialHeading(rel) {
      if (!pendingHeading || pendingHeading.path !== normalizePath(rel)) return null;
      const slug = pendingHeading.slug;
      pendingHeading = null;
      return slug;
    },
    async readHtmlDiagrams(docRel, paths) {
      const doc = normalizePath(docRel);
      if (!doc) return {};
      diagramDoc = doc;
      diagramPaths = paths;
      return readDiagrams(doc, paths);
    },
    async saveHtmlDiagram(docRel, rel, html) {
      assertWritable();
      const doc = normalizePath(docRel);
      const path = doc ? joinPath(parentDir(doc), rel) : null;
      if (!path) throw new Error(`Blocked save outside the opened folder: ${rel}`);
      await store.writeBytes(path, encoder.encode(html));
      await remember(path);
      diagramSaved.emit(rel);
    },
    async exportHtmlFile(suggestedFileName, html) {
      if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = suggestedFileName || 'spec-review.html';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
    async pickHtmlFile() {
      if (typeof document === 'undefined') return null;
      return new Promise<{ name: string; content: string } | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.html,.htm,text/html';
        let settled = false;
        const finish = (value: { name: string; content: string } | null) => {
          if (settled) return;
          settled = true;
          input.remove();
          resolve(value);
        };
        input.addEventListener('change', async () => {
          const file = input.files?.[0];
          if (!file) {
            finish(null);
            return;
          }
          try {
            const content = await file.text();
            finish({ name: file.name, content });
          } catch {
            finish(null);
          }
        });
        input.addEventListener('cancel', () => finish(null));
        input.style.display = 'none';
        document.body.appendChild(input);
        input.click();
      });
    },
    copyToClipboard: (text) => env.copyText(text).catch(() => {}),
    // Copies are keyed by the folder's stable id + path.
    getReviewedCopy: async (rel) => (env.reviewedCopies ? env.reviewedCopies.get(copyKey(rel)) : null),
    saveReviewedCopy: async (rel, text) => {
      await env.reviewedCopies?.set(copyKey(rel), text);
      env.announceReviewed?.(inside(rel));
    },
    deleteReviewedCopy: async (rel) => {
      await env.reviewedCopies?.delete?.(copyKey(rel));
      env.announceReviewed?.(inside(rel));
    },
    scanReviewedCopies,
    // No merge editor in a browser: the conflict stays in the file for the user to fix.
    openMergeEditor: async () => {},
    async getSettings() {
      // Broken saved settings read as empty: the defaults apply.
      const { byFolder, ...stored } = storedSettings();
      return { ...DEFAULT_SETTINGS, ...stored, ...byFolder?.[workspaceKey], ideTheme: env.getTheme() };
    },
    async saveSettings(settings) {
      const global: Record<string, unknown> = { ...settings };
      // Read again at each save, so what other folders saved is kept.
      const byFolder = { ...storedSettings().byFolder };
      const folder: Record<string, unknown> = { ...byFolder[workspaceKey] };
      for (const key of FOLDER_SETTING_KEYS) {
        if (key in global) folder[key] = global[key];
        delete global[key];
      }
      delete global.byFolder;
      if (Object.keys(folder).length) byFolder[workspaceKey] = folder;
      env.storeSettings(JSON.stringify(Object.keys(byFolder).length ? { ...global, byFolder } : global));
      settingsChanged.emit({ ...DEFAULT_SETTINGS, ...global, ...folder, ideTheme: env.getTheme() });
    },
    async getAccessHistory() {
      try {
        const parsed = JSON.parse(env.loadAccessHistory?.(workspaceKey) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter(isAccessHistoryEntry) : [];
      } catch {
        return [];
      }
    },
    async saveAccessHistory(entries) {
      const valid = Array.isArray(entries) ? entries.filter(isAccessHistoryEntry) : [];
      env.storeAccessHistory?.(workspaceKey, JSON.stringify(valid));
      accessHistoryChanged.emit(valid);
    },
    async clearAllLocalData() {
      await env.reviewedCopies?.clear?.();
      await env.forgetFolder?.();
      await env.clearLocalStorage?.();
      settingsChanged.emit({ ...DEFAULT_SETTINGS, ideTheme: env.getTheme() });
      accessHistoryChanged.emit([]);
    },
    getWorkspaceRoot: async () => store.name,
    searchText,
    findReferences,
    getTheme: async () => env.getTheme(),
    async saveReviewSnip(fileName, pngBase64) {
      assertWritable();
      if (!/^[\w.-]+\.png$/.test(fileName)) throw new Error('Invalid snip name');
      if (!(await exists('.spec-review/.gitignore'))) {
        await store.writeBytes('.spec-review/.gitignore', encoder.encode('*\n'));
      }
      const bytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
      await store.writeBytes(`${SNIP_DIR}/${fileName}`, bytes);
      return `${SNIP_DIR}/${fileName}`;
    },
    async clearReviewSnips() {
      assertWritable();
      await store.remove(SNIP_DIR);
    },
    async savePastedAsset(docRel, fileName, base64) {
      assertWritable();
      const doc = normalizePath(docRel);
      if (!doc) throw new Error(`Blocked save outside the opened folder: ${docRel}`);
      const safeName = sanitizePastedAssetFileName(fileName);
      const b64 = typeof base64 === 'string' ? base64 : '';
      const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
      const estimated = Math.floor((b64.length * 3) / 4) - padding;
      if (estimated > MAX_IMPORT_BYTES) {
        throw new Error(`Pasted image "${safeName}" exceeds the 50 MB size limit`);
      }
      const bin = atob(b64);
      if (bin.length > MAX_IMPORT_BYTES) {
        throw new Error(`Pasted image "${safeName}" exceeds the 50 MB size limit`);
      }
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const assetsDir = joinPath(parentDir(doc), 'assets');
      if (!assetsDir) throw new Error(`Blocked save outside the opened folder: ${docRel}`);
      const dotIdx = safeName.lastIndexOf('.');
      const stem = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
      const ext = dotIdx > 0 ? safeName.slice(dotIdx) : '';
      let finalName = safeName;
      let targetPath = joinPath(assetsDir, finalName);
      for (let i = 2; targetPath && (await store.info(targetPath)); i++) {
        finalName = `${stem}-${i}${ext}`;
        targetPath = joinPath(assetsDir, finalName);
      }
      if (!targetPath) throw new Error(`Blocked save outside the opened folder: ${fileName}`);
      await store.writeBytes(targetPath, bytes);
      await remember(targetPath);
      lastTree?.add(targetPath);
      treeChanged.emit();
      return `assets/${finalName}`;
    },

    async fileOp(op: FileOp): Promise<FileOpResult> {
      const toAbs = (rel: string) => `/${rel}`;
      const fromAbs = (abs: string) => abs.replace(/^\/+/, '');
      const isLinking = (abs: string) => LINKING_EXTENSIONS.has(getFileExtension(abs).toLowerCase());

      type LinkPlan = { oldRel: string; newRel: string; fix(text: string): string | null }[];

      async function planLinkUpdates(moves: { from: string; to: string; isDir: boolean }[]): Promise<{
        plan: LinkPlan;
        mentioned: string[];
      }> {
        const allFiles = [...flattenFiles(await walk(''))];
        const fileSet = new Set(allFiles);
        const absMoves = moves.map((m) => ({ from: toAbs(m.from), to: toAbs(m.to), isDir: m.isDir }));
        const mover = makeMover(absMoves, false);
        const existsAbs = (abs: string) => fileSet.has(fromAbs(abs));
        const scanner = createLinkScanner(absMoves, {
          caseInsensitive: false,
          mover,
          isLinking,
          rewrite: (f: ScanFile) => {
            const newS = mover(f.file) ?? f.file;
            return rewriteLinks(f.text, f.file, newS, mover, { root: '/', exists: existsAbs });
          },
        });
        for (const rel of allFiles) {
          if (isLinkBinaryExtension(rel)) continue;
          try {
            const info = await store.info(rel);
            if (!info || info.size > MAX_SCAN_BYTES) continue;
            const bytes = await store.readBytes(rel);
            if (bytes.byteLength > MAX_SCAN_BYTES || looksBinary(bytes)) continue;
            // Not UTF-8: it could not be saved back unchanged, so its links are not updated.
            const text = decodeExact(bytes);
            if (text === null) continue;
            scanner.scanFile({ file: toAbs(rel), text });
          } catch {
            // Skip unreadable file.
          }
        }
        const found = scanner.finish();
        return {
          plan: found.affected.map((a) => {
            const newS = mover(a.file) ?? a.file;
            return {
              oldRel: fromAbs(a.file),
              newRel: fromAbs(newS),
              fix: (text: string) =>
                rewriteLinks(text, a.file, newS, mover, { root: '/', exists: existsAbs }),
            };
          }),
          mentioned: found.mentioned.map(fromAbs),
        };
      }

      async function confirmLinkUpdates(
        moves: { from: string; to: string; isDir: boolean }[],
        verb: 'Moving' | 'Renaming'
      ): Promise<LinkPlan | null> {
        const { plan, mentioned } = await planLinkUpdates(moves);
        if (plan.length === 0 && mentioned.length === 0) return plan;
        if (!env.confirm) return plan;
        const names = plan.map((p) => p.newRel);
        const what = moves.length === 1 ? `"${baseName(moves[0].from)}"` : `${moves.length} items`;
        const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
        const also = mentioned.length ? [{ heading: 'Also mentioned in (not changed)', items: mentioned }] : [];
        if (plan.length === 0) {
          const pick = await env.confirm({
            title: 'Update links?',
            message: `${verb} ${what}: no links need updating, but ${count(mentioned.length)} mention it.`,
            sections: also,
            buttons: [{ id: 'ok', label: verb === 'Renaming' ? 'Rename' : 'Move', primary: true }],
          });
          return pick === 'ok' ? plan : null;
        }
        const pick = await env.confirm({
          title: 'Update links?',
          message: `${verb} ${what} affects links in ${count(names.length)}.`,
          sections: [{ heading: 'Files with affected links', items: names }, ...also],
          buttons: [
            { id: 'update', label: 'Update links', primary: true },
            { id: 'skip', label: verb === 'Renaming' ? 'Rename without updating' : 'Move without updating' },
          ],
        });
        if (pick === 'update') return plan;
        if (pick === 'skip') return [];
        return null;
      }

      async function applyMoves(moves: Move[], verb: 'Moving' | 'Renaming' = 'Moving'): Promise<string[]> {
        if (moves.length === 0) return [];
        const detailed = await Promise.all(
          moves.map(async (m) => ({ ...m, isDir: await isDirPath(m.from) }))
        );
        const plan = await confirmLinkUpdates(detailed, verb);
        if (!plan) return [];

        const movedFiles: { from: string; to: string }[] = [];
        // Read every folder in full first: an unreadable part must stop the move before anything changes.
        const contents = await Promise.all(detailed.map((m) => collectEntries(m.from, true)));
        for (const [i, m] of detailed.entries()) {
          const collected = contents[i];
          if (m.isDir) {
            await store.createDir(m.to);
            for (const d of collected.dirs) {
              const suffix = d.slice(m.from.length);
              await store.createDir(`${m.to}${suffix}`);
            }
            for (const f of collected.files) {
              const suffix = f.slice(m.from.length);
              const destFile = `${m.to}${suffix}`;
              const bytes = await store.readBytes(f);
              await store.writeBytes(destFile, bytes);
              movedFiles.push({ from: f, to: destFile });
            }
          } else {
            const bytes = await store.readBytes(m.from);
            await store.writeBytes(m.to, bytes);
            movedFiles.push({ from: m.from, to: m.to });
          }
          await store.remove(m.from);
        }

        // Keep reviewed copies, known/seen caches, and tree in sync.
        const fixByOldRel = new Map(plan.map((p) => [p.oldRel, p.fix]));
        for (const mf of movedFiles) {
          known.delete(mf.from);
          seen.delete(mf.from);
          lastTree?.delete(mf.from);
          lastTree?.add(mf.to);
          await remember(mf.to);
          if (env.reviewedCopies) {
            const oldCopy = await env.reviewedCopies.get(copyKey(mf.from));
            if (oldCopy !== null) {
              const fix = fixByOldRel.get(mf.from);
              await env.reviewedCopies.set(copyKey(mf.to), (fix ? fix(oldCopy) : null) ?? oldCopy);
              await env.reviewedCopies.delete?.(copyKey(mf.from));
            }
          }
        }

        for (const p of plan) {
          // Rewrite what is in the file now: it may have changed while the question was open.
          await rewriteFile(p.newRel, p.fix);
          await remember(p.newRel);
          if (env.reviewedCopies && !movedFiles.some((mf) => mf.to === p.newRel)) {
            const oldCopy = await env.reviewedCopies.get(copyKey(p.newRel));
            if (oldCopy !== null) {
              const fixed = p.fix(oldCopy);
              if (fixed !== null) {
                await env.reviewedCopies.set(copyKey(p.newRel), fixed);
                env.announceReviewed?.(p.newRel);
              }
            }
          }
        }

        treeChanged.emit();
        for (const mf of movedFiles) {
          activity.emit(mf.from, 'deleted');
          activity.emit(mf.to, 'created');
        }
        for (const p of plan) {
          if (!movedFiles.some((mf) => mf.to === p.newRel)) {
            activity.emit(p.newRel, 'changed');
          }
        }

        if (currentPath) {
          const mover = makeMover(
            detailed.map((m) => ({ from: toAbs(m.from), to: toAbs(m.to) })),
            false
          );
          const nextAbs = mover(toAbs(currentPath));
          if (nextAbs) {
            const nextRel = fromAbs(nextAbs);
            const movedFrom = currentPath;
            currentPath = nextRel;
            env.showingFile(nextRel);
            switchFile.emit(nextRel, null, { movedFrom });
          }
        }

        return moves.map((m) => m.to);
      }

      async function moveAll(sources: string[], targetDir: string): Promise<string[]> {
        const moves: Move[] = [];
        for (const src of sources) {
          const dest = joinPath(targetDir, baseName(src));
          if (!dest) throw new Error(`Invalid destination for "${src}"`);
          if (src === dest) continue;
          if (targetDir && isInsidePath(targetDir, src)) {
            throw new Error(`Cannot move "${baseName(src)}" into itself`);
          }
          if (await pathExists(dest)) {
            throw new Error(`"${baseName(src)}" already exists in that folder`);
          }
          // Case-insensitive: most disks treat "A.md" and "a.md" as the same file.
          if (moves.some((m) => m.to.toLowerCase() === dest.toLowerCase())) {
            throw new Error(`Two of the selected items are named "${baseName(src)}". Nothing was moved.`);
          }
          moves.push({ from: src, to: dest });
        }
        return applyMoves(moves, 'Moving');
      }

      async function copyAll(sources: string[], targetDir: string, fixLinks = true): Promise<string[]> {
        const copies: Move[] = [];
        const copiedFiles: { from: string; to: string }[] = [];
        const allFiles = fixLinks ? new Set(flattenFiles(await walk(''))) : null;

        for (const src of sources) {
          const srcIsDir = await isDirPath(src);
          if (srcIsDir && targetDir && isInsidePath(targetDir, src) && targetDir !== parentDir(src)) {
            throw new Error(`Cannot copy "${baseName(src)}" into itself`);
          }
          const dest = await freeName(targetDir, baseName(src));
          const collected = await collectEntries(src, true);
          if (srcIsDir) {
            await store.createDir(dest);
            for (const d of collected.dirs) {
              const suffix = d.slice(src.length);
              await store.createDir(`${dest}${suffix}`);
            }
            for (const f of collected.files) {
              const suffix = f.slice(src.length);
              const destFile = `${dest}${suffix}`;
              await store.writeBytes(destFile, await store.readBytes(f));
              copiedFiles.push({ from: f, to: destFile });
            }
          } else {
            await store.writeBytes(dest, await store.readBytes(src));
            copiedFiles.push({ from: src, to: dest });
          }
          copies.push({ from: src, to: dest });
        }

        if (fixLinks && allFiles) {
          const mover = makeMover(
            copies.map((c) => ({ from: toAbs(c.from), to: toAbs(c.to) })),
            false
          );
          const existsAbs = (abs: string) => allFiles.has(fromAbs(abs));
          for (const cf of copiedFiles) {
            if (!isLinking(cf.to)) continue;
            try {
              await rewriteFile(cf.to, (text) =>
                rewriteLinks(text, toAbs(cf.from), toAbs(cf.to), mover, { root: '/', exists: existsAbs })
              );
            } catch {
              // Skip unreadable file.
            }
          }
        }

        for (const cf of copiedFiles) {
          lastTree?.add(cf.to);
          await remember(cf.to);
        }
        treeChanged.emit();
        for (const cf of copiedFiles) activity.emit(cf.to, 'created');
        return copies.map((c) => c.to);
      }

      function checkRelSegments(relPath: string): string[] {
        if (!relPath || relPath.startsWith('/') || relPath.includes('\\')) {
          throw new Error(`"${relPath}" is not a valid relative path`);
        }
        const parts = relPath.split('/');
        if (!parts.length || parts.some((p) => !p)) {
          throw new Error(`"${relPath}" is not a valid relative path`);
        }
        return parts.map((p) => checkName(p));
      }

      async function writeNew(
        dir: string,
        files: { name: string; data: Uint8Array }[],
        dirs: string[] = []
      ): Promise<string[]> {
        const out: string[] = [];
        const createdFiles: string[] = [];
        const rootDirMap = new Map<string, string>();
        const resolveTopDir = async (top: string): Promise<string> => {
          const existing = rootDirMap.get(top);
          if (existing) return existing;
          const mapped = await freeName(dir, top, '');
          rootDirMap.set(top, mapped);
          out.push(mapped);
          return mapped;
        };

        for (const dirRel of dirs) {
          const segs = checkRelSegments(dirRel);
          const mappedTop = await resolveTopDir(segs[0]);
          const destDir = segs.length === 1 ? mappedTop : `${mappedTop}/${segs.slice(1).join('/')}`;
          await store.createDir(destDir);
        }

        for (const f of files) {
          const segs = checkRelSegments(f.name);
          let dest: string;
          if (segs.length === 1) {
            dest = await freeName(dir, segs[0], '');
            out.push(dest);
          } else {
            const mappedTop = await resolveTopDir(segs[0]);
            dest = `${mappedTop}/${segs.slice(1).join('/')}`;
          }
          await store.writeBytes(dest, f.data);
          await remember(dest);
          lastTree?.add(dest);
          createdFiles.push(dest);
        }
        treeChanged.emit();
        for (const p of createdFiles) activity.emit(p, 'created');
        return out;
      }

      async function runOp(): Promise<FileOpResult> {
        switch (op.op) {
          case 'newFile': {
            assertWritable();
            let name = checkName(op.name);
            if (!getFileExtension(name)) name += '.md';
            const dir = insideDir(op.dir);
            const dest = joinPath(dir, name);
            if (!dest) throw new Error(`Invalid file path: ${name}`);
            if (await pathExists(dest)) throw new Error(`"${name}" already exists`);
            const ext = getFileExtension(name).toLowerCase();
            const title = ext ? name.slice(0, -ext.length) : name;
            const body = ext === '.md' ? `# ${title}\n` : '';
            return { paths: await writeNew(dir, [{ name, data: encoder.encode(body) }]) };
          }
          case 'newFolder': {
            assertWritable();
            const dir = insideDir(op.dir);
            const name = checkName(op.name);
            const dest = joinPath(dir, name);
            if (!dest) throw new Error(`Invalid folder path: ${name}`);
            if (await pathExists(dest)) throw new Error(`"${name}" already exists`);
            await store.createDir(dest);
            treeChanged.emit();
            return { paths: [dest] };
          }
          case 'rename': {
            assertWritable();
            const src = inside(op.path);
            const name = checkName(op.newName);
            const dest = joinPath(parentDir(src), name);
            if (!dest) throw new Error(`Invalid file name: ${op.newName}`);
            if (src === dest) return { paths: [src] };
            if (await pathExists(dest)) throw new Error(`"${op.newName}" already exists`);
            return { paths: await applyMoves([{ from: src, to: dest }], 'Renaming') };
          }
          case 'move': {
            assertWritable();
            return { paths: await moveAll(op.paths.map(inside), insideDir(op.targetDir)) };
          }
          case 'copy': {
            assertWritable();
            return { paths: await copyAll(op.paths.map(inside), insideDir(op.targetDir)) };
          }
          case 'duplicate': {
            assertWritable();
            const out: string[] = [];
            for (const rel of op.paths) {
              const src = inside(rel);
              out.push(...(await copyAll([src], parentDir(src))));
            }
            return { paths: out };
          }
          case 'clipboard':
            clipboard = { paths: op.paths.map(inside), cut: op.cut };
            // Replaces files copied in the OS, so a paste takes whichever copy came last.
            await env.copyText(clipboard.paths.join('\n')).catch(() => {});
            return { paths: [] };
          case 'paste': {
            assertWritable();
            const target = insideDir(op.targetDir);
            const sources: string[] = [];
            for (const p of clipboard.paths) {
              if (await pathExists(p)) sources.push(p);
            }
            if (sources.length === 0) return { paths: [] };
            if (!clipboard.cut) return { paths: await copyAll(sources, target) };
            const moved = await moveAll(sources, target);
            clipboard = { paths: [], cut: false };
            return { paths: moved };
          }
          case 'delete': {
            assertWritable();
            const sources = op.paths.map(inside);
            if (sources.length === 0) return { paths: [] };
            const what = sources.length === 1 ? `"${baseName(sources[0])}"` : `${sources.length} items`;
            if (env.confirm) {
              const pick = await env.confirm({
                title: `Delete ${what}?`,
                message: 'This will permanently delete the selected items from your folder.',
                buttons: [{ id: 'delete', label: 'Delete', primary: true, danger: true }],
              });
              if (pick !== 'delete') return { paths: [] };
            }
            const deletedFiles: string[] = [];
            for (const src of sources) {
              const collected = await collectEntries(src);
              deletedFiles.push(...collected.files);
              await store.remove(src);
            }
            for (const f of deletedFiles) {
              known.delete(f);
              seen.delete(f);
              lastTree?.delete(f);
              await env.reviewedCopies?.delete?.(copyKey(f));
            }
            treeChanged.emit();
            for (const f of deletedFiles) activity.emit(f, 'deleted');
            return { paths: [] };
          }
          case 'import': {
            assertWritable();
            const target = insideDir(op.targetDir);
            let totalBytes = 0;
            const decoded: { name: string; data: Uint8Array }[] = [];
            for (const f of op.files) {
              const b64 = typeof f.base64 === 'string' ? f.base64 : '';
              const data = decodeBase64(b64, f.name);
              totalBytes += data.byteLength;
              if (totalBytes > MAX_IMPORT_BYTES) {
                throw new Error('Total import size exceeds the 50 MB limit');
              }
              decoded.push({ name: f.name, data });
            }
            return { paths: await writeNew(target, decoded, op.dirs ?? []) };
          }
          case 'importUris':
            return { paths: [] };
          case 'pickImport': {
            assertWritable();
            const target = insideDir(op.targetDir);
            if (!env.pickImportFiles) return { paths: [] };
            const picked = await env.pickImportFiles();
            if (!picked.length) return { paths: [] };
            let totalBytes = 0;
            for (const f of picked) {
              if (f.bytes.byteLength > MAX_IMPORT_BYTES) {
                throw new Error(`Imported file exceeds 50 MB limit: ${f.name}`);
              }
              totalBytes += f.bytes.byteLength;
              if (totalBytes > MAX_IMPORT_BYTES) {
                throw new Error('Total import size exceeds the 50 MB limit');
              }
            }
            return {
              paths: await writeNew(
                target,
                picked.map((f) => ({ name: f.name, data: f.bytes }))
              ),
            };
          }
          case 'copyPath':
            await env.copyText(op.paths.map(inside).join('\n'));
            return { paths: [] };
          case 'copyText':
            await env.copyText(op.text);
            return { paths: [] };
          case 'reveal':
            return { paths: [] };
          default:
            throw new Error('Unknown file operation');
        }
      }

      try {
        return await runOp();
      } catch (err) {
        if (env.showError) {
          env.showError(err instanceof Error ? err.message : String(err));
          return { paths: [] };
        }
        throw err;
      }
    },

    onExternalChange: external.add,
    onFileActivity: activity.add,
    onDiagramSaved: diagramSaved.add,
    onSwitchFile: switchFile.add,
    onThemeChanged: themeChanged.add,
    onTreeChanged: treeChanged.add,
    onFilesRewritten: rewritten.add,
    onSettingsChanged: settingsChanged.add,
    onAccessHistoryChanged: accessHistoryChanged.add,

    navigate(rel, headingSlug) {
      const path = normalizePath(rel);
      if (path === null || path === currentPath) return;
      switchFile.emit(path, headingSlug);
    },

    async checkForChanges(withTree = true) {
      if (withTree && lastTree) {
        const before = lastTree;
        let after: Set<string>;
        try {
          after = flattenFiles(await walk(''));
        } catch {
          return; // Folder unreadable right now: keep the list as it is.
        }
        const added = [...after].filter((p) => !before.has(p));
        const removed = [...before].filter((p) => !after.has(p));
        if (added.length || removed.length) {
          lastTree = after;
          treeChanged.emit();
          added.forEach((p) => activity.emit(p, 'created'));
          removed.forEach((p) => activity.emit(p, 'deleted'));
        }
      }
      await sweepClosedFiles();
      if (!currentPath) return;
      const docChanged = await changed(currentPath);
      const watched =
        diagramDoc === currentPath
          ? diagramPaths.map((rel) => joinPath(parentDir(currentPath), rel)).filter((p): p is string => !!p)
          : [];
      let diagramsChanged = false;
      for (const p of watched) if (await changed(p)) diagramsChanged = true;
      if (!docChanged && !diagramsChanged) return;
      if (docChanged) activity.emit(currentPath, 'changed');
      if (!(await exists(currentPath))) {
        known.delete(currentPath);
        return;
      }
      const isText = (SPEC_TEXT_EXTENSIONS as readonly string[]).includes(getFileExtension(currentPath));
      const content = isText ? await readText(currentPath) : '';
      const htmlDiagrams = watched.length ? await readDiagrams(currentPath, diagramPaths) : undefined;
      external.emit({ path: currentPath, content, ...(htmlDiagrams ? { htmlDiagrams } : {}) });
    },
  };
}
