import { deleteBlockLines, spliceBlockLines, type SpecBlock } from '../markdown/parser.ts';

/**
 * Lists are compared bullet by bullet. For the alignment, each list block is split into units:
 * a top-level item with its sub-items. Changed units of one list are shown in one diff entry.
 */
export interface ListRow {
  rowIndex: number;
  kind: 'unchanged' | 'modified' | 'added' | 'removed';
  oldUnit?: SpecBlock;
  newUnit?: SpecBlock;
}

export interface BlockUnits {
  units: SpecBlock[];
  /** `owners[i]` is the document block that `units[i]` is part of. */
  owners: SpecBlock[];
}

export type UnitStep =
  | { kind: 'pair'; oldIdx: number; newIdx: number }
  | { kind: 'removed'; oldIdx: number }
  | { kind: 'added'; newIdx: number };

export interface ListGroup {
  stepIdx: number;
  lastStepIdx: number;
  oldBlock?: SpecBlock;
  newBlock?: SpecBlock;
  rows: ListRow[];
}

const MARKER_RE = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;

function splitListItems(block: SpecBlock): SpecBlock[] {
  const lines = block.raw.replace(/\r\n/g, '\n').split('\n');
  const first = MARKER_RE.exec(lines[0] ?? '');
  if (!first) return [block];
  // A marker left of the first item's text is a sibling; one at or right of it is a sub-item.
  const contentColumn = first[0].length;
  const starts = lines.flatMap((line, i) => {
    const m = MARKER_RE.exec(line);
    return m && m[1].length < contentColumn ? [i] : [];
  });
  return starts.map((start, k) => {
    let end = (starts[k + 1] ?? lines.length) - 1;
    while (end > start && lines[end].trim() === '') end--;
    return {
      id: `${block.id}~${k}`,
      type: 'list',
      startLine: block.startLine + start,
      endLine: block.startLine + end,
      raw: lines.slice(start, end + 1).join('\n'),
    };
  });
}

export function expandListItems(blocks: SpecBlock[]): BlockUnits {
  const units: SpecBlock[] = [];
  const owners: SpecBlock[] = [];
  for (const block of blocks) {
    for (const unit of block.type === 'list' ? splitListItems(block) : [block]) {
      units.push(unit);
      owners.push(block);
    }
  }
  return { units, owners };
}

/** The item text without its first marker, so that the marker does not count as a shared word. */
export function listItemBody(raw: string): string {
  return raw.replace(MARKER_RE, '');
}

/** Equal apart from the numbers of a numbered list, which change when an item moves up or down. */
export function sameListItem(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/^([ \t]*)\d{1,9}([.)])/gm, '$1#$2');
  return norm(a) === norm(b);
}

/** The new list that a removed item is shown in, or undefined when its whole list is gone. */
function hostOfRemoved(steps: UnitStep[], at: number, old: BlockUnits, now: BlockUnits): SpecBlock | undefined {
  const list = old.owners[(steps[at] as { oldIdx: number }).oldIdx];
  const walk = (dir: 1 | -1, match: (s: UnitStep) => SpecBlock | undefined, adjacentOnly: boolean) => {
    for (let i = at + dir; i >= 0 && i < steps.length; i += dir) {
      const found = match(steps[i]);
      if (found) return found;
      if (adjacentOnly && steps[i].kind !== 'removed') return undefined;
    }
    return undefined;
  };
  const paired = (s: UnitStep) => (s.kind === 'pair' && old.owners[s.oldIdx] === list ? now.owners[s.newIdx] : undefined);
  const added = (s: UnitStep) =>
    s.kind === 'added' && now.units[s.newIdx].type === 'list' ? now.owners[s.newIdx] : undefined;
  return walk(-1, paired, false) ?? walk(1, paired, false) ?? walk(-1, added, true) ?? walk(1, added, true);
}

export function groupListSteps(
  steps: UnitStep[],
  old: BlockUnits,
  now: BlockUnits,
  wordDiff: (a: string, b: string) => unknown
): ListGroup[] {
  const groups = new Map<SpecBlock, ListGroup>();
  steps.forEach((step, stepIdx) => {
    const oldUnit = step.kind === 'added' ? undefined : old.units[step.oldIdx];
    const newUnit = step.kind === 'removed' ? undefined : now.units[step.newIdx];
    if ((newUnit ?? oldUnit)!.type !== 'list') return;
    const newBlock = step.kind === 'removed' ? hostOfRemoved(steps, stepIdx, old, now) : now.owners[step.newIdx];
    const key = newBlock ?? old.owners[(step as { oldIdx: number }).oldIdx];
    let group = groups.get(key);
    if (!group) {
      group = { stepIdx, lastStepIdx: stepIdx, newBlock, rows: [] };
      groups.set(key, group);
    }
    group.lastStepIdx = stepIdx;
    if (step.kind !== 'added') group.oldBlock ??= old.owners[step.oldIdx];
    const kind =
      step.kind !== 'pair' ? step.kind : sameListItem(oldUnit!.raw, newUnit!.raw) ? 'unchanged' : 'modified';
    group.rows.push({
      rowIndex: group.rows.length,
      kind,
      oldUnit,
      newUnit,
      ...(kind === 'modified' ? { wordTokens: wordDiff(oldUnit!.raw, newUnit!.raw) } : {}),
    });
  });
  return [...groups.values()].filter((g) => g.rows.some((r) => r.kind !== 'unchanged'));
}

export interface ListApplyContext {
  steps: UnitStep[];
  old: BlockUnits;
  now: BlockUnits;
  /** Puts `raw` in the target as a block of its own, between the blocks around the given step. */
  insertApart: (targetMd: string, raw: string, step: number) => string;
}

/**
 * Writes the rows into one side and changes only the lines of those items:
 * `accept` writes into the reviewed copy, `reject` into the current document.
 */
export function applyListRows(targetMd: string, rows: ListRow[], mode: 'accept' | 'reject', ctx: ListApplyContext): string {
  const accept = mode === 'accept';
  const source = accept ? ctx.now : ctx.old;
  const counterparts = new Map<number, SpecBlock>();
  for (const s of ctx.steps) {
    if (s.kind !== 'pair') continue;
    counterparts.set(accept ? s.newIdx : s.oldIdx, (accept ? ctx.old : ctx.now).units[accept ? s.oldIdx : s.newIdx]);
  }
  const eol = targetMd.includes('\r\n') ? '\r\n' : '\n';
  const insertLines = (md: string, at: number, added: string[]) => {
    const lines = md.split(/\r?\n/);
    lines.splice(at, 0, ...added);
    return lines.join(eol);
  };
  const theirsOf = (r: ListRow) => (accept ? r.newUnit : r.oldUnit);
  const selected = new Set(rows.map(theirsOf));
  const wholeListsDone = new Set<SpecBlock>();
  let out = targetMd;
  for (const row of [...rows].reverse()) {
    const mine = accept ? row.oldUnit : row.newUnit;
    const theirs = theirsOf(row);
    if (mine && theirs) {
      if (row.kind !== 'unchanged') out = spliceBlockLines(out, mine.startLine, mine.endLine, theirs.raw);
      continue;
    }
    if (mine) {
      out = deleteBlockLines(out, mine.startLine, mine.endLine);
      continue;
    }
    if (!theirs) continue;
    const i = source.units.indexOf(theirs);
    const list = source.owners[i];
    const siblings = source.units.filter((_, j) => source.owners[j] === list);
    const gap = siblings.some((u, k) => k > 0 && u.startLine - siblings[k - 1].endLine > 1) ? [''] : [];
    const raw = theirs.raw.split('\n');
    const nearest = (dir: 1 | -1) => {
      for (let j = i + dir; source.owners[j] === list; j += dir) {
        const found = counterparts.get(j);
        if (found) return found;
      }
      return undefined;
    };
    const prev = nearest(-1);
    const next = prev ? undefined : nearest(1);
    if (prev) out = insertLines(out, prev.endLine, [...gap, ...raw]);
    else if (next) out = insertLines(out, next.startLine - 1, [...raw, ...gap]);
    else {
      // No item of this list is on the target side: add the list, or only this item, as a new block.
      const whole = siblings.every((u) => selected.has(u));
      if (whole && wholeListsDone.has(list)) continue;
      wholeListsDone.add(list);
      const step = ctx.steps.findIndex((s) => (accept ? 'newIdx' in s && s.newIdx === i : 'oldIdx' in s && s.oldIdx === i));
      out = ctx.insertApart(out, whole ? list.raw : theirs.raw, step);
    }
  }
  return out;
}
