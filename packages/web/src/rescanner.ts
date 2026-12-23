/** Decides when the browser host re-checks the folder. One check runs at a time. */
export function createRescanner(opts: {
  /** `withTree` also re-reads the whole file list. Must not reject. */
  check(withTree: boolean): Promise<void>;
  isVisible(): boolean;
  /** Shortest time between file-list reads; it grows to 10 times what the last one took. */
  treeEveryMs: number;
  now?(): number;
}) {
  const now = opts.now ?? (() => Date.now());
  let nextTree = now() + opts.treeEveryMs;
  let running: 'quick' | 'tree' | null = null;
  let asked = false;

  async function tick(): Promise<void> {
    if (running || !opts.isVisible()) return;
    const started = now();
    const withTree = asked || started >= nextTree;
    running = withTree ? 'tree' : 'quick';
    if (withTree) asked = false;
    try {
      await opts.check(withTree);
    } finally {
      running = null;
      if (withTree) nextTree = now() + Math.max(opts.treeEveryMs, 10 * (now() - started));
    }
  }

  return {
    tick,
    /** The page came back: read the file list now, or right after the check in progress. */
    request(): Promise<void> {
      if (running !== 'tree') asked = true;
      return tick();
    },
  };
}
