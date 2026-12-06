import type { ReviewNote, ReviewNoteKind } from '../markdown/reviewNotes.ts';

/**
 * What one spec browser tab remembers so it can come back exactly as the user left it.
 * The VS Code host destroys a hidden tab's page and reloads it on return; the page saves this
 * object through the host (`saveViewState`) and reads it back at startup (`getViewState`).
 * Undo and redo history is not part of it.
 */
export interface ViewState {
  v: 1;
  /** Open file; '' means the home page. */
  path: string;
  /** Heading the page was asked to scroll to and had not reached yet. */
  heading?: string;
  /** Unsaved edits of the open file, with the disk text they were made on. */
  dirty?: { text: string; baseText: string; reviewInSync?: boolean; reviewedText?: string };
  review?: { active: boolean; notes: ReviewNote[]; snipSeq: number };
  /** Layout details. They only apply while the text they were taken on is still what is shown. */
  layout?: {
    textHash: string;
    scroll?: { blockId: string; offset: number; y: number };
    collapsed: string[];
    details: string[];
    raw: boolean;
  };
}

export interface ViewStateInput {
  path: string;
  heading?: string | null;
  isDirty: boolean;
  currentText: string;
  savedText: string;
  reviewInSync?: boolean;
  reviewedText?: string;
  review: { active: boolean; notes: readonly ReviewNote[]; snipSeq: number };
  scroll: { blockId: string; offset: number; y: number } | null;
  collapsed: Iterable<string>;
  details: Iterable<string>;
  raw: boolean;
}

/** Short fingerprint of a text (djb2): enough to tell "same file text" from "changed". */
export function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

export function buildViewState(input: ViewStateInput): ViewState {
  const state: ViewState = { v: 1, path: input.path };
  if (!input.path) return state; // home page: only "home was open"
  if (input.heading) state.heading = input.heading;
  if (input.isDirty && input.currentText !== input.savedText) {
    state.dirty = {
      text: input.currentText,
      baseText: input.savedText,
      ...(typeof input.reviewInSync === 'boolean' ? { reviewInSync: input.reviewInSync } : {}),
      ...(input.reviewInSync === false && typeof input.reviewedText === 'string'
        ? { reviewedText: input.reviewedText }
        : {}),
    };
  }
  if (input.review.active) {
    state.review = {
      active: true,
      notes: input.review.notes.map((n) => ({ ...n })),
      snipSeq: input.review.snipSeq,
    };
  }
  state.layout = {
    textHash: hashText(input.currentText),
    ...(input.scroll ? { scroll: input.scroll } : {}),
    collapsed: [...input.collapsed],
    details: [...input.details],
    raw: input.raw,
  };
  return state;
}

const NOTE_KINDS: readonly ReviewNoteKind[] = ['text', 'table', 'block', 'file', 'snip'];

const isString = (v: unknown): v is string => typeof v === 'string';
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);

function parseNote(raw: unknown): ReviewNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const n = raw as Record<string, unknown>;
  if (!isString(n.id) || !isString(n.path) || !isString(n.snippet) || !isString(n.comment)) return null;
  if (!NOTE_KINDS.includes(n.kind as ReviewNoteKind)) return null;
  const note: ReviewNote = {
    id: n.id,
    path: n.path,
    kind: n.kind as ReviewNoteKind,
    snippet: n.snippet,
    comment: n.comment,
  };
  if (isFiniteNumber(n.startLine)) note.startLine = n.startLine;
  if (isFiniteNumber(n.endLine)) note.endLine = n.endLine;
  if (isString(n.tableHeaderMd)) note.tableHeaderMd = n.tableHeaderMd;
  if (isString(n.context)) note.context = n.context;
  if (isString(n.itemLabel)) note.itemLabel = n.itemLabel;
  if (isString(n.snipPath)) note.snipPath = n.snipPath;
  const r = n.region as Record<string, unknown> | undefined;
  if (r && isFiniteNumber(r.x) && isFiniteNumber(r.y) && isFiniteNumber(r.width) && isFiniteNumber(r.height)) {
    note.region = { x: r.x, y: r.y, width: r.width, height: r.height };
  }
  return note;
}

/** Reads saved state defensively: unknown versions are ignored, and a wrongly typed field is dropped alone. */
export function parseViewState(raw: unknown): ViewState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (s.v !== 1 || !isString(s.path)) return null;
  const state: ViewState = { v: 1, path: s.path };
  if (!s.path) return state;
  if (isString(s.heading) && s.heading) state.heading = s.heading;

  const d = s.dirty as Record<string, unknown> | undefined;
  if (d && isString(d.text) && isString(d.baseText)) {
    state.dirty = {
      text: d.text,
      baseText: d.baseText,
      ...(typeof d.reviewInSync === 'boolean' ? { reviewInSync: d.reviewInSync } : {}),
      ...(isString(d.reviewedText) ? { reviewedText: d.reviewedText } : {}),
    };
  }

  const r = s.review as Record<string, unknown> | undefined;
  if (r && r.active === true && Array.isArray(r.notes)) {
    const notes = r.notes.map(parseNote).filter((n): n is ReviewNote => n !== null);
    state.review = {
      active: true,
      notes,
      snipSeq: isFiniteNumber(r.snipSeq) && r.snipSeq >= 0 ? Math.floor(r.snipSeq) : 0,
    };
  }

  const l = s.layout as Record<string, unknown> | undefined;
  if (l && isString(l.textHash)) {
    const layout: NonNullable<ViewState['layout']> = {
      textHash: l.textHash,
      collapsed: isStringArray(l.collapsed) ? l.collapsed : [],
      details: isStringArray(l.details) ? l.details : [],
      raw: l.raw === true,
    };
    const sc = l.scroll as Record<string, unknown> | undefined;
    if (sc && isString(sc.blockId) && isFiniteNumber(sc.offset) && isFiniteNumber(sc.y)) {
      layout.scroll = { blockId: sc.blockId, offset: sc.offset, y: sc.y };
    }
    state.layout = layout;
  }
  return state;
}

export type DirtyRestore =
  | { kind: 'none' }
  /** Disk still has the text the edits were made on: the edits come back as the unsaved buffer. */
  | { kind: 'reapply'; text: string; reviewInSync?: boolean; reviewedText?: string }
  /** Disk changed while the tab was hidden: treat it as an outside change that just arrived. */
  | { kind: 'conflict'; text: string; baseText: string; diskText: string; reviewInSync?: boolean; reviewedText?: string };

/**
 * Decides what to do with saved unsaved edits once the file has been read again from disk.
 * `movedFile`: the edits were saved under another path (the file was moved while the tab was
 * hidden). They only come back when the disk text is exactly the one they were made on; anything
 * else may be a different file, so the edits are not applied (never offer to overwrite it).
 */
export function decideDirtyRestore(
  state: ViewState | null,
  path: string,
  diskText: string,
  movedFile = false
): DirtyRestore {
  const d = state?.dirty;
  if (!state || !d || state.path !== path) return { kind: 'none' };
  if (d.text === d.baseText || d.text === diskText) return { kind: 'none' }; // nothing left to protect
  const reviewMeta = {
    ...(typeof d.reviewInSync === 'boolean' ? { reviewInSync: d.reviewInSync } : {}),
    ...(typeof d.reviewedText === 'string' ? { reviewedText: d.reviewedText } : {}),
  };
  if (diskText === d.baseText) return { kind: 'reapply', text: d.text, ...reviewMeta };
  if (movedFile) return { kind: 'none' };
  return { kind: 'conflict', text: d.text, baseText: d.baseText, diskText, ...reviewMeta };
}

/** Scroll, folds and raw mode only come back when the text is the one they were taken on. */
export function layoutFor(state: ViewState | null, path: string, shownText: string): ViewState['layout'] | null {
  if (!state || state.path !== path || !state.layout) return null;
  return state.layout.textHash === hashText(shownText) ? state.layout : null;
}
