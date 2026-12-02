export interface TableConfig {
  freezeCols: number;
  freezeRows?: number;
  colWidths: number[];
}

const TABLE_CONFIG_COMMENT_RE = /^\s*<!--\s*table-config:\s*([\s\S]*?)\s*-->\s*$/i;
const BULLET_LINE_RE = /^\s*([-*+])\s+(.*)$/;
const ORDERED_LINE_RE = /^\s*\d+\.\s+(.*)$/;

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
 * Serializes a TableConfig into `<!-- table-config: ... -->`, or returns '' when
 * there are no non-default settings to persist.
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
  const widths = (config.colWidths ?? [])
    .filter((w) => Number.isFinite(w) && w > 0)
    .map((w) => Math.round(w));

  const hasNonDefaultFreeze = freeze !== undefined && freeze > 1;
  const hasNonDefaultRows = freezeRows !== undefined && freezeRows > 1;
  const hasWidths = widths.length > 0;

  if (!hasNonDefaultFreeze && !hasNonDefaultRows && !hasWidths) {
    return '';
  }

  const parts: string[] = [];
  if (hasNonDefaultFreeze) {
    parts.push(`freeze=${freeze}`);
  }
  if (hasNonDefaultRows) {
    parts.push(`rows=${freezeRows}`);
  }
  if (hasWidths) {
    parts.push(`widths=${widths.join(',')}`);
  }

  return `<!-- table-config: ${parts.join(' ')} -->`;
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

/**
 * Renders GFM table cell markdown into HTML, grouping consecutive bullet or
 * numbered lines into `<ul>` / `<ol>` lists and joining prose segments with `<br>`.
 */
export function renderTableCellHtml(
  cellMd: string,
  renderInline: (text: string, allowBr?: boolean) => string
): string {
  if (!cellMd) return '';

  const segments = cellMd.split(/<br\s*\/?>|\r?\n/gi);
  type BulletMarker = '-' | '*' | '+';
  type ListItem = { text: string; bullet?: BulletMarker };
  type Chunk =
    | { kind: 'ul' | 'ol'; items: ListItem[] }
    | { kind: 'prose'; lines: string[] };

  const chunks: Chunk[] = [];
  const pushProse = (line: string) => {
    const last = chunks[chunks.length - 1];
    if (last && last.kind === 'prose') {
      last.lines.push(line);
    } else {
      chunks.push({ kind: 'prose', lines: [line] });
    }
  };
  const pushListItem = (kind: 'ul' | 'ol', itemText: string, bullet?: BulletMarker) => {
    const last = chunks[chunks.length - 1];
    if (last && last.kind === kind) {
      last.items.push({ text: itemText, bullet });
    } else {
      chunks.push({ kind, items: [{ text: itemText, bullet }] });
    }
  };

  for (const seg of segments) {
    const bulletMatch = seg.match(BULLET_LINE_RE);
    if (bulletMatch) {
      pushListItem('ul', bulletMatch[2], bulletMatch[1] as BulletMarker);
      continue;
    }
    const orderedMatch = seg.match(ORDERED_LINE_RE);
    if (orderedMatch) {
      pushListItem('ol', orderedMatch[1]);
      continue;
    }
    pushProse(seg);
  }

  const hasList = chunks.some((c) => c.kind !== 'prose');

  return chunks
    .map((chunk) => {
      if (chunk.kind === 'prose') {
        // Preserve a single blank line adjacent to a list block as `<br>` so round-trip stays lossless.
        if (hasList && chunk.lines.length === 1 && chunk.lines[0] === '') {
          return '<br>';
        }
        return chunk.lines.map((line) => renderInline(line, false)).join('<br>');
      }
      const firstBullet = chunk.items[0]?.bullet;
      const listBullet: BulletMarker =
        chunk.kind === 'ul' && (firstBullet === '*' || firstBullet === '+') ? firstBullet : '-';
      const ulAttr = chunk.kind === 'ul' && listBullet !== '-' ? ` data-bullet="${listBullet}"` : '';
      const lis = chunk.items
        .map((item) => {
          const itemAttr =
            chunk.kind === 'ul' && item.bullet && item.bullet !== listBullet
              ? ` data-bullet="${item.bullet}"`
              : '';
          return `<li${itemAttr}>${renderInline(item.text, false)}</li>`;
        })
        .join('');
      return `<${chunk.kind}${ulAttr}>${lis}</${chunk.kind}>`;
    })
    .join('');
}

function serializeChildSegments(
  container: Node,
  inlineSerializer: (node: Node) => string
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
      const isOrdered = tag === 'ol';
      const rawListBullet = el.getAttribute?.('data-bullet');
      const listBullet = rawListBullet === '*' || rawListBullet === '+' ? rawListBullet : '-';
      const liNodes = Array.from(el.childNodes ?? []).filter(
        (n): n is HTMLElement => n.nodeType === 1 && ((n as HTMLElement).tagName ?? '').toLowerCase() === 'li'
      );
      liNodes.forEach((li, idx) => {
        const liParts: string[] = [];
        const nestedSegs: string[] = [];
        for (const liChild of Array.from(li.childNodes ?? [])) {
          if (liChild.nodeType === 1) {
            const childTag = ((liChild as HTMLElement).tagName ?? '').toLowerCase();
            if (childTag === 'ul' || childTag === 'ol') {
              nestedSegs.push(...serializeChildSegments(liChild, inlineSerializer));
              continue;
            }
            if (childTag === 'p' || childTag === 'div') {
              const blockSegs = serializeChildSegments(liChild, inlineSerializer);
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
        const liBulletAttr = li.getAttribute?.('data-bullet');
        const bullet =
          liBulletAttr === '*' || liBulletAttr === '+' || liBulletAttr === '-' ? liBulletAttr : listBullet;
        const prefix = isOrdered ? `${idx + 1}. ` : `${bullet} `;
        segments.push(`${prefix}${liText}`);
        for (const nested of nestedSegs) {
          segments.push(nested);
        }
      });
      continue;
    }

    if (tag === 'p' || tag === 'div') {
      flushInline(true);
      const innerSegs = serializeChildSegments(el, inlineSerializer);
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
