import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMissingFilePrompt } from '../src/ui/missingFilePrompt.ts';

class MiniElement {
  tagName: string;
  className = '';
  children: MiniElement[] = [];
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<(e?: unknown) => void>>();
  hidden = false;
  disabled = false;
  textContent = '';
  private _innerHTML = '';
  ownerDocument: MiniDocument;

  constructor(tagName: string, ownerDocument: MiniDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
    if (val.includes('sb-missing-create-btn')) {
      const btn = this.ownerDocument.createElement('button');
      btn.className = 'sb-btn sb-btn-primary sb-missing-create-btn';
      this.children.push(btn);
    }
    if (val.includes('sb-missing-home-btn')) {
      const btn = this.ownerDocument.createElement('button');
      btn.className = 'sb-btn sb-missing-home-btn';
      this.children.push(btn);
    }
    if (val.includes('sb-missing-file-error')) {
      const err = this.ownerDocument.createElement('p');
      err.className = 'sb-missing-file-error';
      err.hidden = true;
      this.children.push(err);
    }
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  addEventListener(type: string, cb: (e?: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  click() {
    for (const cb of this.listeners.get('click') ?? []) cb();
  }

  querySelector(selector: string): MiniElement | null {
    const cls = selector.startsWith('.') ? selector.slice(1) : selector;
    for (const c of this.children) {
      if (c.className.split(/\s+/).includes(cls)) return c;
      const nested = c.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  replaceChildren(...nodes: MiniElement[]) {
    this.children = nodes;
  }
}

class MiniDocument {
  createElement(tag: string) {
    return new MiniElement(tag, this);
  }
}

test('renderMissingFilePrompt shows File not found and Create new file button', async () => {
  const doc = new MiniDocument();
  const host = doc.createElement('div');
  let created = 0;
  let wentHome = 0;

  renderMissingFilePrompt(host as unknown as HTMLElement, {
    path: 'docs/<missing>.md',
    canCreate: true,
    onCreate: async () => {
      created++;
    },
    onGoHome: () => {
      wentHome++;
    },
  });

  const card = host.children[0];
  assert.equal(card.className, 'sb-missing-file');
  assert.match(card.innerHTML, /File not found/);
  assert.match(card.innerHTML, /docs\/&lt;missing&gt;\.md/);

  const createBtn = card.querySelector('.sb-missing-create-btn');
  assert.ok(createBtn);
  createBtn.click();
  createBtn.click(); // double-click ignored while in flight
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(created, 1);

  card.querySelector('.sb-missing-home-btn')?.click();
  assert.equal(wentHome, 1);
});

test('renderMissingFilePrompt hides Create new file in read-only mode and surfaces errors', async () => {
  const doc = new MiniDocument();
  const host = doc.createElement('div');

  renderMissingFilePrompt(host as unknown as HTMLElement, {
    path: 'docs/ro.md',
    canCreate: false,
    onCreate: () => {},
    onGoHome: () => {},
  });
  assert.equal(host.children[0].querySelector('.sb-missing-create-btn'), null);

  renderMissingFilePrompt(host as unknown as HTMLElement, {
    path: 'docs/fail.md',
    canCreate: true,
    onCreate: async () => {
      throw new Error('Disk full');
    },
    onGoHome: () => {},
  });
  const card = host.children[0];
  const createBtn = card.querySelector('.sb-missing-create-btn')!;
  createBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  const errEl = card.querySelector('.sb-missing-file-error')!;
  assert.equal(errEl.hidden, false);
  assert.equal(errEl.textContent, 'Disk full');
  assert.equal(createBtn.disabled, false);
});

test('renderMissingFilePrompt says why a file could not be opened and offers no new file', () => {
  const doc = new MiniDocument();
  const host = doc.createElement('div');

  renderMissingFilePrompt(host as unknown as HTMLElement, {
    path: 'docs/a.md',
    canCreate: true,
    error: new Error('Path outside workspace'),
    onCreate: () => {},
    onGoHome: () => {},
  });

  const card = host.children[0];
  assert.match(card.innerHTML, /Cannot open this file/);
  assert.match(card.innerHTML, /could not be opened\. Path outside workspace/);
  assert.equal(card.querySelector('.sb-missing-create-btn'), null);
});
