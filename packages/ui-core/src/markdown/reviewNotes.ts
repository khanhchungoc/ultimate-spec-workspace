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

function formatReviewNoteDetail(note: ReviewNote): string {
  let linePart = '';
  if (note.kind !== 'file' && note.startLine !== undefined) {
    linePart = `L${note.startLine}`;
    if (note.endLine !== undefined && note.endLine !== note.startLine) linePart += `-L${note.endLine}`;
  }
  const extras: string[] = [];
  if (note.itemLabel) extras.push(note.itemLabel);
  if (note.context) extras.push(note.context);
  if (note.kind === 'snip' && note.region) {
    const r = note.region;
    extras.push(`region x=${r.x} y=${r.y} w=${r.width} h=${r.height}`);
  }
  if (linePart && extras.length) return `${linePart} (${extras.join(', ')})`;
  if (linePart) return linePart;
  if (extras.length) return extras.join(', ');
  if (note.kind === 'file') return 'Whole file';
  if (note.kind === 'snip') return 'Snip';
  return `@${normalizePath(note.path)}`;
}

function formatNote(note: ReviewNote, index: number): string {
  const lines = [`${index + 1}. ${formatReviewNoteDetail(note)}`];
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

export interface ReviewNoteGroupPart {
  path: string;
  header: string;
  items: Array<{ id: string; text: string }>;
}

/** The copied text in pieces: a header line plus file-path groups (the tray shows each note with its own delete button). */
export function formatReviewNoteParts(notes: readonly ReviewNote[]): {
  header: string;
  groups: ReviewNoteGroupPart[];
  items: Array<{ id: string; text: string }>;
} {
  if (notes.length === 0) return { header: '', groups: [], items: [] };
  const byPath = new Map<string, ReviewNote[]>();
  for (const note of notes) {
    const p = normalizePath(note.path);
    const bucket = byPath.get(p);
    if (bucket) bucket.push(note);
    else byPath.set(p, [note]);
  }
  const files = byPath.size;
  const header = `Cited for chat (${notes.length} ${notes.length === 1 ? 'item' : 'items'}, ${files} ${files === 1 ? 'file' : 'files'})`;
  let index = 0;
  const groups: ReviewNoteGroupPart[] = [];
  const items: Array<{ id: string; text: string }> = [];
  for (const [path, groupNotes] of byPath) {
    const groupItems = groupNotes.map((n) => ({ id: n.id, text: formatNote(n, index++) }));
    groups.push({ path, header: `@${path}`, items: groupItems });
    items.push(...groupItems);
  }
  return { header, groups, items };
}

export function formatReviewNotesForChat(notes: readonly ReviewNote[]): string {
  const { header, groups } = formatReviewNoteParts(notes);
  if (!header) return '';
  const sections = groups.map((g) => [g.header, g.items.map((i) => i.text).join('\n\n')].join('\n'));
  return [header, ...sections].join('\n\n');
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
