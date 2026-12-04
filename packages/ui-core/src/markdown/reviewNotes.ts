export type ReviewNoteKind = 'text' | 'table' | 'block' | 'file' | 'snip';

export interface ReviewNote {
  id: string;
  path: string;
  kind: ReviewNoteKind;
  startLine?: number;
  endLine?: number;
  snippet: string;
  tableHeaderMd?: string;
  context?: string;
  /** Diagram item display text, e.g. `node "Approve order", id n12`. */
  itemLabel?: string;
  /** Relative path of the saved snip PNG; undefined when it could not be saved. */
  snipPath?: string;
  /** Snip region in pixels of the source image / visible diagram. */
  region?: { x: number; y: number; width: number; height: number };
  comment: string;
}

const MAX_SNIPPET_LINES = 30;
let idCounter = 0;

export function createReviewNoteId(): string {
  idCounter += 1;
  return `rn-${idCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

export function addReviewNote(notes: readonly ReviewNote[], note: ReviewNote): ReviewNote[] {
  return [...notes, note];
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/');
}

export function formatReviewNoteLocation(note: ReviewNote): string {
  let loc = `@${normalizePath(note.path)}`;
  if (note.kind !== 'file' && note.startLine !== undefined) {
    loc += `:L${note.startLine}`;
    if (note.endLine !== undefined && note.endLine !== note.startLine) loc += `-L${note.endLine}`;
  }
  const extras: string[] = [];
  if (note.itemLabel) extras.push(note.itemLabel);
  if (note.context) extras.push(note.context);
  if (note.kind === 'snip' && note.region) {
    const r = note.region;
    extras.push(`region x=${r.x} y=${r.y} w=${r.width} h=${r.height}`);
  }
  if (extras.length) loc += ` (${extras.join(', ')})`;
  return loc;
}

function formatNote(note: ReviewNote, index: number): string {
  const lines = [`${index + 1}. ${formatReviewNoteLocation(note)}`];
  const isTable = note.kind === 'table';
  if (note.kind === 'snip') {
    lines.push(
      note.snipPath
        ? `   Snip: @${normalizePath(note.snipPath)}`
        : '   Snip: not saved — copy it from the review tray and paste it separately'
    );
  } else if (note.kind !== 'file') {
    if (isTable && note.tableHeaderMd) {
      for (const l of note.tableHeaderMd.trim().split(/\r?\n/)) lines.push(`   ${l}`);
    }
    const snippet = note.snippet.trim();
    if (snippet) {
      const all = snippet.split(/\r?\n/);
      const shown = all.slice(0, MAX_SNIPPET_LINES);
      for (const l of shown) {
        lines.push(isTable ? `   ${l}` : l === '' ? '   >' : `   > ${l}`);
      }
      if (all.length > shown.length) {
        const more = `… (${all.length - shown.length} more lines)`;
        lines.push(isTable ? `   ${more}` : `   > ${more}`);
      }
    }
  }
  if (note.comment.trim() !== '') {
    const [first, ...rest] = note.comment.trim().split(/\r?\n/);
    lines.push(`   Note: ${first}`);
    for (const l of rest) lines.push(`   ${l}`);
  }
  return lines.join('\n');
}

/** The copied text in pieces: a header line plus one block per note (the tray shows each with its own delete button). */
export function formatReviewNoteParts(notes: readonly ReviewNote[]): {
  header: string;
  items: Array<{ id: string; text: string }>;
} {
  if (notes.length === 0) return { header: '', items: [] };
  const files = new Set(notes.map((n) => normalizePath(n.path))).size;
  const header = `Cited for chat (${notes.length} ${notes.length === 1 ? 'item' : 'items'}, ${files} ${files === 1 ? 'file' : 'files'})`;
  return { header, items: notes.map((n, i) => ({ id: n.id, text: formatNote(n, i) })) };
}

export function formatReviewNotesForChat(notes: readonly ReviewNote[]): string {
  const { header, items } = formatReviewNoteParts(notes);
  return header ? [header, ...items.map((i) => i.text)].join('\n\n') : '';
}

/** Notes per normalised file path (drives the file browser count badges). */
export function countReviewNotesByPath(notes: readonly ReviewNote[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const n of notes) {
    const p = normalizePath(n.path);
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return counts;
}
