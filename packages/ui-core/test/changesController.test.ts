import test from 'node:test';
import assert from 'node:assert/strict';
import type { StorageAdapter } from '../src/adapter.ts';
import { createChangesController } from '../src/ui/changesController.ts';

function createStubRoot() {
  class StubEl {
    tagName: string;
    className = '';
    id = '';
    type = '';
    hidden = false;
    textContent = '';
    innerHTML = '';
    children: StubEl[] = [];
    attrs = new Map<string, string>();
    classList = {
      _set: new Set<string>(),
      toggle: (name: string, force?: boolean) => {
        if (force === undefined) force = !this.classList._set.has(name);
        if (force) this.classList._set.add(name);
        else this.classList._set.delete(name);
        return force;
      },
    };
    style = { setProperty: () => {} };
    private _parts = new Map<string, StubEl>();
    ownerDocument!: Document;
    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    append(...nodes: StubEl[]) {
      this.children.push(...nodes);
    }
    appendChild(node: StubEl) {
      this.children.push(node);
      return node;
    }
    addEventListener() {}
    contains() {
      return false;
    }
    remove() {}
    querySelector(sel: string): StubEl | null {
      let part = this._parts.get(sel);
      if (!part) {
        part = new StubEl('div');
        part.ownerDocument = this.ownerDocument;
        this._parts.set(sel, part);
      }
      return part;
    }
    closest() {
      return null;
    }
  }

  const doc = {
    createElement: (tag: string) => {
      const el = new StubEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    addEventListener() {},
  } as unknown as Document;

  const root = new StubEl('div');
  root.ownerDocument = doc;
  return root as unknown as HTMLElement & { children: StubEl[] };
}

test('changesController.setEnabled(false) suppresses scanning, file activity, and clears list', async () => {
  const root = createStubRoot();
  let scanCalls = 0;
  let readCalls = 0;
  let activityCb: ((path: string, kind?: 'changed' | 'created' | 'deleted') => void) | undefined;
  let reviewedCb: ((path: string) => void) | undefined;

  const adapter: StorageAdapter = {
    capabilities: { gitHistory: false, gitFetch: false, gitPush: false },
    async listTree() {
      return [];
    },
    async readFile() {
      readCalls++;
      return '# Title\n\nUpdated';
    },
    async saveFile() {},
    async openFile() {},
    async readHtmlDiagrams() {
      return {};
    },
    async saveHtmlDiagram() {},
    async copyToClipboard() {},
    async saveReviewSnip() {
      return '';
    },
    async openMergeEditor() {},
    onExternalChange() {
      return () => {};
    },
    async getActivePath() {
      return '';
    },
    async getSettings() {
      return { fontSize: 'medium' };
    },
    async saveSettings() {},
    async getReviewedCopy() {
      return '# Title\n\nOriginal';
    },
    async saveReviewedCopy() {},
    async scanReviewedCopies() {
      scanCalls++;
      return { changed: ['spec.md'], deleted: [], untracked: 0 };
    },
    onFileActivity(cb) {
      activityCb = cb;
      return () => {};
    },
    onReviewedCopyChanged(cb) {
      reviewedCb = cb;
      return () => {};
    },
  };

  const controller = createChangesController(adapter, root, {
    activeFile: () => null,
    openFile: async () => {},
    jumpTo: () => {},
    acceptInPage: () => {},
    rejectAllInPage: () => {},
    leftOffset: () => 0,
  });
  assert.ok(controller);

  controller.setEnabled(false);
  controller.start();
  activityCb?.('spec.md', 'changed');
  reviewedCb?.('spec.md');
  await new Promise((r) => setTimeout(r, 350));

  assert.equal(scanCalls, 0);
  assert.equal(readCalls, 0);
  const listEl = root.children[0] as unknown as { hidden: boolean };
  assert.equal(listEl.hidden, true);

  // Turning back on scans and shows the changed file, then turning off hides & clears it.
  controller.setEnabled(true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(scanCalls, 1);
  assert.equal(readCalls, 1);
  assert.equal(listEl.hidden, false);

  controller.setEnabled(false);
  assert.equal(listEl.hidden, true);
});
