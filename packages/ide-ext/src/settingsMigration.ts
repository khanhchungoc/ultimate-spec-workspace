/**
 * One-time settings migrations on extension startup (plain Node, no `vscode` import).
 */

export const SETTINGS_KEY = 'baSpecBrowser.settings';
export const DIFF_MODE_STICKY_MIGRATION_KEY = 'baSpecBrowser.diffModeMigratedSticky';
export const OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY = 'baSpecBrowser.outsideChangeHighlightsMigratedOff';

export interface MigrationStateStore {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

/**
 * Migrates existing users whose saved `diffMode` was `'flash'` (Fade) to `'sticky'` (Keep)
 * once on extension update, without overriding future explicit choices.
 */
export async function migrateFlashDiffModeToSticky(store: MigrationStateStore): Promise<boolean> {
  if (store.get<boolean>(DIFF_MODE_STICKY_MIGRATION_KEY)) return false;
  const stored = store.get<unknown>(SETTINGS_KEY);
  let migrated = false;
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const record = stored as Record<string, unknown>;
    if (record.diffMode === 'flash') {
      await store.update(SETTINGS_KEY, { ...record, diffMode: 'sticky' });
      migrated = true;
    }
  }
  await store.update(DIFF_MODE_STICKY_MIGRATION_KEY, true);
  return migrated;
}

/**
 * Turns `outsideChangeHighlights` off once for existing users updating the extension,
 * without overriding if they explicitly turn it back on later.
 */
export async function migrateOutsideChangeHighlightsOff(store: MigrationStateStore): Promise<boolean> {
  if (store.get<boolean>(OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY)) return false;
  const stored = store.get<unknown>(SETTINGS_KEY);
  let migrated = false;
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const record = stored as Record<string, unknown>;
    if (record.outsideChangeHighlights !== false) {
      await store.update(SETTINGS_KEY, { ...record, outsideChangeHighlights: false });
      migrated = true;
    }
  }
  await store.update(OUTSIDE_CHANGE_HIGHLIGHTS_OFF_MIGRATION_KEY, true);
  return migrated;
}
