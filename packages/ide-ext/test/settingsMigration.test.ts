import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIFF_MODE_STICKY_MIGRATION_KEY,
  migrateFlashDiffModeToSticky,
  migrateOutsideChangeHighlightsOff,
  OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY,
  SETTINGS_KEY,
  type MigrationStateStore,
} from '../src/settingsMigration.ts';

function createMemoryStore(initial: Record<string, unknown> = {}): MigrationStateStore & { data: Record<string, unknown> } {
  const data = { ...initial };
  return {
    data,
    get<T>(key: string): T | undefined {
      return data[key] as T | undefined;
    },
    async update(key: string, value: unknown): Promise<void> {
      data[key] = value;
    },
  };
}

test('migrates existing flash diffMode to sticky once while preserving other settings', async () => {
  const store = createMemoryStore({
    [SETTINGS_KEY]: { fontSize: 'large', theme: 'dark', diffMode: 'flash', contentWidth: 'full' },
  });

  const migrated = await migrateFlashDiffModeToSticky(store);
  assert.equal(migrated, true);
  assert.equal(store.data[DIFF_MODE_STICKY_MIGRATION_KEY], true);
  assert.deepEqual(store.data[SETTINGS_KEY], {
    fontSize: 'large',
    theme: 'dark',
    diffMode: 'sticky',
    contentWidth: 'full',
  });

  // Subsequent runs must not override an explicit user choice back to flash.
  await store.update(SETTINGS_KEY, { ...(store.data[SETTINGS_KEY] as object), diffMode: 'flash' });
  const secondRun = await migrateFlashDiffModeToSticky(store);
  assert.equal(secondRun, false);
  assert.equal((store.data[SETTINGS_KEY] as Record<string, unknown>).diffMode, 'flash');
});

test('marks migration complete without touching sticky or unset settings', async () => {
  const emptyStore = createMemoryStore();
  assert.equal(await migrateFlashDiffModeToSticky(emptyStore), false);
  assert.equal(emptyStore.data[DIFF_MODE_STICKY_MIGRATION_KEY], true);
  assert.equal(emptyStore.data[SETTINGS_KEY], undefined);

  const stickyStore = createMemoryStore({
    [SETTINGS_KEY]: { diffMode: 'sticky', fontSize: 'medium' },
  });
  assert.equal(await migrateFlashDiffModeToSticky(stickyStore), false);
  assert.equal(stickyStore.data[DIFF_MODE_STICKY_MIGRATION_KEY], true);
  assert.deepEqual(stickyStore.data[SETTINGS_KEY], { diffMode: 'sticky', fontSize: 'medium' });
});

test('turns outsideChangeHighlights off once for existing users without overriding later opt-in', async () => {
  const existingUserStore = createMemoryStore({
    [SETTINGS_KEY]: { fontSize: 'large', theme: 'dark', diffMode: 'sticky' },
  });

  assert.equal(await migrateOutsideChangeHighlightsOff(existingUserStore), true);
  assert.equal(existingUserStore.data[OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY], true);
  assert.deepEqual(existingUserStore.data[SETTINGS_KEY], {
    fontSize: 'large',
    theme: 'dark',
    diffMode: 'sticky',
    outsideChangeHighlights: false,
  });

  // Subsequent startups must not override if the user explicitly turns the feature back on.
  await existingUserStore.update(SETTINGS_KEY, {
    ...(existingUserStore.data[SETTINGS_KEY] as object),
    outsideChangeHighlights: true,
  });
  assert.equal(await migrateOutsideChangeHighlightsOff(existingUserStore), false);
  assert.equal((existingUserStore.data[SETTINGS_KEY] as Record<string, unknown>).outsideChangeHighlights, true);
});

test('outsideChangeHighlights migration leaves empty store untouched and does not re-write false', async () => {
  const emptyStore = createMemoryStore();
  assert.equal(await migrateOutsideChangeHighlightsOff(emptyStore), false);
  assert.equal(emptyStore.data[OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY], true);
  assert.equal(emptyStore.data[SETTINGS_KEY], undefined);

  const alreadyOffStore = createMemoryStore({
    [SETTINGS_KEY]: { outsideChangeHighlights: false, fontSize: 'medium' },
  });
  assert.equal(await migrateOutsideChangeHighlightsOff(alreadyOffStore), false);
  assert.equal(alreadyOffStore.data[OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY], true);
  assert.deepEqual(alreadyOffStore.data[SETTINGS_KEY], { outsideChangeHighlights: false, fontSize: 'medium' });
});
