import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import { serveSpecScan } from '../../ui-core/src/specScan.ts';
import { createBackgroundSpecScan, type BackgroundSpecScanDeps } from '../src/backgroundSpecScan.ts';

/** The real scan over a fake thread. With `fail`, the thread stops with an error. */
function fakeWorker(fail = false): Worker {
  const port = new EventEmitter();
  const worker = new EventEmitter() as EventEmitter & { postMessage(m: unknown): void; terminate(): void };
  let gone = false;
  const send = (to: EventEmitter, message: unknown) => {
    const copy = structuredClone(message);
    setImmediate(() => void (gone || to.emit('message', copy)));
  };
  worker.postMessage = (message) => {
    if (fail) setImmediate(() => void worker.emit('error', new Error('crash')));
    else send(port, message);
  };
  worker.terminate = () => void (gone = true);
  serveSpecScan({ on: (event, listener) => port.on(event, listener), postMessage: (message) => send(worker, message) });
  return worker as unknown as Worker;
}

const STORY = (n: number) => `---\nid: US-${n}\nstatus: Draft\n---\n# Story ${n}\n`;
const storyFiles = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`stories/us-${i + 1}.us.md`, STORY(i + 1)]));
const memento = (map = new Map<string, unknown>()) => ({
  map,
  get: <T>(key: string) => map.get(key) as T | undefined,
  update: async (key: string, value: unknown) => void (value === undefined ? map.delete(key) : map.set(key, value)),
});
const OUTSIDE_LINK: FileTreeNode = {
  kind: 'dir', name: 'out', path: 'out', symlink: true, link: { real: '/shared/specs' },
  children: [{ kind: 'file', name: 'a.md', path: 'out/a.md' }],
};

const flush = async () => {
  for (let i = 0; i < 40; i++) await new Promise((done) => setImmediate(done));
};

/** One workspace in memory. `state.files` and `state.links` can change between scans. */
function workspace(t: TestContext, options: { files?: Record<string, string>; links?: FileTreeNode[]; hadSaved?: boolean; global?: ReturnType<typeof memento> } = {}) {
  const state = { files: options.files ?? storyFiles(2), links: options.links ?? [], fail: false, answer: undefined as string | undefined, folders: undefined as object | undefined };
  const workspaceState = memento();
  const globalState = options.global ?? memento();
  const counts: (number | null)[] = [];
  const messages: string[][] = [];
  let workers = 0;
  let opened = 0;
  const tree = (): FileTreeNode[] => [
    ...Object.keys(state.files).map((path): FileTreeNode => ({ kind: 'file', name: path.split('/').pop()!, path })),
    ...state.links,
  ];
  const deps: BackgroundSpecScanDeps = {
    hasWorkspace: () => true,
    listTree: async () => tree(),
    listDir: async () => [],
    read: async (paths) => (paths as string[]).map((path) => ({ path, text: state.files[path] ?? null })),
    savedSpecs: () => undefined,
    specFolders: async () => state.folders,
    readConfig: async () => null,
    workspaceState,
    globalState,
    hadSavedSpecs: options.hadSaved ?? false,
    showCount: (count) => void counts.push(count),
    ask: async (...message) => (messages.push(message), state.answer),
    openBoard: () => void opened++,
    createWorker: () => (workers++, fakeWorker(state.fail)),
  };
  const open = () => {
    const scan = createBackgroundSpecScan(deps);
    t.after(() => scan.dispose());
    return scan;
  };
  return { state, deps, open, counts, messages, workspaceState, globalState, workers: () => workers, opened: () => opened };
}

const mockTimers = (t: TestContext) => t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
const tick = async (t: TestContext, ms: number) => {
  t.mock.timers.tick(ms);
  await flush();
};
const first = async (ws: ReturnType<typeof workspace>) => {
  const scan = ws.open();
  scan.start();
  await flush();
  return scan;
};

test('the first scan shows the count and one message, the next start shows none', async (t) => {
  const ws = workspace(t);
  ws.state.answer = 'Open specs';
  await first(ws);
  assert.deepEqual(ws.counts, [2]);
  assert.deepEqual(ws.messages, [['Ultimate Spec Explorer: Found 2 specs in this project.', 'Open specs', "Don't show again"]]);
  assert.equal(ws.opened(), 1);
  await first(ws);
  assert.deepEqual(ws.counts, [2, 2]);
  assert.equal(ws.messages.length, 1);
});

test('no specs: no message and no mark, so specs that come later are told', async (t) => {
  const ws = workspace(t, { files: {} });
  await first(ws);
  assert.deepEqual([ws.counts, ws.messages], [[0], []]);
  assert.equal(ws.workspaceState.get('baSpecBrowser.specsSeen'), undefined);
  ws.state.files = storyFiles(1);
  await first(ws);
  assert.match(ws.messages[0][0], /Found 1 spec in/);
});

test('no message after a page asked for the specs, or with saved specs of an earlier version', async (t) => {
  const asked = workspace(t);
  const scan = asked.open();
  scan.start();
  scan.seen();
  await flush();
  assert.deepEqual([asked.counts, asked.messages], [[2], []]);

  const updated = workspace(t, { hadSaved: true });
  await first(updated);
  assert.deepEqual([updated.counts, updated.messages], [[2], []]);
});

test('saved specs that appear after the first start do not count as seen', async (t) => {
  const ws = workspace(t, { files: {} });
  await first(ws);
  ws.deps.hadSavedSpecs = true;
  ws.state.files = storyFiles(2);
  await first(ws);
  assert.equal(ws.messages.length, 1);
});

test('"Don\'t show again" stops the messages of other workspaces too', async (t) => {
  const global = memento();
  const one = workspace(t, { global });
  one.state.answer = "Don't show again";
  await first(one);
  const two = workspace(t, { global });
  await first(two);
  assert.deepEqual([one.messages.length, two.messages.length, two.counts], [1, 0, [2]]);
});

test('a link to outside asks once, and specs that come later are still told once', async (t) => {
  const ws = workspace(t, { files: {}, links: [OUTSIDE_LINK] });
  ws.state.answer = 'Review folders';
  await first(ws);
  assert.match(ws.messages[0][0], /links to a folder outside it/);
  assert.equal(ws.messages[0][1], 'Review folders');
  assert.equal(ws.opened(), 1);
  await first(ws);
  assert.equal(ws.messages.length, 1);
  ws.state.files = storyFiles(2);
  await first(ws);
  await first(ws);
  assert.equal(ws.messages.length, 2);
  assert.match(ws.messages[1][0], /Found 2 specs/);
});

test('too many files: no count and no message', async (t) => {
  const ws = workspace(t, { files: Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`n/${i}.md`, ''])) });
  await first(ws);
  assert.deepEqual([ws.counts, ws.messages], [[null], []]);
});

test('a scan that fails keeps the last count', async (t) => {
  mockTimers(t);
  const ws = workspace(t);
  const scan = await first(ws);
  ws.state.fail = true;
  scan.changed();
  await tick(t, 60_000);
  assert.equal(ws.workers(), 2);
  assert.deepEqual(ws.counts, [2]);
  // And the next change scans again.
  ws.state.fail = false;
  scan.changed();
  await tick(t, 60_000);
  assert.deepEqual(ws.counts, [2, 2]);
});

test('changes scan after a minute, approvals and new folder settings after 2 seconds', async (t) => {
  mockTimers(t);
  const ws = workspace(t);
  const scan = await first(ws);
  scan.changed();
  await tick(t, 59_999);
  assert.equal(ws.workers(), 1);
  await tick(t, 1);
  assert.equal(ws.workers(), 2);

  scan.accessChanged();
  // A file change does not put the sooner scan off.
  scan.changed();
  await tick(t, 2000);
  assert.equal(ws.workers(), 3);

  scan.settingsChanged();
  await flush();
  await tick(t, 2000);
  assert.equal(ws.workers(), 3, 'the same folder setup');
  ws.state.folders = { roots: ['stories'] };
  scan.settingsChanged();
  await flush();
  await tick(t, 2000);
  assert.equal(ws.workers(), 4);
});

test('never two scans at once, and changes during a scan lead to one more', async (t) => {
  mockTimers(t);
  const ws = workspace(t);
  let release = () => {};
  const list = ws.deps.listTree;
  ws.deps.listTree = async () => {
    await new Promise<void>((done) => (release = done));
    return list();
  };
  const scan = ws.open();
  scan.start();
  await flush();
  scan.start();
  scan.changed();
  scan.changed();
  scan.accessChanged();
  await tick(t, 120_000);
  assert.equal(ws.workers(), 0, 'the first scan still reads the list');
  release();
  await flush();
  assert.equal(ws.workers(), 1);
  await tick(t, 2000);
  release();
  await flush();
  assert.equal(ws.workers(), 2);
  await tick(t, 120_000);
  release();
  await flush();
  assert.equal(ws.workers(), 2);
});

test('clearing the marks lets the message show again', async (t) => {
  const ws = workspace(t);
  ws.state.answer = "Don't show again";
  const scan = await first(ws);
  await scan.clearMarks();
  await first(ws);
  assert.equal(ws.messages.length, 2);
});
