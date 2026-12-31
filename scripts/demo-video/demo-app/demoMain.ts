import '@ui-core-dist/ui-core.css';
import {
  mountSpecBrowser,
  mountFileBrowserView,
} from '@ui-core-dist/ui-core.js';
import type {
  ExternalChangeEvent,
  FileMetadata,
  FileOp,
  FileOpResult,
  FileTreeNode,
  ReviewSyncState,
  StorageAdapter,
  UserSettings,
} from '@ui-core/index.ts';
import { isLinkingExtension } from '../../../packages/shared/src/linkScan.ts';
import { createReferenceScanner } from '../../../packages/shared/src/references.ts';
import {
  README_ACTIVE_PATH,
  README_AI_EDITS,
  README_AI_REPLY,
  README_CHAT_PROMPT,
  README_FILES,
  README_HISTORY,
  README_SCREENS_SVG,
  README_WORKSPACE,
} from './readmeFixtures.ts';

type ActivityKind = 'created' | 'changed' | 'deleted';

// One scenario (readmeFixtures.ts) for the README screenshots and the demo video: a product spec
// set with bookmarks, a comment thread, version history and search.
// `?project=bmad` loads the BMAD sample of the web demo instead (record-videos.mjs).
const BMAD = new URLSearchParams(location.search).get('project') === 'bmad';
const BMAD_DIR = '../../../packages/web/demo/bmad/workspace/';
const BMAD_TEXTS = import.meta.glob<string>('../../../packages/web/demo/bmad/workspace/**/*', { query: '?raw', import: 'default', eager: true, exhaustive: true });
const WORKSPACE = BMAD ? 'roomflow' : README_WORKSPACE;
const WORKSPACE_ROOT = `/work/${WORKSPACE}`;
const IMAGE = { match: 'login-screens', svg: README_SCREENS_SVG, width: 1680, height: 800 };

const files = new Map<string, { content: string; modifiedAt: string }>();
if (BMAD) {
  for (const [p, content] of Object.entries(BMAD_TEXTS)) files.set(p.slice(BMAD_DIR.length), { content, modifiedAt: '2026-12-01T09:00:00Z' });
} else {
  for (const [p, entry] of Object.entries(README_FILES)) files.set(p, { ...entry });
}

// `?tickets`: the demo acts as a host that can read the status of Jira and ADO tickets. A script can set
// `window.__TICKET_SAMPLE__` first: its own files, and the answer for each ticket ID,
// after `delayMs`.
const TICKETS = new URLSearchParams(location.search).has('tickets');
const ticketSample: {
  files?: Record<string, string>;
  statuses?: Record<string, { status?: string; error?: string }>;
  delayMs?: number;
} = (TICKETS && (window as unknown as { __TICKET_SAMPLE__?: object }).__TICKET_SAMPLE__) || {};
if (ticketSample.files) {
  files.clear();
  for (const [p, content] of Object.entries(ticketSample.files)) files.set(p, { content, modifiedAt: '2026-12-01T09:00:00Z' });
}
const ticketAccess: NonNullable<StorageAdapter['remoteComments']> = {
  checkStatus: async (platform) => ({ platform, installed: true, authenticated: true }),
  fetchComments: async (ticket) => ({ ok: true, ticket, comments: [], fetchedAt: new Date().toISOString() }),
  runAction: async () => ({ ok: true }),
  fetchStatus: async (ticket) => {
    await new Promise((resolve) => setTimeout(resolve, ticketSample.delayMs ?? 300));
    const found = ticketSample.statuses?.[ticket.id] ?? { status: 'In Progress' };
    return found.status
      ? { ok: true, status: found.status }
      : { ok: false, errorCode: 'not_authenticated', errorMessage: found.error ?? 'Sign in first.' };
  },
};

const reviewed = new Map([...files].map(([p, e]) => [p, e.content]));

const svgBlob = new Blob([IMAGE.svg], { type: 'image/svg+xml' });
const screensUrl = URL.createObjectURL(svgBlob);

// Pre-render the screens SVG to a real crisp PNG (data URL + Uint8Array) so image snipping
// works seamlessly on canvas without SVG-to-canvas security restrictions in headless Chromium.
let screensPngUrl = screensUrl;
let screensPngBytes: Uint8Array | null = null;

async function prepareScreensPng(): Promise<void> {
  try {
    const img = new Image();
    img.src = screensUrl;
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('img load failed'));
    });
    const canvas = document.createElement('canvas');
    canvas.width = IMAGE.width;
    canvas.height = IMAGE.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) return;
    screensPngBytes = new Uint8Array(await blob.arrayBuffer());
    screensPngUrl = URL.createObjectURL(blob);
  } catch {
    // Fallback to SVG URL
  }
}
const pngReady = prepareScreensPng();

// `?home` starts on the Home page, with no file open.
let activePath = BMAD || new URLSearchParams(location.search).has('home') ? '' : README_ACTIVE_PATH;
let settings: UserSettings = {
  fontSize: 'medium',
  fontFamily: 'inter',
  theme: 'light',
  diffMode: 'sticky',
  ideTheme: 'light',
  contentWidth: 'full',
  rightPanelCollapsed: false,
  rightPanelTab: 'outline',
  fileMetadataCollapsed: true,
  expandedDirs: ['specs', 'specs/reference'],
};
{
  const abs = (rel: string) => `${WORKSPACE_ROOT}/${rel}`;
  const t = Date.parse('2026-12-01T09:00:00Z');
  settings = {
    ...settings,
    bookmarkFolders: [{ id: 'f-r1', name: 'Release 1.0', createdAt: t }],
    bookmarks: [
      { id: 'bm-1', absPath: abs('specs/sign-up-and-login.md'), kind: 'file', label: 'Sign-up and Login', parentId: 'f-r1', createdAt: t },
      { id: 'bm-2', absPath: abs('specs/password-rules.md'), kind: 'file', anchor: { headingSlug: 'password-requirements' }, label: 'Password requirements', parentId: 'f-r1', createdAt: t + 1 },
      { id: 'bm-3', absPath: abs('specs/reference/glossary.md'), kind: 'file', label: 'Glossary', createdAt: t + 2 },
      { id: 'bm-4', absPath: abs('specs/reference'), kind: 'dir', label: 'reference', createdAt: t + 3 },
    ],
    recentBookmarks: ['bm-1', 'bm-2', 'bm-3'],
    recentFiles: ['specs/sign-up-and-login.md', 'specs/password-rules.md', 'specs/release-notes.md', 'specs/reference/glossary.md'],
    bookmarksOpen: true,
  };
}
if (BMAD) {
  const tickets = '_bmad-output/initiative-roomflow';
  const t = Date.parse('2026-12-01T09:00:00Z');
  const marked = [
    [`${tickets}/initiative-roomflow.md`, 'Initiative'],
    [`${tickets}/arch-spine-roomflow/arch-spine-roomflow.md`, 'Architecture'],
  ];
  settings = {
    ...settings,
    expandedDirs: [],
    rightPanelCollapsed: true,
    bookmarkFolders: [],
    bookmarks: marked.map(([p, label], i) => ({ id: `bm-${i}`, absPath: `${WORKSPACE_ROOT}/${p}`, kind: 'file', label, createdAt: t + i })),
    recentBookmarks: ['bm-0', 'bm-1'],
    recentFiles: [
      `${tickets}/tickets/epic-booking-and-check-in/tickets/story-book-a-room.md`,
      `${tickets}/prd-roomflow/prd-roomflow.md`,
      `${tickets}/arch-spine-roomflow/arch-spine-roomflow.md`,
      'docs/project-context.md',
    ],
  };
  // The mock window names the README sample: rename it.
  document.querySelectorAll('.ide-title-center span, .ide-pane-header span, .ide-status-group span').forEach((el) => {
    if (el.textContent === README_WORKSPACE) el.textContent = WORKSPACE;
  });
  // No file is open at the start: one tab, without a file name.
  document.getElementById('ide-active-tab-name')!.textContent = 'Ultimate Spec Explorer';
  document.querySelectorAll<HTMLElement>('.ide-tab')[1].style.display = 'none';
}
const settingsListeners = new Set<(s: UserSettings) => void>();
let reviewState: ReviewSyncState = { active: false, counts: {} };
let lastClipboardText = '';
const savedSnips = new Map<string, string>();

const externalChangeListeners = new Set<(ev: ExternalChangeEvent) => void>();
const fileActivityListeners = new Set<(relPath: string, kind?: ActivityKind) => void>();
const activeFileListeners = new Set<(relPath: string, shown?: boolean) => void>();
const switchFileListeners = new Set<(relPath: string, headingSlug?: string | null) => void>();
const reviewStateListeners = new Set<(state: ReviewSyncState) => void>();
const addFileNoteListeners = new Set<(relPath: string) => void>();
const expandedDirListeners = new Set<(dirs: string[]) => void>();
const revealFolderListeners = new Set<(relPath: string) => void>();
const searchInFolderListeners = new Set<(relPath: string) => void>();
const treeChangedListeners = new Set<() => void>();
const reviewedCopyListeners = new Set<(relPath: string) => void>();

function buildTree(): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const dirs = new Map<string, FileTreeNode>();

  const ensureDir = (dirPath: string): FileTreeNode => {
    const existing = dirs.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const node: FileTreeNode = { name, path: dirPath, kind: 'dir', children: [] };
    dirs.set(dirPath, node);
    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join('/'));
      parent.children!.push(node);
    }
    return node;
  };

  for (const relPath of Array.from(files.keys()).sort()) {
    const parts = relPath.split('/');
    const name = parts[parts.length - 1];
    const fileNode: FileTreeNode = { name, path: relPath, kind: 'file' };
    if (parts.length === 1) {
      root.push(fileNode);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join('/'));
      parent.children!.push(fileNode);
    }
  }
  return root;
}

function resolvePath(relativePath: string, docRelativePath?: string): string {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (files.has(clean)) return clean;
  if (docRelativePath) {
    const dir = docRelativePath.includes('/')
      ? docRelativePath.slice(0, docRelativePath.lastIndexOf('/'))
      : '';
    const joined = dir ? `${dir}/${clean}` : clean;
    if (files.has(joined)) return joined;
  }
  return clean;
}

const adapter: StorageAdapter = {
  capabilities: {
    gitHistory: true,
    gitFetch: true,
    gitPush: true,
    sidebarFileBrowser: true,
    hostShowsFilePath: true,
    remoteComments: TICKETS,
  },
  remoteComments: TICKETS ? ticketAccess : undefined,
  async getActivePath() {
    return activePath;
  },
  async listTree() {
    return buildTree();
  },
  async readFile(relativePath: string) {
    const resolved = resolvePath(relativePath, activePath);
    return files.get(resolved)?.content ?? '';
  },
  async readTextFile(relativePath: string, docRelativePath?: string) {
    const resolved = resolvePath(relativePath, docRelativePath ?? activePath);
    return files.get(resolved)?.content ?? '';
  },
  // Only the BMAD and ticket samples show specs: the README sample stays as e2e knows it.
  readMarkdownFiles: BMAD || TICKETS
    ? async (paths: string[]) => paths.map((path) => ({ path, text: files.get(path)?.content ?? '', modifiedAt: files.get(path)?.modifiedAt ?? '' }))
    : undefined,
  async readBinary(relativePath: string) {
    await pngReady;
    if (relativePath.includes(IMAGE.match)) {
      return screensPngBytes ?? new TextEncoder().encode(IMAGE.svg);
    }
    return new Uint8Array();
  },
  async getAssetUrl(relativePath: string) {
    await pngReady;
    if (relativePath.includes(IMAGE.match)) {
      return screensPngUrl;
    }
    return '';
  },
  async getFileInfo(relativePath: string, docRelativePath?: string): Promise<FileMetadata> {
    const resolved = resolvePath(relativePath, docRelativePath ?? activePath);
    const entry = files.get(resolved);
    const content = entry?.content ?? '';
    return {
      name: resolved.split('/').pop() ?? resolved,
      size: new TextEncoder().encode(content).byteLength,
      modifiedAt: entry?.modifiedAt ?? new Date().toISOString(),
    };
  },
  async saveFile(relativePath: string, content: string) {
    const resolved = resolvePath(relativePath, activePath);
    files.set(resolved, { content, modifiedAt: new Date().toISOString() });
    const statusEl = document.getElementById('status-sync');
    if (statusEl) statusEl.textContent = `Saved ${resolved} · Clean Git diff`;
  },
  async openFile(relativePath: string) {
    activePath = relativePath;
    const tabName = document.getElementById('ide-active-tab-name');
    if (tabName) tabName.textContent = relativePath.split('/').pop() ?? relativePath;
    activeFileListeners.forEach((cb) => cb(relativePath, true));
  },
  async openInNewTab(relativePath: string, headingSlug?: string | null) {
    activePath = relativePath;
    switchFileListeners.forEach((cb) => cb(relativePath, headingSlug ?? null));
    activeFileListeners.forEach((cb) => cb(relativePath, true));
  },
  async readHtmlDiagrams() {
    return {};
  },
  async saveHtmlDiagram() {},
  async copyToClipboard(text: string) {
    lastClipboardText = text;
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Headless clipboard permission fallback
    }
  },
  async openMergeEditor() {},
  async getSettings() {
    return { ...settings };
  },
  async saveSettings(next: UserSettings) {
    settings = { ...next };
    settingsListeners.forEach((cb) => cb({ ...settings }));
  },
  onSettingsChanged(callback) {
    settingsListeners.add(callback);
    return () => settingsListeners.delete(callback);
  },
  async getWorkspaceRoot() {
    return WORKSPACE_ROOT;
  },
  // Reviewed copies: every file starts reviewed, so the AI edit shows up in the Changes list.
  async getReviewedCopy(relativePath: string) {
    return reviewed.get(relativePath) ?? null;
  },
  async saveReviewedCopy(relativePath: string, text: string) {
    reviewed.set(relativePath, text);
  },
  async deleteReviewedCopy(relativePath: string) {
    reviewed.delete(relativePath);
  },
  onReviewedCopyChanged(callback: (relPath: string) => void) {
    reviewedCopyListeners.add(callback);
    return () => reviewedCopyListeners.delete(callback);
  },
  async scanReviewedCopies() {
    const changed = [...files].filter(([p, e]) => reviewed.has(p) && reviewed.get(p) !== e.content).map(([p]) => p);
    return { changed, deleted: [], untracked: 0 };
  },
  async searchText(query: string, opts?: { limit?: number; withinPath?: string }) {
    const q = query.toLowerCase();
    const within = opts?.withinPath?.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const hits: { path: string; line: number; snippet: string }[] = [];
    for (const [p, entry] of files) {
      if (within && p !== within && !p.startsWith(`${within}/`)) continue;
      entry.content.split('\n').forEach((text, i) => {
        if (text.toLowerCase().includes(q)) hits.push({ path: p, line: i + 1, snippet: text.trim() });
      });
    }
    return hits.slice(0, opts?.limit ?? 50);
  },
  async findReferences(relativePath: string, opts?: { signal?: AbortSignal }) {
    if (opts?.signal?.aborted) throw new DOMException('References scan cancelled', 'AbortError');
    const scanner = createReferenceScanner({ targetPath: relativePath });
    for (const [p, entry] of files) {
      if (opts?.signal?.aborted) throw new DOMException('References scan cancelled', 'AbortError');
      if (!isLinkingExtension(p)) continue;
      if (!scanner.scanFile({ path: p, text: entry.content })) break;
    }
    return scanner.finish();
  },
  git: {
    async getLog(relativePath: string) {
      const history = README_HISTORY[relativePath];
      const commits = history?.commits ?? [];
      const headText = commits.length > 0 ? history?.versions[commits[0].hash] : undefined;
      const currentText = files.get(relativePath)?.content;
      const changedSinceHead = headText !== undefined && currentText !== undefined && currentText !== headText;
      return { status: 'ok' as const, commits, changedSinceHead, hasMore: false };
    },
    async getFileAtCommit(relativePath: string, hash: string) {
      return README_HISTORY[relativePath]?.versions[hash] ?? files.get(relativePath)?.content ?? '';
    },
  },
  async getTheme() {
    return 'light';
  },
  onExternalChange(callback) {
    externalChangeListeners.add(callback);
    return () => externalChangeListeners.delete(callback);
  },
  onFileActivity(callback) {
    fileActivityListeners.add(callback);
    return () => fileActivityListeners.delete(callback);
  },
  onSwitchFile(callback) {
    switchFileListeners.add(callback);
    return () => switchFileListeners.delete(callback);
  },
  onExpandedDirsChanged(callback) {
    expandedDirListeners.add(callback);
    return () => expandedDirListeners.delete(callback);
  },
  async revealFolder(relativePath: string) {
    revealFolderListeners.forEach((cb) => cb(relativePath));
  },
  onSearchInFolder(callback) {
    searchInFolderListeners.add(callback);
    return () => searchInFolderListeners.delete(callback);
  },
  reviewStateChanged(state) {
    reviewState = { active: state.active, counts: { ...state.counts } };
    reviewStateListeners.forEach((cb) => cb(reviewState));
  },
  async saveReviewSnip(fileName: string, pngBase64: string) {
    const rel = `.spec-review/snips/${fileName}`;
    savedSnips.set(rel, pngBase64);
    return rel;
  },
  async clearReviewSnips() {
    savedSnips.clear();
  },
  onAddFileNoteRequest(callback) {
    addFileNoteListeners.add(callback);
    return () => addFileNoteListeners.delete(callback);
  },
  onTreeChanged(callback) {
    treeChangedListeners.add(callback);
    return () => treeChangedListeners.delete(callback);
  },
};

// ---- Moving files (the Spec Files list) -------------------------------------------------------
// shortcut: the demo only moves files and fixes plain relative Markdown links; the extension's
// linkRewrite.ts covers folders, HTML links and more. Enough to show the feature on camera.

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
function joinPath(dir: string, rel: string): string {
  const out: string[] = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}
function relativePath(fromDir: string, to: string): string {
  const a = fromDir ? fromDir.split('/') : [];
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** Rewrites one file's links to moved files; `fileAt` is where the file itself ends up. */
function rewriteLinks(text: string, fileAt: string, moved: Map<string, string>): string {
  return text.replace(/\]\(([^)#\s]+)(#[^)\s]*)?\)/g, (whole, target: string, hash = '') => {
    if (/^[a-z]+:/i.test(target)) return whole;
    const to = moved.get(joinPath(dirOf(fileAt), target));
    return to ? `](${relativePath(dirOf(fileAt), to)}${hash})` : whole;
  });
}

/** VS Code's own modal question, drawn over the window. Resolves to the picked button id, or null. */
function askLikeVsCode(headline: string, detail: string, buttons: { id: string; label: string }[]): Promise<string | null> {
  const modal = document.getElementById('demo-vscode-modal')!;
  document.getElementById('demo-vscode-modal-headline')!.textContent = headline;
  document.getElementById('demo-vscode-modal-detail')!.textContent = detail;
  const row = document.getElementById('demo-vscode-modal-buttons')!;
  row.innerHTML = '';
  modal.classList.add('is-visible');
  return new Promise((resolve) => {
    for (const b of [...buttons, { id: '', label: 'Cancel' }]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b.label;
      btn.dataset.modalAct = b.id || 'cancel';
      if (b === buttons[0]) btn.className = 'primary';
      btn.addEventListener('click', () => {
        modal.classList.remove('is-visible');
        resolve(b.id || null);
      });
      row.appendChild(btn);
    }
  });
}

async function runFileOp(op: FileOp): Promise<FileOpResult> {
  if (op.op === 'copyText') {
    lastClipboardText = op.text;
    return { paths: [] };
  }
  if (op.op !== 'move') return { paths: [] };
  const moved = new Map<string, string>();
  for (const from of op.paths) {
    if (files.has(from)) moved.set(from, joinPath(op.targetDir, from.split('/').pop()!));
  }
  if (!moved.size) return { paths: [] };
  const updates = new Map<string, string>();
  for (const [p, entry] of files) {
    const next = rewriteLinks(entry.content, moved.get(p) ?? p, moved);
    if (next !== entry.content) updates.set(p, next);
  }
  if (updates.size) {
    const what = moved.size === 1 ? `"${[...moved.keys()][0].split('/').pop()}"` : `${moved.size} items`;
    const n = updates.size;
    const pick = await askLikeVsCode(
      `Moving ${what} affects links in ${n} ${n === 1 ? 'file' : 'files'}.`,
      `Files with affected links:\n${[...updates.keys()].map((p) => `• ${moved.get(p) ?? p}`).join('\n')}`,
      [
        { id: 'update', label: 'Update links' },
        { id: 'skip', label: 'Move without updating' },
      ]
    );
    if (!pick) return { paths: [] };
    if (pick === 'skip') updates.clear();
  }
  for (const [p, text] of updates) files.set(p, { content: text, modifiedAt: new Date().toISOString() });
  for (const [from, to] of moved) {
    files.set(to, files.get(from)!);
    files.delete(from);
    const copy = reviewed.get(from);
    reviewed.delete(from);
    if (copy !== undefined) reviewed.set(to, copy);
  }
  // Bookmarks follow the moved files, as in the extension.
  const abs = (rel: string) => `${WORKSPACE_ROOT}/${rel}`;
  const movedAbs = new Map([...moved].map(([from, to]) => [abs(from), abs(to)]));
  if (settings.bookmarks?.some((b) => movedAbs.has(b.absPath))) {
    const bookmarks = settings.bookmarks.map((b) => (movedAbs.has(b.absPath) ? { ...b, absPath: movedAbs.get(b.absPath)! } : b));
    void adapter.saveSettings({ ...settings, bookmarks });
  }
  // Reviewed copies get the same link fixes, so only earlier, unreviewed changes stay marked.
  for (const p of updates.keys()) {
    const at = moved.get(p) ?? p;
    const copy = reviewed.get(at);
    if (copy !== undefined) reviewed.set(at, rewriteLinks(copy, at, moved));
    // As the extension does: open tabs re-read the reviewed copy together with the file.
    reviewedCopyListeners.forEach((cb) => cb(at));
  }
  return { paths: [...moved.values()] };
}

const sidebarHost = document.getElementById('spec-sidebar-host')!;
const editorHost = document.getElementById('spec-editor-host')!;

// `?git`: three uncommitted files, for the Changes tab and Commit & Push.
let gitChanges = ['specs/sign-up-and-login.md', 'specs/password-rules.md', 'specs/release-notes.md'].map((path) => ({
  path,
  status: 'modified' as const,
  staged: false,
}));
const gitHost = new URLSearchParams(location.search).has('git')
  ? {
      getGitStatus: async () => gitChanges,
      suggestCommitMessage: async () => ({ message: 'Lock accounts after 3 failed logins' }),
      commitAndPush: async ({ message }: { message?: string } = {}) => {
        gitChanges = [];
        return { committed: true, pushed: true, message };
      },
      discardChanges: async () => ({ discarded: false, canceled: true }),
    }
  : {};

mountFileBrowserView(sidebarHost, {
  ...gitHost,
  listTree: () => adapter.listTree(),
  readFile: (p) => adapter.readFile(p),
  open: (p, headingSlug) => {
    activePath = p;
    const tabName = document.getElementById('ide-active-tab-name');
    if (tabName) tabName.textContent = p.split('/').pop() ?? p;
    switchFileListeners.forEach((cb) => cb(p, headingSlug));
    activeFileListeners.forEach((cb) => cb(p, true));
  },
  getSettings: () => adapter.getSettings(),
  saveSettings: (next) => adapter.saveSettings(next),
  getWorkspaceRoot: () => Promise.resolve(WORKSPACE_ROOT),
  fileOp: (op) => runFileOp(op),
  onSettingsChanged: (cb) => adapter.onSettingsChanged!(cb),
  copyToClipboard: (text) => adapter.copyToClipboard(text),
  openBookmark: (_bookmark, resolution) => {
    if (resolution.status !== 'ok') return;
    switchFileListeners.forEach((cb) => cb(resolution.relPath, _bookmark.anchor?.headingSlug ?? null));
    activeFileListeners.forEach((cb) => cb(resolution.relPath, true));
  },
  getTheme: () => Promise.resolve('light'),
  onRevealFolder: (cb) => {
    revealFolderListeners.add(cb);
    return () => revealFolderListeners.delete(cb);
  },
  searchInFolder: (relPath) => searchInFolderListeners.forEach((cb) => cb(relPath)),
  onFileActivity: (cb) => {
    fileActivityListeners.add(cb);
    return () => fileActivityListeners.delete(cb);
  },
  onActiveFile: (cb) => {
    activeFileListeners.add(cb);
    cb(activePath, true);
    return () => activeFileListeners.delete(cb);
  },
  saveExpandedDirs: (dirs) => {
    settings = { ...settings, expandedDirs: dirs };
    expandedDirListeners.forEach((cb) => cb(dirs));
  },
  onExpandedDirsChanged: (cb) => {
    expandedDirListeners.add(cb);
    return () => expandedDirListeners.delete(cb);
  },
  getReviewState: () => Promise.resolve(reviewState),
  onReviewState: (cb) => {
    reviewStateListeners.add(cb);
    return () => reviewStateListeners.delete(cb);
  },
  addFileNote: (relPath) => {
    addFileNoteListeners.forEach((cb) => cb(relPath));
  },
});

mountSpecBrowser(editorHost, adapter);

{
  const prompt = document.querySelector('#chat-messages .chat-msg-body');
  if (prompt) prompt.textContent = BMAD ? 'Help me review the RoomFlow specs.' : README_CHAT_PROMPT;
}

// Chat box interactions
const chatMessagesEl = document.getElementById('chat-messages')!;
const chatInputEl = document.getElementById('chat-input') as HTMLTextAreaElement;
const chatStatusEl = document.getElementById('chat-status')!;
const chatSendBtn = document.getElementById('chat-send-btn')!;

function appendChatMessage(role: 'user' | 'assistant', html: string, time = '09:15') {
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = `<div class="chat-msg-role"><span>${role === 'user' ? 'You' : 'AI Coding Agent'}</span><span>${time}</span></div><div class="chat-msg-body">${html}</div>`;
  chatMessagesEl.appendChild(div);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  return div;
}

chatSendBtn.addEventListener('click', () => {
  const txt = chatInputEl.value.trim();
  if (!txt) return;
  const escaped = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  appendChatMessage(
    'user',
    `<div>Please look at these notes:</div><pre>${escaped}</pre>`,
    '09:16'
  );
  chatInputEl.value = '';
  chatStatusEl.textContent = 'Sent';
});

// Expose demo director API on window for Playwright choreography
// Camera tracking log for post-production mobile-friendly zoom-follow export (never scales DOM during capture)
const cameraEvents: Array<{ t: number; x: number; y: number; zoom: number; label?: string }> = [];
let cameraT0 = 0;

const demoApi = {
  openSpec: (p: string) => {
    void adapter.openFile!(p);
    switchFileListeners.forEach((cb) => cb(p, null));
  },
  rawSpec: (p: string) => files.get(p)?.content ?? '',
  /** Marks a file as changed, as a write from outside the app does. */
  noteChange: (p: string) => fileActivityListeners.forEach((cb) => cb(p, 'changed')),
  getClipboard: () => lastClipboardText,
  startCameraLog: () => {
    cameraEvents.length = 0;
    cameraT0 = performance.now();
    cameraEvents.push({ t: 0, x: 960, y: 540, zoom: 1.0, label: 'start' });
  },
  logCamera: (x: number, y: number, zoom: number, label?: string) => {
    if (!cameraT0) cameraT0 = performance.now();
    const t = (performance.now() - cameraT0) / 1000;
    cameraEvents.push({ t: Number(t.toFixed(3)), x: Math.round(x), y: Math.round(y), zoom: Number(zoom.toFixed(2)), label });
  },
  getCameraEvents: () => cameraEvents,
  triggerAiBatchEdit: () => {
    README_AI_EDITS.forEach(({ path: p, content }, i) => {
      setTimeout(() => {
        files.set(p, { content, modifiedAt: new Date().toISOString() });
        fileActivityListeners.forEach((cb) => cb(p, 'changed'));
        if (p === activePath) externalChangeListeners.forEach((cb) => cb({ path: p, content }));
      }, i * 550);
    });
    const names = README_AI_EDITS.map((e) => e.path.split('/').pop()).reverse().join(' · ');
    appendChatMessage('assistant', `${README_AI_REPLY}<div class="chat-tool-chip"><span class="pulse-dot"></span>Edited ${names}</div>`, '09:14');
  },
  appendAgentReply: (text: string, chip?: string) => {
    const chipHtml = chip
      ? `<div class="chat-tool-chip"><span class="pulse-dot"></span>${chip}</div>`
      : '';
    appendChatMessage('assistant', `${text}${chipHtml}`, '09:16');
  },
  pasteClipboardToChat: () => {
    chatInputEl.value = lastClipboardText;
    chatInputEl.focus();
    chatInputEl.scrollTop = chatInputEl.scrollHeight;
    chatStatusEl.textContent = 'Pasted from Cite to AI';
  },
  showCaption: (tag: string, text: string) => {
    const cap = document.getElementById('demo-caption')!;
    document.getElementById('demo-caption-tag')!.textContent = tag;
    document.getElementById('demo-caption-text')!.textContent = text;
    cap.classList.add('is-visible');
  },
  hideCaption: () => {
    document.getElementById('demo-caption')!.classList.remove('is-visible');
  },
  showCard: (kicker: string, title: string, sub: string, pills: string[]) => {
    document.getElementById('card-kicker')!.textContent = kicker;
    document.getElementById('card-title')!.textContent = title;
    document.getElementById('card-sub')!.textContent = sub;
    const pillsEl = document.getElementById('card-pills')!;
    pillsEl.innerHTML = pills
      .map((p, i) => `<span class="card-pill${i === 0 ? ' primary' : ''}">${p}</span>`)
      .join('');
    document.getElementById('demo-card-overlay')!.classList.add('is-visible');
  },
  hideCard: () => {
    document.getElementById('demo-card-overlay')!.classList.remove('is-visible');
  },
  moveCursor: (x: number, y: number) => {
    const c = document.getElementById('demo-cursor')!;
    c.style.opacity = '1';
    c.style.transform = `translate(${x}px, ${y}px)`;
  },
  hideCursor: () => {
    const c = document.getElementById('demo-cursor')!;
    c.style.opacity = '0';
  },
  clickPulse: (x: number, y: number) => {
    const r = document.getElementById('demo-cursor-ring')!;
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    r.classList.remove('is-clicking');
    void r.offsetWidth;
    r.classList.add('is-clicking');
  },
};

(window as unknown as { __DEMO__: typeof demoApi }).__DEMO__ = demoApi;
