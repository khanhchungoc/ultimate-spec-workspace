import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePinnedSpecs } from '../../shared/src/specPins.ts';
import type { StorageAdapter } from '../src/adapter.ts';
import type { SpecItem } from '../src/specBoard.ts';
import type { LevelChoices, LevelRow } from '../src/specClues.ts';
import type { SpecSource } from '../src/specSource.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createSpecConfigFile } from '../src/ui/specConfigFile.ts';
import { createSpecFoldersView } from '../src/ui/specFoldersView.ts';
import {
  buildSpecFolderNodes,
  findIgnoredAncestor,
  formatAutoOptionLabel,
  initialFolderChoice,
} from '../src/ui/specFolderTree.ts';
import { createSpecFoldersPage, summarizeSpecCounts } from '../src/ui/specFoldersPage.ts';

class FakeNode {
  children: FakeNode[] = [];
  parentElement: FakeNode | null = null;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  className = '';
  textContent = '';
  value = '';
  id = '';
  type = '';
  hidden = false;
  checked = false;
  disabled = false;
  title = '';
  style = { paddingInlineStart: '' };
  tag: string;
  ownerDocument: FakeDoc;
  private _innerHTML = '';

  constructor(tag: string, ownerDocument: FakeDoc) {
    this.tag = tag.toLowerCase();
    this.ownerDocument = ownerDocument;
  }

  get classList() {
    const tokens = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (c: string) => {
        const s = new Set(tokens());
        s.add(c);
        this.className = [...s].join(' ');
      },
      remove: (c: string) => {
        const s = new Set(tokens());
        s.delete(c);
        this.className = [...s].join(' ');
      },
      toggle: (c: string, force?: boolean) => {
        const s = new Set(tokens());
        const on = force ?? !s.has(c);
        if (on) s.add(c);
        else s.delete(c);
        this.className = [...s].join(' ');
        return on;
      },
      contains: (c: string) => tokens().includes(c),
    };
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    if (!html) return;
    // Build minimal queryable skeletons for the templates of the page and of its folder list.
    const make = (tag: string, className: string) => {
      const el = this.ownerDocument.createElement(tag);
      el.className = className;
      return el;
    };
    if (html.includes('class="sb-sfp-form"')) {
      const form = make('form', 'sb-sfp-form');
      const offer = make('div', 'sb-sfp-offer');
      offer.hidden = true;
      const autoMode = make('input', 'sb-sfp-mode-auto');
      const examplesMode = make('input', 'sb-sfp-mode-examples');
      const templatesWrap = make('div', 'sb-sfp-templates-wrap');
      const status = this.ownerDocument.createElement('span');
      status.className = 'sb-sfp-preview-status';
      const previewBody = this.ownerDocument.createElement('div');
      previewBody.className = 'sb-sfp-preview-body';
      const resetAll = this.ownerDocument.createElement('button');
      resetAll.className = 'sb-btn sb-btn-compact sb-sfp-reset-all';
      resetAll.hidden = true;
      const cancel = this.ownerDocument.createElement('button');
      cancel.className = 'sb-btn sb-sfp-cancel';
      const save = this.ownerDocument.createElement('button');
      save.className = 'sb-btn sb-sfp-save';
      form.append(
        autoMode,
        examplesMode,
        templatesWrap,
        offer,
        make('div', 'sb-sfp-scope-wrap'),
        make('div', 'sb-sfp-link'),
        make('details', 'sb-sfp-exceptions'),
        status,
        previewBody,
        resetAll,
        cancel,
        save
      );
      this.appendChild(form);
    }
    if (html.includes('class="sb-sfp-tree"')) {
      this.append(
        make('span', 'sb-sfp-exceptions-count'),
        make('p', 'sb-sfp-folders-hint'),
        make('search', 'sb-sfp-toolbar'),
        make('input', 'sb-sfp-filter'),
        make('button', 'sb-sfp-filter-clear'),
        make('button', 'sb-sfp-expand-toggle'),
        make('ul', 'sb-sfp-tree'),
        make('p', 'sb-sfp-empty')
      );
    }
  }

  append(...nodes: FakeNode[]) {
    for (const n of nodes) this.appendChild(n);
  }
  appendChild(node: FakeNode) {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  setAttribute(name: string, value: string) {
    this.attrs[name] = value;
  }
  getAttribute(name: string) {
    return this.attrs[name] ?? null;
  }
  removeAttribute(name: string) {
    delete this.attrs[name];
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    const e = { target: this, preventDefault: () => {}, stopPropagation: () => {}, ...event };
    for (const fn of this.listeners[type] ?? []) fn(e);
  }
  scrollIntoView() {}
  focus() {
    this.ownerDocument.activeElement = this;
  }
  all(): FakeNode[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  querySelector(sel: string): FakeNode | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(sel: string): FakeNode[] {
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      return this.all().filter((n) => n.classList.contains(cls));
    }
    if (sel === '[data-sfp-count]') return this.all().filter((n) => 'sfpCount' in n.dataset);
    return [];
  }
}

class FakeDoc {
  activeElement: FakeNode | null = null;
  createElement(tag: string) {
    return new FakeNode(tag, this);
  }
}

const row = (folder: string, more: Partial<LevelRow> = {}): LevelRow => ({
  folder,
  files: 2,
  examples: ['a.md', 'b.md'],
  guess: 'epic',
  saved: null,
  ...more,
});

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

test('buildSpecFolderNodes builds hierarchy and joins single-child empty parents', () => {
  const nodes = buildSpecFolderNodes([
    row('proj/sub/epics', { guess: 'epic' }),
    row('proj/sub/stories', { guess: 'story' }),
    row('', { guess: null }),
  ]);
  assert.deepEqual(
    nodes.map((n) => [n.path, n.name, n.depth, Boolean(n.row)]),
    [
      ['proj/sub', 'proj/sub', 0, false],
      ['proj/sub/epics', 'epics', 1, true],
      ['proj/sub/stories', 'stories', 1, true],
      ['', 'Top-level files', 0, true],
    ]
  );
  assert.equal(formatAutoOptionLabel(null), 'Automatic');
  assert.equal(formatAutoOptionLabel(row('a', { guess: 'epic' })), 'Automatic (Epics)');
  assert.equal(formatAutoOptionLabel(row('a', { guess: null })), 'Automatic (not specs)');
  assert.equal(initialFolderChoice(nodes[0], 'change'), 'auto');
  assert.equal(initialFolderChoice(nodes[1], 'ask'), 'epic');
  assert.deepEqual(
    summarizeSpecCounts([{ level: 'story' }, { level: 'epic' }, { level: 'story' }]),
    [
      { level: 'epic', count: 1 },
      { level: 'story', count: 2 },
    ]
  );
});

test('findIgnoredAncestor finds the nearest ignored parent folder', () => {
  const nodes = buildSpecFolderNodes([
    row('org/team/epics'),
    row('org/team/stories'),
  ]);
  const [group, epics] = nodes;
  assert.equal(findIgnoredAncestor(epics, () => 'auto'), null);
  assert.equal(findIgnoredAncestor(epics, (p) => (p === 'org/team' ? 'ignore' : 'auto')), group);
});

test('parent container folders can be ignored, cascade to children, and reset back to Automatic', async () => {
  const doc = new FakeDoc();
  const host = doc.createElement('div');
  let saved: { choices: LevelChoices; autoDetect: boolean; found: number } | null = null;
  let canceled = false;

  const ctrl = createSpecFoldersPage(host as unknown as HTMLElement, {
    rows: () => [
      row('test/epics', { guess: 'epic' }),
      row('test/stories', { guess: 'story' }),
    ],
    mode: 'change',
    dir: '',
    preview: async (draft) => {
      if (draft.choices.test === 'ignore') return [];
      const items: SpecItem[] = [];
      if (draft.choices['test/epics'] !== 'ignore') items.push({ key: '1', title: 'OMS Epic', level: 'epic', path: 'test/epics/a.md' } as SpecItem);
      if (draft.choices['test/stories'] !== 'ignore') items.push({ key: '2', title: 'Checkout Story', level: 'story', path: 'test/stories/b.md' } as SpecItem);
      return items;
    },
    onSave: (draft, found) => {
      saved = { choices: draft.choices, autoDetect: draft.autoDetect, found };
    },
    onCancel: () => {
      canceled = true;
    },
  });

  await settle();
  const selects = host.querySelectorAll('.sb-sfp-select');
  const rows = host.querySelectorAll('.sb-sfp-row');
  assert.equal(selects.length, 3, 'parent group folder and both leaf folders have selects');
  assert.equal(host.querySelector('.sb-sfp-preview-status')!.textContent, '2 specs');
  assert.match(host.querySelector('.sb-sfp-preview-body')!.innerHTML, /OMS Epic/);

  // Ignore the parent group folder `test`.
  selects[0].value = 'ignore';
  selects[0].fire('change');
  assert.equal(rows[1].classList.contains('is-inherited-ignore'), true);
  assert.equal(selects[1].disabled, true);
  assert.equal(rows[2].classList.contains('is-inherited-ignore'), true);
  assert.equal(selects[2].disabled, true);
  assert.equal(host.querySelector('.sb-sfp-reset-all')!.hidden, false);

  // Reset all back to Automatic.
  host.querySelector('.sb-sfp-reset-all')!.fire('click');
  await settle();
  assert.equal(selects[0].value, 'auto');
  assert.equal(selects[1].disabled, false);
  assert.equal(host.querySelector('.sb-sfp-preview-status')!.textContent, '2 specs');

  // Set parent folder to ignore and submit.
  selects[0].value = 'ignore';
  selects[0].fire('change');
  host.querySelector('.sb-sfp-form')!.fire('submit');
  await settle(220);
  assert.deepEqual(saved, {
    choices: { test: 'ignore', 'test/epics': 'auto', 'test/stories': 'auto' },
    autoDetect: true,
    found: 0,
  });

  host.querySelector('.sb-sfp-cancel')!.fire('click');
  assert.equal(canceled, true);
  ctrl.destroy();
});

test('with examples, a folder can only be ignored, and its level comes back in Automatic', async () => {
  const doc = new FakeDoc();
  const host = doc.createElement('div');
  let last: LevelChoices = {};
  const ctrl = createSpecFoldersPage(host as unknown as HTMLElement, {
    rows: () => [row('specs/apis', { saved: 'initiative' }), row('')],
    mode: 'change',
    dir: '',
    preview: async (draft) => {
      last = draft.choices;
      return [];
    },
    onSave: () => {},
    onCancel: () => {},
  });
  const [apis, top] = host.querySelectorAll('.sb-sfp-select');
  assert.equal(apis.value, 'initiative');

  host.querySelector('.sb-sfp-mode-examples')!.fire('change');
  assert.deepEqual(apis.children.map((o) => o.textContent), ['Include', 'Ignore']);
  assert.equal(apis.value, 'auto');
  assert.equal(top.hidden, true);
  await settle();
  assert.match(host.querySelector('.sb-sfp-preview-body')!.innerHTML, /Choose an example/);

  apis.value = 'ignore';
  apis.fire('change');
  apis.value = 'auto';
  apis.fire('change');
  host.querySelector('.sb-sfp-mode-auto')!.fire('change');
  assert.equal(apis.value, 'initiative');
  await settle();
  assert.equal(last['specs/apis'], 'initiative');
  ctrl.destroy();
});

test('a folder that was dragged in can become the folder with all specs, and the choices of its folders stay', async () => {
  const doc = new FakeDoc();
  const host = doc.createElement('div');
  const all = [row('specs/apis', { guess: null }), row('notes', { guess: null })];
  let last: { dir: string; choices: LevelChoices } | null = null;
  const ctrl = createSpecFoldersPage(host as unknown as HTMLElement, {
    rows: (dir) => all.filter(({ folder }) => !dir || folder.startsWith(`${dir}/`)),
    mode: 'change',
    dir: '',
    pickOptions: () => [
      { path: 'specs', kind: 'folder' },
      { path: 'specs/apis', kind: 'folder' },
      { path: 'specs/apis/a.md', kind: 'file' },
    ],
    preview: async (draft) => {
      last = draft;
      return [];
    },
    onSave: () => {},
    onCancel: () => {},
  });
  const count = host.querySelector('.sb-sfp-exceptions-count')!;
  assert.equal(count.textContent, 'Optional');
  const apis = host.querySelectorAll('.sb-sfp-select')[1];
  apis.value = 'ignore';
  apis.fire('change');
  assert.equal(count.textContent, '1 folder set');

  const offer = host.querySelector('.sb-sfp-offer')!;
  const answers = () => offer.children.filter((el) => el.className === 'sb-btn').map((el) => el.textContent);
  ctrl.offer('unknown.md');
  assert.equal(offer.hidden, true);
  ctrl.offer('specs/apis/a.md');
  assert.deepEqual(answers(), ['Initiative', 'Epic', 'Feature', 'Story']);
  ctrl.offer('specs');
  assert.equal(answers().at(-1), 'Folder with all specs');
  offer.children.find((el) => el.textContent === 'Folder with all specs')!.fire('click');
  assert.equal(offer.hidden, true);
  await settle();
  assert.deepEqual(last!.choices, { 'specs/apis': 'ignore' });
  assert.equal(last!.dir, 'specs');

  // A dragged example turns the examples on.
  ctrl.offer('specs/apis');
  offer.children.find((el) => el.textContent === 'Epic')!.fire('click');
  await settle(220);
  assert.equal(host.querySelector('.sb-sfp-mode-examples')!.checked, true);
  ctrl.destroy();
});

test('Allow keeps the choices on the page, and the preview is made again', async () => {
  const doc = new FakeDoc();
  const host = doc.createElement('div');
  let allowed = false;
  let drafts = 0;
  let last: LevelChoices = {};
  const ctrl = createSpecFoldersPage(host as unknown as HTMLElement, {
    rows: () => [row('out/epics'), row('notes')],
    mode: 'change',
    dir: 'out',
    linkNote: () => ({ link: 'out', real: '/shared', allowed }),
    allowLink: async () => void (allowed = true),
    preview: async (draft) => {
      drafts++;
      last = draft.choices;
      return allowed ? [{ key: '1', title: 'Shared epic', level: 'epic', path: 'out/epics/a.md' } as SpecItem] : [];
    },
    onSave: () => {},
    onCancel: () => {},
  });
  await settle(220);
  const epics = host.querySelectorAll('.sb-sfp-select').at(-1)!;
  epics.value = 'ignore';
  epics.fire('change');
  const note = host.querySelector('.sb-sfp-link')!;
  note.children[1].fire('click');
  await settle(220);
  const before = drafts;
  assert.equal(ctrl.filesChanged(), true, 'the page is not made again');
  await settle(220);
  assert.equal(drafts, before + 1);
  assert.equal(host.querySelector('.sb-sfp-preview-status')!.textContent, '1 spec');
  assert.equal(last['out/epics'], 'ignore', 'the draft stays');
  assert.match(note.children[0].textContent, /Allowed on this computer/);
  ctrl.destroy();
});

test('a save of Spec folders keeps the pins of the team file', async () => {
  const doc = new FakeDoc();
  const docEl = doc.createElement('div');
  let file = 'autoDetect: true\npinned:\n  - epics/a.md\n';
  const adapter = {
    capabilities: {},
    readTextFile: async () => file,
    saveFile: async (_: string, content: string) => void (file = content),
  } as unknown as StorageAdapter;
  const view = createSpecFoldersView(createAppSession(), {
    adapter,
    docEl: docEl as unknown as HTMLElement,
    source: { files: () => [], clues: () => [], parsed: async () => [], preview: async () => [] } as unknown as SpecSource,
    configFile: createSpecConfigFile(adapter),
    items: () => [],
    failed: () => false,
    paths: async () => [],
    clearPage: () => undefined,
    loadFile: async () => undefined,
    flashStatus: () => undefined,
    scheduleStickyUpdate: () => undefined,
    saveSetting: () => undefined,
    showInFileList: () => undefined,
    refresh: async () => undefined,
    openBoard: () => undefined,
  });
  view.render();
  await settle(400);
  docEl.querySelector('.sb-sfp-form')!.fire('submit');
  await settle(400);
  view.destroy();
  assert.match(file, /^# Ultimate Spec Explorer/, 'the setup was written');
  assert.deepEqual(parsePinnedSpecs(file), ['epics/a.md']);
});
