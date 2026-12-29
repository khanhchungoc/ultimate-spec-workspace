import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { StorageAdapter } from '../../ui-core/src/adapter.ts';
import { createVsCodeAdapter } from '../src/webview/pages/vsCodeAdapter.ts';
import { startSidebarPage } from '../src/webview/pages/sidebarPage.ts';

type Message = { type: string; id?: number; [key: string]: unknown };

/** A page with only what the adapter uses, and a host that keeps what the page posts. */
function openPage(answers: Record<string, unknown> = {}) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    body: { name: 'body' },
    style: { textContent: 'old' },
    getElementById: () => doc.style,
    querySelector: (): unknown => null,
  });
  Object.assign(globalThis, { window: win, document: doc });
  const posted: Message[] = [];
  let state: unknown;
  const emit = (data: unknown) => win.dispatchEvent(new MessageEvent('message', { data }));
  const vscode = {
    postMessage(message: unknown) {
      const msg = structuredClone(message) as Message;
      posted.push(msg);
      if (msg.type in answers) queueMicrotask(() => emit({ type: 'response', id: msg.id, ok: true, data: answers[msg.type] }));
    },
    getState: () => state,
    setState: (next: unknown) => void (state = next),
  };
  return { win, doc, posted, emit, vscode, ofType: (type: string) => posted.filter((m) => m.type === type) };
}

type Page = ReturnType<typeof openPage>;
const open = (answers?: Record<string, unknown>, choice: string | null = null) => {
  const page = openPage(answers);
  const asked: unknown[][] = [];
  const adapter = createVsCodeAdapter({
    vscode: page.vscode,
    showConfirmDialog: async (...args) => {
      asked.push(args);
      return choice;
    },
  }) as Required<StorageAdapter>;
  return { ...page, adapter, asked };
};
const answer = (page: Page, msg: Message, data: unknown) => page.emit({ type: 'response', id: msg.id, ok: true, data });
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => {
  mock.timers.reset();
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).document;
});

test('each answer goes to the request with its id, in any order', async () => {
  const page = open();
  const a = page.adapter.readFile('a.md');
  const b = page.adapter.readFile('b.md');
  assert.deepEqual(page.posted, [
    { type: 'readFile', id: 1, relativePath: 'a.md' },
    { type: 'readFile', id: 2, relativePath: 'b.md' },
  ]);
  answer(page, page.posted[1], 'B');
  answer(page, page.posted[1], 'late copy');
  answer(page, page.posted[0], 'A');
  assert.deepEqual(await Promise.all([a, b]), ['A', 'B']);
});

test('a refused request rejects with the reason of the host', async () => {
  const page = open();
  const save = page.adapter.saveFile('.git/config', 'x');
  page.emit({ type: 'response', id: 1, ok: false, error: 'Blocked save' });
  await assert.rejects(save, /Blocked save/);
  const other = page.adapter.getSettings();
  page.emit({ type: 'response', id: 2, ok: false });
  await assert.rejects(other, /Request failed/);
});

test('bytes come as base64', async () => {
  const page = open({ readBinary: new Uint8Array([0, 200, 255]) });
  assert.deepEqual([...(await page.adapter.readBinary('a.png'))], [0, 200, 255]);
});

test('openFile sends the heading and the board', async () => {
  const page = open({ openFile: undefined });
  await page.adapter.openFile('a.md', { headingSlug: 'goals', line: 7, boardScope: ':all' });
  const { id, ...sent } = page.posted[0];
  assert.deepEqual(sent, { type: 'openFile', relativePath: 'a.md', headingSlug: 'goals', boardScope: ':all', view: undefined, from: undefined });
});

test('openFile forwards deferTabSwap when true and omits it otherwise', async () => {
  const page = open({ openFile: undefined });
  await page.adapter.openFile('a.md', { deferTabSwap: true });
  await page.adapter.openFile('b.md', { headingSlug: 'intro' });
  const [first, second] = page.ofType('openFile');
  assert.equal(first.deferTabSwap, true);
  assert.equal('deferTabSwap' in second, false);
});

test('the tab of a spec page goes to the host, for this tab and for a new one', async () => {
  const page = open({ openFile: undefined, openInNewTab: undefined });
  const from = { path: 'e.md', headingSlug: null, view: 'board' as const };
  await page.adapter.openFile('a.md', { view: 'spec', from });
  await page.adapter.openInNewTab!('a.md', null, undefined, 'files');
  const [first] = page.ofType('openFile');
  assert.deepEqual([first.view, first.from], ['spec', from]);
  assert.equal(page.ofType('openInNewTab')[0].view, 'files');
});

test('getBootstrap asks again after 1, 2, 4 and 8 seconds, then stops', async () => {
  const page = open();
  const boot = page.adapter.getBootstrap();
  const counts = [page.posted.length];
  for (const ms of [999, 1, 2000, 4000, 8000, 60_000]) {
    mock.timers.tick(ms);
    counts.push(page.posted.length);
  }
  assert.deepEqual(counts, [1, 1, 2, 3, 4, 5, 5]);
  // The answer to an earlier try counts too.
  answer(page, page.posted[2], { activePath: 'a.md' });
  assert.deepEqual(await boot, { activePath: 'a.md' });
});

test('getBootstrap asks again at once when the user comes back, and stops when it has the answer', async () => {
  const page = open();
  const boot = page.adapter.getBootstrap();
  page.doc.visibilityState = 'hidden';
  page.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(page.posted.length, 1, 'a hidden page waits');
  page.doc.visibilityState = 'visible';
  page.doc.dispatchEvent(new Event('visibilitychange'));
  page.win.dispatchEvent(new Event('focus'));
  assert.equal(page.posted.length, 3);
  answer(page, page.posted[0], { activePath: '' });
  await boot;
  page.win.dispatchEvent(new Event('focus'));
  mock.timers.tick(60_000);
  assert.equal(page.posted.length, 3);
});

test('a cancelled search tells the host and rejects with AbortError', async () => {
  const page = open();
  const abort = new AbortController();
  const search = page.adapter.searchText('needle', { scope: 'full', signal: abort.signal });
  assert.equal(page.posted[0].signal, undefined);
  abort.abort();
  await assert.rejects(search, { name: 'AbortError' });
  assert.deepEqual(page.posted[1], { type: 'cancelSearch', requestId: page.posted[0].id });
  await assert.rejects(page.adapter.searchText('x', { signal: abort.signal }), { name: 'AbortError' });
  assert.equal(page.posted.length, 2, 'a search that is cancelled before it starts is not sent');
});

test('events reach their listeners until they stop listening', () => {
  const page = open();
  const seen: unknown[] = [];
  const off = page.adapter.onSwitchFile((...args) => seen.push(args));
  page.adapter.onExternalChange((e) => seen.push([e.path, e.content]));
  page.emit({ type: 'switchFile', path: 'a.md', headingSlug: 'x', opts: { movedFrom: 'b.md' } });
  page.emit({ type: 'externalChange', path: 'a.md', content: 'new' });
  off();
  page.emit({ type: 'switchFile', path: 'c.md' });
  page.emit({ type: 'not a known event' });
  page.emit(null);
  assert.deepEqual(seen, [['a.md', 'x', { movedFrom: 'b.md' }], ['a.md', 'new']]);
  page.emit({ type: 'syntaxColors', css: '.a{}' });
  assert.equal(page.doc.style.textContent, '.a{}');
});

test('the page is unloaded only if every listener agrees', () => {
  const page = open();
  page.emit({ type: 'unloadRequest' });
  assert.equal(page.posted.length, 0, 'nobody can save the state yet');
  let ready = false;
  page.adapter.onUnloadRequest(() => ready);
  page.emit({ type: 'unloadRequest' });
  assert.equal(page.posted.length, 0);
  ready = true;
  page.emit({ type: 'unloadRequest' });
  assert.deepEqual(page.posted, [{ type: 'unloadReady' }]);
});

test('a question of the host is shown in the page and answered', async () => {
  const page = open({}, 'yes');
  const request = { title: 'T', message: 'M', buttons: [] };
  page.emit({ type: 'confirmDialog', dialogId: 4, request });
  await settle();
  assert.deepEqual(page.asked, [[page.doc.body, request]]);
  assert.deepEqual(page.posted, [{ type: 'confirmDialogResult', dialogId: 4, choice: 'yes' }]);
});

test('a folder or board that waited for the page is given to the new listener', async () => {
  const page = open({ takePendingSearchFolder: 'docs', takePendingOpenBoard: '' });
  const seen: string[] = [];
  page.adapter.onSearchInFolder((path) => seen.push(`search ${path}`));
  page.adapter.onOpenBoard((scope) => seen.push(`board ${scope}`));
  await settle();
  assert.deepEqual(seen, ['search docs', 'board ']);
});

test('the state of the tab is kept beside other state', () => {
  const page = open();
  page.vscode.setState({ other: 1 });
  page.adapter.saveViewState({ path: 'a.md' });
  assert.deepEqual(page.vscode.getState(), { other: 1, view: { path: 'a.md' } });
  assert.deepEqual(page.adapter.getViewState(), { path: 'a.md' });
});

test('messages without an answer have no id', () => {
  const page = open();
  page.adapter.viewReady();
  const state = { dirty: true, path: 'a.md', content: 'x', baseText: null };
  page.adapter.dirtyStateChanged(state);
  assert.deepEqual(page.posted, [{ type: 'viewReady' }, { type: 'dirtyStateChanged', ...state }]);
});

test('the sidebar page mounts the file list and passes events on', async () => {
  const page = openPage({ getActiveFile: { path: 'a.md', shown: true }, listTree: [] });
  const seen: unknown[] = [];
  let host: any;
  startSidebarPage({} as HTMLElement, {
    vscode: page.vscode,
    mountFileBrowserView: (_container, given) => {
      host = given;
      host.onActiveFile((path: string, shown: boolean) => seen.push(['active', path, shown]));
      return {
        reload: () => seen.push('reload'),
        runMenuAction: (action: string, target: string) => seen.push(['menu', action, target]),
      } as any;
    },
  });
  await settle();
  assert.deepEqual(await host.listTree(), []);
  page.emit({ type: 'reload' });
  page.emit({ type: 'menuAction', action: 'rename', targetPath: 'a.md' });
  page.emit({ type: 'menuAction', action: 'lookingForSpecs', targetPath: null });
  assert.deepEqual(seen, [['active', 'a.md', true], 'reload', ['menu', 'rename', 'a.md']]);
  host.addFileNote('a.md');
  assert.equal(page.ofType('addFileNote')[0].relativePath, 'a.md');
});
