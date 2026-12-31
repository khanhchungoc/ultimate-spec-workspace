import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem } from '../src/specBoard.ts';
import { ALL_SPECS, buildSpecModel } from '../src/specView.ts';
import { boardOptions, nextExpand, createBoardPage, renderBoardPageHtml } from '../src/ui/boardPage.ts';
import type { BoardPageData, BoardPageState } from '../src/ui/boardPage.ts';

function item(key: string, extra: Partial<SpecItem> = {}): SpecItem {
  return {
    key, path: key, heading: null, level: 'story', id: key.replace(/\W/g, ''), title: `Title ${key}`, status: 'To Do', priority: '',
    kind: null, parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null, ...extra,
  };
}
const epic = item('loans/epic.md', { level: 'epic', id: 'EP-1', title: 'Book loans' });
const data = (items: SpecItem[], scope = ALL_SPECS): BoardPageData => ({ model: buildSpecModel(items), scope, sort: 'id', view: 'board' });
const render = (d: BoardPageData, state: Partial<BoardPageState> = {}): string =>
  renderBoardPageHtml(d, { query: '', shown: {}, expanded: [], ...state });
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
  assert.ok(html.includes('</span>Shelved</span>'));
  // A search that hides the story keeps the column.
  assert.ok(render(data([item('a.md'), item('b.md', { status: 'Shelved' })]), { query: 'a.md' }).includes('data-bp-col="none"'));
});

test('the three columns always show, also without a card', () => {
  const html = render({ ...data([item('a.md', { status: 'Shelved' })]), model: buildSpecModel([item('a.md', { status: 'Shelved' })], { shelved: 'closed' }) });
  for (const column of ['open', 'progress', 'closed']) assert.ok(html.includes(`data-bp-col="${column}"`), column);
  assert.equal(html.includes('data-bp-col="none"'), false);
});

test('a card without a status is in Open, for stories and epics', () => {
  const html = render(data([epic, item('a.md', { status: '', parent: epic.key }), item('bare.md', { level: 'epic', title: 'Bare', status: '' })]));
  assert.equal(html.includes('data-bp-col="none"'), false);
  const open = html.split('data-bp-col="open"').slice(1).map((part) => part.split('</section>')[0]).join('');
  assert.ok(open.includes('>Book loans</span></span></button>') && open.includes('>Bare</span></span></button>'));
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
  assert.ok(html.includes('<span class="sb-sr-only">Blocked by </span>'), 'only the icon and the IDs are visible');
  assert.ok(html.includes('title="Blocked by amd Title a.md"'));
  assert.equal(count(html, 'class="sb-bp-ref"'), 2);
});

test('stage word is the current stage', () => {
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
});

test('the stage bar shows in every column, on cards and in the list', () => {
  const stages: SpecItem['stages'] = [{ name: 'BA', value: 'Published', state: 'done' }];
  for (const status of ['To Do', 'Doing', 'Done']) {
    const d = data([item('a.md', { status, stages })]);
    assert.equal(count(render(d), 'class="sb-bp-stage"'), 1, `card, ${status}`);
    assert.equal(count(render({ ...d, view: 'list' }, { expanded: [':no-parent'] }), 'class="sb-bp-stage"'), 1, `list, ${status}`);
  }
});

test('new and changed files have the mark of the file list, and parents have a dot', () => {
  const d = data([epic, item('a.md', { parent: epic.key }), item('b.md', { parent: epic.key }), item('c.md')]);
  assert.equal(render(d).includes('sb-tree-change'), false);
  const changes = new Map([['a.md', { kind: 'created', updating: true }], ['b.md', { kind: 'changed', updating: false }]] as const);
  // A closed card still shows that something in it changed.
  assert.equal(count(render({ ...d, changes }), 'data-kind="folder"'), 1, 'only the card with the changed stories');
  const open = render({ ...d, changes }, { expanded: [`items ${epic.key}`] });
  assert.ok(open.includes('title="New file, updating now"'));
  assert.ok(open.includes('title="Updated"'));
  assert.equal(count(render({ ...d, changes, scope: epic.key }), 'class="sb-bp-card" data-kind='), 2);
  // The epic file itself changed.
  const own = render({ ...d, view: 'list', changes: new Map([[epic.key, { kind: 'changed', updating: false }]]) });
  assert.ok(own.includes('title="Updated"'));
  assert.equal(own.includes('data-kind="folder"'), false);
  // The epic file and a story of it changed: still one mark.
  const both = render({ ...d, view: 'list', changes: new Map([...changes, [epic.key, { kind: 'changed', updating: false }]]) });
  assert.equal(count(both, 'data-kind="folder"'), 0, 'the row of the epic has its own mark only');
});

test('visuals: the names in the hint, and the mark of a changed wireframe', () => {
  const visual = (name: string, path: string | null) => ({ name, path, line: 1, shown: !path, source: '' });
  const d = { ...data([epic, item('a.md', { parent: epic.key }), item('b.md')]), visuals: new Map([['a.md', [visual('Booking <b>', 'w.html'), visual('Flow', null)]]]) };
  const html = render({ ...d, scope: epic.key });
  assert.equal(count(html, 'data-bp-visuals='), 1);
  assert.ok(html.includes('title="Show visuals: Booking &lt;b&gt;, Flow"'));
  const changes = new Map([['w.html', { kind: 'changed', updating: false }]] as const);
  const changed = render({ ...d, changes, scope: epic.key });
  assert.equal(count(changed, 'title="Updated"'), 1);
  assert.equal(changed.includes('class="sb-bp-card" data-kind'), false, 'the story file did not change');
  assert.equal(count(render({ ...d, changes }), 'data-kind="folder"'), 1, 'the epic card has a dot');
  // A list row needs its room for the name. A dot still tells that a wireframe changed.
  const list = render({ ...d, changes, scope: epic.key, view: 'list' });
  assert.equal(list.includes('data-bp-visuals='), false);
  assert.equal(count(list, 'data-kind="folder"'), 1);
});

test('Check parent names both clues on the board of the parent', () => {
  const other = item('events/epic.md', { level: 'epic', id: 'EP-2', title: 'Author events' });
  const story = item('a.md', {
    parent: epic.key, parentReason: 'field', conflict: { parent: other.key, reason: 'folder' },
  });
  const own = render(data([epic, other, story], epic.key));
  assert.ok(own.includes('Kept &quot;Book loans&quot; from a parent field in the file. But the folder names &quot;Author events&quot;.'));
  assert.ok(own.includes(`data-bp-scope="${ALL_SPECS}"`));
});

test('duplicate IDs get a hint with the other folder', () => {
  const html = render(data([item('x/one.md', { id: '001' }), item('y/one.md', { id: '001' })]));
  assert.equal(count(html, 'sb-bp-dup'), 2);
  assert.ok(html.includes('title="Same ID in y"'));
});

test('the title of a page is plain text, with or without a file', () => {
  const story = item('a.md', { parent: epic.key });
  for (const d of [data([epic, story], epic.key), data([{ ...epic, path: null }, story], epic.key), data([story])]) {
    const heading = render(d).split('<h1')[1].split('</h1>')[0];
    assert.match(heading, /<button type="button" class="sb-bp-title" data-bp-top title="[^"]+">[^<]+<\/button>/);
    assert.equal(heading.includes('data-bp-peek'), false);
  }
});

test('empty, loading and unknown-scope states', () => {
  const story = item('a.md', { parent: epic.key });
  const scoped = render(data([epic, story], epic.key), { query: 'zzz' });
  assert.ok(scoped.includes('Clear search') && scoped.includes('Search all specs'));
  assert.equal(render(data([story]), { query: 'zzz' }).includes('Search all specs'), false);
  assert.ok(render({ model: null, scope: ALL_SPECS, sort: 'id', view: 'board' }).includes('Reading specs…'));
  assert.ok(render(data([])).includes('No specs found in this workspace'));
  const oneFolder = render({ ...data([]), folder: 'a<b' });
  assert.ok(oneFolder.includes('No specs found in a&lt;b') && oneFolder.includes('Show all specs'));
  assert.ok(render(data([epic], epic.key)).includes('No stories yet'), 'its own board has no cards');
  assert.ok(render(data([story], 'gone.md')).includes('data-bp-top title="All specs">All specs</button>'));
});

test('board: an epic is one card in the column of its own status, and its stories open inside it', () => {
  const booking = { ...epic, status: 'In Progress' };
  const d = data([
    booking,
    item('a.md', { parent: epic.key, status: 'Done' }), item('b.md', { parent: epic.key, status: 'Doing', dependsOn: ['loose.md'] }),
    item('loose.md'),
  ]);
  const html = render(d);
  assert.equal(count(html, '<article'), 2, 'the epic and the story without an epic');
  const progress = html.split('data-bp-col="progress"')[1].split('</section>')[0];
  assert.ok(progress.includes('>Book loans</span></span></button>') && progress.includes('1 of 2 closed'));
  assert.equal(html.includes('Title a.md'), false, 'closed at first');
  assert.ok(html.includes(`class="sb-bp-cover" data-bp-scope="${epic.key}"`), 'the card opens the board of the epic');
  assert.ok(html.includes(`data-bp-peek="${epic.key}">Book loans</span>`), 'the title shows the spec');
  assert.ok(html.includes('</svg>2 stories<'));
  const open = render(d, { expanded: [`items ${epic.key}`] });
  assert.ok(open.includes('data-bp-peek="a.md" title="Done"') && open.includes('data-bp-peek="b.md" title="Doing"'));
  assert.equal(open.includes('Blocked by'), false, 'only the card of the story shows what blocks it');
  assert.equal(count(open, '<article'), 2, 'a story inside is not a card');
});

test('board: a parent is in the column that is further ahead, its own status or its stories', () => {
  const column = (status: string, ...stories: string[]) => {
    const html = render(data([{ ...epic, status }, ...stories.map((one, i) => item(`s${i}.md`, { parent: epic.key, status: one }))]));
    return ['open', 'progress', 'closed'].find((one) => html.split(`data-bp-col="${one}"`)[1].split('</section>')[0].includes('>Book loans</span>'));
  };
  assert.equal(column('Published'), 'open');
  assert.equal(column('Published', 'To Do'), 'open');
  assert.equal(column('Published', 'To Do', 'In Progress'), 'progress');
  assert.equal(column('Published', 'To Do', 'Done'), 'progress');
  assert.equal(column('Published', 'Done', 'Resolved'), 'closed');
  assert.equal(column('Done', 'To Do'), 'closed');
  assert.equal(column('deprecated'), 'closed');
  assert.equal(column('In Progress'), 'progress');
  assert.equal(column('In Progress', 'To Do'), 'progress');
  assert.equal(column('In Progress', 'Done'), 'closed');
  assert.equal(column('Waiting for Bob', 'To Do'), 'open');
  assert.equal(column('', 'Done'), 'closed');
});

test('board: a search opens the cards with a match and shows only the matching stories', () => {
  const second = item('two/epic.md', { level: 'epic', id: 'EP-2', title: 'Second' });
  const d = data([epic, second, item('a.md', { parent: epic.key }), item('b.md', { parent: epic.key }), item('c.md', { parent: second.key })]);
  const found = render(d, { query: 'b.md' });
  assert.ok(found.includes('Title b.md') && found.includes('aria-expanded="true" disabled'));
  assert.equal(found.includes('Title a.md') || found.includes('>Second<'), false);
});

test('list: closed at first, opens in place, and a search opens the way to its stories', () => {
  const started = item('a.md', { parent: epic.key, status: 'Doing', priority: 'High', dependsOn: ['b.md'] });
  const later = item('b.md', { parent: epic.key, dependsOn: ['c.md'] });
  const empty = item('empty.md', { level: 'epic', id: 'EP-9', title: 'Later' });
  const list = { ...data([epic, empty, started, later, item('c.md')]), view: 'list' as const };
  const closed = render(list);
  assert.ok(closed.includes('aria-expanded="false" aria-label="Items in Book loans"'));
  assert.equal(closed.includes('Title a.md'), false);
  assert.ok(closed.includes('No stories yet'));
  const open = render(list, { expanded: [epic.key] });
  assert.ok(open.includes('Title a.md') && open.includes('Doing') && open.includes('</span>High</span>'));
  assert.ok(open.includes('Blocked by') && open.includes('Depends on'));
  const found = render(list, { query: 'b.md' });
  assert.ok(found.includes('Title b.md') && found.includes('Book loans'));
  assert.equal(found.includes('Title a.md') || found.includes('Expand all') || found.includes('Later'), false);
  // An item without stories still lists what is below it.
  const initiative = item('i.md', { level: 'initiative', title: 'Grow' });
  const noStories = data([initiative, { ...empty, parent: 'i.md' }], 'i.md');
  assert.ok(render({ ...noStories, view: 'list' }).includes('Later'));
  const cards = render(noStories);
  assert.ok(cards.includes('Later') && !cards.includes('No stories yet'), 'the board shows it as a card');
});

test('board: an epic without stories is a card in the column of its own status', () => {
  const planned = item('plan/plan.epic.md', { level: 'epic', id: 'EP-7', title: 'Planned', status: 'Drafted' });
  const retired = item('old.epic.md', { level: 'epic', id: 'EP-8', title: 'Retired', status: 'deprecated' });
  const feature = item('f.md', { level: 'feature', id: 'FT-1', title: 'Calendar <b>', parent: planned.key });
  const d = {
    ...data([epic, planned, retired, feature, item('a.md', { parent: epic.key, status: 'Done' })]),
    files: new Map([[planned.key, { folder: 'plan', files: ['plan/notes.md'] }]]),
  };
  const html = render(d);
  const cell = (column: string) => html.split(`data-bp-col="${column}"`)[1].split('</section>')[0];
  assert.ok(cell('open').includes('>Planned</span></span></button>') && cell('closed').includes('>Retired</span></span></button>'));
  assert.ok(cell('open').includes(`class="sb-bp-cover" data-bp-scope="${planned.key}"`), 'the card opens the board');
  assert.ok(cell('open').includes(`data-bp-peek="${planned.key}">Planned</span>`), 'the title shows the spec');
  assert.ok(cell('open').includes('data-spec-tone="epic"'), 'the icon tells it from a story');
  assert.ok(html.includes('1 of 1 closed'), 'the progress counts stories only');
  const epicPage = render({ ...d, scope: epic.key });
  assert.ok(epicPage.includes('<div class="sb-bp-sub"><span class="sb-bp-bar"'), 'the bar is first, as in All specs');
  // One button for the items below it, one for the files of its folder.
  assert.ok(cell('open').includes('</svg>1 item<') && cell('open').includes('</svg>1 file<'));
  assert.equal(html.includes('notes.md'), false);
  const open = render(d, { expanded: [`items ${planned.key}`, `files ${planned.key}`] });
  assert.ok(open.includes('data-bp-scope="f.md"') && open.includes('Calendar &lt;b&gt;') && open.includes('data-bp-file="plan/notes.md"'));
  // An epic that is only a folder has no file, so its card opens its board.
  assert.ok(render(data([{ ...planned, path: null }])).includes(`class="sb-bp-cover" data-bp-scope="${planned.key}"`));
  assert.ok(render(d, { query: 'retired' }).includes('1 item found'));
});

test('board: epics in the "No initiative" group also show', () => {
  const initiative = item('i.md', { level: 'initiative', title: 'Grow' });
  const loose = item('late.md', { level: 'epic', title: 'Later' });
  const html = render(data([initiative, { ...epic, parent: 'i.md' }, item('a.md', { parent: epic.key }), loose]));
  assert.ok(html.includes('class="sb-bp-cover" data-bp-scope="late.md"'));
});

test('list: the status icon of a story is in the status column, and the arrow and progress columns need content', () => {
  const stories = [item('a.md', { parent: epic.key, status: 'Doing' }), item('b.md', { parent: epic.key })];
  const inEpic = render({ ...data([epic, ...stories], epic.key), view: 'list' });
  assert.match(inEpic, /<td><span class="sb-bp-line sb-bp-status" title="[^"]*"><span[^>]*data-spec-tone="progress"/);
  assert.ok(inEpic.includes('sb-bp-list is-no-progress'));
  assert.equal(inEpic.includes('sb-tree-spacer'), false, 'no row can open, so nothing is indented');
  const all = render({ ...data([epic, ...stories, item('loose.md')]), view: 'list' }, { expanded: [epic.key] });
  assert.equal(all.includes('is-no-progress'), false);
  assert.ok(all.includes('sb-tree-spacer'));
  assert.ok(all.includes(`class="sb-bp-name sb-truncate" data-bp-scope="${epic.key}"`), 'an epic opens its board, not its file');
  const blocked = render({ ...data([epic, stories[1], { ...stories[0], dependsOn: ['b.md'] }], epic.key), view: 'list' });
  assert.equal(blocked.includes('is-no-progress'), false, 'the blocked line needs the column');
});

test('list text is escaped', () => {
  const evil = '"><img src=x onerror=1>';
  const d = data([{ ...epic, title: evil }, item('a.md', { title: evil, id: evil, status: evil, parent: epic.key })]);
  assert.equal(render({ ...d, view: 'list' }, { expanded: [epic.key] }).includes('<img'), false);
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
  // `closest` finds the pressed element, and nothing around it.
  const click = (attrs: Record<string, string>) =>
    listeners.get('click')!({ target: { closest: () => ({ getAttribute: (n: string) => attrs[n] ?? null, setAttribute: () => {}, closest: () => null, matches: () => false }) } });
  const type = (event: string, field: string, value: string) =>
    listeners.get(event)!({ target: { value, getAttribute: () => field } });
  return { element, parts, listeners, click, type };
}

test('nothing on the page opens the full page: titles, IDs and links show the sheet', () => {
  const blocker = item('b.md', { id: 'US-1', parent: epic.key });
  const blocked = item('a.md', { id: 'US-2', parent: epic.key, status: 'In Progress', dependsOn: ['b.md'] });
  const d = data([epic, blocker, blocked], epic.key);
  const cardOf = (html: string, key: string) => html.split('<article').find((part) => part.includes(`data-bp-peek="${key}"`) && part.includes('sb-bp-cover'))!;
  const card = render(d).split('<article').find((part) => part.includes('class="sb-bp-cover" data-bp-peek="a.md"'))!;
  assert.match(card, /class="sb-bp-id" title=/, 'the whole card of a story does the same');
  assert.match(card, /class="sb-bp-ref" data-bp-peek="b\.md"/);
  const list = render({ ...d, view: 'list' });
  assert.match(list, /class="sb-bp-ref" data-bp-peek="b\.md"/);
  assert.match(list, /class="sb-bp-name sb-truncate" data-bp-peek="a\.md"/);
  // The ID of a parent on its card shows its spec. The header has the ID before its title, which shows no spec.
  assert.match(list, /class="sb-bp-title" data-bp-top [^>]*>Book loans</);
  assert.match(render({ ...d, scope: ALL_SPECS }), /class="sb-bp-id" data-bp-peek="loans\/epic\.md"/);
  for (const html of [list, render(d), render({ ...d, scope: ALL_SPECS })]) assert.equal(html.includes('data-bp-open'), false);
  const deleted = render({ ...d, changes: new Map([['b.md', { kind: 'deleted' as const, updating: false }]]) });
  assert.equal(cardOf(deleted, 'b.md').includes('aria-haspopup'), false, 'a deleted story shows nothing');
});

test('controller: middle-click and Ctrl+click open a new tab, and a plain click does not', () => {
  const story = item('s1.md', { parent: epic.key });
  const inside = item('all.md#pick-a-date', { path: 'all.md', heading: 'pick-a-date', parent: epic.key });
  const dom = fakeContainer();
  const calls: string[] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, data([epic, story, inside], epic.key), {
    peekSpec: (path) => calls.push(`sheet ${path}`),
    previewFile: () => {},
    openVisuals: () => {},
    openScope: (scope) => calls.push(`scope ${scope}`),
    onSortChange: () => {},
    onViewChange: () => {},
    openFileInNewTab: (path, heading) => calls.push(`new file ${path}${heading ? `#${heading}` : ''}`),
    openScopeInNewTab: (scope) => calls.push(`new scope ${scope}`),
  }, {});
  const press = (type: string, attrs: Record<string, string>, more: object) => {
    let prevented = false;
    const el = { getAttribute: (n: string) => attrs[n] ?? null, closest: () => null, matches: () => false };
    const closest = (selector: string) => (selector === '[data-bp-tab]' && !attrs['data-bp-tab'] ? null : el);
    dom.listeners.get(type)!({ target: { closest }, preventDefault: () => { prevented = true; }, ...more });
    return prevented;
  };
  press('click', { 'data-bp-peek': 's1.md' }, { button: 0 });
  press('click', { 'data-bp-peek': 's1.md' }, { button: 0, ctrlKey: true });
  press('click', { 'data-bp-scope': epic.key }, { button: 0, metaKey: true });
  assert.ok(press('mousedown', { 'data-bp-peek': 's1.md' }, { button: 1 }), 'no scroll mode');
  press('auxclick', { 'data-bp-peek': 's1.md' }, { button: 1 });
  press('auxclick', { 'data-bp-peek': 's1.md' }, { button: 2 });
  press('auxclick', { 'data-bp-peek': inside.key }, { button: 1 });
  press('auxclick', { 'data-bp-peek': 'not-in-the-model.md' }, { button: 1 });
  assert.equal(press('mousedown', { 'data-bp-tab': 'list' }, { button: 1 }), false, 'a host without tabs for a view keeps the middle button');
  assert.deepEqual(calls, ['sheet s1.md', 'new file s1.md', `new scope ${epic.key}`, 'new file s1.md', 'new file all.md#pick-a-date']);
  page.destroy();
  assert.equal(dom.listeners.size, 0);
});

test('controller: search, open, more, sort, scope change', () => {
  const stories = Array.from({ length: 16 }, (_, i) => item(`s${i}.md`, { parent: epic.key }));
  const all = data([epic, ...stories]);
  const d = { ...all, scope: epic.key };
  const dom = fakeContainer();
  const calls: string[] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, d, {
    peekSpec: (path) => calls.push(`sheet ${path}`),
    previewFile: (path) => calls.push(`preview ${path}`),
    openVisuals: (path) => calls.push(`visuals ${path}`),
    openScope: (scope) => calls.push(`scope ${scope}`),
    showAllFolders: () => calls.push('all folders'),
    onSortChange: (sort) => calls.push(`sort ${sort}`),
    onViewChange: (view) => calls.push(`view ${view}`),
  }, { scrollTop: 40 });
  assert.equal(dom.element.scrollTop, 40);
  const shell = dom.element.innerHTML;

  dom.type('input', 'query', 's3');
  assert.equal(dom.element.innerHTML, shell, 'the search field is not re-rendered');
  assert.equal(count(dom.parts.get('.sb-bp-results')!.innerHTML, '<article'), 1);
  assert.equal(dom.parts.get('.sb-bp-live')!.textContent, '1 story found');
  dom.click({ 'data-bp-clear': 'query' });
  dom.click({ 'data-bp-all-folders': '' });
  assert.equal(calls.pop(), 'all folders');
  dom.click({ 'data-bp-more': 'open' });
  assert.equal(count(dom.parts.get('.sb-bp-results')!.innerHTML, '<article'), 16);

  dom.click({ 'data-bp-peek': 's1.md' });
  dom.click({ 'data-bp-peek': 'not-in-the-model.md' });
  dom.click({ 'data-bp-all': '' });
  assert.deepEqual(calls, ['sheet s1.md', `scope ${ALL_SPECS}`]);

  dom.type('input', 'query', 'Title');
  page.update({ ...d, sort: 'title' });
  assert.deepEqual(page.getState(), { query: 'Title', shown: { open: 30 }, expanded: [], scrollTop: 40 });
  page.update(all);
  assert.deepEqual(page.getState(), { query: 'Title', shown: {}, expanded: [], scrollTop: 0 });
  // All specs: the epic is one card, and its stories open inside it.
  dom.type('input', 'query', '');
  const results = () => dom.parts.get('.sb-bp-results')!.innerHTML;
  const inside = () => count(results(), 'class="sb-bp-file"');
  assert.equal(count(results(), '<article'), 1);
  assert.equal(inside(), 0);
  dom.click({ 'data-bp-toggle': `items ${epic.key}` });
  assert.equal(inside(), 16);
  dom.click({ 'data-bp-toggle': `items ${epic.key}` });
  assert.equal(inside(), 0);

  // A tab only tells the host: the host draws the page again. The open tab does nothing.
  dom.click({ 'data-bp-tab': 'list' });
  assert.equal(calls.at(-1), 'view list');
  page.update({ ...all, sort: 'title', view: 'list' });
  dom.click({ 'data-bp-tab': 'list' });
  assert.equal(calls.filter((call) => call.startsWith('view')).length, 1);
  dom.type('input', 'query', 'x');
  dom.type('input', 'query', '');
  const rows = () => count(dom.parts.get('.sb-bp-results')!.innerHTML, '<tr');
  assert.equal(rows(), 2, 'the header and one closed epic');
  dom.click({ 'data-bp-toggle': epic.key });
  assert.equal(rows(), 18);
  dom.click({ 'data-bp-toggle': epic.key });
  assert.equal(rows(), 2);

  page.destroy();
  assert.equal(dom.listeners.size, 0);
  assert.equal(dom.element.innerHTML, '');
});

test('a work item shows its type as an escaped word on the card and in the list', () => {
  const d = data([item('a.md', { kind: 'bug' }), item('b.md')]);
  for (const html of [render(d), render({ ...d, view: 'list' }, { expanded: [':no-parent'] })]) {
    assert.equal(count(html, 'class="sb-bp-kind"'), 1);
    assert.ok(html.includes('<span class="sb-sr-only">Type: </span>Bug</span>'));
  }
  assert.equal(render(data([item('a.md', { kind: '<b>' })])).includes('<b>'), false);
});

test('items inside a file: the heading opens, only the top item shows a change, visuals are per item', () => {
  const file = item('b.md', { level: 'epic', id: 'EP-9' });
  const part = item('b.md#story-11', { path: 'b.md', heading: 'story-11', parent: 'b.md' });
  const visual = { name: 'Flow', path: null, line: 1, shown: true, source: '' };
  const d: BoardPageData = {
    ...data([file, part]),
    changes: new Map([['b.md', { kind: 'changed', updating: false }]]),
    visuals: new Map([[part.key, [visual]]]),
  };
  const html = render({ ...d, scope: file.key });
  assert.equal(count(html, 'title="Updated"'), 1, 'only the file item shows the mark');
  assert.equal(html.includes('class="sb-bp-card" data-kind'), false);
  assert.ok(html.includes(`data-bp-visuals="${part.key}"`));
  const dom = fakeContainer();
  const calls: unknown[][] = [];
  createBoardPage(dom.element as unknown as HTMLElement, d, {
    peekSpec: (path, heading) => calls.push([path, heading]),
    previewFile: () => {}, openVisuals: () => {}, openScope: () => {}, onSortChange: () => {}, onViewChange: () => {},
  }, { scrollTop: 0 });
  dom.click({ 'data-bp-peek': part.key });
  dom.click({ 'data-bp-peek': file.key });
  assert.deepEqual(calls, [['b.md', 'story-11'], ['b.md', null]]);
});

test('the header shows the summary, visuals, status and priority of a parent, without fields or buttons to read it', () => {
  const d = data([{ ...epic, priority: 'High' }, item('a.md', { parent: epic.key })], epic.key);
  const visuals = new Map([[epic.key, [{ name: 'Flow', line: 1, path: null, shown: true, source: '' }]]]);
  const head = render({ ...d, about: { summary: 'Rooms <b>fast</b>' }, visuals }).split('</header>')[0];
  assert.ok(head.includes('<p class="sb-bp-summary">Rooms &lt;b&gt;fast&lt;/b&gt;</p>'));
  assert.equal(count(head, `data-bp-visuals="${epic.key}"`), 1);
  assert.ok(head.includes('High</span>'));
  assert.ok(head.includes('<span class="spec-frontmatter-status" data-status="waiting">To Do</span>'), 'the status is the pill of the metadata');
  for (const gone of ['sb-bp-read', 'View full spec', '<dl', 'Edit']) assert.equal(head.includes(gone), false, gone);
  assert.equal(render({ ...d, about: { summary: '' } }).includes('sb-bp-about'), false, 'nothing to say, no box');
  assert.ok(render({ ...d, visuals }).includes('sb-bp-about'), 'visuals alone keep the box');
  assert.equal(render({ ...d, scope: ALL_SPECS, about: { summary: 'x' } }).includes('sb-bp-about'), false);
});

test('the buttons of a card are on the line of a problem, below a stage, or else on the ID line', () => {
  const stages: SpecItem['stages'] = [{ name: 'Dev', value: 'Doing', state: 'doing' }];
  const line = (extra: Partial<SpecItem>) => {
    const d = data([item('a/a.md', extra), item('b.md')]);
    const html = render({ ...d, files: new Map([['a/a.md', { folder: 'a', files: ['a/x.txt'] }]]) });
    return html.split('sb-bp-extras')[0].match(/.*class="(sb-bp-(?:meta|problems))"/s)![1];
  };
  assert.equal(line({}), 'sb-bp-meta');
  assert.equal(line({ status: 'Doing', stages }), 'sb-bp-problems');
  assert.equal(line({ status: 'Doing', stages, dependsOn: ['b.md'] }), 'sb-bp-problems');
});

test('a story card shows its exact status, unless it is the same as the column title', () => {
  const statusOf = (extra: Partial<SpecItem>) =>
    /class="sb-bp-state[^>]*><span[^>]*>Status: <\/span>([^<]*)</.exec(render(data([item('a.md', extra)])))?.[1] ?? null;
  for (const status of ['Ready for Dev', 'Code Review', 'Done', 'Cancelled', 'Shelved']) assert.equal(statusOf({ status }), status);
  for (const status of ['Open', 'in progress', 'in-progress', 'Closed', '']) assert.equal(statusOf({ status }), null, status);
  const stages: SpecItem['stages'] = [{ name: 'Dev', value: 'Doing', state: 'doing' }];
  assert.equal(statusOf({ status: 'Doing', stages }), 'Doing', 'also with delivery stages');
  assert.equal(render(data([{ ...epic, status: 'Draft' }])).includes('sb-bp-state'), false, 'the column of an epic can come from its stories');
});

test('each card names its level before the title', () => {
  const levelOf = (level: SpecItem['level']) =>
    /class="sb-bp-cover"[^>]*><span class="sb-bp-level" data-spec-tone="(\w+)" title="(\w+)"/.exec(render(data([item('a.md', { level })])))?.slice(1);
  assert.deepEqual(levelOf('story'), ['story', 'Story']);
  assert.deepEqual(levelOf('feature'), ['feature', 'Feature']);
  assert.deepEqual(levelOf('epic'), ['epic', 'Epic']);
  assert.deepEqual(levelOf('initiative'), ['initiative', 'Initiative']);
});

test('one search finds epics, features and stories, also with words from both', () => {
  const feature = item('f.md', { level: 'feature', id: 'F-1', title: 'Card payments', parent: epic.key });
  const other = item('e2.md', { level: 'epic', id: 'EP-2', title: 'Reports' });
  const empty = item('e3.md', { level: 'epic', id: 'EP-3', title: 'Nothing here' });
  const d = data([
    epic, feature, other, empty, item('pay.md', { parent: feature.key }), item('late.md', { parent: epic.key }),
    item('chart.md', { parent: other.key }), item('loose.md', { title: 'Reports loose' }),
  ]);
  const shows = (html: string) => ['pay.md', 'late.md', 'chart.md', 'Reports loose'].filter((name) => html.includes(name));
  // An epic shows with its stories, and a story with the same word shows too.
  assert.deepEqual(shows(render(d, { query: 'REP' })), ['chart.md', 'Reports loose']);
  assert.deepEqual(shows(render(d, { query: 'ep-1' })), ['late.md']);
  // Only the feature matches: its epic opens and lists it.
  const byFeature = render(d, { query: 'payments card' });
  assert.ok(byFeature.includes('data-bp-scope="f.md"'));
  assert.deepEqual(shows(byFeature), []);
  // One word from the epic and one from the story.
  assert.deepEqual(shows(render(d, { query: 'loans late' })), ['late.md']);
  assert.ok(render(d, { query: 'reports pay' }).includes('No stories match this search.'));
  const list = render({ ...d, view: 'list' }, { query: 'payments' });
  assert.ok(list.includes('Book loans'));
  assert.deepEqual(shows(list), ['pay.md']);
  assert.ok(render({ ...d, view: 'list' }, { query: 'nothing' }).includes('Nothing here'), 'the list shows an epic without stories');
  // On its own board, the title of the epic does not count.
  assert.deepEqual(shows(render({ ...d, scope: epic.key }, { query: 'loans' })), []);
  assert.equal(count(render(d), 'type="search"'), 1);
});

test('the header has the ID once, before its title, and the files are in the Files tab', () => {
  const d = { ...data([epic, item('a.md', { parent: epic.key })], epic.key), files: new Map([[epic.key, { folder: 'loans', files: ['loans/api.md'] }]]) };
  const head = render(d).split('</header>')[0];
  assert.equal(head.includes('sb-bp-files-toggle') || head.includes('data-bp-file'), false);
  assert.ok(render({ ...d, view: 'files' }).includes('data-bp-file="loans/api.md"'));
  assert.match(head.split('<h1')[1].split('</h1>')[0], /class="sb-bp-h1-id">EP-1</);
  assert.equal(count(head, '>EP-1<'), 1);
});

test('a card, a row and the title copy the path of their file, and a folder copies its own path', () => {
  const d = data([epic, item('a.md', { parent: epic.key })]);
  const path = `data-bp-copy="${epic.path}"`;
  assert.ok(render(d).includes(path));
  assert.ok(render({ ...d, scope: epic.key }).includes('data-bp-copy="a.md"'));
  assert.equal(count(render({ ...d, view: 'list' }), path), 1);
  assert.equal(count(render({ ...d, scope: epic.key }), path), 1);
  assert.ok(render(data([{ ...epic, path: null }, item('a.md', { parent: epic.key })], epic.key)).includes(`data-bp-copy="${epic.key}"`));
});

test('the path before the title leads back to all specs, and all specs has none', () => {
  const d = data([epic, item('a.md', { parent: epic.key })], epic.key);
  assert.match(render(d), /sb-bp-trail"><nav aria-label="Path">.*data-bp-scope=":all" title="All specs">.*?All specs<\/button>.*<\/nav><h1/s);
  assert.equal(render({ ...d, scope: ALL_SPECS }).includes('sb-bp-crumb'), false);
});

test('the sort by last update shows only if the times can be read', () => {
  const d = data([epic, item('a.md', { parent: epic.key })]);
  const calls: string[] = [];
  const labels = (one: BoardPageData) =>
    boardOptions(one, (sort) => calls.push(sort), () => calls.push('columns')).flatMap((entry) => (typeof entry === 'object' && 'label' in entry ? [entry] : []));
  assert.deepEqual(labels(d).map((one) => one.label), ['Priority', 'ID', 'Title', 'Blocked first', 'Columns…']);
  const all = labels({ ...d, times: new Map() });
  assert.ok(all.some((one) => one.label === 'Last updated'));
  assert.deepEqual(all.filter((one) => one.checked).map((one) => one.label), ['ID']);
  for (const one of all) one.run();
  assert.deepEqual(calls, ['priority', 'id', 'title', 'updated', 'blocked', 'columns']);
});

test('one menu entry: it closes all rows if one is open, else it opens all, in both views', () => {
  const two = item('two/epic.md', { level: 'epic', id: 'EP-2', title: 'Two' });
  const d = data([epic, two, item('a.md', { parent: epic.key }), item('b.md', { parent: two.key })]);
  for (const view of ['board', 'list'] as const) {
    const key = (one: string): string => (view === 'board' ? `items ${one}` : one);
    const next = (expanded: string[], query = '') => nextExpand({ ...d, view }, { query, shown: {}, expanded });
    const all = [key(epic.key), key(two.key)];
    assert.deepEqual(next([]), { label: 'Expand all', icon: 'expand-all', open: all }, view);
    for (const some of [[all[0]], all]) assert.deepEqual(next(some), { label: 'Collapse all', icon: 'collapse-all', open: [] }, view);
    assert.equal(next([], 'Title'), null, 'a search shows only what it found');
  }
  const entry = { label: 'Expand all', icon: 'expand-all' as const, run() {} };
  assert.deepEqual(boardOptions(d, () => {}, undefined, entry).slice(0, 2), [entry, 'separator']);
});

test('a story that is a folder shows its files on the card and as rows in the list, and they are no stories', () => {
  const files = new Map([['s/s.md', { folder: 's', files: ['s/plan.md', 's/<b>/x.md'] }]]);
  const d: BoardPageData = { ...data([item('s/s.md'), item('b.md')]), files };
  const closed = render(d);
  assert.equal(count(closed, 'data-bp-file='), 0);
  assert.ok(closed.includes('2 files<span class="sb-sr-only"> in the folder of Title s/s.md'), closed);
  const open = render(d, { expanded: ['s/s.md'] });
  assert.ok(open.includes('data-bp-file="s/plan.md"'));
  assert.ok(open.includes('<span class="sb-bp-dir">&lt;b&gt;/</span>x.md'));
  const list = render({ ...d, view: 'list' }, { expanded: [':no-parent', 's/s.md'] });
  assert.equal(count(list, 'sb-bp-file-row'), 2);
  assert.equal(list.includes('<b>/'), false);
});

test('a parent that is a folder shows all its files too, and a click shows the file over the board', () => {
  const story = item('s.md', { parent: epic.key });
  const files = new Map([[epic.key, { folder: 'e', files: Array.from({ length: 12 }, (_, i) => `e/f${i}.md`) }]]);
  const d: BoardPageData = { ...data([epic, story]), files };
  const key = `files ${epic.key}`;
  assert.equal(count(render(d), 'data-bp-file='), 0);
  assert.equal(count(render(d, { expanded: [key] }), 'data-bp-file='), 12);
  // The page of the parent itself has them in its Files tab, not on the board.
  assert.equal(count(render({ ...d, scope: epic.key }, { expanded: [key] }), 'data-bp-file='), 0);
  assert.equal(count(render({ ...d, scope: epic.key, view: 'files' }), 'data-bp-file='), 12);

  const list: BoardPageData = { ...d, view: 'list' };
  assert.equal(count(render(list, { expanded: [epic.key] }), 'sb-bp-file-row'), 12);
  assert.equal(count(render(list, { expanded: [epic.key], query: 'Title' }), 'sb-bp-file-row'), 0, 'a search shows stories');

  const dom = fakeContainer();
  const calls: string[] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, d, {
    previewFile: (path) => calls.push(`preview ${path}`),
    openVisuals() {}, openScope() {}, onSortChange() {}, onViewChange() {},
  }, {});
  dom.click({ 'data-bp-toggle': key });
  assert.equal(count(dom.parts.get('.sb-bp-results')!.innerHTML, 'data-bp-file='), 12);
  dom.click({ 'data-bp-file': 'e/f1.md' });
  assert.deepEqual(calls, ['preview e/f1.md']);
  page.destroy();
});

const tabsOf = (html: string): string[] => [...html.matchAll(/data-bp-tab="(\w+)" aria-selected="(\w+)"/g)].map((m) => (m[2] === 'true' ? `[${m[1]}]` : m[1]));

test('tabs: a spec page adds Spec with the level icon and its change mark, and a group has only Board and List', () => {
  const d = data([epic, item('a.md', { parent: epic.key })], epic.key);
  assert.deepEqual(tabsOf(render(d)), ['[board]', 'list'], 'no file page');
  const page: BoardPageData = { ...d, page: { tabs: true }, view: 'spec', changes: new Map([[epic.key, { kind: 'changed', updating: false }]]) };
  const html = render(page);
  assert.deepEqual(tabsOf(html), ['board', 'list', '[spec]']);
  const spec = html.split('data-bp-tab="spec"')[1].split('</button>')[0];
  assert.ok(spec.includes('data-spec-tone="epic"') && spec.includes('title="Updated"'));
  assert.equal(html.split('<div class="sb-bp-results">')[1].replace(/<\/div>/g, ''), '', 'the file shows below, not the board');
  assert.deepEqual(tabsOf(render({ ...data([epic, item('a.md', { parent: epic.key })]) })), ['[board]', 'list']);
});

test('tabs: a story has none without files, and Spec and Files with them', () => {
  const story: BoardPageData = { ...data([item('s/s.md')], 's/s.md'), page: { tabs: false }, view: 'spec' };
  assert.equal(render(story).includes('role="tablist"'), false);
  assert.equal(render(story).includes('sb-bp-tabrow'), false);
  const files = new Map([['s/s.md', { folder: 's', files: ['s/plan.md', 's/<b>.md'] }]]);
  const html = render({ ...story, files });
  assert.deepEqual(tabsOf(html), ['[spec]', 'files']);
  assert.ok(html.includes('Files <span class="sb-bp-count">2</span>'));
  const open = render({ ...story, files, view: 'files' });
  assert.ok(open.includes('data-bp-file="s/plan.md"'));
  assert.equal(open.includes('<b>.md'), false, 'file names are escaped');
});

test('Files tab: only with files, and an open tab stays after the last file is gone', () => {
  const d = data([epic, item('a.md', { parent: epic.key })], epic.key);
  assert.equal(render(d).includes('data-bp-tab="files"'), false);
  const gone = render({ ...d, view: 'files', files: new Map() });
  assert.deepEqual(tabsOf(gone), ['board', 'list', '[files]']);
  assert.ok(gone.includes('No files'));
});

test('search and board options are on the tab row of Board and List only', () => {
  const d = { ...data([epic, item('a.md', { parent: epic.key })], epic.key), page: { tabs: true }, files: new Map([[epic.key, { folder: 'l', files: ['l/x.md'] }]]) };
  for (const view of ['board', 'list', 'spec', 'files'] as const) {
    const html = render({ ...d, view });
    const tools = view === 'board' || view === 'list';
    assert.equal(html.includes('type="search"'), tools, view);
    assert.equal(html.includes('data-bp-options'), tools, view);
  }
});

test('controller: Ctrl+click and middle-click on a tab open it in a new tab and keep this one', () => {
  const dom = fakeContainer();
  const calls: string[] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, { ...data([epic, item('a.md', { parent: epic.key })], epic.key), page: { tabs: true } }, {
    previewFile() {}, openVisuals() {}, openScope() {}, onSortChange() {},
    onViewChange: (view) => calls.push(`view ${view}`),
    openTabInNewTab: (view) => calls.push(`new ${view}`),
  }, {});
  const tab = { getAttribute: (n: string) => (n === 'data-bp-tab' ? 'spec' : null), closest: () => null, matches: () => false };
  const press = (type: string, more: object) => dom.listeners.get(type)!({ target: { closest: () => tab }, preventDefault() {}, ...more });
  press('click', { button: 0, ctrlKey: true });
  press('auxclick', { button: 1 });
  press('click', { button: 0 });
  assert.deepEqual(calls, ['new spec', 'new spec', 'view spec']);
  page.destroy();
});

const pinData = (pins: string[], view: 'board' | 'list' = 'board'): BoardPageData => ({
  ...data([epic, item('a.md', { parent: epic.key })]),
  model: buildSpecModel([epic, item('a.md', { parent: epic.key }), item('loose.md')], {}, new Set(pins)),
  view,
  pinning: true,
});

test('the pin button is on parents only, on cards and rows, and says if the item is pinned', () => {
  for (const view of ['board', 'list'] as const) {
    const html = render(pinData([], view), { expanded: [epic.key] });
    assert.equal(count(html, 'data-bp-pin='), 1, view);
    assert.match(html, /data-bp-pin="loans\/epic\.md" aria-pressed="false" title="Pin Book loans to the top" aria-label="Pin Book loans to the top"/);
    assert.match(render(pinData([epic.key], view)), /aria-pressed="true" title="Unpin Book loans"/);
  }
});

test('no pin button on a deleted item, or without the right to pin', () => {
  const gone = new Map([[epic.key, { kind: 'deleted' as const, updating: false }]]);
  for (const view of ['board', 'list'] as const) {
    assert.equal(render({ ...pinData([epic.key], view), changes: gone }).includes('data-bp-pin'), false, view);
    assert.equal(render({ ...pinData([epic.key], view), pinning: false }).includes('data-bp-pin'), false, view);
  }
});

test('controller: a press on the pin button pins and opens nothing', () => {
  const dom = fakeContainer();
  const calls: string[] = [];
  createBoardPage(dom.element as unknown as HTMLElement, pinData([]), {
    togglePin: (key) => calls.push(`pin ${key}`),
    peekSpec: (path) => calls.push(path),
    openScope: (scope) => calls.push(scope),
    previewFile: () => {}, openVisuals: () => {}, onSortChange: () => {}, onViewChange: () => {},
  }, {});
  dom.click({ 'data-bp-pin': epic.key });
  assert.deepEqual(calls, [`pin ${epic.key}`]);
});

test('list: tracks has-tickets and has-changes classes and orders trailing controls inside sb-bp-item-end', () => {
  const story = item('a.md', { parent: epic.key });
  const base: BoardPageData = { ...data([epic, story]), view: 'list', pinning: true };
  const plain = render(base, { expanded: [epic.key] });
  assert.equal(plain.includes('has-tickets') || plain.includes('has-changes'), false);

  const tickets = new Map([[story.key, { platform: 'jira' as const, url: 'https://jira.example/1', mixed: false }]]);
  const changes = new Map([[story.key, { kind: 'changed' as const, updating: false }]]);
  assert.ok(render({ ...base, tickets }, { expanded: [epic.key] }).includes('has-tickets'));
  assert.equal(render({ ...base, tickets }, { expanded: [epic.key] }).includes('has-changes'), false);
  assert.ok(render({ ...base, changes }).includes('has-changes'));
  assert.equal(render({ ...base, changes }).includes('has-tickets'), false);

  const both = render({ ...base, tickets, changes }, { expanded: [epic.key] });
  assert.match(both, /<table class="sb-bp-list[^"]* has-tickets has-changes"/);
  const rowEnd = both.split('data-bp-peek="a.md"')[1].split('</tr>')[0].split('class="sb-bp-item-end">')[1];
  assert.ok(rowEnd, 'expected .sb-bp-item-end');
  const copyIdx = rowEnd.indexOf('class="sb-bp-copy');
  const ticketSlotIdx = rowEnd.indexOf('class="sb-bp-slot sb-bp-slot-ticket"');
  const changeSlotIdx = rowEnd.indexOf('class="sb-bp-slot sb-bp-slot-change"');
  assert.ok(copyIdx >= 0 && copyIdx < ticketSlotIdx && ticketSlotIdx < changeSlotIdx);
  assert.ok(rowEnd.slice(ticketSlotIdx, changeSlotIdx).includes('class="sb-bp-ticket'));
  assert.ok(rowEnd.slice(changeSlotIdx).includes('class="sb-bp-change'));
});

test('list: more than one dependency is one ID and a count, and the hint names them all', () => {
  const waiting = item('c.md', { parent: epic.key, status: 'To Do', dependsOn: ['a.md', 'b.md'] });
  const d = { ...data([epic, item('a.md', { parent: epic.key, id: 'US-1' }), item('b.md', { parent: epic.key, id: 'US-2' }), waiting], epic.key), view: 'list' as const };
  const html = render(d);
  assert.match(html, /<span class="sb-bp-waiting" title="Depends on US-1 Title a\.md, US-2 Title b\.md"><svg[^>]*>[\s\S]*?<\/svg><span><span class="sb-sr-only">Depends on <\/span><button[^>]*data-bp-peek="a\.md"[^>]*>US-1<\/button> \+1<\/span><\/span>/);
  const single = render({ ...data([epic, item('a.md', { parent: epic.key, id: 'US-1' }), item('c.md', { parent: epic.key, dependsOn: ['a.md'] })], epic.key), view: 'list' as const });
  assert.equal(single.includes(' +'), false);
});

test('controller: pointerover marks is-blocker for blocked refs and is-dependency for waiting refs', () => {
  const blocker = item('a.md', { id: 'US-1', parent: epic.key });
  const waiter = item('b.md', { id: 'US-2', parent: epic.key });
  const blocked = item('c.md', { id: 'US-3', status: 'Doing', parent: epic.key, dependsOn: ['a.md'] });
  const waiting = item('d.md', { id: 'US-4', status: 'To Do', parent: epic.key, dependsOn: ['b.md'] });
  const listeners = new Map<string, (event: unknown) => void>();
  const makeTarget = () => {
    const classes = new Set<string>();
    const row = {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
      classes,
    };
    return row;
  };
  const rows = new Map([['a.md', makeTarget()], ['b.md', makeTarget()]]);
  const makeEl = (attrs: Record<string, string>, parents: Record<string, unknown> = {}) => ({
    getAttribute: (n: string) => attrs[n] ?? null,
    closest: (selector: string) => parents[selector] ?? null,
  });
  const names = [
    makeEl({ 'data-bp-peek': 'a.md' }, { '.sb-bp-card, tr': rows.get('a.md') }),
    makeEl({ 'data-bp-peek': 'b.md' }, { '.sb-bp-card, tr': rows.get('b.md') }),
  ];
  const element = {
    innerHTML: '',
    scrollTop: 0,
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    querySelector: () => null,
    querySelectorAll: (selector: string) => {
      if (selector === '.is-blocker, .is-dependency') return [...rows.values()].filter((r) => r.classes.has('is-blocker') || r.classes.has('is-dependency'));
      if (selector === '.sb-bp-name') return names;
      return [];
    },
  };
  const page = createBoardPage(element as unknown as HTMLElement, { ...data([epic, blocker, waiter, blocked, waiting], epic.key), view: 'list' }, {
    previewFile() {}, openVisuals() {}, openScope() {}, onSortChange() {}, onViewChange() {},
  }, {});
  const point = (ref: unknown) => listeners.get('pointerover')!({ target: { closest: (s: string) => (s === '.sb-bp-ref' ? ref : null) } });

  point(makeEl({ 'data-bp-peek': 'a.md' }, { '.sb-bp-blocked': {} }));
  assert.deepEqual([...rows.get('a.md')!.classes], ['is-blocker']);
  assert.deepEqual([...rows.get('b.md')!.classes], []);

  point(makeEl({ 'data-bp-peek': 'b.md' }, {}));
  assert.deepEqual([...rows.get('a.md')!.classes], []);
  assert.deepEqual([...rows.get('b.md')!.classes], ['is-dependency']);

  point(null);
  assert.deepEqual([...rows.get('a.md')!.classes], []);
  assert.deepEqual([...rows.get('b.md')!.classes], []);
  page.destroy();
});

test('list: uses dynamic widths by default and marks is-resized when custom widths are set', () => {
  const base: BoardPageData = { ...data([epic, item('a.md', { parent: epic.key })], epic.key), view: 'list' };
  assert.equal(render(base).includes('is-resized'), false);
  assert.match(render({ ...base, widths: [120, 90, 180] }), /<table class="sb-bp-list[^"]* is-resized" style="--sb-bp-w1:120px;--sb-bp-w2:90px;--sb-bp-w3:180px">/);
});


test('controller: a result of a search opens its board with the search, a crumb does not', () => {
  const story = item('s.md', { parent: epic.key, id: 'US-7' });
  const dom = fakeContainer();
  const calls: [string, string | undefined][] = [];
  const page = createBoardPage(dom.element as unknown as HTMLElement, data([epic, story]), {
    openScope: (scope, search) => calls.push([scope, search]),
    previewFile: () => {}, openVisuals: () => {}, onSortChange: () => {}, onViewChange: () => {},
  }, { query: 'ep-1 us-7' });
  const press = (inResults: boolean) => {
    const el = { getAttribute: (n: string) => (n === 'data-bp-scope' ? epic.key : null), closest: (s: string) => (inResults && s === '.sb-bp-results' ? {} : null), matches: () => false };
    dom.listeners.get('click')!({ target: { closest: () => el } });
  };
  press(true);
  press(false);
  assert.deepEqual(calls, [[epic.key, 'us-7'], [epic.key, undefined]]);
  page.destroy();
});
