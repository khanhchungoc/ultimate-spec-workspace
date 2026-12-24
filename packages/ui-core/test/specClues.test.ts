import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecCache, type SpecFolderSetup } from '../src/specBoard.ts';
import { findClues, levelRows, levelTally, mergeLevels } from '../src/specClues.ts';
import { parseSpecs } from '../src/specFile.ts';
import { foldersOfFiles, summarizeFolders } from '../src/specFolders.ts';
import { createSpecSource } from '../src/specSource.ts';

function detect(files: Record<string, string>, setup: SpecFolderSetup = {}) {
  const list = Object.entries(files).map(([path, text]) => ({ path, text }));
  const cache: SpecCache = new Map();
  const items = detectSpecs(list, setup, cache);
  const parsed = parseSpecs(list, cache);
  const weak = findClues(parsed, items, setup);
  return { items, weak, parsed };
}
const weakOf = (files: Record<string, string>, setup?: SpecFolderSetup) =>
  detect(files, setup).weak.map((file) => `${file.path} ${file.level}`);

test('one clue only makes a weak file', () => {
  assert.deepEqual(
    weakOf({
      'a/US-01-sso.md': '# Single sign-on\n',
      'b/epic/rooms.md': '# Rooms\n',
      'b/story/pick.md': '# Pick a date\n',
      'b/story/see/see.md': '# See rooms\n',
      'docs/features/dark-mode.md': '# Dark mode\n\nHow to switch it on.\n',
      'c/goal.md': '---\ntype: theme\n---\n# Grow\n',
    }),
    [
      'a/US-01-sso.md story',
      'b/epic/rooms.md epic',
      'b/story/pick.md story',
      'b/story/see/see.md story',
      'docs/features/dark-mode.md feature',
      'c/goal.md initiative',
    ]
  );
});

test('files that are no clue', () => {
  assert.deepEqual(
    weakOf({
      'notes/idea.md': '# Idea\n\nJust a note.\n',
      'notes/adr.md': '---\ntype: adr\n---\n# Decision\n',
      // Tool and template folders.
      '.claude/commands/story/new.md': '# New story\n',
      'templates/story/US-01-x.md': '# X\n',
      'rules/epic/writing.md': '# Epics\n',
      'story/US-template.md': '# X\n',
      // Lists, companions, READMEs and texts about the work.
      'story/stories.md': '# All\n',
      'story/README.md': '# Read me\n',
      'story/index.md': '# Index\n',
      'story/login.md': '---\ntype: story\n---\n# Login\n',
      'story/login-plan.md': '# Plan\n',
      'docs/features/how-to.md': '# How to\n',
      'guides/story/first.md': '# First\n',
      // Covered by a clear item.
      'x/US-02.md': '---\nstatus: Done\n---\n# Two\n',
      'y/backlog.md': '## Story 1.1: Pick a date\n\nStatus: Done\n\n## Story 1.2: Other\n\nStatus: Done\n',
    }),
    []
  );
});

test('a folder that the user ignored is not weak', () => {
  assert.deepEqual(weakOf({ 'story/pick.md': '# Pick\n' }, { levels: { story: 'ignore' } }), []);
});

test('a folder with clear items is clear, and one with weak files only is weak', () => {
  const { items, weak } = detect({
    'a/epics/one.md': '---\nid: E1\n---\n# One',
    'a/epics/US-9.md': '---\ntype: theme\n---\n',
    'b/story/x.md': '# X\n',
    'b/story/y.md': '# Y\n',
  });
  const summary = summarizeFolders(items, weak);
  assert.deepEqual(summary.get('a'), { state: 'clear', count: 1 });
  assert.deepEqual(summary.get('b'), { state: 'weak', count: 2 });
  assert.deepEqual(summary.get('b/story'), { state: 'weak', count: 2 });
  assert.equal(summary.get('c'), undefined);
});

test('a level that the user chose wins over all other rules', () => {
  const files = {
    'w/theme.md': '---\ntype: theme\n---\n',
    'w/stories.md': '# All\n',
    'w/a-plan.md': '# Plan\n',
    'w/a.md': '# A\n',
    'docs/features/dark-mode.md': '# Dark mode\n',
    '.claude/commands/go.md': '# Go\n',
    'story/story.md': '# Story\n',
  };
  const keys = (levels: SpecFolderSetup['levels']) =>
    detect(files, { levels }).items.map((item) => `${item.key} ${item.level}`).sort();
  assert.deepEqual(keys({ w: 'story' }), ['w/a-plan.md story', 'w/a.md story', 'w/stories.md story', 'w/theme.md story']);
  assert.deepEqual(keys({ 'docs/features': 'feature' }), ['docs/features/dark-mode.md feature']);
  assert.deepEqual(keys({ '.claude/commands': 'story' }), ['.claude/commands/go.md story']);
  assert.deepEqual(keys({ story: 'story' }), ['story/story.md story']);
  // A note with a kind of work counts when the user says what its folder holds.
  const bugs = { 'bugs/one.md': '---\ntype: bug\n---\n' };
  assert.equal(detect(bugs).items.length, 0);
  assert.equal(detect(bugs, { levels: { bugs: 'story' } }).items.length, 1);
});

test('the main file of an epic keeps its level when its folder holds stories', () => {
  const { items } = detect(
    { 'epics/room/room.md': '# Room\n', 'epics/room/pick.md': '# Pick\n' },
    { levels: { 'epics/room': 'story' } }
  );
  assert.deepEqual(items.map((item) => `${item.key} ${item.level}`).sort(), ['epics/room/pick.md story', 'epics/room/room.md epic']);
});

test('Ignore removes the items of a folder, also those from headings', () => {
  const files = { 'y/backlog.md': '## Story 1.1: A\n\nStatus: Done\n\n## Story 1.2: B\n\nStatus: Done\n' };
  assert.equal(detect(files).items.length, 2);
  assert.equal(detect(files, { levels: { y: 'ignore' } }).items.length, 0);
});

test('the rows name the folders of the weak files, with the best guess', () => {
  const { items, weak, parsed } = detect({
    'p/epic/room/room.md': '# Room\n',
    'p/epic/cars/cars.md': '# Cars\n',
    'p/story/a.md': '# A\n',
    'p/story/b.md': '# B\n',
    'p/story/c.md': '# C\n',
    'p/story/README.md': '# Read me\n',
  });
  assert.deepEqual(levelRows(parsed, weak, items, {}, 'p', false), [
    { folder: 'p/epic', files: 2, examples: ['cars.md', 'room.md'], guess: 'epic', saved: null },
    { folder: 'p/story', files: 3, examples: ['a.md', 'b.md'], guess: 'story', saved: null },
  ]);
  // The chosen levels give what the rows promise.
  const after = detect(Object.fromEntries(parsed.map((file) => [file.path, file.text])), { levels: { 'p/epic': 'epic', 'p/story': 'story' } });
  assert.equal(levelTally(after.items), '2 epics, 3 stories');
  assert.deepEqual(after.weak, []);
});

test('Change levels lists folders with items and saved choices, also ignored ones', () => {
  const setup: SpecFolderSetup = { levels: { old: 'ignore' } };
  const { items, weak, parsed } = detect(
    {
      'epics/room/room.epic.md': '# Room\n',
      'epics/room/001-a/001-a.us.md': '# A\n',
      'old/US-1.md': '---\nstatus: Done\n---\n',
    },
    setup
  );
  assert.deepEqual(
    levelRows(parsed, weak, items, setup, '', true).map((row) => [row.folder, row.files, row.guess, row.saved]),
    [['epics', 1, 'epic', null], ['epics/room', 1, 'story', null], ['old', 1, null, 'ignore']]
  );
});

test('a set-up lists each folder with Markdown files, guesses first', () => {
  const { items, weak, parsed } = detect({
    'README.md': '# Read me\n',
    'top.md': '# Top\n',
    'docs/a.md': '# A\n',
    'story/x.md': '# X\n',
    'templates/t.md': '# T\n',
  });
  assert.deepEqual(
    levelRows(parsed, weak, items, {}, '', true).map((row) => [row.folder, row.files, row.guess]),
    [['story', 1, 'story'], ['', 1, null], ['docs', 1, null]]
  );
  // A level for the top-level files covers them, and leaves the tool folders out.
  const files = { 'top.md': '# Top\n', '.claude/commands/go.md': '# Go\n' };
  assert.deepEqual(detect(files, { levels: { '': 'story' } }).items.map((item) => item.key), ['top.md']);
});

test('the folders with Markdown files are known', () => {
  assert.deepEqual([...foldersOfFiles([{ path: 'a/b/c.md' }, { path: 'a/d.md' }, { path: 'e.md' }])].sort(), ['a', 'a/b']);
});

test('merging keeps the other folders, and automatic removes a choice', () => {
  assert.deepEqual(mergeLevels({ a: 'epic', b: 'story' }, { b: 'auto', c: 'ignore' }), { a: 'epic', c: 'ignore' });
  const odd = mergeLevels(undefined, Object.fromEntries([['__proto__', 'story']]));
  assert.deepEqual(Object.entries(odd), [['__proto__', 'story']]);
});

test('a preview uses the loaded files and keeps the last answer', async () => {
  const files: Record<string, string> = { 'story/a.md': '# A\n' };
  let reads = 0;
  const source = createSpecSource(async (paths) => (reads++, paths.map((path) => ({ path, text: files[path] }))));
  const all = await source.load(Object.keys(files));
  assert.equal((await source.preview({ levels: { story: 'story' } })).length, 1);
  assert.deepEqual(source.files().map((file) => file.path), ['story/a.md']);
  assert.equal(await source.load(Object.keys(files)), all);
  assert.equal(reads, 1);
});

test('finding clues in 5,000 files takes little time', () => {
  const files = Object.fromEntries(
    Array.from({ length: 5000 }, (_, i) => [`docs/area${i % 50}/${i % 3 ? `note-${i}` : `US-${i}`}.md`, `# Note ${i}\n\n${'Text. '.repeat(400)}\n`])
  );
  const { items, parsed } = detect(files);
  const start = performance.now();
  findClues(parsed, items);
  const ms = performance.now() - start;
  console.log(`findClues over 5,000 files: ${ms.toFixed(1)} ms`);
  assert.ok(ms < 500, `${ms} ms`);
});

test('story folders are listed as their common folder in Change levels', () => {
  const { items, weak, parsed } = detect({
    'work/published/US-1-a/US-1-a.md': '---\nid: US-1\nstatus: Done\n---\n# A\n',
    'work/published/US-2-b/US-2-b.md': '---\nid: US-2\nstatus: Done\n---\n# B\n',
  });
  assert.equal(items.length, 2);
  const rows = levelRows(parsed, weak, items, {}, '', true);
  assert.deepEqual(rows.map((row) => [row.folder, row.files]), [['work/published', 2]]);
  // The level that the row gives reaches both stories.
  const texts = Object.fromEntries(parsed.map((file) => [file.path, file.text]));
  assert.deepEqual(detect(texts, { levels: { 'work/published': 'feature' } }).items.map((item) => item.level), ['feature', 'feature']);
});
