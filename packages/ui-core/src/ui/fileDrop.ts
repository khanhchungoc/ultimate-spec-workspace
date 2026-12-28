/** What a drop or a paste from the computer holds: files, folders and `file://` paths. */

/**
 * Parse an RFC 2483 `text/uri-list` payload into `file://` URIs, skipping blank
 * lines, `#` comments, and non-file schemes.
 */
export function parseFileUriList(raw: string): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^file:\/\//i.test(trimmed)) out.push(trimmed);
  }
  return out;
}

export interface DropFsEntry {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly name: string;
  file?(success: (file: File) => void, error?: (err: unknown) => void): void;
  createReader?(): {
    readEntries(success: (entries: DropFsEntry[]) => void, error?: (err: unknown) => void): void;
  };
}

export interface SyncDropPayload {
  entries: DropFsEntry[];
  plainFiles: File[];
  uris: string[];
}

/**
 * Snapshot all OS file sources synchronously during the `drop` or `paste` event before any
 * `await`, because Chromium clears `DataTransferItemList` after dispatch.
 */
export function collectDropPayload(dt: DataTransfer): SyncDropPayload {
  const rawUriList = dt.getData?.('text/uri-list') || dt.getData?.('application/vnd.code.uri-list') || '';
  const uris = parseFileUriList(rawUriList);
  const entries: DropFsEntry[] = [];
  const plainFiles: File[] = [];

  const fileItems = dt.items ? Array.from(dt.items).filter((item) => item.kind === 'file') : [];
  if (fileItems.length > 0) {
    for (const item of fileItems) {
      const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => DropFsEntry | null }).webkitGetAsEntry?.();
      if (entry) {
        entries.push(entry);
        continue;
      }
      const file = item.getAsFile?.();
      if (file) plainFiles.push(file);
    }
  } else {
    plainFiles.push(...Array.from(dt.files ?? []));
  }

  return { entries, plainFiles, uris };
}

function readAllDirectoryEntries(entry: DropFsEntry): Promise<DropFsEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = entry.createReader?.();
    if (!reader) return resolve([]);
    const out: DropFsEntry[] = [];
    const nextBatch = () => {
      reader.readEntries(
        (batch) => {
          if (!batch.length) return resolve(out);
          out.push(...batch);
          nextBatch();
        },
        (err) => reject(err)
      );
    };
    nextBatch();
  });
}

function readEntryFile(entry: DropFsEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!entry.file) return reject(new Error(`Cannot read dropped file "${entry.name}"`));
    entry.file(resolve, reject);
  });
}

/** Recursively expand dropped file and folder entries into relative paths. */
export async function resolveDroppedItems(
  entries: DropFsEntry[],
  plainFiles: File[]
): Promise<{ files: { name: string; file: File }[]; dirs: string[] }> {
  const files: { name: string; file: File }[] = [];
  const dirs: string[] = [];

  async function walk(entry: DropFsEntry, prefix: string): Promise<void> {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      dirs.push(rel);
      const children = await readAllDirectoryEntries(entry);
      for (const child of children) {
        await walk(child, rel);
      }
      return;
    }
    if (entry.isFile) {
      const file = await readEntryFile(entry);
      files.push({ name: rel, file });
    }
  }

  for (const entry of entries) {
    await walk(entry, '');
  }
  for (const file of plainFiles) {
    files.push({ name: file.name, file });
  }
  return { files, dirs };
}
