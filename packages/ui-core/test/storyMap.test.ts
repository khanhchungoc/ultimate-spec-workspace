import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem, SpecLevel } from '../src/specBoard.ts';
import { buildSpecModel, mapRows } from '../src/specView.ts';
import type { FileChangeState } from '../src/ui/fileTreeFilter.ts';
import { renderHomePageHtml } from '../src/ui/homePage.ts';
import { changedSpecsHtml, specFactsText, storyMapHtml } from '../src/ui/storyMap.ts';

const item = (key: string, level: SpecLevel, parent: string | null = null, status = '', more: Partial<SpecItem> = {}): SpecItem => ({
  key, path: `${key}.md`, heading: null, level, kind: null, id: '', title: key, status, priority: '',
  parent, parentReason: null, conflict: null, dependsOn: [], stages: null, ...more,
});
const none = new Map<string, FileChangeState>();
const changed = (...keys: string[]) => new Map(keys.map((key): [string, FileChangeState] => [`${key}.md`, { kind: 'changed', updating: false }]));
const map = (items: SpecItem[], changes = none, times = new Map<string, number>()) => ({ specs: buildSpecModel(items), changes, times });
const rows = (items: SpecItem[], times = new Map<string, number>()) =>
  mapRows(buildSpecModel(items), times).rows.map((row) => [row.title, row.above, row.stories.map((s) => s.key).join(' ')]);

test('mapRows: a row is an epic, with two, three or four levels', () => {
  assert.deepEqual(rows([item('E', 'epic'), item('s', 'story', 'E')]), [['E', '', 's']]);
  assert.deepEqual(rows([item('E', 'epic'), item('F', 'feature', 'E'), item('s', 'story', 'F')]), [['E', '', 's']]);
  assert.deepEqual(
    rows([item('I', 'initiative'), item('E', 'epic', 'I'), item('F', 'feature', 'E'), item('s', 'story', 'F'), item('E2', 'epic', 'I')]),
    [['E', 'I', 's'], ['E2', 'I', '']]
  );
});

test('mapRows: features without epics, and a last row for stories outside of every epic', () => {
  assert.deepEqual(rows([item('F', 'feature'), item('s', 'story', 'F')]), [['F', '', 's']]);
  assert.deepEqual(
    rows([item('a', 'story'), item('E', 'epic'), item('s', 'story', 'E'), item('F', 'feature'), item('b', 'story', 'F')], new Map([['a.md', 9]])),
    [['E', '', 's'], ['No epic', '', 'a b']]
  );
});

test('mapRows: only stories give a row for each state, or one row without any status', () => {
  assert.deepEqual(rows([item('a', 'story', null, 'Done'), item('b', 'story', null, 'Doing'), item('c', 'story'), item('d', 'story', null, 'Waiting for Bob')]), [
    ['In progress', '', 'b'], ['Other', '', 'c d'], ['Closed', '', 'a'],
  ]);
  assert.deepEqual(rows([item('a', 'story'), item('b', 'story')]), [['All stories', '', 'a b']]);
});

test('mapRows: the latest change of an epic or of anything below it comes first', () => {
  const items = [item('A', 'epic'), item('B', 'epic'), item('C', 'epic'), item('F', 'feature', 'C'), item('s', 'story', 'F', 'Done')];
  assert.deepEqual(rows(items, new Map([['A.md', 1], ['B.md', 2], ['s.md', 3]])).map(([title]) => title), ['C', 'B', 'A']);
  assert.deepEqual(rows(items).map(([title]) => title), ['A', 'B', 'C']);
});

test('a missing and an unknown status look the same, the tip tells them apart, and the map claims nothing without any status', () => {
  const mixed = map([item('E', 'epic'), item('a', 'story', 'E', 'Done'), item('b', 'story', 'E'), item('c', 'story', 'E', 'Waiting for Bob')], changed('b'));
  const html = storyMapHtml(mixed);
  assert.equal(specFactsText(mixed.specs), '1 epic, 3 stories');
  assert.match(html, /1 of 3 closed/);
  for (const text of ['Closed 1', 'Other 2', 'Changed 1']) assert.ok(html.includes(text), text);
  assert.match(html, /aria-label="b, No status, changed"/);
  assert.match(html, /aria-label="c, Waiting for Bob"/);
  assert.equal(html.match(/is-other/g)?.length, 3);
  assert.equal(html.match(/tabindex="0"/g)?.length, 1);

  const bare = map([item('E', 'epic'), item('a', 'story', 'E'), item('b', 'story', 'E')]);
  assert.equal(specFactsText(bare.specs), '1 epic, 2 stories');
  assert.doesNotMatch(storyMapHtml(bare), /closed|Other \d/i);
  assert.match(storyMapHtml(bare), /These stories have no status/);
});

test('the story map stays short: 8 rows, 120 sheets in a row, and escaped titles', () => {
  const many = map([
    ...Array.from({ length: 10 }, (_, i) => item(`E${i}`, 'epic', null, '', i ? {} : { title: '<img src=x>' })),
    ...Array.from({ length: 130 }, (_, i) => item(`s${i}`, 'story', 'E0', 'Done')),
  ]);
  const html = storyMapHtml(many);
  assert.equal(html.match(/<li class="sb-home-map-row">/g)?.length, 8);
  assert.equal(html.match(/data-home-action="open-spec"/g)?.length, 120);
  assert.match(html, /data-scope="E0">\+10 more</);
  assert.match(html, /Show all 10 epics/);
  assert.doesNotMatch(html, /<img/);
  assert.equal(storyMapHtml(many, true).match(/<li class="sb-home-map-row">/g)?.length, 10);
});

test('changed specs: newest first, epics too, and items of one file only once', () => {
  const inFile = { path: 'all.md', heading: 'x' };
  const data = map(
    [item('E', 'epic', null, '', inFile), item('s', 'story', 'E', '', inFile), item('a', 'story'), item('b', 'story')],
    new Map([...changed('a', 'b', 'all')]),
    new Map([['a.md', 1000], ['b.md', 3000], ['all.md', 2000]])
  );
  assert.deepEqual([...changedSpecsHtml(data).matchAll(/data-key="(\w+)"/g)].map(([, key]) => key), ['b', 'E', 'a']);
  assert.equal(changedSpecsHtml({ ...data, changes: none }), '');
});

test('Home: project name, facts and search above the map; the hint only without specs', () => {
  const page = { title: 'Shop <1>', bookmarks: [], folders: [], recentFiles: [], workspaceRoot: '', knownPaths: new Set<string>(), hintText: 'Pick a file' };
  const html = renderHomePageHtml({ ...page, map: map([item('a', 'story', null, 'Done')]) });
  assert.match(html, /Shop &lt;1&gt;.*>1 story<.*data-home-search.*Story map.*Open board/s);
  assert.doesNotMatch(html, /Pick a file|No bookmarks yet/);
  for (const specs of [null, map([])]) {
    const plain = renderHomePageHtml({ ...page, map: specs });
    assert.match(plain, /Pick a file.*data-home-search.*No bookmarks yet/s);
    assert.doesNotMatch(plain, /Story map|open-board/);
  }
});

test('Home has room for the folder columns only when the specs were read and there are none', () => {
  const page = { bookmarks: [], folders: [], recentFiles: [], workspaceRoot: '', knownPaths: new Set<string>() };
  const has = (data: Partial<Parameters<typeof renderHomePageHtml>[0]>) => renderHomePageHtml({ ...page, ...data }).includes('sb-home-columns');
  assert.equal(has({ noSpecs: true }), true);
  assert.equal(has({ noSpecs: true, map: map([]) }), true);
  // Not read yet, or with a story map.
  assert.equal(has({}), false);
  assert.equal(has({ noSpecs: false, map: null }), false);
  assert.equal(has({ noSpecs: true, map: map([item('a', 'story', null, 'Done')]) }), false);
});

const epics = Array.from({ length: 10 }, (_, i) => item(`E${i}`, 'epic'));
const pinMap = (pins: string[], more: object = {}) => ({
  ...map(epics), specs: buildSpecModel(epics, {}, new Set(pins)), togglePin: () => undefined, ...more,
});
const buttons = (html: string) => [...html.matchAll(/data-home-action="toggle-pin" data-key="(\w+)" aria-pressed="(\w+)"/g)].map(([, key, on]) => `${key} ${on}`);

test('Home: a pinned row beyond the 8 row limit comes first, and the title says why', () => {
  const plain = storyMapHtml(pinMap([], { times: new Map([['E0.md', 1]]) }));
  assert.doesNotMatch(plain, /data-scope="E9"/);
  assert.match(plain, />Latest change first</);
  const html = storyMapHtml(pinMap(['E9'], { times: new Map([['E0.md', 1]]) }));
  assert.match(html, /data-scope="E9"/);
  assert.match(html, />Pinned first, then latest change</);
  assert.deepEqual(buttons(html).slice(0, 2), ['E9 true', 'E0 false']);
  assert.equal(buttons(html).length, 8);
});

test('Home: no pin button without the right to pin, on a deleted epic, or on a group row', () => {
  assert.deepEqual(buttons(storyMapHtml(pinMap(['E0'], { togglePin: undefined }))), []);
  const gone = new Map([['E0.md', { kind: 'deleted' as const, updating: false }]]);
  assert.equal(buttons(storyMapHtml(pinMap(['E0'], { changes: gone }))).some((b) => b.startsWith('E0 ')), false);
  const loose = [item('E', 'epic'), item('s', 'story')];
  assert.equal(buttons(storyMapHtml({ ...map(loose), togglePin: () => undefined })).length, 1);
});
