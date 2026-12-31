import {
  deleteBlockLines,
  parseSpecBlocks,
  serializeTableMarkdown,
  spliceBlockLines,
  type SpecBlock,
  type TableData,
} from '../markdown/parser.ts';
import { isGherkinBlock } from '../markdown/gherkin.ts';
import {
  deleteFrontmatterField,
  extractFrontmatterFieldLines,
  parseFrontmatterLineMeta,
  upsertFrontmatterFieldLines,
} from '../markdown/frontmatter.ts';
import { parseYamlFrontmatter } from '../markdown/renderer.ts';
import { parseTableConfigComment } from '../markdown/tableCells.ts';
import {
  applyListRows,
  expandListItems,
  groupListSteps,
  listItemBody,
  sameListItem,
  type ListApplyContext,
  type ListGroup,
  type ListRow,
  type UnitStep,
} from './listDiff.ts';

export type DiffDisplayMode = 'sticky' | 'flash';

export interface WordDiffToken {
  kind: 'equal' | 'add' | 'del';
  text: string;
}

export interface TableColumnDiff {
  colIndex: number;
  kind: 'unchanged' | 'added' | 'removed';
  header: string;
  oldColIdx?: number;
  newColIdx?: number;
}

export interface TableRowDiff {
  rowIndex: number;
  kind: 'unchanged' | 'modified' | 'added' | 'removed';
  key: string;
  /** Modified rows only, when the first-column value itself changed: the old value. */
  oldKey?: string;
  oldRow?: string[];
  newRow?: string[];
  changedCols?: number[];
}

export interface BlockDiffEntry {
  id: string;
  status: 'added' | 'modified' | 'removed';
  oldBlock?: SpecBlock;
  newBlock?: SpecBlock;
  wordTokens?: WordDiffToken[];
  tableDiff?: { headers: string[]; columns?: TableColumnDiff[]; rows: TableRowDiff[] };
  isDiagram?: boolean;
  /** Lists only: one row for each item (with its sub-items); `modified` rows have word tokens. */
  listRows?: Array<ListRow & { wordTokens?: WordDiffToken[] }>;
  /**
   * Removed blocks only: id of the current-document block it stood before, so the page can
   * show it where it used to be. Absent when it stood after the last remaining block.
   */
  beforeNewBlockId?: string;
}

type AlignedStep = UnitStep;

function isDiagramBlock(block: SpecBlock | undefined): boolean {
  if (!block) return false;
  if (block.type === 'htmlDiagram' || block.type === 'diagram') return true;
  return block.type === 'code' && (block.lang ?? '').trim().toLowerCase() === 'mermaid';
}

function lcsPairs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): Array<[number, number]> {
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return [];
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (eq(a[i], b[j])) {
        dp[i * stride + j] = 1 + dp[(i + 1) * stride + (j + 1)];
      } else {
        const down = dp[(i + 1) * stride + j];
        const right = dp[i * stride + (j + 1)];
        dp[i * stride + j] = down >= right ? down : right;
      }
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (eq(a[i], b[j])) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

function tokenizeWords(text: string): string[] {
  return text.split(/(\s+)/).filter((t) => t.length > 0);
}

function nonSpaceWords(text: string): string[] {
  return text.trim().split(/\s+/).filter((t) => t.length > 0);
}

const MAX_LCS_CELLS = 2_000_000;

function trimCommonEdges<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): { start: number; endA: number; endB: number } {
  let start = 0;
  while (start < a.length && start < b.length && eq(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  return { start, endA, endB };
}

function multisetIntersectionCount(a: string[], b: string[]): number {
  const counts = new Map<string, number>();
  for (const t of a) counts.set(t, (counts.get(t) ?? 0) + 1);
  let matched = 0;
  for (const t of b) {
    const c = counts.get(t) ?? 0;
    if (c > 0) {
      counts.set(t, c - 1);
      matched++;
    }
  }
  return matched;
}

function wordSimilarity(a: string, b: string): number {
  const wa = nonSpaceWords(a);
  const wb = nonSpaceWords(b);
  if (wa.length === 0 && wb.length === 0) return 1;
  if (wa.length === 0 || wb.length === 0) return 0;
  const { start, endA, endB } = trimCommonEdges(wa, wb, (x, y) => x === y);
  const common = start + (wa.length - endA);
  const remA = wa.slice(start, endA);
  const remB = wb.slice(start, endB);
  const remMatched =
    remA.length === 0 || remB.length === 0
      ? 0
      : remA.length * remB.length > MAX_LCS_CELLS
        ? multisetIntersectionCount(remA, remB)
        : lcsPairs(remA, remB, (x, y) => x === y).length;
  return (2 * (common + remMatched)) / (wa.length + wb.length);
}

function pushWordToken(out: WordDiffToken[], kind: WordDiffToken['kind'], text: string): void {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.kind === kind) {
    prev.text += text;
  } else {
    out.push({ kind, text });
  }
}

export function computeWordDiff(oldText: string, newText: string): WordDiffToken[] {
  const oldTokens = tokenizeWords(oldText);
  const newTokens = tokenizeWords(newText);
  const { start, endA, endB } = trimCommonEdges(oldTokens, newTokens, (x, y) => x === y);
  const out: WordDiffToken[] = [];

  for (let i = 0; i < start; i++) pushWordToken(out, 'equal', oldTokens[i]);

  const remOld = oldTokens.slice(start, endA);
  const remNew = newTokens.slice(start, endB);
  if (remOld.length * remNew.length > MAX_LCS_CELLS) {
    if (remOld.length > 0) pushWordToken(out, 'del', remOld.join(''));
    if (remNew.length > 0) pushWordToken(out, 'add', remNew.join(''));
  } else {
    const matches = lcsPairs(remOld, remNew, (x, y) => x === y);
    let oi = 0;
    let ni = 0;
    for (const [mo, mn] of matches) {
      while (oi < mo) pushWordToken(out, 'del', remOld[oi++]);
      while (ni < mn) pushWordToken(out, 'add', remNew[ni++]);
      pushWordToken(out, 'equal', remOld[oi]);
      oi++;
      ni++;
    }
    while (oi < remOld.length) pushWordToken(out, 'del', remOld[oi++]);
    while (ni < remNew.length) pushWordToken(out, 'add', remNew[ni++]);
  }

  for (let i = endA; i < oldTokens.length; i++) pushWordToken(out, 'equal', oldTokens[i]);

  return out;
}

function extractTextForWordDiff(block: SpecBlock): string {
  if (block.type === 'heading') {
    return block.raw.replace(/^#{1,6}\s+/, '');
  }
  if (block.type === 'blockquote') {
    return block.raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^>\s?/, ''))
      .join('\n');
  }
  if (block.type === 'code' || block.type === 'frontmatter') {
    return block.value ?? block.raw;
  }
  return block.raw;
}

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase();
}

function alignTableColumns(oldHeaders: string[], newHeaders: string[]): TableColumnDiff[] {
  const normOld = oldHeaders.map(normalizeHeader);
  const normNew = newHeaders.map(normalizeHeader);
  const matches = lcsPairs(normOld, normNew, (a, b) => a === b);

  const raw: Array<Omit<TableColumnDiff, 'colIndex'>> = [];
  let oi = 0;
  let ni = 0;
  for (const [mo, mn] of matches) {
    while (oi < mo) {
      raw.push({ kind: 'removed', header: oldHeaders[oi], oldColIdx: oi });
      oi++;
    }
    while (ni < mn) {
      raw.push({ kind: 'added', header: newHeaders[ni], newColIdx: ni });
      ni++;
    }
    raw.push({ kind: 'unchanged', header: newHeaders[mn], oldColIdx: mo, newColIdx: mn });
    oi++;
    ni++;
  }
  while (oi < oldHeaders.length) {
    raw.push({ kind: 'removed', header: oldHeaders[oi], oldColIdx: oi });
    oi++;
  }
  while (ni < newHeaders.length) {
    raw.push({ kind: 'added', header: newHeaders[ni], newColIdx: ni });
    ni++;
  }
  return raw.map((c, colIndex) => ({ ...c, colIndex }));
}

function projectRowToColumns(
  row: string[],
  columns: TableColumnDiff[],
  side: 'old' | 'new'
): string[] {
  return columns.map((col) => {
    const idx = side === 'old' ? col.oldColIdx : col.newColIdx;
    return idx !== undefined ? (row[idx] ?? '') : '';
  });
}

function sharedColsEqual(a: string[], b: string[], sharedCols: TableColumnDiff[]): boolean {
  return sharedCols.every((col) => (a[col.oldColIdx!] ?? '') === (b[col.newColIdx!] ?? ''));
}

function hasUniqueNonEmptyKeys(keys: string[]): boolean {
  if (keys.some((k) => k.length === 0)) return false;
  return new Set(keys).size === keys.length;
}

function tableOverlapRatio(a: TableData, b: TableData, columns: TableColumnDiff[]): number {
  const sharedCols = columns.filter((c) => c.kind === 'unchanged');
  if (sharedCols.length === 0) return 0;
  if (a.rows.length === 0 && b.rows.length === 0) return 1;
  if (a.rows.length === 0 || b.rows.length === 0) return 0;

  const oldKeyCol = sharedCols[0].oldColIdx!;
  const newKeyCol = sharedCols[0].newColIdx!;
  const aKeys = a.rows.map((r) => (r[oldKeyCol] ?? '').trim());
  const bKeys = b.rows.map((r) => (r[newKeyCol] ?? '').trim());
  if (hasUniqueNonEmptyKeys(aKeys) && hasUniqueNonEmptyKeys(bKeys)) {
    const bSet = new Set(bKeys);
    const shared = aKeys.filter((k) => bSet.has(k)).length;
    return (2 * shared) / (aKeys.length + bKeys.length);
  }
  const matched = lcsPairs(a.rows, b.rows, (r1, r2) => sharedColsEqual(r1, r2, sharedCols)).length;
  return (2 * matched) / (a.rows.length + b.rows.length);
}

function diffTableRows(
  oldTable: TableData,
  newTable: TableData
): { headers: string[]; columns: TableColumnDiff[]; rows: TableRowDiff[] } {
  const columns = alignTableColumns(oldTable.headers, newTable.headers);
  const headers = columns.map((c) => c.header);
  const sharedCols = columns.filter((c) => c.kind === 'unchanged');
  const hasSchemaChanges = columns.some((c) => c.kind !== 'unchanged');

  const oldKeyIdx = sharedCols[0]?.oldColIdx ?? 0;
  const newKeyIdx = sharedCols[0]?.newColIdx ?? 0;

  const oldRows = oldTable.rows;
  const newRows = newTable.rows;
  const oldKeys = oldRows.map((r) => (r[oldKeyIdx] ?? '').trim());
  const newKeys = newRows.map((r) => (r[newKeyIdx] ?? '').trim());
  const canMatchByKey =
    sharedCols.length > 0 && hasUniqueNonEmptyKeys(oldKeys) && hasUniqueNonEmptyKeys(newKeys);

  const rawDiffs: Array<Omit<TableRowDiff, 'rowIndex'>> = [];

  const buildMatchedRow = (
    key: string,
    oldRow: string[],
    newRow: string[]
  ): Omit<TableRowDiff, 'rowIndex'> => {
    const projOld = projectRowToColumns(oldRow, columns, 'old');
    const projNew = projectRowToColumns(newRow, columns, 'new');
    const changedCols: number[] = [];
    for (let c = 0; c < columns.length; c++) {
      if (columns[c].kind !== 'unchanged' || projOld[c] !== projNew[c]) {
        changedCols.push(c);
      }
    }
    return {
      kind: changedCols.length === 0 ? 'unchanged' : 'modified',
      key,
      oldRow: projOld,
      newRow: projNew,
      ...(changedCols.length > 0 ? { changedCols } : {}),
    };
  };

  if (canMatchByKey) {
    const oldKeyToIdx = new Map<string, number>();
    oldKeys.forEach((k, idx) => oldKeyToIdx.set(k, idx));
    const newKeySet = new Set(newKeys);
    const emittedOld = new Set<number>();

    const emitRemovedBefore = (limitOldIdx: number) => {
      for (let oi = 0; oi < limitOldIdx; oi++) {
        if (!emittedOld.has(oi) && !newKeySet.has(oldKeys[oi])) {
          emittedOld.add(oi);
          rawDiffs.push({
            kind: 'removed',
            key: oldKeys[oi],
            oldRow: projectRowToColumns(oldRows[oi], columns, 'old'),
          });
        }
      }
    };

    for (let j = 0; j < newRows.length; j++) {
      const key = newKeys[j];
      const oldIdx = oldKeyToIdx.get(key);
      if (oldIdx !== undefined) {
        emitRemovedBefore(oldIdx);
        emittedOld.add(oldIdx);
        rawDiffs.push(buildMatchedRow(key, oldRows[oldIdx], newRows[j]));
      } else {
        let nextMatchedOldIdx = oldRows.length;
        for (let j2 = j + 1; j2 < newRows.length; j2++) {
          const lookIdx = oldKeyToIdx.get(newKeys[j2]);
          if (lookIdx !== undefined) {
            nextMatchedOldIdx = lookIdx;
            break;
          }
        }
        emitRemovedBefore(nextMatchedOldIdx);
        rawDiffs.push({
          kind: 'added',
          key,
          newRow: projectRowToColumns(newRows[j], columns, 'new'),
        });
      }
    }
    emitRemovedBefore(oldRows.length);
  } else {
    // Fallback when key column has blank/duplicate values: match rows by shared columns via LCS.
    const matches = lcsPairs(oldRows, newRows, (a, b) => sharedColsEqual(a, b, sharedCols));
    let oi = 0;
    let ni = 0;
    for (const [mo, mn] of matches) {
      while (oi < mo) {
        rawDiffs.push({
          kind: 'removed',
          key: oldKeys[oi],
          oldRow: projectRowToColumns(oldRows[oi], columns, 'old'),
        });
        oi++;
      }
      while (ni < mn) {
        rawDiffs.push({
          kind: 'added',
          key: newKeys[ni],
          newRow: projectRowToColumns(newRows[ni], columns, 'new'),
        });
        ni++;
      }
      if (hasSchemaChanges) {
        rawDiffs.push(buildMatchedRow(newKeys[ni], oldRows[oi], newRows[ni]));
      } else {
        rawDiffs.push({
          kind: 'unchanged',
          key: newKeys[ni],
          oldRow: projectRowToColumns(oldRows[oi], columns, 'old'),
          newRow: projectRowToColumns(newRows[ni], columns, 'new'),
        });
      }
      oi++;
      ni++;
    }
    while (oi < oldRows.length) {
      rawDiffs.push({
        kind: 'removed',
        key: oldKeys[oi],
        oldRow: projectRowToColumns(oldRows[oi], columns, 'old'),
      });
      oi++;
    }
    while (ni < newRows.length) {
      rawDiffs.push({
        kind: 'added',
        key: newKeys[ni],
        newRow: projectRowToColumns(newRows[ni], columns, 'new'),
      });
      ni++;
    }
  }

  return {
    headers,
    columns,
    rows: pairSimilarRows(rawDiffs, columns).map((r, rowIndex) => ({ ...r, rowIndex })),
  };
}

/** Shared columns whose non-blank cells match, as a share of all shared columns (0 when none match). */
function rowSimilarity(oldRow: string[], newRow: string[], columns: TableColumnDiff[]): number {
  let shared = 0;
  let same = 0;
  for (let c = 0; c < columns.length; c++) {
    if (columns[c].kind !== 'unchanged') continue;
    shared++;
    const cell = (oldRow[c] ?? '').trim();
    if (cell !== '' && cell === (newRow[c] ?? '').trim()) same++; // two blank cells prove nothing
  }
  return shared === 0 || same === 0 ? 0 : same / shared;
}

const MIN_ROW_SIMILARITY = 0.5;

/**
 * Rows only match when their first cell (or, without unique first cells, the whole row) is equal,
 * so an edited first cell or an edited row in a table with repeated first cells came out as
 * "removed" + "added". Within each stretch of removed / added rows between matched rows, pair a
 * removed row with an added row when at least half of their cells match, and show it as modified.
 */
function pairSimilarRows(
  rows: Array<Omit<TableRowDiff, 'rowIndex'>>,
  columns: TableColumnDiff[]
): Array<Omit<TableRowDiff, 'rowIndex'>> {
  const out: Array<Omit<TableRowDiff, 'rowIndex'>> = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind !== 'removed' && rows[i].kind !== 'added') {
      out.push(rows[i++]);
      continue;
    }
    let end = i;
    while (end < rows.length && (rows[end].kind === 'removed' || rows[end].kind === 'added')) end++;
    const removed = rows.slice(i, end).filter((r) => r.kind === 'removed');
    const added = rows.slice(i, end).filter((r) => r.kind === 'added');
    const pairs =
      removed.length && added.length
        ? lcsPairs(removed, added, (a, b) => rowSimilarity(a.oldRow!, b.newRow!, columns) >= MIN_ROW_SIMILARITY)
        : [];
    if (pairs.length === 0) {
      out.push(...rows.slice(i, end));
    } else {
      let ri = 0;
      let ai = 0;
      for (const [pr, pa] of pairs) {
        while (ri < pr) out.push(removed[ri++]);
        while (ai < pa) out.push(added[ai++]);
        const oldRow = removed[ri].oldRow!;
        const newRow = added[ai].newRow!;
        const changedCols: number[] = [];
        for (let c = 0; c < columns.length; c++) {
          if (columns[c].kind !== 'unchanged' || oldRow[c] !== newRow[c]) changedCols.push(c);
        }
        const key = added[ai].key;
        const oldKey = removed[ri].key;
        out.push({ kind: 'modified', key, ...(oldKey !== key ? { oldKey } : {}), oldRow, newRow, changedCols });
        ri++;
        ai++;
      }
      while (ri < removed.length) out.push(removed[ri++]);
      while (ai < added.length) out.push(added[ai++]);
    }
    i = end;
  }
  return out;
}

function isWidthsOnlyTableConfigBlock(block: SpecBlock | undefined): boolean {
  if (!block || block.type !== 'htmlComment') return false;
  const cfg = parseTableConfigComment(block.raw);
  return Boolean(
    cfg &&
      (cfg.freezeCols === undefined || cfg.freezeCols === 1) &&
      (cfg.freezeRows === undefined || cfg.freezeRows === 1)
  );
}

function areTableConfigsEquivalentIgnoringWidths(a: SpecBlock, b: SpecBlock): boolean {
  if (a.type !== 'htmlComment' || b.type !== 'htmlComment') return false;
  const cfgA = parseTableConfigComment(a.raw);
  const cfgB = parseTableConfigComment(b.raw);
  if (!cfgA || !cfgB) return false;
  return (
    (cfgA.freezeCols ?? 1) === (cfgB.freezeCols ?? 1) &&
    (cfgA.freezeRows ?? 1) === (cfgB.freezeRows ?? 1)
  );
}

function blockPairScore(a: SpecBlock, b: SpecBlock): number {
  if (a.type !== b.type) return -1;
  if (a.raw.trim() === b.raw.trim()) return 10;
  if (a.type === 'list' && sameListItem(a.raw, b.raw)) return 9;
  if (areTableConfigsEquivalentIgnoringWidths(a, b)) return 10;

  if (a.type === 'table') {
    if (!a.table || !b.table) return -1;
    const cols = alignTableColumns(a.table.headers, b.table.headers);
    const sharedCount = cols.filter((c) => c.kind === 'unchanged').length;
    if (sharedCount === 0) return -1;
    const headerScore = (2 * sharedCount) / (a.table.headers.length + b.table.headers.length);
    if (headerScore < 0.4) return -1;
    return 2 * headerScore + 4 * tableOverlapRatio(a.table, b.table, cols);
  }

  if (a.type === 'htmlDiagram') {
    if (a.diagramPath && a.diagramPath === b.diagramPath) return 5;
    if (a.diagramTitle && a.diagramTitle === b.diagramTitle) return 3;
    return 0.5;
  }

  if (a.type === 'code') {
    if (isDiagramBlock(a) !== isDiagramBlock(b)) return -1;
    const sameLang = (a.lang ?? '').toLowerCase() === (b.lang ?? '').toLowerCase();
    const bothGherkin = isGherkinBlock(a.value ?? '', a.lang) && isGherkinBlock(b.value ?? '', b.lang);
    if (!sameLang && !bothGherkin) return -1;
    const sim = wordSimilarity(a.value ?? '', b.value ?? '');
    if (isDiagramBlock(a)) return 1 + 4 * sim;
    return sim >= 0.2 ? 0.5 + 4 * sim : -1;
  }

  if (a.type === 'heading') {
    const sim = wordSimilarity(extractTextForWordDiff(a), extractTextForWordDiff(b));
    if (a.depth === b.depth) return 0.5 + 4 * sim;
    return sim >= 0.3 ? 0.5 + 3 * sim : -1;
  }

  if (a.type === 'thematicBreak') return 5;
  if (a.type === 'frontmatter') return 2 + 4 * wordSimilarity(a.value ?? '', b.value ?? '');

  // A bullet with only a change of capitals is still the same bullet.
  const text = (x: SpecBlock) => (x.type === 'list' ? listItemBody(x.raw).toLowerCase() : extractTextForWordDiff(x));
  const sim = wordSimilarity(text(a), text(b));
  return sim >= 0.2 ? 0.5 + 4 * sim : -1;
}

function alignBlocks(oldBlocks: SpecBlock[], newBlocks: SpecBlock[]): AlignedStep[] {
  const m = oldBlocks.length;
  const n = newBlocks.length;
  const stride = n + 1;
  const dp = new Float64Array((m + 1) * stride);
  const choice = new Uint8Array((m + 1) * stride); // 0 = pair, 1 = removed, 2 = added

  for (let j = 0; j < n; j++) {
    choice[m * stride + j] = 2;
  }
  for (let i = 0; i < m; i++) {
    choice[i * stride + n] = 1;
  }

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const skipOld = dp[(i + 1) * stride + j];
      const skipNew = dp[i * stride + (j + 1)];
      const score = blockPairScore(oldBlocks[i], newBlocks[j]);
      const pairVal = score > 0 ? score + dp[(i + 1) * stride + (j + 1)] : -Infinity;

      if (pairVal >= skipOld && pairVal >= skipNew) {
        dp[i * stride + j] = pairVal;
        choice[i * stride + j] = 0;
      } else if (skipOld >= skipNew) {
        dp[i * stride + j] = skipOld;
        choice[i * stride + j] = 1;
      } else {
        dp[i * stride + j] = skipNew;
        choice[i * stride + j] = 2;
      }
    }
  }

  const steps: AlignedStep[] = [];
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    const c = choice[i * stride + j];
    if (i < m && j < n && c === 0) {
      steps.push({ kind: 'pair', oldIdx: i, newIdx: j });
      i++;
      j++;
    } else if (i < m && (j >= n || c === 1)) {
      steps.push({ kind: 'removed', oldIdx: i });
      i++;
    } else {
      steps.push({ kind: 'added', newIdx: j });
      j++;
    }
  }
  return steps;
}

function frontmatterToTableData(block: SpecBlock): TableData | null {
  if (block.type !== 'frontmatter') return null;
  const { entries } = parseYamlFrontmatter(block.value ?? '');
  if (entries.length === 0) return null;
  return {
    headers: ['Field', 'Value'],
    alignments: [null, null],
    freezeCols: 0,
    rows: entries.map((e) => [
      e.key,
      e.items ? e.items.join(', ') : (e.text ?? ''),
    ]),
  };
}

function buildEntryFromStep(step: AlignedStep, oldBlocks: SpecBlock[], newBlocks: SpecBlock[]): BlockDiffEntry | null {
  if (step.kind === 'removed') {
    const oldBlock = oldBlocks[step.oldIdx];
    if (isWidthsOnlyTableConfigBlock(oldBlock)) return null;
    const oldTable = oldBlock.type === 'table' ? oldBlock.table : frontmatterToTableData(oldBlock);
    return {
      id: `diff-rem-${oldBlock.id}`,
      status: 'removed',
      oldBlock,
      ...(oldTable
        ? {
            tableDiff: {
              headers: [...oldTable.headers],
              rows: oldTable.rows.map((r, rowIndex) => ({
                rowIndex,
                kind: 'removed' as const,
                key: (r[0] ?? '').trim(),
                oldRow: [...r],
              })),
            },
          }
        : {}),
      ...(isDiagramBlock(oldBlock) ? { isDiagram: true } : {}),
    };
  }

  if (step.kind === 'added') {
    const newBlock = newBlocks[step.newIdx];
    if (isWidthsOnlyTableConfigBlock(newBlock)) return null;
    const newTable = newBlock.type === 'table' ? newBlock.table : frontmatterToTableData(newBlock);
    return {
      id: `diff-add-${newBlock.id}`,
      status: 'added',
      newBlock,
      ...(newTable
        ? {
            tableDiff: {
              headers: [...newTable.headers],
              rows: newTable.rows.map((r, rowIndex) => ({
                rowIndex,
                kind: 'added' as const,
                key: (r[0] ?? '').trim(),
                newRow: [...r],
              })),
            },
          }
        : {}),
      ...(isDiagramBlock(newBlock) ? { isDiagram: true } : {}),
    };
  }

  const oldBlock = oldBlocks[step.oldIdx];
  const newBlock = newBlocks[step.newIdx];
  if (oldBlock.raw.trim() === newBlock.raw.trim()) return null;
  if (areTableConfigsEquivalentIgnoringWidths(oldBlock, newBlock)) return null;

  const id = `diff-mod-${oldBlock.id}-${newBlock.id}`;

  if (oldBlock.type === 'table' && newBlock.type === 'table' && oldBlock.table && newBlock.table) {
    const tableDiff = diffTableRows(oldBlock.table, newBlock.table);
    const hasSchemaChanges = tableDiff.columns.some((c) => c.kind !== 'unchanged');
    if (!hasSchemaChanges && tableDiff.rows.every((r) => r.kind === 'unchanged')) {
      return null;
    }
    return { id, status: 'modified', oldBlock, newBlock, tableDiff };
  }

  if (oldBlock.type === 'frontmatter' && newBlock.type === 'frontmatter') {
    const oldTable = frontmatterToTableData(oldBlock);
    const newTable = frontmatterToTableData(newBlock);
    if (oldTable && newTable) {
      const tableDiff = diffTableRows(oldTable, newTable);
      if (tableDiff.rows.every((r) => r.kind === 'unchanged')) {
        return null;
      }
      return { id, status: 'modified', oldBlock, newBlock, tableDiff };
    }
  }

  if (isDiagramBlock(oldBlock) || isDiagramBlock(newBlock)) {
    return { id, status: 'modified', oldBlock, newBlock, isDiagram: true };
  }

  if (
    oldBlock.type === 'paragraph' ||
    oldBlock.type === 'heading' ||
    oldBlock.type === 'blockquote' ||
    oldBlock.type === 'tagged' ||
    oldBlock.type === 'code'
  ) {
    const wordTokens = computeWordDiff(extractTextForWordDiff(oldBlock), extractTextForWordDiff(newBlock));
    return { id, status: 'modified', oldBlock, newBlock, wordTokens };
  }

  return { id, status: 'modified', oldBlock, newBlock };
}

function listEntry(group: ListGroup): BlockDiffEntry {
  const { oldBlock, newBlock } = group;
  const rows = group.rows as NonNullable<BlockDiffEntry['listRows']>;
  if (!newBlock) return { id: `diff-rem-${oldBlock!.id}`, status: 'removed', oldBlock, listRows: rows };
  if (rows.every((r) => r.kind === 'added')) return { id: `diff-add-${newBlock.id}`, status: 'added', newBlock, listRows: rows };
  return { id: `diff-mod-${oldBlock?.id ?? ''}-${newBlock.id}`, status: 'modified', oldBlock, newBlock, listRows: rows };
}

function analyzeSpecDiff(lastReviewedMd: string, currentMd: string) {
  const oldBlocks = parseSpecBlocks(lastReviewedMd);
  const newBlocks = parseSpecBlocks(currentMd);
  const old = expandListItems(oldBlocks);
  const now = expandListItems(newBlocks);
  const steps = alignBlocks(old.units, now.units);
  const found: Array<{ entry: BlockDiffEntry; stepIdx: number; lastStepIdx: number }> = [];

  steps.forEach((step, stepIdx) => {
    const unit = step.kind === 'removed' ? old.units[step.oldIdx] : now.units[step.newIdx];
    if (unit.type === 'list') return;
    const entry = buildEntryFromStep(step, old.units, now.units);
    if (entry) found.push({ entry, stepIdx, lastStepIdx: stepIdx });
  });
  for (const group of groupListSteps(steps, old, now, computeWordDiff)) {
    found.push({ entry: listEntry(group), stepIdx: group.stepIdx, lastStepIdx: group.lastStepIdx });
  }
  found.sort((a, b) => a.stepIdx - b.stepIdx);

  const stepToEntryId = new Map<number, string>();
  const entries = found.map(({ entry, stepIdx, lastStepIdx }) => {
    if (entry.status === 'removed') {
      const next = steps
        .slice(lastStepIdx + 1)
        .find((s): s is Exclude<AlignedStep, { kind: 'removed' }> => s.kind !== 'removed');
      if (next) entry.beforeNewBlockId = now.owners[next.newIdx]?.id;
    }
    stepToEntryId.set(stepIdx, entry.id);
    return entry;
  });

  return { oldBlocks, newBlocks, old, now, steps, entries, stepToEntryId };
}

/** Writes list rows into the reviewed copy (`accept`) or the current document (`reject`). */
function applyListDiff(
  analysis: ReturnType<typeof analyzeSpecDiff>,
  targetMd: string,
  rows: ListRow[],
  mode: 'accept' | 'reject'
): string {
  const { steps, old, now } = analysis;
  const insertApart: ListApplyContext['insertApart'] = (md, raw, stepIdx) => {
    const side = mode === 'accept' ? 'old' : 'new';
    const { prev, next } = findInsertionAnchors(steps, stepIdx, side, old.units, now.units);
    // Right after another list, Markdown would join the two: go before the next block if it can.
    const after = prev?.type === 'list' && next && next.type !== 'list' ? undefined : prev;
    return insertBlockRelative(md, after, next, raw);
  };
  return applyListRows(targetMd, rows, mode, { steps, old, now, insertApart });
}

function mutateListItem(
  lastReviewedMd: string,
  currentMd: string,
  entryId: string,
  rowIndex: number,
  mode: 'accept' | 'reject'
): string {
  const analysis = analyzeSpecDiff(lastReviewedMd, currentMd);
  const targetMd = mode === 'accept' ? lastReviewedMd : currentMd;
  const row = analysis.entries.find((e) => e.id === entryId)?.listRows?.find((r) => r.rowIndex === rowIndex);
  return row && row.kind !== 'unchanged' ? applyListDiff(analysis, targetMd, [row], mode) : targetMd;
}

export function acceptListItemDiff(lastReviewedMd: string, currentMd: string, entryId: string, rowIndex: number): string {
  return mutateListItem(lastReviewedMd, currentMd, entryId, rowIndex, 'accept');
}

export function rejectListItemDiff(lastReviewedMd: string, currentMd: string, entryId: string, rowIndex: number): string {
  return mutateListItem(lastReviewedMd, currentMd, entryId, rowIndex, 'reject');
}

export function computeSpecDiff(lastReviewedMd: string, currentMd: string): BlockDiffEntry[] {
  return analyzeSpecDiff(lastReviewedMd, currentMd).entries;
}

export function computeSpecDiffWithBlocks(
  lastReviewedMd: string,
  currentMd: string
): { entries: BlockDiffEntry[]; oldBlocks: SpecBlock[]; newBlocks: SpecBlock[] } {
  const { oldBlocks, newBlocks, entries } = analyzeSpecDiff(lastReviewedMd, currentMd);
  return { entries, oldBlocks, newBlocks };
}

function findInsertionAnchors(
  steps: AlignedStep[],
  targetStepIdx: number,
  side: 'old' | 'new',
  oldBlocks: SpecBlock[],
  newBlocks: SpecBlock[]
): { prev?: SpecBlock; next?: SpecBlock } {
  const pick = (s: AlignedStep): SpecBlock | undefined => {
    if (s.kind !== 'pair') return undefined;
    return side === 'old' ? oldBlocks[s.oldIdx] : newBlocks[s.newIdx];
  };

  let prev: SpecBlock | undefined;
  for (let i = targetStepIdx - 1; i >= 0; i--) {
    const blk = pick(steps[i]);
    if (blk) {
      prev = blk;
      break;
    }
  }
  let next: SpecBlock | undefined;
  for (let i = targetStepIdx + 1; i < steps.length; i++) {
    const blk = pick(steps[i]);
    if (blk) {
      next = blk;
      break;
    }
  }
  return { prev, next };
}

function insertBlockRelative(
  targetMd: string,
  anchorPrev: SpecBlock | undefined,
  anchorNext: SpecBlock | undefined,
  rawToInsert: string
): string {
  const eol = targetMd.includes('\r\n') ? '\r\n' : '\n';
  const repLines = rawToInsert.replace(/\r\n/g, '\n').split('\n');
  if (targetMd.trim() === '') {
    const trailing = targetMd.endsWith('\n') ? eol : '';
    return repLines.join(eol) + trailing;
  }

  const lines = targetMd.split(/\r?\n/);
  if (anchorPrev) {
    const insertIdx = Math.min(lines.length, anchorPrev.endLine);
    const needLeadingBlank = insertIdx > 0 && lines[insertIdx - 1]?.trim() !== '';
    const needTrailingBlank = insertIdx < lines.length && lines[insertIdx]?.trim() !== '';
    const toInsert = [
      ...(needLeadingBlank ? [''] : []),
      ...repLines,
      ...(needTrailingBlank ? [''] : []),
    ];
    return [...lines.slice(0, insertIdx), ...toInsert, ...lines.slice(insertIdx)].join(eol);
  }

  if (anchorNext) {
    const insertIdx = Math.max(0, anchorNext.startLine - 1);
    const needTrailingBlank = insertIdx < lines.length && lines[insertIdx]?.trim() !== '';
    const toInsert = [...repLines, ...(needTrailingBlank ? [''] : [])];
    return [...lines.slice(0, insertIdx), ...toInsert, ...lines.slice(insertIdx)].join(eol);
  }

  const needLeadingBlank = lines.length > 0 && lines[lines.length - 1]?.trim() !== '';
  return [...lines, ...(needLeadingBlank ? [''] : []), ...repLines].join(eol);
}

export function acceptBlockDiff(lastReviewedMd: string, currentMd: string, entryId: string): string {
  const analysis = analyzeSpecDiff(lastReviewedMd, currentMd);
  const { old, now, steps, entries, stepToEntryId } = analysis;
  const entry = entries.find((e) => e.id === entryId);
  if (!entry) return lastReviewedMd;
  if (entry.listRows) return applyListDiff(analysis, lastReviewedMd, entry.listRows, 'accept');

  if (entry.status === 'modified' && entry.oldBlock && entry.newBlock) {
    return spliceBlockLines(lastReviewedMd, entry.oldBlock.startLine, entry.oldBlock.endLine, entry.newBlock.raw);
  }
  if (entry.status === 'removed' && entry.oldBlock) {
    return deleteBlockLines(lastReviewedMd, entry.oldBlock.startLine, entry.oldBlock.endLine);
  }
  if (entry.status === 'added' && entry.newBlock) {
    let targetStepIdx = -1;
    for (const [sIdx, id] of stepToEntryId.entries()) {
      if (id === entryId) {
        targetStepIdx = sIdx;
        break;
      }
    }
    const { prev, next } = findInsertionAnchors(steps, targetStepIdx, 'old', old.units, now.units);
    return insertBlockRelative(lastReviewedMd, prev, next, entry.newBlock.raw);
  }
  return lastReviewedMd;
}

export function rejectBlockDiff(lastReviewedMd: string, currentMd: string, entryId: string): string {
  const analysis = analyzeSpecDiff(lastReviewedMd, currentMd);
  const { old, now, steps, entries, stepToEntryId } = analysis;
  const entry = entries.find((e) => e.id === entryId);
  if (!entry) return currentMd;
  if (entry.listRows) return applyListDiff(analysis, currentMd, entry.listRows, 'reject');

  if (entry.status === 'modified' && entry.oldBlock && entry.newBlock) {
    return spliceBlockLines(currentMd, entry.newBlock.startLine, entry.newBlock.endLine, entry.oldBlock.raw);
  }
  if (entry.status === 'added' && entry.newBlock) {
    return deleteBlockLines(currentMd, entry.newBlock.startLine, entry.newBlock.endLine);
  }
  if (entry.status === 'removed' && entry.oldBlock) {
    let targetStepIdx = -1;
    for (const [sIdx, id] of stepToEntryId.entries()) {
      if (id === entryId) {
        targetStepIdx = sIdx;
        break;
      }
    }
    const { prev, next } = findInsertionAnchors(steps, targetStepIdx, 'new', old.units, now.units);
    return insertBlockRelative(currentMd, prev, next, entry.oldBlock.raw);
  }
  return currentMd;
}

function findTargetRowIndexInTable(
  tableRows: string[][],
  diffRows: TableRowDiff[],
  targetDiffIdx: number,
  side: 'old' | 'new',
  keyColIdx = 0
): number {
  const target = diffRows[targetDiffIdx];
  const keys = tableRows.map((r) => (r[keyColIdx] ?? '').trim());
  const targetKey = side === 'old' && target.oldKey !== undefined ? target.oldKey : target.key;
  if (hasUniqueNonEmptyKeys(keys) && targetKey) {
    const byKey = keys.indexOf(targetKey);
    if (byKey !== -1) return byKey;
  }

  // Fallback for duplicate/blank keys: count preceding rows belonging to this side
  let count = 0;
  for (let i = 0; i < targetDiffIdx; i++) {
    const k = diffRows[i].kind;
    if (side === 'old' && (k === 'unchanged' || k === 'modified' || k === 'removed')) count++;
    if (side === 'new' && (k === 'unchanged' || k === 'modified' || k === 'added')) count++;
  }
  return count;
}

function findInsertionIndexInTable(
  tableRows: string[][],
  diffRows: TableRowDiff[],
  targetDiffIdx: number,
  side: 'old' | 'new',
  keyColIdx = 0
): number {
  for (let i = targetDiffIdx - 1; i >= 0; i--) {
    const r = diffRows[i];
    if (side === 'old' && (r.kind === 'unchanged' || r.kind === 'modified' || r.kind === 'removed')) {
      const idx = findTargetRowIndexInTable(tableRows, diffRows, i, 'old', keyColIdx);
      if (idx >= 0) return idx + 1;
    }
    if (side === 'new' && (r.kind === 'unchanged' || r.kind === 'modified' || r.kind === 'added')) {
      const idx = findTargetRowIndexInTable(tableRows, diffRows, i, 'new', keyColIdx);
      if (idx >= 0) return idx + 1;
    }
  }
  return 0;
}

function projectAlignedRowToSide(
  alignedRow: string[],
  columns: TableColumnDiff[] | undefined,
  side: 'old' | 'new',
  colCount: number
): string[] {
  if (!columns) return [...alignedRow];
  const out = Array.from({ length: colCount }, () => '');
  for (let c = 0; c < columns.length && c < alignedRow.length; c++) {
    const idx = side === 'old' ? columns[c].oldColIdx : columns[c].newColIdx;
    if (idx !== undefined && idx >= 0 && idx < colCount) {
      out[idx] = alignedRow[c] ?? '';
    }
  }
  return out;
}

function mutateFrontmatterRow(
  lastReviewedMd: string,
  currentMd: string,
  entry: BlockDiffEntry,
  targetDiffIdx: number,
  mode: 'accept' | 'reject'
): string {
  const targetMd = mode === 'accept' ? lastReviewedMd : currentMd;
  const sourceMd = mode === 'accept' ? currentMd : lastReviewedMd;
  const diffRows = entry.tableDiff?.rows ?? [];
  const rowDiff = diffRows[targetDiffIdx];
  if (!rowDiff || rowDiff.kind === 'unchanged') return targetMd;

  const targetBlock = mode === 'accept' ? entry.oldBlock : entry.newBlock;
  const otherBlock = mode === 'accept' ? entry.newBlock : entry.oldBlock;

  if (rowDiff.kind === 'modified') {
    const sourceKey = (mode === 'accept' ? rowDiff.newRow?.[0] : rowDiff.oldRow?.[0]) ?? rowDiff.key;
    const targetKey = (mode === 'accept' ? rowDiff.oldRow?.[0] : rowDiff.newRow?.[0]) ?? rowDiff.key;
    const rawLines = extractFrontmatterFieldLines(sourceMd, sourceKey);
    if (!rawLines) return targetMd;
    return upsertFrontmatterFieldLines(targetMd, targetKey, rawLines);
  }

  if (
    (mode === 'accept' && rowDiff.kind === 'removed') ||
    (mode === 'reject' && rowDiff.kind === 'added')
  ) {
    const targetKey = (mode === 'accept' ? rowDiff.oldRow?.[0] : rowDiff.newRow?.[0]) ?? rowDiff.key;
    const nextMd = deleteFrontmatterField(targetMd, targetKey);
    if (nextMd === null) return targetMd;
    if (parseFrontmatterLineMeta(nextMd).length === 0 && !otherBlock && targetBlock) {
      return deleteBlockLines(targetMd, targetBlock.startLine, targetBlock.endLine);
    }
    return nextMd;
  }

  const sourceKey = (mode === 'accept' ? rowDiff.newRow?.[0] : rowDiff.oldRow?.[0]) ?? rowDiff.key;
  const rawLines = extractFrontmatterFieldLines(sourceMd, sourceKey);
  if (!rawLines) return targetMd;

  const targetKeys = new Set(parseFrontmatterLineMeta(targetMd).map((m) => m.key));
  let beforeKey: string | null = null;
  for (let i = targetDiffIdx + 1; i < diffRows.length; i++) {
    const candidate = (mode === 'accept' ? diffRows[i].oldRow?.[0] : diffRows[i].newRow?.[0]) ?? diffRows[i].key;
    if (candidate && targetKeys.has(candidate)) {
      beforeKey = candidate;
      break;
    }
  }
  return upsertFrontmatterFieldLines(targetMd, null, rawLines, beforeKey);
}

function mutateTableRow(
  lastReviewedMd: string,
  currentMd: string,
  entryId: string,
  rowIndex: number,
  mode: 'accept' | 'reject'
): string {
  const { old, now, steps, entries, stepToEntryId } = analyzeSpecDiff(lastReviewedMd, currentMd);
  const entry = entries.find((e) => e.id === entryId);
  const targetMd = mode === 'accept' ? lastReviewedMd : currentMd;
  if (!entry || !entry.tableDiff) return targetMd;

  const diffRows = entry.tableDiff.rows;
  const columns = entry.tableDiff.columns;
  const targetDiffIdx = diffRows.findIndex((r) => r.rowIndex === rowIndex);
  if (targetDiffIdx === -1) return targetMd;

  const rowDiff = diffRows[targetDiffIdx];
  if (rowDiff.kind === 'unchanged') return targetMd;

  if (entry.oldBlock?.type === 'frontmatter' || entry.newBlock?.type === 'frontmatter') {
    return mutateFrontmatterRow(lastReviewedMd, currentMd, entry, targetDiffIdx, mode);
  }

  const targetBlock = mode === 'accept' ? entry.oldBlock : entry.newBlock;
  const otherBlock = mode === 'accept' ? entry.newBlock : entry.oldBlock;

  if (!targetBlock?.table) {
    // Accepting a row of a brand new table, or rejecting a row of a completely removed table
    const rowToInsert = mode === 'accept' ? rowDiff.newRow : rowDiff.oldRow;
    if (!rowToInsert || !otherBlock?.table) return targetMd;
    const tableMd = serializeTableMarkdown(otherBlock.table.headers, otherBlock.table.alignments, [rowToInsert]);
    let targetStepIdx = -1;
    for (const [sIdx, id] of stepToEntryId.entries()) {
      if (id === entryId) {
        targetStepIdx = sIdx;
        break;
      }
    }
    const side = mode === 'accept' ? 'old' : 'new';
    const { prev, next } = findInsertionAnchors(steps, targetStepIdx, side, old.units, now.units);
    return insertBlockRelative(targetMd, prev, next, tableMd);
  }

  const side = mode === 'accept' ? 'old' : 'new';
  const firstShared = columns?.find((c) => c.kind === 'unchanged');
  const keyColIdx = side === 'old' ? (firstShared?.oldColIdx ?? 0) : (firstShared?.newColIdx ?? 0);
  const targetColCount = targetBlock.table.headers.length;
  const nextRows = targetBlock.table.rows.map((r) => [...r]);

  if (rowDiff.kind === 'modified') {
    const idx = findTargetRowIndexInTable(targetBlock.table.rows, diffRows, targetDiffIdx, side, keyColIdx);
    const replacement = mode === 'accept' ? rowDiff.newRow : rowDiff.oldRow;
    if (idx >= 0 && idx < nextRows.length && replacement) {
      nextRows[idx] = projectAlignedRowToSide(replacement, columns, side, targetColCount);
    }
  } else if (
    (mode === 'accept' && rowDiff.kind === 'removed') ||
    (mode === 'reject' && rowDiff.kind === 'added')
  ) {
    const idx = findTargetRowIndexInTable(targetBlock.table.rows, diffRows, targetDiffIdx, side, keyColIdx);
    if (idx >= 0 && idx < nextRows.length) {
      nextRows.splice(idx, 1);
    }
    if (nextRows.length === 0 && !otherBlock) {
      return deleteBlockLines(targetMd, targetBlock.startLine, targetBlock.endLine);
    }
  } else {
    const rowToInsert = mode === 'accept' ? rowDiff.newRow : rowDiff.oldRow;
    if (rowToInsert) {
      const insertAt = findInsertionIndexInTable(targetBlock.table.rows, diffRows, targetDiffIdx, side, keyColIdx);
      nextRows.splice(
        Math.min(insertAt, nextRows.length),
        0,
        projectAlignedRowToSide(rowToInsert, columns, side, targetColCount)
      );
    }
  }

  const serialized = serializeTableMarkdown(targetBlock.table.headers, targetBlock.table.alignments, nextRows);
  return spliceBlockLines(targetMd, targetBlock.startLine, targetBlock.endLine, serialized);
}

export function acceptTableRowDiff(
  lastReviewedMd: string,
  currentMd: string,
  entryId: string,
  rowIndex: number
): string {
  return mutateTableRow(lastReviewedMd, currentMd, entryId, rowIndex, 'accept');
}

export function rejectTableRowDiff(
  lastReviewedMd: string,
  currentMd: string,
  entryId: string,
  rowIndex: number
): string {
  return mutateTableRow(lastReviewedMd, currentMd, entryId, rowIndex, 'reject');
}
