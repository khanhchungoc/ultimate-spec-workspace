import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isBinaryExtension, looksBinary } from '../../shared/src/linkScan.ts';
import {
  collectLinkingFiles,
  decodeUtf8Exact,
  listLinkingFilesUnder,
  readTextIfSmall,
  refreshLinkRewrites,
  streamLinkingFiles,
  writeFilesAsync,
} from '../src/linkScanIO.ts';

const isLinking = (f: string) => /\.(md|html)$/i.test(f);

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'link-scan-io-test-'));
}

test('collectLinkingFiles filters to linking extensions and deduplicates across workspace and moved lists', () => {
  const result = collectLinkingFiles(
    ['/ws/a.md', '/ws/code.ts', '/ws/data.json', '/ws/page.HTML', '/ws/img.png'],
    ['/ws/a.md', '/ws/lazy/sub.md', '/ws/lazy/ignore.txt'],
    isLinking,
    false
  );
  assert.deepEqual(result, ['/ws/a.md', '/ws/page.HTML', '/ws/lazy/sub.md']);

  const winResult = collectLinkingFiles(
    ['C:\\Repo\\Docs\\Spec.md'],
    ['c:/repo/docs/spec.md', 'C:\\Repo\\Docs\\Other.html'],
    isLinking,
    true
  );
  assert.deepEqual(winResult, ['C:\\Repo\\Docs\\Spec.md', 'C:\\Repo\\Docs\\Other.html']);
});

test('listLinkingFilesUnder leaves out what symbolic links lead to', async (t) => {
  const dir = makeTempDir();
  try {
    const shared = path.join(dir, 'elsewhere');
    const copy = path.join(dir, 'copy');
    fs.mkdirSync(shared);
    fs.mkdirSync(copy);
    fs.writeFileSync(path.join(shared, 'rules.md'), '[Index](../index.md)', 'utf8');
    const own = path.join(copy, 'own.md');
    fs.writeFileSync(own, '# Own', 'utf8');
    fs.symlinkSync(shared, path.join(copy, 'shared'), 'junction');

    assert.deepEqual(await listLinkingFilesUnder([copy], isLinking), [own]);
    assert.deepEqual(await listLinkingFilesUnder([path.join(copy, 'shared')], isLinking), []);

    const fileLink = path.join(copy, 'rules.md');
    try {
      fs.symlinkSync(path.join(shared, 'rules.md'), fileLink, 'file');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EPERM') throw err;
      t.diagnostic('links to files need Developer Mode on Windows: that part is skipped');
      return;
    }
    assert.deepEqual(await listLinkingFilesUnder([copy, fileLink], isLinking), [own]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('listLinkingFilesUnder walks nested folders and respects cancellation', async () => {
  const dir = makeTempDir();
  try {
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    const f1 = path.join(dir, 'index.md');
    const f2 = path.join(dir, 'sub', 'wireframe.html');
    const f3 = path.join(dir, 'sub', 'notes.txt');
    fs.writeFileSync(f1, '# Index', 'utf8');
    fs.writeFileSync(f2, '<p>Hi</p>', 'utf8');
    fs.writeFileSync(f3, 'plain', 'utf8');

    const found = await listLinkingFilesUnder([dir, path.join(dir, 'missing.md')], isLinking);
    assert.deepEqual(found.sort(), [f1, f2].sort());

    const cancelled = await listLinkingFilesUnder([dir], isLinking, () => true);
    assert.deepEqual(cancelled, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readTextIfSmall reads valid files and skips oversized, binary, or missing files', async () => {
  const dir = makeTempDir();
  try {
    const small = path.join(dir, 'small.md');
    const huge = path.join(dir, 'huge.md');
    const nul = path.join(dir, 'nul.md');
    const img = path.join(dir, 'pic.png');
    fs.writeFileSync(small, 'hello', 'utf8');
    fs.writeFileSync(huge, 'a'.repeat(500), 'utf8');
    fs.writeFileSync(nul, Buffer.from([65, 0, 66]));
    fs.writeFileSync(img, 'not really png', 'utf8');

    assert.equal(await readTextIfSmall(small, 100, isBinaryExtension, looksBinary), 'hello');
    assert.equal(await readTextIfSmall(huge, 100, isBinaryExtension, looksBinary), null);
    assert.equal(await readTextIfSmall(nul, 100, isBinaryExtension, looksBinary), null);
    assert.equal(await readTextIfSmall(img, 100, isBinaryExtension, looksBinary), null);
    assert.equal(await readTextIfSmall(path.join(dir, 'nope.md'), 100, isBinaryExtension, looksBinary), null);
    assert.equal(await readTextIfSmall(dir, 100, isBinaryExtension, looksBinary), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('streamLinkingFiles reports progress and stops early on cancellation', async () => {
  const files = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'];
  const seen: string[] = [];
  const progress: [number, number][] = [];

  const res = await streamLinkingFiles(files, {
    concurrency: 2,
    readFile: async (f) => `content:${f}`,
    onFile: (f, text) => {
      assert.equal(text, `content:${f}`);
      seen.push(f);
    },
    onProgress: (done, total) => progress.push([done, total]),
  });

  assert.equal(res.cancelled, false);
  assert.equal(res.scanned, 5);
  assert.deepEqual(seen.sort(), files);
  assert.deepEqual(progress[progress.length - 1], [5, 5]);

  // Cancel after 1 file completes with concurrency 1.
  let stop = false;
  const seenBeforeCancel: string[] = [];
  const cancelRes = await streamLinkingFiles(files, {
    concurrency: 1,
    isCancelled: () => stop,
    readFile: async (f) => `content:${f}`,
    onFile: (f) => {
      seenBeforeCancel.push(f);
      stop = true;
    },
  });

  assert.equal(cancelRes.cancelled, true);
  assert.equal(seenBeforeCancel.length, 1);
  assert.equal(cancelRes.scanned, 1);
});

test('writeFilesAsync writes all files asynchronously and reports progress', async () => {
  const dir = makeTempDir();
  try {
    const entries = [
      { path: path.join(dir, 'one.md'), text: 'updated 1' },
      { path: path.join(dir, 'two.md'), text: 'updated 2' },
      { path: path.join(dir, 'three.html'), text: '<a href="x">3</a>' },
    ];
    const progress: [number, number][] = [];
    await writeFilesAsync(entries, {
      concurrency: 2,
      onProgress: (done, total) => progress.push([done, total]),
    });

    for (const entry of entries) {
      assert.equal(fs.readFileSync(entry.path, 'utf8'), entry.text);
    }
    assert.deepEqual(progress[progress.length - 1], [3, 3]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refreshLinkRewrites keeps edits made after the scan and skips files that cannot be read', async () => {
  const disk: Record<string, string | null> = { a: 'old link', b: 'old link', gone: null };
  const fix = (t: string) => (t.includes('old') ? t.replace('old', 'new') : null);
  const files = ['a', 'b', 'gone'].map((id) => ({ id, text: 'new link' as string | null, fix }));
  const read = async (f: { id: string }) => disk[f.id];

  disk.a = 'old link + agent edit';
  await refreshLinkRewrites(files, read);
  assert.deepEqual(files.map((f) => f.text), ['new link + agent edit', 'new link', null]);

  disk.b = 'agent already fixed the link';
  await refreshLinkRewrites(files, read);
  assert.deepEqual(files.map((f) => f.text), ['new link + agent edit', null, null]);
});

test('a file that is not UTF-8 is not read for rewriting, and a BOM survives', async () => {
  const dir = makeTempDir();
  try {
    const latin1 = path.join(dir, 'latin1.md');
    fs.writeFileSync(latin1, Buffer.from('caf\u00e9 [a](a.md)', 'latin1'));
    const skipped: string[] = [];
    assert.equal(await readTextIfSmall(latin1, 1000, isBinaryExtension, looksBinary, (f) => skipped.push(f)), null);
    assert.deepEqual(skipped, [latin1]);

    const bom = Buffer.from('\ufeffcaf\u00e9', 'utf8');
    assert.deepEqual(Buffer.from(decodeUtf8Exact(bom)!, 'utf8'), bom);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
