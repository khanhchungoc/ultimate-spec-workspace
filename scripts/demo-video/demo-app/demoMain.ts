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
} from './demoFixtures.ts';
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

// `?shots` mode: the README screenshot scenario (readmeFixtures.ts), with bookmarks, a comment
// thread, version history and search. Without it, the payments scenario the demo video records.
const SHOTS = new URLSearchParams(location.search).has('shots');
const WORKSPACE = SHOTS ? README_WORKSPACE : 'payments-specs';
const WORKSPACE_ROOT = `/work/${WORKSPACE}`;
const IMAGE = SHOTS
  ? { match: 'login-screens', svg: README_SCREENS_SVG, width: 1680, height: 800 }
  : { match: 'payout-console', svg: PAYOUT_CONSOLE_SVG, width: 1680, height: 680 };

const files = new Map<string, { content: string; modifiedAt: string }>();
for (const [p, entry] of Object.entries(SHOTS ? README_FILES : INITIAL_FILES)) {
  files.set(p, { ...entry });
}

const reviewed = new Map([...files].map(([p, e]) => [p, e.content]));

const svgBlob = new Blob([IMAGE.svg], { type: 'image/svg+xml' });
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
    canvas.width = IMAGE.width;
    canvas.height = IMAGE.height;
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

let activePath = SHOTS ? README_ACTIVE_PATH : 'specs/order-settlement.md';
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
    if (relativePath.includes(IMAGE.match)) {
      return payoutConsolePngBytes ?? new TextEncoder().encode(IMAGE.svg);
    }
    return new Uint8Array();
  },
  async getAssetUrl(relativePath: string) {
    await pngReady;
    if (relativePath.includes(IMAGE.match)) {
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
        async scanReviewedCopies() {
          const changed = [...files].filter(([p, e]) => reviewed.has(p) && reviewed.get(p) !== e.content).map(([p]) => p);
          return { changed, deleted: [], untracked: 0 };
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
            const commits = README_HISTORY[relativePath]?.commits ?? [];
            return { status: 'ok' as const, commits, changedSinceHead: false, hasMore: false };
          },
          async getFileAtCommit(relativePath: string, hash: string) {
            return README_HISTORY[relativePath]?.versions[hash] ?? files.get(relativePath)?.content ?? '';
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

if (SHOTS) {
  // The IDE frame around the spec browser names the payments demo; swap in the README scenario.
  const tab = README_ACTIVE_PATH.split('/').pop()!;
  document.querySelectorAll('.ide-pane-header span:last-child, .ide-statusbar span').forEach((el) => {
    if (el.textContent?.trim() === 'payments-specs') el.textContent = WORKSPACE;
  });
  document.getElementById('ide-active-tab-name')!.textContent = tab;
  const title = document.querySelector('.ide-title-center span');
  if (title) title.textContent = `${tab} — ${WORKSPACE}`;
  const tabs = document.querySelectorAll('.ide-tab');
  if (tabs[1]) tabs[1].lastElementChild!.textContent = 'password-rules.md';
  const prompt = document.querySelector('#chat-messages .chat-msg-body');
  if (prompt) prompt.textContent = README_CHAT_PROMPT;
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
    if (SHOTS) {
      README_AI_EDITS.forEach(({ path: p, content }, i) => {
        setTimeout(() => {
          files.set(p, { content, modifiedAt: new Date().toISOString() });
          fileActivityListeners.forEach((cb) => cb(p, 'changed'));
          if (p === activePath) externalChangeListeners.forEach((cb) => cb({ path: p, content }));
        }, i * 550);
      });
      const names = README_AI_EDITS.map((e) => e.path.split('/').pop()).reverse().join(' · ');
      appendChatMessage('assistant', `${README_AI_REPLY}<div class="chat-tool-chip"><span class="pulse-dot"></span>Edited ${names}</div>`, '09:14');
      return;
    }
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
