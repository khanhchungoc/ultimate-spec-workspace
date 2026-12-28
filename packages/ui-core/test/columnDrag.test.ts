import test from 'node:test';
import assert from 'node:assert/strict';
import { columnDropAt } from '../src/ui/columnDrag.ts';

/** An element that answers `closest` for the given selectors only. */
const element = (matches: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ nodeType: 1, closest: (selector: string) => matches[selector] ?? null, ...extra }) as unknown as HTMLElement;
const column = { dataset: { dirChildren: 'docs' } };
const ROW = '.sb-colb-row[data-toggle-dir]';

test('a folder row takes a drop into the folder, anywhere else in a column into its folder', () => {
  const row = { dataset: { toggleDir: 'docs/plans' } };
  assert.deepEqual(columnDropAt(element({ [ROW]: row, '[data-dir-children]': column })), { dir: 'docs/plans', el: row });
  // A file row is not a folder row.
  assert.deepEqual(columnDropAt(element({ '[data-dir-children]': column })), { dir: 'docs', el: column });
  // The pointer is on the text of a row.
  assert.deepEqual(columnDropAt({ nodeType: 3, parentElement: element({ '[data-dir-children]': column }) } as unknown as Node), { dir: 'docs', el: column });
  // The root column.
  const root = { dataset: { dirChildren: '' } };
  assert.deepEqual(columnDropAt(element({ '[data-dir-children]': root })), { dir: '', el: root });
});

test('the scrollbar of a column takes a drop for the column, the headings column and the rest take none', () => {
  const bar = { parentElement: { querySelector: () => column } };
  assert.deepEqual(columnDropAt(element({ '.sb-colb-bar-y': bar })), { dir: 'docs', el: column });
  // The headings column has no folder, and neither has its scrollbar.
  assert.equal(columnDropAt(element({ '.sb-colb-bar-y': { parentElement: { querySelector: () => null } } })), null);
  assert.equal(columnDropAt(element({})), null);
  assert.equal(columnDropAt(null), null);
});
