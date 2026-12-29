import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSpecConfigPath } from '../../shared/src/specs.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createSpecPins } from '../src/ui/specConfigFile.ts';

const FILE = '.spec-explorer.yaml';

function setup(initial: string[] = []) {
  const session = createAppSession();
  if (initial.length > 0) session.settings = { ...session.settings, pinnedSpecs: initial };
  let changes = 0;
  let saves = 0;
  const pins = createSpecPins(session, {
    changed: () => changes++,
    save: (pinnedSpecs) => {
      saves++;
      session.settings = { ...session.settings, pinnedSpecs };
    },
  });
  return { session, pins, changes: () => changes, saves: () => saves };
}

test('pinning and unpinning updates personal workspace settings', () => {
  const h = setup();
  assert.deepEqual([...h.pins.current()], []);
  h.pins.toggle('a.md');
  assert.deepEqual([...h.pins.current()], ['a.md']);
  assert.deepEqual(h.session.settings.pinnedSpecs, ['a.md']);
  assert.equal(h.changes(), 1);
  assert.equal(h.saves(), 1);

  h.pins.toggle('b.md');
  assert.deepEqual([...h.pins.current()], ['a.md', 'b.md']);
  assert.deepEqual(h.session.settings.pinnedSpecs, ['a.md', 'b.md']);

  h.pins.toggle('a.md');
  assert.deepEqual([...h.pins.current()], ['b.md']);
  assert.deepEqual(h.session.settings.pinnedSpecs, ['b.md']);
});

test('refresh syncs pins from updated workspace settings', () => {
  const h = setup(['old.md']);
  assert.deepEqual([...h.pins.current()], ['old.md']);
  h.session.settings = { ...h.session.settings, pinnedSpecs: ['new.md', 'second.md'] };
  h.pins.refresh();
  assert.deepEqual([...h.pins.current()], ['new.md', 'second.md']);
});

test('multi-root keys can be pinned without touching repo config files', () => {
  const h = setup();
  h.session.multiRoot = true;
  h.session.rootFolders = ['app', 'mobile'];
  h.pins.toggle('app/epics/a.md');
  h.pins.toggle('mobile/epics/b.md');
  assert.deepEqual([...h.pins.current()], ['app/epics/a.md', 'mobile/epics/b.md']);
  assert.deepEqual(h.session.settings.pinnedSpecs, ['app/epics/a.md', 'mobile/epics/b.md']);
});

test('empty key is ignored and pins can be edited', () => {
  const h = setup();
  assert.equal(h.pins.canEdit(), true);
  h.pins.toggle('');
  assert.equal(h.saves(), 0);
  assert.deepEqual([...h.pins.current()], []);
});

test('only a file at the top of a workspace folder is a team file', () => {
  assert.equal(isSpecConfigPath(FILE, []), true);
  assert.equal(isSpecConfigPath(`sub/${FILE}`, []), false);
  assert.equal(isSpecConfigPath(`a/${FILE}`, ['a', 'b']), true);
  assert.equal(isSpecConfigPath(`a/sub/${FILE}`, ['a', 'b']), false);
  assert.equal(isSpecConfigPath(FILE, ['a', 'b']), false);
});
