import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createLineLinkRedirect } from '../src/lineLinkRedirect.ts';

const COMMAND = 3;
const SETTLE_MS = 300;

class TabInputText {
  uri: FakeUri;
  constructor(uri: FakeUri) { this.uri = uri; }
}
class TabInputTextDiff {
  original: FakeUri;
  modified: FakeUri;
  constructor(uri: FakeUri) { this.original = uri; this.modified = uri; }
}
interface FakeUri { scheme: string; fsPath: string }

const file = (fsPath = '/ws/spec.md', scheme = 'file'): FakeUri => ({ scheme, fsPath });
/** Lets the async redirect finish. `setImmediate` is not mocked. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup(t: TestContext, host: { enabled?: boolean; open?: () => Promise<void> } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000 });
  let onSelection: (event: unknown) => void = () => {};
  let onTabs: (event: unknown) => void = () => {};
  const group = { tabs: [] as unknown[] };
  const opened: [string, number][] = [];
  const closed: unknown[] = [];
  const api = {
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: COMMAND },
    TabInputText,
    window: {
      onDidChangeTextEditorSelection: (listener: (event: unknown) => void) => { onSelection = listener; return { dispose() {} }; },
      tabGroups: {
        onDidChangeTabs: (listener: (event: unknown) => void) => { onTabs = listener; return { dispose() {} }; },
        close: async (tab: unknown) => {
          closed.push(tab);
          group.tabs = group.tabs.filter((other) => other !== tab);
        },
      },
    },
  };
  createLineLinkRedirect(api as never, {
    enabled: () => host.enabled ?? true,
    open: async (uri, line) => {
      opened.push([uri.fsPath, line]);
      await host.open?.();
    },
  });

  const newTab = (input: unknown, state: { isDirty?: boolean; isActive?: boolean } = {}) => {
    const tab = { input, group, isDirty: false, isActive: true, ...state };
    group.tabs.push(tab);
    return tab;
  };
  /** `line` counts from 1, as in the link. */
  const select = (uri: FakeUri, line: number, kind: number | null = COMMAND) =>
    onSelection({ textEditor: { document: { uri } }, kind, selections: [{ start: { line: line - 1 } }] });
  const openTabs = (...tabs: unknown[]) => onTabs({ opened: tabs, closed: [], changed: [] });
  const settle = async () => {
    t.mock.timers.tick(SETTLE_MS);
    await flush();
  };
  return { opened, closed, newTab, select, openTabs, changeTabs: (...changed: unknown[]) => onTabs({ opened: [], closed: [], changed }), settle };
}

for (const order of ['before', 'after']) {
  test(`a link at line 70 opens the viewer and closes the text tab (selection ${order} the tab event)`, async (t) => {
    const s = setup(t);
    const uri = file();
    const tab = s.newTab(new TabInputText(uri));
    if (order === 'before') s.select(uri, 70);
    s.openTabs(tab);
    if (order === 'after') {
      t.mock.timers.tick(20);
      s.select(uri, 70);
    }
    await s.settle();
    assert.deepEqual(s.opened, [['/ws/spec.md', 70]]);
    assert.deepEqual(s.closed, [tab]);
  });
}

const stays: [string, { uri?: FakeUri; line?: number; kind?: number | 'none'; enabled?: boolean; tab?: { isDirty?: boolean; isActive?: boolean }; diff?: boolean }][] = [
  ['the selection has no kind (restored cursor)', { kind: 'none' }],
  ['the selection is from the mouse', { kind: 2 }],
  ['the link points at line 1', { line: 1 }],
  ['the setting is off', { enabled: false }],
  ['the file is not Markdown', { uri: file('/ws/spec.txt') }],
  ['the scheme is not file', { uri: file('/ws/spec.md', 'git') }],
  ['the tab is a diff', { diff: true }],
  ['the tab is dirty', { tab: { isDirty: true } }],
  ['the tab is not active', { tab: { isActive: false } }],
];
for (const [name, c] of stays) {
  test(`no redirect when ${name}`, async (t) => {
    const s = setup(t, { enabled: c.enabled });
    const uri = c.uri ?? file();
    const tab = s.newTab(c.diff ? new TabInputTextDiff(uri) : new TabInputText(uri), c.tab);
    s.openTabs(tab);
    // `null` stands for no kind, because `undefined` takes the default.
    s.select(uri, c.line ?? 70, c.kind === 'none' ? null : c.kind);
    await s.settle();
    assert.deepEqual(s.opened, []);
    assert.deepEqual(s.closed, []);
  });
}

test('a tab that was already open stays', async (t) => {
  const s = setup(t);
  const uri = file();
  const tab = s.newTab(new TabInputText(uri));
  s.select(uri, 70);
  s.changeTabs(tab);
  await s.settle();
  assert.deepEqual(s.opened, []);
});

test('an old selection does not move a text tab that opens later', async (t) => {
  const s = setup(t);
  const uri = file();
  s.select(uri, 70);
  t.mock.timers.tick(SETTLE_MS + 1);
  s.openTabs(s.newTab(new TabInputText(uri)));
  await s.settle();
  assert.deepEqual(s.opened, []);
});

test('the text tab stays if it becomes dirty while the viewer opens', async (t) => {
  let tab: { isDirty: boolean } | undefined;
  const s = setup(t, { open: async () => { tab!.isDirty = true; } });
  const uri = file();
  const opened = s.newTab(new TabInputText(uri));
  tab = opened;
  s.openTabs(opened);
  s.select(uri, 70);
  await s.settle();
  assert.equal(s.opened.length, 1);
  assert.deepEqual(s.closed, []);
});

test('the text tab stays if the viewer fails to open', async (t) => {
  const error = t.mock.method(console, 'error', () => {});
  const s = setup(t, { open: async () => { throw new Error('no viewer'); } });
  const uri = file();
  s.openTabs(s.newTab(new TabInputText(uri)));
  s.select(uri, 70);
  await s.settle();
  assert.deepEqual(s.closed, []);
  assert.equal(error.mock.callCount(), 1);
});
