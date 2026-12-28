import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileTreeNode } from '../src/adapter.ts';
import { columnFileRowHtml, columnHtml, emptyHtml, errorHtml, headingRowHtml, hiddenToggleHtml } from '../src/ui/columnRows.ts';

const EVIL = `"><img src=x onerror='boom'>&`;
const state = { cursor: false, onPath: false, open: false, headings: false, marker: { cls: '', html: '' }, copy: true };

/** The name can neither start an element nor end an attribute. */
function assertEscaped(html: string) {
  assert.doesNotMatch(html, /<img|onerror='/);
  assert.match(html, /&quot;&gt;&lt;img src=x onerror=&#39;boom&#39;&gt;&amp;/);
}

test('file and folder names are escaped in a row', () => {
  for (const kind of ['file', 'dir'] as const) {
    assertEscaped(columnFileRowHtml({ kind, name: `${EVIL}.md`, path: `d/${EVIL}.md` } as FileTreeNode, state));
  }
});

test('heading text, slug, folder names and labels are escaped', () => {
  assertEscaped(headingRowHtml({ path: EVIL, text: EVIL, slug: EVIL, depth: 2 }, 1, true, true));
  assertEscaped(columnHtml(EVIL, EVIL, EVIL, 200, ''));
  assertEscaped(hiddenToggleHtml(EVIL, false));
  assertEscaped(errorHtml(EVIL));
  assertEscaped(emptyHtml(EVIL));
});

test('only the open file is announced as the current page', () => {
  const node = { kind: 'file', name: 'a.md', path: 'a.md' } as FileTreeNode;
  assert.doesNotMatch(columnFileRowHtml(node, { ...state, cursor: true, headings: true }), /aria-current/);
  assert.match(columnFileRowHtml(node, { ...state, open: true }), /aria-current="page"/);
});
