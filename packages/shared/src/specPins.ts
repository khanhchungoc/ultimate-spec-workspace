/**
 * The pinned specs in `.spec-explorer.yaml`: a top-level `pinned:` list of item keys.
 * A change touches only that section, so every other line of the file stays as it is.
 */
import { parseInlineStringList, unquoteYaml, yamlScalar } from './specConfigYaml.ts';

const COMMENT = '# Specs pinned to the top of the Board, the List and Home.';
const HEADER = [
  '# Ultimate Spec Explorer — Workspace Spec Configuration',
  '# Commit this file to your repository so teammates see the same pinned specs.',
];
const KEY = /^\uFEFF?pinned[ \t]*:(.*)$/;
const ITEM = /^[ \t]*-(?:[ \t]+(.*))?$/;

/** The workspace folder that holds the item: '' without prefixes, null if none of `folders` holds it. */
export const pinOwner = (key: string, folders: readonly string[]): string | null =>
  folders.length ? folders.find((folder) => key.startsWith(`${folder}/`)) ?? null : '';

/** Without a trailing comment. A `#` inside quotes, or inside a path, is not one. */
function withoutComment(value: string): string {
  const quoted = /^\s*("(?:\\.|[^"\\])*"|'(?:''|[^'])*')/.exec(value);
  if (quoted) return quoted[1];
  return value.replace(/(^|\s)#.*$/, '').trim();
}

const itemOf = (line: string): string => {
  const match = ITEM.exec(line);
  return match ? unquoteYaml(withoutComment(match[1] ?? '')) : '';
};

/** Lines of the file without their endings, and where the list starts and ends. */
function findSection(lines: readonly string[]): { start: number; end: number } | null {
  const start = lines.findIndex((line) => KEY.test(line));
  if (start < 0) return null;
  let end = start;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!ITEM.test(line) && !/^[ \t]/.test(line)) break;
    end = i;
  }
  return { start, end };
}

/** The items written after `pinned:` on its own line, as `[a, b]`. */
function inlineItems(line: string): string[] {
  const value = KEY.exec(line)![1].trim();
  const list = /^\[(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\]"'])*\]/.exec(value);
  return list ? parseInlineStringList(list[0]) : [];
}

export function parsePinnedSpecs(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const section = findSection(lines);
  if (!section) return [];
  const items = [...inlineItems(lines[section.start]), ...lines.slice(section.start + 1, section.end + 1).map(itemOf)];
  return [...new Set(items.filter(Boolean))];
}

/** The text with this list of pins. Without pins, the section is removed. */
export function setPinnedSpecs(text: string, pins: readonly string[]): string {
  const wanted = [...new Set(pins.filter(Boolean))];
  const old = parsePinnedSpecs(text);
  if (old.length === wanted.length && old.every((key) => wanted.includes(key))) return text;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const item = (key: string, indent: string) => `${indent}- ${yamlScalar(key)}`;
  const section = findSection(lines);
  if (!section) {
    const added = [COMMENT, 'pinned:', ...wanted.map((key) => item(key, '  '))];
    if (!text.trim()) return [...HEADER, '', ...added, ''].join(eol);
    return `${text}${text.endsWith('\n') ? '' : eol}${[ '', ...added, ''].join(eol)}`;
  }
  let { start } = section;
  const { end } = section;
  if (wanted.length === 0) {
    if (lines[start - 1] === COMMENT) start--;
    const after = lines[end + 1];
    if (start > 0 && lines[start - 1] === '' && !after) start--;
    lines.splice(start, end + 1 - start);
    return lines.join(eol);
  }
  // Lines of pins that stay are kept as they are, with their comments.
  const body = lines.slice(start + 1, end + 1).filter((line) => !ITEM.test(line) || wanted.includes(itemOf(line)));
  const indent = lines.slice(start + 1, end + 1).find((line) => ITEM.test(line))?.match(/^[ \t]*/)?.[0] ?? '  ';
  const kept = new Set(body.map(itemOf));
  const head = lines[start].replace(/^(\uFEFF?pinned[ \t]*:)[ \t]*\[(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\]"'])*\]/, '$1');
  const fresh = wanted.filter((key) => !kept.has(key)).map((key) => item(key, indent));
  lines.splice(start, end + 1 - start, head, ...body, ...fresh);
  return lines.join(eol);
}
