/**
 * Pure helpers for handling edits made to a Markdown file outside the editor
 * (AI agents, other tools): line-range 3-way merge, detection of removed
 * `table-config` / review comments, and re-anchoring those notes on restore.
 * Nothing here writes to disk; callers decide when text is applied.
 */
import { parseCommentBlockRaw, isSpecCommentRaw } from './comments.ts';
import { parseTableConfigComment } from './tableCells.ts';
import { parseSpecBlocks, type SpecBlock } from './parser.ts';

/* ------------------------------------------------------------------ */
/* Line-range 3-way merge                                              */
/* ------------------------------------------------------------------ */

interface LineHunk {
  baseStart: number; // inclusive
  baseEnd: number; // exclusive
  lines: string[];
}

// Above this many LCS cells we do not try to merge automatically.
const MAX_LCS_CELLS = 4_000_000;

function diffHunks(base: string[], next: string[]): LineHunk[] | null {
  let head = 0;
  while (head < base.length && head < next.length && base[head] === next[head]) head += 1;
  let tail = 0;
  while (
    tail < base.length - head &&
    tail < next.length - head &&
    base[base.length - 1 - tail] === next[next.length - 1 - tail]
  ) {
    tail += 1;
  }
  const a = base.slice(head, base.length - tail);
  const b = next.slice(head, next.length - tail);
  if (a.length === 0 && b.length === 0) return [];
  if ((a.length + 1) * (b.length + 1) > MAX_LCS_CELLS) return null;

  const w = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * w + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }

  const hunks: LineHunk[] = [];
  let i = 0;
  let j = 0;
  let open: LineHunk | null = null;
  const close = () => {
    if (open) hunks.push(open);
    open = null;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      close();
      i += 1;
      j += 1;
    } else if (j < b.length && (i === a.length || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) {
      open ??= { baseStart: head + i, baseEnd: head + i, lines: [] };
      open.lines.push(b[j]);
      j += 1;
    } else {
      open ??= { baseStart: head + i, baseEnd: head + i, lines: [] };
      open.baseEnd = head + i + 1;
      i += 1;
    }
  }
  close();
  return hunks;
}

export interface LineChange {
  /** 1-based line in the base text where the change starts. */
  line: number;
  removed: string[];
  added: string[];
}

/** Line-level changes from `base` to `next`, for a plain review list. Null when too large. */
export function describeLineChanges(base: string, next: string): LineChange[] | null {
  const baseLines = base.split(/\r?\n/);
  const hunks = diffHunks(baseLines, next.split(/\r?\n/));
  if (!hunks) return null;
  return hunks.map((h) => ({
    line: h.baseStart + 1,
    removed: baseLines.slice(h.baseStart, h.baseEnd),
    added: h.lines,
  }));
}

/**
 * Merges local (`ours`) and outside (`theirs`) edits made from the same `base`
 * when they touch disjoint line ranges. Returns null when any two changes
 * overlap or touch (or the inputs are too large to check), so the caller must
 * ask the user instead of guessing.
 */
export function mergeLineEdits(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs) return ours;
  if (ours === base) return theirs;
  if (theirs === base) return ours;
  const eol = base.includes('\r\n') || theirs.includes('\r\n') ? '\r\n' : '\n';
  const split = (t: string) => t.split(/\r?\n/);
  const baseLines = split(base);
  const ourHunks = diffHunks(baseLines, split(ours));
  const theirHunks = diffHunks(baseLines, split(theirs));
  if (!ourHunks || !theirHunks) return null;

  for (const o of ourHunks) {
    for (const t of theirHunks) {
      // Touching ranges (and inserts at the same point) count as overlap.
      if (o.baseStart <= t.baseEnd && t.baseStart <= o.baseEnd) return null;
    }
  }

  const all = [...ourHunks, ...theirHunks].sort((x, y) => x.baseStart - y.baseStart);
  const out: string[] = [];
  let cursor = 0;
  for (const h of all) {
    out.push(...baseLines.slice(cursor, h.baseStart), ...h.lines);
    cursor = h.baseEnd;
  }
  out.push(...baseLines.slice(cursor));
  return out.join(eol);
}

/* ------------------------------------------------------------------ */
/* Removed notes (table-config + review comments)                      */
/* ------------------------------------------------------------------ */

export interface RemovedNote {
  kind: 'tableConfig' | 'comment';
  /** Original comment text, exactly as it was in the file. */
  raw: string;
  /** Table notes: header-row signature of the table it sat above. */
  headerSig?: string;
  /** Comment notes: raw text of the block it was anchored to, plus which duplicate it was. */
  anchorRaw?: string;
  anchorOcc?: number;
  quote?: string;
}

function normalizeRaw(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim();
}

/** Stable text signature of a table header row (lowercase, trimmed, joined with `|`). */
export function tableHeaderSignature(headers: string[]): string {
  return headers.map((h) => h.replace(/\s+/g, ' ').trim().toLowerCase()).join('|');
}

function isTableConfigRaw(raw: string): boolean {
  return /^\s*<!--\s*table-config:/i.test(raw);
}

function commentIdentity(raw: string): string {
  const parsed = parseCommentBlockRaw(raw);
  if (!parsed) return normalizeRaw(raw);
  // Status and replies change during normal review, so they are not identity.
  return JSON.stringify([parsed.target ?? null, parsed.text]);
}

interface NoteEntry extends RemovedNote {
  identity: string;
}

function collectNotes(text: string): { notes: NoteEntry[]; blocks: SpecBlock[] } {
  const blocks = parseSpecBlocks(text);
  const notes: NoteEntry[] = [];
  const anchorCount = new Map<string, number>();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type !== 'htmlComment') {
      const key = normalizeRaw(b.raw);
      anchorCount.set(key, (anchorCount.get(key) ?? 0) + 1);
      continue;
    }
    const isConfig = isTableConfigRaw(b.raw);
    if (!isConfig && !isSpecCommentRaw(b.raw)) continue;
    let next = i + 1;
    while (next < blocks.length && blocks[next].type === 'htmlComment') next += 1;
    const target = blocks[next];
    if (isConfig) {
      if (!target || target.type !== 'table' || !target.table) continue;
      // Widths are personal now; a legacy note with only widths is not worth restoring.
      const cfg = parseTableConfigComment(b.raw);
      if (cfg?.freezeCols === undefined && cfg?.freezeRows === undefined) continue;
      const headerSig = tableHeaderSignature(target.table.headers);
      notes.push({
        kind: 'tableConfig',
        raw: b.raw,
        headerSig,
        identity: `config:${headerSig}`,
      });
    } else {
      const parsed = parseCommentBlockRaw(b.raw);
      const anchorRaw = target ? normalizeRaw(target.raw) : undefined;
      notes.push({
        kind: 'comment',
        raw: b.raw,
        anchorRaw,
        anchorOcc: anchorRaw ? (anchorCount.get(anchorRaw) ?? 0) + 1 : undefined,
        quote: parsed?.target?.quote,
        identity: `comment:${commentIdentity(b.raw)}`,
      });
    }
  }
  return { notes, blocks };
}

/**
 * Returns the table settings and review comments present in `oldText` but
 * missing from `newText`, ignoring position. A table-config only counts as
 * removed when its table still exists without any config; a comment counts
 * when no comment with the same target and text remains (status/reply changes
 * are normal edits, not removals).
 */
export function findRemovedNotes(oldText: string, newText: string): RemovedNote[] {
  const before = collectNotes(oldText).notes;
  const after = collectNotes(newText);
  const remaining = new Map<string, number>();
  for (const n of after.notes) remaining.set(n.identity, (remaining.get(n.identity) ?? 0) + 1);
  const tableSigs = new Set<string>();
  for (const b of after.blocks) {
    if (b.type === 'table' && b.table) tableSigs.add(tableHeaderSignature(b.table.headers));
  }
  // A table that kept some other config (e.g. widths changed) was edited, not stripped.
  const removed: RemovedNote[] = [];
  for (const n of before) {
    const left = remaining.get(n.identity) ?? 0;
    if (left > 0) {
      remaining.set(n.identity, left - 1);
      continue;
    }
    if (n.kind === 'tableConfig' && !tableSigs.has(n.headerSig ?? '')) continue;
    const { identity: _identity, ...note } = n;
    removed.push(note);
  }
  return removed;
}

export interface RestoreResult {
  text: string;
  restored: RemovedNote[];
  /** Notes whose target could not be found; the file is not touched for these. */
  orphaned: RemovedNote[];
}

function plainForQuote(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Re-inserts removed notes directly above their original target. Table
 * settings are found by header row; comments by the exact text of the block
 * they were anchored to, or else the one block containing their quote.
 * Notes without a unique target are returned as orphaned and never inserted.
 */
export function restoreNotes(text: string, notes: RemovedNote[]): RestoreResult {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let current = text;
  const restored: RemovedNote[] = [];
  const orphaned: RemovedNote[] = [];

  for (const note of notes) {
    const blocks = parseSpecBlocks(current);
    let insertAt = -1; // 1-based line number to insert at

    const firstOfCommentRun = (idx: number) => {
      let start = idx;
      while (
        start > 0 &&
        blocks[start - 1].type === 'htmlComment' &&
        blocks[start - 1].endLine === blocks[start].startLine - 1
      ) {
        start -= 1;
      }
      return blocks[start].startLine;
    };

    if (note.kind === 'tableConfig') {
      const hits = blocks
        .map((b, i) => ({ b, i }))
        .filter(
          ({ b }) =>
            b.type === 'table' && b.table && tableHeaderSignature(b.table.headers) === note.headerSig
        );
      // Prefer tables that still have no config comment directly above.
      const bare = hits.filter(({ b, i }) => {
        const prev = blocks[i - 1];
        return !(
          prev &&
          prev.type === 'htmlComment' &&
          prev.endLine === b.startLine - 1 &&
          isTableConfigRaw(prev.raw)
        );
      });
      if (bare.length === 1) insertAt = bare[0].b.startLine;
    } else if (note.anchorRaw) {
      const hits = blocks
        .map((b, i) => ({ b, i }))
        .filter(({ b }) => b.type !== 'htmlComment' && normalizeRaw(b.raw) === note.anchorRaw);
      const pick = hits.length === 1 ? hits[0] : hits[(note.anchorOcc ?? 1) - 1];
      if (pick) insertAt = firstOfCommentRun(pick.i);
    }
    if (insertAt < 0 && note.kind === 'comment' && note.quote) {
      const q = plainForQuote(note.quote);
      const hits = blocks
        .map((b, i) => ({ b, i }))
        .filter(({ b }) => b.type !== 'htmlComment' && plainForQuote(b.raw).includes(q));
      if (hits.length === 1) insertAt = firstOfCommentRun(hits[0].i);
    }

    if (insertAt < 0) {
      orphaned.push(note);
      continue;
    }
    const lines = current.split(/\r?\n/);
    lines.splice(insertAt - 1, 0, ...note.raw.replace(/\r\n/g, '\n').split('\n'));
    current = lines.join(eol);
    restored.push(note);
  }
  return { text: current, restored, orphaned };
}

/** Short plain-English summary such as "2 comments and 1 table setting". */
export function describeRemovedNotes(notes: RemovedNote[]): { comments: number; tables: number } {
  return {
    comments: notes.filter((n) => n.kind === 'comment').length,
    tables: notes.filter((n) => n.kind === 'tableConfig').length,
  };
}
