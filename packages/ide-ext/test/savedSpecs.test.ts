import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { matchesStat } from '../src/fileStamp.ts';
import { MAX_MARKDOWN_BYTES, readMarkdownFiles } from '../src/readMarkdownFiles.ts';
import { isReallyInside } from '../src/safeFiles.ts';
import { createSavedSpecs } from '../src/savedSpecs.ts';

const SETUP = '[null,null]';
const FOUND = { items: [{ title: 'One' }], clues: [], unread: [] };
/** Longer than the time in which two changes could get the same stamp. */
const settle = () => new Promise((done) => setTimeout(done, 2100));

function workspace() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-specs-'));
  const root = path.join(base, 'ws');
  fs.mkdirSync(root);
  const savePath = path.join(base, 'storage', 'found-specs.json');
  const locate = (rel: string) => path.join(root, rel);
  const resolve = (rel: string) => (isReallyInside(locate(rel), [root]) ? locate(rel) : null);
  /** The files that each background check reported. */
  const stale: string[][] = [];
  const open = (build = 'b1', settleMs = 0) =>
    createSavedSpecs(savePath, { build: Promise.resolve(build), locate, resolve, settleMs, checkAfterMs: 0, onStale: (paths) => stale.push(paths) });
  /** What a page sends after it read the files. */
  const stamps = async (paths: string[]) => {
    const read = new Map((await readMarkdownFiles(paths, resolve)).map((file) => [file.path, file.stamp]));
    return paths.map((rel): [string, string | null] => [rel, read.get(rel) ?? null]);
  };
  return { base, root, savePath, locate, open, stale, stamps, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('saved specs survive a restart, and any change to a file makes them unused', { concurrency: true }, async (t) => {
  const paths = ['a.md', 'b.md', 'big.md', 'missing.md'];
  const changes: Record<string, (ws: ReturnType<typeof workspace>) => void> = {
    'other text': (ws) => fs.writeFileSync(ws.locate('a.md'), 'a longer text'),
    'same size and modified time': (ws) => {
      const { atime, mtime } = fs.statSync(ws.locate('b.md'));
      fs.writeFileSync(ws.locate('b.md'), 'TEXT');
      fs.utimesSync(ws.locate('b.md'), atime, mtime);
    },
    'another file in its place': (ws) => {
      fs.writeFileSync(ws.locate('new'), 'TEXT');
      fs.renameSync(ws.locate('new'), ws.locate('a.md'));
    },
    'deleted': (ws) => fs.rmSync(ws.locate('a.md')),
    'a missing file is there now': (ws) => fs.writeFileSync(ws.locate('missing.md'), 'text'),
    'a large file is small now': (ws) => fs.writeFileSync(ws.locate('big.md'), 'text'),
  };
  await Promise.all(
    Object.entries(changes).map(([name, change]) =>
      t.test(name, async () => {
        const ws = workspace();
        try {
          fs.writeFileSync(ws.locate('a.md'), 'text');
          fs.writeFileSync(ws.locate('b.md'), 'text');
          fs.writeFileSync(ws.locate('big.md'), 'x'.repeat(MAX_MARKDOWN_BYTES + 1));
          await settle();
          await ws.open().save(SETUP, await ws.stamps(paths), FOUND);
          assert.deepEqual(await ws.open().load(SETUP, paths), FOUND);
          assert.equal(await ws.open().load(SETUP, paths.slice(1)), null, 'other files');
          assert.equal(await ws.open().load('[{"a":"epic"},null]', paths), null, 'another setup');
          assert.equal(await ws.open('b2').load(SETUP, paths), null, 'another build');
          change(ws);
          assert.equal(await ws.open().load(SETUP, paths), null);
        } finally {
          ws.cleanup();
        }
      })
    )
  );
});

test('a file that changed a moment ago is saved only if it still has the text that the page read', async () => {
  const ws = workspace();
  try {
    fs.writeFileSync(ws.locate('a.md'), 'text');
    const read = await ws.stamps(['a.md']);
    await ws.open().save(SETUP, read, FOUND);
    assert.equal(await ws.open().load(SETUP, ['a.md']), null, 'too early to trust the stamp');
    await settle();
    await ws.open().save(SETUP, read, FOUND);
    assert.deepEqual(await ws.open().load(SETUP, ['a.md']), FOUND);

    fs.writeFileSync(ws.locate('a.md'), 'one!');
    const old = await ws.stamps(['a.md']);
    fs.writeFileSync(ws.locate('a.md'), 'two!');
    await settle();
    await ws.open().save(SETUP, old, { items: [{ title: 'Old' }], clues: [], unread: [] });
    assert.equal(await ws.open().load(SETUP, ['a.md']), null);
  } finally {
    ws.cleanup();
  }
});

test('a file that changed without a new time is found by the background check after a start', async () => {
  const ws = workspace();
  try {
    for (const name of ['a.md', 'b.md']) fs.writeFileSync(ws.locate(name), 'text');
    await settle();
    const paths = ['a.md', 'b.md'];
    await ws.open().save(SETUP, await ws.stamps(paths), FOUND);
    await ws.open().load(SETUP, paths);
    await new Promise((done) => setTimeout(done, 200));
    assert.deepEqual(ws.stale, [], 'nothing changed');

    // As on a drive that reports the old times: the saved stamp has the times of the new file.
    fs.writeFileSync(ws.locate('b.md'), 'TEXT');
    const now = fs.statSync(ws.locate('b.md'));
    const data = JSON.parse(fs.readFileSync(ws.savePath, 'utf8'));
    const row = data.records[0].files[1];
    row[1] = `${[now.mtimeMs, now.ctimeMs, now.size, now.ino].join(':')}|${row[1].split('|')[1]}`;
    fs.writeFileSync(ws.savePath, JSON.stringify(data));

    const store = ws.open();
    assert.deepEqual(await store.load(SETUP, paths), FOUND, 'the times say that nothing changed');
    for (let i = 0; i < 50 && ws.stale.length === 0; i++) await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(ws.stale, [['b.md']]);
    assert.equal(await store.load(SETUP, paths), null);
  } finally {
    ws.cleanup();
  }
});

test('a file without a modified or change time never counts as unchanged', async () => {
  const ws = workspace();
  try {
    fs.writeFileSync(ws.locate('a.md'), 'text');
    fs.utimesSync(ws.locate('a.md'), 0, 0);
    await settle();
    const files = await ws.stamps(['a.md']);
    assert.match(files[0][1]!, /^~/);
    await ws.open().save(SETUP, files, FOUND);
    assert.equal(await ws.open().load(SETUP, ['a.md']), null);

    const stat = fs.statSync(ws.locate('a.md'));
    for (const times of [{ mtimeMs: 0 }, { mtimeMs: 5, ctimeMs: 0 }]) {
      const none = Object.assign(Object.create(stat), times) as fs.Stats;
      assert.equal(matchesStat(none, `${[none.mtimeMs, none.ctimeMs, none.size, none.ino].join(':')}|x`), false);
    }
  } finally {
    ws.cleanup();
  }
});

test('a link that leads out of the workspace does not block the saved specs', async (t) => {
  const ws = workspace();
  try {
    fs.mkdirSync(path.join(ws.base, 'other'));
    fs.writeFileSync(path.join(ws.base, 'other', 'x.md'), 'outside');
    try {
      fs.symlinkSync(path.join(ws.base, 'other'), ws.locate('out'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      return t.skip('links are not allowed here');
    }
    const files = await ws.stamps(['out/x.md']);
    assert.deepEqual(files, [['out/x.md', null]]);
    await ws.open().save(SETUP, files, FOUND);
    assert.deepEqual(await ws.open().load(SETUP, ['out/x.md']), FOUND);
  } finally {
    ws.cleanup();
  }
});

test('no file text is written, damaged files are ignored, and clear also stops a waiting save', async () => {
  const ws = workspace();
  try {
    fs.writeFileSync(ws.locate('a.md'), 'SECRET-TEXT');
    await settle();
    const files = await ws.stamps(['a.md']);
    const store = ws.open();
    await store.save(SETUP, files, FOUND);
    const saved = fs.readFileSync(ws.savePath, 'utf8');
    assert.equal(saved.includes('SECRET-TEXT'), false);

    for (const bad of ['{"version":1,', 'null', saved.replace('"version":1', '"version":9'), '{"version":1,"build":"b1","records":[null,{"setup":"[null,null]","files":[1]}]}']) {
      fs.writeFileSync(ws.savePath, bad);
      assert.equal(await ws.open().load(SETUP, ['a.md']), null);
    }
    assert.equal(await ws.open().load(SETUP, 'a.md'), null);

    fs.writeFileSync(ws.locate('a.md'), 'new');
    const waiting = ws.open('b1', 100);
    const saving = waiting.save(SETUP, await ws.stamps(['a.md']), FOUND);
    await waiting.clear();
    await saving;
    assert.equal(fs.existsSync(ws.savePath), false);
  } finally {
    ws.cleanup();
  }
});
