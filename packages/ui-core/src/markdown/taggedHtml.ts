/**
 * Custom tags that spec tools (for example GSD) wrap around Markdown: `<objective>`, `<task type="auto">`.
 * This module only splits text. It never produces HTML, so the renderer keeps every sanitizing step.
 */

/** Tags the renderer may output as real HTML. */
export const ALLOWED_RENDERABLE_TAGS = [
  'img', 'picture', 'figure', 'figcaption', 'video', 'audio', 'source',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'hr', 'br', 'kbd', 'sub', 'sup', 'mark', 'del', 'ins', 'a',
  'strong', 'em', 'b', 'i', 'u', 's', 'details', 'summary',
];

/** Tags that are removed together with everything inside them. */
export const FORBIDDEN_CONTAINER_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'textarea',
  'title', 'noembed', 'xmp', 'noscript', 'template',
];

/** Other standard HTML tags. A block that starts with one of these is page layout and stays hidden. */
const LAYOUT_TAGS = [
  'abbr', 'address', 'applet', 'area', 'article', 'aside', 'base', 'basefont', 'bdi', 'bdo', 'big', 'body', 'button',
  'canvas', 'caption', 'center', 'cite', 'col', 'colgroup', 'datalist', 'dfn', 'dialog', 'dir', 'div', 'fieldset',
  'font', 'footer', 'form', 'frame', 'frameset', 'head', 'header', 'hgroup', 'html', 'input', 'label', 'legend',
  'link', 'main', 'map', 'marquee', 'menu', 'meta', 'nav', 'nobr', 'noframes', 'optgroup', 'option', 'param',
  'plaintext', 'q', 'samp', 'section', 'select', 'slot', 'small', 'span', 'strike', 'tfoot', 'time', 'track', 'tt',
  'var', 'wbr',
];

const ALLOWED_SET = new Set(ALLOWED_RENDERABLE_TAGS);
const STANDARD_SET = new Set([...ALLOWED_RENDERABLE_TAGS, ...FORBIDDEN_CONTAINER_TAGS, ...LAYOUT_TAGS]);

const TAG = String.raw`<(\/?)([A-Za-z][\w.:-]*)((?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?)>`;
const TAG_AT = new RegExp(TAG.replace(/>$/, String.raw`\/?>`), 'y');
const LEADING_TAG_RE = /^\s*<\/?([A-Za-z][\w.:-]*)(?=[\s/>])/;
const TAG_ONLY_LINE_RE = new RegExp(`^ {0,3}${TAG}[ \\t]*$`);
const COMMENT_AT = /<!--[\s\S]*?(?:-->|$)/y;
const FORBIDDEN_AT = new RegExp(
  `<(${FORBIDDEN_CONTAINER_TAGS.join('|')})(?=[\\s/>]|$)[\\s\\S]*?(?:<\\/\\1\\s*>|$)`,
  'iy'
);
const CODE_SPAN_AT = /(`+)(?!`)[^\n]*?[^`\n]\1(?!`)|`+/y;
/** A code fence up to its closing line, or to the end of the block when it is not closed there. */
const FENCE_AT = /[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n[ \t]*\1[`~]*[ \t]*(?=\n|$)|$)|$)/y;

/** Deeper tags are shown side by side, so a broken file cannot overflow the call stack. */
const MAX_DEPTH = 50;

export interface TaggedText {
  kind: 'text';
  text: string;
  /** 0-based line of the text start, relative to the block. */
  line: number;
}

export interface TaggedElement {
  kind: 'tag';
  /** Tag name with its attributes, as written: `task type="auto"`. */
  label: string;
  children: TaggedNode[];
}

export type TaggedNode = TaggedText | TaggedElement;

function isCustomTag(name: string | undefined): boolean {
  return Boolean(name) && !STANDARD_SET.has(name!.toLowerCase());
}

/**
 * Splits a raw-HTML block into labelled elements and text. Comments and forbidden tags are removed.
 * A tag counts only at the edge of a line, so `Promise<string>` or "see <file>" inside a sentence stays text.
 */
export function parseTaggedHtml(raw: string): TaggedNode[] {
  const root: TaggedNode[] = [];
  const stack: Array<{ name: string; element: TaggedElement }> = [];
  let pos = 0;
  let line = 0;
  let atEdge = true;

  const matchAt = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = pos;
    return re.exec(raw);
  };
  const siblings = () => stack[stack.length - 1]?.element.children ?? root;
  const addText = (text: string, source = text) => {
    const list = siblings();
    const last = list[list.length - 1];
    if (last?.kind === 'text') last.text += text;
    else if (text) list.push({ kind: 'text', text, line });
    skip(source);
  };
  const skip = (source: string) => {
    line += source.split('\n').length - 1;
    pos += source.length;
  };

  while (pos < raw.length) {
    const ch = raw[pos];
    if (pos === 0 || raw[pos - 1] === '\n') {
      atEdge = true;
      const fence = matchAt(FENCE_AT);
      if (fence) {
        addText(fence[0]);
        continue;
      }
    }
    if (ch === '`') {
      addText(matchAt(CODE_SPAN_AT)![0]);
      atEdge = false;
      continue;
    }
    if (ch === '<') {
      const removed = matchAt(COMMENT_AT) ?? matchAt(FORBIDDEN_AT);
      if (removed) {
        // Line breaks stay, so the text after it keeps its line number.
        addText(removed[0].replace(/[^\n]+/g, ''), removed[0]);
        continue;
      }
      const tag = matchAt(TAG_AT);
      const name = tag?.[2].toLowerCase() ?? '';
      if (tag && !ALLOWED_SET.has(name)) {
        if (tag[1]) {
          const openIdx = stack.map((entry) => entry.name).lastIndexOf(name);
          if (openIdx >= 0 || atEdge) {
            if (openIdx >= 0) stack.length = openIdx;
            skip(tag[0]);
            atEdge = true;
            continue;
          }
        } else if (atEdge) {
          const element: TaggedElement = {
            kind: 'tag',
            label: tag[0].slice(1).replace(/\s*\/?>$/, '').replace(/\s+/g, ' '),
            children: [],
          };
          siblings().push(element);
          skip(tag[0]);
          if (!tag[0].endsWith('/>') && stack.length < MAX_DEPTH) stack.push({ name, element });
          continue;
        }
      }
    }
    if (ch.trim()) atEdge = false;
    addText(ch);
  }
  return root;
}

/** True when a raw-HTML block starts with a custom tag and has a label or text to show. */
export function isTaggedHtmlBlock(raw: string): boolean {
  if (!isCustomTag(LEADING_TAG_RE.exec(raw)?.[1])) return false;
  return parseTaggedHtml(raw).some((node) => node.kind === 'tag' || node.text.trim() !== '');
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;

/** True when a paragraph is one custom element, such as `<name>Task 1</name>` on a line of its own. */
export function isTaggedParagraph(raw: string): boolean {
  const name = /^\s*<([A-Za-z][\w.:-]*)(?:\s[^<>]*)?>[\s\S]*<\/\1\s*>\s*$/.exec(raw)?.[1];
  return isCustomTag(name);
}

/**
 * Prepares the text for the Markdown parser where its raw-HTML rules do not fit custom tags. The number of
 * lines never changes, and blocks take their text from the original file.
 * - A name with an underscore (`<success_criteria>`) is not a tag for Markdown: a letter replaces it.
 * - A closing tag right after a paragraph or list would join its text: the line is blanked.
 * - A code fence with a blank line inside would be cut in two, and its closing line would open a new fence
 *   that swallows the rest of the file: the tag line before it is blanked. `labelLines` holds the 1-based
 *   lines of the opening tags that were blanked this way.
 */
export function prepareTagsForParsing(source: string): { source: string; labelLines: number[] } {
  const labelLines: number[] = [];
  if (!source.includes('<')) return { source, labelLines };
  const lines = source.split('\n');
  let canStart = true;
  let inTagBlock = false;
  let lastTagLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE_OPEN_RE.exec(line)?.[1];
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`);
      let end = i + 1;
      while (end < lines.length && !close.test(lines[end])) end++;
      const isCut = inTagBlock && lines.slice(i + 1, end).some((l) => l.trim() === '');
      if (isCut && end < lines.length) {
        if (!lines[lastTagLine].trim().startsWith('</')) labelLines.push(lastTagLine + 1);
        lines[lastTagLine] = '';
      }
      // A fence that fits inside the tag block stays part of it.
      if (!inTagBlock || isCut) {
        inTagBlock = false;
        canStart = true;
      }
      i = end;
      continue;
    }
    if (line.trim() === '') {
      inTagBlock = false;
      canStart = true;
      continue;
    }
    const tag = line.includes('<') ? TAG_ONLY_LINE_RE.exec(line) : null;
    if (tag && isCustomTag(tag[2])) {
      if (canStart) inTagBlock = true;
      if (inTagBlock) {
        lastTagLine = i;
        lines[i] = line.replace(tag[2], tag[2].replace(/[^A-Za-z0-9-]/g, 'x'));
      } else if (tag[1]) {
        lines[i] = '';
        canStart = true;
        continue;
      }
    }
    // A tag cannot start a raw-HTML block in the middle of a paragraph.
    canStart = /^ {0,3}#{1,6}\s|-->\s*$/.test(line);
  }
  return { source: lines.join('\n'), labelLines };
}
