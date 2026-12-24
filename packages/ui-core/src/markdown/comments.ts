import { COMMENT_ID_RE } from '../../../shared/src/comments.ts';
import {
  deleteBlockLines,
  getSectionLineRange,
  parseSpecBlocks,
  spliceBlockLines,
  type SpecBlock,
  type SpecBlockType,
} from './parser.ts';

export type CommentStatus = 'open' | 'resolved';

export type CommentTargetKind =
  | 'text'
  | 'section'
  | 'line'
  | 'table'
  | 'tableRow'
  | 'tableCell'
  | 'block';

export interface CommentTarget {
  kind: CommentTargetKind;
  quote?: string;
  /** Text selection that runs into later blocks: the last words selected in the final block. */
  endQuote?: string;
  occ?: number;
  line?: number;
  row?: number;
  col?: number;
}

export interface ParsedComment {
  id?: string;
  status: CommentStatus;
  text: string;
  replies: string[];
  target?: CommentTarget;
}

export interface SpecCommentItem extends ParsedComment {
  blockId: string;
  blockIdx: number;
  startLine: number;
  endLine: number;
  raw: string;
  targetBlockId: string | null;
  targetBlockIdx: number;
  targetBlockType?: SpecBlockType;
  targetLineRange?: { startLine: number; endLine: number };
  targetLabel: string;
  targetPreview: string;
  /** True when the anchor block is gone or the quoted text is no longer in it. */
  orphaned: boolean;
}

export function createCommentId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  return `c-${cryptoApi?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}`;
}

const VALID_KINDS = new Set<CommentTargetKind>([
  'text',
  'section',
  'line',
  'table',
  'tableRow',
  'tableCell',
  'block',
]);

function escapeCommentContent(input: string): string {
  return input
    .replace(/-->/g, '--&gt;')
    .replace(/<!--/g, '&lt;!--');
}

function unescapeCommentContent(input: string): string {
  return input
    .replace(/--&gt;/g, '-->')
    .replace(/&lt;!--/g, '<!--');
}

function escapeAttrValue(value: string): string {
  return escapeCommentContent(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, '\\n');
}

function unescapeAttrValue(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '\\' && i + 1 < value.length) {
      const next = value[i + 1];
      if (next === 'n') {
        out += '\n';
        i++;
        continue;
      }
      if (next === '"' || next === '\\') {
        out += next;
        i++;
        continue;
      }
    }
    out += ch;
  }
  return unescapeCommentContent(out);
}

function parseAttributesBeforeColon(header: string): { attrs: Record<string, string>; colonIdx: number } | null {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = header.length;

  while (i < len) {
    while (i < len && /\s/.test(header[i])) i++;
    if (i >= len) return null;
    if (header[i] === ':') {
      return { attrs, colonIdx: i };
    }

    const keyStart = i;
    while (i < len && /[a-zA-Z0-9_-]/.test(header[i])) i++;
    const key = header.slice(keyStart, i);
    if (!key) return null;

    while (i < len && /\s/.test(header[i])) i++;
    if (header[i] !== '=') return null;
    i++;
    while (i < len && /\s/.test(header[i])) i++;
    if (header[i] !== '"') return null;
    i++;

    const valStart = i;
    let closed = false;
    while (i < len) {
      if (header[i] === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (header[i] === '"') {
        closed = true;
        break;
      }
      i++;
    }
    if (!closed) return null;
    attrs[key] = unescapeAttrValue(header.slice(valStart, i));
    i++; // consume closing quote
  }

  return null;
}

function buildTargetFromAttrs(attrs: Record<string, string>): CommentTarget | undefined {
  const rawKind = attrs.kind as CommentTargetKind | undefined;
  if (!rawKind || !VALID_KINDS.has(rawKind)) return undefined;
  const target: CommentTarget = { kind: rawKind };
  if (attrs.quote !== undefined && attrs.quote !== '') {
    target.quote = attrs.quote;
  }
  if (attrs.end !== undefined && attrs.end !== '') {
    target.endQuote = attrs.end;
  }
  if (attrs.occ !== undefined) {
    const occ = Number(attrs.occ);
    if (Number.isInteger(occ) && occ >= 1) target.occ = occ;
  }
  if (attrs.line !== undefined) {
    const line = Number(attrs.line);
    if (Number.isInteger(line) && line >= 1) target.line = line;
  }
  if (attrs.row !== undefined) {
    const row = Number(attrs.row);
    if (Number.isInteger(row) && row >= -1) target.row = row;
  }
  if (attrs.col !== undefined) {
    const col = Number(attrs.col);
    if (Number.isInteger(col) && col >= 0) target.col = col;
  }
  return target;
}

export function isSpecCommentRaw(raw: string): boolean {
  return /^\s*<!--\s*@comment\[(open|resolved)\]/i.test(raw);
}

/**
 * Parses a `@comment[open|resolved]` HTML comment block, including optional
 * target anchor attributes and `@reply:` thread entries.
 */
export function parseCommentBlockRaw(raw: string): ParsedComment | null {
  const openMatch = raw.match(/^\s*<!--\s*@comment\[(open|resolved)\]([\s\S]*?)-->\s*$/i);
  if (!openMatch) return null;

  const status = openMatch[1].toLowerCase() === 'resolved' ? 'resolved' : 'open';
  const inner = openMatch[2];
  const parsedHeader = parseAttributesBeforeColon(inner);
  if (!parsedHeader) return null;

  const target = buildTargetFromAttrs(parsedHeader.attrs);
  const id = parsedHeader.attrs.id && COMMENT_ID_RE.test(parsedHeader.attrs.id) ? parsedHeader.attrs.id : undefined;
  const bodyRaw = inner.slice(parsedHeader.colonIdx + 1);
  const lines = bodyRaw.replace(/\r\n/g, '\n').split('\n');

  const mainLines: string[] = [];
  const replies: string[] = [];
  let inReplies = false;

  for (const line of lines) {
    const replyMatch = line.match(/^\s*@reply:\s*(.*)$/i);
    if (replyMatch) {
      inReplies = true;
      replies.push(replyMatch[1]);
    } else if (inReplies) {
      if (replies.length > 0 && line.trim() !== '') {
        replies[replies.length - 1] = `${replies[replies.length - 1]}\n${line.trimStart()}`;
      }
    } else {
      mainLines.push(line);
    }
  }

  const text = unescapeCommentContent(mainLines.join('\n')).trim();
  const cleanReplies = replies
    .map((r) => unescapeCommentContent(r).trim())
    .filter((r) => r.length > 0);

  return {
    ...(id ? { id } : {}),
    status,
    text,
    replies: cleanReplies,
    ...(target ? { target } : {}),
  };
}

/** Long enough to cover a whole paragraph, so the highlight spans everything that was selected. */
const MAX_QUOTE_CHARS = 2000;
const MAX_END_QUOTE_CHARS = 200;

function serializeTargetAttrs(target?: CommentTarget): string {
  if (!target) return '';
  const parts: string[] = [`kind="${escapeAttrValue(target.kind)}"`];
  if (target.quote !== undefined && target.quote.trim() !== '') {
    const capped = target.quote.trim().slice(0, MAX_QUOTE_CHARS);
    parts.push(`quote="${escapeAttrValue(capped)}"`);
  }
  if (target.endQuote !== undefined && target.endQuote.trim() !== '') {
    parts.push(`end="${escapeAttrValue(target.endQuote.trim().slice(-MAX_END_QUOTE_CHARS))}"`);
  }
  if (target.occ !== undefined && Number.isInteger(target.occ) && target.occ > 1) {
    parts.push(`occ="${target.occ}"`);
  }
  if (target.line !== undefined && Number.isInteger(target.line) && target.line >= 1) {
    parts.push(`line="${target.line}"`);
  }
  if (target.row !== undefined && Number.isInteger(target.row) && target.row >= -1) {
    parts.push(`row="${target.row}"`);
  }
  if (target.col !== undefined && Number.isInteger(target.col) && target.col >= 0) {
    parts.push(`col="${target.col}"`);
  }
  return parts.join(' ');
}

/**
 * Serializes a ParsedComment into a tamper-resistant HTML comment block.
 * Keeps single-line format without attributes when no target/replies exist.
 */
export function serializeCommentMarkdown(comment: ParsedComment): string {
  const status: CommentStatus = comment.status === 'resolved' ? 'resolved' : 'open';
  const safeText = escapeCommentContent(comment.text).trim() || 'Comment';
  const attrs = [
    comment.id && COMMENT_ID_RE.test(comment.id) ? `id="${escapeAttrValue(comment.id)}"` : '',
    serializeTargetAttrs(comment.target),
  ].filter(Boolean).join(' ');
  const attrPrefix = attrs ? ` ${attrs}` : '';
  const safeReplies = comment.replies
    .map((r) => escapeCommentContent(r).trim())
    .filter((r) => r.length > 0);

  if (safeReplies.length === 0 && !safeText.includes('\n')) {
    return `<!-- @comment[${status}]${attrPrefix}: ${safeText} -->`;
  }

  const lines = [`<!-- @comment[${status}]${attrPrefix}: ${safeText}`];
  for (const reply of safeReplies) {
    const replyLines = reply.split(/\r?\n/);
    lines.push(`  @reply: ${replyLines[0]}`);
    for (let i = 1; i < replyLines.length; i++) {
      lines.push(`    ${replyLines[i]}`);
    }
  }
  lines.push('-->');
  return lines.join('\n');
}

function summarizeBlockSnippet(block: SpecBlock): { label: string; preview: string } {
  switch (block.type) {
    case 'heading': {
      const title = block.raw.replace(/^#{1,6}\s+/, '').trim();
      return { label: `H${block.depth ?? 1} Section`, preview: title || block.raw.trim() };
    }
    case 'table': {
      const headers = block.table?.headers.filter(Boolean).join(' | ') ?? '';
      return { label: 'Table', preview: headers || 'Table' };
    }
    case 'code':
      return {
        label: block.lang ? `Code (${block.lang})` : 'Code',
        preview: (block.value ?? block.raw).split(/\r?\n/)[0]?.trim() || 'Code block',
      };
    case 'diagram':
    case 'htmlDiagram':
      return {
        label: 'Diagram',
        preview: block.diagramTitle || block.diagramPath || 'Diagram',
      };
    case 'blockquote':
      return {
        label: 'Quote',
        preview: block.raw.replace(/^>\s?/gm, '').replace(/\s+/g, ' ').trim().slice(0, 120),
      };
    case 'list':
      return {
        label: 'List',
        preview: block.raw.replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/gm, '').replace(/\s+/g, ' ').trim().slice(0, 120),
      };
    case 'tagged':
      return {
        label: 'Tagged text',
        preview: (block.raw.replace(/<[^>]*>/g, ' ').trim() || block.raw).replace(/\s+/g, ' ').trim().slice(0, 120),
      };
    default:
      return {
        label: 'Paragraph',
        preview: block.raw.replace(/\s+/g, ' ').trim().slice(0, 120),
      };
  }
}

function resolveTargetLabelAndPreview(
  parsed: ParsedComment,
  targetBlock: SpecBlock | null
): { targetLabel: string; targetPreview: string } {
  const t = parsed.target;
  const fallback = targetBlock
    ? summarizeBlockSnippet(targetBlock)
    : { label: 'Note', preview: '' };

  if (!t) return { targetLabel: fallback.label, targetPreview: fallback.preview };

  switch (t.kind) {
    case 'text':
      return {
        targetLabel: 'Text',
        targetPreview: t.endQuote ? `${t.quote ?? ''} … ${t.endQuote}` : t.quote || fallback.preview,
      };
    case 'section':
      return {
        targetLabel: targetBlock?.depth ? `H${targetBlock.depth} Section` : 'Section',
        targetPreview: t.quote || fallback.preview,
      };
    case 'table':
      return {
        targetLabel: 'Table',
        targetPreview: t.quote || fallback.preview,
      };
    case 'tableRow': {
      let preview = t.quote ?? '';
      if (!preview && targetBlock?.table && t.row !== undefined) {
        const cells =
          t.row === -1 ? targetBlock.table.headers : targetBlock.table.rows[t.row];
        if (cells?.length) {
          preview = cells.filter(Boolean).join(' · ').slice(0, 120);
        }
      }
      const rowLabel =
        t.row === -1
          ? 'Table header'
          : t.row !== undefined
            ? `Row ${t.row + 1}`
            : 'Table row';
      return {
        targetLabel: rowLabel,
        targetPreview: preview || fallback.preview,
      };
    }
    case 'tableCell': {
      let preview = t.quote ?? '';
      if (!preview && targetBlock?.table && t.row !== undefined && t.col !== undefined) {
        const rowCells =
          t.row === -1 ? targetBlock.table.headers : targetBlock.table.rows[t.row];
        preview = rowCells?.[t.col] ?? '';
      }
      const colHeader =
        t.col !== undefined ? targetBlock?.table?.headers[t.col] : undefined;
      return {
        targetLabel: colHeader ? `Cell · ${colHeader}` : 'Table cell',
        targetPreview: preview || fallback.preview,
      };
    }
    case 'line':
      return {
        targetLabel: t.line ? `Line ${t.line}` : 'Line',
        targetPreview: t.quote || fallback.preview,
      };
    case 'block':
    default:
      return {
        targetLabel: fallback.label,
        targetPreview: t.quote || fallback.preview,
      };
  }
}

function looseText(s: string): string {
  return s
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, ' ')
    .replace(/[*_`~\\\[\]#>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * A comment is orphaned when it has no following block to anchor to (it would
 * silently attach to an unrelated earlier block) or its quoted text is no
 * longer inside its target block. Orphans stay in the file untouched.
 */
export function isCommentOrphaned(
  parsed: ParsedComment,
  targetBlock: SpecBlock | null,
  anchoredToNext: boolean,
  laterBlocks: SpecBlock[] = []
): boolean {
  if (!targetBlock || !anchoredToNext) return true;
  const t = parsed.target;
  if (!t?.quote || !['text', 'line', 'tableRow', 'tableCell'].includes(t.kind)) return false;
  const quote = looseText(t.quote);
  if (quote !== '' && !looseText(targetBlock.raw).includes(quote)) return true;
  if (t.kind === 'text' && t.endQuote) {
    const end = looseText(t.endQuote);
    return end !== '' && !laterBlocks.some((b) => looseText(b.raw).includes(end));
  }
  return false;
}

/**
 * Extracts all `@comment[...]` threads from parsed SpecBlocks and resolves each
 * comment to its anchored block/section/table/line in the document.
 */
export function extractDocumentComments(blocks: SpecBlock[]): SpecCommentItem[] {
  const out: SpecCommentItem[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'htmlComment') continue;
    const parsed = parseCommentBlockRaw(block.raw);
    if (!parsed) continue;

    let targetBlockIdx = -1;
    let anchoredToNext = true;
    for (let j = i + 1; j < blocks.length; j++) {
      if (blocks[j].type !== 'htmlComment') {
        targetBlockIdx = j;
        break;
      }
    }
    if (targetBlockIdx < 0) {
      anchoredToNext = false;
      for (let j = i - 1; j >= 0; j--) {
        if (blocks[j].type !== 'htmlComment') {
          targetBlockIdx = j;
          break;
        }
      }
    }

    const targetBlock = targetBlockIdx >= 0 ? blocks[targetBlockIdx] : null;
    let targetLineRange: { startLine: number; endLine: number } | undefined;
    if (targetBlock) {
      if (parsed.target?.kind === 'section' || targetBlock.type === 'heading') {
        const r = getSectionLineRange(blocks, targetBlockIdx);
        targetLineRange = { startLine: r.startLine, endLine: r.endLine };
      } else {
        targetLineRange = { startLine: targetBlock.startLine, endLine: targetBlock.endLine };
      }
    }

    const { targetLabel, targetPreview } = resolveTargetLabelAndPreview(parsed, targetBlock);

    out.push({
      ...parsed,
      blockId: block.id,
      blockIdx: i,
      startLine: block.startLine,
      endLine: block.endLine,
      raw: block.raw,
      targetBlockId: targetBlock?.id ?? null,
      targetBlockIdx,
      targetBlockType: targetBlock?.type,
      targetLineRange,
      targetLabel,
      targetPreview,
      orphaned: isCommentOrphaned(
        parsed,
        targetBlock,
        anchoredToNext,
        targetBlockIdx >= 0 ? blocks.slice(targetBlockIdx + 1) : []
      ),
    });
  }

  return out;
}

function mutateCommentBlock(
  markdown: string,
  commentBlockId: string,
  transform: (parsed: ParsedComment) => ParsedComment | null
): string {
  const blocks = parseSpecBlocks(markdown);
  const block = blocks.find((b) => b.id === commentBlockId && b.type === 'htmlComment');
  if (!block) return markdown;
  const parsed = parseCommentBlockRaw(block.raw);
  if (!parsed) return markdown;
  const next = transform(parsed);
  if (next === null) {
    return deleteBlockLines(markdown, block.startLine, block.endLine);
  }
  const replacement = serializeCommentMarkdown(next);
  return spliceBlockLines(markdown, block.startLine, block.endLine, replacement);
}

export function editCommentInMarkdown(
  markdown: string,
  commentBlockId: string,
  nextText: string
): string {
  const trimmed = nextText.trim();
  if (!trimmed) return markdown;
  return mutateCommentBlock(markdown, commentBlockId, (parsed) => ({
    ...parsed,
    text: trimmed,
  }));
}

export function addReplyInMarkdown(
  markdown: string,
  commentBlockId: string,
  replyText: string
): string {
  const trimmed = replyText.trim();
  if (!trimmed) return markdown;
  return mutateCommentBlock(markdown, commentBlockId, (parsed) => ({
    ...parsed,
    replies: [...parsed.replies, trimmed],
  }));
}

export function editReplyInMarkdown(
  markdown: string,
  commentBlockId: string,
  replyIdx: number,
  nextReplyText: string
): string {
  const trimmed = nextReplyText.trim();
  if (!trimmed) return markdown;
  return mutateCommentBlock(markdown, commentBlockId, (parsed) => {
    if (replyIdx < 0 || replyIdx >= parsed.replies.length) return parsed;
    const replies = [...parsed.replies];
    replies[replyIdx] = trimmed;
    return { ...parsed, replies };
  });
}

export function deleteReplyInMarkdown(
  markdown: string,
  commentBlockId: string,
  replyIdx: number
): string {
  return mutateCommentBlock(markdown, commentBlockId, (parsed) => {
    if (replyIdx < 0 || replyIdx >= parsed.replies.length) return parsed;
    return {
      ...parsed,
      replies: parsed.replies.filter((_, idx) => idx !== replyIdx),
    };
  });
}

export function setCommentStatusInMarkdown(
  markdown: string,
  commentBlockId: string,
  nextStatus: CommentStatus
): string {
  return mutateCommentBlock(markdown, commentBlockId, (parsed) => ({
    ...parsed,
    status: nextStatus,
  }));
}

export function deleteCommentInMarkdown(
  markdown: string,
  commentBlockId: string
): string {
  return mutateCommentBlock(markdown, commentBlockId, () => null);
}
