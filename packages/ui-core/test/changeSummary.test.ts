import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFileChanges } from '../src/diff/changeSummary.ts';
import { acceptBlockDiff } from '../src/diff/diffEngine.ts';

const texts = (copy: string, cur: string) => summarizeFileChanges('s.md', copy, cur)!.lines.map((l) => l.text);

test('equal, both null, CRLF-only difference', () => {
  assert.equal(summarizeFileChanges('s.md', 'a\n', 'a\n'), null);
  assert.equal(summarizeFileChanges('s.md', null, null), null);
  assert.equal(summarizeFileChanges('s.md', '# A\r\n\r\nx\r\n', '# A\n\nx\n'), null);
});

test('added and deleted files', () => {
  const a = summarizeFileChanges('n.md', null, '# A\n\nx\n')!;
  assert.deepEqual([a.status, a.changeCount, a.linesAdded, a.linesRemoved, a.lines.length], ['added', 0, 3, 0, 0]);
  const d = summarizeFileChanges('n.md', '# A\n\nx\n', null)!;
  assert.deepEqual([d.status, d.changeCount, d.linesAdded, d.linesRemoved], ['deleted', 0, 0, 3]);
});

test('heading added, removed, renamed', () => {
  assert.deepEqual(texts('# A\n', '# A\n\n## New part\n'), ['Heading “New part” added']);
  assert.deepEqual(texts('# A\n\n## Old part\n', '# A\n'), ['Heading “Old part” removed']);
  assert.deepEqual(texts('# A\n\n## Old\n', '# A\n\n## Fresh\n'), ['Heading renamed to “Fresh”']);
});

test('paragraph edited under nearest heading; without heading', () => {
  assert.deepEqual(
    texts('# A\n\n## Scope\n\nOne two three.\n', '# A\n\n## Scope\n\nOne two four five.\n'),
    ['Paragraph under “Scope” edited']
  );
  assert.deepEqual(texts('Hello world.\n', 'Hello there.\n'), ['Paragraph edited']);
});

test('list and code added, quote removed; long heading truncated', () => {
  const long = 'x'.repeat(50);
  const t = texts(`# ${long}\n\n> q\n`, `# ${long}\n\n- a\n- b\n\n\`\`\`js\nlet a;\n\`\`\`\n`);
  assert.ok(t.some((x) => x.startsWith('List under “' + 'x'.repeat(40) + '…” ')));
  assert.ok(t.some((x) => x.startsWith('Code block under')));
  assert.ok(t.some((x) => x.startsWith('Quote under') && x.endsWith('removed')));
});

test('removed block uses heading from the copy', () => {
  const t = texts('# A\n\n## Gone\n\nText.\n\n## Stay\n\nKeep.\n', '# A\n\n## Stay\n\nKeep.\n');
  assert.ok(t.includes('Paragraph under “Gone” removed'));
});

const table = (rows: string[]) => `| Name | Val |\n|---|---|\n${rows.join('\n')}\n`;

test('table row counts', () => {
  const copy = `## Rules\n\n${table(['| a | 1 |', '| b | 2 |', '| c | 3 |'])}`;
  const cur = `## Rules\n\n${table(['| a | 1 |', '| b | 20 |', '| d | 4 |'])}`;
  const t = texts(copy, cur);
  assert.equal(t.length, 1);
  assert.match(t[0], /^Table under “Rules”: /);
  assert.match(t[0], /1 row changed/);
  const copy2 = `## Rules\n\n${table(['| a | 1 |'])}`;
  assert.deepEqual(texts(copy2, `## Rules\n\n${table(['| a | 1 |', '| b | 2 |', '| c | 3 |'])}`), [
    'Table under “Rules”: 2 rows added',
  ]);
});

test('table without heading; whole table added', () => {
  assert.deepEqual(texts('Intro.\n', `Intro.\n\n${table(['| a | 1 |'])}`), ['Table added']);
  assert.deepEqual(texts(`# H\n\n${table(['| a | 1 |'])}`, '# H\n'), ['Table under “H” removed']);
});

test('diagram lines', () => {
  const d = (code: string) => `# H\n\n\`\`\`mermaid\n${code}\n\`\`\`\n`;
  const t = texts(d('graph TD\n A-->B'), d('graph TD\n A-->C'));
  assert.equal(t.length, 1);
  assert.match(t[0], /^Diagram “.+” updated$/);
  assert.match(texts('# H\n', d('graph TD\n A-->B'))[0], /^Diagram “.+” added$/);
});

test('line counts: insert, edit, delete, CRLF', () => {
  const s = (c: string, n: string) => {
    const r = summarizeFileChanges('s.md', c, n)!;
    return [r.linesAdded, r.linesRemoved];
  };
  assert.deepEqual(s('a\nb\nc\nd\n', 'a\nb\nX\nY\nc\nd\n'), [2, 0]);
  assert.deepEqual(s('a\nb\nc\n', 'a\nB\nc\n'), [1, 1]);
  assert.deepEqual(s('a\nb\nc\nd\n', 'a\nd\n'), [0, 2]);
  assert.deepEqual(s('a\r\nb\r\nc\r\n', 'a\nb\nc\nd\n'), [1, 0]);
  assert.deepEqual(s('a\nb\nc\nd\ne\n', 'b\na\nc\ne\nd\n'), [2, 2]);
});

test('large input falls back quickly with sensible counts', () => {
  const n = 3000;
  const base = Array.from({ length: n }, (_, i) => `line ${i}`);
  const copy = base.map((l) => `x${l}`).join('\n') + '\n';
  const cur = base.map((l) => `y${l}`).join('\n') + '\n';
  const t0 = Date.now();
  const r = summarizeFileChanges('big.md', 'first\n' + copy + 'last\n', 'first\n' + cur + 'last\n')!;
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(r.linesAdded, n);
  assert.equal(r.linesRemoved, n);
});

test('accepting one change drops that line from the summary', () => {
  const copy = '# A\n\nThe system must validate every token.\n\n## B\n\nRefunds are paid within five days.\n';
  const cur = '# A\n\nThe system must validate every token twice.\n\n## B\n\nRefunds are paid within seven days.\n';
  const s = summarizeFileChanges('s.md', copy, cur)!;
  assert.equal(s.changeCount, 2);
  const next = acceptBlockDiff(copy, cur, s.lines[0].entryId);
  const s2 = summarizeFileChanges('s.md', next, cur)!;
  assert.equal(s2.changeCount, 1);
  assert.equal(s2.lines[0].text, 'Paragraph under “B” edited');
  const done = acceptBlockDiff(next, cur, s2.lines[0].entryId);
  assert.equal(summarizeFileChanges('s.md', done, cur), null);
});
