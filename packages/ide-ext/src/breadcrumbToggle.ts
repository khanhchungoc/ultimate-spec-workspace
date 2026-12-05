/**
 * VS Code has no per-editor switch for its file-path breadcrumb bar, so while a spec viewer tab is
 * active the user-level `breadcrumbs.enabled` is turned off, and put back when another tab is active.
 * The prior value is remembered so a crash or a closed window cannot leave it off for good.
 */
export interface SavedBreadcrumb {
  /** The user-level value before we changed it; null when it was not set. */
  prior: boolean | null;
}

export interface BreadcrumbHost {
  /** The viewer settings panel opt-out ("Always show"). */
  featureOn(): boolean;
  viewerActive(): boolean;
  /** Effective value of `breadcrumbs.enabled`. */
  enabled(): boolean;
  globalValue(): boolean | undefined;
  /** Writes the user-level `breadcrumbs.enabled`; undefined removes the entry. */
  write(value: boolean | undefined): Thenable<void>;
  saved(): SavedBreadcrumb | undefined;
  save(state: SavedBreadcrumb | undefined): Thenable<void>;
}

export function createBreadcrumbToggle(host: BreadcrumbHost) {
  let chain: Promise<void> = Promise.resolve();

  async function run(forceShow: boolean): Promise<void> {
    const wantHidden = !forceShow && host.featureOn() && host.viewerActive();
    const saved = host.saved();
    if (wantHidden && !saved && host.enabled()) {
      await host.save({ prior: host.globalValue() ?? null });
      await host.write(false);
    } else if (!wantHidden && saved) {
      // Undo only our own change: if the user switched it back on meanwhile, leave it alone.
      if (!host.enabled()) await host.write(saved.prior ?? undefined);
      await host.save(undefined);
    }
  }

  /** Runs in order so quick tab switches cannot interleave writes; errors never break the caller. */
  function queue(forceShow: boolean): Promise<void> {
    chain = chain.then(() => run(forceShow)).catch(() => {});
    return chain;
  }

  return {
    sync: () => queue(false),
    /** Puts the user's setting back regardless of the active tab (extension shutdown). */
    restore: () => queue(true),
  };
}
