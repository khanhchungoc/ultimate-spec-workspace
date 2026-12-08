import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createReviewedCopyStore } from '../src/reviewedCopies.ts';
import { scanReviewedCopies, type ScanFile } from '../src/reviewedScan.ts';

async function withStore(
  opts: { maxEntries?: number; maxBytes?: number },
  fn: (store: ReturnType<typeof createReviewedCopyStore>) => Promise<void>,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
  try {
    await fn(createReviewedCopyStore(dir, opts));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const file = (key: string, text: string, size = Buffer.byteLength(text)): ScanFile => ({
  key,
  size,
  read: async () => text,
});

test('baselines new files, lists changed ones, ignores unchanged and CRLF-only diffs', async () => {
  await withStore({}, async (store) => {
    const first = await scanReviewedCopies(store, [file('b.md', 'B'), file('a.md', 'A\nx\n')]);
    assert.deepEqual(first, { changed: [], deleted: [], untracked: 0 });
    assert.equal(await store.get('a.md'), 'A\nx\n');
    const second = await scanReviewedCopies(store, [
      file('b.md', 'B2'),
      file('a.md', 'A\r\nx\r\n'),
      file('c.md', 'C'),
    ]);
    assert.deepEqual(second.changed, ['b.md']);
    assert.equal(await store.get('c.md'), 'C');
  });
});

test('oversize files are untracked and never read', async () => {
  await withStore({ maxBytes: 10 }, async (store) => {
    let read = false;
    const big: ScanFile = { key: 'big.md', size: 11, read: async () => ((read = true), 'x') };
    const r = await scanReviewedCopies(store, [big]);
    assert.equal(r.untracked, 1);
    assert.equal(read, false);
    assert.equal(await store.size(), 0);
  });
});

test('at the copy limit new files are untracked and existing copies are kept', async () => {
  await withStore({ maxEntries: 2 }, async (store) => {
    await store.set('a.md', 'A');
    await store.set('b.md', 'B');
    const r = await scanReviewedCopies(store, [file('a.md', 'A'), file('b.md', 'B'), file('c.md', 'C')]);
    assert.equal(r.untracked, 1);
    assert.deepEqual((await store.keys()).sort(), ['a.md', 'b.md']);
  });
});

test('read failures are skipped', async () => {
  await withStore({}, async (store) => {
    const bad: ScanFile = { key: 'bad.md', size: 1, read: async () => { throw new Error('nope'); } };
    const r = await scanReviewedCopies(store, [bad, file('ok.md', 'ok')]);
    assert.deepEqual(r, { changed: [], deleted: [], untracked: 0 });
    assert.deepEqual(await store.keys(), ['ok.md']);
  });
});

test('deleted files are reported (sorted) unless reportDeleted is false', async () => {
  await withStore({}, async (store) => {
    await store.set('z.md', 'Z');
    await store.set('gone.md', 'G');
    await store.set('keep.md', 'K');
    const files = [file('keep.md', 'K')];
    assert.deepEqual((await scanReviewedCopies(store, files, { reportDeleted: false })).deleted, []);
    assert.deepEqual((await scanReviewedCopies(store, files)).deleted, ['gone.md', 'z.md']);
  });
});

test('results are sorted and many files are processed', async () => {
  await withStore({}, async (store) => {
    const names = Array.from({ length: 60 }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
    for (const n of names) await store.set(n, 'old');
    const r = await scanReviewedCopies(store, names.slice().reverse().map((n) => file(n, 'new')));
    assert.deepEqual(r.changed, names);
  });
});

test('baselines are flushed in batches, not one index write per file', async () => {
  await withStore({}, async (store) => {
    let calls = 0;
    const orig = store.setMany;
    store.setMany = (e) => ((calls++, orig(e)));
    const files = Array.from({ length: 450 }, (_, i) => file(`n${i}.md`, `t${i}`));
    await scanReviewedCopies(store, files);
    assert.equal(calls, 3); // 200 + 200 + 50
    assert.equal(await store.size(), 450);
  });
});

test('mtimeMs and size disk stamps skip reading unchanged files on repeat scans and invalidate on edit or store.set/move', async () => {
  await withStore({}, async (store) => {
    let reads = 0;
    const stampedFile = (key: string, text: string, mtimeMs: number): ScanFile => ({
      key,
      size: Buffer.byteLength(text),
      mtimeMs,
      read: async () => {
        reads++;
        return text;
      },
    });

    // Initial scan reads once to baseline a.md and records disk stamp.
    const first = await scanReviewedCopies(store, [stampedFile('a.md', 'hello', 1000)]);
    assert.deepEqual(first, { changed: [], deleted: [], untracked: 0 });
    assert.equal(reads, 1);

    // Repeat scan with identical mtimeMs + size must NOT read file contents.
    reads = 0;
    const second = await scanReviewedCopies(store, [stampedFile('a.md', 'hello', 1000)]);
    assert.deepEqual(second, { changed: [], deleted: [], untracked: 0 });
    assert.equal(reads, 0);

    // Changing mtimeMs or size triggers a read and detects the change.
    const edited = await scanReviewedCopies(store, [stampedFile('a.md', 'hello!', 1000)]);
    assert.deepEqual(edited.changed, ['a.md']);
    assert.equal(reads, 1);

    // Explicit store.set() clears the stamp so next scan checks content even if mtimeMs+size stayed old.
    await store.set('a.md', 'different-reviewed-copy');
    reads = 0;
    const afterSet = await scanReviewedCopies(store, [stampedFile('a.md', 'hello', 1000)]);
    assert.deepEqual(afterSet.changed, ['a.md']);
    assert.equal(reads, 1);

    // store.move() also clears the stamp on the moved key.
    await store.setMany([{ key: 'm.md', text: 'same', mtimeMs: 2000, size: 4 }]);
    await store.move('m.md', 'n.md');
    reads = 0;
    const afterMove = await scanReviewedCopies(store, [stampedFile('n.md', 'changed', 2000)]);
    assert.deepEqual(afterMove.changed, ['n.md']);
    assert.equal(reads, 1);
  });
});
