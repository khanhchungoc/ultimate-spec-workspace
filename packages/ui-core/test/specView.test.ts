import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSpecialView } from '../src/accessHistory.ts';
import { detectSpecs, type SpecFile } from '../src/specBoard.ts';
import { createSpecSource } from '../src/specSource.ts';
import {
  ALL_SPECS, BOARD_VIEW_PATH, NO_EPIC, NO_INITIATIVE, NO_PARENT,
  SPEC_SORTS, ancestorsOf, boardCards, buildSpecModel, canPin, columnCounts, findDeletedSpecs, itemColumn, lastIdParts, mapRows, carriedQuery, searchSpecs,
  shortenIds, sortChildren, sortSpecs, specFilePath,
} from '../src/specView.ts';
import { buildSpecTree, isSpecPath, specFolders, specRowAttrs, specRowLeadHtml, specFiles, type SpecTreeNode } from '../src/ui/specTree.ts';

const file = (path: string, fields: Record<string, string>): SpecFile => ({
  path,
  text: `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n# ${fields.title ?? path}\n`,
});
const epic = file('epics/booking/booking.epic.md', { id: 'EP-1', type: 'epic', title: 'Booking' });
const story = (n: number, more: Record<string, string> = {}) =>
  file(`stories/s${n}.us.md`, { id: `US-${n}`, title: `Story ${n}`, 'epic-id': 'EP-1', status: 'Draft', ...more });
const model = (...files: SpecFile[]) => buildSpecModel(detectSpecs(files));
const titles = (nodes: readonly { title: string }[]) => nodes.map((n) => n.title);

test('shortens long IDs to the shortest unique ending, and keeps short ones', () => {
  assert.deepEqual([...shortenIds(['ep-00-lib-001', 'ep-00-lib-002']).values()], ['001', '002']);
  assert.deepEqual([...shortenIds(['ep-00-lib-002', 'ep-00-web-002']).values()], ['lib-002', 'web-002']);
  assert.deepEqual([...shortenIds(['EP-1', 'EP-2']).values()], ['EP-1', 'EP-2']);
  assert.deepEqual([...shortenIds(['', 'ep-00-lib-001', 'ep-00-lib-001']).values()], ['001']);
});

test('rows show only the last part of a long ID, and links show more if two items end the same', () => {
  assert.deepEqual([...lastIdParts(['ep-00-lib-002', 'ep-00-web-002']).values()], ['002', '002']);
  assert.deepEqual([...lastIdParts(['EP-1', 'US-12', '']).values()], ['EP-1', 'US-12']);
  const m = model(...['ep-00-lib-002', 'ep-00-web-002', 'ep-00-web-003'].map((id) => file(`epics/${id}/x.epic.md`, { id, type: 'epic', title: id })));
  assert.deepEqual([...m.shortIds.values()], ['002', '002', '003']);
  assert.deepEqual([...m.linkIds.values()], ['lib-002', 'web-002', '003']);
  assert.deepEqual(sortSpecs(m, [...m.items.values()].reverse(), 'id').map((s) => s.id), ['ep-00-lib-002', 'ep-00-web-002', 'ep-00-web-003']);
});

test('counts stories at any depth and keeps loose items in groups', () => {
  const m = model(epic, story(1), story(2, { status: 'Done' }), story(3, { 'epic-id': '' }));
  assert.deepEqual(titles(m.all.children), ['Booking', 'No parent found']);
  const node = m.nodes.get(epic.path)!;
  assert.deepEqual([node.closed, node.stories.length], [1, 2]);
  assert.deepEqual(columnCounts(m, m.all.stories), { open: 2, progress: 0, closed: 1, none: 0 });
  assert.equal(m.nodes.get(NO_PARENT)!.stories.length, 1);
  assert.deepEqual(titles(ancestorsOf(m, 'stories/s1.us.md')), ['Booking']);
});

test('items that miss a level sit in a group of that level', () => {
  const m = model(
    epic,
    file('initiatives/a.initiative.md', { id: 'IN-1', title: 'Growth' }),
    file('b.feature.md', { id: 'FT-1', title: 'Calendar' })
  );
  assert.deepEqual(titles(m.all.children), ['Growth', 'No initiative']);
  assert.deepEqual(m.nodes.get(NO_INITIATIVE)!.children.map((n) => n.key), [epic.path, NO_EPIC]);
});

test('board cards: what is directly below the open item, also what is in its groups', () => {
  const m = model(
    epic, file('epics/done/done.epic.md', { id: 'EP-0', type: 'epic', title: 'Done epic' }),
    file('features/f.feature.md', { id: 'FT-1', title: 'Calendar', 'epic-id': 'EP-1' }),
    story(1, { 'epic-id': '', 'feature-id': 'FT-1' }), story(2), story(4, { 'epic-id': '' })
  );
  const cards = (key: string) => boardCards(m.nodes.get(key)!).map((card) => card.id);
  assert.deepEqual(cards(ALL_SPECS), ['EP-0', 'EP-1', 'US-4']);
  assert.deepEqual(cards(epic.path), ['FT-1', 'US-2']);
  assert.deepEqual(cards('features/f.feature.md'), ['US-1']);
});

test('same IDs stay separate items that know each other', () => {
  const m = model(file('x/a.us.md', { id: '001', title: 'A' }), file('y/a.us.md', { id: '001', title: 'B' }));
  assert.deepEqual(m.duplicates.get('x/a.us.md'), ['y/a.us.md']);
  assert.equal(m.all.stories.length, 2);
});

test('the same ID counts as a duplicate only inside one epic, also below its features', () => {
  const at = (path: string, more: Record<string, string>) => file(path, { id: '001', title: path, ...more });
  const m = model(
    epic, file('epics/lib/lib.epic.md', { id: 'EP-2', type: 'epic', title: 'Library' }),
    file('features/f.feature.md', { id: 'FT-1', title: 'Calendar', 'epic-id': 'EP-1' }),
    at('stories/a.us.md', { 'epic-id': 'EP-1' }), at('stories/b.us.md', { 'feature-id': 'FT-1' }), at('stories/c.us.md', { 'epic-id': 'EP-2' })
  );
  assert.deepEqual(m.duplicates.get('stories/a.us.md'), ['stories/b.us.md']);
  assert.equal(m.duplicates.has('stories/c.us.md'), false);
});

test('sorts by priority with the ID as second rule, and searches ID and title', () => {
  const m = model(epic, story(10, { priority: 'Low' }), story(2), story(3, { priority: 'High' }), story(1, { priority: 'High' }));
  assert.deepEqual(sortSpecs(m, m.all.stories, 'priority').map((s) => s.id), ['US-1', 'US-3', 'US-10', 'US-2']);
  assert.deepEqual(sortSpecs(m, m.all.stories, 'id').map((s) => s.id), ['US-1', 'US-2', 'US-3', 'US-10']);
  const first = m.all.stories.find((s) => s.id === 'US-1')!;
  assert.ok(searchSpecs(m.all, `${first.title} us-1`)!.has(first.key));
  assert.equal(searchSpecs(m.all, 'no such words')!.size, 0);
  assert.equal(searchSpecs(m.all, '  '), null);
});

test('a board opened from a search result keeps the words that find something on it', () => {
  const m = model(epic, story(26, { title: 'Export the month' }), story(2, { title: 'Pick a date' }));
  const carried = (query: string) => carriedQuery(m, epic.path, query);
  assert.equal(carried('US-26'), 'US-26');
  const own = m.items.get(epic.path)!;
  assert.equal(carried(`${own.id} us-26`), 'us-26', 'the words that name the epic are dropped');
  assert.equal(carried(own.id), '', 'only the epic itself matches');
  assert.equal(carried(`${own.id} nothing`), '');
  assert.equal(carried('  '), '');
  assert.equal(carriedQuery(m, 'gone.md', 'us-26'), '');
});

test('sidebar rows: synthetic paths, counts, state icons and escaped text', () => {
  const m = model(epic, story(1, { status: 'Done', title: 'A <b>bold</b> one' }), story(2));
  const [all, first] = buildSpecTree(m);
  assert.equal(all.spec.key, ALL_SPECS);
  assert.ok(isSpecPath(first.path) && first.path !== epic.path);
  assert.equal(first.spec.title, 'EP-1 · Booking · 1 of 2 closed');
  assert.deepEqual(first.children!.map((c) => (c as typeof first).spec.icon.name), ['state-closed', 'state-open']);
  const row = (first.children![0] as typeof first).spec;
  assert.ok(specRowLeadHtml({ ...row, id: '<i>' }, null).includes('&lt;i&gt;'));
  assert.ok(specRowAttrs({ ...row, key: '"><x' }).includes('&quot;&gt;&lt;x'));
  assert.deepEqual(buildSpecTree(model()), []);
});

test('a spec folder is named after its item; group folders and other folders are not', () => {
  const folders = specFolders(detectSpecs([epic, file('user-stories/drafts/s1.us.md', { id: 'US-1' })]));
  assert.deepEqual([...folders].map(([folder, found]) => [folder, found.key]), [['epics/booking', epic.path]]);
});

test('the files in the folder of a story belong to it, and other specs, groups and hidden files do not', () => {
  const items = detectSpecs([
    file('stories/s1/s1.us.md', { id: 'US-1' }),
    file('stories/s1/more/s3.us.md', { id: 'US-3' }),
    file('stories/s2.us.md', { id: 'US-2' }),
  ]);
  const paths = [...items.map((one) => one.path!), 'stories/s1/plan10.md', 'stories/s1/plan2.md', 'stories/s1/img/a.png', 'stories/s1/.DS_Store', 'stories/note.md'];
  const files = specFiles(items, paths);
  assert.deepEqual([...files], [['stories/s1/s1.us.md', { folder: 'stories/s1', files: ['stories/s1/img/a.png', 'stories/s1/plan2.md', 'stories/s1/plan10.md'] }]]);
  const all = (nodes: SpecTreeNode[]): SpecTreeNode[] => nodes.flatMap((node) => [node, ...all((node.children ?? []) as SpecTreeNode[])]);
  const rows = all(buildSpecTree(buildSpecModel(items), files)).filter((node) => node.spec.file);
  assert.deepEqual(rows.map((node) => `${node.kind} ${node.spec.key}`), ['dir stories/s1/img', 'file stories/s1/img/a.png', 'file stories/s1/plan2.md', 'file stories/s1/plan10.md']);
  assert.ok(specRowAttrs(rows[0].spec).includes('data-spec-file="1"'));
});

test('the files in the folder of an epic belong to it, but not those of its stories', () => {
  const items = detectSpecs([epic, file('epics/booking/s0.us.md', { id: 'US-0' }), file('epics/booking/s1/s1.us.md', { id: 'US-1' })]);
  const files = specFiles(items, [...items.map((one) => one.path!), 'epics/booking/research/r.md', 'epics/booking/s1/plan.md', 'epics/note.md']);
  assert.deepEqual([...files].map(([key, own]) => [key, own.files]).sort(), [
    ['epics/booking/s1/s1.us.md', ['epics/booking/s1/plan.md']],
    [epic.path, ['epics/booking/research/r.md']],
  ].sort());
});

test('the source reads in batches, only what is new or changed', async () => {
  const asked: string[][] = [];
  const paths = Array.from({ length: 250 }, (_, i) => `s${i}.us.md`);
  let title = 'Old';
  const source = createSpecSource(async (batch) => {
    asked.push(batch);
    return batch.map((path) => file(path, { title }));
  });
  const first = await source.load(paths);
  assert.deepEqual(asked.map((b) => b.length), [200, 50]);
  assert.equal(await source.load(paths), first, 'nothing changed: the same answer');
  assert.equal(asked.length, 2);
  title = 'New';
  source.drop(['s7.us.md']);
  const next = await source.load(paths);
  assert.deepEqual(asked[2], ['s7.us.md']);
  assert.equal(next.find((i) => i.key === 's7.us.md')!.title, 'New');
});

test('a file that changes during a read is read again, and a failed read can be repeated', async () => {
  let release!: () => void;
  let reads = 0;
  const source = createSpecSource(async (batch) => {
    reads++;
    if (reads === 1) await new Promise<void>((r) => (release = r));
    if (reads === 3) throw new Error('offline');
    return batch.map((path) => file(path, { title: `Read ${reads}` }));
  });
  const slow = source.load(['a.us.md']);
  await new Promise((r) => setTimeout(r, 0));
  source.drop(['a.us.md']);
  release();
  await slow;
  assert.equal((await source.load(['a.us.md']))[0].title, 'Read 2');
  source.drop();
  await assert.rejects(source.load(['a.us.md']));
  assert.equal((await source.load(['a.us.md']))[0].title, 'Read 4');
});

test('the board is a special view', () => {
  assert.ok(isSpecialView(BOARD_VIEW_PATH));
  assert.ok(!isSpecialView('') && !isSpecialView('specs/a.md'));
});

test('deleted specs: only files that are gone, and not files that moved', () => {
  const before = detectSpecs([epic, story(1), story(2), story(3), story(4)]);
  const renamed = { ...story(2), path: 'done/other-name.us.md' };
  const moved = { ...story(3, { title: 'New title' }), path: 'done/s3.us.md' };
  const now = detectSpecs([epic, renamed, moved]);
  const files = new Set([...now.map((item) => item.path!), 'stories/s4.us.md']);
  // Story 4 still has its file, but it is no spec any more.
  assert.deepEqual(titles(findDeletedSpecs(before, now, files)), ['Story 1']);
  // The new place can arrive later than the delete.
  const early = findDeletedSpecs(before, detectSpecs([epic]), new Set([epic.path, 'stories/s4.us.md']));
  assert.deepEqual(titles(early), ['Story 1', 'Story 2', 'Story 3']);
  assert.deepEqual(titles(findDeletedSpecs([...detectSpecs([epic]), ...early], now, files)), ['Story 1']);
});

const backlog = (body: string): SpecFile => ({ path: 'docs/epics/x.md', text: `# Epic 1: X\n${body}` });
const STORIES = '## Story 1.1: A\n## Story 1.2: B\n';

test('items inside a file: one change mark, on the top item; no duplicate IDs across files', () => {
  const m = model(backlog(STORIES));
  assert.deepEqual([...m.unmarked].sort(), ['docs/epics/x.md#story-11-a', 'docs/epics/x.md#story-12-b']);
  // Without a file item, the first item of the highest level has it.
  const two = model({ path: 'docs/backlog.md', text: '## Story 2.1: B\n## Story 1.1: A\n' });
  assert.deepEqual([...two.unmarked], ['docs/backlog.md#story-11-a']);
  const spec = (n: number): SpecFile => ({ path: `specs/00${n}-a/spec.md`, text: '### User Story 1 - A\n' });
  assert.equal(model(spec(1), spec(2)).duplicates.size, 0);
  assert.equal(model(backlog('## Story 1.1: A\n## Story 1.1: B\n')).duplicates.size, 2);
});

test('the path above an open file: its parents, or what all items inside it share', () => {
  const path = (m: ReturnType<typeof model>, file: string) => specFilePath(m, file).map((entry) => entry.title);
  const m = model(epic, story(1));
  assert.deepEqual(path(m, 'stories/s1.us.md'), ['All specs', 'Booking', 'Story 1']);
  assert.equal(specFilePath(m, 'stories/s1.us.md').at(-1)!.scope, null, 'a story has no board');
  assert.equal(specFilePath(m, epic.path).at(-1)!.scope, epic.path);
  assert.deepEqual(specFilePath(m, 'stories/s1.us.md').map((entry) => entry.level), [null, 'epic', 'story']);
  assert.deepEqual(specFilePath(m, 'README.md'), []);

  const many = model({ path: 'docs/backlog.md', text: '# Backlog\n## Epic 1: Rooms\n### Story 1.1: A\n## Epic 2: Pay\n### Story 2.1: B\n' });
  assert.equal(many.items.size, 4);
  assert.deepEqual(path(many, 'docs/backlog.md'), ['All specs', 'backlog.md'], 'no single epic stands for the file');
  assert.equal(specFilePath(many, 'docs/backlog.md').at(-1)!.level, null, 'a file with several items has no level');
});

test('a renamed or removed heading does not fade; a deleted file does', () => {
  const before = detectSpecs([backlog(STORIES)]);
  const renamed = detectSpecs([backlog('## Story 1.1: Renamed\n## Story 1.2: B\n')]);
  assert.deepEqual(findDeletedSpecs(before, renamed, new Set(['docs/epics/x.md'])), []);
  assert.equal(findDeletedSpecs(before, [], new Set()).length, 3);
  // A renamed heading is a new key, so its old scope is gone and the board shows all specs.
  assert.equal(buildSpecModel(renamed).nodes.has('docs/epics/x.md#story-11-a'), false);
});

test('tree rows of items inside a file open the file at the heading; no folder is named after them', () => {
  const found = detectSpecs([backlog(STORIES)]);
  const [all] = buildSpecTree(buildSpecModel(found));
  const [top] = buildSpecTree(buildSpecModel(found)).slice(1);
  const row = (top.children as typeof all[])[0];
  assert.deepEqual([row.spec.target, row.spec.heading], [{ path: 'docs/epics/x.md', isDir: false }, 'story-11-a']);
  assert.ok(specRowAttrs(row.spec).includes('data-spec-path="docs/epics/x.md" data-spec-heading="story-11-a"'));
  assert.deepEqual([...specFolders(found).keys()], []);
});

test('last updated: newest first, a parent counts what is below it, and unknown times come last in ID order', () => {
  const other = file('epics/reports/reports.epic.md', { id: 'EP-2', type: 'epic', title: 'Reports' });
  const m = model(epic, other, story(1), story(2), story(3), story(4), story(5, { 'epic-id': 'EP-2' }));
  const times = new Map([['stories/s2.us.md', 10], ['stories/s3.us.md', 30], ['stories/s5.us.md', 40], ['epics/booking/booking.epic.md', 20]]);
  assert.deepEqual(sortSpecs(m, m.all.stories, 'updated', times).map((s) => s.id), ['US-5', 'US-3', 'US-2', 'US-1', 'US-4']);
  assert.deepEqual(sortSpecs(m, boardCards(m.all), 'updated', times).map((s) => s.title), ['Reports', 'Booking']);
  assert.deepEqual(sortSpecs(m, m.all.stories, 'updated').map((s) => s.id), ['US-1', 'US-2', 'US-3', 'US-4', 'US-5']);
});

test('pinned items come first for every sort, and only the chosen sort orders them among themselves', () => {
  const found = detectSpecs([epic, story(1, { priority: 'High' }), story(2, { priority: 'Low' }), story(3), story(4)]);
  const keys = ['stories/s2.us.md', 'stories/s4.us.md'];
  const pinned = buildSpecModel(found, {}, new Set([...keys, 'gone.md']));
  const plain = buildSpecModel(found);
  const stories = (m: ReturnType<typeof buildSpecModel>) => [...m.items.values()].filter((i) => i.level === 'story');
  const times = new Map(stories(plain).map((i, n) => [i.path!, n]));
  for (const sort of SPEC_SORTS) {
    const before = sortSpecs(plain, stories(plain), sort, times).map((i) => i.key);
    const after = sortSpecs(pinned, stories(pinned), sort, times).map((i) => i.key);
    assert.deepEqual(after, [...before.filter((k) => keys.includes(k)), ...before.filter((k) => !keys.includes(k))], sort);
  }
});

test('in the rows below a node, pinned items come first across levels, and groups stay last', () => {
  const found = detectSpecs([
    file('initiatives/a.initiative.md', { id: 'IN-1', title: 'Growth' }),
    file('initiatives/z.initiative.md', { id: 'IN-2', title: 'Zeal' }),
    file('b.feature.md', { id: 'FT-1', title: 'Calendar' }),
    epic,
  ]);
  const m = buildSpecModel(found, {}, new Set(['initiatives/z.initiative.md', 'b.feature.md', epic.path]));
  assert.deepEqual(titles(sortChildren(m, m.all, 'id')), ['Zeal', 'Growth', 'No initiative']);
  const group = m.nodes.get(NO_INITIATIVE)!;
  assert.deepEqual(titles(sortChildren(m, group, 'title')), ['Booking', 'No epic']);
  // Below one node, an item of a lower level can go above one of a higher level.
  const flat = model(epic, file('b.feature.md', { id: 'FT-1', title: 'Calendar' }));
  const under = { ...flat.all, children: [flat.nodes.get(epic.path)!, flat.nodes.get('b.feature.md')!] };
  const pinnedFeature = { ...flat, pinned: new Set(['b.feature.md']) };
  assert.deepEqual(titles(sortChildren(flat, under, 'id')), ['Booking', 'Calendar']);
  assert.deepEqual(titles(sortChildren(pinnedFeature, under, 'id')), ['Calendar', 'Booking']);
});

test('pins change the order on Home, not the columns or the counts', () => {
  const found = detectSpecs([
    epic, file('epics/done/done.epic.md', { id: 'EP-2', type: 'epic', title: 'Done epic', status: 'Done' }),
    story(1), story(2, { status: 'Done' }),
  ]);
  const plain = buildSpecModel(found);
  const pinned = buildSpecModel(found, {}, new Set(['epics/done/done.epic.md']));
  const times = new Map([[epic.path, 5]]);
  assert.deepEqual(titles(mapRows(plain, times).rows), ['Booking', 'Done epic']);
  assert.deepEqual(titles(mapRows(pinned, times).rows), ['Done epic', 'Booking']);
  for (const item of plain.items.values()) assert.equal(itemColumn(pinned, pinned.items.get(item.key)!), itemColumn(plain, item));
  assert.deepEqual(columnCounts(pinned, pinned.all.stories), columnCounts(plain, plain.all.stories));
});

test('a parent can be pinned, a story cannot, and a pinned item can always be unpinned', () => {
  const found = detectSpecs([
    epic, story(1), file('b.feature.md', { id: 'FT-1', title: 'Calendar' }),
    file('initiatives/a.initiative.md', { id: 'IN-1', title: 'Growth' }),
  ]);
  const can = (pins: string[] = []) => {
    const m = buildSpecModel(found, {}, new Set(pins));
    return [...m.items.values()].filter((i) => canPin(m, i)).map((i) => i.key).sort();
  };
  assert.deepEqual(can(), [epic.path, 'initiatives/a.initiative.md'].sort(), 'a feature without items is no parent');
  assert.ok(can(['stories/s1.us.md', 'b.feature.md']).includes('stories/s1.us.md'));
  assert.ok(can(['b.feature.md']).includes('b.feature.md'));
});
