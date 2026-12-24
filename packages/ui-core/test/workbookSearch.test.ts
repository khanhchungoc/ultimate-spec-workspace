import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { groupTextHitsByFile, suggest, type TextHit } from '../src/search.ts';
import {
  createWorkbookSearch,
  formatCellRef,
  mergeTextHits,
  parseCellRef,
  searchWorkbookSheets,
} from '../src/workbookSearch.ts';

const SHEETS = [
  { name: 'Terms', matrix: [['Name', 'Note'], [], ['Loan', 'Asset Finance']] },
  { name: 'Q1! Lookups', matrix: [['Type'], [''], ['', '', 'asset finance / block', 'asset finance again']] },
];

async function xlsx(text: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="One" sheetId="1"/></sheets></workbook>');
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet><sheetData><row r="4"><c r="B4" t="inlineStr"><is><t>${text}</t></is></c></row></sheetData></worksheet>`
  );
  return zip.generateAsync({ type: 'uint8array' });
}

test('cell addresses read back as written, also past column Z and with "!" in the sheet name', () => {
  for (const [cell, ref] of [
    [{ sheet: 'A', row: 0, col: 0 }, 'A!A1'],
    [{ sheet: 'Q1! x', row: 11, col: 25 }, 'Q1! x!Z12'],
    [{ sheet: 'A', row: 4, col: 26 }, 'A!AA5'],
    [{ sheet: 'A', row: 4, col: 702 }, 'A!AAA5'],
  ] as const) {
    assert.equal(formatCellRef(cell), ref);
    assert.deepEqual(parseCellRef(ref), cell);
  }
  assert.equal(parseCellRef('some-heading'), null);
});

test('a workbook gives one hit for each matching row, with its sheet and cell', () => {
  const hits = searchWorkbookSheets('a.xlsx', SHEETS, ' ASSET finance ', 10);
  assert.deepEqual(hits, [
    { path: 'a.xlsx', line: 3, snippet: 'Loan · Asset Finance', headingSlug: 'Terms!B3', headingTrail: ['Terms'] },
    {
      path: 'a.xlsx',
      line: 3,
      snippet: 'asset finance / block · asset finance again',
      headingSlug: 'Q1! Lookups!C3',
      headingTrail: ['Q1! Lookups'],
    },
  ]);
  assert.equal(searchWorkbookSheets('a.xlsx', SHEETS, 'asset', 1).length, 1);

  // The same row on two sheets stays two results, in sheet order.
  const [group] = groupTextHitsByFile(hits, 'asset');
  assert.equal(new Set(group.hits.map((h) => h.id)).size, 2);
  assert.deepEqual(group.hits.map((h) => h.headingTrail?.[0]), ['Terms', 'Q1! Lookups']);
  assert.equal(suggest('asset', { files: [], textHits: hits })[0].items.length, 2);
});

test('a long row is cut around the match', () => {
  const row = [...Array.from({ length: 60 }, (_, i) => `cell ${i}`), 'needle', 'x'.repeat(300)];
  const [hit] = searchWorkbookSheets('a.xlsx', [{ name: 'S', matrix: [row] }], 'needle', 5);
  assert.ok(hit.snippet.includes('needle'));
  assert.ok(hit.snippet.length <= 162);
});

test('workbook search reads a file again only after it changed, and skips broken and large ones', async () => {
  const files: Record<string, { bytes: Uint8Array; size: number; modifiedAt: string }> = {
    'docs/a.xlsx': { bytes: await xlsx('first value'), size: 10, modifiedAt: '1' },
    'docs/broken.xlsx': { bytes: new Uint8Array([1, 2, 3]), size: 3, modifiedAt: '1' },
    'docs/huge.xlsx': { bytes: await xlsx('first value'), size: 11 * 1024 * 1024, modifiedAt: '1' },
    'other/b.xlsx': { bytes: await xlsx('first value'), size: 10, modifiedAt: '1' },
  };
  const reads: string[] = [];
  const search = createWorkbookSearch({
    listFiles: () => [...Object.keys(files), 'docs/note.md'],
    readBinary: async (path) => {
      reads.push(path);
      return files[path].bytes;
    },
    getFileInfo: async (path) => files[path],
  });
  const paths = (hits: TextHit[]) => hits.map((h) => `${h.path} ${h.headingSlug}`);

  assert.deepEqual(paths(await search('first', { limit: 10, withinPath: 'docs' })), ['docs/a.xlsx One!B4']);
  assert.deepEqual(reads, ['docs/a.xlsx', 'docs/broken.xlsx']);
  assert.equal((await search('value', { limit: 10, withinPath: 'docs' })).length, 1);
  assert.equal(reads.length, 2);

  files['docs/a.xlsx'] = { bytes: await xlsx('second value'), size: 11, modifiedAt: '2' };
  assert.deepEqual(await search('first', { limit: 10, withinPath: 'docs' }), []);
  assert.equal((await search('second', { limit: 10 })).length, 1);

  await assert.rejects(search('first', { limit: 10, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('workbook hits keep some places when plain text fills the limit', () => {
  const make = (path: string, n: number): TextHit[] => Array.from({ length: n }, (_, i) => ({ path, line: i, snippet: 'x' }));
  const count = (hits: TextHit[]) => [hits.filter((h) => h.path === 't').length, hits.filter((h) => h.path === 'w').length];
  assert.deepEqual(count(mergeTextHits(make('t', 50), make('w', 50), 50)), [38, 12]);
  assert.deepEqual(count(mergeTextHits(make('t', 5), make('w', 50), 50)), [5, 45]);
  assert.deepEqual(count(mergeTextHits(make('t', 50), [], 50)), [50, 0]);
});
