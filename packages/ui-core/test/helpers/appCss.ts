import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/', import.meta.url);

/** The CSS of `styles/app/`, in the order in which `index.ts` loads it. */
export function readAppCss(): string {
  const index = readFileSync(new URL('index.ts', SRC), 'utf8');
  const files = [...index.matchAll(/import '\.\/(styles\/app\/[a-z-]+\.css)'/g)].map((m) => m[1]);
  return files.map((file) => readFileSync(new URL(file, SRC), 'utf8')).join('\n');
}
