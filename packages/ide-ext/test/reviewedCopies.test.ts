import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createReviewedCopyStore } from '../src/reviewedCopies.ts';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'reviewed-'));
}

test('reviewed copies round-trip, survive a restart, and miss as null', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir);
  try {
    assert.equal(await store.get('docs/a.md'), null);
    await store.set('docs/a.md', '# A\n\nThe system MUST log. Tiếng Việt ✓\n');
    await store.set('docs/a.md', '# A\n\nv2\n');
    assert.equal(await store.get('docs/a.md'), '# A\n\nv2\n');
    await store.flush();
    const again = createReviewedCopyStore(dir);
    assert.equal(await again.get('docs/a.md'), '# A\n\nv2\n');
    assert.equal(await again.get('docs/b.md'), null);
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('copies over the size limit are not kept (and an older copy is dropped)', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { maxBytes: 10 });
  try {
    await store.set('a.md', 'short');
    await store.set('a.md', 'much longer than ten bytes');
    assert.equal(await store.get('a.md'), null);
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('least recently used copies are dropped past the entry limit', async () => {
  const dir = tempDir();
  let t = 0;
  const store = createReviewedCopyStore(dir, { maxEntries: 2, now: () => ++t });
  try {
    await store.set('a.md', 'A');
    await store.set('b.md', 'B');
    assert.equal(await store.get('a.md'), 'A'); // a is now more recent than b
    await store.set('c.md', 'C');
    assert.equal(await store.get('b.md'), null);
    assert.equal(await store.get('a.md'), 'A');
    assert.equal(await store.get('c.md'), 'C');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt'));
    assert.equal(files.length, 2);
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('moves carry copies for a file and for everything inside a folder', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir);
  try {
    await store.set('old.md', 'file');
    await store.set('specs/x.md', 'X');
    await store.set('specs/sub/y.md', 'Y');
    await store.set('specs-other/z.md', 'Z');
    await store.set('new.md', 'stale destination');
    await store.move('old.md', 'new.md');
    await store.move('specs', 'archive/specs');
    assert.equal(await store.get('old.md'), null);
    assert.equal(await store.get('new.md'), 'file');
    assert.equal(await store.get('archive/specs/x.md'), 'X');
    assert.equal(await store.get('archive/specs/sub/y.md'), 'Y');
    assert.equal(await store.get('specs-other/z.md'), 'Z'); // same prefix, different folder
    // A new file at the old path gets its own copy without touching the moved one.
    await store.set('old.md', 'brand new');
    assert.equal(await store.get('old.md'), 'brand new');
    assert.equal(await store.get('new.md'), 'file');
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a damaged index starts empty instead of failing', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir);
  try {
    fs.writeFileSync(path.join(dir, 'index.json'), '{not json');
    assert.equal(await store.get('a.md'), null);
    await store.set('a.md', 'A');
    await store.flush();
    assert.equal(await createReviewedCopyStore(dir).get('a.md'), 'A');
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('delete, keys and size', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { maxEntries: 7, maxBytes: 99 });
  try {
    assert.equal(store.maxEntries, 7);
    assert.equal(store.maxBytes, 99);
    assert.equal(await store.size(), 0);
    await store.set('a.md', 'A');
    await store.set('b/c.md', 'C');
    assert.deepEqual((await store.keys()).sort(), ['a.md', 'b/c.md']);
    assert.equal(await store.size(), 2);
    await store.delete('a.md');
    await store.delete('missing.md');
    assert.equal(await store.get('a.md'), null);
    assert.equal(await store.size(), 1);
    await store.flush();
    assert.equal(await createReviewedCopyStore(dir).size(), 1);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 1);
  } finally {
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('setMany stores many copies, saves the index once, and respects the rules', async () => {
  const dir = tempDir();
  const origRename = fs.promises.rename;
  let renames = 0;
  fs.promises.rename = (async (...a: Parameters<typeof origRename>) => {
    renames++;
    return origRename(...a);
  }) as typeof origRename;
  try {
    const store = createReviewedCopyStore(dir, { maxEntries: 250, maxBytes: 10 });
    const entries = Array.from({ length: 300 }, (_, i) => ({ key: `f${i}.md`, text: `t${i}` }));
    entries.push({ key: 'big.md', text: 'x'.repeat(50) });
    await store.setMany(entries);
    assert.equal(renames, 1);
    assert.equal(await store.size(), 250);
    assert.equal(await store.get('big.md'), null);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 250);
    assert.equal(await createReviewedCopyStore(dir).size(), 250);
  } finally {
    fs.promises.rename = origRename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteMany removes multiple copies and saves the index once', async () => {
  const dir = tempDir();
  const origRename = fs.promises.rename;
  let renames = 0;
  fs.promises.rename = (async (...a: Parameters<typeof origRename>) => {
    renames++;
    return origRename(...a);
  }) as typeof origRename;
  try {
    const store = createReviewedCopyStore(dir);
    await store.setMany([
      { key: 'a.md', text: 'A' },
      { key: 'b.md', text: 'B' },
      { key: 'c.md', text: 'C' },
    ]);
    renames = 0;
    await store.deleteMany(['a.md', 'b.md', 'missing.md']);
    assert.equal(renames, 1);
    assert.deepEqual(await store.keys(), ['c.md']);
    assert.equal(await createReviewedCopyStore(dir).size(), 1);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 1);
  } finally {
    fs.promises.rename = origRename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rapid single mutations coalesce into a single debounced index write', async () => {
  const dir = tempDir();
  const origRename = fs.promises.rename;
  let renames = 0;
  fs.promises.rename = (async (...a: Parameters<typeof origRename>) => {
    await origRename(...a);
    renames++; // counted once the file is in place, as the test reads it next
  }) as typeof origRename;
  const store = createReviewedCopyStore(dir, { indexFlushMs: 1000 });
  try {
    await store.set('a.md', 'A');
    await store.set('b.md', 'B');
    await store.move('b.md', 'b2.md');
    await store.delete('a.md');
    assert.equal(renames, 0);
    for (let i = 0; i < 100 && renames === 0; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(renames, 1);
    assert.deepEqual(await createReviewedCopyStore(dir).keys(), ['b2.md']);
  } finally {
    await store.flush();
    fs.promises.rename = origRename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('concurrent get() reads run in parallel once the index is loaded', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { indexFlushMs: 0 });
  const origReadFile = fs.promises.readFile;
  let active = 0;
  let maxActive = 0;
  try {
    await store.setMany([
      { key: 'a.md', text: 'A' },
      { key: 'b.md', text: 'B' },
      { key: 'c.md', text: 'C' },
    ]);
    fs.promises.readFile = (async (...a: Parameters<typeof origReadFile>) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 20));
      try {
        return await origReadFile(...a);
      } finally {
        active--;
      }
    }) as typeof origReadFile;
    const results = await Promise.all([store.get('a.md'), store.get('b.md'), store.get('c.md')]);
    assert.deepEqual(results, ['A', 'B', 'C']);
    assert.ok(maxActive >= 2, `expected concurrent reads, got maxActive=${maxActive}`);
  } finally {
    fs.promises.readFile = origReadFile;
    await store.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('entries older than TTL are automatically pruned on load and get', async () => {
  const dir = tempDir();
  const DAY = 24 * 60 * 60 * 1000;
  let clock = 1_700_000_000_000;
  try {
    const store = createReviewedCopyStore(dir, { now: () => clock, indexFlushMs: 0 });
    await store.set('old.md', 'old content');
    clock += 20 * DAY;
    await store.set('fresh.md', 'fresh content');

    // Advance 15 more days: old.md is 35 days old (> 30d TTL), fresh.md is 15 days old
    clock += 15 * DAY;
    assert.equal(await store.get('old.md'), null);
    assert.equal(await store.get('fresh.md'), 'fresh content');
    assert.deepEqual(await store.keys(), ['fresh.md']);

    // Reloading from disk also prunes expired entries
    clock += 31 * DAY;
    const reloaded = createReviewedCopyStore(dir, { now: () => clock, indexFlushMs: 0 });
    assert.equal(await reloaded.size(), 0);
    assert.equal(await reloaded.get('fresh.md'), null);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('clearAll removes all stored copies and index.json', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { indexFlushMs: 0 });
  try {
    await store.set('a.md', 'A');
    await store.set('b.md', 'B');
    assert.equal(await store.size(), 2);
    await store.clearAll();
    assert.equal(await store.size(), 0);
    assert.equal(await store.get('a.md'), null);
    assert.equal(fs.existsSync(path.join(dir, 'index.json')), false);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handles Object.prototype keys like toString and __proto__ safely across writes and reloads', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { indexFlushMs: 0 });
  try {
    await store.set('toString', 'copy-toString');
    await store.set('__proto__', 'copy-proto');
    assert.equal(await store.get('toString'), 'copy-toString');
    assert.equal(await store.get('__proto__'), 'copy-proto');
    assert.equal(({} as Record<string, unknown>).file, undefined);

    const reloaded = createReviewedCopyStore(dir, { indexFlushMs: 0 });
    assert.equal(await reloaded.get('toString'), 'copy-toString');
    assert.equal(await reloaded.get('__proto__'), 'copy-proto');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('overlapping folder move into subfolder keeps moved copies without throwing', async () => {
  const dir = tempDir();
  const store = createReviewedCopyStore(dir, { indexFlushMs: 0 });
  try {
    await store.set('a/x.md', 'from-parent');
    await store.set('a/sub/x.md', 'from-child');
    await store.move('a', 'a/sub');
    assert.equal(await store.get('a/x.md'), null);
    assert.equal(await store.get('a/sub/x.md'), 'from-parent');
    assert.equal(await store.get('a/sub/sub/x.md'), 'from-child');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
