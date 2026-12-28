import {
  detectSpecsInSteps, parseSpecs, underRoots, type SpecCache, type SpecFile, type SpecFolderSetup, type SpecItem,
} from './specBoard.ts';
import type { ParsedFile } from './specFile.ts';
import { findClues, type WeakFile } from './specClues.ts';
import { isSpecSidecar } from './specSidecars.ts';

/** Files per request, so one answer never gets huge. */
const BATCH = 200;
/** Requests at the same time: the next files are read while the page parses the last ones. */
const AHEAD = 3;
/** Milliseconds of detection before the page gets a turn. */
const SLICE = 25;

/** A file as the host read it. `stamp` tells the host later whether the file changed. */
export interface ReadSpecFile {
  path: string;
  /** Null: the file is there, but the host does not read it. */
  text: string | null;
  stamp?: string;
}

/** All that a page needs to show the specs without the text of the files. */
export interface FoundSpecs {
  items: SpecItem[];
  clues: WeakFile[];
  /** Files without a text. */
  unread: string[];
}

/** Keeps the specs that a page found, for other pages and for the next start. */
export interface SavedSpecStore {
  /** The specs of exactly these files, or nothing if one of the files changed since. */
  load(setup: string, paths: string[]): Promise<FoundSpecs | null | undefined>;
  save(setup: string, files: [path: string, stamp: string | null][], found: FoundSpecs): Promise<unknown>;
}

export interface SpecSource {
  /** Finds the specs among these files (`isSpecInput`). Reads only files that are new or were dropped, or none if the specs were saved. */
  load(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]>;
  /** These files changed: read them again next time. Without paths, read everything again. */
  drop(paths?: readonly string[]): void;
  /** Saved specs come without texts. This reads the texts of the last `load` that are missing. */
  readTexts(): Promise<void>;
  /** False: `textOf` needs `readTexts` first. */
  hasTexts(): boolean;
  /** The text of a file that was read. */
  textOf(path: string): string | null;
  /** The Markdown files of the last `load` that the host can read. */
  files(): { path: string }[];
  /** Reads and parses these files (for example-template extraction). The last `load` stays as it is. */
  parsed(paths: readonly string[]): Promise<ParsedFile[]>;
  /** Files of the last `load` that look like a spec in a single way. */
  clues(): WeakFile[];
  /** The items that these files, or those of the last `load`, would give with another folder setup. */
  preview(setup: SpecFolderSetup, paths?: readonly string[]): Promise<SpecItem[]>;
}

export function createSpecSource(
  read: (paths: string[]) => Promise<ReadSpecFile[]>,
  {
    /** What was parsed from each file. It outlives `drop`, so the same text is not parsed again. */
    parsed = new Map(),
    saved,
  }: { parsed?: SpecCache; saved?: SavedSpecStore } = {}
): SpecSource {
  /** Null: the host could not give this file, so do not ask again until it changes. */
  const texts = new Map<string, string | null>();
  const stamps = new Map<string, string>();
  /** Counts drops, so an answer that was already on its way does not bring back old text. */
  const dropped = new Map<string, number>();
  let drops = 0;
  let droppedAll = 0;
  /** Changes with every drop, so an old answer is not reused. */
  let version = 0;

  /**
   * The last answer. The sidebar and the page ask for the same specs one after the other.
   * `found` ignores the picked folders, so picking another one needs no new detection.
   */
  let last: { key: string; found: FoundSpecs; roots: string; items: SpecItem[] } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  /** The files of the last `load`. */
  let loaded: readonly string[] = [];

  const filesOf = (known: ReadonlyMap<string, string | null>, paths: readonly string[] = loaded): SpecFile[] => {
    const files: SpecFile[] = [];
    for (const path of paths) {
      const text = known.get(path);
      if (typeof text === 'string') files.push({ path, text });
    }
    return files;
  };

  /** Finds all specs, and stops now and then so that the page can respond. */
  async function find(files: SpecFile[], setup?: SpecFolderSetup): Promise<SpecItem[]> {
    const steps = detectSpecsInSteps(
      files,
      {
        levels: setup?.levels,
        parents: setup?.parents,
        autoDetect: setup?.autoDetect,
        templates: setup?.templates,
        parentRules: setup?.parentRules,
      },
      parsed
    );
    let step = steps.next();
    for (let since = Date.now(); !step.done; step = steps.next()) {
      if (Date.now() - since < SLICE) continue;
      await new Promise((resolve) => setTimeout(resolve));
      since = Date.now();
    }
    return step.value;
  }

  /**
   * Returns the texts of the last `load`, or of other paths, also of files that were dropped on the way. Without those,
   * a spec would be gone from this answer. The next `load` reads them again.
   */
  async function readMissing(paths: readonly string[] = loaded): Promise<Map<string, string | null>> {
    const known = new Map(texts);
    const missing = paths.filter((path) => !texts.has(path));
    const reads: { batch: string[]; asked: number; answer: Promise<ReadSpecFile[]> }[] = [];
    let next = 0;
    const readNext = (): void => {
      if (next >= missing.length) return;
      const batch = missing.slice(next, (next += BATCH));
      const answer = read(batch);
      // An error is for the `await` below, also if an earlier request fails first.
      answer.catch(() => undefined);
      reads.push({ batch, asked: drops, answer });
    };
    for (let i = 0; i < AHEAD; i++) readNext();
    for (let one = reads.shift(); one; one = reads.shift()) {
      const { batch, asked, answer } = one;
      const found = new Map((await answer).map((file) => [file.path, file]));
      readNext();
      const fresh: SpecFile[] = [];
      for (const path of batch) {
        const file = found.get(path);
        const text = file?.text ?? null;
        known.set(path, text);
        if (droppedAll > asked || (dropped.get(path) ?? 0) > asked) continue;
        const stamp = file?.stamp;
        texts.set(path, text);
        if (stamp === undefined) stamps.delete(path);
        else stamps.set(path, stamp);
        if (text === null) parsed.delete(path);
        else fresh.push({ path, text });
      }
      // Parse each batch at once: the page can respond while the next one is read.
      parseSpecs(fresh, parsed);
    }
    return known;
  }

  async function detect(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]> {
    const wanted = new Set(paths);
    loaded = [...wanted];
    for (const known of [texts, stamps, parsed]) for (const path of known.keys()) if (!wanted.has(path)) known.delete(path);
    // From before the reads: a drop on the way makes the next `load` look again.
    const from = version;
    const rules = JSON.stringify([
      setup?.levels ?? null,
      setup?.parents ?? null,
      setup?.autoDetect ?? true,
      setup?.templates ?? null,
      setup?.parentRules ?? null,
    ]);
    const key = JSON.stringify([from, rules, paths]);
    const roots = JSON.stringify(setup?.roots ?? []);
    if (last?.key !== key) {
      // With texts at hand, reading the few that changed is faster than asking about all files.
      let found = saved && texts.size === 0 && loaded.length > 0 ? await saved.load(rules, [...loaded]).catch(() => null) : null;
      if (!found) {
        const known = await readMissing();
        const files = filesOf(known);
        const items = await find(files, setup);
        const clues = findClues(parseSpecs(files, parsed), items, setup);
        found = { items, clues, unread: loaded.filter((path) => typeof known.get(path) !== 'string') };
        if (saved && version === from) {
          void saved.save(rules, loaded.map((path) => [path, stamps.get(path) ?? null]), found).catch(() => undefined);
        }
      }
      last = { key, found, roots, items: underRoots(found.items, setup?.roots) };
    } else if (last.roots !== roots) {
      last = { ...last, roots, items: underRoots(last.found.items, setup?.roots) };
    }
    return last.items;
  }

  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    load: (paths, setup) => inTurn(() => detect(paths, setup)),
    readTexts: () => inTurn(async () => void (await readMissing())),
    hasTexts: () => loaded.every((path) => texts.has(path)),
    files: () => {
      const unread = new Set(last?.found.unread);
      return loaded.filter((path) => !unread.has(path) && !isSpecSidecar(path)).map((path) => ({ path }));
    },
    parsed: (paths) =>
      inTurn(async () => {
        parseSpecs(filesOf(await readMissing(paths), paths), parsed);
        return paths.flatMap((path) => parsed.get(path) ?? []);
      }),
    clues: () => last?.found.clues ?? [],
    preview: (setup, paths) => inTurn(async () => find(filesOf(await readMissing(paths), paths), setup)),
    textOf: (path) => texts.get(path) ?? null,
    drop(paths) {
      drops++;
      version++;
      if (!paths) {
        texts.clear();
        droppedAll = drops;
        return;
      }
      for (const path of paths) {
        texts.delete(path);
        dropped.set(path, drops);
      }
    },
  };
}
