import { parseSpecBlocks, type SpecBlock } from '../markdown/parser.ts';
import {
  addReplyInMarkdown,
  createCommentId,
  extractDocumentComments,
  serializeCommentMarkdown,
  setCommentStatusInMarkdown,
  type CommentStatus,
  type CommentTarget,
  type CommentTargetKind,
  type ParsedComment,
  type SpecCommentItem,
} from '../markdown/comments.ts';
import {
  computeDocFingerprint,
  EXPORT_GENERATOR_ID,
  EXPORT_PAYLOAD_SCRIPT_ID,
  EXPORT_PAYLOAD_VERSION,
  formatAuthoredText,
  type ExportedComment,
  type ExportedDocumentPayload,
} from './exportTypes.ts';

export type ExtractPayloadResult =
  | { ok: true; payload: ExportedDocumentPayload }
  | { ok: false; error: string };

export interface ImportSourceMatch {
  isSameFile: boolean;
  sourcePath: string;
  currentPath: string;
  isModifiedSinceExport: boolean;
}

export interface PlannedNewComment {
  exported: ExportedComment;
  id: string;
  authoredText: string;
  authoredReplies: string[];
  targetBlockStartLine: number;
  targetHeading?: string;
  unanchoredFallback: boolean;
}

export interface PlannedCommentUpdate {
  commentId: string;
  commentBlockId: string;
  existing: SpecCommentItem;
  addedReplies: string[];
  nextStatus?: CommentStatus;
}

export interface HtmlCommentImportPlan {
  newComments: PlannedNewComment[];
  updates: PlannedCommentUpdate[];
  unchangedCount: number;
  unanchoredCount: number;
  hasChanges: boolean;
}

export interface ImportedChatItem {
  kind: 'new' | 'reply' | 'status';
  line: number;
  text: string;
  quote?: string;
  author?: string;
}

export interface ApplyHtmlCommentImportResult {
  markdown: string;
  importedItemsForChat: ImportedChatItem[];
}

function normalizeWorkspacePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '').trim();
}

function normalizeComparableText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const IMPORT_COMMENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,79}$/;
const VALID_IMPORT_TARGET_KINDS = new Set<CommentTargetKind>([
  'text',
  'section',
  'line',
  'table',
  'tableRow',
  'tableCell',
  'block',
]);

function sanitizeImportedTarget(raw: unknown): CommentTarget | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.kind !== 'string' || !VALID_IMPORT_TARGET_KINDS.has(obj.kind as CommentTargetKind)) {
    return undefined;
  }
  const out: CommentTarget = { kind: obj.kind as CommentTargetKind };
  if (typeof obj.quote === 'string') out.quote = obj.quote;
  if (typeof obj.endQuote === 'string') out.endQuote = obj.endQuote;
  if (typeof obj.occ === 'number' && Number.isInteger(obj.occ) && obj.occ >= 0) out.occ = obj.occ;
  if (typeof obj.line === 'number' && Number.isInteger(obj.line) && obj.line >= 0) out.line = obj.line;
  if (typeof obj.row === 'number' && Number.isInteger(obj.row) && obj.row >= 0) out.row = obj.row;
  if (typeof obj.col === 'number' && Number.isInteger(obj.col) && obj.col >= 0) out.col = obj.col;
  return out;
}

/** Extracts and validates the embedded Spec Browser export JSON payload from an HTML file. */
export function extractExportPayloadFromHtml(html: string): ExtractPayloadResult {
  if (typeof html !== 'string' || !html.trim()) {
    return { ok: false, error: 'The selected HTML file is empty.' };
  }
  const re = new RegExp(
    `<script\\b[^>]*\\bid=["']${EXPORT_PAYLOAD_SCRIPT_ID}["'][^>]*>([\\s\\S]*?)<\\/script>`,
    'i'
  );
  const match = html.match(re);
  if (!match || !match[1]) {
    return {
      ok: false,
      error: 'This HTML file was not exported by Spec Browser or has no comment data.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1].replace(/<\\\//g, '</').replace(/<\\!--/g, '<!--'));
  } catch {
    return { ok: false, error: 'The comment data inside this HTML file is corrupted.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Invalid Spec Browser comment payload.' };
  }
  const obj = parsed as Partial<ExportedDocumentPayload>;
  if (obj.generator !== EXPORT_GENERATOR_ID || obj.version !== EXPORT_PAYLOAD_VERSION) {
    return {
      ok: false,
      error: 'This HTML file uses an unsupported Spec Browser export format.',
    };
  }
  if (typeof obj.sourcePath !== 'string' || !Array.isArray(obj.comments)) {
    return { ok: false, error: 'This HTML file is missing required source or comment fields.' };
  }

  const cleanComments: ExportedComment[] = [];
  for (const raw of obj.comments) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<ExportedComment>;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const replies = Array.isArray(item.replies)
      ? (item.replies as unknown[])
          .map((r) => {
            if (typeof r === 'string') return { text: r.trim() };
            if (r && typeof r === 'object' && 'text' in r && typeof (r as { text?: unknown }).text === 'string') {
              const objR = r as { text: string; author?: unknown };
              return {
                text: objR.text.trim(),
                author: typeof objR.author === 'string' ? objR.author.trim() || undefined : undefined,
              };
            }
            return null;
          })
          .filter((r): r is { text: string; author?: string } => Boolean(r && r.text))
      : [];

    const rawId = typeof item.id === 'string' ? item.id.trim() : '';
    cleanComments.push({
      id: IMPORT_COMMENT_ID_RE.test(rawId) ? rawId : createCommentId(),
      status: item.status === 'resolved' ? 'resolved' : 'open',
      text,
      author: typeof item.author === 'string' ? item.author.trim() || undefined : undefined,
      replies,
      target: sanitizeImportedTarget(item.target),
      anchorBlockIndex: typeof item.anchorBlockIndex === 'number' ? item.anchorBlockIndex : undefined,
      anchorHeading: typeof item.anchorHeading === 'string' ? item.anchorHeading : undefined,
      anchorSnippet: typeof item.anchorSnippet === 'string' ? item.anchorSnippet : undefined,
      anchorBlockType: typeof item.anchorBlockType === 'string' ? item.anchorBlockType : undefined,
    });
  }

  return {
    ok: true,
    payload: {
      version: EXPORT_PAYLOAD_VERSION,
      generator: EXPORT_GENERATOR_ID,
      sourcePath: obj.sourcePath,
      sourceFileName: typeof obj.sourceFileName === 'string' ? obj.sourceFileName : 'document',
      docTitle: typeof obj.docTitle === 'string' ? obj.docTitle : 'Document',
      docFingerprint: typeof obj.docFingerprint === 'string' ? obj.docFingerprint : '',
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : '',
      comments: cleanComments,
    },
  };
}

/** Checks whether the imported HTML came from the currently open Markdown file. */
export function checkImportSourceMatch(
  payload: ExportedDocumentPayload,
  currentPath: string,
  currentMarkdown: string
): ImportSourceMatch {
  const sourceNorm = normalizeWorkspacePath(payload.sourcePath);
  const currentNorm = normalizeWorkspacePath(currentPath);
  return {
    isSameFile: sourceNorm !== '' && sourceNorm === currentNorm,
    sourcePath: sourceNorm,
    currentPath: currentNorm,
    isModifiedSinceExport:
      Boolean(payload.docFingerprint) &&
      computeDocFingerprint(currentMarkdown) !== payload.docFingerprint,
  };
}

function findBestAnchorBlock(
  exported: ExportedComment,
  contentBlocks: readonly SpecBlock[]
): { block: SpecBlock | null; unanchoredFallback: boolean } {
  if (contentBlocks.length === 0) return { block: null, unanchoredFallback: true };

  const quote = exported.target?.quote?.trim();
  if (quote) {
    const normQuote = normalizeComparableText(quote).toLowerCase();
    // Prefer the exported block index if it still contains the quote.
    if (
      typeof exported.anchorBlockIndex === 'number' &&
      exported.anchorBlockIndex >= 0 &&
      exported.anchorBlockIndex < contentBlocks.length
    ) {
      const candidate = contentBlocks[exported.anchorBlockIndex];
      if (normalizeComparableText(candidate.raw).toLowerCase().includes(normQuote)) {
        return { block: candidate, unanchoredFallback: false };
      }
    }
    const found = contentBlocks.find((b) =>
      normalizeComparableText(b.raw).toLowerCase().includes(normQuote)
    );
    if (found) return { block: found, unanchoredFallback: false };
  }

  if (exported.anchorSnippet) {
    const snippetProbe = normalizeComparableText(exported.anchorSnippet).slice(0, 48).toLowerCase();
    if (snippetProbe.length >= 12) {
      const found = contentBlocks.find((b) =>
        normalizeComparableText(b.raw).toLowerCase().includes(snippetProbe)
      );
      if (found) return { block: found, unanchoredFallback: false };
    }
  }

  if (
    typeof exported.anchorBlockIndex === 'number' &&
    exported.anchorBlockIndex >= 0 &&
    exported.anchorBlockIndex < contentBlocks.length
  ) {
    const candidate = contentBlocks[exported.anchorBlockIndex];
    if (!exported.anchorBlockType || candidate.type === exported.anchorBlockType) {
      return { block: candidate, unanchoredFallback: false };
    }
  }

  if (exported.anchorHeading) {
    const targetHeading = normalizeComparableText(exported.anchorHeading).toLowerCase();
    const headingBlock = contentBlocks.find(
      (b) =>
        b.type === 'heading' &&
        normalizeComparableText(b.raw.replace(/^#{1,6}\s+/, '')).toLowerCase() === targetHeading
    );
    if (headingBlock) return { block: headingBlock, unanchoredFallback: true };
  }

  const firstBody = contentBlocks.find((b) => b.type !== 'frontmatter') ?? contentBlocks[0];
  return { block: firstBody, unanchoredFallback: true };
}

/** Builds a deterministic, idempotent merge plan comparing HTML comments against the current Markdown. */
export function planHtmlCommentImport(
  currentMarkdown: string,
  payload: ExportedDocumentPayload
): HtmlCommentImportPlan {
  const blocks = parseSpecBlocks(currentMarkdown);
  const existingComments = extractDocumentComments(blocks);
  const contentBlocks = blocks.filter((b) => b.type !== 'htmlComment');

  const existingById = new Map<string, SpecCommentItem>();
  for (const c of existingComments) {
    if (c.id) existingById.set(c.id, c);
  }

  const newComments: PlannedNewComment[] = [];
  const updates: PlannedCommentUpdate[] = [];
  let unchangedCount = 0;
  let unanchoredCount = 0;

  for (const exported of payload.comments) {
    const authoredText = formatAuthoredText(exported.text, exported.author);
    const authoredReplies = exported.replies
      .map((r) => formatAuthoredText(r.text, r.author))
      .filter(Boolean);

    const existing = exported.id ? existingById.get(exported.id) : undefined;
    if (existing) {
      const existingReplySet = new Set(existing.replies.map((r) => normalizeComparableText(r)));
      const addedReplies = authoredReplies.filter(
        (r) => !existingReplySet.has(normalizeComparableText(r))
      );
      const nextStatus = exported.status !== existing.status ? exported.status : undefined;

      if (addedReplies.length === 0 && !nextStatus) {
        unchangedCount += 1;
      } else {
        updates.push({
          commentId: existing.id || exported.id,
          commentBlockId: existing.blockId,
          existing,
          addedReplies,
          nextStatus,
        });
      }
      continue;
    }

    const anchor = findBestAnchorBlock(exported, contentBlocks);
    if (anchor.unanchoredFallback) unanchoredCount += 1;
    newComments.push({
      exported,
      id: exported.id || createCommentId(),
      authoredText,
      authoredReplies,
      targetBlockStartLine: anchor.block ? anchor.block.startLine : 1,
      targetHeading: exported.anchorHeading,
      unanchoredFallback: anchor.unanchoredFallback,
    });
  }

  return {
    newComments,
    updates,
    unchangedCount,
    unanchoredCount,
    hasChanges: newComments.length > 0 || updates.length > 0,
  };
}

/** What an import would change, without the line numbers. */
function importPlanSignature(plan: HtmlCommentImportPlan): string {
  return JSON.stringify([
    plan.newComments.map((c) => [c.id, c.authoredText, c.authoredReplies, c.exported.status, c.unanchoredFallback]),
    plan.updates.map((u) => [u.commentId, u.addedReplies, u.nextStatus ?? null]),
  ]);
}

/**
 * Plans the import again from the text as it is now (line numbers may have moved while a dialog was
 * open). Returns null when it would no longer do what `shown` described.
 */
export function rebuildHtmlCommentImport(
  shown: HtmlCommentImportPlan,
  currentMarkdown: string,
  payload: ExportedDocumentPayload
): HtmlCommentImportPlan | null {
  const next = planHtmlCommentImport(currentMarkdown, payload);
  return importPlanSignature(next) === importPlanSignature(shown) ? next : null;
}

/** Applies a planned HTML comment import using clean line splices (preserving untouched lines). */
export function applyHtmlCommentImport(
  currentMarkdown: string,
  plan: HtmlCommentImportPlan
): ApplyHtmlCommentImportResult {
  let nextMd = currentMarkdown;
  const importedItemsForChat: ImportedChatItem[] = [];

  // 1. Insert new comments first in descending line order against the base line numbers.
  if (plan.newComments.length > 0) {
    const eol = nextMd.includes('\r\n') ? '\r\n' : '\n';
    const lines = nextMd.split(/\r\n|\n/);
    const sortedNew = [...plan.newComments].sort(
      (a, b) => b.targetBlockStartLine - a.targetBlockStartLine
    );

    for (const item of sortedNew) {
      const parsedComment: ParsedComment = {
        id: item.id,
        status: item.exported.status,
        text: item.authoredText,
        replies: item.authoredReplies,
        target: item.unanchoredFallback ? { kind: 'block' } : item.exported.target,
      };
      const serialized = serializeCommentMarkdown(parsedComment);
      const insertIdx = Math.max(0, Math.min(lines.length, item.targetBlockStartLine - 1));
      const blockLines = serialized.split('\n');
      const toInsert = insertIdx > 0 && lines[insertIdx - 1].trim() !== ''
        ? ['', ...blockLines, '']
        : [...blockLines, ''];
      lines.splice(insertIdx, 0, ...toInsert);

      importedItemsForChat.push({
        kind: 'new',
        line: item.targetBlockStartLine,
        text: item.authoredText,
        quote: item.exported.target?.quote,
        author: item.exported.author,
      });
    }

    nextMd = lines.join(eol);
  }

  // 2. Apply updates to existing comments second (re-resolves each blockId live by comment id).
  for (const upd of plan.updates) {
    const currentBlocks = parseSpecBlocks(nextMd);
    const live = extractDocumentComments(currentBlocks).find((c) => c.id === upd.commentId);
    if (!live) continue;

    let blockId = live.blockId;
    for (const reply of upd.addedReplies) {
      nextMd = addReplyInMarkdown(nextMd, blockId, reply);
      const refreshed = extractDocumentComments(parseSpecBlocks(nextMd)).find(
        (c) => c.id === upd.commentId
      );
      if (refreshed) blockId = refreshed.blockId;
      importedItemsForChat.push({
        kind: 'reply',
        line: live.targetLineRange?.startLine ?? live.startLine,
        text: reply,
        quote: live.target?.quote,
      });
    }

    if (upd.nextStatus) {
      nextMd = setCommentStatusInMarkdown(nextMd, blockId, upd.nextStatus);
      importedItemsForChat.push({
        kind: 'status',
        line: live.targetLineRange?.startLine ?? live.startLine,
        text: `Marked comment "${live.text.slice(0, 80)}" as ${upd.nextStatus}.`,
        quote: live.target?.quote,
      });
    }
  }

  return {
    markdown: nextMd,
    importedItemsForChat,
  };
}

/** Formats imported HTML review comments into an actionable Chat message with @path:Lxx citations. */
export function formatImportedCommentsForChat(
  sourcePath: string,
  items: readonly ImportedChatItem[]
): string {
  const cleanPath = normalizeWorkspacePath(sourcePath);
  const header = `Please help review and resolve these imported HTML review comments for @${cleanPath}:`;
  const bullets = items.map((item, idx) => {
    const loc = `@${cleanPath}:L${item.line}`;
    const quotePart = item.quote ? ` (on "${item.quote.slice(0, 80)}")` : '';
    const prefix =
      item.kind === 'reply' ? 'Reply' : item.kind === 'status' ? 'Status update' : 'Comment';
    return `${idx + 1}. ${loc}${quotePart} — ${prefix}: ${item.text}`;
  });
  return `${header}\n\n${bullets.join('\n')}`;
}
