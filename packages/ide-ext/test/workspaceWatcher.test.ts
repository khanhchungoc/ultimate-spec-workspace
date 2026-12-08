import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTreeCache,
  createWorkspaceWatcherBatcher,
  doesTreeChangeAffectDirs,
  isActiveFileWatchEvent,
  isSameRelPath,
  type WatchBatch,
} from '../src/workspaceWatcher.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

test('batches events in window and computes changedDirs and treeChanged', async () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 30,
    onBatch: (b) => batches.push(b),
  });
  try {
    batcher.push('root.md', 'created');
    batcher.push('docs\\nested\\spec.md', 'deleted');
    batcher.push('docs/edited.md', 'changed');
    await sleep(60);

    assert.equal(batches.length, 1);
    assert.equal(batches[0].treeChanged, true);
    assert.deepEqual(batches[0].changedDirs, ['', 'docs/nested']);
    assert.deepEqual(batches[0].events, [
      { path: 'root.md', kind: 'created' },
      { path: 'docs/nested/spec.md', kind: 'deleted' },
      { path: 'docs/edited.md', kind: 'changed' },
    ]);
  } finally {
    batcher.dispose();
  }
});

test('change-only batch has treeChanged=false and empty changedDirs', () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 100,
    onBatch: (b) => batches.push(b),
  });
  try {
    batcher.push('a.md', 'changed');
    batcher.push('dir/b.md', 'changed');
    batcher.flush();

    assert.equal(batches.length, 1);
    assert.equal(batches[0].treeChanged, false);
    assert.deepEqual(batches[0].changedDirs, []);
    assert.deepEqual(batches[0].events, [
      { path: 'a.md', kind: 'changed' },
      { path: 'dir/b.md', kind: 'changed' },
    ]);
  } finally {
    batcher.dispose();
  }
});

test('coalesces per-path events according to transition rules', () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 100,
    onBatch: (b) => batches.push(b),
  });
  try {
    // created + changed -> created
    batcher.push('new.md', 'created');
    batcher.push('new.md', 'changed');
    // created + deleted -> dropped
    batcher.push('ephemeral.md', 'created');
    batcher.push('ephemeral.md', 'deleted');
    // deleted + created -> changed
    batcher.push('replaced.md', 'deleted');
    batcher.push('replaced.md', 'created');
    // changed + deleted -> deleted
    batcher.push('removed.md', 'changed');
    batcher.push('removed.md', 'deleted');
    // changed + changed -> changed
    batcher.push('edited.md', 'changed');
    batcher.push('edited.md', 'changed');

    batcher.flush();

    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].events, [
      { path: 'new.md', kind: 'created' },
      { path: 'replaced.md', kind: 'changed' },
      { path: 'removed.md', kind: 'deleted' },
      { path: 'edited.md', kind: 'changed' },
    ]);
    assert.equal(batches[0].treeChanged, true);
    assert.deepEqual(batches[0].changedDirs, ['']);
  } finally {
    batcher.dispose();
  }
});

test('created + deleted as only event drops batch and does not emit', async () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 25,
    onBatch: (b) => batches.push(b),
  });
  try {
    batcher.push('tmp.md', 'created');
    batcher.push('tmp.md', 'deleted');
    await sleep(50);
    assert.equal(batches.length, 0);
  } finally {
    batcher.dispose();
  }
});

test('shouldIgnore drops matching paths before batching', () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 100,
    shouldIgnore: (p) => p.startsWith('node_modules/') || p.startsWith('.git/'),
    onBatch: (b) => batches.push(b),
  });
  try {
    batcher.push('node_modules/pkg/index.js', 'created');
    batcher.push('.git/index.lock', 'created');
    batcher.push('specs/auth.md', 'changed');
    batcher.flush();

    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].events, [{ path: 'specs/auth.md', kind: 'changed' }]);
  } finally {
    batcher.dispose();
  }
});

test('fixed window flushes during continuous bursts instead of starving', async () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 40,
    onBatch: (b) => batches.push(b),
  });
  try {
    // Push every 15ms for ~135ms: with a resetting debounce this would never flush until the end;
    // with a fixed window it must flush at least twice during the burst.
    for (let i = 0; i < 9; i++) {
      batcher.push(`file-${i}.md`, 'created');
      await sleep(15);
    }
    await sleep(60);
    assert.ok(batches.length >= 2, `expected >= 2 batches during burst, got ${batches.length}`);
    const totalEvents = batches.reduce((sum, b) => sum + b.events.length, 0);
    assert.equal(totalEvents, 9);
  } finally {
    batcher.dispose();
  }
});

test('dispose cancels pending timer and drops queued events', async () => {
  const batches: WatchBatch[] = [];
  const batcher = createWorkspaceWatcherBatcher({
    debounceMs: 30,
    onBatch: (b) => batches.push(b),
  });
  batcher.push('a.md', 'created');
  batcher.dispose();
  batcher.push('b.md', 'created');
  batcher.flush();
  await sleep(60);
  assert.equal(batches.length, 0);
});

test('doesTreeChangeAffectDirs checks root and expanded directories only', () => {
  const expanded = new Set(['docs', 'docs/api']);
  assert.equal(doesTreeChangeAffectDirs([], expanded), false);
  assert.equal(doesTreeChangeAffectDirs([''], new Set()), true);
  assert.equal(doesTreeChangeAffectDirs(['docs'], expanded), true);
  assert.equal(doesTreeChangeAffectDirs(['src', 'docs/api'], expanded), true);
  assert.equal(doesTreeChangeAffectDirs(['src', 'docs/api/v2'], expanded), false);
});

test('TreeCache caches resolved value and deduplicates concurrent loads', async () => {
  const cache = createTreeCache<string[]>();
  assert.equal(cache.has(), false);

  let loads = 0;
  let release!: (v: string[]) => void;
  const loader = () => {
    loads++;
    return new Promise<string[]>((resolve) => {
      release = resolve;
    });
  };

  const p1 = cache.get(loader);
  const p2 = cache.get(loader);
  assert.equal(loads, 1);
  assert.equal(cache.has(), false);

  release(['a', 'b']);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, ['a', 'b']);
  assert.deepEqual(r2, ['a', 'b']);
  assert.equal(cache.has(), true);

  // Subsequent get returns cached value without calling loader again.
  const r3 = await cache.get(async () => {
    loads++;
    return ['should-not-run'];
  });
  assert.deepEqual(r3, ['a', 'b']);
  assert.equal(loads, 1);
});

test('TreeCache invalidate discards stale in-flight load and starts fresh load', async () => {
  const cache = createTreeCache<string>();

  let resolveStale!: (v: string) => void;
  let resolveFresh!: (v: string) => void;

  const stalePromise = cache.get(
    () =>
      new Promise<string>((resolve) => {
        resolveStale = resolve;
      }),
  );

  // Invalidate while first load is still in flight.
  cache.invalidate();
  assert.equal(cache.has(), false);

  // New caller starts a fresh load immediately.
  const freshPromise = cache.get(
    () =>
      new Promise<string>((resolve) => {
        resolveFresh = resolve;
      }),
  );

  // Fresh load completes first, then stale load completes later: cache must keep fresh value.
  resolveFresh('fresh');
  assert.equal(await freshPromise, 'fresh');
  assert.equal(cache.has(), true);

  resolveStale('stale');
  assert.equal(await stalePromise, 'stale');
  assert.equal(await cache.get(async () => 'unexpected'), 'fresh');

  // Also test stale load completing while no new load was started: cache stays empty.
  cache.invalidate();
  let resolveStale2!: (v: string) => void;
  const stalePromise2 = cache.get(
    () =>
      new Promise<string>((resolve) => {
        resolveStale2 = resolve;
      }),
  );
  cache.invalidate();
  resolveStale2('stale2');
  await stalePromise2;
  assert.equal(cache.has(), false);
});

test('TreeCache recovers cleanly when loader rejects', async () => {
  const cache = createTreeCache<number>();
  await assert.rejects(
    () => cache.get(async () => { throw new Error('boom'); }),
    /boom/,
  );
  assert.equal(cache.has(), false);
  assert.equal(await cache.get(async () => 42), 42);
  assert.equal(cache.has(), true);
});

test('TreeCache.set replaces value directly and invalidates any in-flight loader', async () => {
  const cache = createTreeCache<string[]>();
  let resolveSlow!: (v: string[]) => void;
  const slow = cache.get(
    () =>
      new Promise<string[]>((resolve) => {
        resolveSlow = resolve;
      }),
  );

  cache.set(['hydrated']);
  assert.equal(cache.has(), true);
  assert.deepEqual(await cache.get(async () => ['unexpected']), ['hydrated']);

  resolveSlow(['stale']);
  await slow;
  assert.deepEqual(await cache.get(async () => ['unexpected']), ['hydrated']);
});

test('isSameRelPath normalizes slashes and respects case sensitivity flag', () => {
  assert.equal(isSameRelPath('docs\\Spec.md', 'docs/Spec.md', false), true);
  assert.equal(isSameRelPath('docs/spec.md', 'docs/Spec.md', false), false);
  assert.equal(isSameRelPath('docs/spec.md', 'docs/Spec.md', true), true);
  assert.equal(isSameRelPath('', 'docs/Spec.md', true), false);
});

test('isActiveFileWatchEvent accepts changed and created events for active file, ignores deleted', () => {
  assert.equal(isActiveFileWatchEvent({ path: 'specs/a.md', kind: 'changed' }, 'specs/a.md', false), true);
  assert.equal(isActiveFileWatchEvent({ path: 'specs/a.md', kind: 'created' }, 'specs/a.md', false), true);
  assert.equal(isActiveFileWatchEvent({ path: 'specs/a.md', kind: 'deleted' }, 'specs/a.md', false), false);
  assert.equal(isActiveFileWatchEvent({ path: 'specs/A.md', kind: 'created' }, 'specs/a.md', true), true);
  assert.equal(isActiveFileWatchEvent({ path: 'specs/other.md', kind: 'changed' }, 'specs/a.md', true), false);
});
