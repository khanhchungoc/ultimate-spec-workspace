/** The workspace file `.spec-explorer.yaml`: its folder setup and its pinned specs. */
import { hasLocalSpecChoices, parseSpecConfigYaml } from '../../../shared/src/specConfigYaml.ts';
import { SPEC_CONFIG_FILE, type SpecFolderSetup } from '../../../shared/src/specs.ts';
import { parsePinnedSpecs, setPinnedSpecs } from '../../../shared/src/specPins.ts';
import type { StorageAdapter } from '../adapter.ts';
import type { AppSession } from './appSession.ts';

export interface SpecConfigFile {
  /** The text, or '' if there is no file. It throws if the file is there but cannot be read. */
  read(): Promise<string>;
  /** Reads the file again, changes the text and saves it. Calls run one after another. */
  update(fix: (text: string) => string): Promise<string>;
}

/**
 * The file at the top of the workspace only. Without a document path, a host also looks next to the open file,
 * so a nested `.spec-explorer.yaml` would stand in for a missing one. As its own document it stays at the top.
 */
const readRootFile = (adapter: StorageAdapter): Promise<string> => adapter.readTextFile!(SPEC_CONFIG_FILE, SPEC_CONFIG_FILE);

export function createSpecConfigFile(adapter: StorageAdapter): SpecConfigFile {
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<string> {
    if (!adapter.readTextFile) throw new Error('This host cannot read the file');
    try {
      return await readRootFile(adapter);
    } catch (error) {
      // Only a file that is not in the folder is missing. All other failures must not lead to a new file over it.
      if (!/File not found/.test(String(error))) throw error;
      if ((await adapter.listTree()).some((node) => node.path === SPEC_CONFIG_FILE)) throw error;
      return '';
    }
  }

  return {
    read,
    update(fix) {
      const run = queue.then(async () => {
        const before = await read();
        const after = fix(before);
        if (after !== before) await adapter.saveFile(SPEC_CONFIG_FILE, after);
        return after;
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

export interface SpecPins {
  /** The same set until the pins change. */
  current(): ReadonlySet<string>;
  /** Reads the pins of the file again. */
  refresh(): Promise<void>;
  /** False if this workspace cannot save pins. */
  canEdit(): boolean;
  toggle(key: string): Promise<void>;
}

export function createSpecPins(
  session: AppSession,
  adapter: StorageAdapter,
  file: SpecConfigFile,
  deps: { changed(): void; flashStatus(text: string): void }
): SpecPins {
  let pins: ReadonlySet<string> = new Set();
  /** Counts the changes made here, so that an older read does not undo one. */
  let edits = 0;
  let saving = 0;
  /** A new file is not in the file list yet. */
  let saved = false;

  const set = (next: Iterable<string>): boolean => {
    const keys = new Set(next);
    if (keys.size === pins.size && [...keys].every((key) => pins.has(key))) return false;
    pins = keys;
    return true;
  };
  const withPin = (keys: Iterable<string>, key: string, on: boolean): string[] => {
    const others = [...keys].filter((other) => other !== key);
    return on ? [...others, key] : others;
  };

  return {
    current: () => pins,
    canEdit: () => !adapter.capabilities.readOnly && !session.multiRoot && Boolean(adapter.readTextFile),
    async refresh() {
      const before = edits;
      let found: string[] = [];
      if (adapter.readTextFile && (saved || session.knownPaths.has(SPEC_CONFIG_FILE))) {
        try {
          found = parsePinnedSpecs(await file.read());
        } catch {
          return; // Unreadable for now: the pins on screen stay.
        }
      }
      if (before === edits && saving === 0) set(found);
    },
    async toggle(key) {
      const on = !pins.has(key);
      edits++;
      saving++;
      set(withPin(pins, key, on));
      deps.changed();
      try {
        // Applies to the list in the file now, so the pins of others stay.
        const text = await file.update((old) => setPinnedSpecs(old, withPin(parsePinnedSpecs(old), key, on)));
        saved = true;
        if (saving === 1 && set(parsePinnedSpecs(text))) deps.changed();
      } catch {
        set(withPin(pins, key, !on));
        deps.changed();
        deps.flashStatus('Could not save the pin');
      } finally {
        saving--;
      }
    },
  };
}

/** Takes the folder setup of the team file, once, if the settings here have no choices of their own. */
export function createTeamSetupSync(
  session: AppSession,
  adapter: StorageAdapter,
  apply: (setup: SpecFolderSetup) => void
): () => Promise<void> {
  let loaded = false;
  return async () => {
    if (loaded || !adapter.readTextFile || !session.knownPaths.has(SPEC_CONFIG_FILE)) return;
    loaded = true;
    const existing = session.settings.specFolders;
    if (hasLocalSpecChoices(existing)) return;
    try {
      const parsed = parseSpecConfigYaml(await readRootFile(adapter));
      if (parsed) apply({ ...existing, ...parsed });
    } catch {
      // Ignore unreadable config files.
    }
  };
}
