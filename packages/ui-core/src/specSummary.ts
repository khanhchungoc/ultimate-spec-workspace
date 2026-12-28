/** A short text that says what a parent spec is about. It is always text of the author. Pure, like `specBoard.ts`. */
import { extractAtxHeadings } from './markdown/headings.ts';
import { readFrontmatter } from './markdown/frontmatter.ts';
import { slugifyHeading } from './markdown/linkSlicer.ts';
import { plainText } from './markdown/specVisuals.ts';
import { Fields, realValue, stripComments } from './specFile.ts';

/** The page shows three lines, so more text only costs screen reader time. */
const MAX_LENGTH = 500;
/** "Overview", "1. Epic goal" and the like. */
const PURPOSE_RE = /^(?:[\d.]+\s+)?(?:(?:epic|feature|initiative|executive|product|project|business)\s+)?(?:summary|overview|introduction|description|goals?|objectives?|purpose)$/i;
/** `**Status**: Draft`, `**Goal:** Text` or `Milestone: Text`. */
const LABEL_RE = /^(?:\*\*([^*]+?):?\*\*\s*:?|__([^_]+?):?__\s*:?|([\p{L}\d]+(?:[ /-][\p{L}\d]+){0,2}):(?=\s|$))\s*(.*)$/u;
/** Lists, quotes, tables, images, HTML and link definitions are not normal text. */
const NOT_TEXT_RE = /^(?:[-*+]\s|\d+[.)]\s|>|\||!\[|<|\[[^\]]+\]:\s)/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
/** A whole paragraph in italics is a note of a template. */
const NOTE_RE = /^([*_])(?![*_])[^*_]+\1$/;

/** The start of a bold sentence is not a label: a label ends with a colon. */
function labelOf(line: string): { name: string; value: string } | null {
  const found = LABEL_RE.exec(line);
  if (!found || !/^[^:]*:/.test(line.slice(0, line.length - found[4].length))) return null;
  return { name: (found[1] ?? found[2] ?? found[3]).trim(), value: found[4] };
}

const cut = (text: string): string =>
  text.length <= MAX_LENGTH ? text : `${text.slice(0, MAX_LENGTH).replace(/\s+\S*$/, '')}…`;

function fieldSummary(markdown: string): string {
  const value = new Fields(markdown).text('description', 'summary');
  if (value) return value;
  const { entries } = readFrontmatter(markdown);
  for (const key of ['description', 'summary']) {
    const text = entries.find((entry) => entry.multiline && entry.key.toLowerCase() === key)?.text?.trim();
    if (text && realValue(text)) return text;
  }
  return '';
}

/**
 * The first that exists: a `description` or `summary` field, the first paragraph about the purpose, or the first
 * paragraph before any other item. Returns '' if there is none. `inside` has the anchors of the other items in the
 * text, such as the stories of an epic, because their text is not about this item.
 */
export function specSummary(markdown: string, inside: ReadonlySet<string> = new Set()): string {
  const field = plainText(fieldSummary(markdown)).replace(/\s+/g, ' ');
  if (field) return cut(field);

  let first = '';
  let purpose = '';
  let paragraph: string[] = [];
  let fence = '';
  /** Depth of the heading whose section is skipped or is about the purpose. 0 is none. */
  let skipped = 0;
  let about = 0;
  let itemSeen = false;

  const end = (): void => {
    const lines = paragraph;
    paragraph = [];
    if (lines.length === 0 || skipped || purpose || NOT_TEXT_RE.test(lines[0])) return;
    const label = labelOf(lines[0]);
    const aim = label !== null && PURPOSE_RE.test(label.name);
    if (label && !aim) return;
    const raw = [label ? label.value : lines[0], ...lines.slice(1)].join(' ').trim();
    if (!realValue(raw) || NOTE_RE.test(raw)) return;
    const text = plainText(raw).replace(/\s+/g, ' ');
    if (!realValue(text)) return;
    if (about || aim) purpose = text;
    else if (!itemSeen) first ||= text;
  };

  for (const line of stripComments(readFrontmatter(markdown).body).split('\n')) {
    const mark = FENCE_RE.exec(line)?.[1];
    if (mark || fence) {
      if (!fence) {
        end();
        fence = mark!;
      } else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = '';
      continue;
    }
    const heading = line.includes('#') ? extractAtxHeadings(line)[0] : undefined;
    if (heading) {
      end();
      const { depth, text } = heading;
      if (skipped && depth <= skipped) skipped = 0;
      if (about && depth <= about) about = 0;
      if (!skipped && inside.has(slugifyHeading(text))) {
        skipped = depth;
        itemSeen = true;
      }
      if (!about && PURPOSE_RE.test(plainText(text).replace(/\s*\([^)]*\)$/, '').replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''))) about = depth;
    } else if (/^\s*(=+|-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      // The text above a line of `=` or `-` is a heading.
      if (/[=-]/.test(line)) paragraph = [];
      end();
    } else if (!line.trim()) end();
    // Indented text at the start of a paragraph is code or belongs to a list.
    else if (paragraph.length > 0 || !/^(?: {4}|\t)/.test(line)) paragraph.push(line.trim());
    if (purpose) break;
  }
  end();
  return cut(purpose || first);
}

export interface SpecFact {
  /** The written value, if `value` shows something else. */
  hint?: string;
  name: string;
  value: string;
}

/** The fields worth a place above the board, by the first name that has a value. The page already shows ID, status and priority. */
const FACTS: readonly [name: string, ...keys: string[]][] = [
  ['Owner', 'owner', 'assignee', 'assignees'],
  ['Author', 'author', 'createdby'],
  ['Due', 'duedate', 'due', 'targetdate', 'deadline'],
  ['Milestone', 'milestone', 'release', 'sprint', 'iteration'],
  ['Points', 'storypoints', 'points', 'estimate'],
  ['Approval', 'approvalstatus', 'clientapprovalstatus', 'approval'],
  ['Updated', 'updatedat', 'updated', 'updateddate', 'lastupdated', 'modified', 'timestamp'],
  ['Tags', 'tags', 'labels'],
];

/** The metadata of a file that helps to know what it is about. A time shows only its date. */
export function specFacts(markdown: string): SpecFact[] {
  const fields = new Fields(markdown);
  return FACTS.flatMap(([name, ...keys]) => {
    const value = fields.list(...keys).join(', ').replace(/^(\d{4}-\d\d-\d\d)[T ][\d:.]+.*$/, '$1');
    return value ? [{ name, value }] : [];
  });
}
