import '@ui-core-dist/ui-core.css';
import {
  mountSpecBrowser,
  mountFileBrowserView,
} from '@ui-core-dist/ui-core.js';
import type {
  ExternalChangeEvent,
  FileMetadata,
  FileTreeNode,
  ReviewSyncState,
  StorageAdapter,
  UserSettings,
} from '@ui-core/index.ts';
import {
  AI_UPDATED_ORDER_SETTLEMENT,
  INITIAL_FILES,
  PAYOUT_CONSOLE_SVG,
  SHOTS_EXTRA_FILES,
  SHOTS_HISTORY,
} from './demoFixtures.ts';

type ActivityKind = 'created' | 'changed' | 'deleted';

// `?shots` mode: extra fixtures (bookmarks, comments, history, search) for README screenshots.
const SHOTS = new URLSearchParams(location.search).has('shots');
const WORKSPACE_ROOT = '/work/payments-specs';

const files = new Map<string, { content: string; modifiedAt: string }>();
for (const [p, entry] of Object.entries(INITIAL_FILES)) {
  files.set(p, { ...entry });
}
if (SHOTS) {
  for (const [p, entry] of Object.entries(SHOTS_EXTRA_FILES)) files.set(p, { ...entry });
  const val = files.get('specs/validation-rules.md')!;
  val.content = val.content.replace(
    '## Settlement Checks\n',
    '## Settlement Checks\n\n<!-- @comment[open] kind="text" quote="satisfy all mandatory rules": Do partial refunds go through these checks too? Finance needs an answer before sign-off.\n  @reply: Yes, refunds above USD 1,000 do. I will add a row for them.\n-->'
  );
}

const svgBlob = new Blob([PAYOUT_CONSOLE_SVG], { type: 'image/svg+xml' });
const payoutConsoleUrl = URL.createObjectURL(svgBlob);

// Pre-render the Payout Console SVG to a real crisp PNG (data URL + Uint8Array) so image snipping
// works seamlessly on canvas without SVG-to-canvas security restrictions in headless Chromium.
let payoutConsolePngUrl = payoutConsoleUrl;
let payoutConsolePngBytes: Uint8Array | null = null;

async function preparePayoutConsolePng(): Promise<void> {
  try {
    const img = new Image();
    img.src = payoutConsoleUrl;
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('img load failed'));
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1680;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) return;
    payoutConsolePngBytes = new Uint8Array(await blob.arrayBuffer());
    payoutConsolePngUrl = URL.createObjectURL(blob);
  } catch {
    // Fallback to SVG URL
  }
}
const pngReady = preparePayoutConsolePng();

let activePath = 'specs/order-settlement.md';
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
if (SHOTS) {
  const abs = (rel: string) => `${WORKSPACE_ROOT}/${rel}`;
  const t = Date.parse('2026-12-01T09:00:00Z');
  settings = {
    ...settings,
    bookmarkFolders: [{ id: 'f-q1', name: 'Q1 release', createdAt: t }],
    bookmarks: [
      { id: 'bm-1', absPath: abs('specs/order-settlement.md'), kind: 'file', label: 'Order Settlement Specification', parentId: 'f-q1', createdAt: t },
      { id: 'bm-2', absPath: abs('specs/validation-rules.md'), kind: 'file', anchor: { headingSlug: 'settlement-checks' }, label: 'Settlement Checks', parentId: 'f-q1', createdAt: t + 1 },
      { id: 'bm-3', absPath: abs('specs/reference/fee-schedule.md'), kind: 'file', label: 'Partner Fee Schedule', createdAt: t + 2 },
      { id: 'bm-4', absPath: abs('specs/reference'), kind: 'dir', label: 'reference', createdAt: t + 3 },
    ],
    recentBookmarks: ['bm-2', 'bm-1', 'bm-3'],
    recentFiles: ['specs/order-settlement.md', 'specs/validation-rules.md', 'specs/changelog.md', 'specs/reference/fee-schedule.md'],
    bookmarksOpen: true,
  };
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
const treeChangedListeners = new Set<() => void>();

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
  },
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
  async readBinary(relativePath: string) {
    await pngReady;
    if (relativePath.includes('payout-console')) {
      return payoutConsolePngBytes ?? new TextEncoder().encode(PAYOUT_CONSOLE_SVG);
    }
    return new Uint8Array();
  },
  async getAssetUrl(relativePath: string) {
    await pngReady;
    if (relativePath.includes('payout-console')) {
      return payoutConsolePngUrl;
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
  ...(SHOTS
    ? {
        async getWorkspaceRoot() {
          return WORKSPACE_ROOT;
        },
        async searchText(query: string, opts?: { limit?: number }) {
          const q = query.toLowerCase();
          const hits: { path: string; line: number; snippet: string }[] = [];
          for (const [p, entry] of files) {
            entry.content.split('\n').forEach((text, i) => {
              if (text.toLowerCase().includes(q)) hits.push({ path: p, line: i + 1, snippet: text.trim() });
            });
          }
          return hits.slice(0, opts?.limit ?? 50);
        },
        git: {
          async getLog(relativePath: string) {
            const commits = SHOTS_HISTORY[relativePath]?.commits ?? [];
            return { status: 'ok' as const, commits, changedSinceHead: false, hasMore: false };
          },
          async getFileAtCommit(relativePath: string, hash: string) {
            return SHOTS_HISTORY[relativePath]?.versions[hash] ?? files.get(relativePath)?.content ?? '';
          },
        },
      }
    : {}),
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

const sidebarHost = document.getElementById('spec-sidebar-host')!;
const editorHost = document.getElementById('spec-editor-host')!;

mountFileBrowserView(sidebarHost, {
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
  getWorkspaceRoot: SHOTS ? () => Promise.resolve(WORKSPACE_ROOT) : undefined,
  onSettingsChanged: (cb) => adapter.onSettingsChanged!(cb),
  copyToClipboard: (text) => adapter.copyToClipboard(text),
  openBookmark: (_bookmark, resolution) => {
    if (resolution.status !== 'ok') return;
    switchFileListeners.forEach((cb) => cb(resolution.relPath, _bookmark.anchor?.headingSlug ?? null));
    activeFileListeners.forEach((cb) => cb(resolution.relPath, true));
  },
  getTheme: () => Promise.resolve('light'),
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
    `<div>Please address these review citations:</div><pre>${escaped}</pre>`,
    '09:16'
  );
  chatInputEl.value = '';
  chatStatusEl.textContent = 'Sent 4 citations to AI Chat';
});

// Expose demo director API on window for Playwright choreography
// Camera tracking log for post-production mobile-friendly zoom-follow export (never scales DOM during capture)
const cameraEvents: Array<{ t: number; x: number; y: number; zoom: number; label?: string }> = [];
let cameraT0 = 0;

const demoApi = {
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
    // 1. Mark changelog and validation-rules as edited by AI in the sidebar
    const changelog = files.get('specs/changelog.md')!;
    files.set('specs/changelog.md', {
      content: changelog.content + '\n- Updated dual-approval gate to USD 20,000.\n',
      modifiedAt: new Date().toISOString(),
    });
    fileActivityListeners.forEach((cb) => cb('specs/changelog.md', 'changed'));

    setTimeout(() => {
      const val = files.get('specs/validation-rules.md')!;
      files.set('specs/validation-rules.md', {
        content: val.content.replace('USD 25,000', 'USD 20,000'),
        modifiedAt: new Date().toISOString(),
      });
      fileActivityListeners.forEach((cb) => cb('specs/validation-rules.md', 'changed'));
    }, 550);

    // 2. Push external change to active order-settlement.md
    setTimeout(() => {
      files.set('specs/order-settlement.md', {
        content: AI_UPDATED_ORDER_SETTLEMENT,
        modifiedAt: new Date().toISOString(),
      });
      fileActivityListeners.forEach((cb) => cb('specs/order-settlement.md', 'changed'));
      externalChangeListeners.forEach((cb) =>
        cb({ path: 'specs/order-settlement.md', content: AI_UPDATED_ORDER_SETTLEMENT })
      );
    }, 1100);

    appendChatMessage(
      'assistant',
      `Updated the Q1 settlement thresholds across 3 spec files.<div class="chat-tool-chip"><span class="pulse-dot"></span>Edited order-settlement.md · validation-rules.md · changelog.md</div>`,
      '09:14'
    );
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
    chatStatusEl.textContent = 'Pasted structured @path citations';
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
  showGitDiffCard: (visible: boolean) => {
    document.getElementById('demo-git-diff-card')!.classList.toggle('is-visible', visible);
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
