import test from 'node:test';
import assert from 'node:assert/strict';
import type { StatusRow } from '../src/specBoard.ts';
import { showSpecColumns } from '../src/ui/specColumns.ts';

/** Just enough of the DOM for the window. */
class Node {
  children: Node[] = [];
  parent: Node | null = null;
  attrs: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  className = '';
  textContent = '';
  id = '';
  type = '';
  hidden = false;
  draggable = false;
  innerHTML = '';
  tabIndex = 0;
  style = { position: '' };
  tag: string;
  ownerDocument: Doc;
  constructor(tag: string, ownerDocument: Doc) {
    this.tag = tag;
    this.ownerDocument = ownerDocument;
  }
  append(...nodes: Node[]) { for (const node of nodes) this.appendChild(node); }
  appendChild(node: Node) { if (node.parent) node.remove(); node.parent = this; this.children.push(node); return node; }
  remove() { this.parent!.children.splice(this.parent!.children.indexOf(this), 1); this.parent = null; }
  contains(node: Node | null): boolean { return !!node && this.all().includes(node); }
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  fire(type: string, event: Record<string, unknown> = {}) {
    let prevented = false;
    const e = { target: this, preventDefault: () => { prevented = true; }, stopPropagation: () => {}, ...event };
    for (let node: Node | null = this; node; node = node.parent) for (const fn of node.listeners[type] ?? []) fn(e);
    return prevented;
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

const row = (key: string, column: StatusRow['column'], more: Partial<StatusRow> = {}): StatusRow =>
  ({ key, label: key, count: 1, column, fallback: column, ...more });
const ROWS = [row('draft', 'open'), row('qapassed', null, { label: 'QA Passed', count: 4 }), row('done', 'closed')];

function open(rows: StatusRow[] = ROWS) {
  const doc = new Doc();
  const host = doc.createElement('div');
  const opener = doc.createElement('button');
  opener.focus();
  const answer = showSpecColumns(host as unknown as HTMLElement, rows);
  const all = () => host.all();
  const button = (text: string) => all().find((node) => node.tag === 'button' && node.textContent === text)!;
  const area = (column: string) => all().find((node) => node.getAttribute('data-column') === column)!;
  const status = (key: string) => all().find((node) => node.getAttribute('data-status') === key)!;
  const inArea = (column: string) => area(column).all().flatMap((node) => node.getAttribute('data-status') ?? []);
  const said = () => all().find((node) => node.getAttribute('aria-live') === 'polite')!.textContent;
  return { doc, host, opener, answer, all, button, area, status, inArea, said };
}

test('statuses start in their areas as text with a count, and Save gives every column', async () => {
  const w = open();
  assert.deepEqual(['none', 'open', 'progress', 'closed'].map(w.inArea), [['qapassed'], ['draft'], [], ['done']]);
  assert.equal(w.status('qapassed').textContent, 'QA Passed (4)');
  assert.equal(w.doc.activeElement, w.status('qapassed'));
  w.button('Save').fire('click');
  assert.deepEqual(await w.answer, { columns: { draft: 'open', qapassed: null, done: 'closed' }, reset: false });
  assert.equal(w.host.children.length, 0);
  assert.equal(w.doc.activeElement, w.opener);
});

test('the arrow keys move a status, stop at the ends, and keep the focus on it', () => {
  const w = open();
  const chip = w.status('qapassed');
  chip.fire('keydown', { key: 'ArrowLeft' });
  assert.deepEqual(w.inArea('none'), ['qapassed']);
  chip.fire('keydown', { key: 'ArrowRight' });
  chip.fire('keydown', { key: 'ArrowRight' });
  assert.deepEqual(w.inArea('progress'), ['qapassed']);
  assert.equal(w.said(), 'QA Passed moved to In progress');
  assert.equal(w.doc.activeElement, chip);
});

test('a click selects a status, and a click on another area moves it there', () => {
  const w = open();
  const chip = w.status('qapassed');
  chip.fire('click');
  assert.equal(chip.getAttribute('aria-pressed'), 'true');
  chip.fire('click');
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  chip.fire('click');
  w.area('progress').fire('click');
  assert.deepEqual(w.inArea('progress'), ['qapassed']);
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  assert.equal(w.doc.activeElement, chip);
  // A status in another area is a place too. In the same area it takes the selection.
  chip.fire('click');
  w.status('done').fire('click');
  assert.deepEqual(w.inArea('closed'), ['qapassed', 'done']);
  chip.fire('click');
  w.status('done').fire('click');
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  assert.equal(w.status('done').getAttribute('aria-pressed'), 'true');
});

test('drag and drop moves a status, and a drag from elsewhere does nothing', () => {
  const w = open();
  const target = w.area('closed');
  assert.equal(target.fire('dragover'), false);
  target.fire('drop');
  assert.deepEqual(w.inArea('closed'), ['done']);
  const chip = w.status('draft');
  chip.fire('dragstart', { dataTransfer: { setData: () => {} } });
  assert.equal(target.fire('dragover'), true);
  assert.equal(target.getAttribute('data-over'), 'true');
  target.fire('drop');
  assert.deepEqual(w.inArea('closed'), ['draft', 'done']);
  assert.equal(target.getAttribute('data-over'), 'false');
  assert.equal(w.said(), 'draft moved to Closed');
});

test('Cancel, Escape and a click outside give nothing', async () => {
  for (const act of [
    (w: ReturnType<typeof open>) => w.button('Cancel').fire('click'),
    (w: ReturnType<typeof open>) => { w.status('draft').fire('click'); w.status('draft').fire('keydown', { key: 'Escape' }); },
    (w: ReturnType<typeof open>) => w.host.children[0].fire('mousedown'),
  ]) {
    const w = open();
    act(w);
    assert.equal(await w.answer, null);
    assert.equal(w.doc.activeElement, w.opener);
  }
});

test('Reset to defaults waits for Save, and later moves still count', async () => {
  const w = open([row('draft', 'closed', { fallback: 'open' }), row('odd', 'closed', { fallback: null })]);
  w.button('Reset to defaults').fire('click');
  assert.equal(w.host.children.length, 1);
  assert.deepEqual([w.inArea('open'), w.inArea('none')], [['draft'], ['odd']]);
  w.status('draft').fire('keydown', { key: 'ArrowRight' });
  w.button('Save').fire('click');
  assert.deepEqual(await w.answer, { columns: { draft: 'progress', odd: null }, reset: true });
});

test('Tab stays in the window', () => {
  const w = open([row('draft', 'open')]);
  const tab = (shiftKey = false) => w.doc.activeElement!.fire('keydown', { key: 'Tab', shiftKey });
  tab(true);
  assert.equal(w.doc.activeElement, w.button('Save'));
  tab();
  assert.equal(w.doc.activeElement, w.status('draft'));
  w.button('Cancel').fire('click');
});

test('a name with HTML is text only', () => {
  const w = open([row('x', 'open', { label: '<img src=x>' })]);
  assert.equal(w.status('x').textContent, '<img src=x> (1)');
  assert.ok(w.all().every((node) => !node.innerHTML.includes('<img')));
});

test('every area is there when empty, and without statuses the window says so', async () => {
  const w = open([row('draft', 'open')]);
  for (const column of ['none', 'open', 'progress', 'closed']) {
    const empty = w.area(column).all().find((node) => node.textContent === 'No statuses.')!;
    assert.equal(empty.hidden, column === 'open');
  }
  const none = open([]);
  assert.ok(none.all().some((node) => node.textContent === 'No statuses found in these specs.'));
  assert.equal(none.all().filter((node) => node.getAttribute('data-column')).length, 0);
  assert.equal(none.doc.activeElement, none.button('Cancel'));
  none.button('Reset to defaults').fire('click');
  none.button('Save').fire('click');
  assert.deepEqual(await none.answer, { columns: {}, reset: true });
});
