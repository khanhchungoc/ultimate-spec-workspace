import { escapeHtml, renderCodeBlockHtml } from '../markdown/renderer.ts';
import { iconSvg, type IconName } from '../ui/icons.ts';
import type { SpecBlock } from '../markdown/parser.ts';
import type {
  BlockDiffEntry,
  DiffDisplayMode,
  TableColumnDiff,
  TableRowDiff,
  WordDiffToken,
} from './diffEngine.ts';

export interface JumpPillCallbacks {
  onJump: (entryId: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}

/** `review`: outside (AI) changes. `compare`: differences from an older version (Version History). */
export type DiffUiMode = 'review' | 'compare';

const ACTION_LABELS: Record<DiffUiMode, { accept: string; reject: string; rejectIcon: IconName; acceptAll: string; rejectAll: string }> = {
  review: { accept: 'Accept', reject: 'Reject', rejectIcon: 'close', acceptAll: 'Accept All', rejectAll: 'Reject All' },
  compare: { accept: 'Hide', reject: 'Restore old', rejectIcon: 'undo', acceptAll: 'Hide All', rejectAll: 'Restore All' },
};

/**
 * Accept / reject (Hide / Restore) buttons for a changed block (`change`) or table row (`row`).
 * `actAttr` is `data-diff-act` or `data-diff-row-act`; `extraAttrs` is pre-escaped attribute text.
 */
export function diffActionButtonsHtml(
  target: 'change' | 'row',
  actAttr: 'data-diff-act' | 'data-diff-row-act',
  extraAttrs: string,
  extraClass: string,
  mode: DiffUiMode = 'review'
): string {
  const l = ACTION_LABELS[mode];
  const acceptLabel = `${l.accept} ${target}`;
  const rejectLabel = mode === 'compare' ? `Restore old ${target === 'row' ? 'row' : 'version'}` : `${l.reject} ${target}`;
  return (
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-diff-mini-btn${extraClass} sb-diff-accept" ${actAttr}="accept"${extraAttrs} title="${acceptLabel}" aria-label="${acceptLabel}">${iconSvg('check', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-diff-mini-btn${extraClass} sb-diff-reject" ${actAttr}="reject"${extraAttrs} title="${rejectLabel}" aria-label="${rejectLabel}">${iconSvg(l.rejectIcon, 14)}</button>`
  );
}

export interface JumpPillController {
  update: (entries: BlockDiffEntry[]) => void;
  setMode: (mode: DiffUiMode) => void;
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

/** One block-level line. Changed lines carry the margin-bar classes (see spec-browser.css). */
function diffLineHtml(innerHtml: string, kind: DiffLineKind, isCode: boolean): string {
  const cls = kind === 'same' ? 'sb-diff-line' : `sb-diff-line is-changed is-${kind}`;
  // Empty lines still need height: <br> in prose, a preserved newline in <pre>.
  const body = innerHtml === '' ? (isCode ? '\n' : '<br>') : innerHtml;
  return `<span class="${cls}">${body}</span>`;
}

function renderTokensHtml(
  tokens: WordDiffToken[],
  isCode: boolean,
  renderInline: (t: string, allowBr?: boolean) => string
): string {
  return splitTokensIntoLines(tokens)
    .map((line) => {
      const inner = line.tokens
        .map((tok) => {
          const html = isCode ? escapeHtml(tok.text) : renderInline(tok.text, true);
          if (tok.kind === 'add') return `<ins class="sb-diff-add">${html}</ins>`;
          if (tok.kind === 'del') return `<del class="sb-diff-del">${html}</del>`;
          return html;
        })
        .join('');
      return diffLineHtml(inner, line.kind, isCode);
    })
    .join('');
}

/** Whole added / removed block: every line is a changed line. */
function renderWholeBlockHtml(
  text: string,
  kind: 'add' | 'del',
  isCode: boolean,
  renderInline: (t: string, allowBr?: boolean) => string
): string {
  const tag = kind === 'add' ? 'ins' : 'del';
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

function wrapProseContainer(block: SpecBlock, innerHtml: string): string {
  switch (block.type) {
    case 'heading': {
      const depth = Math.min(6, Math.max(1, block.depth ?? 1));
      return `<h${depth} class="spec-h${depth}">${innerHtml}</h${depth}>`;
    }
    case 'blockquote':
      return `<blockquote>${innerHtml}</blockquote>`;
    case 'list':
      return `<div class="sb-diff-list">${innerHtml}</div>`;
    case 'code':
      return `<pre class="spec-code" data-lang="${escapeHtml(block.lang ?? '')}"><code>${innerHtml}</code></pre>`;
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
    row.kind === 'unchanged'
      ? '<td class="sb-diff-row-actions"></td>'
      : `<td class="sb-diff-row-actions">` +
        diffActionButtonsHtml('row', 'data-diff-row-act', ` data-diff-entry="${escapeHtml(entryId)}" data-diff-row="${row.rowIndex}"`, '', mode) +
        `</td>`;

  return `<tr class="${rowCls}" data-diff-row="${row.rowIndex}">${cells.join('')}${actionsHtml}</tr>`;
}

function renderTableDiffHtml(
  entry: BlockDiffEntry,
  renderInline: (t: string, allowBr?: boolean) => string,
  mode: DiffUiMode
): string {
  const tableDiff = entry.tableDiff;
  if (!tableDiff) return '';
  const columns = tableDiff.columns;
  const colCount = columns ? columns.length : tableDiff.headers.length;
  const ths = (columns ?? tableDiff.headers.map((header, colIndex) => ({ colIndex, kind: 'unchanged' as const, header })))
    .map((col) => {
      if (col.kind === 'added') {
        return `<th class="sb-diff-col-added"><ins class="sb-diff-add">${renderInline(col.header, true)}</ins></th>`;
      }
      if (col.kind === 'removed') {
        return `<th class="sb-diff-col-removed"><del class="sb-diff-del">${renderInline(col.header, true)}</del></th>`;
      }
      return `<th>${renderInline(col.header, true)}</th>`;
    })
    .join('');
  const trs = tableDiff.rows
    .map((row) => renderTableRowCells(row, colCount, entry.id, renderInline, columns, mode))
    .join('');

  return (
    `<div class="spec-table-wrap sb-diff-table-wrap">` +
    `<table><thead><tr>${ths}<th class="sb-diff-row-actions-col"></th></tr></thead>` +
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
  mode: DiffUiMode = 'review'
): string {
  const escapedId = escapeHtml(entry.id);
  const statusLabel =
    entry.status === 'added' ? 'Added' : entry.status === 'removed' ? 'Removed' : 'Modified';
  const diagramBadge = entry.isDiagram ? '<span class="sb-diff-badge">Updated externally</span>' : '';

  const headerHtml =
    `<div class="sb-diff-header">` +
    `<span class="sb-diff-status sb-sr-only">${statusLabel}</span>` +
    diagramBadge +
    `<div class="sb-diff-actions">` +
    diffActionButtonsHtml('change', 'data-diff-act', ` data-diff-entry="${escapedId}"`, ' sb-diff-btn', mode) +
    `</div>` +
    `</div>`;

  let bodyHtml = '';
  const refBlock = entry.newBlock ?? entry.oldBlock;

  if (entry.tableDiff) {
    bodyHtml = renderTableDiffHtml(entry, renderInline, mode);
  } else if (entry.isDiagram) {
    bodyHtml = renderDiagramBody(entry);
  } else if (entry.wordTokens && refBlock) {
    const isCode = refBlock.type === 'code';
    bodyHtml = wrapProseContainer(refBlock, renderTokensHtml(entry.wordTokens, isCode, renderInline));
  } else if (entry.status === 'added' && entry.newBlock) {
    const isCode = entry.newBlock.type === 'code';
    bodyHtml = wrapProseContainer(
      entry.newBlock,
      renderWholeBlockHtml(extractProseText(entry.newBlock), 'add', isCode, renderInline)
    );
  } else if (entry.status === 'removed' && entry.oldBlock) {
    const isCode = entry.oldBlock.type === 'code';
    bodyHtml = wrapProseContainer(
      entry.oldBlock,
      renderWholeBlockHtml(extractProseText(entry.oldBlock), 'del', isCode, renderInline)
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
    `<span class="sb-jump-count"></span>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-jump-btn" data-jump-act="prev" title="Previous change" aria-label="Previous change">${iconSvg('arrow-up', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-btn-icon sb-jump-btn" data-jump-act="next" title="Next change" aria-label="Next change">${iconSvg('arrow-down', 14)}</button>` +
    `<button type="button" class="sb-btn sb-btn-compact primary sb-jump-accept-all" data-jump-act="accept-all">Accept All</button>` +
    `<button type="button" class="sb-btn sb-btn-compact sb-jump-reject-all" data-jump-act="reject-all">Reject All</button>`;
  let mode: DiffUiMode = 'review';

  container.appendChild(pillEl);

  const countEl = pillEl.querySelector('.sb-jump-count') as HTMLElement;

  let currentEntries: BlockDiffEntry[] = [];
  let activeIndex = -1;

  function renderState() {
    if (currentEntries.length === 0) {
      pillEl.hidden = true;
      pillEl.style.display = 'none';
      countEl.textContent = '0 sections updated';
      return;
    }
    pillEl.hidden = false;
    pillEl.style.display = '';
    const n = currentEntries.length;
    countEl.textContent =
      mode === 'compare'
        ? `${n} ${n === 1 ? 'difference' : 'differences'}`
        : `${n} ${n === 1 ? 'section' : 'sections'} updated`;
  }

  function stepJump(delta: number) {
    if (currentEntries.length === 0) return;
    if (activeIndex < 0 || activeIndex >= currentEntries.length) {
      activeIndex = delta >= 0 ? 0 : currentEntries.length - 1;
    } else {
      activeIndex = (activeIndex + delta + currentEntries.length) % currentEntries.length;
    }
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
    }
  };

  pillEl.addEventListener('click', onClick);

  return {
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
      (pillEl.querySelector('[data-jump-act="accept-all"]') as HTMLElement).textContent = l.acceptAll;
      (pillEl.querySelector('[data-jump-act="reject-all"]') as HTMLElement).textContent = l.rejectAll;
      renderState();
    },
    getActiveIndex: () => activeIndex,
    destroy() {
      pillEl.removeEventListener('click', onClick);
      pillEl.remove();
    },
  };
}
