/**
 * Finds the specs although no page is open (plain Node, no `vscode` import): the count in the status bar,
 * one message for each workspace, and a saved result that the file list then reuses. The detection runs
 * in a worker thread, one for each scan; all files are read here, by the same functions that the pages use.
 */
import { Worker } from 'node:worker_threads';
import * as path from 'node:path';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import { hasLocalSpecChoices, parseSpecConfigYaml } from '../../shared/src/specConfigYaml.ts';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import type { SavedSpecs } from './savedSpecs';

const QUIET_MS = 10_000;
const BETWEEN_MS = 60_000;
const SETTINGS_MS = 2000;
const TIMEOUT_MS = 5 * 60_000;

/** Workspace state: the user saw the specs, or was told about them. */
const SEEN_KEY = 'baSpecBrowser.specsSeen';
/** Workspace state: the user was asked about a link that leads outside. */
const ASKED_KEY = 'baSpecBrowser.outsideSpecsAsked';
/** Workspace state: saved specs of an earlier version were looked for. Only once, because scans save too. */
const CHECKED_KEY = 'baSpecBrowser.specsSeenChecked';
/** Global state: no messages in any project. */
const NEVER_KEY = 'baSpecBrowser.noSpecMessages';

interface Memento {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface BackgroundSpecScanDeps {
  hasWorkspace(): boolean;
  listTree(): Promise<FileTreeNode[]>;
  listDir(relPath: string): Promise<FileTreeNode[]>;
  read(relPaths: unknown): Promise<unknown>;
  savedSpecs(): SavedSpecs | undefined;
  /** The folder setup of the settings. */
  specFolders(): Promise<SpecFolderSetup | undefined>;
  /** The text of the team's spec config file, or null. */
  readConfig(): Promise<string | null>;
  workspaceState: Memento;
  globalState: Memento;
  /** Specs of this workspace were saved before this start. */
  hadSavedSpecs: boolean;
  /** Null: nothing to count. */
  showCount(count: number | null): void;
  ask(message: string, ...buttons: string[]): PromiseLike<string | undefined>;
  openBoard(): void;
  createWorker?(): Worker;
}

export interface BackgroundSpecScan {
  /** The first scan. Before it, nothing else starts one. */
  start(): void;
  /** Files changed. */
  changed(): void;
  /** The user allowed a link, or took that back: scans soon. */
  accessChanged(): void;
  /** Settings were saved: scans soon if the folder setup is another one. */
  settingsChanged(): void;
  /** A page or the sidebar asked for the specs. */
  seen(): void;
  clearMarks(): Promise<void>;
  dispose(): void;
}

interface ScanResult {
  count: number;
  outside: number;
}

/** The built files are beside `extension.js`. */
const builtWorker = (): Worker =>
  new Worker(path.join(__dirname, 'spec-scan-worker.js'), { workerData: { entry: path.join(__dirname, 'spec-scan.js') } });

/** Runs one scan in its own thread, and answers its requests. Null: too many files. */
function runWorker(worker: Worker, deps: BackgroundSpecScanDeps, tree: FileTreeNode[], setup: SpecFolderSetup): Promise<ScanResult | null> {
  const answer = async (method: string, args: any[]): Promise<unknown> => {
    if (method === 'read') return deps.read(args[0]);
    if (method === 'listDir') return deps.listDir(args[0]);
    if (method === 'load') return (await deps.savedSpecs()?.load(args[0], args[1])) ?? null;
    // A save can wait for the files to settle. The scan does not wait for it.
    void deps.savedSpecs()?.save(args[0], args[1], args[2]).catch(() => undefined);
    return null;
  };
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return new Promise<ScanResult | null>((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    worker.on('message', (message) => {
      if (message.type === 'done') resolve(message.result);
      else if (message.type === 'failed') reject(new Error(message.error));
      else {
        void answer(message.method, message.args).then(
          (data) => worker.postMessage({ type: 'reply', id: message.id, data }),
          (error) => worker.postMessage({ type: 'reply', id: message.id, error: String(error) })
        );
      }
    });
    worker.on('error', reject);
    worker.on('exit', () => reject(new Error('The scan stopped')));
    worker.postMessage({ type: 'scan', tree, setup });
  }).finally(() => {
    clearTimeout(timeout);
    void worker.terminate();
  });
}

export function createBackgroundSpecScan(deps: BackgroundSpecScanDeps): BackgroundSpecScan {
  let started = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The waiting scan is for new settings, so a file change does not put it off. */
  let soon = false;
  let running: Worker | null = null;
  let busy = false;
  /** Asked for during a scan. */
  let again: 'changed' | 'settings' | null = null;
  let lastStart = 0;
  let lastSetup = '';

  if (deps.hasWorkspace() && !deps.workspaceState.get(CHECKED_KEY)) {
    void deps.workspaceState.update(CHECKED_KEY, true);
    if (deps.hadSavedSpecs) void deps.workspaceState.update(SEEN_KEY, true);
  }

  async function setupNow(): Promise<SpecFolderSetup> {
    const setup = (await deps.specFolders()) ?? {};
    if (hasLocalSpecChoices(setup)) return setup;
    const raw = await deps.readConfig();
    return { ...setup, ...(raw ? parseSpecConfigYaml(raw) : null) };
  }

  function notify({ count, outside }: ScanResult): void {
    if (deps.globalState.get(NEVER_KEY) || deps.workspaceState.get(SEEN_KEY)) return;
    if (count === 0 && (outside === 0 || deps.workspaceState.get(ASKED_KEY))) return;
    // Marked first: a message that is closed or ignored also counts.
    void deps.workspaceState.update(count > 0 ? SEEN_KEY : ASKED_KEY, true);
    const open = count > 0 ? 'Open specs' : 'Review folders';
    const text = count > 0
      ? `Ultimate Spec Explorer: Found ${count} ${count === 1 ? 'spec' : 'specs'} in this project.`
      : 'Ultimate Spec Explorer: This project links to a folder outside it. Allow it to find specs?';
    void deps.ask(text, open, "Don't show again").then((choice) => {
      if (choice === open) deps.openBoard();
      else if (choice === "Don't show again") void deps.globalState.update(NEVER_KEY, true);
    });
  }

  async function run(): Promise<void> {
    timer = undefined;
    soon = false;
    if (disposed || !deps.hasWorkspace()) return;
    busy = true;
    lastStart = Date.now();
    try {
      const setup = await setupNow();
      lastSetup = JSON.stringify(await deps.specFolders());
      const tree = await deps.listTree();
      running = (deps.createWorker ?? builtWorker)();
      const result = await runWorker(running, deps, tree, setup);
      if (disposed) return;
      deps.showCount(result?.count ?? null);
      if (result) notify(result);
    } catch {
      // The last count stays.
    } finally {
      running = null;
      busy = false;
      const next = again;
      again = null;
      if (next === 'settings') schedule(SETTINGS_MS, true);
      else if (next) changed();
    }
  }

  function schedule(delay: number, isSoon = false): void {
    if (timer) clearTimeout(timer);
    soon = isSoon;
    timer = setTimeout(() => void run(), delay);
    timer.unref?.();
  }

  function changed(): void {
    if (!started || disposed) return;
    if (busy) again ??= 'changed';
    else if (!soon) schedule(Math.max(QUIET_MS, lastStart + BETWEEN_MS - Date.now()));
  }

  function scanSoon(): void {
    if (!started || disposed) return;
    if (busy) again = 'settings';
    else schedule(SETTINGS_MS, true);
  }

  return {
    start() {
      if (started || disposed) return;
      started = true;
      void run();
    },
    changed,
    accessChanged: scanSoon,
    settingsChanged() {
      if (!started || disposed) return;
      void deps.specFolders().then((setup) => {
        if (JSON.stringify(setup) !== lastSetup) scanSoon();
      });
    },
    seen() {
      if (deps.hasWorkspace() && !deps.workspaceState.get(SEEN_KEY)) void deps.workspaceState.update(SEEN_KEY, true);
    },
    async clearMarks() {
      await Promise.all([
        deps.workspaceState.update(SEEN_KEY, undefined),
        deps.workspaceState.update(ASKED_KEY, undefined),
        deps.globalState.update(NEVER_KEY, undefined),
      ]);
    },
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      void running?.terminate();
    },
  };
}
