/** Batch Markdown reads for the spec board (plain Node, no `vscode` import). */
import * as fs from 'fs';

export const MAX_MARKDOWN_BYTES = 1024 * 1024;
export const MAX_MARKDOWN_PATHS = 1000;
const CONCURRENCY = 16;

/**
 * `requested` comes from a webview message. `resolve` applies the workspace path guards and
 * gives null for a refused path. Files that cannot be returned are left out, not thrown for.
 */
export async function readMarkdownFiles(
  requested: unknown,
  resolve: (relPath: string) => string | null | Promise<string | null>
): Promise<{ path: string; text: string }[]> {
  if (!Array.isArray(requested) || requested.some((p) => typeof p !== 'string')) {
    throw new Error('readMarkdownFiles needs a list of paths');
  }
  if (requested.length > MAX_MARKDOWN_PATHS) {
    throw new Error(`readMarkdownFiles takes at most ${MAX_MARKDOWN_PATHS} paths`);
  }
  const paths = requested as string[];
  const texts: (string | undefined)[] = [];
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const i = next++;
      if (!/\.(md|markdown)$/i.test(paths[i])) continue;
      try {
        const file = await resolve(paths[i]);
        if (!file) continue;
        const stat = await fs.promises.stat(file);
        if (stat.isFile() && stat.size <= MAX_MARKDOWN_BYTES) texts[i] = await fs.promises.readFile(file, 'utf8');
      } catch {
        // Missing or unreadable: left out.
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return paths.flatMap((path, i) => {
    const text = texts[i];
    return text === undefined ? [] : [{ path, text }];
  });
}
