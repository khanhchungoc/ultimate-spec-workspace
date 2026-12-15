export interface TableConfig {
  freezeCols: number;
  freezeRows?: number;
  colWidths: number[];
}

const TABLE_CONFIG_COMMENT_RE = /^\s*<!--\s*table-config:\s*([\s\S]*?)\s*-->\s*$/i;
const BULLET_LINE_RE = /^([ \t]*)([-*+])\s+(.*)$/;
const ORDERED_LINE_RE = /^([ \t]*)(\d+)\.\s+(.*)$/;

/**
 * Parses a `<!-- table-config: ... -->` HTML comment into partial config values.
 * Returns null if the input is not a `table-config:` comment.
 */
export function parseTableConfigComment(rawHtmlComment: string): Partial<TableConfig> | null {
  const match = rawHtmlComment.match(TABLE_CONFIG_COMMENT_RE);
  if (!match) return null;

  const body = match[1] ?? '';
  const result: Partial<TableConfig> = {};

  const freezeMatch = body.match(/(?:^|\s)freeze=(\d+)(?=\s|$)/i);
  if (freezeMatch) {
    const parsed = Number(freezeMatch[1]);
    if (Number.isInteger(parsed) && parsed >= 1) {
      result.freezeCols = parsed;
    } else if (Number.isFinite(parsed) && parsed >= 0) {
      result.freezeCols = Math.max(1, Math.round(parsed));
    }
  }

  const freezeRowsMatch = body.match(/(?:^|\s)rows=(\d+)(?=\s|$)/i);
  if (freezeRowsMatch) {
    const parsed = Number(freezeRowsMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 1) {
      result.freezeRows = Math.max(1, Math.round(parsed));
    }
  }

  const widthsMatch = body.match(/(?:^|\s)widths=([^\s]+)(?=\s|$)/i);
  if (widthsMatch) {
    const widths = widthsMatch[1]
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
      .map((n) => Math.max(60, Math.round(n)));
    if (widths.length > 0) {
      result.colWidths = widths;
    }
  }

  return result;
}

/**
 * Serializes the freeze settings of a TableConfig into `<!-- table-config: ... -->`,
 * or returns '' when there are no non-default freeze settings to persist.
 * Column widths are personal (user settings) and are never written to the file;
 * `widths=` is still parsed from older files for backward compatibility.
 */
export function serializeTableConfigComment(config: Partial<TableConfig>): string {
  const freeze =
    config.freezeCols !== undefined && Number.isFinite(config.freezeCols)
      ? Math.round(config.freezeCols)
      : undefined;
  const freezeRows =
    config.freezeRows !== undefined && Number.isFinite(config.freezeRows)
      ? Math.round(config.freezeRows)
      : undefined;

  const parts: string[] = [];
  if (freeze !== undefined && freeze > 1) {
    parts.push(`freeze=${freeze}`);
  }
  if (freezeRows !== undefined && freezeRows > 1) {
    parts.push(`rows=${freezeRows}`);
  }
  return parts.length ? `<!-- table-config: ${parts.join(' ')} -->` : '';
}

/**
 * Scales table column widths proportionally so their total matches `containerWidth`
 * (the current UI width), respecting `minColWidth` when space allows.
 */
export function computeFitToWidthColumnWidths(
  currentWidths: number[],
  containerWidth: number,
  minColWidth = 40
): number[] {
  const count = currentWidths.length;
  if (count === 0) return [];
  const target = Math.max(count * 24, Math.floor(containerWidth));
  const safeWidths = currentWidths.map((w) => (Number.isFinite(w) && w > 0 ? w : 140));

  if (count * minColWidth > target) {
    const base = Math.floor(target / count);
    let rem = target - base * count;
    return safeWidths.map(() => {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem -= 1;
      return base + extra;
    });
  }

  const fixed = new Array<number>(count).fill(0);
  const flexible = new Set<number>(safeWidths.map((_, i) => i));
  let remainingTarget = target;

  while (flexible.size > 0) {
    let flexSum = 0;
    for (const idx of flexible) flexSum += safeWidths[idx];
    if (flexSum <= 0) break;

    let clampedAny = false;
    for (const idx of Array.from(flexible)) {
      const scaled = (safeWidths[idx] / flexSum) * remainingTarget;
      if (scaled < minColWidth) {
        fixed[idx] = minColWidth;
        remainingTarget -= minColWidth;
        flexible.delete(idx);
        clampedAny = true;
      }
    }
    if (!clampedAny) {
      const flexList = Array.from(flexible);
      let allocated = 0;
      flexList.forEach((idx, pos) => {
        if (pos === flexList.length - 1) {
          fixed[idx] = Math.max(minColWidth, Math.round(remainingTarget - allocated));
        } else {
          const w = Math.max(minColWidth, Math.round((safeWidths[idx] / flexSum) * remainingTarget));
          fixed[idx] = w;
          allocated += w;
        }
      });
      break;
    }
  }

  return fixed;
}

export interface AutoTableColumnWidthOptions {
  minColWidth?: number;
  /** Optional cap per column (none by default: a column may grow to its one-line width). */
  maxSingleLineWidth?: number;
  /** Narrowest a wrapping column gets before the table scrolls sideways instead. */
  wrapFloorWidth?: number;
  /**
   * Measured one-line width (px) of each column's widest cell, padding included.
   * When missing, widths are estimated from character counts.
   */
  contentWidths?: number[];
}

function visibleCellLineLength(cellMd: string): number {
  const cleaned = cellMd
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<img\s+[^>]*>/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~]{1,3}/g, '');
  let maxLen = 0;
  for (const line of splitCellLines(cleaned)) {
    const len = line.trim().length;
    if (len > maxLen) maxLen = len;
  }
  return maxLen;
}

/**
 * Content-hugging column widths. Each column is as wide as its longest line,
 * so the table never adds empty space. When the total does not fit
 * `containerWidth`, columns that fit an even share keep one line and the
 * remaining space goes to the long columns in proportion to their length,
 * so they wrap to about the same number of lines (shortest possible rows).
 */
export function computeAutoTableColumnWidths(
  headers: string[],
  rows: string[][],
  containerWidth: number,
  opts: AutoTableColumnWidthOptions = {}
): number[] {
  const count = headers.length;
  if (count === 0) return [];

  const minColWidth = opts.minColWidth ?? 56;
  const wrapFloorWidth = opts.wrapFloorWidth ?? 140;
  const maxSingleLineWidth = opts.maxSingleLineWidth ?? Number.POSITIVE_INFINITY;
  const charPx = 7.8;
  const cellPadPx = 30;

  const desired = headers.map((header, colIdx) => {
    let natural = opts.contentWidths?.[colIdx];
    if (!(natural && natural > 0)) {
      let maxChars = visibleCellLineLength(header);
      for (const row of rows) {
        const len = visibleCellLineLength(row[colIdx] ?? '');
        if (len > maxChars) maxChars = len;
      }
      natural = maxChars * charPx + cellPadPx;
    }
    return Math.max(minColWidth, Math.min(maxSingleLineWidth, Math.ceil(natural)));
  });

  const target = Math.floor(containerWidth);
  if (desired.reduce((a, b) => a + b, 0) <= target) return desired;

  // Columns that fit an even share of what is left stay on one line.
  const widths = new Array<number>(count).fill(0);
  const open = new Set(desired.map((_, i) => i));
  let remaining = target;
  let settled = true;
  while (settled && open.size > 0) {
    settled = false;
    const share = remaining / open.size;
    for (const i of Array.from(open)) {
      if (desired[i] <= share) {
        widths[i] = desired[i];
        remaining -= desired[i];
        open.delete(i);
        settled = true;
      }
    }
  }

  // Long columns split the rest by length; lock columns that hit their floor first so
  // remaining space goes to wider columns before triggering sideways scroll.
  while (open.size > 0) {
    let openSum = 0;
    for (const i of open) openSum += desired[i];
    if (openSum <= 0) break;

    const iterRemaining = Math.max(0, remaining);
    let clampedAny = false;
    for (const i of Array.from(open)) {
      const floor = Math.min(desired[i], wrapFloorWidth);
      if ((desired[i] / openSum) * iterRemaining < floor) {
        widths[i] = floor;
        remaining -= floor;
        open.delete(i);
        clampedAny = true;
      }
    }
    if (!clampedAny) {
      for (const i of open) {
        const floor = Math.min(desired[i], wrapFloorWidth);
        widths[i] = Math.max(floor, Math.floor((desired[i] / openSum) * iterRemaining));
      }
      break;
    }
  }
  return widths;
}

/** Splits cell markdown on `<br>` / newlines, but never inside a backtick code span. */
export function splitCellLines(cellMd: string): string[] {
  const out: string[] = [];
  let current = '';
  let i = 0;
  while (i < cellMd.length) {
    if (cellMd[i] === '`') {
      const run = /^`+/.exec(cellMd.slice(i))![0];
      const close = cellMd.indexOf(run, i + run.length);
      const isExactClose = close >= 0 && cellMd[close + run.length] !== '`';
      if (isExactClose) {
        current += cellMd.slice(i, close + run.length);
        i = close + run.length;
        continue;
      }
      current += run;
      i += run.length;
      continue;
    }
    const br = /^(?:<br\s*\/?>|\r?\n)/i.exec(cellMd.slice(i));
    if (br) {
      out.push(current);
      current = '';
      i += br[0].length;
      continue;
    }
    current += cellMd[i];
    i++;
  }
  out.push(current);
  return out;
}

/**
 * Renders GFM table cell markdown into HTML, grouping consecutive bullet or
 * numbered lines into `<ul>` / `<ol>` lists and joining prose segments with `<br>`.
 */
export function renderTableCellHtml(
  cellMd: string,
  renderInline: (text: string, allowBr?: boolean) => string
): string {
  if (!cellMd) return '';

  const segments = splitCellLines(cellMd);
  type BulletMarker = '-' | '*' | '+';
  type CellListItem = { text: string; bullet?: BulletMarker; children: CellListNode[] };
  type CellListNode = { kind: 'ul' | 'ol'; indent: number; start?: number; items: CellListItem[] };
  type Chunk =
    | { kind: 'list'; root: CellListNode }
    | { kind: 'prose'; lines: string[] };

  const chunks: Chunk[] = [];
  const stack: CellListNode[] = [];

  const pushProse = (line: string) => {
    stack.length = 0;
    const last = chunks[chunks.length - 1];
    if (last && last.kind === 'prose') {
      last.lines.push(line);
    } else {
      chunks.push({ kind: 'prose', lines: [line] });
    }
  };

  const pushListItem = (
    kind: 'ul' | 'ol',
    indent: number,
    itemText: string,
    bullet?: BulletMarker,
    start?: number
  ) => {
    while (stack.length > 0 && indent < stack[stack.length - 1].indent) {
      stack.pop();
    }

    if (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (indent > top.indent && top.items.length > 0) {
        const childList: CellListNode = { kind, indent, start, items: [] };
        top.items[top.items.length - 1].children.push(childList);
        stack.push(childList);
      } else if (indent === top.indent && kind !== top.kind) {
        stack.pop();
        const parent = stack[stack.length - 1];
        if (parent && parent.items.length > 0) {
          const siblingList: CellListNode = { kind, indent, start, items: [] };
          parent.items[parent.items.length - 1].children.push(siblingList);
          stack.push(siblingList);
        }
      }
    }

    if (stack.length === 0) {
      const root: CellListNode = { kind, indent, start, items: [] };
      chunks.push({ kind: 'list', root });
      stack.push(root);
    }

    stack[stack.length - 1].items.push({ text: itemText, bullet, children: [] });
  };

  for (const seg of segments) {
    const bulletMatch = seg.match(BULLET_LINE_RE);
    if (bulletMatch) {
      const indent = bulletMatch[1].replace(/\t/g, '  ').length;
      pushListItem('ul', indent, bulletMatch[3], bulletMatch[2] as BulletMarker);
      continue;
    }
    const orderedMatch = seg.match(ORDERED_LINE_RE);
    if (orderedMatch) {
      const indent = orderedMatch[1].replace(/\t/g, '  ').length;
      const start = Number(orderedMatch[2]);
      pushListItem('ol', indent, orderedMatch[3], undefined, Number.isFinite(start) ? start : 1);
      continue;
    }
    pushProse(seg);
  }

  const hasList = chunks.some((c) => c.kind === 'list');

  const renderListNode = (node: CellListNode): string => {
    const firstBullet = node.items[0]?.bullet;
    const listBullet: BulletMarker =
      node.kind === 'ul' && (firstBullet === '*' || firstBullet === '+') ? firstBullet : '-';
    const ulAttr = node.kind === 'ul' && listBullet !== '-' ? ` data-bullet="${listBullet}"` : '';
    const startAttr =
      node.kind === 'ol' && node.start && node.start !== 1 ? ` start="${node.start}"` : '';
    const lis = node.items
      .map((item) => {
        const itemAttr =
          node.kind === 'ul' && item.bullet && item.bullet !== listBullet
            ? ` data-bullet="${item.bullet}"`
            : '';
        const childrenHtml = item.children.map(renderListNode).join('');
        return `<li${itemAttr}>${renderInline(item.text, false)}${childrenHtml}</li>`;
      })
      .join('');
    return `<${node.kind}${startAttr}${ulAttr}>${lis}</${node.kind}>`;
  };

  return chunks
    .map((chunk) => {
      if (chunk.kind === 'prose') {
        // Preserve a single blank line adjacent to a list block as `<br>` so round-trip stays lossless.
        if (hasList && chunk.lines.length === 1 && chunk.lines[0] === '') {
          return '<br>';
        }
        return chunk.lines.map((line) => renderInline(line, false)).join('<br>');
      }
      return renderListNode(chunk.root);
    })
    .join('');
}

function serializeListElement(
  el: HTMLElement,
  inlineSerializer: (node: Node) => string,
  listIndent = ''
): string[] {
  const segments: string[] = [];
  const tag = (el.tagName ?? '').toLowerCase();
  const isOrdered = tag === 'ol';
  const rawListBullet = el.getAttribute?.('data-bullet');
  const listBullet = rawListBullet === '*' || rawListBullet === '+' ? rawListBullet : '-';
  const startAttr = isOrdered ? Number(el.getAttribute?.('start')) : NaN;
  const startNum = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
  let itemIdx = 0;
  let lastPrefixLen = isOrdered ? 3 : 2;

  for (const listChild of Array.from(el.childNodes ?? [])) {
    if (listChild.nodeType !== 1) continue;
    const listChildEl = listChild as HTMLElement;
    const listChildTag = (listChildEl.tagName ?? '').toLowerCase();
    if (listChildTag === 'ul' || listChildTag === 'ol') {
      segments.push(
        ...serializeListElement(
          listChildEl,
          inlineSerializer,
          `${listIndent}${' '.repeat(lastPrefixLen)}`
        )
      );
      continue;
    }
    if (listChildTag !== 'li') continue;

    const liParts: string[] = [];
    const nestedLists: HTMLElement[] = [];
    for (const liChild of Array.from(listChildEl.childNodes ?? [])) {
      if (liChild.nodeType === 1) {
        const childTag = ((liChild as HTMLElement).tagName ?? '').toLowerCase();
        if (childTag === 'ul' || childTag === 'ol') {
          nestedLists.push(liChild as HTMLElement);
          continue;
        }
        if (childTag === 'p' || childTag === 'div') {
          const blockSegs = serializeChildSegments(liChild, inlineSerializer, listIndent);
          if (blockSegs.length > 0) {
            liParts.push(blockSegs.join('<br>'));
          }
          continue;
        }
      }
      const part =
        liChild.nodeType === 3
          ? (liChild.textContent ?? '').replace(/\r?\n/g, '<br>')
          : inlineSerializer(liChild).replace(/\r?\n/g, '<br>');
      if (part) liParts.push(part);
    }
    // Strip browser contenteditable sentinel <br> at the end of <li>.
    if (liParts.length > 0 && liParts[liParts.length - 1] === '<br>') {
      liParts.pop();
    }
    const liText = liParts.join('').replace(/<br>$/i, '');
    const liBulletAttr = listChildEl.getAttribute?.('data-bullet');
    const bullet =
      liBulletAttr === '*' || liBulletAttr === '+' || liBulletAttr === '-' ? liBulletAttr : listBullet;
    const prefix = isOrdered ? `${startNum + itemIdx}. ` : `${bullet} `;
    lastPrefixLen = prefix.length;
    itemIdx++;
    segments.push(`${listIndent}${prefix}${liText}`);
    const childIndent = `${listIndent}${' '.repeat(prefix.length)}`;
    for (const nestedList of nestedLists) {
      segments.push(...serializeListElement(nestedList, inlineSerializer, childIndent));
    }
  }
  return segments;
}

function serializeChildSegments(
  container: Node,
  inlineSerializer: (node: Node) => string,
  listIndent = ''
): string[] {
  const segments: string[] = [];
  let inlineParts: string[] = [];

  const flushInline = (hasFollowingBlock: boolean) => {
    if (inlineParts.length === 0) return;
    const isLoneBr = inlineParts.length === 1 && inlineParts[0] === '<br>';
    if (isLoneBr && (segments.length > 0 || hasFollowingBlock)) {
      segments.push('');
    } else {
      const text = inlineParts.join('').replace(/\r?\n/g, '<br>');
      if (text !== '') {
        segments.push(text);
      }
    }
    inlineParts = [];
  };

  const children = Array.from(container.childNodes ?? []);
  for (const child of children) {
    if (child.nodeType === 3) {
      const txt = (child.textContent ?? '').replace(/\r?\n/g, '<br>');
      if (txt) inlineParts.push(txt);
      continue;
    }
    if (child.nodeType !== 1) continue;

    const el = child as HTMLElement;
    const tag = (el.tagName ?? '').toLowerCase();

    if (tag === 'br') {
      inlineParts.push('<br>');
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      flushInline(true);
      segments.push(...serializeListElement(el, inlineSerializer, listIndent));
      continue;
    }

    if (tag === 'p' || tag === 'div') {
      flushInline(true);
      const innerSegs = serializeChildSegments(el, inlineSerializer, listIndent);
      if (innerSegs.length === 1 && innerSegs[0] === '<br>') {
        segments.push('');
      } else if (innerSegs.length > 0) {
        segments.push(...innerSegs);
      }
      continue;
    }

    const serialized = inlineSerializer(el).replace(/\r?\n/g, '<br>');
    if (serialized) inlineParts.push(serialized);
  }

  flushInline(false);
  return segments;
}

/**
 * Serializes an editable table cell DOM element back into GFM-safe single-line
 * cell markdown using `<br>` separators (never raw `\n`).
 */
export function serializeTableCellHtml(
  cellEl: HTMLElement,
  inlineSerializer: (node: Node) => string
): string {
  const segments = serializeChildSegments(cellEl, inlineSerializer);
  return segments.join('<br>');
}
