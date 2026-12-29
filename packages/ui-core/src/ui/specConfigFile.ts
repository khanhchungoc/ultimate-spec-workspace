/** The file `.spec-explorer.yaml`: its shared spec folder setup. One at the top of each workspace folder. */
import { hasLocalSpecChoices, parseSpecConfigYaml } from '../../../shared/src/specConfigYaml.ts';
import { SPEC_CONFIG_FILE, specConfigPath, type SpecFolderSetup } from '../../../shared/src/specs.ts';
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
  /** Syncs the pins from the personal workspace settings. */
  refresh(): void;
  /** True when pins can be changed. */
  canEdit(): boolean;
  toggle(key: string): void;
}

export function createSpecPins(
  session: AppSession,
  deps: { changed(): void; save(pinnedSpecs: string[]): void }
): SpecPins {
  let pins: ReadonlySet<string> = new Set((session.settings.pinnedSpecs ?? []).filter(Boolean));

  const set = (next: Iterable<string>): boolean => {
    const keys = new Set([...next].filter(Boolean));
    if (keys.size === pins.size && [...keys].every((key) => pins.has(key))) return false;
    pins = keys;
    return true;
  };

  return {
    current: () => pins,
    canEdit: () => true,
    refresh() {
      set(session.settings.pinnedSpecs ?? []);
    },
    toggle(key) {
      if (!key) return;
      const next = new Set((session.settings.pinnedSpecs ?? []).filter(Boolean));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      const list = [...next];
      set(list);
      deps.save(list);
      deps.changed();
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
