import type { AuthorUncertainty } from '../adapter.ts';
import {
  analyzeGherkinLine,
  gherkinLineInnerHtml,
  highlightGherkinInline,
  isGherkinBlock,
  type StepPhase,
} from '../markdown/gherkin.ts';
import { escapeHtml, renderCodeBlockHtml } from '../markdown/renderer.ts';
import { iconSvg, type IconName } from '../ui/icons.ts';
import type { SpecBlock } from '../markdown/parser.ts';
import type {
  BlockDiffEntry,
  TableColumnDiff,
  TableRowDiff,
  WordDiffToken,
} from './diffEngine.ts';

export interface JumpPillCallbacks {
  onJump: (entryId: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onExitCompare?: () => void;
  resolveJumpIndex?: (delta: 1 | -1, entries: BlockDiffEntry[], currentIndex: number) => number;
}

export interface CompareBarInfo {
  shortHash: string;
  label: string;
  scopeLabel?: string;
  authorUncertainty?: AuthorUncertainty;
}

/** `review`: outside (AI) changes. `compare`: working copy vs HEAD. `history`: historical commit (`Prev → Selected`). */
export type DiffUiMode = 'review' | 'compare' | 'history';

const ACTION_LABELS: Record<
  DiffUiMode,
  { accept: string; reject: string; rejectIcon: IconName; acceptAll: string; rejectAll: string; rejectAllTitle: string }
> = {
  review: {
    accept: 'Accept',
    reject: 'Reject',
    rejectIcon: 'close',
    acceptAll: 'Accept All',
    rejectAll: 'Reject All',
    rejectAllTitle: 'Reject all outside changes in this file',
  },
  compare: {
    accept: 'Hide',
    reject: 'Restore old',
    rejectIcon: 'restore',
    acceptAll: 'Hide All',
    rejectAll: 'Restore',
    rejectAllTitle: 'Replace this file with the selected version (asks to confirm; press Save to write)',
  },
  history: {
    accept: 'Hide',
    reject: 'Restore old',
    rejectIcon: 'restore',
    acceptAll: 'Hide All',
    rejectAll: 'Restore',
    rejectAllTitle: 'Replace this file with the selected version (asks to confirm; press Save to write)',
  },
};

/**
 * Accept / reject (Hide / Restore) buttons for a changed block (`change`), table row (`row`) or list item (`item`).
 * `actAttr` is the `data-diff-*act` attribute of the target; `extraAttrs` is pre-escaped attribute text.
 */
export function diffActionButtonsHtml(
  target: 'change' | 'row' | 'item',
  actAttr: 'data-diff-act' | 'data-diff-row-act' | 'data-diff-item-act',
  extraAttrs: string,
  extraClass: string,
  mode: DiffUiMode = 'review'
): string {
  const l = ACTION_LABELS[mode];
  const acceptLabel = `${l.accept} ${target}`;
  const rejectLabel = mode === 'compare' ? `Restore old ${target === 'change' ? 'version' : target}` : `${l.reject} ${target}`;
  return (
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-diff-mini-btn${extraClass} sb-diff-accept" ${actAttr}="accept"${extraAttrs} title="${acceptLabel}" aria-label="${acceptLabel}">${iconSvg('check', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-diff-mini-btn${extraClass} sb-diff-reject" ${actAttr}="reject"${extraAttrs} title="${rejectLabel}" aria-label="${rejectLabel}">${iconSvg(l.rejectIcon, 14)}</button>`
  );
}

export interface JumpPillController {
  element: HTMLElement;
  update: (entries: BlockDiffEntry[]) => void;
  setMode: (mode: DiffUiMode) => void;
  setCompareInfo: (info: CompareBarInfo | null) => void;
  setActiveEntry: (entryId: string) => void;
  getActiveIndex: () => number;
  destroy: () => void;
}

export type DiffLineKind = 'same' | 'add' | 'del' | 'mod';

/**
 * Split word-diff tokens into display lines on '\n'. A token spanning a newline is split into
 * pieces that keep its kind. A line is `add` / `del` / `mod` (both) from its non-whitespace
 * add/del pieces only, so a bare added or removed newline does not mark a line as changed.
 * Empty lines are kept so the line structure is preserved.
 */
export function splitTokensIntoLines(
  tokens: WordDiffToken[]
): Array<{ tokens: WordDiffToken[]; kind: DiffLineKind }> {
  const lines: Array<{ tokens: WordDiffToken[]; add: boolean; del: boolean }> = [];
  let cur = { tokens: [] as WordDiffToken[], add: false, del: false };
  for (const tok of tokens) {
    const parts = tok.text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) {
        lines.push(cur);
        cur = { tokens: [], add: false, del: false };
      }
      if (part === '') return;
      cur.tokens.push({ kind: tok.kind, text: part });
      if (part.trim() !== '') {
        if (tok.kind === 'add') cur.add = true;
        else if (tok.kind === 'del') cur.del = true;
      }
    });
  }
  lines.push(cur);
  return lines.map((l) => ({
    tokens: l.tokens,
    kind: l.add && l.del ? 'mod' : l.add ? 'add' : l.del ? 'del' : 'same',
  }));
}

/** One block-level line. Changed lines carry the margin-bar classes (see styles/app/diffs.css). */
function diffLineHtml(innerHtml: string, kind: DiffLineKind, isCode: boolean): string {
  const cls = kind === 'same' ? 'sb-diff-line' : `sb-diff-line is-changed is-${kind}`;
  // Empty lines still need height: <br> in prose, a preserved newline in <pre>.
  const body = innerHtml === '' ? (isCode ? '\n' : '<br>') : innerHtml;
  return `<span class="${cls}">${body}</span>`;
}

function renderTokenSpan(tok: WordDiffToken, isCode: boolean, renderInline: (t: string, allowBr?: boolean) => string): string {
  const html = isCode ? escapeHtml(tok.text) : renderInline(tok.text, true);
  if (tok.kind === 'add') return `<ins class="sb-diff-add">${html}</ins>`;
  if (tok.kind === 'del') return `<del class="sb-diff-del">${html}</del>`;
  return html;
}

function renderGherkinDiffLine(
  tokens: WordDiffToken[],
  kind: DiffLineKind,
  phase: StepPhase,
  inDocString: boolean
): { html: string; phase: StepPhase; inDocString: boolean } {
  const plainLine = (kind === 'del' ? tokens : tokens.filter((t) => t.kind !== 'del')).map((t) => t.text).join('');
  const meta = analyzeGherkinLine(plainLine, phase, inDocString);
  const cls = kind === 'same' ? 'sb-diff-line' : `sb-diff-line is-changed is-${kind}`;

  let inner = '';
  if (kind === 'same') {
    inner = gherkinLineInnerHtml(plainLine, meta);
  } else if (tokens.every((t) => t.kind === kind)) {
    const tag = kind === 'add' ? 'ins' : 'del';
    const gHtml = gherkinLineInnerHtml(plainLine, meta);
    inner = gHtml === '' ? '' : `<${tag} class="sb-diff-${kind}">${gHtml}</${tag}>`;
  } else if (meta.kwClass && tokens[0]?.kind === 'equal' && tokens[0].text.length >= meta.kwEnd) {
    const head = tokens[0].text;
    const headHtml =
      escapeHtml(head.slice(0, meta.kwStart)) +
      `<span class="${meta.kwClass}">${escapeHtml(head.slice(meta.kwStart, meta.kwEnd))}</span>` +
      highlightGherkinInline(head.slice(meta.kwEnd));
    const tailHtml = tokens
      .slice(1)
      .map((tok) => renderTokenSpan(tok, true, escapeHtml))
      .join('');
    inner = headHtml + tailHtml;
  } else {
    inner = tokens.map((tok) => renderTokenSpan(tok, true, escapeHtml)).join('');
  }

  const extraCls =
    (meta.isHeading ? ' gh-heading' : '') +
    (meta.sectionStart ? ' gh-section-start' : '') +
    (meta.lineClass === 'gh-table-row' ? ' gh-table-row' : '');
  return {
    html: `<div class="${cls}"><div class="gh-line${extraCls}" style="--gh-indent:${meta.indent}ch">${inner || '<br>'}</div></div>`,
    phase: meta.phase,
    inDocString: meta.inDocString,
  };
}

interface ParsedListLine {
  indent: number;
  tag: 'ul' | 'ol';
  bullet?: string;
  start?: number;
  delimiter?: '.' | ')';
  taskChecked?: boolean;
  prefixLen: number;
}

function measureIndent(ws: string): number {
  let width = 0;
  for (let i = 0; i < ws.length; i++) {
    width += ws[i] === '\t' ? 2 : 1;
  }
  return width;
}

function parseListLinePrefix(plainLine: string): ParsedListLine | null {
  const ulMatch = plainLine.match(/^([ \t]*)([-*+])([ \t]+)/);
  if (ulMatch) {
    const baseLen = ulMatch[0].length;
    const rest = plainLine.slice(baseLen);
    const taskMatch = rest.match(/^\[([ xX])\]([ \t]+)/);
    return {
      indent: measureIndent(ulMatch[1]),
      tag: 'ul',
      bullet: ulMatch[2],
      taskChecked: taskMatch ? taskMatch[1].toLowerCase() === 'x' : undefined,
      prefixLen: baseLen + (taskMatch ? taskMatch[0].length : 0),
    };
  }
  const olMatch = plainLine.match(/^([ \t]*)(\d+)([.)])([ \t]+)/);
  if (olMatch) {
    return {
      indent: measureIndent(olMatch[1]),
      tag: 'ol',
      start: Number.parseInt(olMatch[2], 10),
      delimiter: olMatch[3] === ')' ? ')' : '.',
      prefixLen: olMatch[0].length,
    };
  }
  return null;
}

function stripTokenPrefix(tokens: WordDiffToken[], prefixLen: number, isDelLine: boolean): WordDiffToken[] {
  if (prefixLen <= 0) return tokens;
  let remaining = prefixLen;
  const out: WordDiffToken[] = [];
  for (const tok of tokens) {
    if (remaining <= 0) {
      out.push(tok);
      continue;
    }
    if (!isDelLine && tok.kind === 'del') {
      // Drop removed marker/indent tokens that occur before the item body starts.
      continue;
    }
    if (tok.text.length <= remaining) {
      remaining -= tok.text.length;
    } else {
      out.push({ kind: tok.kind, text: tok.text.slice(remaining) });
      remaining = 0;
    }
  }
  return out;
}

function renderListBodyTokens(
  tokens: WordDiffToken[],
  kind: DiffLineKind,
  renderInline: (t: string, allowBr?: boolean) => string
): string {
  if (tokens.length === 0) return '';
  if ((kind === 'add' || kind === 'del') && tokens.every((t) => t.kind === kind)) {
    const joined = tokens.map((t) => t.text).join('');
    const html = renderInline(joined, true);
    if (html === '') return '';
    const tag = kind === 'add' ? 'ins' : 'del';
    return `<${tag} class="sb-diff-${kind}">${html}</${tag}>`;
  }
  return tokens.map((tok) => renderTokenSpan(tok, false, renderInline)).join('');
}

type ListDiffLine = { tokens: WordDiffToken[]; kind: DiffLineKind; actions?: string };

function renderListDiffHtml(
  lines: ListDiffLine[],
  renderInline: (t: string, allowBr?: boolean) => string
): string {
  const stack: Array<{ tag: 'ul' | 'ol'; indent: number; liOpen: boolean }> = [];
  const out: string[] = [];

  const closeTop = () => {
    const frame = stack.pop();
    if (!frame) return;
    if (frame.liOpen) out.push('</li>');
    out.push(`</${frame.tag}>`);
  };

  for (const line of lines) {
    const isDelLine = line.kind === 'del';
    const plainLine = (isDelLine ? line.tokens : line.tokens.filter((t) => t.kind !== 'del'))
      .map((t) => t.text)
      .join('');
    const parsed = parseListLinePrefix(plainLine);

    if (parsed) {
      while (stack.length > 0 && stack[stack.length - 1].indent > parsed.indent) {
        closeTop();
      }
      if (
        stack.length > 0 &&
        stack[stack.length - 1].indent === parsed.indent &&
        stack[stack.length - 1].tag !== parsed.tag
      ) {
        closeTop();
      }
      if (stack.length === 0 || stack[stack.length - 1].indent < parsed.indent) {
        const startAttr =
          parsed.tag === 'ol' && typeof parsed.start === 'number' && parsed.start !== 1
            ? ` start="${parsed.start}"`
            : '';
        const extraAttr =
          parsed.tag === 'ul' && (parsed.bullet === '*' || parsed.bullet === '+')
            ? ` data-bullet="${parsed.bullet}"`
            : parsed.tag === 'ol' && parsed.delimiter === ')'
              ? ' data-delimiter=")"'
              : '';
        out.push(`<${parsed.tag}${startAttr}${extraAttr}>`);
        stack.push({ tag: parsed.tag, indent: parsed.indent, liOpen: false });
      } else if (stack[stack.length - 1].liOpen) {
        out.push('</li>');
        stack[stack.length - 1].liOpen = false;
      }

      const bodyTokens = stripTokenPrefix(line.tokens, parsed.prefixLen, isDelLine);
      const inner = renderListBodyTokens(bodyTokens, line.kind, renderInline);
      const lineHtml = diffLineHtml(inner, line.kind, false);
      if (typeof parsed.taskChecked === 'boolean') {
        const checkedAttr = `${parsed.taskChecked ? 'checked ' : ''}disabled class="spec-task-check" aria-label="Done"`;
        out.push(`<li class="spec-task"><span class="spec-task-row"><input type="checkbox" ${checkedAttr} /> ${lineHtml}</span>`);
      } else {
        out.push(`<li>${lineHtml}`);
      }
      if (line.actions) out.push(line.actions);
      stack[stack.length - 1].liOpen = true;
    } else if (plainLine.trim() !== '') {
      const inner = renderListBodyTokens(line.tokens, line.kind, renderInline);
      out.push(diffLineHtml(inner, line.kind, false));
    }
  }

  while (stack.length > 0) closeTop();
  return out.join('');
}

/** A list: one line group for each item row. Changed items get their own buttons on their first line. */
function renderListRowsHtml(
  entry: BlockDiffEntry,
  renderInline: (t: string, allowBr?: boolean) => string,
  mode: DiffUiMode
): string {
  const lines = entry.listRows!.flatMap((row): ListDiffLine[] => {
    const whole = (kind: 'same' | 'add' | 'del', raw: string): ListDiffLine[] =>
      raw.split('\n').map((text) => ({ tokens: [{ kind: kind === 'same' ? 'equal' : kind, text }], kind }));
    const rowLines =
      row.kind === 'modified'
        ? splitTokensIntoLines(row.wordTokens!)
        : row.kind === 'removed'
          ? whole('del', row.oldUnit!.raw)
          : whole(row.kind === 'added' ? 'add' : 'same', row.newUnit!.raw);
    if (row.kind === 'unchanged' || mode === 'history') return rowLines;
    const attrs = ` data-diff-entry="${escapeHtml(entry.id)}" data-diff-item="${row.rowIndex}"`;
    const actions = `<span class="sb-diff-item-actions">${diffActionButtonsHtml('item', 'data-diff-item-act', attrs, '', mode)}</span>`;
    return [{ ...rowLines[0], actions }, ...rowLines.slice(1)];
  });
  return `<div class="sb-diff-list">${renderListDiffHtml(lines, renderInline)}</div>`;
}

function renderTokensHtml(
  tokens: WordDiffToken[],
  isCode: boolean,
  renderInline: (t: string, allowBr?: boolean) => string,
  isGherkin = false
): string {
  if (isGherkin) {
    let phase: StepPhase = null;
    let inDocString = false;
    return splitTokensIntoLines(tokens)
      .map((line) => {
        const out = renderGherkinDiffLine(line.tokens, line.kind, phase, inDocString);
        phase = out.phase;
        inDocString = out.inDocString;
        return out.html;
      })
      .join('');
  }
  return splitTokensIntoLines(tokens)
    .map((line) => {
      const inner = line.tokens.map((tok) => renderTokenSpan(tok, isCode, renderInline)).join('');
      return diffLineHtml(inner, line.kind, isCode);
    })
    .join('');
}

/** Whole added / removed block: every line is a changed line. */
function renderWholeBlockHtml(
  text: string,
  kind: 'add' | 'del',
  isCode: boolean,
  renderInline: (t: string, allowBr?: boolean) => string,
  isGherkin = false
): string {
  const tag = kind === 'add' ? 'ins' : 'del';
  if (isGherkin) {
    let phase: StepPhase = null;
    let inDocString = false;
    return text
      .split('\n')
      .map((line) => {
        const meta = analyzeGherkinLine(line, phase, inDocString);
        phase = meta.phase;
        inDocString = meta.inDocString;
        const gHtml = gherkinLineInnerHtml(line, meta);
        const body = gHtml === '' ? '<br>' : `<${tag} class="sb-diff-${kind}">${gHtml}</${tag}>`;
        const extraCls =
          (meta.isHeading ? ' gh-heading' : '') +
          (meta.sectionStart ? ' gh-section-start' : '') +
          (meta.lineClass === 'gh-table-row' ? ' gh-table-row' : '');
        return `<div class="sb-diff-line is-changed is-${kind}"><div class="gh-line${extraCls}" style="--gh-indent:${meta.indent}ch">${body}</div></div>`;
      })
      .join('');
  }
  return text
    .split('\n')
    .map((line) => {
      const html = isCode ? escapeHtml(line) : renderInline(line, true);
      return diffLineHtml(html === '' ? '' : `<${tag} class="sb-diff-${kind}">${html}</${tag}>`, kind, isCode);
    })
    .join('');
}

function extractProseText(block: SpecBlock): string {
  if (block.type === 'heading') {
    return block.raw.replace(/^#{1,6}\s+/, '');
  }
  if (block.type === 'blockquote') {
    return block.raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^>\s?/, ''))
      .join('\n');
  }
  if (block.type === 'code') {
    return block.value ?? block.raw;
  }
  return block.raw;
}

function wrapProseContainer(block: SpecBlock, innerHtml: string, isGherkin = false): string {
  switch (block.type) {
    case 'heading': {
      const depth = Math.min(6, Math.max(1, block.depth ?? 1));
      return `<h${depth} class="spec-h${depth}">${innerHtml}</h${depth}>`;
    }
    case 'blockquote':
      return `<blockquote>${innerHtml}</blockquote>`;
    case 'code': {
      const cls = isGherkin ? 'spec-code spec-gherkin' : 'spec-code';
      return `<pre class="${cls}" data-lang="${escapeHtml(block.lang ?? '')}"><code>${innerHtml}</code></pre>`;
    }
    default:
      return `<p>${innerHtml}</p>`;
  }
}

function renderTableRowCells(
  row: TableRowDiff,
  colCount: number,
  entryId: string,
  renderInline: (t: string, allowBr?: boolean) => string,
  columns: TableColumnDiff[] | undefined,
  mode: DiffUiMode
): string {
  const rowCls =
    row.kind === 'added'
      ? 'sb-diff-row-added'
      : row.kind === 'removed'
        ? 'sb-diff-row-removed'
        : row.kind === 'modified'
          ? 'sb-diff-row-modified'
          : 'sb-diff-row-unchanged';

  const changed = new Set(row.changedCols ?? []);
  const cells: string[] = [];

  for (let i = 0; i < colCount; i++) {
    const colKind = columns?.[i]?.kind ?? 'unchanged';
    const oldVal = row.oldRow?.[i] ?? '';
    const newVal = row.newRow?.[i] ?? '';

    if (colKind === 'added') {
      if (row.kind === 'removed') {
        cells.push('<td class="sb-diff-col-added"></td>');
      } else {
        cells.push(`<td class="sb-diff-col-added"><ins class="sb-diff-add">${renderInline(newVal, true)}</ins></td>`);
      }
    } else if (colKind === 'removed') {
      if (row.kind === 'added') {
        cells.push('<td class="sb-diff-col-removed"></td>');
      } else {
        cells.push(`<td class="sb-diff-col-removed"><del class="sb-diff-del">${renderInline(oldVal, true)}</del></td>`);
      }
    } else if (row.kind === 'added') {
      cells.push(`<td><ins class="sb-diff-add">${renderInline(newVal, true)}</ins></td>`);
    } else if (row.kind === 'removed') {
      cells.push(`<td><del class="sb-diff-del">${renderInline(oldVal, true)}</del></td>`);
    } else if (row.kind === 'modified' && changed.has(i)) {
      cells.push(
        `<td><del class="sb-diff-del">${renderInline(oldVal, true)}</del> → <ins class="sb-diff-add">${renderInline(newVal, true)}</ins></td>`
      );
    } else {
      const val = row.newRow ? newVal : oldVal;
      cells.push(`<td>${renderInline(val, true)}</td>`);
    }
  }

  const actionsHtml =
    row.kind === 'unchanged' || mode === 'history'
      ? '<td class="sb-diff-row-actions"></td>'
      : `<td class="sb-diff-row-actions">` +
        diffActionButtonsHtml('row', 'data-diff-row-act', ` data-diff-entry="${escapeHtml(entryId)}" data-diff-row="${row.rowIndex}"`, '', mode) +
        `</td>`;

  return `<tr class="${rowCls}" data-diff-row="${row.rowIndex}">${cells.join('')}${actionsHtml}</tr>`;
}

const DIFF_ROW_ACTIONS_COL_WIDTH = 64;

function renderTableDiffHtml(
  entry: BlockDiffEntry,
  renderInline: (t: string, allowBr?: boolean) => string,
  mode: DiffUiMode,
  colWidths?: number[]
): string {
  const tableDiff = entry.tableDiff;
  if (!tableDiff) return '';
  const columns = tableDiff.columns;
  const colCount = columns ? columns.length : tableDiff.headers.length;
  const hasWidths = Boolean(colWidths && colWidths.length === colCount);
  const colgroupHtml = hasWidths
    ? `<colgroup>${colWidths!
        .map((w) => (w > 0 ? `<col style="width:${w}px;min-width:${w}px;">` : '<col>'))
        .join('')}<col style="width:${DIFF_ROW_ACTIONS_COL_WIDTH}px;min-width:${DIFF_ROW_ACTIONS_COL_WIDTH}px;"></colgroup>`
    : '';
  const totalWidth = hasWidths
    ? colWidths!.reduce((sum, w) => sum + (w > 0 ? w : 140), 0) + DIFF_ROW_ACTIONS_COL_WIDTH
    : 0;
  const tableStyle = hasWidths ? ` style="table-layout:fixed;width:${totalWidth}px;"` : '';
  const ths = (columns ?? tableDiff.headers.map((header, colIndex) => ({ colIndex, kind: 'unchanged' as const, header })))
    .map((col, idx) => {
      const w = hasWidths ? colWidths![idx] : 0;
      const style = w > 0 ? ` style="width:${w}px;min-width:${w}px;"` : '';
      if (col.kind === 'added') {
        return `<th class="sb-diff-col-added"${style}><ins class="sb-diff-add">${renderInline(col.header, true)}</ins></th>`;
      }
      if (col.kind === 'removed') {
        return `<th class="sb-diff-col-removed"${style}><del class="sb-diff-del">${renderInline(col.header, true)}</del></th>`;
      }
      return `<th${style}>${renderInline(col.header, true)}</th>`;
    })
    .join('');
  const trs = tableDiff.rows
    .map((row) => renderTableRowCells(row, colCount, entry.id, renderInline, columns, mode))
    .join('');

  return (
    `<div class="spec-table-wrap sb-diff-table-wrap">` +
    `<table${tableStyle}>${colgroupHtml}<thead><tr>${ths}<th class="sb-diff-row-actions-col"></th></tr></thead>` +
    `<tbody>${trs}</tbody></table></div>`
  );
}

function renderDiagramBody(entry: BlockDiffEntry): string {
  const block = entry.newBlock ?? entry.oldBlock;
  if (!block) return '';
  if (block.type === 'htmlDiagram' || block.type === 'diagram') {
    const title = escapeHtml(
      block.diagram?.title ?? block.diagramTitle ?? block.diagram?.path ?? block.diagramPath ?? 'Diagram'
    );
    const path = escapeHtml(block.diagram?.path ?? block.diagramPath ?? '');
    if (block.diagram?.source === 'fence' && block.diagram.code) {
      return `<pre class="spec-code" data-lang="${escapeHtml(block.lang ?? 'mermaid')}"><code>${escapeHtml(block.diagram.code)}</code></pre>`;
    }
    return `<div class="sb-diff-diagram-preview"><strong>${title}</strong>${path ? ` <code>${path}</code>` : ''}</div>`;
  }
  return renderCodeBlockHtml(block.value ?? '', block.lang ?? 'mermaid');
}

export function renderDiffBlockHtml(
  entry: BlockDiffEntry,
  renderInline: (text: string, allowBr?: boolean) => string,
  mode: DiffUiMode = 'review',
  tableColWidths?: number[]
): string {
  const escapedId = escapeHtml(entry.id);
  const statusLabel =
    entry.status === 'added' ? 'Added' : entry.status === 'removed' ? 'Removed' : 'Modified';
  const diagramBadge = entry.isDiagram ? '<span class="sb-diff-badge">Updated externally</span>' : '';

  const actionsHtml =
    mode === 'history' || entry.listRows
      ? ''
      : `<div class="sb-diff-actions">` +
        diffActionButtonsHtml('change', 'data-diff-act', ` data-diff-entry="${escapedId}"`, ' sb-diff-btn', mode) +
        `</div>`;

  const statusHtml = `<span class="sb-diff-status sb-sr-only">${statusLabel}</span>`;
  // A list has its buttons on each changed item, so it needs no block toolbar.
  const headerHtml = entry.listRows ? statusHtml : `<div class="sb-diff-header">${statusHtml}${diagramBadge}${actionsHtml}</div>`;

  let bodyHtml = '';
  const refBlock = entry.newBlock ?? entry.oldBlock;

  if (entry.listRows) {
    bodyHtml = renderListRowsHtml(entry, renderInline, mode);
  } else if (entry.tableDiff) {
    bodyHtml = renderTableDiffHtml(entry, renderInline, mode, tableColWidths);
  } else if (entry.isDiagram) {
    bodyHtml = renderDiagramBody(entry);
  } else if (entry.wordTokens && refBlock) {
    const isCode = refBlock.type === 'code';
    const isGherkin = isCode && isGherkinBlock(refBlock.value ?? refBlock.raw, refBlock.lang);
    bodyHtml = wrapProseContainer(
      refBlock,
      renderTokensHtml(entry.wordTokens, isCode, renderInline, isGherkin),
      isGherkin
    );
  } else if (entry.status === 'added' && entry.newBlock) {
    const isCode = entry.newBlock.type === 'code';
    const text = extractProseText(entry.newBlock);
    const isGherkin = isCode && isGherkinBlock(text, entry.newBlock.lang);
    bodyHtml = wrapProseContainer(
      entry.newBlock,
      renderWholeBlockHtml(text, 'add', isCode, renderInline, isGherkin),
      isGherkin
    );
  } else if (entry.status === 'removed' && entry.oldBlock) {
    const isCode = entry.oldBlock.type === 'code';
    const text = extractProseText(entry.oldBlock);
    const isGherkin = isCode && isGherkinBlock(text, entry.oldBlock.lang);
    bodyHtml = wrapProseContainer(
      entry.oldBlock,
      renderWholeBlockHtml(text, 'del', isCode, renderInline, isGherkin),
      isGherkin
    );
  } else if (refBlock) {
    bodyHtml = `<div class="sb-diff-raw">${escapeHtml(refBlock.raw)}</div>`;
  }

  return `<div class="sb-diff-block sb-diff-${entry.status}" data-diff-entry="${escapedId}">${headerHtml}<div class="sb-diff-body">${bodyHtml}</div></div>`;
}

export function createJumpPillController(
  container: HTMLElement,
  callbacks: JumpPillCallbacks
): JumpPillController {
  const doc = container.ownerDocument;
  const pillEl = doc.createElement('div');
  pillEl.className = 'sb-jump-pill';
  pillEl.hidden = true;
  pillEl.style.display = 'none';

  pillEl.innerHTML =
    `<span class="sb-jump-compare-meta" hidden></span>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-jump-btn" data-jump-act="prev" title="Previous change" aria-label="Previous change">${iconSvg('arrow-up', 14)}</button>` +
    `<span class="sb-jump-count"></span>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-jump-btn" data-jump-act="next" title="Next change" aria-label="Next change">${iconSvg('arrow-down', 14)}</button>` +
    `<span class="sb-jump-sep" aria-hidden="true"></span>` +
    `<button type="button" class="sb-jump-link sb-jump-accept-all" data-jump-act="accept-all">Accept All</button>` +
    `<button type="button" class="sb-jump-link sb-jump-reject-all" data-jump-act="reject-all" title="${ACTION_LABELS.review.rejectAllTitle}">Reject All</button>` +
    `<span class="sb-jump-sep sb-jump-exit-sep" aria-hidden="true" hidden></span>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-jump-btn sb-jump-exit" data-jump-act="exit-compare" title="Close (Esc)" aria-label="Exit compare" hidden>${iconSvg('close', 14)}</button>`;
  let mode: DiffUiMode = 'review';
  let compareInfo: CompareBarInfo | null = null;

  container.appendChild(pillEl);

  const countEl = pillEl.querySelector('.sb-jump-count') as HTMLElement;
  const compareMetaEl = pillEl.querySelector('.sb-jump-compare-meta') as HTMLElement | null;
  const prevBtn = pillEl.querySelector('[data-jump-act="prev"]') as HTMLElement | null;
  const nextBtn = pillEl.querySelector('[data-jump-act="next"]') as HTMLElement | null;
  const sepEl = pillEl.querySelector('.sb-jump-sep') as HTMLElement | null;
  const acceptAllBtn = pillEl.querySelector('[data-jump-act="accept-all"]') as HTMLElement | null;
  const rejectAllBtn = pillEl.querySelector('[data-jump-act="reject-all"]') as HTMLElement | null;
  const exitSepEl = pillEl.querySelector('.sb-jump-exit-sep') as HTMLElement | null;
  const exitBtn = pillEl.querySelector('[data-jump-act="exit-compare"]') as HTMLElement | null;

  let currentEntries: BlockDiffEntry[] = [];
  let activeIndex = -1;

  function setHidden(el: HTMLElement | null, hide: boolean) {
    if (!el) return;
    el.hidden = hide;
    if (el.style) el.style.display = hide ? 'none' : '';
  }

  function renderState() {
    const inCompare = (mode === 'compare' || mode === 'history') && compareInfo !== null;
    const n = currentEntries.length;
    if (n === 0 && !inCompare) {
      pillEl.hidden = true;
      pillEl.style.display = 'none';
      countEl.textContent = '0 sections updated';
      return;
    }
    pillEl.hidden = false;
    pillEl.style.display = '';
    const ref = inCompare && compareInfo
      ? `${compareInfo.scopeLabel ? `${compareInfo.scopeLabel} · ` : ''}${mode === 'history' ? 'Changes in' : 'vs'} ${compareInfo.shortHash}: ${compareInfo.label}`
      : '';
    pillEl.title = ref;
    const uncertainty = inCompare ? compareInfo?.authorUncertainty : undefined;
    setHidden(compareMetaEl, !uncertainty);
    if (compareMetaEl) {
      compareMetaEl.textContent = '';
      if (uncertainty && compareMetaEl.ownerDocument) {
        const badge = compareMetaEl.ownerDocument.createElement('span');
        badge.className = 'sb-author-uncertain';
        badge.title = uncertainty.details;
        badge.setAttribute('aria-label', uncertainty.details);
        badge.tabIndex = 0;
        badge.innerHTML = iconSvg('info', 12);
        compareMetaEl.appendChild(badge);
      }
    }
    const hasDiffs = n > 0;
    setHidden(prevBtn, !hasDiffs);
    setHidden(nextBtn, !hasDiffs);
    setHidden(sepEl, !hasDiffs && mode !== 'history');
    // In compare / history mode, Exit already leaves the diff view; Hide All is redundant.
    setHidden(acceptAllBtn, !hasDiffs || mode === 'compare' || mode === 'history');
    setHidden(rejectAllBtn, !hasDiffs && mode !== 'history');
    setHidden(exitSepEl, !inCompare);
    setHidden(exitBtn, !inCompare);
    if (mode === 'compare' || mode === 'history') {
      if (rejectAllBtn) {
        const scope = compareInfo?.scopeLabel;
        rejectAllBtn.innerHTML = `${iconSvg('restore', 13)}<span>${scope ? 'Restore part' : ACTION_LABELS[mode].rejectAll}</span>`;
        rejectAllBtn.title = scope
          ? `Restore only "${scope}" (asks to confirm; press Save to write)`
          : ACTION_LABELS[mode].rejectAllTitle;
      }
      countEl.textContent = !hasDiffs ? 'No changes' : activeIndex < 0 ? `${n}` : `${activeIndex + 1}/${n}`;
    } else {
      countEl.textContent = `${n} ${n === 1 ? 'section' : 'sections'} updated`;
    }
  }

  function stepJump(delta: 1 | -1) {
    if (currentEntries.length === 0) return;
    const resolved = callbacks.resolveJumpIndex?.(delta, currentEntries, activeIndex);
    if (typeof resolved === 'number' && resolved >= 0 && resolved < currentEntries.length) {
      activeIndex = resolved;
    } else if (activeIndex < 0 || activeIndex >= currentEntries.length) {
      activeIndex = delta >= 0 ? 0 : currentEntries.length - 1;
    } else {
      activeIndex = (activeIndex + delta + currentEntries.length) % currentEntries.length;
    }
    renderState();
    callbacks.onJump(currentEntries[activeIndex].id);
  }

  const onClick = (ev: Event) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest?.('[data-jump-act]') as HTMLElement | null;
    if (!btn) return;
    const act = btn.getAttribute('data-jump-act');
    if (act === 'prev') {
      stepJump(-1);
    } else if (act === 'next') {
      stepJump(1);
    } else if (act === 'accept-all') {
      callbacks.onAcceptAll();
    } else if (act === 'reject-all') {
      callbacks.onRejectAll();
    } else if (act === 'exit-compare') {
      callbacks.onExitCompare?.();
    }
  };

  pillEl.addEventListener('click', onClick);

  return {
    element: pillEl,
    update(entries: BlockDiffEntry[]) {
      currentEntries = [...entries];
      if (currentEntries.length === 0 || activeIndex >= currentEntries.length) {
        activeIndex = -1;
      }
      renderState();
    },
    setMode(next: DiffUiMode) {
      if (next === mode) return;
      mode = next;
      const l = ACTION_LABELS[mode];
      if (acceptAllBtn) acceptAllBtn.textContent = l.acceptAll;
      if (rejectAllBtn) {
        rejectAllBtn.textContent = l.rejectAll;
        rejectAllBtn.title = l.rejectAllTitle;
      }
      renderState();
    },
    setCompareInfo(info: CompareBarInfo | null) {
      compareInfo = info;
      activeIndex = -1;
      renderState();
    },
    setActiveEntry(entryId: string) {
      const idx = currentEntries.findIndex((e) => e.id === entryId);
      if (idx >= 0) activeIndex = idx;
      renderState();
    },
    getActiveIndex: () => activeIndex,
    destroy() {
      pillEl.removeEventListener('click', onClick);
      pillEl.remove();
    },
  };
}

/**
 * Picks the next or previous diff index relative to the current viewport.
 * Keeps sequential stepping while `currentIndex` is visible in the viewport,
 * and re-anchors to the next change below (or previous change above) the viewport
 * midpoint after manual scrolling.
 */
export function pickNextDiffIndex(
  delta: 1 | -1,
  rects: ReadonlyArray<{ top: number; bottom: number } | null>,
  viewportHeight: number,
  currentIndex: number
): number {
  const n = rects.length;
  if (n === 0) return -1;
  const vh = viewportHeight > 0 ? viewportHeight : 800;
  if (currentIndex >= 0 && currentIndex < n) {
    const cur = rects[currentIndex];
    if (cur && cur.bottom > 0 && cur.top < vh) {
      return (currentIndex + delta + n) % n;
    }
  }
  const mid = vh / 2;
  if (delta > 0) {
    for (let i = 0; i < n; i++) {
      const r = rects[i];
      if (r && r.top > mid + 8) return i;
    }
    return 0;
  }
  for (let i = n - 1; i >= 0; i--) {
    const r = rects[i];
    if (r && r.bottom < mid - 8) return i;
  }
  return n - 1;
}
