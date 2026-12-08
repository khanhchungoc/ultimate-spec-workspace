import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIFF_MODE_STICKY_MIGRATION_KEY,
  migrateFlashDiffModeToSticky,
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
