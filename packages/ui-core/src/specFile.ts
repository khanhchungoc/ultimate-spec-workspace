/**
 * What the spec board reads from one Markdown file. Everything here depends only on the path and
 * the text, so it can be kept for an unchanged file. The rules that compare files are in `specBoard.ts`.
 */
import { extractAtxHeadings } from './markdown/headings.ts';
import { parseFrontmatterLineMeta, readFrontmatter, splitInlineList, unquoteYamlScalar } from './markdown/frontmatter.ts';
import { parseLocalMarkdownLink, slugifyHeading } from './markdown/linkSlicer.ts';
import { baseName } from './ui/fileManage.ts';
import { MARKDOWN_RE, SPEC_LEVELS, type SpecLevel } from '../../shared/src/specs.ts';

export { MARKDOWN_RE, SPEC_LEVELS };
export type { SpecLevel };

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
export const SUFFIX_RE = /\.(initiative|epic|feature|us|story|user-story)$/i;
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

  /** All normalized frontmatter field names present on this file. */
  keys(): string[] {
    return [...this.values.keys()];
  }
}

export interface ParsedFile {
  path: string;
  text: string;
  fields: Fields;
  body: string;
  /** Filled when first needed. */
  facts?: BodyFacts;
  outline?: Outline;
  tasks?: TaskRefs;
  checklist?: Boxes;
}

/** Parsed files by path, so an unchanged file is not parsed again. */
export type SpecCache = Map<string, ParsedFile>;

/** The lines from `---` to the next `---` or `...`. */
const TOP_BLOCK_RE = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/;

/** Parses the Markdown files. A file in the cache with the same text is reused. */
export function parseSpecs(files: readonly SpecFile[], cache: SpecCache = new Map()): ParsedFile[] {
  return files
    .filter((file) => MARKDOWN_RE.test(file.path))
    .map(({ path, text }) => {
      let parsed = cache.get(path);
      if (parsed?.text !== text) {
        // The fields need only the block at the top, not the whole text.
        const top = TOP_BLOCK_RE.exec(text)?.[0] ?? '';
        cache.set(path, (parsed = { path, text, fields: new Fields(top), body: top ? readFrontmatter(text).body : text.replace(/\r\n/g, '\n') }));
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
export function stripComments(text: string): string {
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
    const heading = short && raw.includes('#') ? extractAtxHeadings(raw)[0] : undefined;
    if (heading) {
      const name = heading.text.replace(/[`*]/g, '').trim();
      const level = levelOfWord(name.replace(/:/g, ''));
      if (level) section = { level, depth: heading.depth };
      else if (section && heading.depth <= section.depth) section = null;
      if (heading.depth === 1) facts.h1 ||= name;
      else top = false;
      wanted = heading.depth === 2 && /^(status|priority):?$/i.test(name) ? (name.replace(':', '').toLowerCase() as 'status' | 'priority') : null;
      if (/^(\w+ )?acceptance criteria\b/i.test(name)) facts.acceptance = true;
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
/** The full words and `us` also count with another separator or none: `US001`, `epic_4`. */
const NAME_ID_RE = /^(?:(init|ep|ft|feat)-|(epic|feature|us|story)[-_ ]?)(\d+(?:\.\d+)*)(?=[-_. ]|$)/i;
/** `Story 1.1: Setup`, `Epic 1 Foundation`. The number is needed, so `Feature flags` is a normal title. */
export const HEADING_ID_RE = /^(initiative|epic|feature|user story|story)[ \t]+(\d+(?:\.\d+)*)(?=[\s:.–—-]|$)/i;
/** A quick test, so that most files are not read line by line. */
const MAY_HAVE_HEADING_ID_RE = /^ {0,3}#[ \t]+[*`]*(?:(?:initiative|epic|feature|user story|story)[ \t]+|(?:epic|feature|us|story)[-_]?)\d/im;

/** `US-01-login` is a story with the number 01. */
export function nameId(path: string): IdClue | null {
  return idClue(stemOf(path));
}

function idClue(name: string): IdClue | null {
  const match = NAME_ID_RE.exec(name);
  return match ? { level: PREFIX_LEVELS[(match[1] ?? match[2]).toLowerCase()], number: match[3] } : null;
}

export function headingId(file: ParsedFile): IdClue | null {
  if (!MAY_HAVE_HEADING_ID_RE.test(file.body)) return null;
  const { h1 } = factsOf(file);
  const match = HEADING_ID_RE.exec(h1);
  // `# US-001: Setup` has a colon after the ID, so only the ID is read as a name.
  return match ? { level: LEVEL_BY_WORD[words(match[1])], number: match[2] } : idClue(h1.split(/[\s:]/, 1)[0]);
}

// Items inside one file: headings and table rows.

export const WORK_KINDS: ReadonlySet<string> = new Set(['bug', 'defect', 'spike', 'task', 'chore', 'enabler']);

export interface HeadingItem {
  level: SpecLevel;
  id: string;
  title: string;
  status: string;
  priority: string;
  kind: string | null;
  /** The anchor that the viewer uses. For a table row, the heading above it. */
  slug: string;
  /** A table row has its ID here, so that its key is unique. */
  row: string;
  /** Index of the heading item above with a higher level. */
  parent: number | null;
  /** `Requirement N` counts only in some folders. */
  requirement: boolean;
  /** Something below the heading also shows a work item. */
  clue: boolean;
  /** The `Epic:` label below the heading. */
  epic: string;
  checked: number;
  boxes: number;
}

export interface Outline {
  items: HeadingItem[];
  /** The only `#` heading names a story, so the file is that story. */
  storyFile: boolean;
}

/** A quick test, so that most files are not read line by line. */
const MAY_HAVE_ITEMS_RE = /^ {0,3}#{1,6}[ \t]+[^\n]{0,12}?(?:epic|feature|story|requirement|US[-\d])|^ {0,3}#{1,6}[ \t]+[^\n]{0,12}?user stories/im;
const LEVEL_HEADING_RE = /^(epic|feature|user story|story)[ \t]+((?:[a-z]{1,8}-){0,3}\d+(?:\.\d+)*)(?![\w])(.*)$/i;
const US_HEADING_RE = /^(US(?:-[A-Z]{1,8}){0,2}-\d+(?:\.\d+)*|US\d+(?:\.\d+)*)[ \t]*(?::|–|—| - )[ \t]*(.+)$/;
const REQUIREMENT_RE = /^requirement[ \t]+(\d+(?:\.\d+)*)(?![\w.])(.*)$/i;
/** Without `:` or a dash, these words start a text about an item, not its title. */
const ABOUT_RE = /^(tasks?|context|notes|details|summary|overview|implementation|acceptance|progress|review|retrospective|status|is|and|or|to|of)\b/i;
const SEPARATOR_RE = /^[ \t]*(?:[:–—]|-(?=\s)|\.(?=\s))[ \t]*/;
const ACCEPTANCE_RE = /^[#>*_\s]{0,10}acceptance (criteria|scenarios)\b/i;
const KIND_RE = /^(?:[-*+] +)?(?:\*\*)?type(?:\*\*)? ?:(?:\*\*)? *([a-z]+)\b/i;
const PRIORITY_IN_TITLE_RE = /[([]\s*priority\s*:\s*([^)\]]{1,20})[)\]]/i;
const ROW_ID_RE = /^(?=.{0,30}\d)[a-z0-9][\w.-]{0,30}$/i;

/** The level, ID and title that a heading names, or null for a normal heading. */
function headingItem(text: string): Pick<HeadingItem, 'level' | 'id' | 'title' | 'priority' | 'requirement'> | null {
  let name = text.replace(/\*\*|__|~~|`/g, '').replace(/^[\p{Extended_Pictographic}\uFE0F\s*]+/u, '');
  // A heading that is a link only points to an item in another file.
  if (/^\[[^\]]*\]\([^)]*\)\s*$/.test(name) || /\]\([^)]*\.(md|markdown)(#[^)]*)?\)/i.test(name)) return null;
  const priority = PRIORITY_IN_TITLE_RE.exec(name)?.[1].trim() ?? '';
  name = name.replace(PRIORITY_IN_TITLE_RE, '').replace(/[\p{Extended_Pictographic}\uFE0F]\s*(MVP)?\s*$/u, '').trim();
  let level: SpecLevel = 'story';
  let id = '';
  let title = '';
  let requirement = false;
  const us = US_HEADING_RE.exec(name);
  const named = us ? null : LEVEL_HEADING_RE.exec(name);
  const required = us || named ? null : REQUIREMENT_RE.exec(name);
  if (us) [, id, title] = us;
  else if (named) {
    const word = named[1].toLowerCase();
    level = LEVEL_BY_WORD[word];
    id = word === 'user story' && /^\d/.test(named[2]) ? `US${named[2]}` : named[2];
    const separator = SEPARATOR_RE.exec(named[3]);
    title = named[3].slice(separator?.[0].length ?? 0).trim();
    if (!separator && (!/^\s+\p{Lu}/u.test(named[3]) || ABOUT_RE.test(title))) return null;
  } else if (required) {
    // Kiro writes `### Requirement 1` with no title.
    id = required[1];
    title = required[2].replace(SEPARATOR_RE, '').trim() || name;
    requirement = true;
  } else return null;
  title = title.trim();
  if (!realValue(title) || /\{\{|^\[[^\]]*\]/.test(title)) return null;
  return { level, id, title, priority: realValue(priority) ? priority : '', requirement };
}

interface Open {
  index: number;
  depth: number;
  rank: number;
}

const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const isRule = (line: string): boolean => /^\s*\|?[ :|-]+\|?\s*$/.test(line) && line.includes('-');
const plainCell = (cell: string): string => cell.replace(/\*\*|__|`/g, '').trim();

/** The lines of the body outside code blocks, with the heading of each line. */
function* bodyLines(body: string): Generator<{ raw: string; next: string; heading?: { depth: number; text: string } }> {
  let fence = '';
  const lines = stripComments(body).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = '';
    } else if (!fence && raw.length <= MAX_LINE) {
      yield { raw, next: lines[i + 1] ?? '', heading: raw.includes('#') ? extractAtxHeadings(raw)[0] : undefined };
    }
  }
}

/** BMAD names each epic in an `Epic List`, and again above its stories. The list entry is not a second epic. */
function withoutOverview(items: HeadingItem[], listed: ReadonlySet<HeadingItem>): HeadingItem[] {
  const twice = new Set([...listed].filter((one) => items.some((other) => !listed.has(other) && other.level === one.level && other.id === one.id)));
  if (twice.size === 0) return items;
  const kept = items.filter((item) => !twice.has(item));
  return kept.map((item) => {
    let parent = item.parent;
    while (parent !== null && twice.has(items[parent])) parent = items[parent].parent;
    return { ...item, parent: parent === null ? null : kept.indexOf(items[parent]) };
  });
}

function readOutline(body: string): Outline {
  const items: HeadingItem[] = [];
  if (!MAY_HAVE_ITEMS_RE.test(body)) return { items, storyFile: false };
  /** Item headings whose section includes the current line. */
  const open: Open[] = [];
  /** The item of the latest heading, until the next heading. */
  let direct: HeadingItem | null = null;
  let directLabels: BodyFacts['labels'] = {};
  let slug = '';
  let userStories = 0;
  let table: { id: number; title: number; status: number; priority: number } | null = null;
  let previous = '';
  let headings = 0;
  let titles = 0;
  let firstIsStory = false;
  /** The depth of an `Epic List` heading, and the epics below it. */
  let overview = 0;
  const listed = new Set<HeadingItem>();
  const closeDirect = (): void => {
    if (!direct) return;
    direct.status = directLabels.status ?? '';
    direct.priority = directLabels.priority ?? direct.priority;
    direct.epic = directLabels.epic ?? '';
    if (direct.status || directLabels.priority) direct.clue = true;
    direct = null;
  };
  for (const { raw, next, heading } of bodyLines(body)) {
    const line = raw.trim();
    if (heading) {
      closeDirect();
      table = null;
      const { depth } = heading;
      const found = headingItem(heading.text);
      slug = slugifyHeading(heading.text);
      if (depth === 1) titles++;
      if (headings++ === 0) firstIsStory = depth === 1 && found?.level === 'story';
      const rank = found ? SPEC_LEVELS.indexOf(found.level) : null;
      // A heading ends the sections at its depth, except an item of a lower level: `## Story` after `## Epic`.
      while (open.length > 0) {
        const top = open[open.length - 1];
        if (!(top.depth > depth || (top.depth === depth && (rank === null || rank <= top.rank)) || (rank !== null && rank <= top.rank))) break;
        open.pop();
      }
      if (userStories && depth <= userStories) userStories = 0;
      if (overview && depth <= overview) overview = 0;
      if (/^epic list$/i.test(heading.text.replace(/[`*_]/g, '').trim())) overview = depth;
      if (/^user stories\b/i.test(heading.text.replace(/[`*_]/g, '').trim())) userStories = depth;
      if (ACCEPTANCE_RE.test(heading.text)) for (const { index } of open) items[index].clue = true;
      if (!found) continue;
      const parent = open.length > 0 ? open[open.length - 1].index : null;
      direct = {
        ...found, status: '', kind: null, slug, row: '', parent, clue: found.priority !== '', epic: '', checked: 0, boxes: 0,
      };
      directLabels = {};
      if (overview && direct.level === 'epic') listed.add(direct);
      open.push({ index: items.push(direct) - 1, depth, rank: rank! });
      continue;
    }
    if (!line) continue;
    if (line.startsWith('|')) {
      if (userStories) {
        if (isRule(next)) {
          const names = cellsOf(line).map((cell) => plainCell(cell).toLowerCase());
          const column = (re: RegExp): number => names.findIndex((name) => re.test(name));
          const id = column(/^(id|story id|us id|story #|#|key)$/);
          const title = column(/^(title|story|user story|name|summary|description)$/);
          table = id >= 0 && title >= 0 ? { id, title, status: column(/^status$/), priority: column(/^priority$/) } : null;
        } else if (table && !isRule(line)) {
          const cells = cellsOf(line);
          const at = (column: number): string => (column < 0 ? '' : plainCell(cells[column] ?? ''));
          const id = at(table.id);
          const title = at(table.title);
          // A row with a link to a file points to a story in that file.
          if (ROW_ID_RE.test(id) && realValue(title) && !/\.(md|markdown)\b/i.test(line)) {
            const parent = open.length > 0 ? open[open.length - 1].index : null;
            const value = (column: number): string => (realValue(at(column)) ? at(column) : '');
            items.push({
              level: 'story', id, title, status: value(table.status), priority: value(table.priority), kind: null, slug,
              row: id, parent, requirement: false, clue: table.status >= 0 || table.priority >= 0, epic: '', checked: 0, boxes: 0,
            });
          }
        }
      }
    } else table = null;
    if (open.length === 0) continue;
    if (ACCEPTANCE_RE.test(line)) for (const { index } of open) items[index].clue = true;
    if (/want/i.test(line) && AS_A_RE.test(`${previous} ${line}`.replace(/[*_]/g, ''))) {
      for (const { index } of open) items[index].clue = true;
    }
    previous = line;
    const box = raw.includes('[') ? BOX_RE.exec(raw) : null;
    if (box) {
      for (const { index } of open) {
        items[index].boxes++;
        if (box[1] !== ' ') items[index].checked++;
      }
    }
    if (direct && !/^( {4}|\t)/.test(raw) && line.includes(':')) {
      readLabels(line, next, directLabels);
      const kind = KIND_RE.exec(line)?.[1].toLowerCase();
      if (kind && WORK_KINDS.has(kind) && direct.level === 'story') direct.kind = kind;
    } else if (direct && line.startsWith('|')) readLabels(line, next, directLabels);
  }
  closeDirect();
  return { items: withoutOverview(items, listed), storyFile: firstIsStory && titles === 1 };
}

export const outlineOf = (file: ParsedFile): Outline => (file.outline ??= readOutline(file.body));

export interface Boxes {
  checked: number;
  boxes: number;
}

export interface TaskRefs {
  /** Checkboxes by story number (`[US1]`, Spec Kit) and by requirement number (`_Requirements: 1.2_`, Kiro). */
  story: Map<number, Boxes>;
  requirement: Map<number, Boxes>;
}

const TASK_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX~-])\]/;
/** Kiro marks an optional task `[ ]*`. An open one is not work that is left. */
const OPTIONAL_OPEN_RE = /\[ \]\*\s/;

function readTasks(body: string): TaskRefs {
  const refs: TaskRefs = { story: new Map(), requirement: new Map() };
  let box: { state: string; story: Set<number>; requirement: Set<number> } | null = null;
  const end = (): void => {
    if (!box) return;
    for (const kind of ['story', 'requirement'] as const) {
      for (const number of box[kind]) {
        const found = refs[kind].get(number) ?? { checked: 0, boxes: 0 };
        found.boxes++;
        if (box.state === 'x' || box.state === 'X') found.checked++;
        // Started tasks make the story "some done".
        else if (box.state !== ' ') found.checked += 0.5;
        refs[kind].set(number, found);
      }
    }
    box = null;
  };
  for (const { raw, heading } of bodyLines(body)) {
    const task = TASK_RE.exec(raw);
    if (task || heading) end();
    if (task && !OPTIONAL_OPEN_RE.test(raw)) box = { state: task[1], story: new Set(), requirement: new Set() };
    if (!box) continue;
    if (raw.includes('[US')) for (const match of raw.matchAll(/\[US(\d+)\]/g)) box.story.add(Number(match[1]));
    const list = /requirements?\s*:(.*)/i.exec(raw)?.[1];
    if (list) for (const match of list.matchAll(/(?<![\w.])(\d+)(?:\.\d+)*/g)) box.requirement.add(Number(match[1]));
  }
  end();
  return refs;
}

export const tasksOf = (file: ParsedFile): TaskRefs => (file.tasks ??= readTasks(file.body));

/** All checkboxes of a task file. A started one, `[~]` or `[-]`, counts as half. */
function readChecklist(body: string): Boxes {
  const count = { checked: 0, boxes: 0 };
  for (const { raw } of bodyLines(body)) {
    const state = TASK_RE.exec(raw)?.[1];
    if (state === undefined || OPTIONAL_OPEN_RE.test(raw)) continue;
    count.boxes++;
    if (state !== ' ') count.checked += state === 'x' || state === 'X' ? 1 : 0.5;
  }
  return count;
}

export const checklistOf = (file: ParsedFile): Boxes => (file.checklist ??= readChecklist(file.body));

/** AI-DLC: the rows of a table as cells, with the slug of the heading above. */
export function tableRows(body: string): { slug: string; cells: string[] }[] {
  const rows: { slug: string; cells: string[] }[] = [];
  let slug = '';
  for (const { raw, next, heading } of bodyLines(body)) {
    if (heading) slug = slugifyHeading(heading.text);
    else if (raw.trim().startsWith('|') && !isRule(raw) && !isRule(next)) rows.push({ slug, cells: cellsOf(raw).map(plainCell) });
  }
  return rows;
}

/** The text below each heading, by its anchor. The first heading of equal anchors wins, as in the viewer. */
export function headingSections(markdown: string): Map<string, string> {
  const lines = markdown.split(/\r?\n/);
  const sections = new Map<string, string>();
  const open: { slug: string; depth: number; from: number }[] = [];
  const close = (depth: number, to: number): void => {
    while (open.length > 0 && open[open.length - 1].depth >= depth) {
      const { slug, from } = open.pop()!;
      sections.set(slug, lines.slice(from, to).join('\n'));
    }
  };
  let fence = '';
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i])?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = '';
    }
    if (fence || mark || !lines[i].includes('#')) continue;
    const heading = extractAtxHeadings(lines[i])[0];
    if (!heading) continue;
    close(heading.depth, i);
    const slug = slugifyHeading(heading.text);
    if (seen.has(slug)) continue;
    seen.add(slug);
    open.push({ slug, depth: heading.depth, from: i });
  }
  close(1, lines.length);
  return sections;
}
