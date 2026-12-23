import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createUndoHistoryStore } from '../src/undoHistoryStore.ts';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ba-undo-store-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function expectedFileName(key: string): string {
  return `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`;
}

test('save/load round-trip persists hashed json atomically across store instances', async () => {
  await withTempDir(async (dir) => {
    const storeDir = path.join(dir, 'nested', 'undo');
    const store1 = createUndoHistoryStore(storeDir, { debounceMs: 20 });
    const key = 'docs/spec.md';

    assert.equal(await store1.load(key), null);

    await store1.save(key, { entries: ['v1', 'v2', 'v3'], index: 1 });
    await store1.flush();

    const files = fs.readdirSync(storeDir);
    assert.deepEqual(files, [expectedFileName(key)]);

    const store2 = createUndoHistoryStore(storeDir);
    assert.deepEqual(await store2.load(key), { entries: ['v1', 'v2', 'v3'], index: 1 });
  });
});

test('load returns pending snapshot immediately before debounce flush', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { debounceMs: 60_000 });
    const key = 'docs/draft.md';
    const entries = ['first', 'second'];

    await store.save(key, { entries, index: 1 });
    entries.push('mutated-externally');

    // Not written to disk yet
    assert.deepEqual(fs.readdirSync(dir), []);

    // Immediate read-your-writes from pending map, isolated from external mutation
    const loaded = await store.load(key);
    assert.deepEqual(loaded, { entries: ['first', 'second'], index: 1 });

    // Flushing persists it to disk
    await store.flush();
    assert.deepEqual(fs.readdirSync(dir), [expectedFileName(key)]);
  });
});

test('delete cancels pending debounced write and removes persisted file', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { debounceMs: 30 });
    const pendingKey = 'docs/pending.md';
    const savedKey = 'docs/saved.md';

    await store.save(savedKey, { entries: ['a'], index: 0 });
    await store.flush();
    assert.ok(fs.existsSync(path.join(dir, expectedFileName(savedKey))));

    await store.save(pendingKey, { entries: ['b'], index: 0 });
    await store.delete(pendingKey);
    await store.delete(savedKey);

    // Wait past debounce window to ensure cancelled write does not fire
    await new Promise((r) => setTimeout(r, 60));
    await store.flush();

    assert.equal(await store.load(pendingKey), null);
    assert.equal(await store.load(savedKey), null);
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

test('trims entries to maxEntries around index and trims oldest entries for maxBytes', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { maxEntries: 5, maxBytes: 10_000, debounceMs: 0 });

    // Index at end (normal editing)
    await store.save('end', {
      entries: ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
      index: 7,
    });
    assert.deepEqual(await store.load('end'), {
      entries: ['e3', 'e4', 'e5', 'e6', 'e7'],
      index: 4,
    });

    // Index in middle (undid a few steps)
    await store.save('mid', {
      entries: ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
      index: 3,
    });
    const mid = await store.load('mid');
    assert.ok(mid);
    assert.equal(mid.entries.length, 5);
    assert.equal(mid.entries[mid.index], 'e3');

    // Index at start
    await store.save('start', {
      entries: ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
      index: 0,
    });
    assert.deepEqual(await store.load('start'), {
      entries: ['e0', 'e1', 'e2', 'e3', 'e4'],
      index: 0,
    });

    // maxBytes trimming drops oldest entries and adjusts index
    const byteStore = createUndoHistoryStore(dir, { maxEntries: 50, maxBytes: 25, debounceMs: 0 });
    await byteStore.save('bytes', {
      entries: ['1234567890', 'abcdefghij', 'klmnopqrst', 'uvwxyz'],
      index: 3,
    });
    const trimmed = await byteStore.load('bytes');
    assert.deepEqual(trimmed, {
      entries: ['klmnopqrst', 'uvwxyz'],
      index: 1,
    });
  });
});

test('evicts oldest json files by mtime when exceeding maxFiles', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { maxFiles: 2, debounceMs: 0 });

    await store.save('k1', { entries: ['one'], index: 0 });
    await store.save('k2', { entries: ['two'], index: 0 });

    // Set deterministic mtimes (within 30-day TTL): k1 oldest, k2 newer
    const f1 = path.join(dir, expectedFileName('k1'));
    const f2 = path.join(dir, expectedFileName('k2'));
    const base = Date.now();
    fs.utimesSync(f1, new Date(base - 20_000), new Date(base - 20_000));
    fs.utimesSync(f2, new Date(base - 10_000), new Date(base - 10_000));

    // Writing k3 triggers eviction of oldest file (k1)
    await store.save('k3', { entries: ['three'], index: 0 });
    await store.flush();

    const remaining = fs.readdirSync(dir).sort();
    assert.deepEqual(
      remaining,
      [expectedFileName('k2'), expectedFileName('k3')].sort()
    );
    assert.equal(await store.load('k1'), null);
    assert.deepEqual(await store.load('k2'), { entries: ['two'], index: 0 });
    assert.deepEqual(await store.load('k3'), { entries: ['three'], index: 0 });
  });
});

test('prunes expired undo history files older than 30-day TTL on load and save', async () => {
  await withTempDir(async (dir) => {
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const store = createUndoHistoryStore(dir, { debounceMs: 0, now: () => now });

    await store.save('expired.md', { entries: ['old'], index: 0 });
    await store.save('fresh.md', { entries: ['new'], index: 0 });

    const expiredPath = path.join(dir, expectedFileName('expired.md'));
    const expiredDate = new Date(now - 31 * DAY);
    fs.utimesSync(expiredPath, expiredDate, expiredDate);

    assert.equal(await store.load('expired.md'), null);
    assert.equal(fs.existsSync(expiredPath), false);
    assert.deepEqual(await store.load('fresh.md'), { entries: ['new'], index: 0 });
  });
});

test('clearAll cancels pending writes and removes all persisted undo history files', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { debounceMs: 50 });
    await store.save('saved.md', { entries: ['a'], index: 0 });
    await store.flush();
    await store.save('pending.md', { entries: ['b'], index: 0 });

    await store.clearAll();
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(await store.load('saved.md'), null);
    assert.equal(await store.load('pending.md'), null);
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

test('saveWindow and loadWindow maintain full disk history from 3-step RAM windows', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { maxEntries: 50, maxBytes: 100_000, debounceMs: 0 });
    const key = 'docs/long.md';

    await store.saveWindow(key, { entries: ['v0', 'v1', 'v2'], startIndex: 0, index: 2, total: 3 });
    await store.saveWindow(key, { entries: ['v1', 'v2', 'v3'], startIndex: 1, index: 3, total: 4 });
    await store.saveWindow(key, { entries: ['v3', 'v4', 'v5'], startIndex: 3, index: 5, total: 6 });

    const full = await store.load(key);
    assert.deepEqual(full, { entries: ['v0', 'v1', 'v2', 'v3', 'v4', 'v5'], index: 5 });

    // Load initial window for reopening the file at v5
    const reopenWin = await store.loadWindow(key, { expectedCurrentText: 'v5', windowSize: 3 });
    assert.deepEqual(reopenWin, {
      entries: ['v3', 'v4', 'v5'],
      startIndex: 3,
      index: 5,
      total: 6,
    });

    // External modification invalidates undo window
    assert.equal(await store.loadWindow(key, { expectedCurrentText: 'changed', windowSize: 3 }), null);

    // Paging back to targetIndex 1 loads [v0, v1, v2] centered with target at index 1 (or end)
    const olderWin = await store.loadWindow(key, { targetIndex: 1, windowSize: 3 });
    assert.deepEqual(olderWin, {
      entries: ['v0', 'v1', 'v2'],
      startIndex: 0,
      index: 1,
      total: 6,
    });

    // Branching a new edit from v2 truncates v3..v5 cleanly
    const res = await store.saveWindow(key, {
      entries: ['v1', 'v2', 'v2b'],
      startIndex: 1,
      index: 3,
      total: 4,
    });
    assert.deepEqual(res, { total: 4, index: 3 });
    assert.deepEqual(await store.load(key), { entries: ['v0', 'v1', 'v2', 'v2b'], index: 3 });
  });
});

test('saveWindow returns trimmed bounds when maxBytes evicts oldest entries on disk', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { maxEntries: 50, maxBytes: 15, debounceMs: 0 });
    const key = 'docs/big.md';

    await store.saveWindow(key, {
      entries: ['123456', 'abcdef'],
      startIndex: 0,
      index: 1,
      total: 2,
    });
    const res = await store.saveWindow(key, {
      entries: ['abcdef', 'ghijkl'],
      startIndex: 1,
      index: 2,
      total: 3,
    });
    assert.deepEqual(res, { total: 2, index: 1 });
    assert.deepEqual(await store.load(key), { entries: ['abcdef', 'ghijkl'], index: 1 });
  });
});

test('delete cancels concurrent in-flight saveWindow and leaves disk empty', async () => {
  await withTempDir(async (dir) => {
    const store = createUndoHistoryStore(dir, { debounceMs: 0 });
    const key = 'docs/tab-closed.md';

    await store.saveWindow(key, { entries: ['v0', 'v1'], startIndex: 0, index: 1, total: 2 });
    const savePromise = store.saveWindow(key, { entries: ['v1', 'v2'], startIndex: 1, index: 2, total: 3 });
    const delPromise = store.delete(key);

    await Promise.all([savePromise, delPromise]);
    await store.flush();

    assert.equal(await store.load(key), null);
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

test('undo history follows a moved file, also for a load made right away', async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-undo-move-'));
  try {
    const store = createUndoHistoryStore(dir);
    await store.save('a.md', { entries: ['one', 'two'], index: 1 });
    const moved = store.move('a.md', 'b.md');
    assert.deepEqual(await store.load('b.md'), { entries: ['one', 'two'], index: 1 });
    await moved;
    assert.equal(await store.load('a.md'), null);
    await store.flush();
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});
