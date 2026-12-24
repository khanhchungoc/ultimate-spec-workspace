import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLevels, type LevelChoices, type LevelRow } from '../src/specClues.ts';
import type { SpecItem } from '../src/specBoard.ts';
import { showSpecLevels, type LevelsMode } from '../src/ui/specLevels.ts';

/** Just enough of the DOM for the window. */
class Node {
  children: Node[] = [];
  parent: Node | null = null;
  attrs: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  className = '';
  textContent = '';
  value = '';
  id = '';
  type = '';
  placeholder = '';
  hidden = false;
  disabled = false;
  title = '';
  innerHTML = '';
  tabIndex = 0;
  style = { position: '', paddingLeft: '' };
  tag: string;
  ownerDocument: Doc;
  constructor(tag: string, ownerDocument: Doc) {
    this.tag = tag;
    this.ownerDocument = ownerDocument;
  }
  append(...nodes: Node[]) { for (const node of nodes) this.appendChild(node); }
  appendChild(node: Node) { node.parent = this; this.children.push(node); return node; }
  remove() { this.parent!.children.splice(this.parent!.children.indexOf(this), 1); this.parent = null; }
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  fire(type: string, event: Record<string, unknown> = {}) {
    const e = { target: this, preventDefault: () => {}, stopPropagation: () => {}, ...event };
    for (let node: Node | null = this; node; node = node.parent) for (const fn of node.listeners[type] ?? []) fn(e);
  }
  focus() { this.ownerDocument.activeElement = this; }
  get isConnected(): boolean { return true; }
  all(): Node[] { return [this, ...this.children.flatMap((child) => child.all())]; }
}
class Doc {
  activeElement: Node | null = null;
  defaultView = { getComputedStyle: () => ({ position: 'relative' }) };
  createElement(tag: string) { return new Node(tag, this); }
}

const row = (folder: string, more: Partial<LevelRow> = {}): LevelRow =>
  ({ folder, files: 2, examples: ['a.md', 'b.md'], guess: 'story', saved: null, ...more });
const itemsFor = (choices: LevelChoices): SpecItem[] =>
  Object.values(choices).flatMap((level) => (level === 'ignore' || level === 'auto' ? [] : [{ level } as SpecItem]));
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

async function open(rows: LevelRow[], mode: LevelsMode = 'ask') {
  const doc = new Doc();
  const host = doc.createElement('div');
  const opener = doc.createElement('button');
  opener.focus();
  const answer = showSpecLevels(host as unknown as HTMLElement, { rows, mode, count: async (c) => itemsFor(c) });
  await settle();
  const find = (cls: string) => host.all().filter((node) => node.className.includes(cls));
  const [cancel, ok] = find('sb-dialog-btn');
  return {
    doc, opener, answer, cancel, ok, host,
    selects: find('sb-levels-select'),
    status: () => find('sb-levels-count')[0].textContent,
    pick(i: number, value: string) {
      const select = find('sb-levels-select')[i];
      select.value = value;
      select.fire('change');
    },
  };
}

test('the guess is filled in, the count follows the choices, and submit gives them', async () => {
  const w = await open([row('a', { guess: 'epic' }), row('b<img>')]);
  assert.deepEqual(w.selects.map((s) => s.value), ['epic', 'story']);
  assert.equal(w.status(), '1 epic, 1 story');
  assert.equal(w.doc.activeElement, w.selects[0]);
  // Names are text, not HTML.
  assert.ok(w.host.all().some((node) => node.textContent === 'b<img>'));
  w.pick(0, 'story');
  w.selects[0].fire('keydown', { key: 'Enter' });
  assert.deepEqual(await w.answer, { choices: { a: 'story', 'b<img>': 'story' }, found: 2 });
  assert.equal(w.host.children.length, 0);
  assert.equal(w.doc.activeElement, w.opener);
});

test('Cancel and Escape give nothing and return the focus', async () => {
  for (const act of [(w: Awaited<ReturnType<typeof open>>) => w.cancel.fire('click'), (w: Awaited<ReturnType<typeof open>>) => w.selects[0].fire('keydown', { key: 'Escape' })]) {
    const w = await open([row('a')]);
    act(w);
    assert.equal(await w.answer, null);
    assert.equal(w.doc.activeElement, w.opener);
  }
});

test('Tab stays in the window', async () => {
  const w = await open([row('a')]);
  const tab = (shiftKey = false) => (w.doc.activeElement as Node).fire('keydown', { key: 'Tab', shiftKey });
  tab();
  assert.equal(w.doc.activeElement, w.cancel);
  tab();
  tab();
  assert.equal(w.doc.activeElement, w.selects[0]);
  tab(true);
  assert.equal(w.doc.activeElement, w.ok);
  w.cancel.fire('click');
});

test('ignoring everything can be saved, and finding nothing cannot', async () => {
  const w = await open([row('a')]);
  w.pick(0, 'ignore');
  w.ok.fire('click');
  assert.equal(w.ok.textContent, 'Save');
  assert.deepEqual(await w.answer, { choices: { a: 'ignore' }, found: 0 });

  const doc = new Doc();
  const host = doc.createElement('div');
  void showSpecLevels(host as unknown as HTMLElement, { rows: [row('a')], mode: 'ask', count: async () => [] });
  await settle();
  const ok = host.all().filter((node) => node.className.includes('is-primary'))[0];
  assert.equal(ok.getAttribute('aria-disabled'), 'true');
  ok.fire('click');
  await settle();
  assert.equal(host.children.length, 1, 'still open');
  assert.ok(host.all().some((node) => node.textContent === 'No specs found with these choices.'));
});

test('Change levels shows the saved choices and can go back to automatic', async () => {
  const w = await open([row('a', { saved: 'epic' }), row('b')], 'change');
  assert.deepEqual(w.selects.map((s) => s.value), ['epic', 'auto']);
  assert.ok(w.host.all().some((node) => node.textContent === 'Automatic (stories)'));
  w.pick(0, 'auto');
  w.ok.fire('click');
  assert.deepEqual(await w.answer, { choices: { a: 'auto', b: 'auto' }, found: 0 });
});

test('a set-up starts an unknown folder as "Not specs", and many folders get a name filter', async () => {
  const rows = [row('a'), ...Array.from({ length: 20 }, (_, i) => row(`notes/n${i}`, { guess: null })), row('', { guess: null })];
  const w = await open(rows, 'setup');
  assert.deepEqual(w.selects.slice(0, 2).map((s) => s.value), ['story', 'auto']);
  const labels = (i: number) => w.selects[i].children.map((option) => option.textContent);
  assert.ok(labels(0).includes('Ignore'));
  assert.deepEqual(labels(1), ['Not specs', 'Initiatives', 'Epics', 'Features', 'Stories']);
  // The top-level files have no "Ignore", which would hide everything.
  assert.ok(!labels(21).includes('Ignore'));
  const filter = w.host.all().find((node) => node.className === 'sb-levels-filter')!;
  assert.equal(w.doc.activeElement, filter);
  filter.value = 'n1';
  filter.fire('input');
  const shown = w.host.all().filter((node) => node.className === 'sb-levels-row' && !node.hidden);
  assert.equal(shown.length, 11);
  w.ok.fire('click');
  const answer = (await w.answer)!;
  assert.equal(answer.choices.a, 'story');
  assert.equal(answer.choices['notes/n0'], 'auto');
  assert.deepEqual(mergeLevels(undefined, answer.choices), { a: 'story' });
});

test('a set-up with nothing chosen cannot be saved', async () => {
  const w = await open([row('notes', { guess: null })], 'setup');
  assert.equal(w.status(), 'Choose what a folder holds.');
  assert.equal(w.ok.getAttribute('aria-disabled'), 'true');
  w.pick(0, 'epic');
  w.ok.fire('click');
  assert.deepEqual(await w.answer, { choices: { notes: 'epic' }, found: 1 });
});

test('folders are a tree: short names, joined empty steps, arrows, and a filter that keeps the way', async () => {
  const w = await open([row('specs/epics', { guess: 'epic' }), row('specs/stories/draft'), row('specs/stories/done')], 'change');
  const items = () => w.host.all().filter((node) => /^sb-levels-(row|group)$/.test(node.className));
  const names = () => items().filter((node) => !node.hidden).map((node) => node.all().find((one) => one.className === 'sb-levels-folder')!.textContent);
  assert.deepEqual(names(), ['specs', 'epics', 'stories', 'done', 'draft']);
  const arrow = items()[2].all().find((node) => node.className === 'sb-levels-arrow')!;
  arrow.fire('click');
  assert.deepEqual(names(), ['specs', 'epics', 'stories']);
  assert.equal(arrow.getAttribute('aria-expanded'), 'false');
  w.cancel.fire('click');

  const many = await open([...Array.from({ length: 20 }, (_, i) => row(`docs/n${i}`, { guess: null })), row('a/b/c/story')], 'setup');
  const filter = many.host.all().find((node) => node.className === 'sb-levels-filter')!;
  const shown = () => many.host.all().filter((node) => /^sb-levels-(row|group)$/.test(node.className) && !node.hidden);
  assert.equal(shown().length, 2, 'only the likely folder and the closed one');
  filter.value = 'n19';
  filter.fire('input');
  assert.equal(shown().length, 2, 'the match below its parent');
  many.cancel.fire('click');
});
