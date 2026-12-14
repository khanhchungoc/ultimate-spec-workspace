import type { SpecBlock } from './parser.ts';
import { createBlankTableMarkdown } from './richSerializer.ts';
import { createCommentId, serializeCommentMarkdown, type CommentTarget } from './comments.ts';

export type InsertSyntaxKind =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'table'
  | 'code'
  | 'mermaid'
  | 'blockquote'
  | 'alertNote'
  | 'alertTip'
  | 'alertImportant'
  | 'alertWarning'
  | 'alertCaution'
  | 'divider'
  | 'accordion';

export type ConvertSyntaxKind =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'alertNote'
  | 'alertTip'
  | 'alertImportant'
  | 'alertWarning'
  | 'alertCaution'
  | 'code'
  | 'mermaid';

/**
 * Returns default Markdown snippet for inserting a new block of the given syntax.
 */
export function buildSyntaxSnippet(kind: InsertSyntaxKind): string {
  switch (kind) {
    case 'paragraph':
      return 'New paragraph';
    case 'heading1':
      return '# Heading 1';
    case 'heading2':
      return '## Heading 2';
    case 'heading3':
      return '### Heading 3';
    case 'heading4':
      return '#### Heading 4';
    case 'heading5':
      return '##### Heading 5';
    case 'heading6':
      return '###### Heading 6';
    case 'bulletList':
      return '- List item';
    case 'orderedList':
      return '1. List item';
    case 'taskList':
      return '- [ ] Task item';
    case 'table':
      return createBlankTableMarkdown(3, 2);
    case 'code':
      return '```\ncode\n```';
    case 'mermaid':
      return '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```';
    case 'blockquote':
      return '> Quote';
    case 'alertNote':
      return '> [!NOTE]\n> Note';
    case 'alertTip':
      return '> [!TIP]\n> Tip';
    case 'alertImportant':
      return '> [!IMPORTANT]\n> Important';
    case 'alertWarning':
      return '> [!WARNING]\n> Warning';
    case 'alertCaution':
      return '> [!CAUTION]\n> Caution';
    case 'divider':
      return '---';
    case 'accordion':
      return '<details>\n<summary>Details</summary>\n\nContent\n\n</details>';
  }
}

/**
 * Sanitizes and formats a tamper-resistant spec comment HTML block.
 */
export function buildCommentMarkdown(commentText: string, target?: CommentTarget): string {
  return serializeCommentMarkdown({
    ...(target ? { id: createCommentId() } : {}),
    status: 'open',
    text: commentText,
    replies: [],
    ...(target ? { target } : {}),
  });
}

function stripBlockPrefixLines(block: SpecBlock): string[] {
  const rawLines = block.raw.replace(/\r\n/g, '\n').split('\n');
  if (block.type === 'heading') {
    return rawLines.map((line) => line.replace(/^#{1,6}\s+/, ''));
  }
  if (block.type === 'list') {
    return rawLines.map((line) =>
      line
        .replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/, '')
        .trimEnd()
    );
  }
  if (block.type === 'blockquote') {
    const stripped = rawLines.map((line) => line.replace(/^>\s?/, ''));
    if (/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i.test(stripped[0]?.trim() ?? '')) {
      return stripped.slice(1);
    }
    return stripped;
  }
  if (block.type === 'code' || (block.type === 'diagram' && block.diagram?.source === 'fence')) {
    return (block.value ?? '').replace(/\r\n/g, '\n').split('\n');
  }
  return rawLines;
}

/**
 * Converts a text/list/quote/code block into another Markdown block syntax
 * while preserving its inner content.
 */
export function convertBlockSyntax(block: SpecBlock, target: ConvertSyntaxKind): string {
  const eol = block.raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = stripBlockPrefixLines(block);
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const singleLine = (nonEmpty.join(' ').trim() || 'Text').replace(/\s+/g, ' ');
  const contentLines = nonEmpty.length > 0 ? nonEmpty : ['Text'];

  switch (target) {
    case 'paragraph':
      return contentLines.join(eol);
    case 'heading1':
      return `# ${singleLine}`;
    case 'heading2':
      return `## ${singleLine}`;
    case 'heading3':
      return `### ${singleLine}`;
    case 'heading4':
      return `#### ${singleLine}`;
    case 'heading5':
      return `##### ${singleLine}`;
    case 'heading6':
      return `###### ${singleLine}`;
    case 'bulletList':
      return contentLines.map((l) => `- ${l.trim()}`).join(eol);
    case 'orderedList':
      return contentLines.map((l, idx) => `${idx + 1}. ${l.trim()}`).join(eol);
    case 'taskList':
      return contentLines.map((l) => `- [ ] ${l.trim()}`).join(eol);
    case 'blockquote':
      return contentLines.map((l) => `> ${l}`).join(eol);
    case 'alertNote':
      return [`> [!NOTE]`, ...contentLines.map((l) => `> ${l}`)].join(eol);
    case 'alertTip':
      return [`> [!TIP]`, ...contentLines.map((l) => `> ${l}`)].join(eol);
    case 'alertImportant':
      return [`> [!IMPORTANT]`, ...contentLines.map((l) => `> ${l}`)].join(eol);
    case 'alertWarning':
      return [`> [!WARNING]`, ...contentLines.map((l) => `> ${l}`)].join(eol);
    case 'alertCaution':
      return [`> [!CAUTION]`, ...contentLines.map((l) => `> ${l}`)].join(eol);
    case 'code':
      return ['```', ...contentLines, '```'].join(eol);
    case 'mermaid':
      return ['```mermaid', ...contentLines, '```'].join(eol);
  }
}

const ALERT_FIRST_LINE_RE = /^(\s*>\s*)(?:\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]|(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)(?=\s*<br\s*\/?>))/i;

/**
 * Changes only a callout's type keyword on its first line (`[!NOTE]` → `[!TIP]`, or the
 * inline `NOTE<br>` form), leaving the body byte-for-byte. Returns null when the block
 * is not a callout.
 */
export function changeCalloutKind(raw: string, target: ConvertSyntaxKind): string | null {
  if (!target.startsWith('alert')) return null;
  const word = target.slice(5).toUpperCase();
  const eolIdx = raw.indexOf('\n');
  const first = eolIdx >= 0 ? raw.slice(0, eolIdx) : raw;
  const m = first.match(ALERT_FIRST_LINE_RE);
  if (!m) return null;
  const isGh = m[0].includes('[!');
  const nextFirst = m[1] + (isGh ? `[!${word}]` : word) + first.slice(m[0].length);
  return nextFirst + (eolIdx >= 0 ? raw.slice(eolIdx) : '');
}

/**
 * Flips the task checkbox (`[ ]` ↔ `[x]`) on one line of the document (1-based).
 * Only that marker changes; returns the text unchanged when the line is not a task item.
 */
export function toggleTaskAtLine(text: string, lineNumber: number): string {
  const lines = text.split('\n');
  const idx = lineNumber - 1;
  const line = lines[idx];
  if (line === undefined) return text;
  const m = line.match(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/);
  if (!m) return text;
  lines[idx] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3] + line.slice(m[0].length);
  return lines.join('\n');
}

export interface SelectedBlockConversionInput {
  selectedText?: string;
  selectedListItemIndices?: number[];
}

const LIST_ITEM_START_RE = /^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/;

function normalizeWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

const LIST_TARGET_KINDS = new Set<ConvertSyntaxKind>(['bulletList', 'orderedList', 'taskList']);
const HEADING_TARGET_KINDS = new Set<ConvertSyntaxKind>([
  'heading1',
  'heading2',
  'heading3',
  'heading4',
  'heading5',
  'heading6',
]);
const CONTAINER_TARGET_KINDS = new Set<ConvertSyntaxKind>([
  'code',
  'mermaid',
  'blockquote',
  'alertNote',
  'alertTip',
  'alertImportant',
  'alertWarning',
  'alertCaution',
]);

function splitListBlockItems(raw: string): string[][] {
  const rawLines = raw.replace(/\r\n/g, '\n').split('\n');
  const items: string[][] = [];
  for (const line of rawLines) {
    if (LIST_ITEM_START_RE.test(line) || items.length === 0) {
      items.push([line]);
    } else {
      items[items.length - 1].push(line);
    }
  }
  return items;
}

function convertIndentedListItems(
  selectedRaw: string,
  target: ConvertSyntaxKind,
  eol: string,
  orderedCounters?: Map<string, number>
): string {
  const lines = selectedRaw.replace(/\r\n/g, '\n').split('\n');
  const counters = orderedCounters ?? new Map<string, number>();
  let prevIndentLen = -1;
  return lines
    .map((line) => {
      const m = line.match(/^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?(.*)$/);
      const indent = m?.[1] ?? '';
      const body = (m?.[2] ?? line).trim();
      if (target === 'bulletList') return `${indent}- ${body}`;
      if (target === 'orderedList') {
        // Reset deeper nested counters when returning to a shallower indent level.
        if (prevIndentLen >= 0 && indent.length < prevIndentLen) {
          for (const key of Array.from(counters.keys())) {
            if (key.length > indent.length) counters.delete(key);
          }
        }
        prevIndentLen = indent.length;
        const nextNum = (counters.get(indent) ?? 0) + 1;
        counters.set(indent, nextNum);
        return `${indent}${nextNum}. ${body}`;
      }
      return `${indent}- [ ] ${body}`;
    })
    .join(eol);
}

/**
 * Converts only the selected subset of a block (selected list items, selected
 * lines, or a selected inline substring) when the selection does not cover the
 * entire block; otherwise converts the whole block.
 */
export function convertSelectedPartInBlock(
  block: SpecBlock,
  target: ConvertSyntaxKind,
  opts: SelectedBlockConversionInput
): string {
  const eol = block.raw.includes('\r\n') ? '\r\n' : '\n';

  if (block.type === 'list' && opts.selectedListItemIndices && opts.selectedListItemIndices.length > 0) {
    const items = splitListBlockItems(block.raw);
    const valid = opts.selectedListItemIndices.filter((idx) => idx >= 0 && idx < items.length);
    if (valid.length > 0 && valid.length < items.length) {
      const minIdx = Math.min(...valid);
      const maxIdx = Math.max(...valid);
      const before = items.slice(0, minIdx).flat().join(eol);
      const selectedRaw = items.slice(minIdx, maxIdx + 1).flat().join(eol);
      const after = items.slice(maxIdx + 1).flat().join(eol);
      if (LIST_TARGET_KINDS.has(target)) {
        const converted = convertIndentedListItems(selectedRaw, target, eol);
        return [before, converted, after].filter((part) => part.trim().length > 0).join(eol);
      }
      const converted = convertBlockSyntax({ ...block, raw: selectedRaw }, target);
      return [before, converted, after].filter((part) => part.trim().length > 0).join(`${eol}${eol}`);
    }
  }

  const selectedText = (opts.selectedText ?? '').trim();
  if (selectedText && (block.type === 'paragraph' || block.type === 'blockquote')) {
    const rawLines = block.raw.replace(/\r\n/g, '\n').split('\n');
    const strippedLines =
      block.type === 'blockquote' ? rawLines.map((l) => l.replace(/^>\s?/, '')) : rawLines;
    const normSelected = normalizeWs(selectedText);
    const normFull = normalizeWs(strippedLines.join(' '));

    if (normSelected && normSelected !== normFull) {
      // Try contiguous line slice match first (e.g. selecting one line of a multi-line paragraph).
      for (let start = 0; start < strippedLines.length; start++) {
        for (let end = start; end < strippedLines.length; end++) {
          if (start === 0 && end === strippedLines.length - 1) continue;
          const sliceNorm = normalizeWs(strippedLines.slice(start, end + 1).join(' '));
          if (sliceNorm === normSelected) {
            const before = rawLines.slice(0, start).join(eol);
            const selectedRaw = rawLines.slice(start, end + 1).join(eol);
            const after = rawLines.slice(end + 1).join(eol);
            const converted = convertBlockSyntax({ ...block, raw: selectedRaw }, target);
            return [before, converted, after].filter((part) => part.trim().length > 0).join(`${eol}${eol}`);
          }
        }
      }

      // Fall back to exact substring split within a paragraph.
      if (block.type === 'paragraph') {
        const idx = block.raw.indexOf(selectedText);
        if (idx >= 0) {
          const before = block.raw.slice(0, idx).trimEnd();
          const after = block.raw.slice(idx + selectedText.length).trimStart();
          if (before.length > 0 || after.length > 0) {
            const converted = convertBlockSyntax({ ...block, raw: selectedText }, target);
            return [before, converted, after].filter((part) => part.trim().length > 0).join(`${eol}${eol}`);
          }
        }
      }
    }
  }

  return convertBlockSyntax(block, target);
}

export interface MultiBlockConvertItem {
  block: SpecBlock;
  blockIdx: number;
  /** When block.type === 'list', 0-based indices of touched list items in source order. */
  selectedListItemIndices?: number[];
}

export interface MultiBlockLineEdit {
  startLine: number;
  endLine: number;
  replacement: string;
}

function isConvertibleInMultiSelection(block: SpecBlock, target: ConvertSyntaxKind): boolean {
  if (block.details || block.isLinkDefinition) return false;
  if (block.type === 'paragraph' || block.type === 'list' || block.type === 'blockquote') {
    return true;
  }
  if (block.type === 'heading') {
    // Keep headings as section dividers for lists and paragraphs; include them for container blocks and heading-level changes.
    return CONTAINER_TARGET_KINDS.has(target) || HEADING_TARGET_KINDS.has(target);
  }
  if (block.type === 'code') {
    // Allow unwrapping adjacent code blocks when merging into a single code/mermaid block.
    return target === 'code' || target === 'mermaid';
  }
  return false;
}

interface PreparedMultiEntry {
  block: SpecBlock;
  blockIdx: number;
  selectedRaw: string;
  beforeRaw: string;
  afterRaw: string;
}

function prepareMultiEntry(item: MultiBlockConvertItem, eol: string): PreparedMultiEntry {
  const { block, blockIdx, selectedListItemIndices } = item;
  if (block.type === 'list' && selectedListItemIndices && selectedListItemIndices.length > 0) {
    const listItems = splitListBlockItems(block.raw);
    const valid = selectedListItemIndices.filter((idx) => idx >= 0 && idx < listItems.length);
    if (valid.length > 0 && valid.length < listItems.length) {
      const minIdx = Math.min(...valid);
      const maxIdx = Math.max(...valid);
      return {
        block,
        blockIdx,
        beforeRaw: listItems.slice(0, minIdx).flat().join(eol),
        selectedRaw: listItems.slice(minIdx, maxIdx + 1).flat().join(eol),
        afterRaw: listItems.slice(maxIdx + 1).flat().join(eol),
      };
    }
  }
  return {
    block,
    blockIdx,
    beforeRaw: '',
    selectedRaw: block.raw,
    afterRaw: '',
  };
}

function convertGroupToLists(
  entries: PreparedMultiEntry[],
  target: ConvertSyntaxKind,
  eol: string
): string {
  const orderedCounters = new Map<string, number>();
  const parts: string[] = [];

  for (const entry of entries) {
    if (entry.block.type === 'list') {
      parts.push(convertIndentedListItems(entry.selectedRaw, target, eol, orderedCounters));
      continue;
    }
    const lines = stripBlockPrefixLines({ ...entry.block, raw: entry.selectedRaw }).filter(
      (l) => l.trim().length > 0
    );
    const contentLines = lines.length > 0 ? lines : ['Text'];
    // Reset deeper nested counters when returning to top-level items.
    for (const key of Array.from(orderedCounters.keys())) {
      if (key.length > 0) orderedCounters.delete(key);
    }
    const convertedLines = contentLines.map((line) => {
      const text = line.trim();
      if (target === 'bulletList') return `- ${text}`;
      if (target === 'orderedList') {
        const nextNum = (orderedCounters.get('') ?? 0) + 1;
        orderedCounters.set('', nextNum);
        return `${nextNum}. ${text}`;
      }
      return `- [ ] ${text}`;
    });
    parts.push(convertedLines.join(eol));
  }

  return parts.join(eol);
}

function convertGroupToCode(
  entries: PreparedMultiEntry[],
  target: 'code' | 'mermaid',
  eol: string
): string {
  const sections = entries.map((entry) => {
    if (entry.block.type === 'code') {
      return (entry.block.value ?? '').replace(/\r\n/g, '\n');
    }
    if (entry.block.type === 'blockquote') {
      return stripBlockPrefixLines({ ...entry.block, raw: entry.selectedRaw }).join('\n');
    }
    return entry.selectedRaw.replace(/\r\n/g, '\n');
  });
  const body = sections.join('\n\n');
  const maxRun = Math.max(
    3,
    ...Array.from(body.matchAll(/`{3,}/g), (m) => m[0].length + 1)
  );
  const fence = '`'.repeat(maxRun);
  const openFence = target === 'mermaid' ? `${fence}mermaid` : fence;
  return [openFence, ...body.split('\n'), fence].join(eol);
}

function convertGroupToQuoteOrCallout(
  entries: PreparedMultiEntry[],
  target: ConvertSyntaxKind,
  eol: string
): string {
  const quoteBlocks = entries.map((entry) => {
    const rawLines =
      entry.block.type === 'blockquote'
        ? stripBlockPrefixLines({ ...entry.block, raw: entry.selectedRaw })
        : entry.selectedRaw.replace(/\r\n/g, '\n').split('\n');
    return rawLines.map((line) => (line.trim().length > 0 ? `> ${line}` : '>')).join(eol);
  });
  const body = quoteBlocks.join(`${eol}>${eol}`);
  if (target.startsWith('alert')) {
    const word = target.slice(5).toUpperCase();
    return `> [!${word}]${eol}${body}`;
  }
  return body;
}

function convertGroupToParagraphs(entries: PreparedMultiEntry[], eol: string): string {
  const parts: string[] = [];
  for (const entry of entries) {
    if (entry.block.type === 'list') {
      const listItems = splitListBlockItems(entry.selectedRaw);
      for (const itemLines of listItems) {
        const cleaned = itemLines
          .map((line, i) =>
            i === 0
              ? line.replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/, '').trimEnd()
              : line.trimEnd()
          )
          .filter((l) => l.trim().length > 0);
        if (cleaned.length > 0) parts.push(cleaned.join(eol));
      }
      continue;
    }
    if (entry.block.type === 'paragraph') {
      parts.push(entry.selectedRaw.replace(/\r\n/g, '\n').split('\n').join(eol));
      continue;
    }
    parts.push(convertBlockSyntax({ ...entry.block, raw: entry.selectedRaw }, 'paragraph'));
  }
  return parts.join(`${eol}${eol}`);
}

function convertGroupToHeadings(
  entries: PreparedMultiEntry[],
  target: ConvertSyntaxKind,
  eol: string
): string {
  const parts: string[] = [];
  for (const entry of entries) {
    if (entry.block.type === 'list') {
      const listItems = splitListBlockItems(entry.selectedRaw);
      for (const itemLines of listItems) {
        parts.push(
          convertBlockSyntax({ ...entry.block, raw: itemLines.join(eol) }, target)
        );
      }
      continue;
    }
    parts.push(convertBlockSyntax({ ...entry.block, raw: entry.selectedRaw }, target));
  }
  return parts.join(`${eol}${eol}`);
}

/**
 * Builds line-range edits for converting a multi-block selection (including
 * cross-section selections and partial list-item boundaries) into `target`.
 *
 * Rules:
 * - Full blocks are converted for non-list blocks; partial list selections convert
 *   only the touched list items while preserving untouched items around them.
 * - Headings stay untouched as section dividers for lists and paragraphs, and are
 *   included inside the converted block for code, quote, callout, and heading targets.
 * - Non-convertible blocks (tables, diagrams, dividers, comments, details) and
 *   hidden gaps between non-contiguous block indices stay untouched.
 */
export function buildMultiBlockConversionEdits(
  items: MultiBlockConvertItem[],
  target: ConvertSyntaxKind,
  eol = '\n'
): MultiBlockLineEdit[] {
  const sorted = [...items].sort((a, b) => a.blockIdx - b.blockIdx);
  const groups: PreparedMultiEntry[][] = [];
  let currentGroup: PreparedMultiEntry[] = [];

  const flushGroup = () => {
    if (currentGroup.length > 0) {
      groups.push(currentGroup);
      currentGroup = [];
    }
  };

  for (const item of sorted) {
    if (!isConvertibleInMultiSelection(item.block, target)) {
      flushGroup();
      continue;
    }
    const prepared = prepareMultiEntry(item, eol);
    const prev = currentGroup[currentGroup.length - 1];
    if (prev && (prepared.blockIdx !== prev.blockIdx + 1 || prepared.beforeRaw.length > 0)) {
      flushGroup();
    }
    currentGroup.push(prepared);
    if (prepared.afterRaw.length > 0) {
      flushGroup();
    }
  }
  flushGroup();

  const edits: MultiBlockLineEdit[] = [];
  for (const group of groups) {
    let converted: string;
    if (LIST_TARGET_KINDS.has(target)) {
      converted = convertGroupToLists(group, target, eol);
    } else if (target === 'code' || target === 'mermaid') {
      converted = convertGroupToCode(group, target, eol);
    } else if (target === 'blockquote' || target.startsWith('alert')) {
      converted = convertGroupToQuoteOrCallout(group, target, eol);
    } else if (target === 'paragraph') {
      converted = convertGroupToParagraphs(group, eol);
    } else {
      converted = convertGroupToHeadings(group, target, eol);
    }

    const beforeRaw = group[0].beforeRaw;
    const afterRaw = group[group.length - 1].afterRaw;
    const joiner = LIST_TARGET_KINDS.has(target) ? eol : `${eol}${eol}`;
    const replacement = [beforeRaw, converted, afterRaw]
      .filter((part) => part.trim().length > 0)
      .join(joiner);

    if (group.length === 1 && replacement === group[0].block.raw) {
      continue;
    }

    edits.push({
      startLine: group[0].block.startLine,
      endLine: group[group.length - 1].block.endLine,
      replacement,
    });
  }

  return edits;
}

/**
 * True while text typed on a new blank line could still become a block marker
 * (`#`, `-`, `>`, `1.` …). The line waits for the next key: `- ` then starts a list,
 * `-x` stays a paragraph.
 */
export function isBlockMarkerPrefix(text: string): boolean {
  // `12 ` also waits: committing it would drop the space before the next word.
  return /^(#{1,6}|-{1,2}|[*+>]|\d{1,9}[.)]?|\d{1,9} +|`{1,2})$/.test(text);
}
