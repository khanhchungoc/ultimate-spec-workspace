import assert from 'node:assert/strict';
import test from 'node:test';
import type { SpecItem } from '../src/specBoard.ts';
import { buildSpecModel } from '../src/specView.ts';
import { specTrailHtml } from '../src/ui/specStickyHeader.ts';

function item(key: string, extra: Partial<SpecItem> = {}): SpecItem {
  return {
    key, path: key, heading: null, level: 'story', id: key, title: `Title ${key}`, status: '', priority: '',
    kind: null, parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null, ...extra,
  };
}
const epic = item('e.md', { level: 'epic', id: 'EP-1', title: 'Book loans' });
const story = item('s.md', { id: 'ST-2', title: 'Return a book', parent: epic.key });

/** The text that shows: without tags, icons and hidden words. */
const shown = (html: string) => html.replace(/<svg.*?<\/svg>|<span class="sb-sr-only">.*?<\/span>/gs, '').replace(/<[^>]*>/g, ' ').trim().split(/\s+/).join(' ');

test('line 1: parents by ID only, then the ID and the full title of the item', () => {
  const model = buildSpecModel([epic, story]);
  const html = specTrailHtml(model, model.nodes.get(story.key)!, '');
  const [path, heading] = html.split('<h1');
  assert.equal(shown(path), 'All specs EP-1');
  assert.equal(shown(`<h1${heading}`), 'ST-2 Return a book');
  assert.match(heading, /class="sb-bp-h1-id">ST-2</);
});

test('line 1 of All specs has its title only', () => {
  const model = buildSpecModel([epic, story]);
  const html = specTrailHtml(model, model.all, '');
  assert.equal(shown(html), 'All specs');
  assert.equal(html.includes('<nav'), false);
  assert.equal(html.includes('sb-bp-h1-id'), false);
});

test('a title or ID from a file cannot add markup to line 1', () => {
  const evil = '"><img src=x onerror=1>';
  const parent = { ...epic, id: evil, title: evil };
  const model = buildSpecModel([parent, { ...story, id: evil, title: evil }]);
  const html = specTrailHtml(model, model.nodes.get(story.key)!, '');
  assert.equal(html.includes('<img'), false);
});
