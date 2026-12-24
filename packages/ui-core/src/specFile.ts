/**
 * What the spec board reads from one Markdown file. Everything here depends only on the path and
 * the text, so it can be kept for an unchanged file. The rules that compare files are in `specBoard.ts`.
 */
import { extractAtxHeadings } from './markdown/headings.ts';
import { parseFrontmatterLineMeta, readFrontmatter, splitInlineList, unquoteYamlScalar } from './markdown/frontmatter.ts';
import { parseLocalMarkdownLink } from './markdown/linkSlicer.ts';
import { baseName } from './ui/fileManage.ts';

/** Highest first. An item's parent is always from an earlier level. */
export const SPEC_LEVELS = ['initiative', 'epic', 'feature', 'story'] as const;
export type SpecLevel = (typeof SPEC_LEVELS)[number];

export interface SpecFile {
  /** Workspace-relative path with forward slashes. */
  path: string;
  text: string;
}

const LEVEL_BY_WORD: Readonly<Record<string, SpecLevel>> = {
  initiative: 'initiative', initiatives: 'initiative',
  epic: 'epic', epics: 'epic',
  feature: 'feature', features: 'feature',
  story: 'story', stories: 'story', 'user story': 'story', 'user stories': 'story',
};
export const MARKDOWN_RE = /\.(md|markdown)$/i;
export const SUFFIX_RE = /\.(initiative|epic|feature|us)$/i;
// The length limit keeps a long line with many `[` fast.
export const LINK_RE = /\[[^\]\n]{0,500}\]\(\s*(?:<([^>\n]+)>|([^)\s]+))[^)\n]*\)/g;

/** `User-Stories`, `user_stories` and `user stories` are the same word. */
export const words = (text: string): string => text.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
/** Names come from the user, so `constructor` must not find a built-in. */
export const own = <T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  map && Object.hasOwn(map, key) ? map[key] : undefined;
export const levelOfWord = (text: string): SpecLevel | undefined => own(LEVEL_BY_WORD, words(text));
export const stemOf = (path: string): string => baseName(path).replace(MARKDOWN_RE, '').replace(SUFFIX_RE, '');

const NO_VALUE_RE = /^(n\/?a|none|tbd|-+|–|—)$/i;
/** `[name]`, `{{name}}`, `{name}`, `<name>` or a list of choices comes from a template. */
const PLACEHOLDER_RE = /^\[[^\]]*\]$|^\{.*\}$|\{\{|^<[^>]*>$|\||\s\/\s.*\s\/\s/;
export const realValue = (value: string): boolean => value !== '' && !NO_VALUE_RE.test(value) && !PLACEHOLDER_RE.test(value);

/** `epic_id`, `epicId` and `epic-id` are one field. */
const fieldKey = (key: string): string => key.toLowerCase().replace(/[\s_-]+/g, '');

/** Fields of a file. A field under `metadata` counts when the same field is not at the top. */
export class Fields {
  private readonly values = new Map<string, string[]>();

  constructor(markdown: string) {
    const nested = this.add(markdown);
    if (nested) this.add(`---\n${nested}\n---`);
  }

  /** Returns the text of the `metadata` block, if there is one. */
  private add(markdown: string): string {
    // The raw value has no trailing `# comment`, and its quotes show which `#` belongs to the text.
    const raw = new Map(parseFrontmatterLineMeta(markdown).map((meta) => [meta.key, meta.rawValue]));
    let nested = '';
    for (const entry of readFrontmatter(markdown).entries) {
      const key = fieldKey(entry.key);
      if (entry.multiline) {
        if (key === 'metadata') nested = entry.text ?? '';
        continue;
      }
      if (this.values.has(key)) continue;
      const value = raw.get(entry.key) ?? '';
      const items = value.startsWith('[') && value.endsWith(']') ? splitInlineList(value.slice(1, -1)) : entry.items;
      // A status or priority written as `[...]` is a template placeholder.
      if (items && (key === 'status' || key === 'priority') && value.startsWith('[')) continue;
      const found = (items ?? [unquoteYamlScalar(value)]).filter((one) => realValue(one.trim()));
      if (found.length > 0) this.values.set(key, found);
    }
    return nested;
  }

  /** The first of these fields that has a value. Give the names without `-` or `_`. */
  text(...keys: string[]): string {
    for (const key of keys) {
      const value = this.values.get(key)?.[0];
      if (value) return value;
    }
    return '';
  }

  list(...keys: string[]): string[] {
    for (const key of keys) {
      const found = this.values.get(key) ?? [];
      const list = (found.length === 1 ? splitInlineList(found[0]) : found).map((value) => value.trim()).filter(Boolean);
      if (list.length > 0) return list;
    }
    return [];
  }
}

export interface ParsedFile {
  path: string;
  text: string;
  fields: Fields;
  body: string;
  /** Filled when first needed. */
  facts?: BodyFacts;
}

/** Parsed files by path, so an unchanged file is not parsed again. */
export type SpecCache = Map<string, ParsedFile>;

/** Parses the Markdown files. A file in the cache with the same text is reused. */
export function parseSpecs(files: readonly SpecFile[], cache: SpecCache = new Map()): ParsedFile[] {
  return files
    .filter((file) => MARKDOWN_RE.test(file.path))
    .map(({ path, text }) => {
      let parsed = cache.get(path);
      if (parsed?.text !== text) {
        cache.set(path, (parsed = { path, text, fields: new Fields(text), body: readFrontmatter(text).body }));
      }
      return parsed;
    });
}

export interface BodyLink {
  target: string;
  /** Levels named next to the word "Parent" on the same line. */
  parentLabels: SpecLevel[];
  /** Level named by the heading above the link, such as "User Stories". */
  section: SpecLevel | null;
}

export const LABELS = ['status', 'priority', 'epic', 'feature', 'initiative', 'parent'] as const;
export type Label = (typeof LABELS)[number];

export interface BodyFacts {
  links: BodyLink[];
  /** The first `#` heading, without `*` and backticks. */
  h1: string;
  /** `Status: Done` and the like, written as normal text near the top. */
  labels: Partial<Record<Label, string>>;
  acceptance: boolean;
  asAStory: boolean;
  checked: number;
  boxes: number;
}

/** Longer lines are not labels, headings or story sentences. This also keeps the patterns fast. */
const MAX_LINE = 500;
const MAX_VALUE = 200;
const LABEL_RE = /^(?:\*\*|__)?(status|priority|epic|feature|initiative|parent)(?:\*\*|__)? ?:(?:\*\*|__)?(.*)$/i;
const BOX_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s|$)/;
const AS_A_RE = /\bas an?\b[^.!?]{1,200}?\bI want\b/i;

/** Removes HTML comments. A comment without an end stays. */
function stripComments(text: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const start = text.indexOf('<!--', from);
    const end = start === -1 ? -1 : text.indexOf('-->', start + 4);
    if (end === -1) return out + text.slice(from);
    out += text.slice(from, start);
    from = end + 3;
  }
}

/** The value after a label, without Markdown around it. Empty when it is not a value. */
function cleanValue(raw: string): string {
  let value = raw.trim().replace(/<br ?\/?>$/i, '').replace(/\\$/, '').trim();
  for (const mark of ['**', '__', '`']) {
    if (value.startsWith(mark)) value = value.slice(mark.length).trimStart();
    if (value.endsWith(mark)) value = value.slice(0, -mark.length).trimEnd();
  }
  return value.length <= MAX_VALUE && realValue(value) ? value : '';
}

/** The labels on one line: a table row, or parts with `|` between them. */
function readLabels(line: string, next: string, labels: BodyFacts['labels']): void {
  const put = (name: string, value: string): void => {
    const label = name.toLowerCase() as Label;
    const clean = cleanValue(value);
    if (clean) labels[label] ??= clean;
  };
  if (line.startsWith('|')) {
    const cells = line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    const name = cells[0].replace(/\*\*|__|:/g, '').trim();
    // A row above `|---|` names the columns.
    const header = /^\|?[ :|-]+\|?$/.test(next.trim()) && next.includes('-');
    if (cells.length === 2 && !header && (LABELS as readonly string[]).includes(name.toLowerCase())) put(name, cells[1]);
    return;
  }
  const parts = line.replace(/^[-*+] +/, '').split('|').map((part) => part.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const match = LABEL_RE.exec(parts[i]);
    // A part without its own label after this one makes a list of choices.
    if (match && (i + 1 === parts.length || parts[i + 1].includes(':'))) put(match[1], match[2]);
  }
}

function readBody(file: ParsedFile): BodyFacts {
  const facts: BodyFacts = { links: [], h1: '', labels: {}, acceptance: false, asAStory: false, checked: 0, boxes: 0 };
  let fence = '';
  let section: { level: SpecLevel; depth: number } | null = null;
  /** True until the first `##` heading. */
  let top = true;
  /** Set below a `## Status` or `## Priority` heading, until the first line of text. */
  let wanted: 'status' | 'priority' | null = null;
  const fromHeading: BodyFacts['labels'] = {};
  let previous = '';
  const lines = stripComments(file.body).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = '';
      wanted = null;
      continue;
    }
    if (fence) continue;
    const short = raw.length <= MAX_LINE;
    const heading = short ? extractAtxHeadings(raw)[0] : undefined;
    if (heading) {
      const name = heading.text.replace(/[`*]/g, '').trim();
      const level = levelOfWord(name.replace(/:/g, ''));
      if (level) section = { level, depth: heading.depth };
      else if (section && heading.depth <= section.depth) section = null;
      if (heading.depth === 1) facts.h1 ||= name;
      else top = false;
      wanted = heading.depth === 2 && /^(status|priority):?$/i.test(name) ? (name.replace(':', '').toLowerCase() as 'status' | 'priority') : null;
      if (/^acceptance criteria\b/i.test(name)) facts.acceptance = true;
    } else if (short) {
      const line = raw.trim();
      if (line && wanted) {
        const value = cleanValue(line.replace(/^[-*+] +/, '').replace(/^(\*\*)?(status|priority)(\*\*)? ?:(\*\*)?/i, ''));
        if (value) fromHeading[wanted] ??= value;
        wanted = null;
      } else if (top && !/^( {4}|\t)/.test(raw)) {
        if (line.includes(':') || line.startsWith('|')) readLabels(line, lines[i + 1] ?? '', facts.labels);
      }
      const box = raw.includes('[') ? BOX_RE.exec(raw) : null;
      if (box) {
        facts.boxes++;
        if (box[1] !== ' ') facts.checked++;
      }
      // "I want" can be on the line after "As a".
      if (!facts.asAStory && /want/i.test(line)) facts.asAStory = AS_A_RE.test(`${previous} ${line}`.replace(/[*_]/g, ''));
      previous = line;
    }

    if (!raw.includes('](')) continue;
    const line = raw.replace(/`[^`]*`/g, '');
    const targets = [...line.matchAll(LINK_RE)].map((match) => parseLocalMarkdownLink(match[1] ?? match[2], file.path));
    if (targets.length === 0) continue;
    // Folder names inside a link target are not labels.
    const label = line.replace(/\]\([^)]*\)/g, ']');
    const parentLabels = /\bparent\b/i.test(label)
      ? SPEC_LEVELS.filter((level) => new RegExp(`\\b${level}\\b`, 'i').test(label))
      : [];
    for (const target of targets) {
      if (target.isMarkdown && !target.isSameFile) {
        facts.links.push({ target: target.targetPath, parentLabels, section: section?.level ?? null });
      }
    }
  }
  facts.labels = { ...fromHeading, ...facts.labels };
  return facts;
}

export const factsOf = (file: ParsedFile): BodyFacts => (file.facts ??= readBody(file));

export interface IdClue {
  level: SpecLevel;
  number: string;
}

const PREFIX_LEVELS: Readonly<Record<string, SpecLevel>> = {
  init: 'initiative', ep: 'epic', epic: 'epic', ft: 'feature', feat: 'feature', feature: 'feature', us: 'story', story: 'story',
};
const NAME_ID_RE = /^(init|ep|epic|ft|feat|feature|us|story)-(\d+(?:\.\d+)*)(?=[-_. ]|$)/i;
/** `Story 1.1: Setup`, `Epic 1 Foundation`. The number is needed, so `Feature flags` is a normal title. */
export const HEADING_ID_RE = /^(initiative|epic|feature|user story|story)[ \t]+(\d+(?:\.\d+)*)(?=[\s:.–—-]|$)/i;
/** A quick test, so that most files are not read line by line. */
const MAY_HAVE_HEADING_ID_RE = /^ {0,3}#[ \t]+[*`]*(?:initiative|epic|feature|user story|story)[ \t]+\d/im;

/** `US-01-login` is a story with the number 01. */
export function nameId(path: string): IdClue | null {
  const match = NAME_ID_RE.exec(stemOf(path));
  return match ? { level: PREFIX_LEVELS[match[1].toLowerCase()], number: match[2] } : null;
}

export function headingId(file: ParsedFile): IdClue | null {
  if (!MAY_HAVE_HEADING_ID_RE.test(file.body)) return null;
  const match = HEADING_ID_RE.exec(factsOf(file).h1);
  return match ? { level: LEVEL_BY_WORD[words(match[1])], number: match[2] } : null;
}
