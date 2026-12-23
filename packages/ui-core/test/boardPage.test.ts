import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem } from '../src/specBoard.ts';
import { ALL_SPECS, buildSpecModel } from '../src/specView.ts';
import { createBoardPage, renderBoardPageHtml } from '../src/ui/boardPage.ts';
import type { BoardPageData, BoardPageState } from '../src/ui/boardPage.ts';

function item(key: string, extra: Partial<SpecItem> = {}): SpecItem {
  return {
    key, path: key, level: 'story', id: key.replace(/\W/g, ''), title: `Title ${key}`, status: 'To Do', priority: '',
    parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null, ...extra,
  };
}
const epic = item('loans/epic.md', { level: 'epic', id: 'EP-1', title: 'Book loans' });
const data = (items: SpecItem[], scope = ALL_SPECS): BoardPageData => ({ model: buildSpecModel(items), scope, sort: 'id' });
const render = (d: BoardPageData, state: Partial<BoardPageState> = {}): string =>
  renderBoardPageHtml(d, { query: '', shown: {}, ...state });
const count = (html: string, part: string): number => html.split(part).length - 1;

test('hostile text is escaped in content and attributes', () => {
  const evil = '"><img src=x onerror=1>';
  const d = data([
    item(`a${evil}.md`, { title: evil, id: evil, status: evil }),
    item('b.md', { status: 'Doing', dependsOn: [`a${evil}.md`], parent: 'loans/epic.md' }),
    { ...epic, title: evil },
  ]);
  const html = render(d, { query: '' });
  assert.equal(html.includes('<img'), false);
  assert.equal(render(d, { query: evil }).includes('<img'), false);
});

test('columns: Uncategorized only when the scope needs it, and it is last', () => {
  assert.equal(render(data([item('a.md')])).includes('data-bp-col="none"'), false);
  const html = render(data([item('a.md'), item('b.md', { status: 'Shelved' })]));
  assert.ok(html.indexOf('data-bp-col="closed"') < html.indexOf('data-bp-col="none"'));
  assert.ok(html.includes('<span>Shelved</span>'));
  // A search that hides the story keeps the column.
  assert.ok(render(data([item('a.md'), item('b.md', { status: 'Shelved' })]), { query: 'a.md' }).includes('data-bp-col="none"'));
});

test('a column shows 15 cards and names the next batch', () => {
  const d = data(Array.from({ length: 34 }, (_, i) => item(`s${i}.md`)));
  const html = render(d);
  assert.equal(count(html, '<article'), 15);
  assert.ok(html.includes('Show 15 more'));
  assert.ok(html.includes('<span class="sb-bp-count">34</span>'));
  assert.ok(render(d, { shown: { open: 30 } }).includes('Show 4 more'));
});

test('blocked line shows only for started stories, with one link each', () => {
  const deps = ['a.md', 'b.md'];
  const base = [item('a.md'), item('b.md')];
  assert.equal(render(data([...base, item('c.md', { dependsOn: deps })])).includes('Blocked by'), false);
  const html = render(data([...base, item('c.md', { status: 'Doing', dependsOn: deps })]));
  assert.ok(html.includes('Blocked by'));
  assert.equal(count(html, 'class="sb-bp-ref"'), 2);
});

test('stage word is the current stage; without stages the exact status shows', () => {
  const html = render(data([item('a.md', {
    status: 'Doing',
    stages: [
      { name: 'BA', value: 'Published', state: 'done' },
      { name: 'Dev', value: '', state: 'none' },
      { name: 'Test', value: '', state: 'none' },
    ],
  })]));
  assert.ok(html.includes('<span>Dev</span>'));
  assert.ok(html.includes('BA: Published, Dev: Not started, Test: Not started'));
  assert.equal(html.includes('<span>Doing</span>'), false);
  assert.ok(render(data([item('a.md', { status: 'Doing' })])).includes('<span>Doing</span>'));
});

test('parent name hides when it is the scope; Check parent names both clues', () => {
  const other = item('events/epic.md', { level: 'epic', id: 'EP-2', title: 'Author events' });
  const story = item('a.md', {
    parent: epic.key, parentReason: 'field', conflict: { parent: other.key, reason: 'folder' },
  });
  const all = render(data([epic, other, story]));
  assert.ok(all.includes('class="sb-bp-parent"'));
  assert.ok(all.includes('Kept &quot;Book loans&quot; from a parent field in the file. But the folder names &quot;Author events&quot;.'));
  const own = render(data([epic, other, story], epic.key));
  assert.equal(own.includes('class="sb-bp-parent"'), false);
  assert.ok(own.includes(`data-bp-scope="${ALL_SPECS}"`));
});

test('duplicate IDs get a hint with the other folder', () => {
  const html = render(data([item('x/one.md', { id: '001' }), item('y/one.md', { id: '001' })]));
  assert.equal(count(html, 'sb-bp-dup'), 2);
  assert.ok(html.includes('title="Same ID in y"'));
});

test('title opens a file only when the item has one', () => {
  const story = item('a.md', { parent: epic.key });
  assert.ok(render(data([epic, story], epic.key)).includes('class="sb-bp-title"'));
  assert.equal(render(data([{ ...epic, path: null }, story], epic.key)).includes('class="sb-bp-title"'), false);
  assert.equal(render(data([story])).includes('class="sb-bp-title"'), false);
});

test('empty, loading and unknown-scope states', () => {
  const story = item('a.md', { parent: epic.key });
  const scoped = render(data([epic, story], epic.key), { query: 'zzz' });
  assert.ok(scoped.includes('Clear search') && scoped.includes('Search all specs'));
  assert.equal(render(data([story]), { query: 'zzz' }).includes('Search all specs'), false);
  assert.ok(render({ model: null, scope: ALL_SPECS, sort: 'id' }).includes('Reading specs…'));
  assert.ok(render(data([])).includes('No specs found'));
  assert.ok(render(data([epic], epic.key)).includes('No stories yet'));
  assert.ok(render(data([story], 'gone.md')).includes('<span>All specs</span>'));
});

/** Only what the controller touches. */
function fakeContainer() {
  const listeners = new Map<string, (event: unknown) => void>();
  const parts = new Map<string, { innerHTML: string; textContent: string; value: string; focus(): void }>();
  const element = {
    innerHTML: '',
    scrollTop: 0,
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    querySelector(selector: string) {
      if (!parts.has(selector)) parts.set(selector, { innerHTML: '', textContent: '', value: '', focus() {} });
      return parts.get(selector)!;
    },
    querySelectorAll: () => [],
  };
  const click = (attrs: Record<string, string>) =>
    listeners.get('click')!({ target: { closest: () => ({ getAttribute: (n: string) => attrs[n] ?? null }) } });
  const type = (event: string, field: string, value: string) =>
    listeners.get(event)!({ target: { value, getAttribute: () => field } });
  return { element, parts, listeners, click, type };
}

test('controller: search, open, more, sort, scope change', () => {
  const stories = Array.from({ length: 16 }, (_, i) => item(`s${i}.md`, { parent: epic.key }));
  const d = data([epic, ...stories]);
  const dom = fakeContainer();
  const calls: string[] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, d, {
    openFile: (path) => calls.push(`file ${path}`),
    openScope: (scope) => calls.push(`scope ${scope}`),
    onSortChange: (sort) => calls.push(`sort ${sort}`),
  }, { scrollTop: 40 });
  assert.equal(dom.element.scrollTop, 40);
  const shell = dom.element.innerHTML;

  dom.type('input', 'query', 's3');
  assert.equal(dom.element.innerHTML, shell, 'the search field is not re-rendered');
  assert.equal(count(dom.parts.get('.sb-bp-results')!.innerHTML, '<article'), 1);
  assert.equal(dom.parts.get('.sb-bp-live')!.textContent, '1 story found');
  dom.click({ 'data-bp-clear': '' });
  dom.click({ 'data-bp-more': 'open' });
  assert.equal(count(dom.parts.get('.sb-bp-results')!.innerHTML, '<article'), 16);

  dom.click({ 'data-bp-open': 's1.md' });
  dom.click({ 'data-bp-open': 'not-in-the-model.md' });
  dom.click({ 'data-bp-all': '' });
  dom.type('change', 'sort', 'title');
  assert.deepEqual(calls, ['file s1.md', `scope ${ALL_SPECS}`, 'sort title']);

  dom.type('input', 'query', 'Title');
  page.update({ ...d, sort: 'title' });
  assert.deepEqual(page.getState(), { query: 'Title', shown: { open: 30 }, scrollTop: 40 });
  page.update({ ...d, scope: epic.key });
  assert.deepEqual(page.getState(), { query: 'Title', shown: {}, scrollTop: 0 });

  page.destroy();
  assert.equal(dom.listeners.size, 0);
  assert.equal(dom.element.innerHTML, '');
});
