import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showCommitDialog } from '../src/ui/commitDialog.ts';

class StubEl {
  tagName: string;
  className = '';
  id = '';
  htmlFor = '';
  type = '';
  rows = 0;
  placeholder = '';
  value = '';
  textContent = '';
  hidden = false;
  tabIndex = 0;
  style: Record<string, string> = {};
  attrs = new Map<string, string>();
  children: StubEl[] = [];
  parent: StubEl | null = null;
  listeners = new Map<string, Array<(e: unknown) => void>>();
  isConnected = true;
  focused = false;
  selected = false;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get ownerDocument() {
    return this._doc;
  }
  _doc!: StubDoc;

  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  append(...nodes: StubEl[]) {
    for (const n of nodes) this.appendChild(n);
  }
  appendChild(node: StubEl) {
    node.parent = this;
    this.children.push(node);
    return node;
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    const ev = {
      target: this,
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
    };
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  focus() {
    this.focused = true;
  }
  select() {
    this.selected = true;
  }
  find(pred: (el: StubEl) => boolean): StubEl | null {
    if (pred(this)) return this;
    for (const c of this.children) {
      const hit = c.find(pred);
      if (hit) return hit;
    }
    return null;
  }
}

class StubDoc {
  activeElement: StubEl | null = null;
  defaultView = {
    getComputedStyle: () => ({ position: 'relative' }),
  };
  listeners = new Map<string, Array<(e: unknown) => void>>();

  createElement(tag: string) {
    const el = new StubEl(tag);
    el._doc = this;
    return el;
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    this.listeners.set(type, arr.filter((f) => f !== fn));
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    const ev = {
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
    };
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
  }
}

test('showCommitDialog prefills message, validates empty input, and submits edited message', async () => {
  const doc = new StubDoc();
  const container = doc.createElement('div');

  const promise = showCommitDialog(container as unknown as HTMLElement, {
    initialMessage: 'Update auth.md',
    changeCount: 2,
  });

  const backdrop = container.children[0];
  assert.ok(backdrop);
  const textarea = backdrop.find((el) => el.className === 'sb-dialog-textarea')!;
  const errorEl = backdrop.find((el) => el.className === 'sb-dialog-error')!;
  const submitBtn = backdrop.find((el) => el.className.includes('is-primary'))!;

  assert.equal(textarea.value, 'Update auth.md');
  assert.equal(textarea.focused, true);
  assert.equal(textarea.selected, true);

  // Empty message shows validation error and keeps dialog open.
  textarea.value = '   ';
  submitBtn.dispatch('click');
  assert.equal(errorEl.hidden, false);
  assert.equal(textarea.getAttribute('aria-invalid'), 'true');
  assert.equal(container.children.length, 1);

  // Typing clears error and submitting returns trimmed message.
  textarea.value = '  Refine login flow  ';
  textarea.dispatch('input');
  assert.equal(errorEl.hidden, true);
  assert.equal(textarea.getAttribute('aria-invalid'), null);

  submitBtn.dispatch('click');
  assert.equal(await promise, 'Refine login flow');
  assert.equal(container.children.length, 0);
});

test('showCommitDialog cancels on Escape and resolves to null', async () => {
  const doc = new StubDoc();
  const container = doc.createElement('div');

  const promise = showCommitDialog(container as unknown as HTMLElement, {
    initialMessage: 'Update specs',
    changeCount: 1,
  });

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(await promise, null);
  assert.equal(container.children.length, 0);
});

test('showCommitDialog includes repoName in title and subtitle when provided', async () => {
  const doc = new StubDoc();
  const container = doc.createElement('div');

  const promise = showCommitDialog(container as unknown as HTMLElement, {
    initialMessage: 'Update api spec',
    changeCount: 3,
    repoName: 'backend',
  });

  const backdrop = container.children[0];
  const titleEl = backdrop.find((el) => el.className === 'sb-dialog-title')!;
  const msgEl = backdrop.find((el) => el.className === 'sb-dialog-message')!;
  assert.equal(titleEl.textContent, 'Commit & Push — backend');
  assert.equal(msgEl.textContent, 'Stage 3 uncommitted changes in backend, commit, and push.');

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(await promise, null);
});

test('Tab stays in the window, and a second commit window cancels the first', async () => {
  const doc = new StubDoc();
  const container = doc.createElement('div');
  const show = () => showCommitDialog(container as unknown as HTMLElement, { initialMessage: 'Update specs' });

  const first = show();
  const second = show();
  assert.equal(await first, null);
  assert.equal(container.children.length, 1);

  const backdrop = container.children[0];
  const input = backdrop.find((el) => el.className === 'sb-dialog-textarea')!;
  const submitBtn = backdrop.find((el) => el.className.includes('is-primary'))!;
  input.focused = false;
  doc.activeElement = submitBtn;
  backdrop.dispatch('keydown', { key: 'Tab' });
  assert.equal(input.focused, true);

  backdrop.dispatch('keydown', { key: 'Enter', ctrlKey: true, target: input });
  assert.equal(await second, 'Update specs');
});
