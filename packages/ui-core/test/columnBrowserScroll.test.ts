import test from 'node:test';
import assert from 'node:assert/strict';
import { createColumnBrowser, type ColumnBrowserHost } from '../src/ui/columnBrowser.ts';
import type { FileTreeNode } from '../src/adapter.ts';
import { StubEl } from './stubDom.ts';

class ColsEl extends StubEl {
  wraps: StubEl[] = [];
  cols: StubEl[] = [];

  constructor(ownerDocument?: unknown) {
    super(ownerDocument);
    let html = '';
    Object.defineProperty(this, 'innerHTML', {
      get: () => html,
      set: (next: string) => {
        html = next;
        this.wraps = [];
        this.cols = [];
        for (const m of next.matchAll(/data-colb-key="([^"]*)"/g)) {
          const wrap = new StubEl(this.ownerDocument);
          wrap.dataset.colbKey = m[1];
          const col = new StubEl(this.ownerDocument);
          (col as unknown as { parentElement: StubEl }).parentElement = wrap;
          wrap.children.set('.sb-colb-col', col);
          this.wraps.push(wrap);
          this.cols.push(col);
        }
      },
    });
  }
  override querySelectorAll(sel?: string): StubEl[] {
    if (sel === '.sb-colb-col') return this.cols;
    if (sel === '.sb-colb-wrap') return this.wraps;
    return [];
  }
}

test('switching from one folder to another and back remembers the previous folder scroll position', () => {
  const doc: Record<string, unknown> = {
    createElement: () => {
      const el = new StubEl(doc);
      const cols = new ColsEl(doc);
      el.children.set('.sb-colb-cols', cols);
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
    defaultView: {
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ fontStyle: '', fontWeight: '', fontSize: '12px', fontFamily: 'sans-serif' }),
    },
  };

  const folders: Record<string, FileTreeNode[]> = {
    '': [
      { name: 'a', path: 'a', kind: 'dir', children: [] },
      { name: 'b', path: 'b', kind: 'dir', children: [] },
    ],
    a: [{ name: 'one.md', path: 'a/one.md', kind: 'file' }],
    b: [{ name: 'two.md', path: 'b/two.md', kind: 'file' }],
  };

  const host: ColumnBrowserHost = {
    rootName: () => 'workspace',
    folder: (dir) => folders[dir],
    loadFolder: async (dir) => folders[dir] ?? [],
    rows: { isHidden: () => false, marker: () => ({ cls: '', html: '' }), toggleHidden() {} },
    activePath: () => '',
    open() {},
    headings: async () => [],
    details: async () => ({ size: 0, modified: '', git: null }),
  };

  const browser = createColumnBrowser(doc as unknown as Document, host);
  const cols = (browser.el as unknown as StubEl).children.get('.sb-colb-cols') as ColsEl;

  browser.show('a');
  const colA = cols.cols.find((c) => (c as unknown as { parentElement: StubEl }).parentElement.dataset.colbKey === 'a')!;
  colA.scrollTop = 140;

  browser.show('b');
  const colB = cols.cols.find((c) => (c as unknown as { parentElement: StubEl }).parentElement.dataset.colbKey === 'b')!;
  assert.equal(colB.scrollTop, 0);
  colB.scrollTop = 85;

  browser.show('a');
  const colAAgain = cols.cols.find((c) => (c as unknown as { parentElement: StubEl }).parentElement.dataset.colbKey === 'a')!;
  assert.equal(colAAgain.scrollTop, 140);

  browser.show('b');
  const colBAgain = cols.cols.find((c) => (c as unknown as { parentElement: StubEl }).parentElement.dataset.colbKey === 'b')!;
  assert.equal(colBAgain.scrollTop, 85);

  browser.destroy();
});
