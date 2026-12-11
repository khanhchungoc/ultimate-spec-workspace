import type { CommentStatus, CommentTarget } from '../markdown/comments.ts';

export const EXPORT_PAYLOAD_VERSION = 1;
export const EXPORT_PAYLOAD_SCRIPT_ID = 'sb-export-data';
export const EXPORT_GENERATOR_ID = 'ultimate-spec-browser';

export interface ExportedReply {
  text: string;
  author?: string;
}

export interface ExportedComment {
  id: string;
  status: CommentStatus;
  text: string;
  author?: string;
  replies: ExportedReply[];
  target?: CommentTarget;
  /** 0-based index among rendered non-comment blocks at export time. */
  anchorBlockIndex?: number;
  /** Nearest preceding heading text, used as fallback anchor on import. */
  anchorHeading?: string;
  /** Short leading text of the anchored block, used to match blocks if lines shifted. */
  anchorSnippet?: string;
  /** Markdown block type at export time (e.g. 'paragraph', 'table', 'code'). */
  anchorBlockType?: string;
}

export interface ExportedDocumentPayload {
  version: typeof EXPORT_PAYLOAD_VERSION;
  generator: typeof EXPORT_GENERATOR_ID;
  /** Workspace-relative path of the exported Markdown file (e.g. "specs/checkout.md"). */
  sourcePath: string;
  /** Base filename without extension (e.g. "checkout"). */
  sourceFileName: string;
  /** Human-readable title shown in the export header. */
  docTitle: string;
  /** Deterministic fingerprint of the source Markdown at export time. */
  docFingerprint: string;
  /** ISO-8601 export timestamp. */
  exportedAt: string;
  comments: ExportedComment[];
}

/** Deterministic FNV-1a 32-bit hex fingerprint for detecting source edits between export and import. */
export function computeDocFingerprint(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Extracts the base filename without path or .md/.markdown extension. */
export function extractBaseFileName(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').trim();
  const base = normalized.split('/').pop() || 'document';
  const stripped = base.replace(/\.(md|markdown)$/i, '').trim();
  return stripped || 'document';
}

/** Sanitizes a filename segment (lowercase-friendly, safe on Windows/macOS/Linux). */
export function sanitizeFilenameSegment(input: string, fallback: string): string {
  const cleaned = input
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return cleaned.slice(0, 60) || fallback;
}

/** Formats local date and time as YYYYMMDD-HHmm. */
export function formatDateTimeStamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}${mm}${dd}-${hh}${min}`;
}

/** Builds `<original-file-name>-<reviewer-name>-<YYYYMMDD-HHmm>.html`. */
export function buildSavedHtmlFilename(
  originalBaseName: string,
  reviewerName: string,
  now: Date = new Date()
): string {
  const filePart = sanitizeFilenameSegment(originalBaseName, 'document');
  const userPart = sanitizeFilenameSegment(reviewerName, 'reviewer');
  const stamp = formatDateTimeStamp(now);
  return `${filePart}-${userPart}-${stamp}.html`;
}

/** Escapes JSON so it cannot break out of a `<script type="application/json">` tag. */
export function escapeJsonForScriptTag(json: string): string {
  return json
    .replace(/<\//g, '<\\/')
    .replace(/<!--/g, '<\\!--')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Formats an author-stamped comment or reply body for clean display and Markdown storage. */
export function formatAuthoredText(text: string, author?: string): string {
  const trimmed = text.trim();
  const cleanAuthor = author?.trim();
  if (!cleanAuthor) return trimmed;
  // Avoid double-prefixing if the text already starts with `[Author]`.
  const prefix = `[${cleanAuthor}]`;
  if (trimmed.startsWith(`${prefix} `) || trimmed === prefix) {
    return trimmed;
  }
  return `${prefix} ${trimmed}`;
}

/** Parses an optional `[Author] text` prefix back into `{ author, text }`. */
export function parseAuthoredText(raw: string): { author?: string; text: string } {
  const trimmed = raw.trim();
  const m = trimmed.match(/^\[([^\[\]\r\n]{1,60})\]\s+([\s\S]+)$/);
  if (!m) return { text: trimmed };
  return { author: m[1].trim(), text: m[2].trim() };
}
