import type { SpecBlock } from './parser.ts';
import { createBlankTableMarkdown } from './richSerializer.ts';
import { serializeCommentMarkdown, type CommentTarget } from './comments.ts';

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
  | 'divider';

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
  }
}

/**
 * Sanitizes and formats a tamper-resistant spec comment HTML block.
 */
export function buildCommentMarkdown(commentText: string, target?: CommentTarget): string {
  return serializeCommentMarkdown({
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
