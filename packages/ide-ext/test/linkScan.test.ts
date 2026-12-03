import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMover } from '../src/linkRewrite.ts';
import { isBinaryExtension, looksBinary, scanForLinks, searchNeedles } from '../src/linkScan.ts';

const isLinking = (f: string) => /\.(md|html)$/i.test(f);

function scan(files: Record<string, string>, moves: { from: string; to: string }[]) {
  const seen: string[] = [];
  const result = scanForLinks(
    Object.entries(files).map(([file, text]) => ({ file, text })),
    moves,
    {
      caseInsensitive: false,
      mover: makeMover(moves),
      isLinking,
      rewrite: (f) => {
        seen.push(f.file);
        return `${f.text}!`;
      },
    }
  );
  return { ...result, seen };
}

test('only files that name the moved item (or move themselves) are rewritten', () => {
  const r = scan(
    { '/w/a.md': 'see [x](docs/x.md)', '/w/b.md': 'nothing here', '/w/docs/x.md': 'self' },
    [{ from: '/w/docs/x.md', to: '/w/old/x.md' }]
  );
  assert.deepEqual(r.seen, ['/w/a.md', '/w/docs/x.md']);
  assert.deepEqual(r.affected.map((a) => a.file), ['/w/a.md', '/w/docs/x.md']);
});

test('a folder move picks up files inside it and files naming the folder', () => {
  const r = scan(
    { '/w/index.md': '[d](docs/a.md)', '/w/docs/a.md': 'plain', '/w/docs/sub/b.md': 'plain', '/w/other.md': 'no' },
    [{ from: '/w/docs', to: '/w/archive/docs' }]
  );
  assert.deepEqual(r.seen.sort(), ['/w/docs/a.md', '/w/docs/sub/b.md', '/w/index.md']);
});

test('a name with a space is found in its URI-encoded form', () => {
  const moves = [{ from: '/w/my doc.md', to: '/w/new.md' }];
  assert.deepEqual(searchNeedles(moves, false), ['my doc.md', 'my%20doc.md']);
  const r = scan({ '/w/a.md': '[d](my%20doc.md)', '/w/b.md': 'unrelated' }, moves);
  assert.deepEqual(r.seen, ['/w/a.md']);
});

test('non-linking text files that name the item are mentioned, not rewritten', () => {
  const r = scan(
    { '/w/notes.txt': 'uses x.md', '/w/x.md': 'x.md itself', '/w/code.ts': 'unrelated', '/w/a.md': 'x.md' },
    [{ from: '/w/x.md', to: '/w/y.md' }]
  );
  assert.deepEqual(r.mentioned, ['/w/notes.txt']);
  assert.deepEqual(r.affected.map((a) => a.file).sort(), ['/w/a.md', '/w/x.md']);
});

test('a moved non-linking file is never listed as mentioned', () => {
  const r = scan({ '/w/x.txt': 'x.txt' }, [{ from: '/w/x.txt', to: '/w/y.txt' }]);
  assert.deepEqual(r.mentioned, []);
});

test('case-insensitive search matches differently cased names', () => {
  const moves = [{ from: 'C:/w/Spec.md', to: 'C:/w/b/Spec.md' }];
  const r = scanForLinks([{ file: 'C:/w/a.txt', text: 'see spec.MD' }], moves, {
    caseInsensitive: true,
    mover: makeMover(moves, true),
    isLinking,
    rewrite: () => null,
  });
  assert.deepEqual(r.mentioned, ['C:/w/a.txt']);
});

test('binary detection by extension and NUL byte', () => {
  assert.equal(isBinaryExtension('/w/a.PNG'), true);
  assert.equal(isBinaryExtension('/w/a.md'), false);
  assert.equal(looksBinary(Buffer.from([65, 0, 66])), true);
  assert.equal(looksBinary(Buffer.from('plain text')), false);
});
