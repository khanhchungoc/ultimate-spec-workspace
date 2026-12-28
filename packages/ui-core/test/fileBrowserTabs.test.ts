import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileBrowser } from '../src/ui/fileBrowser.ts';
import { createSpecSource } from '../src/specSource.ts';
import type { FileTreeNode, GitSetupState, GitWorkingChange } from '../src/adapter.ts';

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
  innerHtmlSetCount = 0;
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
        if (this.classes.has(c)) {
          this.classes.delete(c);
          return false;
        }
        this.classes.add(c);
        return true;
      }
      if (force) this.classes.add(c);
      else this.classes.delete(c);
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
  get firstElementChild(): DomStub | null {
    return this.children[0] ?? null;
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
  private parseHtmlInto(html: string, target: DomStub, prepend = false) {
    const root = new DomStub('div');
    root.parseHtml(html);
    if (prepend) {
      for (let i = root.children.length - 1; i >= 0; i--) {
        const c = root.children[i];
        c.parentElement = target;
        target.children.unshift(c);
      }
    } else {
      for (const c of root.children) target.appendChild(c);
    }
  }
  insertAdjacentHTML(pos: string, html: string) {
    this.parseHtmlInto(html, this, pos === 'afterbegin');
  }
  parseHtml(html: string) {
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
  set innerHTML(html: string) {
    this.innerHtmlSetCount++;
    this._html = html;
    this.parseHtml(html);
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
    const clean = sel.replace(/^:scope\s*>\s*/, '');
    const attrMatches = [...clean.matchAll(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g)];
    const stripped = clean.replace(/\[[^\]]+\]/g, '');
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
    const directOnly = sel.trim().startsWith(':scope >');
    const walk = (n: DomStub) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        if (!directOnly) walk(c);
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
  {
    kind: 'dir',
    name: 'specs',
    path: 'specs',
    children: [
      { kind: 'file', name: 'changed.md', path: 'specs/changed.md' },
      { kind: 'file', name: 'clean.md', path: 'specs/clean.md' },
    ],
  },
  { kind: 'file', name: 'README.md', path: 'README.md' },
];

test('clicking Changes switches synchronously once git setup state is cached', async () => {
  let setupCalls = 0;
  const changes: GitWorkingChange[] = [{ path: 'specs/changed.md', status: 'modified', staged: false }];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    getGitSetupState: async () => {
      setupCalls++;
      return { gitInstalled: true, dontAskAgain: false, trackedRoots: [''], untrackedFolders: [] };
    },
    getGitStatus: async () => changes,
  });

  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(setupCalls, 1);

  const root = browser.el as unknown as DomStub;
  const allBtn = root.querySelector('.sb-fb-all-btn')!;
  const changesBtn = root.querySelector('.sb-fb-changes-btn')!;
  const treeEl = root.querySelector('.sb-tree')!;

  // Click Changes: must update synchronously without waiting on another getGitSetupState round-trip.
  changesBtn.fire('click');
  assert.equal(setupCalls, 1);
  assert.equal(changesBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(allBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(treeEl.querySelectorAll('[data-open-path]').map((n) => n.dataset.openPath).join(','), 'specs/changed.md');

  // Switch back to All synchronously.
  allBtn.fire('click');
  assert.equal(allBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(changesBtn.getAttribute('aria-pressed'), 'false');
});

test('canceling pending Changes switch via All click ignores stale setup resolution', async () => {
  let resolveSetup!: (s: GitSetupState) => void;
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    getGitSetupState: () =>
      new Promise((resolve) => {
        resolveSetup = resolve;
      }),
    getGitStatus: async () => [],
  });

  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const allBtn = root.querySelector('.sb-fb-all-btn')!;
  const changesBtn = root.querySelector('.sb-fb-changes-btn')!;

  changesBtn.fire('click');
  allBtn.fire('click');

  resolveSetup({ gitInstalled: true, dontAskAgain: false, trackedRoots: [''], untrackedFolders: [] });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(allBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(changesBtn.getAttribute('aria-pressed'), 'false');
});

test('identical setGitChanges payloads skip redundant DOM rebuilds and activity updates', async () => {
  let activityChangeCalls = 0;
  const statusHolder: { cb?: (c: GitWorkingChange[]) => void } = {};
  const changes: GitWorkingChange[] = [{ path: 'specs/changed.md', status: 'modified', staged: false }];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    getGitStatus: async () => changes,
    onGitStatusChanged: (cb) => {
      statusHolder.cb = cb;
      return () => {};
    },
    onActivityChange: () => {
      activityChangeCalls++;
    },
  });

  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  root.querySelector('.sb-fb-changes-btn')!.fire('click');

  const rendersAfterSwitch = treeEl.innerHtmlSetCount;
  const activityBeforeDup = activityChangeCalls;

  statusHolder.cb?.([{ path: 'specs/changed.md', status: 'modified', staged: false }]);
  assert.equal(treeEl.innerHtmlSetCount, rendersAfterSwitch);
  assert.equal(activityChangeCalls, activityBeforeDup);

  // Actual change still updates.
  statusHolder.cb?.([
    { path: 'specs/changed.md', status: 'modified', staged: false },
    { path: 'README.md', status: 'untracked', staged: false },
  ]);
  assert.equal(treeEl.innerHtmlSetCount, rendersAfterSwitch + 1);
});

test('setFileSort only scans mtimes in Changes tab and ignores repeated unchanged broadcasts', async () => {
  let mtimeCalls = 0;
  const changes: GitWorkingChange[] = [
    { path: 'specs/changed.md', status: 'modified', staged: false },
    { path: 'README.md', status: 'untracked', staged: false },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    getGitStatus: async () => changes,
    getFileMtimes: async () => {
      mtimeCalls++;
      return { 'specs/changed.md': 200, 'specs/clean.md': 100, 'README.md': 300 };
    },
  });

  browser.setFileSort?.('updated');
  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));
  // All tab stays in name order and skips mtime scan.
  assert.equal(mtimeCalls, 0);

  const root = browser.el as unknown as DomStub;
  const changesBtn = root.querySelector('.sb-fb-changes-btn')!;
  changesBtn.fire('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(mtimeCalls, 1);

  const treeEl = root.querySelector('.sb-tree')!;
  const rendersBefore = treeEl.innerHtmlSetCount;

  // Repeated settings broadcasts with the same fileSort must not rescan mtimes or re-render.
  browser.setFileSort?.('updated');
  browser.setFileSort?.('updated');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(mtimeCalls, 1);
  assert.equal(treeEl.innerHtmlSetCount, rendersBefore);
});

test('Order by updated time lives under Changes tab, sorts chronologically, and shows time pills on files only', async () => {
  const now = Date.now();
  const changes: GitWorkingChange[] = [
    { path: 'specs/changed.md', status: 'modified', staged: false },
    { path: 'README.md', status: 'untracked', staged: false },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    getGitStatus: async () => changes,
    getFileMtimes: async () => ({
      'specs/changed.md': now - 5 * 60_000,
      'specs/clean.md': now - 2 * 3600_000,
      'README.md': now - 10_000,
    }),
  });

  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));
  const root = browser.el as unknown as DomStub;
  const changesBar = root.querySelector('.sb-fb-changes-bar')!;
  const headerActions = root.querySelector('.sb-drawer-header-actions')!;
  assert.ok(changesBar.querySelector('.sb-fb-sort-btn'), 'sort button should be inside Changes bar');
  assert.equal(headerActions.querySelector('.sb-fb-sort-btn'), null, 'sort button should not be in top header');

  const treeEl = root.querySelector('.sb-tree')!;
  // Even if fileSort is 'updated', All tab omits time pills.
  browser.setFileSort?.('updated');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(treeEl.querySelectorAll('.sb-tree-mtime').length, 0);

  // Switch to Changes tab: files show updated time pills and folders do not.
  root.querySelector('.sb-fb-changes-btn')!.fire('click');
  await new Promise((r) => setTimeout(r, 0));

  const dirRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!;
  assert.equal(dirRow.querySelector('.sb-tree-mtime'), null);
  assert.match(dirRow.getAttribute('title') ?? '', /^Updated /);

  const changedFileRow = treeEl.querySelector('.sb-tree-item[data-open-path="specs/changed.md"]')!;
  assert.equal(changedFileRow.querySelector('.sb-tree-mtime')?.textContent, '5m ago');
  assert.match(changedFileRow.getAttribute('title') ?? '', /^Updated /);

  const readmeRow = treeEl.querySelector('.sb-tree-item[data-open-path="README.md"]')!;
  assert.equal(readmeRow.querySelector('.sb-tree-mtime')?.textContent, 'just now');
  assert.match(readmeRow.getAttribute('title') ?? '', /^Updated /);

  // Toggling back to name order hides the time pills.
  changesBar.querySelector('.sb-fb-sort-btn')!.fire('click');
  assert.equal(treeEl.querySelectorAll('.sb-tree-mtime').length, 0);
});

test('Focus on current folder collapses all folders except the active file ancestors', async () => {
  const savedDirs: string[][] = [];
  const multiFolderTree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [
        {
          name: 'auth',
          path: 'specs/auth',
          kind: 'dir',
          children: [{ name: 'login.md', path: 'specs/auth/login.md', kind: 'file' }],
        },
        {
          name: 'billing',
          path: 'specs/billing',
          kind: 'dir',
          children: [{ name: 'invoice.md', path: 'specs/billing/invoice.md', kind: 'file' }],
        },
      ],
    },
    {
      name: 'guides',
      path: 'guides',
      kind: 'dir',
      children: [{ name: 'start.md', path: 'guides/start.md', kind: 'file' }],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => multiFolderTree,
    open: () => {},
    saveExpandedDirs: (dirs) => savedDirs.push([...dirs].sort()),
    getGitStatus: async () => [{ path: 'guides/start.md', status: 'modified', staged: false }],
  });

  browser.setFolderDrillDownMode?.(false);
  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  assert.equal(root.querySelector('.sb-fb-focus-current'), null);

  // Double-clicking a folder in All mode focuses that folder and its ancestors.
  browser.setExpandedDirs(['specs', 'specs/auth', 'specs/billing', 'guides']);
  browser.render();
  const billingRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs/billing"]')!;
  treeEl.fire('click', { target: billingRow });
  treeEl.fire('click', { target: billingRow });
  treeEl.fire('dblclick', { target: billingRow });
  assert.deepEqual(savedDirs.at(-1), ['specs', 'specs/billing']);
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')?.getAttribute('aria-expanded'), 'true');
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs/billing"]')?.getAttribute('aria-expanded'), 'true');
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs/auth"]')?.getAttribute('aria-expanded'), 'false');
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="guides"]')?.getAttribute('aria-expanded'), 'false');

  // Clicking two different folders rapidly (triggering a browser dblclick on the second folder)
  // must NOT collapse other expanded folders.
  browser.setExpandedDirs(['specs', 'specs/auth']);
  browser.render();
  const authRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs/auth"]')!;
  const guidesRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="guides"]')!;
  treeEl.fire('click', { target: authRow });
  treeEl.fire('click', { target: guidesRow });
  treeEl.fire('dblclick', { target: guidesRow });
  assert.deepEqual([...(savedDirs.at(-1) ?? [])].sort(), ['guides', 'specs']);
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')?.getAttribute('aria-expanded'), 'true');
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="guides"]')?.getAttribute('aria-expanded'), 'true');
});

test('Changes tab renders Discard All button and per-file/folder hover discard buttons', async () => {
  const discardCalls: Array<string | undefined> = [];
  let resolveDiscard!: (r: { discarded: boolean }) => void;
  let openCalls = 0;
  const changes: GitWorkingChange[] = [{ path: 'specs/changed.md', status: 'modified', staged: false }];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {
      openCalls++;
    },
    saveExpandedDirs: () => {},
    getGitStatus: async () => changes,
    discardChanges: (targetPath) => {
      discardCalls.push(targetPath);
      return new Promise((resolve) => {
        resolveDiscard = resolve;
      });
    },
  });

  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const changesBar = root.querySelector('.sb-fb-changes-bar')!;
  const discardAllBtn = root.querySelector('.sb-fb-discard-all-btn')!;

  // All tab: no per-row discard buttons.
  assert.equal(treeEl.querySelectorAll('[data-discard-path]').length, 0);
  assert.equal(changesBar.hidden, true);

  // Switch to Changes tab: Discard All and per-file/folder discard buttons appear.
  root.querySelector('.sb-fb-changes-btn')!.fire('click');
  assert.equal(changesBar.hidden, false);
  assert.equal(discardAllBtn.hidden, false);

  const dirDiscardBtn = treeEl
    .querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!
    .querySelector('[data-discard-path="specs"]')!;
  const fileDiscardBtn = treeEl
    .querySelector('.sb-tree-item[data-open-path="specs/changed.md"]')!
    .querySelector('[data-discard-path="specs/changed.md"]')!;
  assert.ok(dirDiscardBtn);
  assert.ok(fileDiscardBtn);

  // Clicking file discard triggers discardChanges('specs/changed.md') without opening the file.
  let stopped = false;
  treeEl.fire('click', {
    target: fileDiscardBtn,
    stopPropagation: () => {
      stopped = true;
    },
  });
  assert.equal(stopped, true);
  assert.equal(openCalls, 0);
  assert.deepEqual(discardCalls, ['specs/changed.md']);
  assert.equal(discardAllBtn.disabled, true);

  // Duplicate click while in flight is ignored.
  discardAllBtn.fire('click');
  assert.deepEqual(discardCalls, ['specs/changed.md']);

  resolveDiscard({ discarded: true });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(discardAllBtn.disabled, false);

  // Clicking Discard All calls discardChanges(undefined).
  discardAllBtn.fire('click');
  assert.deepEqual(discardCalls, ['specs/changed.md', undefined]);
  resolveDiscard({ discarded: true });
  await new Promise((r) => setTimeout(r, 0));
});

test('symlink folders render is-symlink class and small link icon while normal folders do not', async () => {
  const symlinkTree: FileTreeNode[] = [
    {
      name: 'linked',
      path: 'linked',
      kind: 'dir',
      symlink: true,
      children: [{ name: 'a.md', path: 'linked/a.md', kind: 'file' }],
    },
    {
      name: 'regular',
      path: 'regular',
      kind: 'dir',
      children: [
        {
          name: 'child-linked',
          path: 'regular/child-linked',
          kind: 'dir',
          symlink: true,
          children: [{ name: 'c.md', path: 'regular/child-linked/c.md', kind: 'file' }],
        },
        { name: 'b.md', path: 'regular/b.md', kind: 'file' },
        { name: 'alias.md', path: 'regular/alias.md', kind: 'file', symlink: true },
      ],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => symlinkTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });

  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const linkedRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="linked"]')!;
  const regularRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="regular"]')!;

  assert.equal(linkedRow.classList.contains('is-symlink'), true);
  assert.ok(linkedRow.querySelector('.sb-tree-symlink-icon'));
  assert.equal(regularRow.classList.contains('is-symlink'), false);
  assert.equal(regularRow.querySelector('.sb-tree-symlink-icon'), null);

  // Expand 'regular' to verify child symlinked folder and symlinked file.
  treeEl.fire('click', { target: regularRow });
  const childLinkedRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="regular/child-linked"]')!;
  const aliasFileRow = treeEl.querySelector('.sb-tree-item[data-open-path="regular/alias.md"]')!;
  const regularFileRow = treeEl.querySelector('.sb-tree-item[data-open-path="regular/b.md"]')!;

  assert.equal(childLinkedRow.classList.contains('is-symlink'), true);
  assert.ok(childLinkedRow.querySelector('.sb-tree-symlink-icon'));
  assert.equal(aliasFileRow.classList.contains('is-symlink'), true);
  assert.ok(aliasFileRow.querySelector('.sb-tree-symlink-icon'));
  assert.equal(regularFileRow.classList.contains('is-symlink'), false);
  assert.equal(regularFileRow.querySelector('.sb-tree-symlink-icon'), null);
});

test('hideFromView and unhideFromView toggle file and folder visibility into (show hidden)', async () => {
  const savedHidden: string[][] = [];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: () => {},
    fileOp: async () => ({ ok: true, paths: [] }),
    saveHiddenPaths: (paths) => savedHidden.push([...paths]),
  });

  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  // Expand specs folder so specs/changed.md is rendered.
  const specsRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!;
  treeEl.fire('click', { target: specsRow });
  assert.ok(treeEl.querySelector('[data-open-path="specs/changed.md"]'));

  // Hide a file via menu action.
  browser.runMenuAction('hideFromView', 'specs/changed.md');
  assert.deepEqual(savedHidden, [['specs/changed.md']]);
  assert.equal(treeEl.querySelector('[data-open-path="specs/changed.md"]'), null);
  const toggleHidden = treeEl.querySelector('[data-toggle-hidden="specs"]')!;
  assert.ok(toggleHidden);

  // Reveal hidden items inside specs and unhide via menu action.
  treeEl.fire('click', { target: toggleHidden });
  assert.ok(treeEl.querySelector('[data-open-path="specs/changed.md"]'));
  browser.runMenuAction('unhideFromView', 'specs/changed.md');
  assert.deepEqual(savedHidden, [['specs/changed.md'], []]);
  assert.ok(treeEl.querySelector('[data-open-path="specs/changed.md"]'));

  // Apply persisted hidden folder via setHiddenPaths.
  browser.setHiddenPaths?.(['specs']);
  assert.equal(treeEl.querySelector('[data-toggle-dir="specs"]'), null);
  assert.ok(treeEl.querySelector('[data-toggle-hidden=""]'));
});

test('Folder browser (default) drills down one folder at a time, hides dot-plumbing files, and supports breadcrumb drops', async () => {
  const ops: unknown[] = [];
  const tree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [
        {
          name: 'auth',
          path: 'specs/auth',
          kind: 'dir',
          children: [
            { name: '.gitkeep', path: 'specs/auth/.gitkeep', kind: 'file' },
            { name: 'login.md', path: 'specs/auth/login.md', kind: 'file' },
          ],
        },
        { name: 'overview.md', path: 'specs/overview.md', kind: 'file' },
      ],
    },
    { name: '.ai-sdlc-manifest.json', path: '.ai-sdlc-manifest.json', kind: 'file' },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
    fileOp: async (op) => {
      ops.push(op);
      return { paths: [] };
    },
  });

  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const collapseBtn = root.querySelector('.sb-fb-collapse-all')!;

  // Default ON: shows drill-down bar, omits focus-folder button, keeps collapse/expand-all visible, tucks dot-plumbing file.
  assert.ok(treeEl.querySelector('.sb-fb-drill-bar'));
  assert.equal(root.querySelector('.sb-fb-focus-current'), null);
  assert.equal(collapseBtn.hidden, false);
  assert.equal(treeEl.querySelector('[data-open-path=".ai-sdlc-manifest.json"]'), null);
  assert.ok(treeEl.querySelector('[data-toggle-hidden=""]'));
  assert.ok(treeEl.querySelector('[data-open-path="README.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="README.md"]')?.querySelector('.sb-tree-spacer'), null);

  // Collapse button stays disabled when nothing is open (never blindly expands all folders).
  assert.equal(collapseBtn.disabled, true);
  collapseBtn.fire('click');
  assert.equal(treeEl.querySelector('[data-dir-children="specs"]'), null);

  // When a folder is open, clicking collapses it and clicking again restores only previously opened folders.
  browser.setExpandedDirs(['specs']);
  browser.render();
  assert.equal(collapseBtn.disabled, false);
  assert.equal(collapseBtn.title, 'Collapse all folders');
  assert.ok(treeEl.querySelector('[data-dir-children="specs"]'));
  collapseBtn.fire('click');
  assert.equal(treeEl.querySelector('[data-dir-children="specs"]'), null);
  assert.equal(collapseBtn.disabled, false);
  assert.equal(collapseBtn.title, 'Restore previously opened folders');
  collapseBtn.fire('click');
  assert.ok(treeEl.querySelector('[data-dir-children="specs"]'));
  // Collapse back so the single-click/double-click checks below start from collapsed state.
  collapseBtn.fire('click');
  assert.equal(treeEl.querySelector('[data-dir-children="specs"]'), null);

  // Menu toggle switches file names between 2 lines and 1 line.
  const namesToggle = root.querySelector('.sb-fb-names-toggle')!;
  const treeWrap = root.querySelector('.sb-tree-wrap')!;
  namesToggle.fire('click');
  assert.equal(treeWrap.classList.contains('is-single-line'), true);
  namesToggle.fire('click');
  assert.equal(treeWrap.classList.contains('is-single-line'), false);

  // Single click folder icon on specs -> expands specs inline without drilling into it.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs"]')!.querySelector('.sb-tree-folder-icon')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="specs"]'), null);
  assert.ok(treeEl.querySelector('[data-dir-children="specs"]'));
  assert.ok(treeEl.querySelector('[data-open-path="specs/overview.md"]'));
  assert.ok(treeEl.querySelector('[data-open-path="README.md"]'));

  // Double click specs (browser dblclick after two clicks on folder icon) -> drills into specs.
  const specsIcon = treeEl.querySelector('[data-toggle-dir="specs"]')!.querySelector('.sb-tree-folder-icon')!;
  treeEl.fire('click', { target: specsIcon });
  treeEl.fire('dblclick', { target: treeEl.querySelector('[data-toggle-dir="specs"]')!.querySelector('.sb-tree-folder-icon')! });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs"]'));
  assert.ok(treeEl.querySelector('[data-open-path="specs/overview.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="README.md"]'), null);

  // Backspace navigates back to Home, and mouse forward (button 4) returns to specs; mouse back (button 3) goes back again.
  root.fire('keydown', { key: 'Backspace', target: treeEl, preventDefault() {}, stopPropagation() {} });
  assert.equal(treeEl.querySelector('[data-drill-nav="specs"]'), null);
  assert.ok(treeEl.querySelector('[data-open-path="README.md"]'));
  root.fire('mouseup', { button: 4, target: treeEl, preventDefault() {}, stopPropagation() {} });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs"]'));
  root.fire('mouseup', { button: 3, target: treeEl, preventDefault() {}, stopPropagation() {} });
  assert.equal(treeEl.querySelector('[data-drill-nav="specs"]'), null);
  // Step forward back into specs so the remaining assertions continue from specs.
  root.fire('mouseup', { button: 4, target: treeEl, preventDefault() {}, stopPropagation() {} });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs"]'));

  // Single click auth name -> expands auth inline; second click -> drills into specs/auth, hides .gitkeep under hidden toggle.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs/auth"]')!.querySelector('.sb-tree-item-label')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="specs/auth"]'), null);
  assert.ok(treeEl.querySelector('[data-dir-children="specs/auth"]'));
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs/auth"]')!.querySelector('.sb-tree-item-label')! });
  treeEl.fire('dblclick', { target: treeEl.querySelector('[data-toggle-dir="specs/auth"]')!.querySelector('.sb-tree-item-label')! });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs/auth"]'));
  assert.ok(treeEl.querySelector('[data-open-path="specs/auth/login.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="specs/auth/.gitkeep"]'), null);
  assert.ok(treeEl.querySelector('[data-toggle-hidden="specs/auth"]'));

  // Drop login.md onto parent breadcrumb "specs" -> moves file up to specs.
  const specsCrumb = treeEl.querySelector('[data-drill-drop-dir="specs"]')!;
  treeEl.fire('drop', {
    altKey: false,
    preventDefault() {},
    stopPropagation() {},
    target: specsCrumb,
    dataTransfer: {
      types: ['application/x-spec-browser-paths'],
      getData(mime: string) {
        return mime === 'application/x-spec-browser-paths' ? JSON.stringify(['specs/auth/login.md']) : '';
      },
    },
  });
  assert.deepEqual(ops, [{ op: 'move', paths: ['specs/auth/login.md'], targetDir: 'specs' }]);

  // Back button steps back to specs.
  treeEl.fire('click', { target: treeEl.querySelector('[data-drill-back]')! });
  assert.ok(treeEl.querySelector('[data-open-path="specs/overview.md"]'));
  assert.equal(treeEl.querySelector('[data-drill-nav="specs/auth"]'), null);
});

test('middle click opens files in a new tab from both the file tree and bookmarks bar', async () => {
  const opened: string[] = [];
  const openedInNewTab: Array<{ path: string; slug: string | null }> = [];
  const tree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [{ name: 'login.md', path: 'specs/login.md', kind: 'file' }],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: (path) => opened.push(path),
    openInNewTab: (path, slug) => {
      openedInNewTab.push({ path, slug });
    },
    saveExpandedDirs: () => {},
    bookmarks: {
      openBookmark: () => {},
      addBookmarkFromTree: () => {},
      createFolder: () => {},
      renameBookmark: () => {},
      removeBookmark: () => {},
      renameFolder: () => {},
      deleteFolder: () => {},
      moveBookmark: () => {},
      moveFolder: () => {},
    },
  });

  await browser.reload();
  browser.setBookmarksData({
    workspaceRoot: '/ws',
    folders: [],
    bookmarks: [
      { id: 'bm-file', absPath: '/ws/specs/login.md', kind: 'file', label: 'login.md', createdAt: 1 },
    ],
  });
  browser.setBookmarksState({ open: true });

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const bmBody = root.querySelector('.sb-fb-bookmarks-body')!;

  let prevented = false;
  treeEl.fire('auxclick', {
    button: 1,
    target: treeEl.querySelector('[data-open-path="README.md"]')!,
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {},
  });
  assert.equal(prevented, true);
  assert.deepEqual(opened, []);
  assert.deepEqual(openedInNewTab, [{ path: 'README.md', slug: null }]);

  bmBody.fire('auxclick', {
    button: 1,
    target: bmBody.querySelector('[data-bookmark-id="bm-file"] [data-bm-action="open-bookmark"]')!,
    preventDefault() {},
    stopPropagation() {},
  });
  assert.deepEqual(openedInNewTab, [
    { path: 'README.md', slug: null },
    { path: 'specs/login.md', slug: null },
  ]);
});

test('clicking a bookmark in Folder browser opens that folder or file in the browser view above', async () => {
  const openedBookmarks: string[] = [];
  const tree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [
        {
          name: 'auth',
          path: 'specs/auth',
          kind: 'dir',
          children: [{ name: 'login.md', path: 'specs/auth/login.md', kind: 'file' }],
        },
      ],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
    bookmarks: {
      openBookmark: (bm, res) => {
        if (res.status === 'ok') {
          openedBookmarks.push(`${bm.kind}:${res.relPath}`);
          if (bm.kind === 'dir') browser.revealFolder(res.relPath);
        }
      },
      addBookmarkFromTree: () => {},
      createFolder: () => {},
      renameBookmark: () => {},
      removeBookmark: () => {},
      renameFolder: () => {},
      deleteFolder: () => {},
      moveBookmark: () => {},
      moveFolder: () => {},
    },
  });

  await browser.reload();
  browser.setFolderDrillDownMode?.(true);
  browser.setBookmarksData({
    workspaceRoot: '/ws',
    folders: [],
    bookmarks: [
      { id: 'bm-dir', absPath: '/ws/specs', kind: 'dir', label: 'specs', createdAt: 1 },
      { id: 'bm-file', absPath: '/ws/specs/auth/login.md', kind: 'file', label: 'login.md', createdAt: 2 },
    ],
  });
  browser.setBookmarksState({ open: true });

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const bmBody = root.querySelector('.sb-fb-bookmarks-body')!;

  // Click folder bookmark -> opens specs folder in the Folder browser view above.
  bmBody.fire('click', {
    target: bmBody.querySelector('[data-bookmark-id="bm-dir"] [data-bm-action="open-bookmark"]')!,
  });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs"]'));
  assert.ok(treeEl.querySelector('[data-toggle-dir="specs/auth"]'));

  // Click file bookmark -> navigates Folder browser view above to specs/auth and opens the file.
  bmBody.fire('click', {
    target: bmBody.querySelector('[data-bookmark-id="bm-file"] [data-bm-action="open-bookmark"]')!,
  });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs/auth"]'));
  assert.ok(treeEl.querySelector('[data-open-path="specs/auth/login.md"]'));
  assert.deepEqual(openedBookmarks, ['dir:specs', 'file:specs/auth/login.md']);
});

test('Changes tab allows collapsing and re-expanding folders without hiding them or changing All-tab expandedDirs', async () => {
  const savedDirs: string[][] = [];
  const changes: GitWorkingChange[] = [{ path: 'specs/changed.md', status: 'modified', staged: false }];

  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => sampleTree,
    open: () => {},
    saveExpandedDirs: (dirs) => savedDirs.push([...dirs]),
    getGitStatus: async () => changes,
  });

  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  root.querySelector('.sb-fb-changes-btn')!.fire('click');
  const specsRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!;
  assert.equal(specsRow.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="specs/changed.md"]'));

  // Click folder in Changes tab -> collapses without hiding the folder row or mutating expandedDirs.
  treeEl.fire('click', { target: specsRow });
  const collapsedRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!;
  assert.ok(collapsedRow);
  assert.equal(collapsedRow.getAttribute('aria-expanded'), 'false');
  assert.equal(treeEl.querySelector('[data-open-path="specs/changed.md"]'), null);
  assert.equal(savedDirs.length, 0);

  // Click again -> re-expands the folder and shows its changed file.
  treeEl.fire('click', { target: collapsedRow });
  assert.equal(treeEl.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')?.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="specs/changed.md"]'));
});

test('File Browser mode expands inline on single click and dives into folder on double click for chevron, icon, and name', async () => {
  const nestedTree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [{ name: 'a.md', path: 'specs/a.md', kind: 'file' }],
    },
    {
      name: 'guides',
      path: 'guides',
      kind: 'dir',
      children: [{ name: 'b.md', path: 'guides/b.md', kind: 'file' }],
    },
    {
      name: 'notes',
      path: 'notes',
      kind: 'dir',
      children: [{ name: 'c.md', path: 'notes/c.md', kind: 'file' }],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => nestedTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });

  await browser.reload();
  browser.setFolderDrillDownMode?.(true);

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;

  // Folder rows omit chevrons and rely on solid open/closed folder icons.
  assert.equal(treeEl.querySelector('[data-toggle-dir="specs"]')?.querySelector('.sb-tree-chevron'), null);

  // Single click on folder row -> expands inline without diving into the folder.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs"]')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="specs"]'), null);
  assert.equal(treeEl.querySelector('[data-toggle-dir="specs"]')?.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="specs/a.md"]'));

  // Single click on folder icon -> expands inline without diving into the folder.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="guides"]')!.querySelector('.sb-tree-folder-icon')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="guides"]'), null);
  assert.equal(treeEl.querySelector('[data-toggle-dir="guides"]')?.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="guides/b.md"]'));

  // Single click on folder name -> expands inline without diving into the folder.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="notes"]')!.querySelector('.sb-tree-item-label')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="notes"]'), null);
  assert.equal(treeEl.querySelector('[data-toggle-dir="notes"]')?.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="notes/c.md"]'));

  // Double click on folder name -> dives into notes.
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="notes"]')!.querySelector('.sb-tree-item-label')! });
  treeEl.fire('dblclick', { target: treeEl.querySelector('[data-toggle-dir="notes"]')!.querySelector('.sb-tree-item-label')! });
  assert.ok(treeEl.querySelector('[data-drill-nav="notes"]'));
  assert.ok(treeEl.querySelector('[data-open-path="notes/c.md"]'));

  // Go back to root, double click on folder icon -> dives into guides.
  treeEl.fire('click', { target: treeEl.querySelector('[data-drill-back]')! });
  assert.equal(treeEl.querySelector('[data-drill-nav="notes"]'), null);
  const guidesIcon = treeEl.querySelector('[data-toggle-dir="guides"]')!.querySelector('.sb-tree-folder-icon')!;
  treeEl.fire('click', { target: guidesIcon });
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="guides"]')!.querySelector('.sb-tree-folder-icon')! });
  treeEl.fire('dblclick', { target: treeEl.querySelector('[data-toggle-dir="guides"]')!.querySelector('.sb-tree-folder-icon')! });
  assert.ok(treeEl.querySelector('[data-drill-nav="guides"]'));
  assert.ok(treeEl.querySelector('[data-open-path="guides/b.md"]'));

  // Go back to root, double click on folder row -> dives into specs.
  treeEl.fire('click', { target: treeEl.querySelector('[data-drill-back]')! });
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs"]')! });
  treeEl.fire('click', { target: treeEl.querySelector('[data-toggle-dir="specs"]')! });
  treeEl.fire('dblclick', { target: treeEl.querySelector('[data-toggle-dir="specs"]')! });
  assert.ok(treeEl.querySelector('[data-drill-nav="specs"]'));
  assert.ok(treeEl.querySelector('[data-open-path="specs/a.md"]'));
});

test('expanding a folder below preserves scrollTop and compensates any vertical shift so the folder stays under the cursor', async () => {
  const tree: FileTreeNode[] = [
    { name: 'alpha', path: 'alpha', kind: 'dir', children: [{ name: 'a.md', path: 'alpha/a.md', kind: 'file' }] },
    { name: 'beta', path: 'beta', kind: 'dir', children: [{ name: 'b.md', path: 'beta/b.md', kind: 'file' }] },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();
  browser.setFolderDrillDownMode?.(true);

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  treeEl.scrollTop = 120;

  // Simulate a 18px downward shift after redraw; toggleFolderNode must compensate scrollTop by +18.
  let expandPhase = 0;
  const origInnerHtmlDesc = Object.getOwnPropertyDescriptor(DomStub.prototype, 'innerHTML')!;
  Object.defineProperty(treeEl, 'innerHTML', {
    get() {
      return origInnerHtmlDesc.get!.call(this);
    },
    set(v: string) {
      origInnerHtmlDesc.set!.call(this, v);
      // Simulate a browser resetting scrollTop on innerHTML replacement.
      treeEl.scrollTop = 0;
      expandPhase++;
      const beta = treeEl.querySelector('[data-toggle-dir="beta"]');
      if (beta) {
        beta.getBoundingClientRect = () => ({ top: 100 + (expandPhase > 0 ? 18 : 0), left: 0, bottom: 122, right: 200, width: 200, height: 22 });
      }
    },
    configurable: true,
  });

  const betaBefore = treeEl.querySelector('[data-toggle-dir="beta"]')!;
  betaBefore.getBoundingClientRect = () => ({ top: 100, left: 0, bottom: 122, right: 200, width: 200, height: 22 });
  treeEl.getBoundingClientRect = () => ({ top: 40, left: 0, bottom: 300, right: 240, width: 240, height: 260 });

  treeEl.fire('click', { target: betaBefore.querySelector('.sb-tree-item-label')! });
  // Preserved original scrollTop (120) + compensated 18px shift = 138.
  assert.equal(treeEl.scrollTop, 138);
  assert.ok(treeEl.querySelector('[data-dir-children="beta"]'));
  assert.equal(treeEl.querySelector('[data-drill-nav="beta"]'), null);
});

test('expanding and collapsing a child folder updates only that folder subtree without rebuilding sibling DOM', async () => {
  const tree: FileTreeNode[] = [
    {
      name: 'big',
      path: 'big',
      kind: 'dir',
      children: [
        {
          name: 'nested',
          path: 'big/nested',
          kind: 'dir',
          children: [{ name: 'leaf.md', path: 'big/nested/leaf.md', kind: 'file' }],
        },
        { name: 'sibling.md', path: 'big/sibling.md', kind: 'file' },
      ],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const attachAfter = (node: DomStub) => {
    Object.defineProperty(node, 'nextElementSibling', {
      get() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx >= 0 ? (this.parentElement.children[idx + 1] ?? null) : null;
      },
      configurable: true,
    });
    (node as unknown as { after: (el: DomStub) => void }).after = (el: DomStub) => {
      if (!node.parentElement) return;
      const idx = node.parentElement.children.indexOf(node);
      el.parentElement = node.parentElement;
      node.parentElement.children.splice(idx + 1, 0, el);
    };
  };

  const renderCountBefore = treeEl.innerHtmlSetCount;
  const bigRow = treeEl.querySelector('[data-toggle-dir="big"]')!;
  attachAfter(bigRow);

  // Expand parent folder incrementally without replacing treeEl.innerHTML.
  treeEl.fire('click', { target: bigRow });
  assert.equal(treeEl.innerHtmlSetCount, renderCountBefore);
  assert.equal(bigRow.getAttribute('aria-expanded'), 'true');
  const siblingEl = treeEl.querySelector('[data-open-path="big/sibling.md"]')!;
  const nestedRow = treeEl.querySelector('[data-toggle-dir="big/nested"]')!;
  assert.ok(siblingEl);
  assert.ok(nestedRow);

  // Expand child folder incrementally; sibling node identity is preserved and treeEl.innerHTML is untouched.
  attachAfter(nestedRow);
  treeEl.fire('click', { target: nestedRow });
  assert.equal(treeEl.innerHtmlSetCount, renderCountBefore);
  assert.equal(nestedRow.getAttribute('aria-expanded'), 'true');
  assert.ok(treeEl.querySelector('[data-open-path="big/nested/leaf.md"]'));
  assert.equal(treeEl.querySelector('[data-open-path="big/sibling.md"]'), siblingEl);

  // Collapse child folder incrementally (advance clock past DIR_DBLCLICK_MS so it is a single click, not drill-down);
  // leaf disappears while sibling and treeEl.innerHTML stay intact.
  const realDateNow = Date.now;
  let now = realDateNow();
  Date.now = () => now;
  try {
    now += 500;
    treeEl.fire('click', { target: nestedRow });
  } finally {
    Date.now = realDateNow;
  }
  assert.equal(treeEl.innerHtmlSetCount, renderCountBefore);
  assert.equal(nestedRow.getAttribute('aria-expanded'), 'false');
  assert.equal(treeEl.querySelector('[data-open-path="big/nested/leaf.md"]'), null);
  assert.equal(treeEl.querySelector('[data-open-path="big/sibling.md"]'), siblingEl);
});

test('Folder browser collapses deep middle breadcrumb segments into an ellipsis popover and shows current folder on its own line', async () => {
  const deepTree: FileTreeNode[] = [
    {
      name: 'app-source',
      path: 'app-source',
      kind: 'dir',
      children: [
        {
          name: '.workspace',
          path: 'app-source/.workspace',
          kind: 'dir',
          children: [
            {
              name: 'demo-shop-project-base',
              path: 'app-source/.workspace/demo-shop-project-base',
              kind: 'dir',
              children: [
                {
                  name: 'specs',
                  path: 'app-source/.workspace/demo-shop-project-base/specs',
                  kind: 'dir',
                  children: [
                    {
                      name: 'user-stories',
                      path: 'app-source/.workspace/demo-shop-project-base/specs/user-stories',
                      kind: 'dir',
                      children: [
                        {
                          name: 'published',
                          path: 'app-source/.workspace/demo-shop-project-base/specs/user-stories/published',
                          kind: 'dir',
                          children: [
                            {
                              name: '100001-search-complete',
                              path: 'app-source/.workspace/demo-shop-project-base/specs/user-stories/published/100001-search-complete',
                              kind: 'dir',
                              children: [
                                {
                                  name: '100001-progress.md',
                                  path: 'app-source/.workspace/demo-shop-project-base/specs/user-stories/published/100001-search-complete/100001-progress.md',
                                  kind: 'file',
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => deepTree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await browser.reload();
  const treeEl = (browser.el as unknown as DomStub).querySelector('.sb-tree')!;
  browser.revealFolder('app-source/.workspace/demo-shop-project-base/specs/user-stories/published/100001-search-complete');

  // Deep path is one breadcrumb: Back, Home and the path, with the open folder last.
  const barEl = treeEl.querySelector('.sb-fb-drill-bar.is-nested');
  assert.ok(barEl);
  const gridEl = barEl!.querySelector('.sb-fb-drill-grid');
  assert.ok(gridEl);
  assert.ok(gridEl!.querySelector('.sb-fb-drill-home[data-drill-nav=""]'));
  assert.ok(gridEl!.querySelector('.sb-fb-drill-back[data-drill-back="1"]'));
  const pathEl = gridEl!.querySelector('.sb-fb-drill-path');
  assert.ok(pathEl);
  assert.ok(pathEl!.querySelector('.sb-fb-drill-root[data-drill-nav="app-source"]'));
  assert.ok(pathEl!.querySelector('.sb-fb-drill-crumb.is-current'));
  assert.equal(treeEl.querySelector('[data-drill-ellipsis="1"]'), null);
  assert.equal(treeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, '100001-search-complete');
  const midCrumb = treeEl.querySelector('.sb-fb-drill-crumb[data-drill-nav="app-source/.workspace"]')!;
  treeEl.fire('click', { target: midCrumb });
  assert.equal(treeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, '.workspace');
  // Navigating to root collapses to the compact single-row bar. Home stays, as the current place.
  const homeBtn = treeEl.querySelector('.sb-fb-drill-home[data-drill-nav=""]')!;
  treeEl.fire('click', { target: homeBtn });
  assert.ok(treeEl.querySelector('.sb-fb-drill-bar.is-single-row'));
  assert.ok(treeEl.querySelector('.sb-fb-drill-back'));
  assert.ok(treeEl.querySelector('.sb-fb-drill-home')!.classList.contains('is-current'));
});

test('Home names the workspace, not its first folder, when several folders are open', async () => {
  const folder = (name: string) => ({
    name,
    path: name,
    kind: 'dir' as const,
    workspaceRoot: true,
    children: [{ name: 'a.md', path: `${name}/a.md`, kind: 'file' as const }],
  });
  const homeOf = async (nodes: ReturnType<typeof folder>[]) => {
    const browser = createFileBrowser(makeDoc(), {
      listTree: async () => nodes,
      open: () => {},
      saveExpandedDirs: () => {},
      getWorkspaceRoot: () => '/ws/first',
    });
    await browser.reload();
    const treeEl = (browser.el as unknown as DomStub).querySelector('.sb-tree')!;
    return { browser, home: () => treeEl.querySelector('.sb-fb-drill-home')!, label: () => treeEl.querySelector('.sb-fb-drill-home-label')!.textContent };
  };
  const many = await homeOf([folder('first'), folder('second')]);
  assert.equal(many.label(), 'Workspace');
  many.browser.revealFolder('first');
  assert.equal(many.label(), 'Workspace');
  assert.equal(many.home().getAttribute('title'), 'Go to Workspace (all folders)');

  const one = await homeOf([{ ...folder('docs'), workspaceRoot: false }]);
  assert.equal(one.label(), 'first');
});

test('split sidebar opens a second independent folder pane via middle-click, context menu, and closes cleanly', async () => {
  const opened: string[] = [];
  const splitTree = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir' as const,
      children: [
        {
          name: 'guides',
          path: 'docs/guides',
          kind: 'dir' as const,
          children: [{ name: 'intro.md', path: 'docs/guides/intro.md', kind: 'file' as const }],
        },
        { name: 'readme.md', path: 'docs/readme.md', kind: 'file' as const },
      ],
    },
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir' as const,
      children: [{ name: 'api.md', path: 'specs/api.md', kind: 'file' as const }],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => splitTree,
    open: (p) => opened.push(p),
    saveExpandedDirs: () => {},
    fileOp: async () => ({ ok: true, paths: [] }),
  });
  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const splitPaneEl = root.querySelector('.sb-fb-split-pane')!;
  const splitTreeEl = root.querySelector('.sb-fb-split-tree')!;

  assert.equal(splitPaneEl.hidden, true);
  assert.equal(root.classList.contains('is-split'), false);

  // Middle-click folder opens it in the split pane.
  const docsRow = treeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs"]')!;
  let mousedownPrevented = false;
  treeEl.fire('mousedown', {
    button: 1,
    target: docsRow,
    preventDefault: () => { mousedownPrevented = true; },
  });
  assert.equal(mousedownPrevented, true);
  treeEl.fire('auxclick', { button: 1, target: docsRow });

  assert.equal(splitPaneEl.hidden, false);
  assert.equal(root.classList.contains('is-split'), true);
  assert.ok(treeEl.querySelector('.sb-fb-drill-bar[aria-label="Folder path"]'));
  assert.ok(splitTreeEl.querySelector('.sb-fb-drill-bar[aria-label="Split folder path"]'));
  assert.equal(splitTreeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'docs');
  assert.ok(splitTreeEl.querySelector('[data-open-path="docs/readme.md"]'));

  // Single-click expands folder inline in the split pane; double-click dives in independently.
  const guidesRow = splitTreeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs/guides"]')!;
  splitTreeEl.fire('click', { target: guidesRow });
  assert.equal(splitTreeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'docs');
  assert.ok(splitTreeEl.querySelector('[data-open-path="docs/guides/intro.md"]'));
  const guidesRowAfterExpand = splitTreeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs/guides"]')!;
  splitTreeEl.fire('click', { target: guidesRowAfterExpand });
  splitTreeEl.fire('dblclick', { target: splitTreeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs/guides"]')! });
  assert.equal(splitTreeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'guides');
  assert.equal(treeEl.querySelector('.sb-fb-drill-crumb.is-current')?.querySelector('.sb-fb-drill-home-label')?.textContent ?? '', 'Workspace');

  // Clicking a file in the split pane opens it in the editor.
  const introRow = splitTreeEl.querySelector('[data-open-path="docs/guides/intro.md"]')!;
  splitTreeEl.fire('click', { target: introRow });
  assert.deepEqual(opened, ['docs/guides/intro.md']);

  // Back button in split pane navigates back to docs.
  const backBtn = splitTreeEl.querySelector('[data-drill-back="1"]')!;
  splitTreeEl.fire('click', { target: backBtn });
  assert.equal(splitTreeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'docs');

  // Right-click menu action switches the split pane to another folder.
  browser.runMenuAction('splitFolder', 'specs');
  assert.equal(splitTreeEl.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'specs');
  assert.ok(splitTreeEl.querySelector('[data-open-path="specs/api.md"]'));

  // Clicking empty header space collapses and expands the split pane without an extra button.
  const splitBar = splitTreeEl.querySelector('.sb-fb-drill-bar')!;
  assert.equal(splitBar.getAttribute('aria-expanded'), 'true');
  splitTreeEl.fire('click', { target: splitBar });
  assert.equal(splitPaneEl.classList.contains('is-collapsed'), true);
  assert.equal(splitBar.getAttribute('aria-expanded'), 'false');
  splitTreeEl.fire('dblclick', { target: splitBar });
  assert.equal(splitPaneEl.classList.contains('is-collapsed'), false);
  assert.equal(splitBar.getAttribute('aria-expanded'), 'true');

  // Close button hides the split pane and clears its contents.
  const closeBtn = splitTreeEl.querySelector('[data-split-close="1"]')!;
  splitTreeEl.fire('click', { target: closeBtn });
  assert.equal(splitPaneEl.hidden, true);
  assert.equal(root.classList.contains('is-split'), false);
  assert.equal(splitTreeEl.innerHTML, '');
});

test('split sidebar supports dragging and dropping files and folders between both panes', async () => {
  const ops: unknown[] = [];
  const treeData = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir' as const,
      children: [{ name: 'readme.md', path: 'docs/readme.md', kind: 'file' as const }],
    },
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir' as const,
      children: [
        {
          name: 'flows',
          path: 'specs/flows',
          kind: 'dir' as const,
          children: [{ name: 'login.md', path: 'specs/flows/login.md', kind: 'file' as const }],
        },
      ],
    },
  ];
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => treeData,
    open: () => {},
    saveExpandedDirs: () => {},
    fileOp: async (op) => {
      ops.push(op);
      return { ok: true, paths: [] };
    },
  });
  await browser.reload();
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const splitTreeEl = root.querySelector('.sb-fb-split-tree')!;

  browser.runMenuAction('splitFolder', 'docs');
  browser.revealFolder('specs');

  const makeDt = () => {
    const store = new Map<string, string>();
    return {
      types: [] as string[],
      dropEffect: '',
      effectAllowed: '',
      setData(k: string, v: string) {
        store.set(k, v);
        if (!this.types.includes(k)) this.types.push(k);
      },
      getData(k: string) {
        return store.get(k) ?? '';
      },
    };
  };

  // Drag file from split pane (docs/readme.md) onto empty space of top pane (specs).
  const dtFile = makeDt();
  const readmeRow = splitTreeEl.querySelector('[data-open-path="docs/readme.md"]')!;
  splitTreeEl.fire('dragstart', { target: readmeRow, dataTransfer: dtFile });
  treeEl.fire('dragover', { target: treeEl, dataTransfer: dtFile, altKey: false });
  treeEl.fire('drop', { target: treeEl, dataTransfer: dtFile, altKey: false });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ops[0], { op: 'move', paths: ['docs/readme.md'], targetDir: 'specs' });

  // Drag folder from top pane (specs/flows) onto empty space of split pane (docs).
  const dtDir = makeDt();
  const flowsRow = treeEl.querySelector('[data-toggle-dir="specs/flows"]')!;
  treeEl.fire('dragstart', { target: flowsRow, dataTransfer: dtDir });
  splitTreeEl.fire('dragover', { target: splitTreeEl, dataTransfer: dtDir, altKey: false });
  splitTreeEl.fire('drop', { target: splitTreeEl, dataTransfer: dtDir, altKey: false });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ops[1], { op: 'move', paths: ['specs/flows'], targetDir: 'docs' });
});

test('file browser saves and restores main folder and split pane state across reloads', async () => {
  const tree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [{ name: 'login.md', path: 'specs/login.md', kind: 'file' }],
    },
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir',
      children: [{ name: 'guide.md', path: 'docs/guide.md', kind: 'file' }],
    },
  ];

  const saved: Array<{
    browseDir: string;
    splitBrowseDir: string | null;
    splitRatio: number;
    splitCollapsed: boolean;
  }> = [];

  const first = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
    saveBrowseState: (s) => saved.push({ ...s }),
  });
  await first.reload();
  const root1 = first.el as unknown as DomStub;
  const tree1 = root1.querySelector('.sb-tree')!;

  // Navigate main pane into specs.
  const specsRow = tree1.querySelector('.sb-tree-dir[data-toggle-dir="specs"]')!;
  tree1.fire('click', { target: specsRow });
  tree1.fire('click', { target: specsRow });
  tree1.fire('dblclick', { target: specsRow });
  assert.equal(saved.at(-1)?.browseDir, 'specs');
  assert.equal(saved.at(-1)?.splitBrowseDir, null);

  // Return to root and open split pane on docs via middle-click.
  first.setBrowseState?.({ browseDir: '' });
  await first.reload();
  tree1.fire('auxclick', { button: 1, target: tree1.querySelector('.sb-tree-dir[data-toggle-dir="docs"]')! });
  assert.equal(saved.at(-1)?.splitBrowseDir, 'docs');
  assert.equal(saved.at(-1)?.splitCollapsed, false);

  // Closing split pane persists splitBrowseDir: null.
  const splitTree1 = root1.querySelector('.sb-fb-split-tree')!;
  splitTree1.fire('click', { target: splitTree1.querySelector('[data-split-close]')! });
  assert.equal(saved.at(-1)?.splitBrowseDir, null);

  // Restore saved state BEFORE reload (simulates reopening VS Code / restarting extension).
  const second = createFileBrowser(makeDoc(), {
    listTree: async () => tree,
    open: () => {},
    saveExpandedDirs: () => {},
  });
  second.setBrowseState?.({
    browseDir: 'specs',
    splitBrowseDir: 'docs',
    splitRatio: 0.35,
    splitCollapsed: true,
  });
  await second.reload();
  const root2 = second.el as unknown as DomStub;
  const tree2 = root2.querySelector('.sb-tree')!;
  const splitPane2 = root2.querySelector('.sb-fb-split-pane')!;
  const splitTree2 = root2.querySelector('.sb-fb-split-tree')!;
  assert.equal(splitPane2.hidden, false);
  assert.equal(splitPane2.classList.contains('is-collapsed'), true);
  assert.equal(tree2.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'specs');
  assert.equal(splitTree2.querySelector('.sb-fb-drill-crumb.is-current')?.textContent, 'docs');

  // Deleted remembered folder falls back cleanly to root ('').
  second.setBrowseState?.({ browseDir: 'deleted-folder', splitBrowseDir: 'also-deleted' });
  await second.reload();
  assert.equal(tree2.querySelector('.sb-fb-drill-crumb.is-current')?.querySelector('.sb-fb-drill-home-label')?.textContent, 'Workspace');
  assert.equal(splitTree2.querySelector('.sb-fb-drill-crumb.is-current')?.querySelector('.sb-fb-drill-home-label')?.textContent, 'Workspace');
});



async function openSplit(extra: Record<string, unknown> = {}) {
  const tree: FileTreeNode[] = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir',
      children: [
        {
          name: 'guides',
          path: 'docs/guides',
          kind: 'dir',
          children: [{ name: 'intro.md', path: 'docs/guides/intro.md', kind: 'file' }],
        },
        { name: 'a.md', path: 'docs/a.md', kind: 'file' },
        { name: 'b.md', path: 'docs/b.md', kind: 'file' },
      ],
    },
  ];
  const doc = makeDoc() as unknown as { activeElement: DomStub | null };
  const opened: string[] = [];
  const browser = createFileBrowser(doc as unknown as Document, {
    listTree: async () => tree,
    open: (p) => opened.push(p),
    saveExpandedDirs: () => {},
    fileOp: async () => ({ paths: [] }),
    ...extra,
  });
  await browser.reload();
  await new Promise((r) => setTimeout(r, 0));
  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const splitTreeEl = root.querySelector('.sb-fb-split-tree')!;
  browser.runMenuAction('splitFolder', 'docs');
  const inSplit = (sel: string) => splitTreeEl.querySelector(sel)!;
  return { browser, doc, root, treeEl, splitTreeEl, inSplit, opened };
}

test('split pane note button adds a note instead of opening the file', async () => {
  const notes: string[] = [];
  const h = await openSplit({ onAddFileNote: (p: string) => notes.push(p) });
  h.browser.setReviewState?.({ active: true, counts: new Map() });
  h.splitTreeEl.fire('click', { target: h.inSplit('[data-add-file-note="docs/a.md"]') });
  assert.deepEqual(notes, ['docs/a.md']);
  assert.deepEqual(h.opened, []);
});

test('split pane discard button in Changes mode does not open or toggle the row', async () => {
  const asked: string[] = [];
  const h = await openSplit({
    getGitStatus: async () => [{ path: 'docs/a.md', status: 'modified', staged: false }],
    discardChanges: async (p?: string) => {
      asked.push(p ?? '');
      return { ok: true };
    },
  });
  h.root.querySelector('.sb-fb-changes-btn')!.fire('click');
  await new Promise((r) => setTimeout(r, 0));
  // The split pane stays a plain folder view: folders are closed until opened here.
  const guides = h.inSplit('.sb-tree-dir[data-toggle-dir="docs/guides"]');
  assert.equal(guides.getAttribute('aria-expanded'), 'false');
  h.splitTreeEl.fire('click', { target: guides });
  assert.ok(h.splitTreeEl.querySelector('[data-open-path="docs/guides/intro.md"]'));

  h.splitTreeEl.fire('click', { target: h.inSplit('[data-discard-path="docs/a.md"]') });
  assert.deepEqual(h.opened, []);
});

test('opening a folder in one pane updates the other pane', async () => {
  const h = await openSplit();
  h.treeEl.fire('click', { target: h.treeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs"]')! });
  h.splitTreeEl.fire('click', { target: h.inSplit('.sb-tree-dir[data-toggle-dir="docs/guides"]') });
  assert.ok(h.splitTreeEl.querySelector('[data-open-path="docs/guides/intro.md"]'));
  assert.ok(h.treeEl.querySelector('[data-open-path="docs/guides/intro.md"]'));
  // Depth in the main tree stays tree-relative after the split pane redraws.
  const mainGuides = h.treeEl.querySelector('.sb-tree-dir[data-toggle-dir="docs/guides"]')!;
  assert.match(mainGuides.getAttribute('style')!, /--sb-depth:1/);

  h.treeEl.fire('click', { target: mainGuides });
  assert.equal(
    h.inSplit('.sb-tree-dir[data-toggle-dir="docs/guides"]').getAttribute('aria-expanded'),
    'false'
  );
});

test('split pane supports Ctrl-click and folder selection, and keeps keyboard focus across a redraw', async () => {
  const h = await openSplit();
  const row = (path: string) => h.inSplit(`[data-open-path="${path}"]`);
  const selected = () =>
    h.splitTreeEl.querySelectorAll('.sb-tree-item').filter((n) => n.classList.contains('is-selected')).map((n) => n.dataset.openPath ?? n.dataset.toggleDir);
  h.splitTreeEl.fire('click', { target: row('docs/a.md') });
  h.splitTreeEl.fire('click', { target: row('docs/b.md'), ctrlKey: true });
  assert.deepEqual(selected(), ['docs/a.md', 'docs/b.md']);
  h.splitTreeEl.fire('click', { target: h.inSplit('.sb-tree-dir[data-toggle-dir="docs/guides"]') });
  assert.deepEqual(selected(), ['docs/guides']);

  h.splitTreeEl.fire('keyup', { key: 'Tab', target: row('docs/b.md') });
  assert.deepEqual(selected(), ['docs/b.md']);

  h.doc.activeElement = row('docs/b.md');
  const focused: DomStub[] = [];
  const original = DomStub.prototype.focus;
  DomStub.prototype.focus = function (this: DomStub) {
    focused.push(this);
  };
  try {
    // Any redraw of the split pane: focus returns to the same row.
    h.browser.runMenuAction('splitFolder', 'docs');
  } finally {
    DomStub.prototype.focus = original;
  }
  assert.equal(focused.at(-1), row('docs/b.md'));
});

interface SpecsOptions {
  state?: Record<string, unknown>;
  listDir?: (dir: string) => Promise<FileTreeNode[]>;
  read?: (paths: string[]) => Promise<{ path: string; text: string }[]>;
  bookmarks?: boolean;
  nativeContextMenu?: boolean;
}

/** `state` is what was saved. Like the app, the host keeps each patch and hands it back. */
function specsBrowser(tree: FileTreeNode[] | (() => FileTreeNode[]), texts: Record<string, string>, opts: SpecsOptions = {}) {
  const calls: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const bookmarked: unknown[] = [];
  let state: Record<string, unknown> = { ...opts.state };
  const browser = createFileBrowser(makeDoc(), {
    listTree: async () => (typeof tree === 'function' ? tree() : tree),
    listDir: opts.listDir,
    nativeContextMenu: opts.nativeContextMenu,
    open: (path, heading, options) => calls.push(`open ${path}${heading ? `#${heading}` : ''}${options?.inBoardTab ? ' in board tab' : ''}`),
    saveExpandedDirs: () => {},
    fileOp: async () => ({ paths: [] }),
    showNotice: (message) => calls.push(`notice ${message}`),
    bookmarks: opts.bookmarks
      ? ({ addBookmarkFromTree: (...args: unknown[]) => bookmarked.push(args), openBookmark: () => {}, saveState: () => {} } as never)
      : undefined,
    specs: {
      source: createSpecSource(opts.read ?? (async (paths) => paths.map((path) => ({ path, text: texts[path] ?? '' })))),
      openBoard: (scope) => calls.push(`board ${scope}`),
      save: (patch) => {
        saved.push({ ...patch });
        state = { ...state, ...patch };
      },
    },
  });
  browser.setSpecState!(state);
  const root = browser.el as unknown as DomStub;
  const section = root.querySelector('.sb-fb-specs')!;
  const specTree = root.querySelector('.sb-fb-spec-tree')!;
  const click = (target: DomStub) => specTree.fire('click', { target });
  const row = (key: string) => specTree.querySelector(`[data-spec-key="${key}"]`);
  return { browser, root, section, specTree, click, row, calls, saved, bookmarked, state: () => state };
}

/** Several turns, not one fixed wait: on a slow computer the search for specs pauses between its steps. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 4));
};

const specFiles: FileTreeNode[] = [
  { kind: 'dir', name: 'cart', path: 'cart', children: [
    { kind: 'file', name: 'a.epic.md', path: 'cart/a.epic.md' },
    { kind: 'file', name: 's.us.md', path: 'cart/s.us.md' },
  ] },
  { kind: 'dir', name: 'pay', path: 'pay', children: [{ kind: 'file', name: 'b.epic.md', path: 'pay/b.epic.md' }] },
];
const specTexts = {
  'cart/a.epic.md': '---\nid: EP-1\n---\n# Booking\n',
  'cart/s.us.md': '---\nid: US-1\nepic-id: EP-1\n---\n# Pick a date\n',
  'pay/b.epic.md': '---\nid: EP-2\n---\n# Pay\n',
};

test('specs show while files change all the time, also a spec that changes during its read', async () => {
  const reads: (() => void)[] = [];
  const h = specsBrowser(specFiles, specTexts, {
    read: (paths) =>
      new Promise((resolve) => {
        reads.push(() => resolve(paths.map((path) => ({ path, text: specTexts[path as keyof typeof specTexts] }))));
      }),
  });
  await h.browser.reload();
  await settle();
  // The epic changes and a new search starts before the first read ends.
  h.browser.noteRewrittenFiles!(['cart/a.epic.md']);
  await h.browser.reload();
  reads[0]();
  await settle();
  assert.match(h.specTree.innerHTML, /Booking/);
  assert.match(h.specTree.innerHTML, /Pay/);
  assert.equal(reads.length, 2, 'the changed epic is read again');
  reads[1]();
});

test('a workspace without specs shows the section, open and content-high, with Set up', async () => {
  const h = specsBrowser(sampleTree, {}, { state: { sidebarMode: 'specs' } });
  await h.browser.reload();
  await settle();
  assert.equal(h.section.hidden, false);
  assert.equal(h.section.classes.has('is-collapsed'), false);
  const status = h.section.querySelector('.sb-fb-specs-status')!;
  assert.match(status.innerHTML, /No specs found.*Set up specs…/);
  for (const part of ['.sb-fb-specs-bar', '.sb-fb-specs-list', '.sb-fb-specs-full']) {
    assert.equal(h.section.querySelector(part)!.hidden, true, part);
  }
  assert.ok(!h.section.style.height, 'only as high as its content');
  assert.deepEqual(h.saved, [], 'no fold state is saved by itself');
  assert.equal(h.root.querySelector('.sb-fb-mode'), null);

  // It does not block the split view.
  h.browser.runMenuAction('splitFolder', sampleTree.find((node) => node.kind === 'dir')!.path);
  assert.equal(h.root.querySelector('.sb-fb-split-pane')!.hidden, false);
});

test('without Markdown files there is no Set up button', async () => {
  const h = specsBrowser([{ kind: 'file', name: 'a.png', path: 'a.png' }], {});
  await h.browser.reload();
  await settle();
  const status = h.section.querySelector('.sb-fb-specs-status')!;
  assert.match(status.innerHTML, /No specs found/);
  assert.doesNotMatch(status.innerHTML, /Set up/);
});

test('the section is open below the files; a row opens a board, the arrow a branch, a story its file', async () => {
  for (const sidebarMode of ['files', 'specs']) {
    const h = specsBrowser(specFiles, specTexts, { state: { sidebarMode } });
    await h.browser.reload();
    await settle();
    assert.equal(h.section.hidden, false);
    assert.equal(h.section.classes.has('is-collapsed'), false);
    assert.ok(h.root.querySelector('.sb-tree')!.querySelector('[data-toggle-dir="cart"]'), 'the files stay');
  }
  const h = specsBrowser(specFiles, specTexts);
  await h.browser.reload();
  await settle();
  const epic = () => h.row('cart/a.epic.md')!;
  assert.equal(h.row('cart/s.us.md'), null, 'branches start closed');
  h.click(epic());
  assert.equal(h.row('cart/s.us.md'), null, 'the row does not open the branch');
  h.click(epic().querySelector('.sb-tree-type-icon')!);
  assert.ok(h.row('cart/s.us.md'), 'the icon opens the branch');
  h.click(epic());
  h.click(epic().querySelector('.sb-tree-chevron')!);
  h.click(epic().querySelector('.sb-tree-chevron')!);
  h.click(h.row('cart/s.us.md')!);
  assert.deepEqual(h.calls, ['board cart/a.epic.md', 'board cart/a.epic.md', 'open cart/s.us.md in board tab']);

  h.browser.setActivePath('cart/s.us.md');
  assert.ok(h.row('cart/s.us.md')!.classes.has('active'));
  h.browser.setBoardScope!('cart/a.epic.md');
  assert.ok(epic().classes.has('active'), 'the item chosen on the board is marked');

  // Keyboard: Left closes, Right opens, Enter opens the board.
  h.specTree.fire('keydown', { key: 'ArrowLeft', target: epic() });
  assert.equal(epic().getAttribute('aria-expanded'), 'false');
  h.specTree.fire('keydown', { key: 'ArrowRight', target: epic() });
  assert.equal(epic().getAttribute('aria-expanded'), 'true');
  h.specTree.fire('keydown', { key: 'Enter', target: epic() });
  assert.equal(h.calls.at(-1), 'board cart/a.epic.md');
});

test('a story inside a file opens at its heading, in the tab of the board', async () => {
  const h = specsBrowser([{ kind: 'file', name: 'backlog.md', path: 'backlog.md' }], {
    'backlog.md': '# Backlog\n## Epic 1: Rooms\n### Story 1.1: Pick a date\n### Story 1.2: See free rooms\n',
  });
  await h.browser.reload();
  await settle();
  h.click(h.row('backlog.md#epic-1-rooms')!.querySelector('.sb-tree-chevron')!);
  const story = h.specTree.querySelectorAll('[data-spec-story]').at(-1)!;
  h.click(story);
  const { specHeading } = story.dataset as Record<string, string>;
  assert.match(specHeading, /see-free-rooms/);
  assert.deepEqual(h.calls, [`open backlog.md#${specHeading} in board tab`]);
});

test('the section folds and keeps its saved fold and height', async () => {
  const h = specsBrowser(specFiles, specTexts, { state: { specsOpen: false, specsHeight: 200 } });
  await h.browser.reload();
  await settle();
  assert.equal(h.section.hidden, false);
  assert.ok(h.section.classes.has('is-collapsed'));
  assert.equal(h.section.querySelector('.sb-fb-specs-list')!.hidden, true);
  const toggle = h.section.querySelector('.sb-fb-specs-toggle')!;
  toggle.fire('click');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(h.state().specsOpen, true);
  const half = h.section.style.height;
  assert.notEqual(half, '200px', 'opens at half of the room, not at the saved height');
  assert.equal(`${h.state().specsHeight}px`, half);

  // The empty part of the title row folds and opens it too, but a button in the row does not.
  const head = h.section.querySelector('.sb-fb-specs-head')!;
  head.fire('click', { target: head });
  assert.equal(h.state().specsOpen, false);
  head.fire('click', { target: toggle });
  assert.equal(h.state().specsOpen, false);
  head.fire('click', { target: head });
  assert.equal(h.state().specsOpen, true);

  const bar = h.section.querySelector('.sb-fb-specs-bar')!;
  bar.fire('keydown', { key: 'ArrowUp' });
  assert.equal(typeof h.state().specsHeight, 'number');
  assert.notEqual(h.section.style.height, '');

  const bad = specsBrowser(specFiles, specTexts, { state: { specsOpen: 'no', specsHeight: 'tall' } });
  await bad.browser.reload();
  await settle();
  assert.equal(bad.section.classes.has('is-collapsed'), false, 'a value of the wrong type is ignored');
});

test('split view is not there while the section is open and returns when it folds', async () => {
  const h = specsBrowser(specFiles, specTexts, { state: { specsOpen: false } });
  await h.browser.reload();
  await settle();
  const split = h.root.querySelector('.sb-fb-split-pane')!;
  h.browser.runMenuAction('splitFolder', 'cart');
  assert.equal(split.hidden, false);
  const toggle = h.section.querySelector('.sb-fb-specs-toggle')!;
  toggle.fire('click');
  assert.equal(split.hidden, true);
  toggle.fire('click');
  assert.equal(split.hidden, false, 'the split keeps its folder');
  assert.ok(split.querySelector('[data-open-path="cart/s.us.md"]'));
});

test('a picked folder narrows the section; one click shows all specs; bookmark uses the folder', async () => {
  const h = specsBrowser(specFiles, specTexts, { bookmarks: true });
  await h.browser.reload();
  await settle();
  h.browser.openAsSpecs!('pay');
  await settle();
  const folder = h.section.querySelector('.sb-fb-specs-folder')!;
  const all = h.section.querySelector('.sb-fb-specs-all')!;
  assert.equal(folder.textContent, 'pay');
  assert.ok(h.row('pay/b.epic.md'));
  assert.equal(h.row('cart/a.epic.md'), null);
  assert.deepEqual((h.state().specFolders as { roots: string[] }).roots, ['pay']);

  h.section.querySelector('.sb-fb-specs-more')!.fire('click');
  const menu = h.section.querySelector('.sb-fb-specs-menu')!;
  const bookmark = menu.querySelector('[data-specs-action="bookmark"]')!;
  menu.fire('click', { target: bookmark });
  assert.deepEqual(h.bookmarked, [['pay', 'dir', true]]);

  all.fire('click');
  await settle();
  assert.equal(all.hidden, true);
  assert.ok(h.row('cart/a.epic.md'));
});

test('a saved folder comes back after a restart, and a missing one is removed', async () => {
  const h = specsBrowser(specFiles, specTexts, { state: { specFolders: { roots: ['cart'] } } });
  await h.browser.reload();
  await settle();
  assert.equal(h.section.querySelector('.sb-fb-specs-folder')!.textContent, 'cart');
  assert.equal(h.row('pay/b.epic.md'), null);

  const gone = specsBrowser(specFiles, specTexts, { state: { specFolders: { roots: ['old'] } } });
  await gone.browser.reload();
  await settle();
  assert.deepEqual(gone.state().specFolders, { roots: [] });
  assert.ok(gone.row('pay/b.epic.md'));
});

test('the first spec shows in the section, which stays folded if the user folded it', async () => {
  for (const specsOpen of [undefined, false]) {
    const texts: Record<string, string> = { 'b.epic.md': '---\nid: EP-9\n---\n# New\n' };
    const files: FileTreeNode[] = [{ kind: 'file', name: 'a.md', path: 'a.md' }];
    const h = specsBrowser(() => [...files], texts, { state: { specsOpen } });
    await h.browser.reload();
    await settle();
    files.push({ kind: 'file', name: 'b.epic.md', path: 'b.epic.md' });
    await h.browser.reload();
    await settle();
    assert.equal(h.section.classes.has('is-collapsed'), specsOpen === false);
    assert.equal(h.section.querySelector('.sb-fb-specs-list')!.hidden, specsOpen === false);
    assert.equal(h.section.querySelector('.sb-fb-specs-status')!.hidden, true);
    assert.deepEqual(h.saved, []);
  }
});

test('a split that is open hides when the first specs appear', async () => {
  const files: FileTreeNode[] = [{ kind: 'dir', name: 'd', path: 'd', children: [{ kind: 'file', name: 'a.md', path: 'd/a.md' }] }];
  const h = specsBrowser(() => [...files], { 'b.epic.md': '---\nid: EP-9\n---\n' });
  await h.browser.reload();
  await settle();
  const split = h.root.querySelector('.sb-fb-split-pane')!;
  h.browser.runMenuAction('splitFolder', 'd');
  assert.equal(split.hidden, false);
  files.push({ kind: 'file', name: 'b.epic.md', path: 'b.epic.md' });
  await h.browser.reload();
  await settle();
  assert.equal(split.hidden, true);
});

test('loading: a spinner from the start; a failure offers Try again', async () => {
  let fail = true;
  let release = () => {};
  const read = async (paths: string[]) => {
    await new Promise<void>((resolve) => (release = resolve));
    if (fail) throw new Error('no');
    return paths.map((path) => ({ path, text: specTexts[path as keyof typeof specTexts] }));
  };
  const h = specsBrowser(specFiles, {}, { read });
  const status = h.section.querySelector('.sb-fb-specs-status')!;
  assert.equal(h.section.hidden, false);
  assert.match(status.innerHTML, /Looking for specs/);
  await h.browser.reload();
  assert.equal(status.getAttribute('role'), 'status');
  await settle();
  release();
  await settle();
  assert.match(status.innerHTML, /Try again/);
  assert.doesNotMatch(status.innerHTML, /sb-search-spinner/);
  fail = false;
  status.fire('click', { target: status.querySelector('[data-specs-retry]')! });
  await settle();
  release();
  await settle();
  assert.equal(status.hidden, true);
  assert.ok(h.row('cart/a.epic.md'));
});

test('the folder menu offers a set-up for folders with Markdown files only', async () => {
  const tree: FileTreeNode[] = [
    { kind: 'dir', name: 'notes', path: 'notes', children: [{ kind: 'file', name: 'n.md', path: 'notes/n.md' }] },
    { kind: 'dir', name: 'img', path: 'img', children: [{ kind: 'file', name: 'a.png', path: 'img/a.png' }] },
  ];
  const h = specsBrowser(tree, { 'notes/n.md': '# Note' }, { nativeContextMenu: true });
  await h.browser.reload();
  await settle();
  const filesTree = h.root.querySelector('.sb-tree')!;
  for (const [dir, state] of [['notes', 'setup'], ['img', '']]) {
    const row = filesTree.querySelector(`[data-toggle-dir="${dir}"]`)!;
    filesTree.fire('mousedown', { button: 2, target: row });
    assert.equal(JSON.parse((row.dataset as Record<string, string>).vscodeContext).specsMenu, state, dir);
  }
});

test('saved levels keep "Change levels…" in a workspace without specs', async () => {
  const h = specsBrowser(sampleTree, {}, { state: { specFolders: { levels: { gone: 'ignore' } } } });
  await h.browser.reload();
  await settle();
  const more = h.section.querySelector('.sb-fb-specs-more')!;
  assert.equal(more.hidden, false);
  more.fire('click');
  assert.ok(h.section.querySelector('.sb-fb-specs-menu')!.querySelector('[data-specs-action="levels"]'));
});

test('a folder that is not read yet is read only when asked, then opened', async () => {
  const listed: string[] = [];
  const listDir = async (dir: string): Promise<FileTreeNode[]> => {
    listed.push(dir);
    return [{ kind: 'file', name: 'c.epic.md', path: `${dir}/c.epic.md` }];
  };
  const tree: FileTreeNode[] = [...specFiles, { kind: 'dir', name: '.plan', path: '.plan', lazy: true, children: [] }];
  const h = specsBrowser(tree, { ...specTexts, '.plan/c.epic.md': '---\nid: EP-3\n---\n# Hidden\n' }, { listDir, nativeContextMenu: true });
  await h.browser.reload();
  await settle();
  const filesTree = h.root.querySelector('.sb-tree')!;
  const planRow = filesTree.querySelector('[data-toggle-dir=".plan"]')!;
  filesTree.fire('mousedown', { button: 2, target: planRow });
  assert.equal(JSON.parse((planRow.dataset as Record<string, string>).vscodeContext).specsMenu, 'look');
  await settle();
  assert.deepEqual(listed, [], 'a right-click reads nothing');
  h.browser.runMenuAction('lookForSpecs', '.plan');
  await settle();
  assert.deepEqual(listed, ['.plan']);
  assert.equal(h.section.querySelector('.sb-fb-specs-folder')!.textContent, '.plan');
  assert.ok(h.row('.plan/c.epic.md'));
});

test('the section can take all of the list, saves that as "full", and stays full when the window grows', async () => {
  const h = specsBrowser(specFiles, specTexts);
  const root = h.root as unknown as { clientHeight: number; classes: Set<string> };
  await h.browser.reload();
  await settle();
  const height = () => parseInt(h.section.style.height, 10);
  Object.defineProperty(h.section, 'offsetHeight', { get: () => height() || 0 });
  const half = height();
  const bar = h.section.querySelector('.sb-fb-specs-bar')!;
  assert.equal(root.classes.has('is-list-squeezed'), false);
  const filesBar = h.root.querySelector('.sb-fb-files-bar')!;
  const button = h.section.querySelector('.sb-fb-specs-full')!;
  assert.equal(filesBar.hidden, true);
  // Dragged over the whole list: the same as the button.
  for (let i = 0; i < 40; i++) bar.fire('keydown', { key: 'ArrowUp' });
  assert.equal(h.state().specsHeight, 100_000);
  assert.ok(root.classes.has('is-files-folded'));
  assert.equal(filesBar.hidden, false);
  assert.equal(bar.hidden, true);
  assert.equal(button.title, 'Show files');

  const again = specsBrowser(specFiles, specTexts, { state: h.state() });
  await again.browser.reload();
  await settle();
  assert.equal(again.root.querySelector('.sb-fb-files-bar')!.hidden, false, 'stays after a restart');

  filesBar.fire('click');
  assert.equal(filesBar.hidden, true);
  assert.equal(root.classes.has('is-files-folded'), false);
  assert.ok(height() > 0 && height() < 100_000);

  // The button returns to the height from before.
  bar.fire('keydown', { key: 'ArrowDown' });
  const own = height();
  assert.ok(own <= half);
  button.fire('click');
  assert.equal(filesBar.hidden, false);
  button.fire('click');
  assert.equal(height(), own);
  assert.equal(h.state().specsHeight, own);

  // A folded section gives the room back to the files.
  button.fire('click');
  h.section.querySelector('.sb-fb-specs-toggle')!.fire('click');
  assert.equal(filesBar.hidden, true);
  // It opens at half of the room, not full again.
  h.section.querySelector('.sb-fb-specs-toggle')!.fire('click');
  assert.equal(filesBar.hidden, true);
  assert.equal(height(), half);
  assert.equal(h.state().specsHeight, half);

  // All and Changes bring the files back.
  button.fire('click');
  assert.equal(filesBar.hidden, false);
  h.root.querySelector('.sb-fb-all-btn')!.fire('click');
  assert.equal(filesBar.hidden, true);
});

test('the Specs section lists a spec once when a link leads to its folder', async () => {
  const link = { real: '/ws/cart', inside: 'cart' };
  const copy: FileTreeNode = {
    kind: 'dir', name: 'alias', path: 'alias', symlink: true, link,
    children: [{ kind: 'file', name: 'a.epic.md', path: 'alias/a.epic.md' }, { kind: 'file', name: 's.us.md', path: 'alias/s.us.md' }],
  };
  const h = specsBrowser([copy, ...specFiles], specTexts);
  await h.browser.reload();
  await settle();
  assert.ok(h.row('cart/a.epic.md'));
  assert.equal(h.row('alias/a.epic.md'), null);
});
