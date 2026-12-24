import { detectSpecs, type SpecFile, type SpecFolderSetup, type SpecItem } from './specBoard.ts';

/** Files per request, so one answer never gets huge. */
const BATCH = 200;

export interface SpecSource {
  /** Finds the specs among these Markdown files. Reads only files that are new or were dropped. */
  load(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]>;
  /** These files changed: read them again next time. Without paths, read everything again. */
  drop(paths?: readonly string[]): void;
  /** The text of a file that `load` read. */
  textOf(path: string): string | null;
}

export function createSpecSource(read: (paths: string[]) => Promise<SpecFile[]>): SpecSource {
  /** Null: the host could not give this file, so do not ask again until it changes. */
  const texts = new Map<string, string | null>();
  /** Counts drops, so an answer that was already on its way does not bring back old text. */
  const dropped = new Map<string, number>();
  let drops = 0;
  let droppedAll = 0;
  /** Changes with every text read or dropped, so an old answer is not reused. */
  let version = 0;

  /** The last answer. The sidebar and the page ask for the same specs one after the other. */
  let last: { key: string; items: SpecItem[] } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  async function detect(paths: readonly string[], setup?: SpecFolderSetup): Promise<SpecItem[]> {
    const wanted = new Set(paths);
    for (const path of texts.keys()) if (!wanted.has(path)) texts.delete(path);
    const missing = [...wanted].filter((path) => !texts.has(path));
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      const asked = drops;
      const found = new Map((await read(batch)).map((file) => [file.path, file.text]));
      for (const path of batch) {
        if (droppedAll > asked || (dropped.get(path) ?? 0) > asked) continue;
        texts.set(path, found.get(path) ?? null);
        version++;
      }
    }
    const key = JSON.stringify([version, setup ?? null, paths]);
    if (last?.key === key) return last.items;
    const files: SpecFile[] = [];
    for (const path of wanted) {
      const text = texts.get(path);
      if (typeof text === 'string') files.push({ path, text });
    }
    const items = detectSpecs(files, setup);
    last = { key, items };
    return items;
  }

  return {
    load(paths, setup) {
      const next = queue.then(() => detect(paths, setup));
      queue = next.catch(() => undefined);
      return next;
    },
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
