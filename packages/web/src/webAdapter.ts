import type {
  ExternalChangeEvent,
  FileMetadata,
  FileTreeNode,
  ReviewedScanResult,
  StorageAdapter,
  UserSettings,
} from '../../ui-core/src/adapter.ts';
import {
  getFileExtension,
  isSpecBrowserFile,
  SPEC_TEXT_EXTENSIONS,
} from '../../ui-core/src/previews/previewTypes.ts';
import { slugifyHeading } from '../../ui-core/src/markdown/linkSlicer.ts';
import {
  isSpecSearchFile,
  MAX_SEARCH_FILE_BYTES,
  MAX_SEARCH_FILES,
  type TextHit,
} from '../../ui-core/src/search.ts';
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
const DEFAULT_SETTINGS: UserSettings = { fontSize: 'medium', theme: 'auto', diffMode: 'sticky' };
const MAX_SNIPPET_CHARS = 160;
const BINARY_PROBE_BYTES = 4096;
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.xlsx', '.zip',
  '.woff', '.woff2', '.ttf', '.eot', '.mp4', '.mov', '.exe', '.dll',
  '.vsix', '.ico', '.bmp', '.avif', '.eml', '.msg',
]);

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
  openTab(path: string, headingSlug: string | null): void;
  /** Hand a file to the browser to show or download (PDF, Word...). */
  openRaw(name: string, bytes: Uint8Array): void;
  /** Open an external http(s)/mailto URL in a new browser tab. */
  openExternalUrl?(url: string): void;
  /** Address the page can use to show a file (images). */
  assetUrl(name: string, bytes: Uint8Array): string;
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
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

function flattenFiles(nodes: FileTreeNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === 'file') out.add(n.path);
    else if (n.children) flattenFiles(n.children, out);
  }
  return out;
}

function hasNullByte(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, BINARY_PROBE_BYTES);
  for (let i = 0; i < end; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function isBinaryExtension(path: string): boolean {
  const base = baseName(path);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  return BINARY_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

function isMarkdownDoc(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown');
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
  const known = new Map<string, number>();
  let diagramDoc = '';
  let diagramPaths: string[] = [];
  let lastTree: Set<string> | null = null;
  /** Closed Markdown files: "modified:size" last seen, and when the last sweep ran. */
  const seen = new Map<string, string>();
  let lastSweep = -Infinity;
  const readOnly = Boolean(env.readOnly);
  const now = () => (env.now ? env.now() : Date.now());
  const isMarkdown = (path: string) => path.toLowerCase().endsWith('.md');
  const copyKey = (rel: string) => `${store.name}\u0000${inside(rel)}`;
  const assertWritable = () => {
    if (readOnly) throw new Error('Folder opened in read-only mode');
  };

  const external = listeners<[ExternalChangeEvent]>();
  const activity = listeners<[string, 'created' | 'changed' | 'deleted']>();
  const diagramSaved = listeners<[string]>();
  const switchFile = listeners<[string, string | null]>();
  const themeChanged = listeners<['light' | 'dark']>();
  const treeChanged = listeners<[]>();
  const settingsChanged = listeners<[UserSettings]>();
  const accessHistoryChanged = listeners<[AccessHistoryEntry[]]>();
  env.onThemeChange((t) => themeChanged.emit(t));

  const exists = async (path: string | null) => path !== null && (await store.info(path)) !== null;

  function inside(rel: string): string {
    const path = normalizePath(rel);
    if (path === null || !path) throw new Error(`Path outside the opened folder: ${rel}`);
    return path;
  }

  async function remember(path: string) {
    const info = await store.info(path);
    if (info) known.set(path, info.modifiedAt);
  }

  async function readText(path: string): Promise<string> {
    const text = decoder.decode(await store.readBytes(path));
    await remember(path);
    return text;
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
  async function walk(dir: string): Promise<FileTreeNode[]> {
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
        return [walk(path).then((children): FileTreeNode => ({ name: e.name, path, kind: 'dir', children }))];
      })
    );
    const byName = (a: FileTreeNode, b: FileTreeNode) => a.name.localeCompare(b.name);
    return [...dirs.sort(byName), ...files.sort(byName)];
  }

  async function readDiagrams(doc: string, paths: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const rel of paths) {
      const path = joinPath(parentDir(doc), rel);
      if (path && (await exists(path))) out[rel] = await readText(path);
    }
    return out;
  }

  /** Cheap pass over closed Markdown files: only last-modified time and size, never contents. */
  async function sweepClosedFiles() {
    if (!lastTree) return;
    const t = now();
    if (t - lastSweep < SWEEP_EVERY_MS) return;
    lastSweep = t;
    const paths = [...lastTree].filter((p) => isMarkdown(p) && p !== currentPath);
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
      const stamp = `${info.modifiedAt}:${info.size}`;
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
      const prefix = `${store.name}\u0000`;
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
    opts?: { limit?: number; scope?: 'spec' | 'full'; withinPath?: string }
  ): Promise<TextHit[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const limit = Math.max(1, Math.min(opts?.limit ?? 50, 200));
    const scope = opts?.scope ?? 'spec';
    const withinPath = opts?.withinPath ? normalizePath(opts.withinPath) : null;
    if (opts?.withinPath && withinPath === null) return [];
    const needle = trimmed.toLowerCase();
    const files = [...flattenFiles(await walk(''))].filter((file) => {
      if (withinPath && file !== withinPath && !file.startsWith(`${withinPath}/`)) return false;
      if (isBinaryExtension(file)) return false;
      return scope === 'full' || isSpecSearchFile(file);
    });
    const hits: TextHit[] = [];
    let scanned = 0;

    for (const path of files) {
      if (hits.length >= limit || scanned >= MAX_SEARCH_FILES) break;

      let bytes: Uint8Array;
      try {
        const info = await store.info(path);
        if (!info || info.size > MAX_SEARCH_FILE_BYTES) continue;
        bytes = await store.readBytes(path);
      } catch {
        continue;
      }
      if (bytes.length > MAX_SEARCH_FILE_BYTES || hasNullByte(bytes)) continue;
      scanned++;

      const text = decoder.decode(bytes);
      const lines = text.split(/\r?\n/);
      const trackHeadings = isMarkdownDoc(path);
      let currentHeadingSlug: string | undefined;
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
              const headingMatch = line.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
              if (headingMatch) {
                const slug = slugifyHeading(headingMatch[1].trim());
                if (slug) currentHeadingSlug = slug;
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
          if (currentHeadingSlug) hit.headingSlug = currentHeadingSlug;
          hits.push(hit);
          if (hits.length >= limit) break;
        }
      }
    }

    return hits;
  }

  async function changed(path: string): Promise<boolean> {
    const info = await store.info(path);
    const before = known.get(path);
    if (!info) return before !== undefined;
    return before !== undefined && info.modifiedAt !== before;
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
    readTextFile: async (rel, docRel) => readText(await resolveReadable(rel, docRel)),
    readBinary: async (rel, docRel) => store.readBytes(await resolveReadable(rel, docRel)),
    async getAssetUrl(rel, docRel) {
      const path = await resolveReadable(rel, docRel);
      return env.assetUrl(baseName(path), await store.readBytes(path));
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
      if (!/^(https?:|mailto:)/i.test(trimmed)) {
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
    },
    async openFile(rel) {
      currentPath = rel ? inside(rel) : '';
      diagramDoc = '';
      diagramPaths = [];
      env.showingFile(currentPath);
    },
    async openInNewTab(rel, headingSlug, docRel) {
      const path = await resolveReadable(rel, docRel);
      if (isSpecBrowserFile(path)) env.openTab(path, headingSlug ?? null);
      else env.openRaw(baseName(path), await store.readBytes(path));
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
    copyToClipboard: (text) => env.copyText(text),
    // Copies are keyed by folder name + path (two folders with the same name share copies).
    getReviewedCopy: async (rel) => (env.reviewedCopies ? env.reviewedCopies.get(copyKey(rel)) : null),
    saveReviewedCopy: async (rel, text) => {
      await env.reviewedCopies?.set(copyKey(rel), text);
    },
    deleteReviewedCopy: async (rel) => {
      await env.reviewedCopies?.delete?.(copyKey(rel));
    },
    scanReviewedCopies,
    // No merge editor in a browser: the conflict stays in the file for the user to fix.
    openMergeEditor: async () => {},
    async getSettings() {
      let stored: Partial<UserSettings> = {};
      try {
        const parsed = JSON.parse(env.loadSettings() ?? '{}');
        if (parsed && typeof parsed === 'object') stored = parsed;
      } catch {
        // Broken saved settings: fall back to defaults.
      }
      return { ...DEFAULT_SETTINGS, ...stored, ideTheme: env.getTheme() };
    },
    async saveSettings(settings) {
      env.storeSettings(JSON.stringify(settings));
      settingsChanged.emit({ ...DEFAULT_SETTINGS, ...settings, ideTheme: env.getTheme() });
    },
    async getAccessHistory() {
      try {
        const parsed = JSON.parse(env.loadAccessHistory?.(store.name) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter(isAccessHistoryEntry) : [];
      } catch {
        return [];
      }
    },
    async saveAccessHistory(entries) {
      const valid = Array.isArray(entries) ? entries.filter(isAccessHistoryEntry) : [];
      env.storeAccessHistory?.(store.name, JSON.stringify(valid));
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

    onExternalChange: external.add,
    onFileActivity: activity.add,
    onDiagramSaved: diagramSaved.add,
    onSwitchFile: switchFile.add,
    onThemeChanged: themeChanged.add,
    onTreeChanged: treeChanged.add,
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
