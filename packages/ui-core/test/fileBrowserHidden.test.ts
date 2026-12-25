import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileBrowser, isHiddenTreeNode } from '../src/ui/fileBrowser.ts';
import type { FileTreeNode } from '../src/adapter.ts';

if (!('CSS' in globalThis)) {
  (globalThis as Record<string, unknown>).CSS = { escape: (s: string) => s };
}
if (!('getComputedStyle' in globalThis)) {
  (globalThis as Record<string, unknown>).getComputedStyle = () => ({ paddingLeft: '0' });
}

class DomStub {
  tagName: string;
  children: DomStub[] = [];
  parentElement: DomStub | null = null;
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  classes = new Set<string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  hidden = false;
  tabIndex = 0;
  type = '';
  value = '';
  placeholder = '';
  spellcheck = true;
  disabled = false;
  title = '';
  draggable = false;
  textContent = '';
  clientWidth = 240;
  clientHeight = 600;
  offsetWidth = 140;
  offsetHeight = 200;
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 100;
  style = {
    height: '',
    left: '',
    top: '',
    maxHeight: '',
    overflowY: '',
    right: '',
    scrollPaddingTop: '',
    props: new Map<string, string>(),
    setProperty: (k: string, v: string) => {
      this.style.props.set(k, v);
    },
    getPropertyValue: (k: string) => this.style.props.get(k) ?? '',
  };
  private _html = '';
  classList = {
    add: (...c: string[]) => c.forEach((x) => this.classes.add(x)),
    remove: (...c: string[]) => c.forEach((x) => this.classes.delete(x)),
    toggle: (c: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(c)) { this.classes.delete(c); return false; }
        this.classes.add(c); return true;
      }
      if (force) this.classes.add(c); else this.classes.delete(c);
      return force;
    },
    contains: (c: string) => this.classes.has(c),
  };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }
  get className(): string {
    return [...this.classes].join(' ');
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      this.dataset[camel] = v;
    }
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  appendChild(child: DomStub): DomStub {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: Array<DomStub | string>) {
    for (const n of nodes) if (n instanceof DomStub) this.appendChild(n);
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }
  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, bottom: 22, right: 200, width: 200, height: 22 };
  }
  focus() {}
  select() {}
  scrollIntoView() {}
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    const ev = { preventDefault() {}, stopPropagation() {}, ...event };
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  set innerHTML(html: string) {
    this._html = html;
    this.children = [];
    if (!html.includes('<')) {
      this.textContent = html;
      return;
    }
    const stack: DomStub[] = [this];
    const tagRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>/g;
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(html)) !== null) {
      if (m.index > lastIdx && stack.length > 0) {
        const text = html.slice(lastIdx, m.index).trim();
        if (text) stack[stack.length - 1].textContent += text;
      }
      lastIdx = m.index + m[0].length;
      if (m[0].startsWith('</')) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = new DomStub(m[1]);
      const attrRe = /([a-zA-Z0-9-:]+)(?:="([^"]*)")?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(m[2])) !== null) {
        const key = am[1];
        const val = am[2] ?? '';
        if (key === 'class') el.className = val;
        else if (key === 'hidden') el.hidden = true;
        else el.setAttribute(key, val);
      }
      stack[stack.length - 1].appendChild(el);
      const voidTag = /^(input|br|hr|img|path|rect|circle|line|polyline|polygon)$/i.test(m[1]);
      if (!m[0].endsWith('/>') && !voidTag) stack.push(el);
    }
  }
  get innerHTML(): string {
    return this._html;
  }
  private matches(sel: string): boolean {
    for (const part of sel.split(',').map((s) => s.trim())) {
      if (this.matchesOne(part)) return true;
    }
    return false;
  }
  private matchesOne(sel: string): boolean {
    const attrMatches = [...sel.matchAll(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g)];
    const stripped = sel.replace(/\[[^\]]+\]/g, '');
    const classMatches = [...stripped.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
    if (!classMatches.length && !attrMatches.length) return false;
    if (!classMatches.every((c) => this.classes.has(c))) return false;
    for (const [, name, val] of attrMatches) {
      const got = this.attrs.get(name);
      if (got === undefined) return false;
      if (val !== undefined && got !== val) return false;
    }
    return true;
  }
  querySelectorAll(sel: string): DomStub[] {
    const out: DomStub[] = [];
    const walk = (n: DomStub) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): DomStub | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  closest(sel: string): DomStub | null {
    let cur: DomStub | null = this;
    while (cur) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
}

function makeDoc(): Document {
  return {
    activeElement: null as DomStub | null,
    defaultView: { addEventListener() {} },
    createElement: (tag: string) => new DomStub(tag),
    addEventListener() {},
  } as unknown as Document;
}

const sampleTree: FileTreeNode[] = [
  { kind: 'dir', name: '.github', path: '.github', children: [{ kind: 'file', name: 'ci.yml', path: '.github/ci.yml' }] },
  {
    kind: 'dir',
    name: '.hidden-dir',
    path: '.hidden-dir',
    hidden: true,
    children: [{ kind: 'file', name: 'secret.md', path: '.hidden-dir/secret.md' }],
  },
  {
    kind: 'dir',
    name: 'docs',
    path: 'docs',
    children: [
      { kind: 'file', name: '.env', path: 'docs/.env' },
      { kind: 'file', name: 'os-hidden.md', path: 'docs/os-hidden.md', hidden: true },
      { kind: 'file', name: 'guide.md', path: 'docs/guide.md' },
    ],
  },
  {
    kind: 'dir',
    name: 'plain',
    path: 'plain',
    children: [{ kind: 'file', name: 'index.md', path: 'plain/index.md' }],
  },
  { kind: 'file', name: '.gitignore', path: '.gitignore' },
  { kind: 'file', name: 'desktop.ini', path: 'desktop.ini', hidden: true },
  { kind: 'file', name: 'README.md', path: 'README.md' },
];

test('isHiddenTreeNode detects OS-hidden entries only, not dot-prefixed entries', () => {
  assert.equal(isHiddenTreeNode({ name: '.gitignore' }), false);
  assert.equal(isHiddenTreeNode({ name: '.github' }), false);
  assert.equal(isHiddenTreeNode({ name: 'desktop.ini', hidden: true }), true);
  assert.equal(isHiddenTreeNode({ name: '.hidden-dir', hidden: true }), true);
  assert.equal(isHiddenTreeNode({ name: 'README.md' }), false);
  assert.equal(isHiddenTreeNode({ name: 'docs' }), false);
});

test('OS-hidden files, folders, and dot-plumbing files are collapsed under (show hidden) while dot-prefixed folders stay visible', async () => {
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  // Root: visible items (including dot-prefixed .github folder) shown; OS-hidden and dot-plumbing files tucked behind (show hidden)
  assert.ok(treeEl.querySelector('[data-open-path="README.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path=".gitignore"]'), null);
  assert.ok(treeEl.querySelector('[data-toggle-dir=".github"]'));
  assert.ok(treeEl.querySelector('[data-toggle-dir="docs"]'));
  assert.equal(treeEl.querySelector('[data-open-path="desktop.ini"]'), null);
  assert.equal(treeEl.querySelector('[data-toggle-dir=".hidden-dir"]'), null);

  const rootToggle = treeEl.querySelector('[data-toggle-hidden=""]')!;
  assert.ok(rootToggle);
  assert.equal(rootToggle.getAttribute('aria-expanded'), 'false');
  assert.ok(rootToggle.querySelector('.sb-label-head')!.textContent.includes('(3 hidden)'));

  // Root (show hidden) sits at the bottom of the root list
  const inner = treeEl.querySelector('.sb-tree-inner')!;
  assert.equal(inner.children[inner.children.length - 1], rootToggle);

  // Clicking root (show hidden) reveals .hidden-dir, .gitignore, and desktop.ini under it
  treeEl.fire('click', { target: rootToggle });
  assert.equal(treeEl.querySelector('[data-toggle-hidden=""]')!.getAttribute('aria-expanded'), 'true');
  const rootHiddenWrap = treeEl.querySelector('[data-hidden-children=""]')!;
  assert.ok(rootHiddenWrap.querySelector('[data-open-path="desktop.ini"]'));
  assert.ok(rootHiddenWrap.querySelector('[data-open-path=".gitignore"]'));
  assert.ok(rootHiddenWrap.querySelector('[data-toggle-dir=".hidden-dir"]'));

  // Clicking again hides them
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-hidden=""]')! });
  assert.equal(treeEl.querySelector('[data-open-path="desktop.ini"]'), null);
  assert.equal(treeEl.querySelector('[data-open-path=".gitignore"]'), null);
  assert.equal(treeEl.querySelector('[data-toggle-dir=".hidden-dir"]'), null);
});

test('each expanded subfolder has its own (show hidden) toggle when it contains OS-hidden or dot-plumbing items', async () => {
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  // Expand "docs" (has os-hidden.md and dot-plumbing .env) and "plain" (no hidden items)
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="docs"]')! });
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="plain"]')! });

  assert.ok(treeEl.querySelector('[data-open-path="docs/guide.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="docs/.env"]'), null);
  assert.equal(treeEl.querySelector('[data-open-path="docs/os-hidden.md"]'), null);
  assert.ok(treeEl.querySelector('[data-toggle-hidden="docs"]'));
  assert.equal(treeEl.querySelector('[data-toggle-hidden="plain"]'), null);

  // Expanding docs's (show hidden) reveals docs/os-hidden.md and docs/.env without affecting root's hidden items
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-hidden="docs"]')! });
  assert.ok(treeEl.querySelector('[data-open-path="docs/os-hidden.md"]'));
  assert.ok(treeEl.querySelector('[data-open-path="docs/.env"]'));
  assert.equal(treeEl.querySelector('[data-open-path="desktop.ini"]'), null);
});

test('filter search finds hidden items and setActivePath reveals hidden ancestors', async () => {
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const searchEl = browser.searchEl as unknown as DomStub;

  // Typing in filter shows matching hidden file directly
  searchEl.value = 'os-hidden';
  searchEl.fire('input');
  assert.ok(treeEl.querySelector('[data-open-path="docs/os-hidden.md"]'));
  assert.equal(treeEl.querySelector('[data-toggle-hidden]'), null);

  // Clearing filter hides it again
  searchEl.value = '';
  searchEl.fire('input');
  assert.equal(treeEl.querySelector('[data-open-path="docs/os-hidden.md"]'), null);

  // Opening a hidden file via setActivePath reveals its (show hidden) parent
  browser.setActivePath('.hidden-dir/secret.md');
  assert.ok(treeEl.querySelector('[data-open-path=".hidden-dir/secret.md"]'));
});

test('filter matches folders and files using navbar search rules and highlights matched text', async () => {
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const searchEl = browser.searchEl as unknown as DomStub;
  const filterNoteEl = root.querySelector('.sb-fb-filter-note')!;

  // Single character keeps tree unfiltered and shows the 2-character hint
  searchEl.value = 'd';
  searchEl.fire('input');
  assert.equal(filterNoteEl.hidden, false);
  assert.equal(filterNoteEl.textContent, 'Type at least 2 characters to search');
  assert.ok(treeEl.querySelector('[data-open-path="README.md"]'));

  // Filtering by folder name "docs" shows the collapsed matched folder with highlight, not its unmatched children
  searchEl.value = 'docs';
  searchEl.fire('input');
  assert.equal(filterNoteEl.hidden, true);
  assert.equal(treeEl.querySelector('[data-open-path="docs/guide.md"]'), null);
  const docsRow = treeEl.querySelector('[data-toggle-dir="docs"]')!;
  assert.ok(docsRow);
  assert.equal(docsRow.getAttribute('aria-expanded'), 'false');
  assert.equal(docsRow.querySelector('.sb-search-highlight')?.textContent, 'docs');

  // Clicking the matched folder expands its children inline during search
  treeEl.fire('click', { target: docsRow });
  assert.equal(treeEl.querySelector('[data-toggle-dir="docs"]')?.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="docs/guide.md"]'));

  // Filtering by file name "guide" shows ancestor folder "docs" without highlighting it, and highlights "guide" in the file label
  searchEl.value = 'guide';
  searchEl.fire('input');
  assert.ok(treeEl.querySelector('[data-toggle-dir="docs"]'));
  const fileRow = treeEl.querySelector('[data-open-path="docs/guide.md"]')!;
  assert.ok(fileRow);
  const highlight = fileRow.querySelector('.sb-search-highlight');
  assert.ok(highlight);
  assert.equal(highlight.textContent, 'guide');
  assert.equal(treeEl.querySelector('[data-toggle-dir="docs"]')!.querySelector('.sb-search-highlight'), null);

  // Path query "docs/gd" matches nested file fuzzily across folder + file
  searchEl.value = 'docs/gd';
  searchEl.fire('input');
  assert.ok(treeEl.querySelector('[data-open-path="docs/guide.md"]'));
});

test('filter debounces large trees and shows capped match status note', async () => {
  const bigTree: FileTreeNode[] = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir',
      children: Array.from({ length: 520 }, (_, i) => ({
        name: `spec-entry-${i}.md`,
        path: `docs/spec-entry-${i}.md`,
        kind: 'file' as const,
      })),
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => bigTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const searchEl = browser.searchEl as unknown as DomStub;
  const filterNoteEl = root.querySelector('.sb-fb-filter-note')!;

  searchEl.value = 'spec';
  searchEl.fire('input');
  // Debounced for large trees: not yet filtered synchronously
  assert.equal(treeEl.querySelectorAll('.sb-tree-item[data-open-path]').length, 0);

  await new Promise((resolve) => setTimeout(resolve, 210));
  const renderedFiles = treeEl.querySelectorAll('.sb-tree-item[data-open-path]');
  assert.equal(renderedFiles.length, 60);
  assert.equal(filterNoteEl.hidden, false);
  assert.match(filterNoteEl.textContent, /Showing top 60 of 520 matches/);
});

test('folder rows include quick-copy Markdown link button with folder tooltip and copyText op', async () => {
  const copied: string[] = [];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    fileOp: async (op) => {
      if (op.op === 'copyText') copied.push(op.text);
      return { ok: true, paths: [] };
    },
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const dirRow = treeEl.querySelector('[data-toggle-dir="docs"]')!;
  const copyBtn = dirRow.querySelector('[data-copy-md-path="docs"]')!;
  assert.ok(copyBtn);
  assert.equal(copyBtn.attrs.get('title'), 'Cite to AI: copy a Markdown link to this folder');

  treeEl.fire('click', { target: copyBtn, stopPropagation() {} });
  assert.deepEqual(copied, ['[docs](docs)']);
});

test('reload shows loading indicator while folder tree is pending and clears it when resolved', async () => {
  let resolveTree!: (nodes: FileTreeNode[]) => void;
  const browser = createFileBrowser(makeDoc(), {
    listTree: () => new Promise<FileTreeNode[]>((res) => { resolveTree = res; }),
    open: () => {},
    saveExpandedDirs: () => {},
  });

  const pending = browser.reload();
  const root = browser.el as unknown as DomStub;
  const busyEl = root.querySelector('.sb-fb-search-busy')!;
  const loadingEl = root.querySelector('.sb-tree-loading');
  assert.equal(busyEl.hidden, false);
  assert.ok(loadingEl);
  assert.ok(loadingEl.children[1].textContent.includes('Loading files'));

  resolveTree(sampleTree);
  await pending;
  assert.equal(busyEl.hidden, true);
  assert.equal(root.querySelector('.sb-tree-loading'), null);
  assert.ok(root.querySelector('[data-open-path="README.md"]'));
});

test('setIndexing toggles background progress bar and live status without hiding loaded tree', async () => {
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const busyEl = root.querySelector('.sb-fb-search-busy')!;
  const statusEl = root.querySelector('.sb-fb-index-status')!;
  assert.equal(busyEl.hidden, true);
  assert.equal(statusEl.textContent, '');

  browser.setIndexing?.(true);
  assert.equal(busyEl.hidden, false);
  assert.equal(busyEl.getAttribute('aria-label'), 'Indexing workspace files');
  assert.equal(statusEl.textContent, 'Indexing workspace files');
  assert.ok(root.querySelector('[data-open-path="README.md"]'));

  browser.setIndexing?.(false);
  assert.equal(busyEl.hidden, true);
  assert.equal(statusEl.textContent, '');
});

test('reload preserves user-expanded lazy folders and ignores stale out-of-order tree responses', async () => {
  let call = 0;
  let resolveFirst!: (nodes: FileTreeNode[]) => void;
  let resolveSecond!: (nodes: FileTreeNode[]) => void;
  const lazyTree: FileTreeNode[] = [
    { kind: 'dir', name: 'dist', path: 'dist', children: [], lazy: true },
    { kind: 'file', name: 'README.md', path: 'README.md' },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: () => {
      call++;
      if (call === 1) return Promise.resolve(lazyTree);
      if (call === 2) return new Promise<FileTreeNode[]>((r) => { resolveFirst = r; });
      return new Promise<FileTreeNode[]>((r) => { resolveSecond = r; });
    },
    listDir: async (dir) => (dir === 'dist' ? [{ kind: 'file', name: 'bundle.js', path: 'dist/bundle.js' }] : []),
    open: () => {},
    saveExpandedDirs: () => {},
  });

  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  // Expand lazy "dist" folder
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="dist"]')! });
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(treeEl.querySelector('[data-open-path="dist/bundle.js"]'));

  // Trigger two overlapping reloads; resolve the newer one first, then the stale older one.
  const staleReload = browser.reload();
  const newerReload = browser.reload();
  resolveSecond([
    { kind: 'dir', name: 'dist', path: 'dist', children: [], lazy: true },
    { kind: 'file', name: 'fresh.md', path: 'fresh.md' },
  ]);
  await newerReload;
  resolveFirst([{ kind: 'file', name: 'stale.md', path: 'stale.md' }]);
  await staleReload;

  assert.ok(treeEl.querySelector('[data-open-path="fresh.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="stale.md"]'), null);
  assert.ok(treeEl.querySelector('[data-open-path="dist/bundle.js"]'));
});

test('reload shows each newer answer, also while a later reload is still on its way', async () => {
  const answers: ((nodes: FileTreeNode[]) => void)[] = [];
  const browser = createFileBrowser(makeDoc(), {
    listTree: () => new Promise<FileTreeNode[]>((resolve) => answers.push(resolve)),
    open: () => {},
    saveExpandedDirs: () => {},
  });
  const first = browser.reload();
  void browser.reload();
  answers[0]([{ kind: 'file', name: 'first.md', path: 'first.md' }]);
  await first;
  const root = browser.el as unknown as DomStub;
  assert.ok(root.querySelector('[data-open-path="first.md"]'));
  assert.equal(root.querySelector('.sb-fb-search-busy')!.hidden, false, 'the later reload is still busy');
});
