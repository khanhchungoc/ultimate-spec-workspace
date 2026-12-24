import {
  detectSpecsInSteps, parseSpecs, underRoots, type SpecCache, type SpecFile, type SpecFolderSetup, type SpecItem,
} from './specBoard.ts';
import type { ParsedFile } from './specFile.ts';

/** Files per request, so one answer never gets huge. */
const BATCH = 200;
/** Requests at the same time: the next files are read while the page parses the last ones. */
const AHEAD = 3;
/** Milliseconds of detection before the page gets a turn. */
const SLICE = 25;

export interface SpecSource {
  /** Finds the specs among these Markdown files. Reads only files that are new or were dropped. */
  load(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]>;
  /** These files changed: read them again next time. Without paths, read everything again. */
  drop(paths?: readonly string[]): void;
  /** The text of a file that `load` read. */
  textOf(path: string): string | null;
  /** The files of the last `load`, parsed. */
  files(): ParsedFile[];
  /** The items those files would give with another folder setup. It reads and keeps nothing. */
  preview(setup: SpecFolderSetup): Promise<SpecItem[]>;
}

export function createSpecSource(
  read: (paths: string[]) => Promise<SpecFile[]>,
  /** What was parsed from each file. It outlives `drop`, so the same text is not parsed again. */
  parsed: SpecCache = new Map()
): SpecSource {
  /** Null: the host could not give this file, so do not ask again until it changes. */
  const texts = new Map<string, string | null>();
  /** Counts drops, so an answer that was already on its way does not bring back old text. */
  const dropped = new Map<string, number>();
  let drops = 0;
  let droppedAll = 0;
  /** Changes with every text read or dropped, so an old answer is not reused. */
  let version = 0;

  /**
   * The last answer. The sidebar and the page ask for the same specs one after the other.
   * `all` ignores the picked folders, so picking another one needs no new detection.
   */
  let last: { key: string; all: SpecItem[]; roots: string; items: SpecItem[] } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  /** The files of the last `load`. */
  let loaded: readonly string[] = [];

  const filesOf = (paths: Iterable<string>): SpecFile[] => {
    const files: SpecFile[] = [];
    for (const path of paths) {
      const text = texts.get(path);
      if (typeof text === 'string') files.push({ path, text });
    }
    return files;
  };

  /** Finds all specs, and stops now and then so that the page can respond. */
  async function find(files: SpecFile[], setup?: SpecFolderSetup): Promise<SpecItem[]> {
    const steps = detectSpecsInSteps(files, { levels: setup?.levels, parents: setup?.parents }, parsed);
    let step = steps.next();
    for (let since = Date.now(); !step.done; step = steps.next()) {
      if (Date.now() - since < SLICE) continue;
      await new Promise((resolve) => setTimeout(resolve));
      since = Date.now();
    }
    return step.value;
  }

  async function detect(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]> {
    const wanted = new Set(paths);
    loaded = [...wanted];
    for (const path of texts.keys()) if (!wanted.has(path)) texts.delete(path);
    for (const path of parsed.keys()) if (!wanted.has(path)) parsed.delete(path);
    const missing = [...wanted].filter((path) => !texts.has(path));
    const reads: { batch: string[]; asked: number; answer: Promise<SpecFile[]> }[] = [];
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
      const found = new Map((await answer).map((file) => [file.path, file.text]));
      readNext();
      const fresh: SpecFile[] = [];
      for (const path of batch) {
        if (droppedAll > asked || (dropped.get(path) ?? 0) > asked) continue;
        const text = found.get(path) ?? null;
        texts.set(path, text);
        version++;
        if (text === null) parsed.delete(path);
        else fresh.push({ path, text });
      }
      // Parse each batch at once: the page can respond while the next one is read.
      parseSpecs(fresh, parsed);
    }
    const key = JSON.stringify([version, setup?.levels ?? null, setup?.parents ?? null, paths]);
    const roots = JSON.stringify(setup?.roots ?? []);
    if (last?.key !== key) {
      const all = await find(filesOf(wanted), setup);
      last = { key, all, roots, items: underRoots(all, setup?.roots) };
    } else if (last.roots !== roots) {
      last = { ...last, roots, items: underRoots(last.all, setup?.roots) };
    }
    return last.items;
  }

  const inTurn = (run: () => Promise<SpecItem[]>): Promise<SpecItem[]> => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    load: (paths, setup) => inTurn(() => detect(paths, setup)),
    files: () => parseSpecs(filesOf(loaded), parsed),
    preview: (setup) => inTurn(() => find(filesOf(loaded), setup)),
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
