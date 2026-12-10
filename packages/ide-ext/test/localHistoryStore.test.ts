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
