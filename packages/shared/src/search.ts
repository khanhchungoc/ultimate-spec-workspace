export interface TextHit {
  path: string;
  line: number;
  snippet: string;
  headingSlug?: string;
  headingTrail?: string[];
}

/**
 * Single source of truth for the "Spec" search scope: readable specification and data files.
 * Full scope searches every non-binary file.
 */
export const SPEC_SEARCH_EXTENSIONS: ReadonlySet<string> = new Set([
  '.md', '.markdown', '.mmd', '.mermaid', '.puml', '.plantuml',
  '.html', '.htm',
  '.txt', '.text', '.log', '.rst', '.adoc',
  '.json', '.jsonl', '.ndjson', '.jsonc', '.yaml', '.yml', '.toml', '.ini', '.xml',
  '.feature', '.sql',
  '.csv', '.tsv',
  '.eml',
]);

/** Most files one text search reads before stopping, in both hosts. */
export const MAX_SEARCH_FILES = 10_000;
/** Largest single file read by a text search (larger files are skipped). */
export const MAX_SEARCH_FILE_BYTES = 10 * 1024 * 1024;

/** True when `filePath` has an extension in `SPEC_SEARCH_EXTENSIONS`. */
export function isSpecSearchFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 && SPEC_SEARCH_EXTENSIONS.has(base.slice(dot).toLowerCase());
}
