import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBreadcrumbToggle, type SavedBreadcrumb } from '../src/breadcrumbToggle.ts';

function fakeHost(opts: { globalValue?: boolean; featureOn?: boolean } = {}) {
  const s = {
    viewerActive: false,
    userValue: opts.globalValue as boolean | undefined,
    saved: undefined as SavedBreadcrumb | undefined,
    writes: [] as Array<boolean | undefined>,
  };
  const host = {
    featureOn: () => opts.featureOn ?? true,
    viewerActive: () => s.viewerActive,
    enabled: () => s.userValue ?? true,
    globalValue: () => s.userValue,
    write: async (v: boolean | undefined) => {
      s.writes.push(v);
      s.userValue = v;
    },
    saved: () => s.saved,
    save: async (v: SavedBreadcrumb | undefined) => {
      s.saved = v;
    },
  };
  return { s, toggle: createBreadcrumbToggle(host) };
}

test('hides while the viewer is active and restores an unset value', async () => {
  const { s, toggle } = fakeHost();
  s.viewerActive = true;
  await toggle.sync();
  assert.equal(s.userValue, false);
  s.viewerActive = false;
  await toggle.sync();
  assert.equal(s.userValue, undefined);
  assert.equal(s.saved, undefined);
});

test('restores an explicit user-level true', async () => {
  const { s, toggle } = fakeHost({ globalValue: true });
  s.viewerActive = true;
  await toggle.sync();
  s.viewerActive = false;
  await toggle.sync();
  assert.equal(s.userValue, true);
});

test('no repeated writes while nothing changes', async () => {
  const { s, toggle } = fakeHost();
  s.viewerActive = true;
  await toggle.sync();
  await toggle.sync();
  await toggle.sync();
  assert.equal(s.writes.length, 1);
});

test('leaves a setting the user already turned off alone', async () => {
  const { s, toggle } = fakeHost({ globalValue: false });
  s.viewerActive = true;
  await toggle.sync();
  s.viewerActive = false;
  await toggle.sync();
  assert.deepEqual(s.writes, []);
  assert.equal(s.userValue, false);
});

test('does not undo a value the user switched back on while the viewer was open', async () => {
  const { s, toggle } = fakeHost();
  s.viewerActive = true;
  await toggle.sync();
  s.userValue = true;
  s.viewerActive = false;
  await toggle.sync();
  assert.deepEqual(s.writes, [false]);
  assert.equal(s.userValue, true);
  assert.equal(s.saved, undefined);
});

test('opt-out does nothing, and turning it off while hidden restores', async () => {
  const off = fakeHost({ featureOn: false });
  off.s.viewerActive = true;
  await off.toggle.sync();
  assert.deepEqual(off.s.writes, []);

  const { s, toggle } = fakeHost();
  s.viewerActive = true;
  await toggle.sync();
  await toggle.restore();
  assert.equal(s.userValue, undefined);
});

test('crash recovery: a leftover saved flag is restored on the next sync', async () => {
  const { s, toggle } = fakeHost({ globalValue: false });
  s.saved = { prior: null };
  await toggle.sync();
  assert.equal(s.userValue, undefined);
  assert.equal(s.saved, undefined);
});
