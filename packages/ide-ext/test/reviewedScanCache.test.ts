import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createReviewedCopyStore } from '../src/reviewedCopies.ts';
import { type ScanFile } from '../src/reviewedScan.ts';
import { createReviewedScanCache } from '../src/reviewedScanCache.ts';

async function withStore(
  opts: { maxEntries?: number; maxBytes?: number },
  fn: (store: ReturnType<typeof createReviewedCopyStore>) => Promise<void>,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-cache-'));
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

test('initial getOrScan runs full scan and repeat calls return cached shallow copies', async () => {
  await withStore({}, async (store) => {
    await store.set('a.md', 'old A');
    await store.set('gone.md', 'old G');

    const cache = createReviewedScanCache();
    assert.equal(cache.has(), false);

    let listCalls = 0;
    const listFiles = async () => {
      listCalls++;
      return [file('a.md', 'new A'), file('b.md', 'B')];
    };

    const first = await cache.getOrScan(store, listFiles);
    assert.equal(listCalls, 1);
    assert.equal(cache.has(), true);
    assert.deepEqual(first, { changed: ['a.md'], deleted: ['gone.md'], untracked: 0 });
    assert.equal(await store.get('b.md'), 'B');

    // Mutating returned arrays must not corrupt internal cache state.
    first.changed.push('mutated.md');
    first.deleted.push('mutated-del.md');

    const second = await cache.getOrScan(store, listFiles);
    assert.equal(listCalls, 1);
    assert.deepEqual(second, { changed: ['a.md'], deleted: ['gone.md'], untracked: 0 });
  });
});

test('concurrent getOrScan calls share a single in-flight scan', async () => {
  await withStore({}, async (store) => {
    await store.set('a.md', 'v1');
    const cache = createReviewedScanCache();

    let listCalls = 0;
    let release!: (files: ScanFile[]) => void;
    const listFiles = () => {
      listCalls++;
      return new Promise<ScanFile[]>((resolve) => {
        release = resolve;
      });
    };

    const p1 = cache.getOrScan(store, listFiles);
    const p2 = cache.getOrScan(store, listFiles);
    assert.equal(listCalls, 1);

    release([file('a.md', 'v2')]);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.deepEqual(r1, { changed: ['a.md'], deleted: [], untracked: 0 });
    assert.deepEqual(r2, { changed: ['a.md'], deleted: [], untracked: 0 });
    assert.notEqual(r1.changed, r2.changed);
  });
});

test('updatePath before initial scan is a no-op', async () => {
  await withStore({}, async (store) => {
    const cache = createReviewedScanCache();
    await cache.updatePath(store, 'a.md', file('a.md', 'A'));
    assert.equal(cache.has(), false);
    assert.equal(await store.get('a.md'), null);
  });
});

test('incremental updatePath handles change, CRLF equivalence, reviewed-copy save, create, delete, and ENOENT', async () => {
  await withStore({}, async (store) => {
    const cache = createReviewedScanCache();
    const neverList = async (): Promise<ScanFile[]> => {
      throw new Error('listFiles should not be called while cache is warm');
    };

    // Initial scan baselines a.md and b.md.
    const initial = await cache.getOrScan(store, async () => [
      file('a.md', 'line1\nline2\n'),
      file('b.md', 'B'),
    ]);
    assert.deepEqual(initial, { changed: [], deleted: [], untracked: 0 });

    // 1. CRLF-only change on a.md -> still unchanged.
    await cache.updatePath(store, 'a.md', file('a.md', 'line1\r\nline2\r\n'));
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: [],
      deleted: [],
      untracked: 0,
    });

    // 2. Real content change on a.md -> added to changed.
    await cache.updatePath(store, 'a.md', file('a.md', 'line1\nline2-edited\n'));
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: ['a.md'],
      deleted: [],
      untracked: 0,
    });

    // 3. Reviewed copy saved (user marks a.md reviewed) -> removed from changed.
    await store.set('a.md', 'line1\nline2-edited\n');
    await cache.updatePath(store, 'a.md', file('a.md', 'line1\nline2-edited\n'));
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: [],
      deleted: [],
      untracked: 0,
    });

    // 4. New file created -> baselined in store, not in changed.
    await cache.updatePath(store, 'c.md', file('c.md', 'C'));
    assert.equal(await store.get('c.md'), 'C');
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: [],
      deleted: [],
      untracked: 0,
    });

    // 4b. New file with baselineIfMissing: false -> NOT baselined in store.
    await cache.updatePath(store, 'd.md', file('d.md', 'D'), { baselineIfMissing: false });
    assert.equal(await store.get('d.md'), null);

    // 5. Tracked file modified then deleted -> removed from changed, added to deleted.
    await cache.updatePath(store, 'b.md', file('b.md', 'B2'));
    assert.deepEqual((await cache.getOrScan(store, neverList)).changed, ['b.md']);
    await cache.updatePath(store, 'b.md', null);
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: [],
      deleted: ['b.md'],
      untracked: 0,
    });

    // 6. Deleted file recreated with different content -> removed from deleted, added to changed.
    await cache.updatePath(store, 'b.md', file('b.md', 'B-recreated'));
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: ['b.md'],
      deleted: [],
      untracked: 0,
    });

    // 7. ENOENT during read -> treated as deleted.
    const enoentFile: ScanFile = {
      key: 'c.md',
      size: 1,
      read: async () => {
        const err = new Error('ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      },
    };
    await cache.updatePath(store, 'c.md', enoentFile);
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: ['b.md'],
      deleted: ['c.md'],
      untracked: 0,
    });

    // 8. Forgetting deleted copy removes it from deleted.
    await store.delete('c.md');
    await cache.updatePath(store, 'c.md', null);
    assert.deepEqual(await cache.getOrScan(store, neverList), {
      changed: ['b.md'],
      deleted: [],
      untracked: 0,
    });
  });
});

test('updatePath respects maxBytes and maxEntries limits', async () => {
  await withStore({ maxBytes: 10, maxEntries: 1 }, async (store) => {
    const cache = createReviewedScanCache();
    await cache.getOrScan(store, async () => [file('a.md', 'A')]);

    // Oversize file: untracked and never read.
    let readBig = false;
    const big: ScanFile = {
      key: 'big.md',
      size: 11,
      read: async () => {
        readBig = true;
        return '12345678901';
      },
    };
    await cache.updatePath(store, 'big.md', big);
    assert.equal(readBig, false);
    assert.equal((await cache.getOrScan(store, async () => [])).untracked, 1);

    // Deleting oversize file decrements untracked.
    await cache.updatePath(store, 'big.md', null);
    assert.equal((await cache.getOrScan(store, async () => [])).untracked, 0);

    // At maxEntries (1), new small file is untracked and not baselined.
    await cache.updatePath(store, 'over-limit.md', file('over-limit.md', 'hi'));
    assert.equal(await store.get('over-limit.md'), null);
    assert.equal((await cache.getOrScan(store, async () => [])).untracked, 1);
  });
});

test('updatePath arriving during an in-flight full scan is re-applied once scan finishes', async () => {
  await withStore({}, async (store) => {
    await store.set('a.md', 'v1');
    const cache = createReviewedScanCache();

    let release!: (files: ScanFile[]) => void;
    const scanPromise = cache.getOrScan(
      store,
      () =>
        new Promise<ScanFile[]>((resolve) => {
          release = resolve;
        }),
    );

    // While scan is in flight, a.md is edited on disk.
    await cache.updatePath(store, 'a.md', file('a.md', 'v2'));

    // Scan finishes with stale snapshot where a.md was still v1.
    release([file('a.md', 'v1')]);
    const res = await scanPromise;
    assert.deepEqual(res, { changed: ['a.md'], deleted: [], untracked: 0 });
  });
});

test('invalidate clears cache and discards in-flight scan result', async () => {
  await withStore({}, async (store) => {
    await store.set('a.md', 'v1');
    const cache = createReviewedScanCache();

    let release!: (files: ScanFile[]) => void;
    const staleScan = cache.getOrScan(
      store,
      () =>
        new Promise<ScanFile[]>((resolve) => {
          release = resolve;
        }),
    );

    cache.invalidate();
    assert.equal(cache.has(), false);

    release([file('a.md', 'v1')]);
    await staleScan;
    assert.equal(cache.has(), false);

    // Next getOrScan runs fresh and picks up the new content.
    let calls = 0;
    const fresh = await cache.getOrScan(store, async () => {
      calls++;
      return [file('a.md', 'v2')];
    });
    assert.equal(calls, 1);
    assert.equal(cache.has(), true);
    assert.deepEqual(fresh, { changed: ['a.md'], deleted: [], untracked: 0 });
  });
});

test('getOrScan skips reading unchanged files when mtimeMs and size match disk stamps across cache restarts', async () => {
  await withStore({}, async (store) => {
    let reads = 0;
    const stamped = (key: string, text: string, mtimeMs: number): ScanFile => ({
      key,
      size: Buffer.byteLength(text),
      mtimeMs,
      read: async () => {
        reads++;
        return text;
      },
    });

    const cache1 = createReviewedScanCache();
    await cache1.getOrScan(store, async () => [stamped('a.md', 'v1', 5000)]);
    assert.equal(reads, 1);

    // Simulate extension restart with a fresh ReviewedScanCache over the same store.
    reads = 0;
    const cache2 = createReviewedScanCache();
    const res2 = await cache2.getOrScan(store, async () => [stamped('a.md', 'v1', 5000)]);
    assert.deepEqual(res2, { changed: [], deleted: [], untracked: 0 });
    assert.equal(reads, 0);

    // Next restart where file size changed triggers read and detects change.
    reads = 0;
    const cache3 = createReviewedScanCache();
    const res3 = await cache3.getOrScan(store, async () => [stamped('a.md', 'v1-edited', 5000)]);
    assert.deepEqual(res3, { changed: ['a.md'], deleted: [], untracked: 0 });
    assert.equal(reads, 1);
  });
});
