import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebOpenTabs, type BroadcastChannelLike } from '../src/openTabs.ts';

function makeFakeBus() {
  const channels = new Set<BroadcastChannelLike>();
  return () => {
    const ch: BroadcastChannelLike = {
      onmessage: null,
      postMessage(msg: unknown) {
        for (const other of channels) {
          if (other === ch) continue;
          other.onmessage?.({ data: msg } as MessageEvent);
        }
      },
      close() {
        channels.delete(ch);
      },
    };
    channels.add(ch);
    return ch;
  };
}

test('createWebOpenTabs tracks session paths, active state, and dirty flags', () => {
  const navigated: string[] = [];
  const tabs = createWebOpenTabs({
    onNavigate: (p) => navigated.push(p),
    createChannel: () => null,
  });

  tabs.setActivePath('a.md');
  tabs.setActivePath('specs/b.md');
  tabs.setDirty('a.md', true);
  tabs.setActivePath('a.md');

  const list = tabs.getTabs();
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], {
    id: 'path:a.md',
    path: 'a.md',
    title: 'a.md',
    active: true,
    dirty: true,
  });
  assert.deepEqual(list[1], {
    id: 'path:specs/b.md',
    path: 'specs/b.md',
    title: 'b.md',
    active: false,
    dirty: false,
  });

  tabs.switchToTab('path:specs/b.md');
  assert.deepEqual(navigated, ['specs/b.md']);
  tabs.destroy();
});

test('closing the active tab navigates to the adjacent remaining tab or Home', () => {
  const navigated: string[] = [];
  const tabs = createWebOpenTabs({
    onNavigate: (p) => navigated.push(p),
    createChannel: () => null,
  });

  tabs.setActivePath('first.md');
  tabs.setActivePath('second.md');
  tabs.closeTab('path:second.md');

  assert.deepEqual(navigated, ['first.md']);
  assert.equal(tabs.getTabs().length, 1);

  tabs.setActivePath('first.md');
  tabs.closeTab('path:first.md');
  assert.deepEqual(navigated, ['first.md', '']);
  assert.equal(tabs.getTabs().length, 0);
  tabs.destroy();
});

test('sibling browser tabs sync via BroadcastChannel and remove on destroy', () => {
  const createChannel = makeFakeBus();
  const navA: string[] = [];
  const tabA = createWebOpenTabs({ onNavigate: (p) => navA.push(p), createChannel });
  tabA.setActivePath('doc-a.md');

  const tabB = createWebOpenTabs({ onNavigate: () => undefined, createChannel });
  tabB.setActivePath('doc-b.md');
  tabB.setDirty('doc-b.md', true);

  const fromA = tabA.getTabs();
  assert.equal(fromA.length, 2);
  assert.equal(fromA[1]?.path, 'doc-b.md');
  assert.equal(fromA[1]?.dirty, true);

  tabA.switchToTab(fromA[1]!.id);
  assert.deepEqual(navA, ['doc-b.md']);

  tabB.destroy();
  assert.equal(tabA.getTabs().length, 1);
  tabA.destroy();
});

test('switchToTab focuses and closeTab closes a live opened window handle', () => {
  let focused = 0;
  let closed = 0;
  const fakeWinState = {
    closed: false,
    focus() {
      focused += 1;
    },
    close() {
      closed += 1;
      fakeWinState.closed = true;
    },
  };
  const fakeWin = fakeWinState as unknown as Window;

  const navigated: string[] = [];
  const tabs = createWebOpenTabs({
    onNavigate: (p) => navigated.push(p),
    createChannel: () => null,
  });
  tabs.setActivePath('main.md');
  tabs.registerOpenedWindow('child.md', fakeWin);

  tabs.switchToTab('path:child.md');
  assert.equal(focused, 1);
  assert.deepEqual(navigated, []);

  tabs.closeTab('path:child.md');
  assert.equal(closed, 1);
  assert.equal(tabs.getTabs().length, 1);
  tabs.destroy();
});

test('a sibling unsaved marker shows on a path this tab also lists, and leaving a file clears only its own', () => {
  const createChannel = makeFakeBus();
  const tabA = createWebOpenTabs({ onNavigate: () => undefined, createChannel });
  tabA.setActivePath('a.md');
  let changes = 0;
  tabA.onChanged(() => changes++);
  const tabB = createWebOpenTabs({ onNavigate: () => undefined, createChannel });
  tabB.setActivePath('a.md');
  tabB.setDirty('a.md', true);
  assert.ok(changes > 0);
  assert.equal(tabA.getTabs().length, 1);
  assert.equal(tabA.getTabs()[0]?.dirty, true);
  tabB.setDirty('a.md', false);
  assert.equal(tabA.getTabs()[0]?.dirty, false);

  tabA.setDirty('a.md', true);
  tabA.setActivePath('b.md');
  tabA.setDirty('b.md', true);
  tabA.setDirty('a.md', false);
  assert.deepEqual(tabA.getTabs().map((t) => t.dirty), [false, true]);
  tabA.destroy();
  tabB.destroy();
});

test('closing another browser tab is not faked; malformed messages are ignored', () => {
  const createChannel = makeFakeBus();
  const notices: string[] = [];
  const tabs = createWebOpenTabs({ onNavigate: () => undefined, createChannel, onNotice: (m) => notices.push(m) });
  const reviewed: string[] = [];
  tabs.onReviewed((p) => reviewed.push(p));
  const other = createChannel();
  other.postMessage(null);
  other.postMessage({ type: 'state', tab: { id: 1, path: 'x.md' } });
  other.postMessage({ type: 'state', tab: { id: 'o', path: { toString: 1 } } });
  other.postMessage({ type: 'other', tab: { id: 'o', path: 'x.md' } });
  other.postMessage({ type: 'reviewed', path: 5 });
  assert.equal(tabs.getTabs().length, 0);
  assert.deepEqual(reviewed, []);

  other.postMessage({ type: 'state', tab: { id: 'o', path: 'x.md', dirty: false } });
  other.postMessage({ type: 'reviewed', path: 'x.md' });
  assert.deepEqual(reviewed, ['x.md']);
  assert.equal(tabs.getTabs()[0]?.title, 'x.md (other tab)');
  tabs.closeTab('remote:o');
  assert.equal(notices.length, 1);
  assert.equal(tabs.getTabs().length, 1);
  tabs.destroy();
});

test('a page that starts on Home lists it until a path is recorded', () => {
  const tabs = createWebOpenTabs({ onNavigate: () => undefined, createChannel: () => null, startsOnHome: true });
  assert.deepEqual(tabs.getTabs(), [{ id: 'path:', path: '', title: 'Home', active: true, canClose: false }]);
  tabs.setActivePath('a.md');
  assert.deepEqual(tabs.getTabs().map((t) => t.path), ['a.md']);
  tabs.destroy();
});
