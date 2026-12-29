/**
 * Per-workspace bookmark storage and one-time migration from legacy globalState settings
 * (plain Node, no `vscode` import).
 */

import type { MigrationStateStore } from './settingsMigration';

export const WORKSPACE_BOOKMARKS_KEY = 'baSpecBrowser.workspaceBookmarks';
export const WORKSPACE_BOOKMARKS_MIGRATED_KEY = 'baSpecBrowser.workspaceBookmarksMigrated';

export const WORKSPACE_BOOKMARK_KEYS = [
  'bookmarks',
  'bookmarkFolders',
  'recentBookmarks',
  'bookmarksOpen',
  'bookmarksHeight',
  'collapsedBookmarkFolders',
  // Spec board: the setup belongs to one workspace. The bookmark migration does not copy these.
  'specsOpen',
  'specsHeight',
  'specFolders',
  'specStatuses',
  'specSort',
  'specView',
  'specScope',
  'pinnedSpecs',
  'remoteComments',
] as const;

type WorkspaceBookmarkKey = (typeof WORKSPACE_BOOKMARK_KEYS)[number];

const WORKSPACE_BOOKMARK_KEY_SET: ReadonlySet<string> = new Set(WORKSPACE_BOOKMARK_KEYS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizePath(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

function isPathInsideRoots(
  absPath: string,
  normalizedRoots: readonly string[],
  caseInsensitive: boolean
): boolean {
  const norm = normalizePath(absPath);
  const cmpPath = caseInsensitive ? norm.toLowerCase() : norm;
  for (const root of normalizedRoots) {
    const cmpRoot = caseInsensitive ? root.toLowerCase() : root;
    if (cmpPath === cmpRoot) return true;
    const prefix = cmpRoot === '/' ? '/' : `${cmpRoot}/`;
    if (cmpPath.startsWith(prefix)) return true;
  }
  return false;
}

function pickWorkspaceBookmarkFields(source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of WORKSPACE_BOOKMARK_KEYS) {
    if (key in source && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

function omitWorkspaceBookmarkFields(source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!WORKSPACE_BOOKMARK_KEY_SET.has(key)) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Reads user settings by merging global preferences from `globalState` with
 * per-workspace bookmark data and pane state from `workspaceState`.
 * Legacy bookmark keys in `globalState` are ignored so workspaces stay isolated.
 */
export function readMergedSettings(
  globalState: Pick<MigrationStateStore, 'get'>,
  workspaceState: Pick<MigrationStateStore, 'get'>,
  settingsKey: string,
  defaults: Record<string, unknown>,
  runtimeFields: Record<string, unknown> = {}
): Record<string, unknown> {
  const rawGlobal = globalState.get<unknown>(settingsKey);
  const rawWorkspace = workspaceState.get<unknown>(WORKSPACE_BOOKMARKS_KEY);
  const globalOnly = isPlainObject(rawGlobal) ? omitWorkspaceBookmarkFields(rawGlobal) : {};
  const workspaceOnly = isPlainObject(rawWorkspace) ? pickWorkspaceBookmarkFields(rawWorkspace) : {};
  return {
    ...defaults,
    ...globalOnly,
    ...workspaceOnly,
    ...runtimeFields,
  };
}

/**
 * Splits `nextSettings` so bookmark keys persist in `workspaceState` while all other
 * preferences persist in `globalState`. Any untouched legacy bookmark keys in `globalState`
 * are preserved so other workspaces can still migrate on their first open.
 */
export async function saveSplitSettings(
  globalState: MigrationStateStore,
  workspaceState: MigrationStateStore,
  settingsKey: string,
  nextSettings: Record<string, unknown>
): Promise<void> {
  const rawGlobal = globalState.get<unknown>(settingsKey);
  const legacyGlobalBookmarks = isPlainObject(rawGlobal) ? pickWorkspaceBookmarkFields(rawGlobal) : {};
  const nextGlobal = omitWorkspaceBookmarkFields(nextSettings);

  const rawWorkspace = workspaceState.get<unknown>(WORKSPACE_BOOKMARKS_KEY);
  const nextWorkspace: Record<string, unknown> = isPlainObject(rawWorkspace)
    ? pickWorkspaceBookmarkFields(rawWorkspace)
    : {};
  for (const key of WORKSPACE_BOOKMARK_KEYS) {
    if (key in nextSettings) {
      const value = nextSettings[key as WorkspaceBookmarkKey];
      if (value === undefined) {
        delete nextWorkspace[key];
      } else {
        nextWorkspace[key] = value;
      }
    }
  }

  await Promise.all([
    globalState.update(settingsKey, { ...legacyGlobalBookmarks, ...nextGlobal }),
    workspaceState.update(WORKSPACE_BOOKMARKS_KEY, nextWorkspace),
  ]);
}

/**
 * One-time per-workspace migration: copies bookmarks belonging to `workspaceRoots`
 * (and their ancestor folders / recent / collapsed state) from legacy `globalState`
 * into `workspaceState`. Leaves `globalState` untouched so other workspaces can
 * migrate their own bookmarks when opened later.
 */
export async function migrateWorkspaceBookmarks(
  globalState: Pick<MigrationStateStore, 'get'>,
  workspaceState: MigrationStateStore,
  settingsKey: string,
  workspaceRoots: readonly string[],
  caseInsensitive = false
): Promise<boolean> {
  if (workspaceState.get<boolean>(WORKSPACE_BOOKMARKS_MIGRATED_KEY)) return false;

  const existingWorkspace = workspaceState.get<unknown>(WORKSPACE_BOOKMARKS_KEY);
  if (isPlainObject(existingWorkspace)) {
    await workspaceState.update(WORKSPACE_BOOKMARKS_MIGRATED_KEY, true);
    return false;
  }

  const normalizedRoots = workspaceRoots.filter((r) => typeof r === 'string' && r.trim().length > 0).map(normalizePath);
  if (normalizedRoots.length === 0) return false;

  const rawGlobal = globalState.get<unknown>(settingsKey);
  if (!isPlainObject(rawGlobal)) {
    await workspaceState.update(WORKSPACE_BOOKMARKS_MIGRATED_KEY, true);
    return false;
  }

  const legacyBookmarks = Array.isArray(rawGlobal.bookmarks) ? rawGlobal.bookmarks : [];
  const migratedBookmarks = legacyBookmarks.filter(
    (entry): entry is Record<string, unknown> =>
      isPlainObject(entry) &&
      typeof entry.absPath === 'string' &&
      isPathInsideRoots(entry.absPath, normalizedRoots, caseInsensitive)
  );

  if (migratedBookmarks.length === 0) {
    await workspaceState.update(WORKSPACE_BOOKMARKS_MIGRATED_KEY, true);
    return false;
  }

  const legacyFolders = Array.isArray(rawGlobal.bookmarkFolders)
    ? rawGlobal.bookmarkFolders.filter(isPlainObject)
    : [];
  const folderById = new Map<string, Record<string, unknown>>();
  for (const folder of legacyFolders) {
    if (typeof folder.id === 'string' && folder.id) {
      folderById.set(folder.id, folder);
    }
  }

  const keptFolderIds = new Set<string>();
  const markAncestors = (folderId: unknown) => {
    let cur = typeof folderId === 'string' ? folderId : '';
    while (cur && !keptFolderIds.has(cur)) {
      const folder = folderById.get(cur);
      if (!folder) break;
      keptFolderIds.add(cur);
      cur = typeof folder.parentId === 'string' ? folder.parentId : '';
    }
  };
  for (const bm of migratedBookmarks) {
    markAncestors(bm.parentId);
  }

  const migratedFolders = legacyFolders.filter(
    (f) => typeof f.id === 'string' && keptFolderIds.has(f.id)
  );
  const migratedBookmarkIds = new Set(
    migratedBookmarks
      .map((b) => (typeof b.id === 'string' ? b.id : ''))
      .filter((id) => id.length > 0)
  );

  const migrated: Record<string, unknown> = {
    bookmarks: migratedBookmarks,
  };
  if (Array.isArray(rawGlobal.bookmarkFolders)) {
    migrated.bookmarkFolders = migratedFolders;
  }
  if (Array.isArray(rawGlobal.recentBookmarks)) {
    migrated.recentBookmarks = rawGlobal.recentBookmarks.filter(
      (id): id is string => typeof id === 'string' && migratedBookmarkIds.has(id)
    );
  }
  if (Array.isArray(rawGlobal.collapsedBookmarkFolders)) {
    migrated.collapsedBookmarkFolders = rawGlobal.collapsedBookmarkFolders.filter(
      (id): id is string => typeof id === 'string' && keptFolderIds.has(id)
    );
  }
  if (typeof rawGlobal.bookmarksOpen === 'boolean') {
    migrated.bookmarksOpen = rawGlobal.bookmarksOpen;
  }
  if (typeof rawGlobal.bookmarksHeight === 'number' && Number.isFinite(rawGlobal.bookmarksHeight)) {
    migrated.bookmarksHeight = rawGlobal.bookmarksHeight;
  }

  await workspaceState.update(WORKSPACE_BOOKMARKS_KEY, migrated);
  await workspaceState.update(WORKSPACE_BOOKMARKS_MIGRATED_KEY, true);
  return true;
}

/** Clears per-workspace bookmark storage and migration marker. */
export async function clearWorkspaceBookmarks(workspaceState: MigrationStateStore): Promise<void> {
  await Promise.all([
    workspaceState.update(WORKSPACE_BOOKMARKS_KEY, undefined),
    workspaceState.update(WORKSPACE_BOOKMARKS_MIGRATED_KEY, undefined),
  ]);
}
