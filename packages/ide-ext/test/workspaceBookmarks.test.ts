import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS_KEY, type MigrationStateStore } from '../src/settingsMigration.ts';
import {
  clearWorkspaceBookmarks,
  migrateWorkspaceBookmarks,
  readMergedSettings,
  saveSplitSettings,
  WORKSPACE_BOOKMARKS_KEY,
  WORKSPACE_BOOKMARKS_MIGRATED_KEY,
} from '../src/workspaceBookmarks.ts';

function createMemoryStore(
  initial: Record<string, unknown> = {}
): MigrationStateStore & { data: Record<string, unknown> } {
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

const DEFAULTS = {
  fontSize: 'medium',
  theme: 'auto',
  diffMode: 'sticky',
  outsideChangeHighlights: false,
};

test('isolates bookmark settings per workspace while sharing global preferences', async () => {
  const globalState = createMemoryStore();
  const wsA = createMemoryStore();
  const wsB = createMemoryStore();

  await saveSplitSettings(globalState, wsA, SETTINGS_KEY, {
    fontSize: 'large',
    theme: 'dark',
    pinnedBookmarks: true,
    bookmarks: [{ id: 'bm-a', absPath: '/ws/a/spec.md', kind: 'file', label: 'Spec A', createdAt: 1 }],
    bookmarkFolders: [{ id: 'f-a', name: 'Folder A', createdAt: 1 }],
    recentBookmarks: ['bm-a'],
    bookmarksOpen: true,
    bookmarksHeight: 240,
    collapsedBookmarkFolders: ['f-a'],
    pinnedSpecs: ['epics/a.md'],
  });

  const readA = readMergedSettings(globalState, wsA, SETTINGS_KEY, DEFAULTS, { ideTheme: 'dark' });
  assert.equal(readA.fontSize, 'large');
  assert.equal(readA.theme, 'dark');
  assert.equal(readA.pinnedBookmarks, true);
  assert.equal(readA.ideTheme, 'dark');
  assert.equal((readA.bookmarks as unknown[]).length, 1);
  assert.equal(readA.bookmarksOpen, true);
  assert.equal(readA.bookmarksHeight, 240);
  assert.deepEqual(readA.pinnedSpecs, ['epics/a.md']);

  // Workspace B inherits global preferences, not Workspace A's bookmarks.
  const readB = readMergedSettings(globalState, wsB, SETTINGS_KEY, DEFAULTS);
  assert.equal(readB.fontSize, 'large');
  assert.equal(readB.theme, 'dark');
  assert.equal(readB.pinnedBookmarks, true);
  assert.equal(readB.bookmarks, undefined);
  assert.equal(readB.bookmarkFolders, undefined);
  assert.equal(readB.recentBookmarks, undefined);
  assert.equal(readB.bookmarksOpen, undefined);
  assert.equal(readB.bookmarksHeight, undefined);
  assert.equal(readB.collapsedBookmarkFolders, undefined);
  assert.equal(readB.pinnedSpecs, undefined);

  // Saving bookmarks in Workspace B does not affect Workspace A.
  await saveSplitSettings(globalState, wsB, SETTINGS_KEY, {
    fontSize: 'large',
    theme: 'light',
    bookmarks: [{ id: 'bm-b', absPath: '/ws/b/plan.md', kind: 'file', label: 'Plan B', createdAt: 2 }],
    bookmarksOpen: false,
  });

  const readAAfter = readMergedSettings(globalState, wsA, SETTINGS_KEY, DEFAULTS);
  assert.equal(readAAfter.theme, 'light');
  assert.deepEqual(readAAfter.bookmarks, [
    { id: 'bm-a', absPath: '/ws/a/spec.md', kind: 'file', label: 'Spec A', createdAt: 1 },
  ]);
  assert.equal(readAAfter.bookmarksOpen, true);
});

test('ignores legacy globalState bookmarks when reading merged settings', async () => {
  const globalState = createMemoryStore({
    [SETTINGS_KEY]: {
      fontSize: 'small',
      bookmarks: [{ id: 'legacy', absPath: '/ws/old/a.md', kind: 'file', label: 'Old', createdAt: 1 }],
      bookmarksOpen: true,
    },
  });
  const ws = createMemoryStore();

  const merged = readMergedSettings(globalState, ws, SETTINGS_KEY, DEFAULTS);
  assert.equal(merged.fontSize, 'small');
  assert.equal(merged.bookmarks, undefined);
  assert.equal(merged.bookmarksOpen, undefined);
});

test('migrates legacy globalState bookmarks per workspace without breaking later workspaces', async () => {
  const globalState = createMemoryStore({
    [SETTINGS_KEY]: {
      fontSize: 'medium',
      bookmarks: [
        { id: 'bm-a1', absPath: '/ws/a/docs/spec.md', kind: 'file', label: 'Spec A', parentId: 'f-a-child', createdAt: 1 },
        { id: 'bm-a-prefix', absPath: '/ws/a-other/doc.md', kind: 'file', label: 'Other', createdAt: 2 },
        { id: 'bm-b1', absPath: '/ws/b/plan.md', kind: 'file', label: 'Plan B', parentId: 'f-b', createdAt: 3 },
      ],
      bookmarkFolders: [
        { id: 'f-a-root', name: 'A Root', createdAt: 1 },
        { id: 'f-a-child', name: 'A Child', parentId: 'f-a-root', createdAt: 2 },
        { id: 'f-b', name: 'B Root', createdAt: 3 },
        { id: 'f-empty', name: 'Empty', createdAt: 4 },
      ],
      recentBookmarks: ['bm-b1', 'bm-a1', 'bm-missing'],
      collapsedBookmarkFolders: ['f-a-root', 'f-b'],
      bookmarksOpen: true,
      bookmarksHeight: 210,
    },
  });

  const wsA = createMemoryStore();
  const wsB = createMemoryStore();
  const wsC = createMemoryStore();

  // Workspace A opens first and migrates only its own bookmarks and ancestor folders.
  assert.equal(await migrateWorkspaceBookmarks(globalState, wsA, SETTINGS_KEY, ['/ws/a']), true);
  assert.equal(wsA.data[WORKSPACE_BOOKMARKS_MIGRATED_KEY], true);
  const settingsA = readMergedSettings(globalState, wsA, SETTINGS_KEY, DEFAULTS);
  assert.deepEqual(
    (settingsA.bookmarks as { id: string }[]).map((b) => b.id),
    ['bm-a1']
  );
  assert.deepEqual(
    (settingsA.bookmarkFolders as { id: string }[]).map((f) => f.id),
    ['f-a-root', 'f-a-child']
  );
  assert.deepEqual(settingsA.recentBookmarks, ['bm-a1']);
  assert.deepEqual(settingsA.collapsedBookmarkFolders, ['f-a-root']);
  assert.equal(settingsA.bookmarksOpen, true);
  assert.equal(settingsA.bookmarksHeight, 210);

  // Workspace A saves changes (including deleting all bookmarks and changing theme).
  await saveSplitSettings(globalState, wsA, SETTINGS_KEY, {
    ...settingsA,
    theme: 'dark',
    bookmarks: [],
    bookmarkFolders: [],
    recentBookmarks: [],
  });
  // Re-running migration in Workspace A must not re-import legacy bookmarks.
  assert.equal(await migrateWorkspaceBookmarks(globalState, wsA, SETTINGS_KEY, ['/ws/a']), false);
  assert.deepEqual(readMergedSettings(globalState, wsA, SETTINGS_KEY, DEFAULTS).bookmarks, []);

  // Workspace B opens later and still migrates its own legacy bookmarks.
  assert.equal(await migrateWorkspaceBookmarks(globalState, wsB, SETTINGS_KEY, ['/ws/b']), true);
  const settingsB = readMergedSettings(globalState, wsB, SETTINGS_KEY, DEFAULTS);
  assert.equal(settingsB.theme, 'dark');
  assert.deepEqual(
    (settingsB.bookmarks as { id: string }[]).map((b) => b.id),
    ['bm-b1']
  );
  assert.deepEqual(
    (settingsB.bookmarkFolders as { id: string }[]).map((f) => f.id),
    ['f-b']
  );
  assert.deepEqual(settingsB.recentBookmarks, ['bm-b1']);
  assert.deepEqual(settingsB.collapsedBookmarkFolders, ['f-b']);

  // Workspace C has no matching legacy bookmarks: starts clean without inheriting pane state.
  assert.equal(await migrateWorkspaceBookmarks(globalState, wsC, SETTINGS_KEY, ['/ws/c']), false);
  assert.equal(wsC.data[WORKSPACE_BOOKMARKS_MIGRATED_KEY], true);
  const settingsC = readMergedSettings(globalState, wsC, SETTINGS_KEY, DEFAULTS);
  assert.equal(settingsC.bookmarks, undefined);
  assert.equal(settingsC.bookmarksOpen, undefined);
});

test('supports Windows case-insensitive paths, multi-root workspaces, and cyclic folders during migration', async () => {
  const globalState = createMemoryStore({
    [SETTINGS_KEY]: {
      bookmarks: [
        { id: 'bm-1', absPath: 'C:/Work/RepoA/spec.md', kind: 'file', label: 'A', parentId: 'f-cyc1', createdAt: 1 },
        { id: 'bm-2', absPath: 'D:/Work/RepoB/notes.md', kind: 'file', label: 'B', createdAt: 2 },
      ],
      bookmarkFolders: [
        { id: 'f-cyc1', name: 'Cyc1', parentId: 'f-cyc2', createdAt: 1 },
        { id: 'f-cyc2', name: 'Cyc2', parentId: 'f-cyc1', createdAt: 2 },
      ],
    },
  });
  const ws = createMemoryStore();

  assert.equal(
    await migrateWorkspaceBookmarks(globalState, ws, SETTINGS_KEY, ['c:\\work\\repoa', 'd:\\work\\repob'], true),
    true
  );
  const merged = readMergedSettings(globalState, ws, SETTINGS_KEY, DEFAULTS);
  assert.deepEqual(
    (merged.bookmarks as { id: string }[]).map((b) => b.id),
    ['bm-1', 'bm-2']
  );
  assert.deepEqual(
    (merged.bookmarkFolders as { id: string }[]).map((f) => f.id),
    ['f-cyc1', 'f-cyc2']
  );
});

test('partial global save preserves existing workspace bookmarks and clearWorkspaceBookmarks resets state', async () => {
  const globalState = createMemoryStore();
  const ws = createMemoryStore();

  await saveSplitSettings(globalState, ws, SETTINGS_KEY, {
    fontSize: 'medium',
    bookmarks: [{ id: 'bm-1', absPath: '/ws/a/doc.md', kind: 'file', label: 'Doc', createdAt: 1 }],
  });

  // Saving only a global key must not erase workspace bookmarks.
  await saveSplitSettings(globalState, ws, SETTINGS_KEY, { fontSize: 'large' });
  const merged = readMergedSettings(globalState, ws, SETTINGS_KEY, DEFAULTS);
  assert.equal(merged.fontSize, 'large');
  assert.equal((merged.bookmarks as unknown[]).length, 1);

  await clearWorkspaceBookmarks(ws);
  assert.equal(ws.data[WORKSPACE_BOOKMARKS_KEY], undefined);
  assert.equal(ws.data[WORKSPACE_BOOKMARKS_MIGRATED_KEY], undefined);
  assert.equal(readMergedSettings(globalState, ws, SETTINGS_KEY, DEFAULTS).bookmarks, undefined);
});

test('spec board settings stay in their workspace and out of global state', async () => {
  const globalState = createMemoryStore();
  const wsA = createMemoryStore();
  const wsB = createMemoryStore();
  const spec = {
    specsOpen: false,
    specsHeight: 240,
    specFolders: { folder: 'a' },
    specStatuses: { done: ['Done'] },
    specSort: 'title',
    specView: 'list',
    specScope: 'a/epic.md',
  };

  await saveSplitSettings(globalState, wsA, SETTINGS_KEY, { theme: 'dark', ...spec });

  const readA = readMergedSettings(globalState, wsA, SETTINGS_KEY, DEFAULTS);
  const readB = readMergedSettings(globalState, wsB, SETTINGS_KEY, DEFAULTS);
  for (const [key, value] of Object.entries(spec)) {
    assert.deepEqual(readA[key], value);
    assert.equal(key in readB, false, key);
    assert.equal(key in (globalState.data[SETTINGS_KEY] as object), false, key);
  }
});
