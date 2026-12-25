import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem } from '../src/specBoard.ts';
import type { LevelChoices, LevelRow } from '../src/specClues.ts';
import {
  buildSpecFolderNodes,
  createSpecFoldersPage,
  findIgnoredAncestor,
  formatAutoOptionLabel,
  initialFolderChoice,
  summarizeSpecCounts,
} from '../src/ui/specFoldersPage.ts';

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
    // Build minimal queryable skeleton for the specFoldersPage template.
    if (html.includes('sb-sfp-form')) {
      const form = this.ownerDocument.createElement('form');
      form.className = 'sb-sfp-form';
      const steps = [1, 2, 3].map((n) => {
        const b = this.ownerDocument.createElement('button');
        b.className = 'sb-sfp-step';
        b.dataset.sfpStep = String(n);
        return b;
      });
      const panels = [1, 2, 3].map((n) => {
        const p = this.ownerDocument.createElement('div');
        p.className = 'sb-sfp-panel';
        p.dataset.sfpPanel = String(n);
        return p;
      });
      const autoSwitch = this.ownerDocument.createElement('button');
      autoSwitch.className = 'sb-sfp-switch';
      const autoNote = this.ownerDocument.createElement('p');
      autoNote.className = 'sb-sfp-auto-note';
      const templatesWrap = this.ownerDocument.createElement('div');
      templatesWrap.className = 'sb-sfp-templates-wrap';
      const review = this.ownerDocument.createElement('div');
      review.className = 'sb-sfp-review';
      const filter = this.ownerDocument.createElement('input');
      filter.className = 'sb-page-search-input sb-sfp-filter';
      const clear = this.ownerDocument.createElement('button');
      clear.className = 'sb-icon-btn is-sm sb-sfp-filter-clear';
      clear.hidden = true;
      const tabs = ['all', 'active', 'modified'].map((tab) => {
        const b = this.ownerDocument.createElement('button');
        b.className = 'sb-seg-btn';
        b.dataset.sfpTab = tab;
        return b;
      });
      const expand = this.ownerDocument.createElement('button');
      expand.className = 'sb-btn sb-btn-compact sb-sfp-expand-toggle';
      const tree = this.ownerDocument.createElement('ul');
      tree.className = 'sb-sfp-tree';
      const empty = this.ownerDocument.createElement('p');
      empty.className = 'sb-sfp-empty';
      const status = this.ownerDocument.createElement('span');
      status.className = 'sb-sfp-preview-status';
      const previewBody = this.ownerDocument.createElement('div');
      previewBody.className = 'sb-sfp-preview-body';
      const summary = this.ownerDocument.createElement('span');
      summary.className = 'sb-sfp-rules-summary';
      const resetAll = this.ownerDocument.createElement('button');
      resetAll.className = 'sb-btn sb-btn-compact sb-sfp-reset-all';
      resetAll.hidden = true;
      const cancel = this.ownerDocument.createElement('button');
      cancel.className = 'sb-btn sb-sfp-cancel';
      const save = this.ownerDocument.createElement('button');
      save.className = 'sb-btn sb-sfp-save';
      form.append(
        ...steps,
        ...panels,
        autoSwitch,
        autoNote,
        templatesWrap,
        review,
        filter,
        clear,
        ...tabs,
        expand,
        tree,
        empty,
        status,
        previewBody,
        summary,
        resetAll,
        cancel,
        save
      );
      this.appendChild(form);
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
  addEventListener(type: string, fn: (e: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    const e = { target: this, preventDefault: () => {}, stopPropagation: () => {}, ...event };
    for (const fn of this.listeners[type] ?? []) fn(e);
  }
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
    if (sel === '[data-sfp-tab]') return this.all().filter((n) => 'sfpTab' in n.dataset);
    if (sel === '[data-sfp-step]') return this.all().filter((n) => 'sfpStep' in n.dataset);
    if (sel === '[data-sfp-panel]') return this.all().filter((n) => 'sfpPanel' in n.dataset);
    if (sel === '[data-sfp-goto]') return this.all().filter((n) => 'sfpGoto' in n.dataset);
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
    rows: [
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
