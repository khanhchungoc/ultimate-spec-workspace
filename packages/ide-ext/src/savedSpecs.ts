/**
 * The specs that a page found, kept for the other pages and for the next start (plain Node, no `vscode`
 * import). It holds titles, statuses and links, but no file texts. The specs are given back only if every
 * Markdown file looks unchanged. File times can be wrong, so specs from an earlier start are also compared
 * with the texts of the files, in the background.
 */
import { promises as fsp } from 'fs';
import * as path from 'path';
import { SETTLED_MS, hasSameText, isTextStamp, matchesStat, settleStamp } from './fileStamp.ts';
import { MAX_MARKDOWN_BYTES } from './readMarkdownFiles.ts';

/** The sidebar and the pages can have different file lists: the sidebar also has the folders opened in it. */
const MAX_RECORDS = 2;
const CONCURRENCY = 16;
/** The background check waits for the start to end, and reads only a few files at a time. */
const CHECK_AFTER_MS = 3000;
const CHECK_CONCURRENCY = 4;

/** Path and stamp. Null: the file could not be read. */
type FileStamp = [path: string, stamp: string | null];

interface SavedRecord {
  /** The folder setup that the specs were found with. */
  setup: string;
  files: FileStamp[];
  /** What the page found. Only the page looks inside. */
  found: unknown;
}

export interface SavedSpecsOptions {
  /** Changes with the code that finds specs. Specs of another build are not used. */
  build: Promise<string>;
  /** The file of a workspace path, or null for a refused path. */
  locate(relPath: string): string | null;
  /** The same, and null for a link that leads out of the workspace. */
  resolve(relPath: string): string | null;
  /** The background check found files with another text than their stamp says. Their specs are already dropped. */
  onStale(relPaths: string[]): void;
  /** For tests. */
  settleMs?: number;
  checkAfterMs?: number;
}

export interface SavedSpecs {
  load(setup: unknown, paths: unknown): Promise<unknown>;
  save(setup: unknown, files: unknown, found: unknown): Promise<void>;
  clear(): Promise<void>;
}

const isFileStamp = (row: unknown): row is FileStamp =>
  Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && (row[1] === null || typeof row[1] === 'string');

const isRecord = (value: unknown): value is SavedRecord => {
  const record = value as Partial<SavedRecord> | null;
  return typeof record?.setup === 'string' && Array.isArray(record.files) && record.files.every(isFileStamp) && Boolean(record.found);
};

const samePaths = (files: readonly FileStamp[], paths: readonly unknown[]): boolean =>
  files.length === paths.length && files.every(([file], i) => file === paths[i]);

/** Runs `check` for all rows, and stops at the first one that fails. */
async function every<T>(rows: readonly T[], check: (row: T) => Promise<boolean>, atOnce = CONCURRENCY): Promise<boolean> {
  let next = 0;
  let ok = true;
  const worker = async () => {
    while (ok && next < rows.length) if (!(await check(rows[next++]))) ok = false;
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return ok;
}

export function createSavedSpecs(savePath: string, opts: SavedSpecsOptions): SavedSpecs {
  let records: Promise<SavedRecord[]> | null = null;
  /** Records from an earlier start whose texts were not compared yet. */
  const unchecked = new Set<SavedRecord>();
  let clears = 0;
  let writes: Promise<void> = Promise.resolve();

  async function readRecords(): Promise<SavedRecord[]> {
    try {
      const saved = JSON.parse(await fsp.readFile(savePath, 'utf8')) as { version?: unknown; build?: unknown; records?: unknown };
      if (saved?.version !== 1 || saved.build !== (await opts.build) || !Array.isArray(saved.records)) return [];
      const found = saved.records.filter(isRecord);
      for (const record of found) unchecked.add(record);
      return found;
    } catch {
      return []; // Missing or damaged.
    }
  }

  async function isUnchanged([relPath, stamp]: FileStamp): Promise<boolean> {
    const file = opts.locate(relPath);
    const stat = file ? await fsp.stat(file).catch(() => null) : null;
    if (stamp !== null) return stat !== null && matchesStat(stat, stamp);
    return !stat?.isFile() || !opts.resolve(relPath);
  }

  async function checkTexts(record: SavedRecord): Promise<void> {
    await new Promise((done) => setTimeout(done, opts.checkAfterMs ?? CHECK_AFTER_MS).unref?.());
    const stale: string[] = [];
    await every(
      record.files,
      async ([relPath, stamp]) => {
        const file = opts.resolve(relPath);
        if (stamp !== null && !(file && (await hasSameText(file, stamp)))) stale.push(relPath);
        return true;
      },
      CHECK_CONCURRENCY
    );
    const current = await records;
    // Not in use any more: a page found the specs again in the meantime.
    if (stale.length === 0 || !current?.includes(record)) return;
    records = Promise.resolve(current.filter((one) => one !== record));
    writes = writes.then(write);
    opts.onStale(stale);
  }

  async function write(): Promise<void> {
    const from = clears;
    const data = JSON.stringify({ version: 1, build: await opts.build, records: await records });
    const tmp = `${savePath}.${process.pid}.tmp`;
    try {
      await fsp.mkdir(path.dirname(savePath), { recursive: true });
      await fsp.writeFile(tmp, data, 'utf8');
      if (from === clears) await fsp.rename(tmp, savePath);
      else await fsp.rm(tmp, { force: true });
    } catch {
      // The last saved file stays. It is checked before use like any other.
      await fsp.rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  return {
    async load(setup, paths) {
      if (typeof setup !== 'string' || !Array.isArray(paths)) return null;
      const record = (await (records ??= readRecords())).find((one) => one.setup === setup && samePaths(one.files, paths));
      if (!record || !(await every(record.files, isUnchanged))) return null;
      if (unchecked.delete(record)) void checkTexts(record);
      return record.found;
    },

    async save(setup, files, found) {
      if (typeof setup !== 'string' || !Array.isArray(files) || !files.every(isFileStamp) || !found) return;
      const from = clears;
      const stamps = files.map(([file, stamp]): FileStamp => [file, stamp]);
      const recent = stamps.filter(([, stamp]) => stamp !== null && isTextStamp(stamp));
      if (recent.length > 0) {
        // A file that changed a moment ago is compared by its text, once a new change would show in its stamp.
        await new Promise((done) => setTimeout(done, opts.settleMs ?? SETTLED_MS + 100).unref?.());
        if (from !== clears) return;
        const settled = await every(recent, async (row) => {
          const file = opts.resolve(row[0]);
          row[1] = file && (await settleStamp(file, row[1]!, MAX_MARKDOWN_BYTES));
          return row[1] !== null;
        });
        // Changed again: the page finds the specs again and saves those.
        if (!settled) return;
      }
      const before = await (records ??= readRecords());
      if (from !== clears) return;
      const same = before.find((one) => one.setup === setup && samePaths(one.files, stamps.map(([file]) => file)));
      if (same && JSON.stringify(same.files) === JSON.stringify(stamps)) return;
      const record: SavedRecord = { setup, files: stamps, found };
      records = Promise.resolve([record, ...before.filter((one) => one !== same)].slice(0, MAX_RECORDS));
      await (writes = writes.then(write));
    },

    clear() {
      clears++;
      records = Promise.resolve([]);
      return (writes = writes.then(() => fsp.rm(savePath, { force: true })).catch(() => undefined));
    },
  };
}
