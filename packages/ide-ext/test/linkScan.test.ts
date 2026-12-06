import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMover } from '../src/linkRewrite.ts';
import {
  createLinkScanner,
  isBinaryExtension,
  looksBinary,
  scanForLinks,
  searchNeedles,
  type ScanMove,
} from '../src/linkScan.ts';

const isLinking = (f: string) => /\.(md|html)$/i.test(f);

function scan(files: Record<string, string>, moves: ScanMove[], caseInsensitive = false) {
  const seen: string[] = [];
  const result = scanForLinks(
    Object.entries(files).map(([file, text]) => ({ file, text })),
    moves,
    {
      caseInsensitive,
      mover: makeMover(moves, caseInsensitive),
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

test('folder move ignores prose words, JSON keys, and identifiers while catching path references', () => {
  const r = scan(
    {
      '/w/prose.txt': 'See API references below and check "references" later.',
      '/w/code.ts': 'const references = []; function hasReferences() { return references.length; }',
      '/w/pkg.json': '{"references": ["a"], "other": "api-references/x"}',
      '/w/other.txt': 'look at docs/references.md and other_references/a.md',
      '/w/sql.txt': 'load ./references/orders.sql',
      '/w/win.txt': 'path C:\\repo\\references\\orders.sql',
      '/w/end.txt': 'open docs/references',
      '/w/link.md': '[refs](docs/references)',
      '/w/sub.md': '[a](docs/references/a.md)',
      '/w/docs/references/a.md': 'inside moved folder',
    },
    [{ from: '/w/docs/references', to: '/w/archive/references', isDir: true }]
  );
  assert.deepEqual(r.mentioned.sort(), ['/w/end.txt', '/w/sql.txt', '/w/win.txt']);
  assert.deepEqual(r.seen.sort(), ['/w/docs/references/a.md', '/w/link.md', '/w/sub.md']);
});

test('folder move matches URI-encoded spaces and encoded slashes', () => {
  const r = scan(
    {
      '/w/prose.txt': 'Check my refs in plain text',
      '/w/uri.txt': 'open my%20refs/guide.txt',
      '/w/end.txt': 'path docs%2Fmy%20refs',
    },
    [{ from: '/w/docs/my refs', to: '/w/archive/my refs', isDir: true }]
  );
  assert.deepEqual(r.mentioned.sort(), ['/w/end.txt', '/w/uri.txt']);
});

test('file move requires token/path boundaries and avoids substring false positives', () => {
  const r = scan(
    {
      '/w/index.txt': 'see index.md and ba.md and my_a.md and my-a.md and a.md.bak',
      '/w/hit1.txt': 'see docs/a.md',
      '/w/hit2.txt': 'read a.md.',
      '/w/hit3.txt': 'open (a.md#top)',
    },
    [{ from: '/w/docs/a.md', to: '/w/archive/a.md', isDir: false }]
  );
  assert.deepEqual(r.mentioned.sort(), ['/w/hit1.txt', '/w/hit2.txt', '/w/hit3.txt']);
});

test('extensionless file move ignores longer identifiers and files with extensions', () => {
  const r = scan(
    {
      '/w/false.txt': 'footnotes, notes.md, notes_v2, notesList, my_notes, notes-2',
      '/w/true1.txt': 'see docs/notes',
      '/w/true2.txt': 'check "notes" or notes.',
    },
    [{ from: '/w/docs/notes', to: '/w/archive/notes', isDir: false }]
  );
  assert.deepEqual(r.mentioned.sort(), ['/w/true1.txt', '/w/true2.txt']);
});

test('case-insensitive folder move ignores prose and matches path variants', () => {
  const r = scan(
    {
      'C:/w/prose.txt': 'API References and hasReferences()',
      'C:/w/hit.txt': 'open DOCS/REFERENCES/a.txt',
      'C:/w/end.txt': 'path docs\\References',
    },
    [{ from: 'C:/w/docs/references', to: 'C:/w/archive/references', isDir: true }],
    true
  );
  assert.deepEqual(r.mentioned.sort(), ['C:/w/end.txt', 'C:/w/hit.txt']);
});

test('createLinkScanner streams files incrementally and matches scanForLinks', () => {
  const moves: ScanMove[] = [{ from: '/w/docs/x.md', to: '/w/archive/x.md', isDir: false }];
  const scanner = createLinkScanner(moves, {
    caseInsensitive: false,
    mover: makeMover(moves, false),
    isLinking,
    rewrite: (f) => `${f.text}!`,
  });
  scanner.scanFile({ file: '/w/a.md', text: 'see docs/x.md' });
  scanner.scanFile({ file: '/w/b.md', text: 'unrelated' });
  scanner.scanFile({ file: '/w/notes.txt', text: 'mentions x.md' });
  scanner.scanFile({ file: '/w/docs/x.md', text: 'self' });
  const r = scanner.finish();
  assert.deepEqual(
    r.affected.map((a) => a.file),
    ['/w/a.md', '/w/docs/x.md']
  );
  assert.deepEqual(r.mentioned, ['/w/notes.txt']);
});
