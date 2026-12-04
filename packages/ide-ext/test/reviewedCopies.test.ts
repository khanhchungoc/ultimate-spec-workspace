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
  try {
    const store = createReviewedCopyStore(dir);
    assert.equal(await store.get('docs/a.md'), null);
    await store.set('docs/a.md', '# A\n\nThe system MUST log. Tiếng Việt ✓\n');
    await store.set('docs/a.md', '# A\n\nv2\n');
    assert.equal(await store.get('docs/a.md'), '# A\n\nv2\n');
    const again = createReviewedCopyStore(dir);
    assert.equal(await again.get('docs/a.md'), '# A\n\nv2\n');
    assert.equal(await again.get('docs/b.md'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('copies over the size limit are not kept (and an older copy is dropped)', async () => {
  const dir = tempDir();
  try {
    const store = createReviewedCopyStore(dir, { maxBytes: 10 });
    await store.set('a.md', 'short');
    await store.set('a.md', 'much longer than ten bytes');
    assert.equal(await store.get('a.md'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('least recently used copies are dropped past the entry limit', async () => {
  const dir = tempDir();
  let t = 0;
  try {
    const store = createReviewedCopyStore(dir, { maxEntries: 2, now: () => ++t });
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
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('moves carry copies for a file and for everything inside a folder', async () => {
  const dir = tempDir();
  try {
    const store = createReviewedCopyStore(dir);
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
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a damaged index starts empty instead of failing', async () => {
  const dir = tempDir();
  try {
    fs.writeFileSync(path.join(dir, 'index.json'), '{not json');
    const store = createReviewedCopyStore(dir);
    assert.equal(await store.get('a.md'), null);
    await store.set('a.md', 'A');
    assert.equal(await createReviewedCopyStore(dir).get('a.md'), 'A');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
