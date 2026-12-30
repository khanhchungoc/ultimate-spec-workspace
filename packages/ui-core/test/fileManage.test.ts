import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragScrollStep, markdownLinkFor, nameProblem, parentDir, parseFileUriList, relativePath, toFileUri, workspaceMarkdownLink } from '../src/ui/fileManage.ts';

test('relative path between folders', () => {
  assert.equal(relativePath('', 'docs/a.md'), './docs/a.md');
  assert.equal(relativePath('docs', 'docs/a.md'), './a.md');
  assert.equal(relativePath('docs/x', 'diagrams/f.mmd'), '../../diagrams/f.mmd');
  assert.equal(relativePath('docs/x', 'docs/y/b.md'), '../y/b.md');
});

test('copy relative path gives a Markdown link from the open file', () => {
  assert.equal(markdownLinkFor('docs/a.md', 'spec.md'), '[a.md](./docs/a.md)');
  assert.equal(markdownLinkFor('my docs/c d.md', 'docs/b.md'), '[c d.md](../my%20docs/c%20d.md)');
  assert.equal(markdownLinkFor('assets/logo.png', 'docs/b.md'), '![logo.png](../assets/logo.png)');
  assert.equal(markdownLinkFor('docs/a.md', ''), '[a.md](./docs/a.md)');
});

test('a heading link has its anchor, and brackets cannot end the link text', () => {
  assert.equal(
    workspaceMarkdownLink('my docs/a.md', { text: 'Scope [v2] ](x)', slug: 'scope-v2' }),
    '[Scope v2 (x)](my%20docs/a.md#scope-v2)'
  );
  assert.equal(workspaceMarkdownLink('a.md', { text: 'Überblick', slug: 'überblick' }), '[Überblick](a.md#%C3%BCberblick)');
});

test('workspaceMarkdownLink keeps full workspace path for sidebar Cite to AI', () => {
  assert.equal(
    workspaceMarkdownLink('ultimate-spec-workspace/packages/web/index.html'),
    '[index.html](ultimate-spec-workspace/packages/web/index.html)'
  );
  assert.equal(workspaceMarkdownLink('my docs/c d.md'), '[c d.md](my%20docs/c%20d.md)');
});

test('names and folders', () => {
  assert.equal(parentDir('a/b/c.md'), 'a/b');
  assert.equal(parentDir('c.md'), '');
  assert.equal(nameProblem('ok name.md'), null);
  assert.ok(nameProblem(''));
  assert.ok(nameProblem('a/b'));
  assert.ok(nameProblem('..'));
});

test('file list opens only spec files in the spec browser', async () => {
  const { isSpecBrowserFile } = await import('../src/previews/previewTypes.ts');
  for (const p of ['a.md', 'd/flow.mmd', 'd/flow.bpmn', 'x.html', 'pic.PNG', 'mail.eml', 'notes.txt', 'NOTES.TEXT', 'run.log', 'config.json', 'ci.yaml', 'ci.yml', 'pom.xml', 'data.xlsx', 't.csv', 'sheet.tsv', 'log.jsonl', 'log.ndjson', 'tsconfig.jsonc', 'app.toml', 'app.ini', 'login.feature', 'schema.sql']) {
    assert.equal(isSpecBrowserFile(p), true, p);
  }
  for (const p of ['src/app.cs', 'main.js', 'Makefile']) {
    assert.equal(isSpecBrowserFile(p), false, p);
  }
  assert.equal(isSpecBrowserFile('brief.docx'), true);
  assert.equal(isSpecBrowserFile('brief.pptx'), true);
  assert.equal(isSpecBrowserFile('x.drawio'), false);
});

test('placeMenu: below-right when it fits, else flips above / left, else clamps', async () => {
  const { placeMenu } = await import('../src/ui/fileManage.ts');
  const box = { boxW: 300, boxH: 400 };
  assert.deepEqual(placeMenu({ x: 20, y: 30, w: 100, h: 120, ...box }), { left: 20, top: 30, maxHeight: undefined });
  // no room below: bottom-left corner at the mouse
  assert.equal(placeMenu({ x: 20, y: 350, w: 100, h: 120, ...box }).top, 230);
  // no room right: right edge at the mouse
  assert.equal(placeMenu({ x: 280, y: 30, w: 100, h: 120, ...box }).left, 180);
  // fits neither way: clamped with margin
  const r = placeMenu({ x: 150, y: 200, w: 290, h: 390, ...box });
  assert.equal(r.left, 6);
  assert.equal(r.top, 6);
  // taller than the box: scrolls
  assert.equal(placeMenu({ x: 10, y: 10, w: 100, h: 500, ...box }).maxHeight, 392);
});

// ---- Minimal DOM harness for attachFileManagement -----------------------------

class StubElement {
  tagName: string;
  children: StubElement[] = [];
  parentElement: StubElement | null = null;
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
  draggable = false;
  focused = false;
  selectionRange: [number, number] | null = null;
  textContent = '';
  private _innerHTML = '';
  style = {
    paddingLeft: '',
    left: '',
    top: '',
    maxHeight: '',
    overflowY: '',
    props: new Map<string, string>(),
    setProperty: (k: string, v: string) => { this.style.props.set(k, v); },
    getPropertyValue: (k: string) => this.style.props.get(k) ?? '',
  };

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }
  get className(): string {
    return [...this.classes].join(' ');
  }

  get classList() {
    return {
      add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
      remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
      toggle: (name: string, force?: boolean) => {
        const next = force ?? !this.classes.has(name);
        if (next) this.classes.add(name);
        else this.classes.delete(name);
        return next;
      },
      contains: (name: string) => this.classes.has(name),
    };
  }

  set innerHTML(v: string) {
    this._innerHTML = v;
    this.children = [];
    const re = /<(span|kbd|div|button)([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(v)) !== null) {
      const child = new StubElement(m[1]);
      const clsMatch = m[2].match(/class="([^"]*)"/);
      if (clsMatch) child.className = clsMatch[1];
      child.parentElement = this;
      this.children.push(child);
    }
  }
  get innerHTML(): string {
    return this._innerHTML;
  }

  get firstElementChild(): StubElement | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): StubElement | null {
    return this.children[this.children.length - 1] ?? null;
  }

  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }

  append(...nodes: StubElement[]) {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
  }
  appendChild(node: StubElement) {
    this.append(node);
    return node;
  }
  prepend(node: StubElement) {
    node.parentElement = this;
    this.children.unshift(node);
  }
  replaceChildren(...nodes: StubElement[]) {
    this.children = [];
    this.append(...nodes);
  }
  replaceWith(node: StubElement) {
    const parent = this.parentElement!;
    node.parentElement = parent;
    parent.children[parent.children.indexOf(this)] = node;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }
  after(node: StubElement) {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx < 0) return;
    node.parentElement = this.parentElement;
    this.parentElement.children.splice(idx + 1, 0, node);
  }
  contains(node: StubElement | null): boolean {
    if (!node) return false;
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }

  addEventListener(type: string, fn: (e: unknown) => void, options?: boolean | { signal?: AbortSignal }) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
    if (typeof options !== 'object') return;
    options.signal?.addEventListener('abort', () => {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((l) => l !== fn));
    });
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    let stopped = false;
    let prevented = false;
    const ev = {
      target: this,
      stopPropagation: () => { stopped = true; },
      preventDefault: () => { prevented = true; },
      ...event,
    };
    let cur: StubElement | null = this;
    while (cur && !stopped) {
      for (const fn of cur.listeners.get(type) ?? []) fn(ev);
      cur = cur.parentElement;
    }
    return { prevented, stopped };
  }

  focus() {
    this.focused = true;
  }
  setSelectionRange(start: number, end: number) {
    this.selectionRange = [start, end];
  }
  setCustomValidity() {}
  reportValidity() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 200, bottom: 20, width: 200, height: 300 };
  }

  matches(sel: string): boolean {
    return sel.split(',').some((part) => {
      const s = part.trim();
      if (s === '.sb-tree-item') return this.classes.has('sb-tree-item');
      if (s === '.sb-tree-item-label') return this.classes.has('sb-tree-item-label');
      if (s === '.sb-tree-inner') return this.classes.has('sb-tree-inner');
      if (s === '.sb-tree-item[data-toggle-dir]') return this.classes.has('sb-tree-item') && this.dataset.toggleDir !== undefined;
      if (s === '.sb-tree-item[data-open-path]') {
        return this.classes.has('sb-tree-item') && this.dataset.openPath !== undefined;
      }
      if (s === '.sb-tree-sticky') return this.classes.has('sb-tree-sticky');
      if (s === '.sb-fb-drill-crumb') return this.classes.has('sb-fb-drill-crumb');
      if (s === '.sb-fb-drill-crumb[data-drill-nav]') {
        return this.classes.has('sb-fb-drill-crumb') && this.dataset.drillNav !== undefined;
      }
      if (s === '.sb-fb-menu-sub') return this.classes.has('sb-fb-menu-sub');
      if (s === '.sb-fb-menu-more') return this.classes.has('sb-fb-menu-more');
      if (s === '.sb-fb-menu-icon') return this.classes.has('sb-fb-menu-icon');
      if (s === '.sb-fb-menu-label') return this.classes.has('sb-fb-menu-label');
      if (s === '[data-drill-drop-dir]') return this.dataset.drillDropDir !== undefined;
      if (s === '[data-sticky-dir]') return this.dataset.stickyDir !== undefined;
      const dirMatch = s.match(/^\.sb-tree-dir\[data-toggle-dir="(.+)"\]$/);
      if (dirMatch) return this.classes.has('sb-tree-dir') && this.dataset.toggleDir === dirMatch[1];
      const childMatch = s.match(/^\.sb-tree-children\[data-dir-children="(.+)"\]$/);
      if (childMatch) return this.classes.has('sb-tree-children') && this.dataset.dirChildren === childMatch[1];
      return false;
    });
  }

  closest(sel: string): StubElement | null {
    let cur: StubElement | null = this;
    while (cur) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(sel: string): StubElement[] {
    const out: StubElement[] = [];
    const walk = (node: StubElement) => {
      for (const c of node.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(sel: string): StubElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

function createTreeHarness(
  nativeContextMenu: boolean,
  withOpenInNewTab = false,
  canReveal?: boolean,
  workspaceRoot?: string,
  opts?: {
    currentDir?: string;
    isDrillDown?: boolean;
    withSticky?: boolean;
    specsMenu?: (dir: string) => import('../src/ui/fileManage.ts').SpecsMenuState | null;
    canSplit?: boolean;
    dirAt?: (target: EventTarget | null) => string;
  }
) {
  if (typeof globalThis.CSS === 'undefined') {
    (globalThis as Record<string, unknown>).CSS = { escape: (s: string) => s };
  }
  const docEvents = new StubElement('#document');
  const doc = {
    activeElement: null as StubElement | null,
    defaultView: { addEventListener: () => {} },
    createElement: (tag: string) => new StubElement(tag),
    addEventListener: (type: string, fn: (e: unknown) => void, options?: { signal?: AbortSignal }) =>
      docEvents.addEventListener(type, fn, options),
    execCommand: (_command: string) => false,
  };
  const hostEl = new StubElement('div');
  const treeWrapEl = new StubElement('div');
  treeWrapEl.className = 'sb-tree-wrap';
  const stickyEl = new StubElement('div');
  stickyEl.className = 'sb-tree-sticky';
  const stickyDirRow = new StubElement('div');
  stickyDirRow.className = 'sb-tree-item sb-tree-dir';
  stickyDirRow.dataset.stickyDir = 'docs';
  stickyEl.appendChild(stickyDirRow);
  const treeEl = new StubElement('div');
  const innerEl = new StubElement('div');
  innerEl.className = 'sb-tree-inner';
  treeEl.appendChild(innerEl);
  if (opts?.withSticky) {
    treeWrapEl.append(stickyEl, treeEl);
    hostEl.appendChild(treeWrapEl);
  } else {
    hostEl.appendChild(treeEl);
  }

  const makeRow = (path: string, isDir: boolean) => {
    const row = new StubElement('div');
    row.className = isDir ? 'sb-tree-item sb-tree-dir' : 'sb-tree-item';
    if (isDir) row.dataset.toggleDir = path;
    else row.dataset.openPath = path;
    const label = new StubElement('span');
    label.className = 'sb-tree-item-label';
    label.textContent = path.split('/').pop() ?? path;
    row.appendChild(label);
    return row;
  };

  const dirRow = makeRow('docs', true);
  dirRow.dataset.workspaceRoot = '1';
  const dirChildren = new StubElement('div');
  dirChildren.className = 'sb-tree-children';
  dirChildren.dataset.dirChildren = 'docs';
  const fileA = makeRow('docs/a.md', false);
  const fileB = makeRow('docs/b.md', false);
  dirChildren.append(fileA, fileB);
  innerEl.append(dirRow, dirChildren);

  const ops: unknown[] = [];
  const expanded = new Set<string>(['docs']);
  const selection = new Set<string>();
  const notices: string[] = [];
  let rendered = 0;
  let reloaded = 0;
  const opened: string[] = [];
  const openedInNewTab: string[] = [];
  const searched: string[] = [];
  const split: string[] = [];
  const removedWorkspaceFolders: string[] = [];
  const specsRun: string[] = [];

  return import('../src/ui/fileManage.ts').then(({ attachFileManagement }) => {
    let active = 'spec.md';
    let currentDir = opts?.currentDir ?? '';
    const ctrl = attachFileManagement({
      doc: doc as unknown as Document,
      hostEl: hostEl as unknown as HTMLElement,
      treeEl: treeEl as unknown as HTMLElement,
      fileOp: async (op) => {
        ops.push(op);
        return { paths: [] };
      },
      selection,
      activePath: () => active,
      render: () => { rendered++; },
      reload: async () => { reloaded++; },
      isExpanded: (d) => expanded.has(d),
      expandDir: (d) => { expanded.add(d); },
      open: (p) => { opened.push(p); },
      openInNewTab: withOpenInNewTab ? (p) => { openedInNewTab.push(p); } : undefined,
      onSearchFolder: (p) => { searched.push(p); },
      onSplitFolder: (p) => { split.push(p); },
      onRemoveWorkspaceFolder: (p) => { removedWorkspaceFolders.push(p); },
      nativeContextMenu,
      canReveal,
      dirAt: opts?.dirAt,
      getWorkspaceRoot: workspaceRoot !== undefined ? () => workspaceRoot : undefined,
      getCurrentDir: opts?.currentDir !== undefined || opts?.isDrillDown ? () => currentDir : undefined,
      isDrillDown: opts?.isDrillDown ? () => true : undefined,
      showNotice: (msg) => { notices.push(msg); },
      specsMenu: opts?.specsMenu,
      onSpecsMenu: (state, dir) => { specsRun.push(`${state} ${dir}`); },
      canSplit: opts?.canSplit === undefined ? undefined : () => opts.canSplit!,
    });
    const menuEl = hostEl.children.find((c) => c.classes.has('sb-fb-menu'))!;
    return {
      ctrl,
      doc,
      docEvents,
      hostEl,
      treeEl,
      stickyEl,
      stickyDirRow,
      innerEl,
      dirRow,
      dirChildren,
      fileA,
      fileB,
      menuEl,
      selection,
      ops,
      expanded,
      notices,
      setActivePath: (p: string) => { active = p; },
      setCurrentDir: (d: string) => { currentDir = d; },
      getRendered: () => rendered,
      getReloaded: () => reloaded,
      opened,
      openedInNewTab,
      searched,
      split,
      removedWorkspaceFolders,
      specsRun,
    };
  });
}

test('nativeContextMenu stamps vscodeContext on right-click mousedown and lets contextmenu bubble', async () => {
  const h = await createTreeHarness(true);
  assert.deepEqual(JSON.parse(h.treeEl.dataset.vscodeContext), {
    webviewSection: 'empty',
    preventDefaultContextMenuItems: true,
  });

  // Right-click a single file row: selects it and stamps row context.
  h.fileA.dispatch('mousedown', { button: 2 });
  assert.deepEqual([...h.selection], ['docs/a.md']);
  assert.deepEqual(JSON.parse(h.fileA.dataset.vscodeContext), {
    webviewSection: 'row',
    targetPath: 'docs/a.md',
    isDir: false,
    multiSelect: false,
    preventDefaultContextMenuItems: true,
  });

  // contextmenu does NOT preventDefault and does NOT open the HTML menu.
  const ctxRes = h.fileA.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(ctxRes.prevented, false);
  assert.equal(h.menuEl.hidden, true);

  // Right-clicking a row already inside a multi-selection preserves selection and sets multiSelect: true.
  h.selection.clear();
  h.selection.add('docs/a.md');
  h.selection.add('docs/b.md');
  h.fileB.dispatch('mousedown', { button: 2 });
  assert.deepEqual([...h.selection], ['docs/a.md', 'docs/b.md']);
  assert.deepEqual(JSON.parse(h.fileB.dataset.vscodeContext), {
    webviewSection: 'row',
    targetPath: 'docs/b.md',
    isDir: false,
    multiSelect: true,
    preventDefaultContextMenuItems: true,
  });

  // Right-clicking a folder stamps isDir: true and replaces selection since it wasn't selected.
  h.dirRow.dispatch('mousedown', { button: 2 });
  assert.deepEqual([...h.selection], ['docs']);
  assert.deepEqual(JSON.parse(h.dirRow.dataset.vscodeContext), {
    webviewSection: 'row',
    targetPath: 'docs',
    isDir: true,
    isRootDir: true,
    multiSelect: false,
    preventDefaultContextMenuItems: true,
  });

  // Right-clicking empty tree space clears selection.
  h.treeEl.dispatch('mousedown', { button: 2 });
  assert.equal(h.selection.size, 0);
});

test('non-native context menu keeps HTML menu behavior', async () => {
  const h = await createTreeHarness(false);
  assert.equal(h.treeEl.dataset.vscodeContext, undefined);
  const ctxRes = h.fileA.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(ctxRes.prevented, true);
  assert.equal(h.menuEl.hidden, false);
});

test('runMenuAction routes context actions to fileOp and inline editing', async () => {
  const h = await createTreeHarness(true);
  h.selection.add('docs/a.md');
  h.selection.add('docs/b.md');

  h.ctrl.runMenuAction('cut', 'docs/a.md');
  h.ctrl.runMenuAction('copy', 'docs/a.md');
  h.ctrl.runMenuAction('paste', null);
  h.ctrl.runMenuAction('duplicate', 'docs/a.md');
  h.ctrl.runMenuAction('copyPath', 'docs/a.md');
  h.ctrl.runMenuAction('copyRelativePath', 'docs/a.md');
  h.ctrl.runMenuAction('reveal', 'docs/a.md');
  h.ctrl.runMenuAction('addFiles', 'docs');
  h.ctrl.runMenuAction('delete', 'docs/a.md');

  // Row-only actions with missing/unknown targetPath are safe no-ops.
  const countBefore = h.ops.length;
  h.ctrl.runMenuAction('delete', null);
  h.ctrl.runMenuAction('rename', 'missing.md');
  assert.equal(h.ops.length, countBefore);

  assert.deepEqual(h.ops, [
    { op: 'clipboard', paths: ['docs/a.md', 'docs/b.md'], cut: true },
    { op: 'clipboard', paths: ['docs/a.md', 'docs/b.md'], cut: false },
    { op: 'paste', targetDir: '' },
    { op: 'duplicate', paths: ['docs/a.md', 'docs/b.md'] },
    { op: 'copyText', text: '[a.md](./docs/a.md)\n[b.md](./docs/b.md)' },
    { op: 'copyText', text: '[a.md](./docs/a.md)\n[b.md](./docs/b.md)' },
    { op: 'reveal', path: 'docs/a.md' },
    { op: 'pickImport', targetDir: 'docs' },
    { op: 'delete', paths: ['docs/a.md', 'docs/b.md'] },
  ]);

  // Inline create in folder ('docs/a.md' targets parent dir 'docs').
  h.ctrl.runMenuAction('newFile', 'docs/a.md');
  assert.equal(h.ctrl.isEditing(), true);
  assert.equal(h.dirChildren.firstElementChild?.classes.has('sb-fb-new-row'), true);
  // Simulate Escape to finish creating before starting rename.
  const createInput = h.dirChildren.firstElementChild?.querySelector('.sb-tree-item-label')?.firstElementChild;
  createInput?.dispatch('keydown', { key: 'Escape' });
  assert.equal(h.ctrl.isEditing(), false);

  // Inline rename on row.
  h.ctrl.runMenuAction('rename', 'docs/a.md');
  assert.equal(h.ctrl.isEditing(), true);
  const renameInput = h.fileA.querySelector('.sb-tree-item-label')?.firstElementChild;
  assert.equal(renameInput?.value, 'a.md');
  assert.deepEqual(renameInput?.selectionRange, [0, 1]);
});

test('searchFolder menu action searches folders only', async () => {
  const h = await createTreeHarness(true);
  h.ctrl.runMenuAction('searchFolder', 'docs');
  h.ctrl.runMenuAction('searchFolder', 'docs/a.md');
  h.ctrl.runMenuAction('searchFolder', null);
  assert.deepEqual(h.searched, ['docs']);
});

test('splitFolder menu action splits folders only', async () => {
  const h = await createTreeHarness(true);
  h.ctrl.runMenuAction('splitFolder', 'docs');
  h.ctrl.runMenuAction('splitFolder', 'docs/a.md');
  h.ctrl.runMenuAction('splitFolder', null);
  assert.deepEqual(h.split, ['docs']);
});

test('removeWorkspaceFolder menu action runs for root folders only', async () => {
  const h = await createTreeHarness(true);
  h.ctrl.runMenuAction('removeWorkspaceFolder', 'docs');
  h.ctrl.runMenuAction('removeWorkspaceFolder', 'docs/a.md');
  h.ctrl.runMenuAction('removeWorkspaceFolder', null);
  assert.deepEqual(h.removedWorkspaceFolders, ['docs']);
});

test('openInNewTab menu action opens files only and falls back to open when omitted', async () => {
  const h = await createTreeHarness(true);
  h.ctrl.runMenuAction('openInNewTab', 'docs/a.md');
  h.ctrl.runMenuAction('openInNewTab', 'docs');
  h.ctrl.runMenuAction('openInNewTab', null);
  assert.deepEqual(h.opened, ['docs/a.md']);
});

test('openInNewTab menu action invokes openInNewTab callback when provided', async () => {
  const h = await createTreeHarness(true, true);
  h.ctrl.runMenuAction('openInNewTab', 'docs/a.md');
  h.ctrl.runMenuAction('openInNewTab', 'docs');
  assert.deepEqual(h.openedInNewTab, ['docs/a.md']);
  assert.deepEqual(h.opened, []);
});

test('canReveal: false omits OS Reveal menu item in browser host', async () => {
  const h = await createTreeHarness(false, false, false);
  h.fileA.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(h.menuEl.hidden, false);
  const labels = h.menuEl.children.map((c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? '');
  assert.equal(labels.some((l) => l.startsWith('Reveal in ')), false);
});

test('Delete key deletes focused row and falls back to selection when treeEl has focus', async () => {
  const h = await createTreeHarness(true);
  let prevented = 0;
  let stopped = 0;
  h.fileA.dispatch('keydown', {
    key: 'Delete',
    preventDefault: () => { prevented++; },
    stopPropagation: () => { stopped++; },
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.ops, [{ op: 'delete', paths: ['docs/a.md'] }]);
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);

  // Select docs/a.md via click, then dispatch Delete on treeEl itself.
  h.ctrl.handleClick({ target: h.fileA, metaKey: false, ctrlKey: false, shiftKey: false } as unknown as MouseEvent);
  h.treeEl.dispatch('keydown', {
    key: 'Delete',
    preventDefault: () => { prevented++; },
    stopPropagation: () => { stopped++; },
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.ops, [
    { op: 'delete', paths: ['docs/a.md'] },
    { op: 'delete', paths: ['docs/a.md'] },
  ]);
});

test('Delete key on sidebar host falls back to active file and ignores editable inputs', async () => {
  const h = await createTreeHarness(true);
  h.setActivePath('docs/a.md');
  h.selection.clear();
  h.hostEl.dispatch('keydown', {
    key: 'Delete',
    preventDefault: () => {},
    stopPropagation: () => {},
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.ops, [{ op: 'delete', paths: ['docs/a.md'] }]);

  // Pressing Delete inside an input (for example the sidebar search box) must not delete files.
  const searchInput = h.doc.createElement('input');
  h.hostEl.append(searchInput);
  searchInput.dispatch('keydown', {
    key: 'Delete',
    preventDefault: () => {},
    stopPropagation: () => {},
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.ops.length, 1);
});

test('toFileUri converts POSIX, Windows, and UNC paths and rejects non-absolute roots', () => {
  assert.equal(toFileUri('/Users/alice/my repo', 'docs/spec #1.md'), 'file:///Users/alice/my%20repo/docs/spec%20%231.md');
  assert.equal(toFileUri('/repo/', '/a/b?c%20.md'), 'file:///repo/a/b%3Fc%2520.md');
  assert.equal(toFileUri('C:\\Users\\alice\\repo', 'docs/a.md'), 'file:///C:/Users/alice/repo/docs/a.md');
  assert.equal(toFileUri('\\\\server\\share\\repo', 'docs/a.md'), 'file://server/share/repo/docs/a.md');
  assert.equal(toFileUri('web-folder-name', 'docs/a.md'), null);
  assert.equal(toFileUri('', 'docs/a.md'), null);
});

test('dragstart populates IDE URI MIME types when workspaceRoot is absolute', async () => {
  const h = await createTreeHarness(true, false, true, '/Users/alice/my repo');
  h.selection.add('docs/a.md');
  h.selection.add('docs/b.md');
  const data = new Map<string, string>();
  const dt = {
    effectAllowed: '',
    setData: (type: string, value: string) => { data.set(type, value); },
  };
  h.fileA.dispatch('dragstart', { dataTransfer: dt });

  const expectedUris = [
    'file:///Users/alice/my%20repo/docs/a.md',
    'file:///Users/alice/my%20repo/docs/b.md',
  ];
  assert.equal(data.get('text/uri-list'), expectedUris.join('\r\n'));
  assert.equal(data.get('application/vnd.code.uri-list'), expectedUris.join('\r\n'));
  assert.deepEqual(JSON.parse(data.get('ResourceURLs') ?? '[]'), expectedUris);
  assert.equal(data.get('text/plain'), 'docs/a.md\ndocs/b.md');
  assert.equal(dt.effectAllowed, 'copyMove');
});

test('dragstart omits file:// URI MIME types when workspaceRoot is non-absolute', async () => {
  const h = await createTreeHarness(false, false, false, 'browser-folder');
  const data = new Map<string, string>();
  const dt = {
    effectAllowed: '',
    setData: (type: string, value: string) => { data.set(type, value); },
  };
  h.fileA.dispatch('dragstart', { dataTransfer: dt });

  assert.equal(data.has('text/uri-list'), false);
  assert.equal(data.has('application/vnd.code.uri-list'), false);
  assert.equal(data.has('ResourceURLs'), false);
  assert.equal(data.get('text/plain'), 'docs/a.md');
});

test('parseFileUriList extracts file:// URIs and ignores comments and non-file schemes', () => {
  const raw = '# comment\r\nfile:///Users/alice/a.md\r\n\r\nhttps://example.com\nfile:///C:/repo/b.md\n';
  assert.deepEqual(parseFileUriList(raw), ['file:///Users/alice/a.md', 'file:///C:/repo/b.md']);
  assert.deepEqual(parseFileUriList(''), []);
});

test('drop from OS falls back to dt.files when dt.items is empty', async () => {
  const h = await createTreeHarness(true);
  const file = new File(['hello'], 'notes.md', { type: 'text/markdown' });
  const dt = {
    types: ['Files'],
    items: [],
    files: [file],
    getData: () => '',
  };
  const enterRes = h.dirRow.dispatch('dragenter', { dataTransfer: dt });
  assert.equal(enterRes.prevented, true);

  const dropRes = h.dirRow.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropRes.prevented, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.ops, [
    { op: 'import', targetDir: 'docs', files: [{ name: 'notes.md', base64: Buffer.from('hello').toString('base64') }] },
  ]);
});

test('drop from OS via text/uri-list dispatches importUris into target folder', async () => {
  const h = await createTreeHarness(true);
  const dt = {
    types: ['text/uri-list'],
    items: [],
    files: [],
    getData: (type: string) => (type === 'text/uri-list' ? 'file:///Users/alice/notes.md\r\nfile:///C:/tmp/pic.png' : ''),
  };
  const enterRes = h.dirRow.dispatch('dragenter', { dataTransfer: dt });
  assert.equal(enterRes.prevented, true);

  const dropRes = h.dirRow.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropRes.prevented, true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.ops, [
    { op: 'importUris', targetDir: 'docs', uris: ['file:///Users/alice/notes.md', 'file:///C:/tmp/pic.png'] },
  ]);
});

test('dragScrollStep scrolls up near top, down near bottom, and respects sticky header height', () => {
  const rect = { top: 100, bottom: 500 };
  // Middle of tree: no scroll
  assert.equal(dragScrollStep(300, rect, 0), 0);
  // Near top edge: negative step, faster closer to the top
  const slowUp = dragScrollStep(130, rect, 0);
  const fastUp = dragScrollStep(102, rect, 0);
  assert.ok(slowUp < 0, `expected negative step near top, got ${slowUp}`);
  assert.ok(fastUp < slowUp, `expected faster scroll closer to top (${fastUp} < ${slowUp})`);
  // Near bottom edge: positive step, faster closer to the bottom
  const slowDown = dragScrollStep(470, rect, 0);
  const fastDown = dragScrollStep(498, rect, 0);
  assert.ok(slowDown > 0, `expected positive step near bottom, got ${slowDown}`);
  assert.ok(fastDown > slowDown, `expected faster scroll closer to bottom (${fastDown} > ${slowDown})`);
  // With sticky header (height 48): top zone extends below sticky header
  assert.ok(dragScrollStep(160, rect, 48) < 0);
  assert.equal(dragScrollStep(200, rect, 48), 0);
  // Degenerate / invalid rect or clientY
  assert.equal(dragScrollStep(100, { top: 100, bottom: 100 }, 0), 0);
  assert.equal(dragScrollStep(Number.NaN, rect, 0), 0);
});

test('dragging near top or bottom of file tree auto-scrolls treeEl and stops on dragend/drop', async () => {
  const h = await createTreeHarness(true);
  const treeAny = h.treeEl as unknown as {
    scrollTop: number;
    getBoundingClientRect: () => { top: number; bottom: number; left: number; right: number; width: number; height: number };
  };
  treeAny.scrollTop = 200;
  treeAny.getBoundingClientRect = () => ({ top: 100, bottom: 500, left: 0, right: 240, width: 240, height: 400 });

  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id: number) => {
    callbacks.delete(id);
  };

  try {
    const dt = {
      types: ['application/x-spec-browser-paths'],
      effectAllowed: '',
      dropEffect: '',
      setData: () => {},
      getData: () => JSON.stringify(['docs/a.md']),
    };

    // Start dragging docs/a.md
    h.fileA.dispatch('dragstart', { dataTransfer: dt });

    // Drag near top edge even over its own parent folder (canDropInto === false) -> still scrolls up!
    const overTop = h.dirRow.dispatch('dragover', { dataTransfer: dt, clientY: 105 });
    assert.equal(overTop.prevented, true);
    assert.equal(callbacks.size, 1);

    // Step one animation frame -> scrollTop decreases
    const [[id1, cb1]] = [...callbacks.entries()];
    callbacks.delete(id1);
    cb1(16);
    assert.ok(treeAny.scrollTop < 200, `expected scrollTop to decrease from 200, got ${treeAny.scrollTop}`);
    const afterUp = treeAny.scrollTop;

    // Drag near bottom edge -> scrollTop increases
    h.dirRow.dispatch('dragover', { dataTransfer: dt, clientY: 495 });
    const [[id2, cb2]] = [...callbacks.entries()];
    callbacks.delete(id2);
    cb2(32);
    assert.ok(treeAny.scrollTop > afterUp, `expected scrollTop to increase from ${afterUp}, got ${treeAny.scrollTop}`);

    // Past the edge, over another part of the sidebar: keeps scrolling. Back inside: stops.
    h.hostEl.dispatch('dragover', { dataTransfer: dt, clientY: 540 });
    const beforePast = treeAny.scrollTop;
    const [[id3, cb3]] = [...callbacks.entries()];
    callbacks.delete(id3);
    cb3(48);
    assert.ok(treeAny.scrollTop > beforePast);
    h.hostEl.dispatch('dragover', { dataTransfer: dt, clientY: 300 });
    assert.equal(callbacks.size, 0);
    h.hostEl.dispatch('dragover', { dataTransfer: dt, clientY: 540 });
    assert.equal(callbacks.size, 1);

    // Dragend cancels any pending rAF
    h.treeEl.dispatch('dragend', {});
    assert.equal(callbacks.size, 0);
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
});

test('drop from OS folder recursively imports nested files and empty dirs via webkitGetAsEntry', async () => {
  const h = await createTreeHarness(true);
  const makeFileEntry = (name: string, body: string) => ({
    isFile: true,
    isDirectory: false,
    name,
    file: (ok: (f: File) => void) => ok(new File([body], name, { type: 'text/markdown' })),
  });
  const makeDirEntry = (name: string, batches: unknown[][]) => ({
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      let idx = 0;
      return {
        readEntries: (ok: (entries: unknown[]) => void) => {
          ok(idx < batches.length ? batches[idx++] : []);
        },
      };
    },
  });

  const subDir = makeDirEntry('sub', [[makeFileEntry('b.md', 'beta')]]);
  const emptyDir = makeDirEntry('empty', [[]]);
  // Split across two batches to verify Chromium multi-batch readEntries looping
  const rootDir = makeDirEntry('dropped', [[makeFileEntry('a.md', 'alpha')], [subDir, emptyDir]]);

  const dt = {
    types: ['Files'],
    items: [
      {
        kind: 'file',
        webkitGetAsEntry: () => rootDir,
        getAsFile: () => new File([], 'dropped'),
      },
    ],
    // Chromium also includes a pseudo-File for the folder in dt.files; must NOT fall back to it
    files: [new File([], 'dropped')],
    getData: () => '',
  };

  const dropRes = h.dirRow.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropRes.prevented, true);
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(h.ops, [
    {
      op: 'import',
      targetDir: 'docs',
      dirs: ['dropped', 'dropped/sub', 'dropped/empty'],
      files: [
        { name: 'dropped/a.md', base64: Buffer.from('alpha').toString('base64') },
        { name: 'dropped/sub/b.md', base64: Buffer.from('beta').toString('base64') },
      ],
    },
  ]);
});

test('folder browser mode drops onto empty space and file rows target currentBrowseDir and highlight tree', async () => {
  const h = await createTreeHarness(true, false, undefined, undefined, {
    currentDir: 'specs/auth',
    isDrillDown: true,
  });
  const file = new File(['hi'], 'flow.md', { type: 'text/markdown' });
  const dt = {
    types: ['Files'],
    items: [],
    files: [file],
    dropEffect: '',
    getData: () => '',
  };

  // Hovering empty space inside specs/auth highlights treeEl.is-drop-root
  const overEmpty = h.innerEl.dispatch('dragover', { dataTransfer: dt });
  assert.equal(overEmpty.prevented, true);
  assert.equal(h.treeEl.classes.has('is-drop-root'), true);
  assert.equal(dt.dropEffect, 'copy');

  // Dropping on empty space imports into specs/auth (not workspace root '')
  const dropEmpty = h.innerEl.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropEmpty.prevented, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.ops, [
    {
      op: 'import',
      targetDir: 'specs/auth',
      files: [{ name: 'flow.md', base64: Buffer.from('hi').toString('base64') }],
    },
  ]);

  // Dropping on a breadcrumb highlights .is-drop-target on the crumb and imports into that ancestor
  const crumb = new StubElement('button');
  crumb.className = 'sb-fb-drill-crumb';
  crumb.dataset.drillDropDir = 'specs';
  h.innerEl.appendChild(crumb);

  const overCrumb = crumb.dispatch('dragover', { dataTransfer: dt });
  assert.equal(overCrumb.prevented, true);
  assert.equal(crumb.classes.has('is-drop-target'), true);
  assert.equal(h.treeEl.classes.has('is-drop-root'), false);

  crumb.dispatch('drop', { dataTransfer: dt });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((h.ops[1] as { targetDir: string }).targetDir, 'specs');
});

test('regular mode drop onto sticky parent folder row highlights and imports into that folder', async () => {
  const h = await createTreeHarness(true, false, undefined, undefined, { withSticky: true });
  const file = new File(['sticky'], 'note.md', { type: 'text/markdown' });
  const dt = {
    types: ['Files'],
    items: [],
    files: [file],
    dropEffect: '',
    getData: () => '',
  };

  const overRes = h.stickyDirRow.dispatch('dragover', { dataTransfer: dt });
  assert.equal(overRes.prevented, true);
  assert.equal(h.stickyDirRow.classes.has('is-drop-target'), true);

  const dropRes = h.stickyDirRow.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropRes.prevented, true);
  assert.equal(h.stickyDirRow.classes.has('is-drop-target'), false);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.ops, [
    {
      op: 'import',
      targetDir: 'docs',
      files: [{ name: 'note.md', base64: Buffer.from('sticky').toString('base64') }],
    },
  ]);
});

test('OS file drop onto sidebar header chrome outside treeEl imports into current folder', async () => {
  const h = await createTreeHarness(true, false, undefined, undefined, {
    currentDir: 'specs/auth',
    isDrillDown: true,
  });
  const headerEl = new StubElement('div');
  headerEl.className = 'sb-fb-head';
  h.hostEl.appendChild(headerEl);

  const file = new File(['chrome'], 'header.md', { type: 'text/markdown' });
  const dt = {
    types: ['Files'],
    items: [],
    files: [file],
    dropEffect: '',
    getData: () => '',
  };

  const overRes = headerEl.dispatch('dragover', { dataTransfer: dt });
  assert.equal(overRes.prevented, true);
  assert.equal(h.treeEl.classes.has('is-drop-root'), true);

  const dropRes = headerEl.dispatch('drop', { dataTransfer: dt });
  assert.equal(dropRes.prevented, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.ops, [
    {
      op: 'import',
      targetDir: 'specs/auth',
      files: [{ name: 'header.md', base64: Buffer.from('chrome').toString('base64') }],
    },
  ]);
});

test('drop falls back to importUris when entry read fails and surfaces notice when no fallback exists', async () => {
  const h = await createTreeHarness(true);
  const brokenEntry = {
    isFile: true,
    isDirectory: false,
    name: 'locked.md',
    file: (_ok: (f: File) => void, fail?: (e: unknown) => void) => fail?.(new Error('Permission denied')),
  };

  // With text/uri-list available, falls back to importUris
  const dtWithUri = {
    types: ['Files', 'text/uri-list'],
    items: [{ kind: 'file', webkitGetAsEntry: () => brokenEntry, getAsFile: () => null }],
    files: [],
    getData: (t: string) => (t === 'text/uri-list' ? 'file:///tmp/locked.md' : ''),
  };
  h.dirRow.dispatch('drop', { dataTransfer: dtWithUri });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.ops, [{ op: 'importUris', targetDir: 'docs', uris: ['file:///tmp/locked.md'] }]);

  // Without URI fallback, reports error via showNotice instead of silent rejection
  const dtNoUri = {
    types: ['Files'],
    items: [{ kind: 'file', webkitGetAsEntry: () => brokenEntry, getAsFile: () => null }],
    files: [],
    getData: () => '',
  };
  h.dirRow.dispatch('drop', { dataTransfer: dtNoUri });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(h.notices, ['Permission denied']);
});

test('Show more submenu holds Turn on Version History and Remove Folder from Workspace', async () => {
  const { attachFileManagement } = await import('../src/ui/fileManage.ts');
  const doc = {
    activeElement: null as StubElement | null,
    defaultView: { addEventListener: () => {} },
    createElement: (tag: string) => new StubElement(tag),
    addEventListener: () => {},
  };
  const hostEl = new StubElement('div');
  const treeEl = new StubElement('div');
  const innerEl = new StubElement('div');
  innerEl.className = 'sb-tree-inner';
  treeEl.appendChild(innerEl);
  hostEl.appendChild(treeEl);

  const makeDir = (path: string) => {
    const el = new StubElement('div');
    el.className = 'sb-tree-item sb-tree-dir';
    el.dataset.toggleDir = path;
    const label = new StubElement('span');
    label.className = 'sb-tree-item-label';
    label.textContent = path.split('/').pop() ?? path;
    el.appendChild(label);
    return el;
  };
  const rootDir = makeDir('specs');
  rootDir.dataset.workspaceRoot = '1';
  const subDir = makeDir('specs/auth');
  // A top-level folder that the user did not add to the workspace.
  const plainDir = makeDir('notes');
  innerEl.append(rootDir, subDir, plainDir);

  const removed: string[] = [];
  const initGit: string[] = [];
  attachFileManagement({
    doc: doc as unknown as Document,
    hostEl: hostEl as unknown as HTMLElement,
    treeEl: treeEl as unknown as HTMLElement,
    fileOp: async () => ({ paths: [] }),
    selection: new Set<string>(),
    activePath: () => '',
    render: () => {},
    reload: async () => {},
    isExpanded: () => true,
    expandDir: () => {},
    open: () => {},
    onRemoveWorkspaceFolder: (p) => removed.push(p),
    isDirGitTracked: () => false,
    onInitGit: (p) => initGit.push(p),
    onToggleHide: () => {},
    isPathHidden: () => false,
    nativeContextMenu: false,
  });

  const menuEl = hostEl.children.find((c) => c.classes.has('sb-fb-menu'))!;

  // Root folder: neither item is top-level; both live under Show more.
  rootDir.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  const rootTopLabels = menuEl.children
    .filter((c) => !c.classes.has('sb-fb-menu-sub'))
    .map((c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? '')
    .filter(Boolean);
  assert.equal(rootTopLabels.includes('Turn on Version History'), false);
  assert.equal(rootTopLabels.includes('Remove Folder from Workspace'), false);
  assert.ok(menuEl.querySelector('.sb-fb-menu-more'));
  const rootSubLabels = menuEl.querySelector('.sb-fb-menu-sub')!.children.map(
    (c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? ''
  );
  assert.deepEqual(rootSubLabels, [
    'Hide from View',
    'Turn on Version History',
    'Remove Folder from Workspace',
  ]);

  // Nested folder: Turn on Version History is in Show more; Remove Folder from Workspace is omitted.
  subDir.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  const subSubLabels = menuEl.querySelector('.sb-fb-menu-sub')!.children.map(
    (c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? ''
  );
  assert.deepEqual(subSubLabels, ['Hide from View', 'Turn on Version History']);

  // Clicking actions in Show more fires callbacks.
  const subButtons = menuEl.querySelector('.sb-fb-menu-sub')!.children;
  subButtons[1].dispatch('click');
  assert.deepEqual(initGit, ['specs/auth']);

  rootDir.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  const rootSubButtons = menuEl.querySelector('.sb-fb-menu-sub')!.children;
  rootSubButtons[2].dispatch('click');
  assert.deepEqual(removed, ['specs']);

  plainDir.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  const plainLabels = menuEl.querySelector('.sb-fb-menu-sub')!.children.map(
    (c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? ''
  );
  assert.equal(plainLabels.includes('Remove Folder from Workspace'), false);
});

test('breadcrumb folders reuse file tree folder context menu in native and web modes', async () => {
  const { attachFileManagement } = await import('../src/ui/fileManage.ts');
  const makeFixture = (nativeContextMenu: boolean) => {
    const doc = {
      activeElement: null as StubElement | null,
      defaultView: { addEventListener: () => {} },
      createElement: (tag: string) => new StubElement(tag),
      addEventListener: () => {},
    };
    const hostEl = new StubElement('div');
    const treeEl = new StubElement('div');
    const splitTreeEl = new StubElement('div');
    const innerEl = new StubElement('div');
    innerEl.className = 'sb-tree-inner';
    const homeCrumb = new StubElement('button');
    homeCrumb.className = 'sb-fb-drill-crumb sb-fb-drill-home';
    homeCrumb.dataset.drillNav = '';
    const rootCrumb = new StubElement('button');
    rootCrumb.className = 'sb-fb-drill-crumb sb-fb-drill-root';
    rootCrumb.dataset.drillNav = 'specs';
    rootCrumb.dataset.workspaceRoot = '1';
    rootCrumb.textContent = 'specs';
    const currentCrumb = new StubElement('button');
    currentCrumb.className = 'sb-fb-drill-crumb is-current';
    currentCrumb.dataset.drillNav = 'specs/auth';
    currentCrumb.textContent = 'auth';
    const ellipsisCrumb = new StubElement('button');
    ellipsisCrumb.className = 'sb-fb-drill-crumb sb-fb-drill-ellipsis';
    innerEl.append(homeCrumb, rootCrumb, ellipsisCrumb, currentCrumb);
    treeEl.appendChild(innerEl);

    const splitCrumb = new StubElement('button');
    splitCrumb.className = 'sb-fb-drill-crumb is-current';
    splitCrumb.dataset.drillNav = 'notes';
    splitCrumb.dataset.workspaceRoot = '1';
    splitCrumb.textContent = 'notes';
    splitTreeEl.appendChild(splitCrumb);

    hostEl.append(treeEl, splitTreeEl);
    const removed: string[] = [];
    const split: string[] = [];
    const ctrl = attachFileManagement({
      doc: doc as unknown as Document,
      hostEl: hostEl as unknown as HTMLElement,
      treeEl: treeEl as unknown as HTMLElement,
      splitTreeEl: splitTreeEl as unknown as HTMLElement,
      fileOp: async () => ({ paths: [] }),
      selection: new Set<string>(),
      activePath: () => '',
      render: () => {},
      reload: async () => {},
      isExpanded: () => true,
      expandDir: () => {},
      open: () => {},
      onSplitFolder: (p) => split.push(p),
      onRemoveWorkspaceFolder: (p) => removed.push(p),
      isDirGitTracked: () => false,
      onInitGit: () => {},
      nativeContextMenu,
    });
    const menuEl = hostEl.children.find((c) => c.classes.has('sb-fb-menu'))!;
    return { ctrl, homeCrumb, rootCrumb, ellipsisCrumb, currentCrumb, splitCrumb, menuEl, removed, split };
  };

  // Native VS Code mode
  const nat = makeFixture(true);
  nat.rootCrumb.dispatch('mousedown', { button: 2 });
  assert.deepEqual(JSON.parse(nat.rootCrumb.dataset.vscodeContext), {
    webviewSection: 'row',
    targetPath: 'specs',
    isDir: true,
    isRootDir: true,
    isGitTracked: false,
    multiSelect: false,
    preventDefaultContextMenuItems: true,
  });
  nat.currentCrumb.dispatch('mousedown', { button: 2 });
  assert.deepEqual(JSON.parse(nat.currentCrumb.dataset.vscodeContext), {
    webviewSection: 'row',
    targetPath: 'specs/auth',
    isDir: true,
    isGitTracked: false,
    multiSelect: false,
    preventDefaultContextMenuItems: true,
  });
  nat.splitCrumb.dispatch('mousedown', { button: 2 });
  assert.equal(JSON.parse(nat.splitCrumb.dataset.vscodeContext).targetPath, 'notes');
  assert.equal(JSON.parse(nat.splitCrumb.dataset.vscodeContext).isRootDir, true);

  // Home and ellipsis crumbs are not treated as folder rows.
  nat.homeCrumb.dispatch('mousedown', { button: 2 });
  assert.equal(nat.homeCrumb.dataset.vscodeContext, undefined);
  nat.ellipsisCrumb.dispatch('mousedown', { button: 2 });
  assert.equal(nat.ellipsisCrumb.dataset.vscodeContext, undefined);

  // runMenuAction resolves breadcrumb folders even when absent from visibleRows().
  nat.ctrl.runMenuAction('removeWorkspaceFolder', 'specs');
  nat.ctrl.runMenuAction('splitFolder', 'specs/auth');
  nat.ctrl.runMenuAction('splitFolder', 'notes');
  assert.deepEqual(nat.removed, ['specs']);
  assert.deepEqual(nat.split, ['specs/auth', 'notes']);

  // Non-native web menu mode
  const web = makeFixture(false);
  web.homeCrumb.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(web.menuEl.hidden, true);
  web.rootCrumb.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(web.menuEl.hidden, false);
  const rootSubLabels = web.menuEl.querySelector('.sb-fb-menu-sub')!.children.map(
    (c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? ''
  );
  assert.deepEqual(rootSubLabels, ['Turn on Version History', 'Remove Folder from Workspace']);
});

test('split-pane rows support reveal, other menu actions, selection sync, empty-space targetDir, and focus restore', async () => {
  const { attachFileManagement } = await import('../src/ui/fileManage.ts');
  const makeFixture = (nativeContextMenu: boolean) => {
    const doc = {
      activeElement: null as StubElement | null,
      defaultView: { addEventListener: () => {} },
      createElement: (tag: string) => new StubElement(tag),
      addEventListener: () => {},
    };
    const hostEl = new StubElement('div');
    const treeEl = new StubElement('div');
    const mainInner = new StubElement('div');
    mainInner.className = 'sb-tree-inner';
    treeEl.appendChild(mainInner);

    const splitTreeEl = new StubElement('div');
    const splitInner = new StubElement('div');
    splitInner.className = 'sb-tree-inner';
    const splitFile = new StubElement('div');
    splitFile.className = 'sb-tree-item';
    splitFile.dataset.openPath = 'notes/spec.md';
    const splitFileLabel = new StubElement('span');
    splitFileLabel.className = 'sb-tree-item-label';
    splitFileLabel.textContent = 'spec.md';
    splitFile.appendChild(splitFileLabel);
    splitInner.appendChild(splitFile);
    splitTreeEl.appendChild(splitInner);
    hostEl.append(treeEl, splitTreeEl);

    const ops: unknown[] = [];
    const ctrl = attachFileManagement({
      doc: doc as unknown as Document,
      hostEl: hostEl as unknown as HTMLElement,
      treeEl: treeEl as unknown as HTMLElement,
      splitTreeEl: splitTreeEl as unknown as HTMLElement,
      getSplitDir: () => 'notes',
      fileOp: async (op) => {
        ops.push(op);
        return { paths: [] };
      },
      selection: new Set<string>(),
      activePath: () => '',
      render: () => {},
      reload: async () => {},
      isExpanded: () => true,
      expandDir: () => {},
      open: () => {},
      nativeContextMenu,
    });
    const menuEl = hostEl.children.find((c) => c.classes.has('sb-fb-menu'))!;
    return { ctrl, doc, treeEl, splitTreeEl, splitInner, splitFile, menuEl, ops };
  };

  // Native mode: right-click on split-pane file row highlights it and routes reveal.
  const nat = makeFixture(true);
  nat.splitFile.dispatch('mousedown', { button: 2 });
  assert.equal(nat.splitFile.classes.has('is-selected'), true);
  assert.equal(nat.splitFile.attrs.get('aria-selected'), 'true');
  nat.ctrl.runMenuAction('reveal', 'notes/spec.md');
  assert.deepEqual(nat.ops, [{ op: 'reveal', path: 'notes/spec.md' }]);

  // Empty-space right-click in split pane targets splitDir ('notes') for paste and newFile.
  nat.splitTreeEl.dispatch('mousedown', { button: 2 });
  nat.ctrl.runMenuAction('paste', null);
  assert.deepEqual(nat.ops[1], { op: 'paste', targetDir: 'notes' });
  nat.ctrl.runMenuAction('newFile', null);
  assert.equal(nat.ctrl.isEditing(), true);
  assert.equal(nat.splitInner.firstElementChild?.classes.has('sb-fb-new-row'), true);

  // Web mode: Escape restores focus to the triggering split-pane row.
  const web = makeFixture(false);
  web.splitFile.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(web.menuEl.hidden, false);
  web.splitFile.focused = false;
  web.menuEl.dispatch('keydown', { key: 'Escape' });
  assert.equal(web.menuEl.hidden, true);
  assert.equal(web.splitFile.focused, true);
});






type Harness = Awaited<ReturnType<typeof createTreeHarness>>;
const menuLabels = (h: Harness) => h.menuEl.children.map((c) => c.querySelector('.sb-fb-menu-label')?.textContent ?? '');
const specsItem = (h: Harness) => h.menuEl.children.find((c) => c.dataset.specsItem !== undefined);
const openDirMenu = (h: Harness) => h.dirRow.dispatch('contextmenu', { clientX: 10, clientY: 10 });
// The stub does not parse text, so each test reads the label that the code writes.
test('folder menu shows the specs row for each state', async () => {
  for (const [state, label] of [
    ['open', 'Open as Specs'],
    ['showAll', 'Show All Specs'],
    ['look', 'Look for Specs'],
    ['failed', 'Look for Specs Again'],
    ['looking', 'Looking for specs…'],
    [null, ''],
  ] as const) {
    const h = await createTreeHarness(false, false, undefined, undefined, { specsMenu: () => state });
    openDirMenu(h);
    if (!state) {
      assert.equal(specsItem(h), undefined, 'no clues: no option');
      continue;
    }
    const item = specsItem(h)!;
    assert.equal(item.querySelector('.sb-fb-menu-label')!.textContent, label);
    assert.equal(item.getAttribute('aria-disabled'), state === 'looking' ? 'true' : null);
    item.dispatch('click');
    assert.deepEqual(h.specsRun, state === 'looking' ? [] : [`${state} docs`]);
  }
});

test('the waiting row changes in place in the open menu', async () => {
  for (const [end, label] of [['open', 'Open as Specs'], [null, 'No specs found'], ['failed', 'Look for Specs Again']] as const) {
    let state: 'looking' | 'open' | 'failed' | null = 'looking';
    const h = await createTreeHarness(false, false, undefined, undefined, { specsMenu: () => state });
    openDirMenu(h);
    const index = h.menuEl.children.indexOf(specsItem(h)!);
    const count = menuLabels(h).length;
    h.ctrl.syncSpecsMenu();
    assert.equal(specsItem(h)!.dataset.specsItem, 'looking');
    state = end;
    h.ctrl.syncSpecsMenu();
    assert.equal(h.menuEl.hidden, false);
    assert.equal(menuLabels(h).length, count);
    assert.equal(h.menuEl.children[index].querySelector('.sb-fb-menu-label')!.textContent, label);
    assert.equal(h.menuEl.children[index].getAttribute('aria-disabled'), end === null ? 'true' : null);
  }
});

test('no split view entry while it is not available, and the native menu gets the specs state', async () => {
  const web = await createTreeHarness(false, false, undefined, undefined, { canSplit: false });
  openDirMenu(web);
  assert.ok(!menuLabels(web).includes('Open in Split View'));

  const native = await createTreeHarness(true, false, undefined, undefined, { specsMenu: () => 'open', canSplit: false });
  native.dirRow.dispatch('mousedown', { button: 2 });
  const context = JSON.parse(native.dirRow.dataset.vscodeContext);
  assert.equal(context.specsMenu, 'open');
  assert.equal(context.canSplit, false);
  native.ctrl.runMenuAction('openAsSpecs', 'docs');
  assert.deepEqual(native.specsRun, ['open docs']);
});

const copiedFile = {
  types: ['Files'],
  items: [
    {
      kind: 'file',
      webkitGetAsEntry: () => ({
        isFile: true,
        isDirectory: false,
        name: 'new.md',
        file: (ok: (f: File) => void) => ok(new File(['alpha'], 'new.md')),
      }),
    },
  ],
};
const importedInto = (targetDir: string) => ({
  op: 'import',
  targetDir,
  files: [{ name: 'new.md', base64: Buffer.from('alpha').toString('base64') }],
});
const settle = () => new Promise((r) => setTimeout(r, 20));

test('Ctrl+V leaves the key to the browser, and the paste event imports files copied on the computer', async () => {
  const h = await createTreeHarness(true);
  const key = h.fileA.dispatch('keydown', { key: 'v', ctrlKey: true });
  assert.deepEqual(key, { prevented: false, stopped: false });
  assert.deepEqual(h.ops, []);

  h.doc.activeElement = h.fileA;
  let stopped = 0;
  const pasted = h.docEvents.dispatch('paste', {
    clipboardData: copiedFile,
    stopImmediatePropagation: () => { stopped++; },
  });
  await settle();
  assert.equal(pasted.prevented, true);
  assert.equal(stopped, 1, 'the open document must not get the paste too');
  assert.deepEqual(h.ops, [importedInto('docs')]);
});

test('paste without copied files pastes the items copied in the list', async () => {
  const h = await createTreeHarness(true);
  h.doc.activeElement = h.dirRow;
  // A screenshot has a loose image file without an entry.
  const picture = {
    types: ['Files'],
    items: [{ kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => new File(['x'], 'image.png') }],
  };
  for (const clipboardData of [{ types: ['text/plain'], items: [] }, picture]) {
    h.docEvents.dispatch('paste', { clipboardData, stopImmediatePropagation: () => {} });
  }
  await settle();
  assert.deepEqual(h.ops, [{ op: 'paste', targetDir: 'docs' }, { op: 'paste', targetDir: 'docs' }]);
});

test('paste outside the file list or in a text box is left alone', async () => {
  for (const native of [true, false]) {
    const h = await createTreeHarness(native);
    const input = h.doc.createElement('input');
    h.hostEl.append(input);
    // In the full app, focus on the page itself belongs to the open document.
    for (const active of [input, h.doc.createElement('div'), ...(native ? [] : [null])]) {
      h.doc.activeElement = active;
      assert.equal(h.docEvents.dispatch('paste', { clipboardData: copiedFile }).prevented, false);
    }
    await settle();
    assert.deepEqual(h.ops, []);
  }
});

test('menu Paste imports copied files into the clicked folder when the host allows it', async () => {
  const h = await createTreeHarness(true);
  h.doc.execCommand = (command: string) => {
    assert.equal(command, 'paste');
    assert.equal(h.docEvents.dispatch('beforepaste').prevented, true);
    h.docEvents.dispatch('paste', { clipboardData: copiedFile, stopImmediatePropagation: () => {} });
    return true;
  };
  h.ctrl.runMenuAction('paste', 'docs');
  await settle();
  assert.deepEqual(h.ops, [importedInto('docs')]);
});

test('destroy stops the page from answering a paste', async () => {
  const h = await createTreeHarness(false);
  const paste = () => {
    h.doc.activeElement = h.fileA;
    h.docEvents.dispatch('paste', { stopImmediatePropagation() {} });
  };
  paste();
  assert.deepEqual(h.ops, [{ op: 'paste', targetDir: 'docs' }]);
  h.ctrl.destroy();
  paste();
  assert.equal(h.ops.length, 1);
  assert.equal(h.hostEl.children.includes(h.menuEl), false);
});

test('a right-click on empty space creates in the folder of that column', async () => {
  const h = await createTreeHarness(false, false, undefined, undefined, { dirAt: () => 'docs/empty' });
  h.innerEl.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(h.menuEl.hidden, false);
  h.ctrl.runMenuAction('addFiles', null);
  assert.deepEqual(h.ops, [{ op: 'pickImport', targetDir: 'docs/empty' }]);
});

test('Rename from the menu works when the list was drawn again while the menu was open', async () => {
  const h = await createTreeHarness(false);
  h.fileA.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  const fresh = new StubElement('div');
  fresh.className = h.fileA.className;
  fresh.dataset.openPath = 'docs/a.md';
  const label = new StubElement('span');
  label.className = 'sb-tree-item-label';
  fresh.appendChild(label);
  h.fileA.replaceWith(fresh);
  Object.assign(h.fileA, { isConnected: false });

  const rename = h.menuEl
    .querySelectorAll('.sb-tree-item-label, .sb-fb-menu-label')
    .find((el) => el.textContent.startsWith('Rename'));
  let item: StubElement = rename!;
  while (!item.listeners.has('click')) item = item.parentElement!;
  item.dispatch('click');
  assert.equal(label.children[0]?.value, 'a.md');
});
