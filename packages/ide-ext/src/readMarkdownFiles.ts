/** Batch reads of Markdown and sidecar files for the spec board (plain Node, no `vscode` import). */
import { readStamped } from './fileStamp.ts';

export const MAX_MARKDOWN_BYTES = 1024 * 1024;
export const MAX_MARKDOWN_PATHS = 1000;
const CONCURRENCY = 16;

/** Mirrors `isSpecInput` in `packages/ui-core/src/specSidecars.ts` (parity checked in tests). */
export const isSpecInput = (path: string): boolean =>
  /\.(md|markdown)$|(^|\/)(intents\/intents\.json|backlog\.config\.yml|prd\.json|tickets\.toml|sprint-status\.yaml)$/i.test(path);

/** `text` is null for a file that is too large. The stamp tells later whether the file changed. */
export interface MarkdownFileRead {
  path: string;
  text: string | null;
  stamp: string;
}

/**
 * `requested` comes from a webview message. `resolve` applies the workspace path guards and
 * gives null for a refused path. Files that cannot be read are left out, not thrown for.
 */
export async function readMarkdownFiles(
  requested: unknown,
  resolve: (relPath: string) => string | null | Promise<string | null>
): Promise<MarkdownFileRead[]> {
  if (!Array.isArray(requested) || requested.some((p) => typeof p !== 'string')) {
    throw new Error('readMarkdownFiles needs a list of paths');
  }
  if (requested.length > MAX_MARKDOWN_PATHS) {
    throw new Error(`readMarkdownFiles takes at most ${MAX_MARKDOWN_PATHS} paths`);
  }
  const paths = requested as string[];
  const found: (MarkdownFileRead | undefined)[] = [];
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const i = next++;
      if (!isSpecInput(paths[i])) continue;
      try {
        const file = await resolve(paths[i]);
        const read = file && (await readStamped(file, MAX_MARKDOWN_BYTES));
        if (read) found[i] = { path: paths[i], ...read };
      } catch {
        // Missing or unreadable: left out.
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return found.filter((file) => file !== undefined);
}
