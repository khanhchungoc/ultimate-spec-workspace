import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  createLocalHistoryStore,
  DEFAULT_LOCAL_HISTORY_MAX_ENTRIES,
  isLocalHistorySpecFile,
  isLocalSnapshotId,
} from '../src/localHistoryStore.ts';

test('isLocalHistorySpecFile allows markdown and spec text files and skips code files', () => {
  assert.equal(isLocalHistorySpecFile('specs/auth.md'), true);
  assert.equal(isLocalHistorySpecFile('specs/flow.mmd'), true);
  assert.equal(isLocalHistorySpecFile('specs/data.yaml'), true);
  assert.equal(isLocalHistorySpecFile('specs/schema.json'), true);
  assert.equal(isLocalHistorySpecFile('specs/login.feature'), true);
  assert.equal(isLocalHistorySpecFile('src/index.ts'), false);
  assert.equal(isLocalHistorySpecFile('src/app.py'), false);
  assert.equal(isLocalHistorySpecFile('styles/main.css'), false);
});

test('localHistoryStore records saves and external edits, deduplicates, and returns newest first', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-local-history-'));
  try {
    let tick = 1_700_000_000_000;
    const store = createLocalHistoryStore(tmpDir, { now: () => (tick += 1000) });

    const s1 = await store.record('specs/doc.md', '# v1', 'save');
    const dup = await store.record('specs/doc.md', '# v1', 'external');
    const s2 = await store.record('specs/doc.md', '# v2', 'external');
    const skippedCode = await store.record('src/app.ts', 'const x = 1;', 'save');

    assert.ok(s1);
    assert.equal(dup, null);
    assert.ok(s2);
    assert.equal(skippedCode, null);
    assert.equal(isLocalSnapshotId(s1.id), true);

    const list = await store.list('specs/doc.md');
    assert.equal(list.length, 2);
    assert.equal(list[0].id, s2.id);
    assert.equal(list[0].source, 'external');
    assert.equal(list[1].id, s1.id);
    assert.equal(list[1].source, 'save');

    assert.equal(await store.getContent('specs/doc.md', s1.id), '# v1');
    assert.equal(await store.getContent('specs/doc.md', s2.id), '# v2');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('localHistoryStore caps snapshots per file at 20 by default', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-local-history-'));
  try {
    let tick = 1_700_000_000_000;
    const store = createLocalHistoryStore(tmpDir, { now: () => (tick += 1000) });

    assert.equal(DEFAULT_LOCAL_HISTORY_MAX_ENTRIES, 20);
    for (let i = 1; i <= 25; i++) {
      await store.record('specs/doc.md', `version ${i}`, 'save');
    }

    const list = await store.list('specs/doc.md');
    assert.equal(list.length, 20);
    assert.equal(await store.getContent('specs/doc.md', list[0].id), 'version 25');
    assert.equal(await store.getContent('specs/doc.md', list[19].id), 'version 6');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('localHistoryStore persists across instances and clears on commit', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-local-history-'));
  try {
    const store1 = createLocalHistoryStore(tmpDir);
    const s1 = await store1.record('specs/doc.md', 'draft 1', 'save');
    await store1.flush();

    const store2 = createLocalHistoryStore(tmpDir);
    assert.equal((await store2.list('specs/doc.md')).length, 1);
    assert.equal(await store2.getContent('specs/doc.md', s1!.id), 'draft 1');

    await store2.clear('specs/doc.md');
    assert.deepEqual(await store2.list('specs/doc.md'), []);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('localHistoryStore evicts cached files by count and bytes while reloading from disk', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-local-history-cap-'));
  try {
    const store = createLocalHistoryStore(tmpDir, { maxCachedFiles: 2, maxCachedBytes: 25 });
    const a = await store.record('specs/a.md', '1234567890', 'save');
    const aFiles = new Set(await fs.promises.readdir(tmpDir));
    const b = await store.record('specs/b.md', 'abcdefghij', 'save');
    const abFiles = new Set(await fs.promises.readdir(tmpDir));
    const c = await store.record('specs/c.md', 'klmnopqrst', 'save');
    await store.flush();

    const allFiles = await fs.promises.readdir(tmpDir);
    assert.equal(allFiles.length, 3);
    // All three remain readable from disk even though a was evicted from the 2-file cache.
    assert.equal(await store.getContent('specs/b.md', b!.id), 'abcdefghij');
    assert.equal(await store.getContent('specs/c.md', c!.id), 'klmnopqrst');
    assert.equal(await store.getContent('specs/a.md', a!.id), '1234567890');

    // Now b is oldest (c, a are cached). Deleting b's file on disk should yield null, while c stays cached.
    const bFile = Array.from(abFiles).find((f) => !aFiles.has(f))!;
    const cFile = allFiles.find((f) => !abFiles.has(f))!;
    await fs.promises.unlink(path.join(tmpDir, bFile));
    await fs.promises.unlink(path.join(tmpDir, cFile));
    assert.equal(await store.getContent('specs/b.md', b!.id), null);
    assert.equal(await store.getContent('specs/c.md', c!.id), 'klmnopqrst');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('snapshots follow a moved file, survive deletion and expire after 30 days', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'spec-local-history-'));
  try {
    const day = 24 * 60 * 60 * 1000;
    let clock = Date.now();
    const store = createLocalHistoryStore(tmpDir, { now: () => clock, maxCachedFiles: 0 });
    await store.record('a.md', '# v1', 'save');
    const moved = store.move('a.md', 'docs/b.md');
    assert.equal((await store.list('docs/b.md')).length, 1);
    await moved;
    assert.equal((await store.list('a.md')).length, 0);

    clock += 29 * day;
    await store.retain('docs/b.md');
    clock += 29 * day;
    await store.pruneExpired();
    assert.equal((await store.list('docs/b.md')).length, 1);
    clock += 2 * day;
    await store.pruneExpired();
    assert.equal((await store.list('docs/b.md')).length, 0);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
