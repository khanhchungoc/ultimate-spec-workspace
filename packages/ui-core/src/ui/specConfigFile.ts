/** The file `.spec-explorer.yaml`: its folder setup and its pinned specs. One at the top of each workspace folder. */
import { hasLocalSpecChoices, parseSpecConfigYaml } from '../../../shared/src/specConfigYaml.ts';
import { SPEC_CONFIG_FILE, specConfigPath, type SpecFolderSetup } from '../../../shared/src/specs.ts';
import { parsePinnedSpecs, pinOwner, setPinnedSpecs } from '../../../shared/src/specPins.ts';
import type { StorageAdapter } from '../adapter.ts';
import type { AppSession } from './appSession.ts';

export interface SpecConfigFile {
  /** The text, or '' if there is no file. It throws if the file is there but cannot be read. */
  read(folder?: string): Promise<string>;
  /** Reads the file again, changes the text and saves it. Calls run one after another. */
  update(fix: (text: string) => string, folder?: string): Promise<string>;
}

/**
 * The file at the top of a workspace folder only. Without a document path, a host also looks next to the open file,
 * so a nested `.spec-explorer.yaml` would stand in for a missing one. As its own document it stays at the top.
 */
const readTopFile = (adapter: StorageAdapter, folder = ''): Promise<string> =>
  adapter.readTextFile!(SPEC_CONFIG_FILE, specConfigPath(folder));

/** True if the file list has the file. With several folders, the top nodes of the list are the folders. */
async function isListed(adapter: StorageAdapter, folder: string): Promise<boolean> {
  let nodes = await adapter.listTree();
  if (folder) {
    const root = nodes.find((node) => node.workspaceRoot && node.path === folder);
    // A folder that is not read cannot tell that a file is missing.
    const children = root?.lazy && !root.children?.length ? await adapter.listDir?.(folder) : root?.children;
    if (!children) throw new Error(`Cannot list ${folder}`);
    nodes = children;
  }
  return nodes.some((node) => node.path === specConfigPath(folder));
}

export function createSpecConfigFile(adapter: StorageAdapter): SpecConfigFile {
  let queue: Promise<unknown> = Promise.resolve();

  async function read(folder = ''): Promise<string> {
    if (!adapter.readTextFile) throw new Error('This host cannot read the file');
    try {
      return await readTopFile(adapter, folder);
    } catch (error) {
      // Only a file that is not in the folder is missing. All other failures must not lead to a new file over it.
      if (!/File not found/.test(String(error))) throw error;
      if (await isListed(adapter, folder)) throw error;
      return '';
    }
  }

  return {
    read,
    update(fix, folder = '') {
      const run = queue.then(async () => {
        const before = await read(folder);
        const after = fix(before);
        if (after !== before) await adapter.saveFile(specConfigPath(folder), after);
        return after;
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

export interface SpecPins {
  /** The same set until the pins change. With several workspace folders, each key has its folder prefix. */
  current(): ReadonlySet<string>;
  /** Reads the pins of the files again. */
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
  const saved = new Set<string>();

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
  const isOf = (folder: string) => (key: string) => pinOwner(key, session.rootFolders) === folder;
  /** A file has its keys without the folder prefix, as when its folder is open alone. */
  const keysOf = (folder: string, text: string): string[] =>
    parsePinnedSpecs(text).map((key) => (folder ? `${folder}/${key}` : key));
  const readPins = async (folder: string): Promise<string[]> => {
    const path = specConfigPath(folder);
    if (!adapter.readTextFile) return [];
    if (!saved.has(path) && !session.knownPaths.has(path) && !session.knownLazyDirs.includes(folder)) return [];
    try {
      return keysOf(folder, await file.read(folder));
    } catch {
      return [...pins].filter(isOf(folder)); // Unreadable for now: the pins on screen stay.
    }
  };

  return {
    current: () => pins,
    canEdit: () => !adapter.capabilities.readOnly && Boolean(adapter.readTextFile),
    async refresh() {
      const before = edits;
      const folders = session.rootFolders.length ? session.rootFolders : [''];
      const found = (await Promise.all(folders.map(readPins))).flat();
      if (before === edits && saving === 0) set(found);
    },
    async toggle(key) {
      const folder = pinOwner(key, session.rootFolders);
      if (folder === null) return;
      const inFile = folder ? key.slice(folder.length + 1) : key;
      const on = !pins.has(key);
      edits++;
      saving++;
      set(withPin(pins, key, on));
      deps.changed();
      try {
        // Applies to the list in the file now, so the pins of others stay.
        const text = await file.update((old) => setPinnedSpecs(old, withPin(parsePinnedSpecs(old), inFile, on)), folder);
        saved.add(specConfigPath(folder));
        const isHere = isOf(folder);
        if (saving === 1 && set([...[...pins].filter((other) => !isHere(other)), ...keysOf(folder, text)])) deps.changed();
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
      const parsed = parseSpecConfigYaml(await readTopFile(adapter));
      if (parsed) apply({ ...existing, ...parsed });
    } catch {
      // Ignore unreadable config files.
    }
  };
}
