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

const LIST_ITEM_START_RE = /^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/;

function normalizeWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

const LIST_TARGET_KINDS = new Set<ConvertSyntaxKind>(['bulletList', 'orderedList', 'taskList']);

function convertIndentedListItems(selectedRaw: string, target: ConvertSyntaxKind, eol: string): string {
  const lines = selectedRaw.replace(/\r\n/g, '\n').split('\n');
  let orderCounter = 0;
  return lines
    .map((line) => {
      const m = line.match(/^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?(.*)$/);
      const indent = m?.[1] ?? '';
      const body = (m?.[2] ?? line).trim();
      if (target === 'bulletList') return `${indent}- ${body}`;
      if (target === 'orderedList') return `${indent}${++orderCounter}. ${body}`;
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
    const rawLines = block.raw.replace(/\r\n/g, '\n').split('\n');
    const items: string[][] = [];
    for (const line of rawLines) {
      if (LIST_ITEM_START_RE.test(line) || items.length === 0) {
        items.push([line]);
      } else {
        items[items.length - 1].push(line);
      }
    }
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

/**
 * True while text typed on a new blank line could still become a block marker
 * (`#`, `-`, `>`, `1.` …). The line waits for the next key: `- ` then starts a list,
 * `-x` stays a paragraph.
 */
export function isBlockMarkerPrefix(text: string): boolean {
  // `12 ` also waits: committing it would drop the space before the next word.
  return /^(#{1,6}|-{1,2}|[*+>]|\d{1,9}[.)]?|\d{1,9} +|`{1,2})$/.test(text);
}
