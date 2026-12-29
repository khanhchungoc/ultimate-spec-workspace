import test from 'node:test';
import assert from 'node:assert/strict';
import { createFolderBrowser, type FolderBrowserDeps } from '../src/ui/folderBrowser.ts';
import type { AppSession } from '../src/ui/appSession.ts';
import { StubEl } from './stubDom.ts';

function mount() {
  const docListeners = new StubEl();
  const winListeners = new StubEl();
  const modal: { open: StubEl | null } = { open: null };
  const doc: Record<string, unknown> = {
    createElement: () => new StubEl(doc),
    addEventListener: docListeners.addEventListener.bind(docListeners),
    removeEventListener: docListeners.removeEventListener.bind(docListeners),
    querySelector: () => modal.open,
    defaultView: {
      innerHeight: 700,
      addEventListener: winListeners.addEventListener.bind(winListeners),
      removeEventListener: winListeners.removeEventListener.bind(winListeners),
    },
  };
  const rootEl = new StubEl(doc);
  const addressEl = new StubEl(doc);
  const paneEl = new StubEl(doc);
  const followed: string[] = [];
  let closes = 0;
  const deps = {
    adapter: {},
    rootEl,
    toolbarEl: new StubEl(doc),
    addressEl,
    tree: () => [{ name: 'docs', path: 'docs', kind: 'dir', children: [] }],
    lazyDirs: new Map(),
    rows: () => ({ isHidden: () => false, marker: () => ({ cls: '', html: '' }), toggleHidden() {} }),
    rootName: () => 'my-specs',
    workspaceRoot: () => '',
    pane: { el: paneEl, button: new StubEl(doc), pinned: () => false, shown: () => false, show() {}, setPinned() {} },
    followInSidebar: (dir: string) => followed.push(dir),
    updateHome() {},
    onClose: () => { closes += 1; },
    search: { getSuggestions: () => [], recentQueries: () => [], getScope: () => 'spec' },
  };
  const browser = createFolderBrowser({ activePath: '', settings: {} } as unknown as AppSession, deps as unknown as FolderBrowserDeps);
  return { browser, rootEl, addressEl, followed, docListeners, winListeners, modal, getCloses: () => closes };
}

test('with the address bar off screen there is no dropdown, so the app opens the Search page', () => {
  const s = mount();
  s.addressEl.getClientRects = () => [];
  s.browser.refresh(true);
  assert.equal(s.browser.open('docs'), false);
  assert.equal(s.rootEl.appended.length, 0);
});

test('a folder asked for before the file list was read opens once it is there', () => {
  const s = mount();
  assert.equal(s.browser.open('docs'), true);
  assert.equal(s.rootEl.appended.length, 0);
  s.browser.refresh(true);
  assert.equal(s.rootEl.appended.length, 1);
  assert.equal(s.rootEl.appended[0].classes.has('sb-colb-drop'), true);
  assert.deepEqual(s.followed, ['docs']);
});

test('a press outside closes the dropdown and removes its listeners', () => {
  const s = mount();
  s.browser.refresh(true);
  assert.equal(s.browser.isOpen(), false);
  s.browser.open('');
  assert.equal(s.browser.isOpen(), true);
  assert.equal(s.docListeners.listeners.get('pointerdown')?.length, 1);
  s.docListeners.fire('pointerdown', { target: new StubEl() });
  assert.equal(s.browser.isOpen(), false);
  assert.equal(s.getCloses(), 1);
  assert.equal(s.docListeners.listeners.get('pointerdown')?.length, 0);
  assert.equal(s.docListeners.listeners.get('keydown')?.length, 0);
});

test('the dropdown closes when the page loses the focus, but not under an open dialog', () => {
  const s = mount();
  s.browser.refresh(true);
  s.browser.open('');
  s.modal.open = new StubEl();
  s.winListeners.fire('blur', {});
  assert.notEqual(s.docListeners.listeners.get('pointerdown')?.length, 0);
  assert.equal(s.getCloses(), 0);
  s.modal.open = null;
  s.winListeners.fire('blur', {});
  assert.equal(s.browser.isOpen(), false);
  assert.equal(s.getCloses(), 1);
  assert.equal(s.docListeners.listeners.get('pointerdown')?.length, 0);
  assert.equal(s.winListeners.listeners.get('blur')?.length, 0);
});
