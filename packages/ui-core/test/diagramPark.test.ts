import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiagramPark, getNavWindowPaths, type ParkedDiagramEntry } from '../src/diagrams/diagramPark.ts';
import type { DiagramMountHandle } from '../src/diagrams/diagramRouter.ts';

interface FakeCard {
  parentNode: FakeContainer | null;
  readonly isConnected: boolean;
  remove(): void;
}

class FakeContainer {
  children: FakeCard[] = [];
}

function makeFakeCard(connected = true): FakeCard {
  let parentNode: FakeContainer | null = connected ? new FakeContainer() : null;
  const card: FakeCard = {
    get parentNode() {
      return parentNode;
    },
    set parentNode(v: FakeContainer | null) {
      parentNode = v;
    },
    get isConnected() {
      return parentNode !== null;
    },
    remove() {
      if (parentNode) {
        parentNode.children = parentNode.children.filter((c) => c !== card);
        parentNode = null;
      }
    },
  };
  if (parentNode) parentNode.children.push(card);
  return card;
}

function makeEntry(id: string, mounted = true, connected = true): ParkedDiagramEntry & {
  destroyed: boolean;
  mounted: boolean;
} {
  const card = makeFakeCard(connected);
  let destroyed = false;
  const handle: DiagramMountHandle = {
    isDirty: () => false,
    isHosted: () => true,
    requestSave: async () => false,
    pickItemAt: async () => null,
    updateContent: () => {},
    updateCallbacks: () => {},
    getCard: () => card as unknown as HTMLElement,
    getIframe: () => null,
    destroy: () => {
      destroyed = true;
    },
  };
  return {
    key: `key:${id}`,
    path: `${id}.html`,
    content: `<p>${id}</p>`,
    card: card as unknown as HTMLElement,
    handle,
    get destroyed() {
      return destroyed;
    },
    mounted,
  };
}

function fakeMove(parent: HTMLElement, node: HTMLElement): void {
  const container = parent as unknown as FakeContainer;
  const card = node as unknown as ReturnType<typeof makeFakeCard>;
  card.remove();
  card.parentNode = container;
  container.children.push(card);
}

test('getNavWindowPaths keeps current and ±1 back/forward non-empty paths', () => {
  const back = [{ entry: { path: 'prev-1.md' } }, { entry: { path: 'prev-2.md' } }];
  const forward = [{ entry: { path: 'next-1.md' } }, { entry: { path: 'next-2.md' } }];
  assert.deepEqual(
    Array.from(getNavWindowPaths(back, { path: 'cur.md' }, forward, 1)).sort(),
    ['cur.md', 'next-1.md', 'prev-1.md'],
  );

  // Empty Home path is omitted, while ±1 spec neighbor is preserved.
  assert.deepEqual(
    Array.from(getNavWindowPaths([{ entry: { path: 'a.md' } }], { path: '' }, [], 1)),
    ['a.md'],
  );
});

test('diagramPark parks mounted connected cards via moveNode, skips unmounted, and restores on take', () => {
  const parkHost = new FakeContainer() as unknown as HTMLElement;
  const park = createDiagramPark({ parkHost, moveNode: fakeMove, maxMounted: 8 });

  const mounted = makeEntry('m1', true, true);
  const unmounted = makeEntry('u1', false, true);
  const disconnected = makeEntry('d1', true, false);

  park.park(
    'a.md',
    [mounted, unmounted, disconnected],
    { 'm1.html': '<p>m1</p>' },
    (h) => h === mounted.handle || h === disconnected.handle,
  );

  assert.equal(mounted.destroyed, false);
  assert.equal(unmounted.destroyed, true);
  assert.equal(disconnected.destroyed, true);
  assert.equal(park.size(), 1);
  assert.equal(park.totalMounted(), 1);
  assert.equal((parkHost as unknown as FakeContainer).children.length, 1);
  assert.deepEqual(park.peekHtmlDiagrams('a.md'), { 'm1.html': '<p>m1</p>' });

  const taken = park.take('a.md');
  assert.ok(taken);
  assert.equal(taken.entries.length, 1);
  assert.equal(taken.entries[0].key, 'key:m1');
  assert.equal(park.size(), 0);
  assert.equal(park.totalMounted(), 0);
});

test('diagramPark prune and maxMounted cap destroy evicted pages cleanly', () => {
  const parkHost = new FakeContainer() as unknown as HTMLElement;
  const park = createDiagramPark({ parkHost, moveNode: fakeMove, maxMounted: 3 });

  const a1 = makeEntry('a1');
  const a2 = makeEntry('a2');
  const b1 = makeEntry('b1');
  const b2 = makeEntry('b2');

  park.park('a.md', [a1, a2], {});
  assert.equal(park.totalMounted(), 2);

  // Parking b.md (2 entries) exceeds maxMounted=3, so oldest page a.md is evicted.
  park.park('b.md', [b1, b2], {});
  assert.equal(a1.destroyed, true);
  assert.equal(a2.destroyed, true);
  assert.equal(b1.destroyed, false);
  assert.equal(b2.destroyed, false);
  assert.equal(park.size(), 1);

  // Pruning outside ±1 window destroys b.md.
  park.prune(new Set(['c.md', 'd.md']));
  assert.equal(b1.destroyed, true);
  assert.equal(b2.destroyed, true);
  assert.equal(park.size(), 0);
  assert.equal((parkHost as unknown as FakeContainer).children.length, 0);
});
