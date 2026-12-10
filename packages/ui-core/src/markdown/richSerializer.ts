import type { SpecBlockType } from './parser.js';

const UI_CHROME_CLASSES = [
  'sb-collapse-btn',
  'sb-left-tab',
  'sb-left-tab-grip',
  'sb-insert-line',
  'sb-raw-textarea',
  'sb-editor-toolbar',
  'sb-diagram-bar',
  'sb-diff-header',
  'sb-diff-actions',
  'sb-diff-status',
  'sb-diff-badge',
  'sb-diff-btn',
  'sb-diff-mini-btn',
  'spec-image-caption',
] as const;

function isUiChromeElement(el: HTMLElement): boolean {
  return Boolean(el.classList && UI_CHROME_CLASSES.some((cls) => el.classList.contains(cls)));
}

export function inlineNodeToMarkdown(node: Node, inTable = true, inCode = false): string {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (isUiChromeElement(el)) {
    return '';
  }
  if (tag === 'br') {
    return inTable ? '<br>' : '\n';
  }
  if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') {
    return '';
  }

  const nextInCode = inCode || tag === 'code';
  const inner = Array.from(el.childNodes)
    .map((child) => inlineNodeToMarkdown(child, inTable, nextInCode))
    .join('');

  switch (tag) {
    case 'strong':
    case 'b':
      return inner ? `**${inner}**` : '';
    case 'em':
    case 'i':
      return inner ? `*${inner}*` : '';
    case 'u':
      return inner ? `<u>${inner}</u>` : '';
    case 'code':
      if (inCode) return inner;
      return inner ? `\`${inner}\`` : '';
    case 'del':
    case 's':
    case 'strike':
      return inner ? `~~${inner}~~` : '';
    case 'a': {
      const href = el.getAttribute('href') ?? '';
      return `[${inner || href}](${href})`;
    }
    case 'img': {
      const src = el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt') ?? '';
      return `![${alt}](${src})`;
    }
    case 'div':
    case 'p':
      return inner && el.previousSibling ? `\n${inner}` : inner;
    default:
      return inner;
  }
}

function serializeInline(node: Node, inTable: boolean): string {
  return inlineNodeToMarkdown(node, inTable);
}

function parseBulletMarker(raw: string | null | undefined, fallback: '-' | '*' | '+' = '-'): '-' | '*' | '+' {
  return raw === '*' || raw === '+' || raw === '-' ? raw : fallback;
}

function getElementChildren(el: HTMLElement): HTMLElement[] {
  if (el.children) {
    return Array.from(el.children) as HTMLElement[];
  }
  return Array.from(el.childNodes ?? []).filter(
    (child): child is HTMLElement => child.nodeType === 1
  );
}

function findDirectCheckbox(node: Node): HTMLInputElement | null {
  for (const child of Array.from(node.childNodes ?? [])) {
    if (child.nodeType !== 1) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') continue;
    if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') {
      return el as HTMLInputElement;
    }
    const nested = findDirectCheckbox(el);
    if (nested) return nested;
  }
  return null;
}

function serializeList(listEl: HTMLElement, ordered: boolean, indent = ''): string {
  const listBullet = parseBulletMarker(listEl.getAttribute?.('data-bullet'));
  const listDelimiter = ordered && listEl.getAttribute?.('data-delimiter') === ')' ? ')' : '.';
  const startAttr = ordered ? Number(listEl.getAttribute?.('start')) : NaN;
  const startNum = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;

  const lines: string[] = [];
  let itemIdx = 0;
  let lastPrefixLen = ordered ? 3 : 2;

  for (const child of getElementChildren(listEl)) {
    const childTag = child.tagName.toLowerCase();
    if (childTag === 'ul' || childTag === 'ol') {
      lines.push(serializeList(child, childTag === 'ol', `${indent}${' '.repeat(lastPrefixLen)}`));
      continue;
    }
    if (childTag !== 'li') continue;

    const checkbox = findDirectCheckbox(child);
    const inlineParts: string[] = [];
    const nestedLists: Array<{ el: HTMLElement; ordered: boolean }> = [];

    for (const liChild of Array.from(child.childNodes ?? [])) {
      if (liChild.nodeType === 1) {
        const liTag = (liChild as HTMLElement).tagName.toLowerCase();
        if (liTag === 'ul' || liTag === 'ol') {
          nestedLists.push({ el: liChild as HTMLElement, ordered: liTag === 'ol' });
          continue;
        }
      }
      inlineParts.push(serializeInline(liChild, false));
    }

    const text = inlineParts.join('').trim();
    const bullet = parseBulletMarker(child.getAttribute?.('data-bullet'), listBullet);
    let prefix: string;
    if (checkbox) {
      const mark = checkbox.checked ? 'x' : ' ';
      prefix = `${bullet} [${mark}] `;
    } else if (ordered) {
      prefix = `${startNum + itemIdx}${listDelimiter} `;
    } else {
      prefix = `${bullet} `;
    }

    lastPrefixLen = ordered ? `${startNum + itemIdx}${listDelimiter} `.length : 2;
    itemIdx++;

    lines.push(`${indent}${prefix}${text}`.trimEnd());
    const childIndent = `${indent}${' '.repeat(lastPrefixLen)}`;
    for (const nested of nestedLists) {
      lines.push(serializeList(nested.el, nested.ordered, childIndent));
    }
  }

  return lines.join('\n');
}

/**
 * Converts a visual contenteditable DOM container back into clean Markdown.
 */
export function htmlToMarkdown(containerEl: HTMLElement, blockType: SpecBlockType): string {
  const inTable = blockType === 'table';

  if (blockType === 'heading') {
    const headingEl = containerEl.querySelector('h1, h2, h3, h4, h5, h6') ?? containerEl;
    const tag = headingEl.tagName.toLowerCase();
    const match = tag.match(/^h([1-6])$/);
    const depth = match ? Number(match[1]) : 1;
    const text = Array.from(headingEl.childNodes)
      .map((c) => serializeInline(c, false))
      .join('')
      .trim();
    return `${'#'.repeat(depth)} ${text}`;
  }

  if (blockType === 'list') {
    const nonUiChildren = Array.from(containerEl.childNodes ?? []).filter((c) => {
      if (c.nodeType === 3) return Boolean(c.textContent?.trim());
      if (c.nodeType === 1) return !isUiChromeElement(c as HTMLElement);
      return false;
    });
    if (
      nonUiChildren.length === 1 &&
      nonUiChildren[0].nodeType === 1 &&
      /^(ul|ol)$/i.test((nonUiChildren[0] as HTMLElement).tagName)
    ) {
      const onlyList = nonUiChildren[0] as HTMLElement;
      return serializeList(onlyList, onlyList.tagName.toLowerCase() === 'ol');
    }
    if (nonUiChildren.length <= 1) {
      const listEl = containerEl.querySelector('ul, ol');
      if (listEl) {
        return serializeList(listEl as HTMLElement, listEl.tagName.toLowerCase() === 'ol');
      }
    }
  }

  if (blockType === 'blockquote') {
    const alertEl = containerEl.classList?.contains('spec-alert')
      ? containerEl
      : (containerEl.querySelector('.spec-alert') as HTMLElement | null);
    if (alertEl) {
      const titleEl = alertEl.querySelector('.spec-alert-title');
      const kind = (alertEl.getAttribute?.('data-alert-kind') || titleEl?.textContent || 'NOTE')
        .trim()
        .toUpperCase();
      const style = alertEl.getAttribute?.('data-alert-style') === 'inline' ? 'inline' : 'gh';
      const bodyNodes = Array.from(alertEl.childNodes).filter((c) => {
        if (c.nodeType !== 1) return true;
        return !(c as HTMLElement).classList?.contains('spec-alert-title');
      });
      const bodyRaw = bodyNodes
        .map((c) => serializeInline(c, false))
        .join('')
        .trim();
      const bodyLines = bodyRaw ? bodyRaw.split(/\r?\n/) : [];
      if (style === 'inline') {
        const first = bodyLines[0] ?? '';
        const rest = bodyLines.slice(1).map((line) => `> ${line}`);
        return [`> ${kind}<br>${first}`, ...rest].join('\n');
      }
      return [`> [!${kind}]`, ...bodyLines.map((line) => `> ${line}`)].join('\n');
    }

    const quoteEl = containerEl.querySelector('blockquote') ?? containerEl;
    const raw = Array.from(quoteEl.childNodes)
      .map((c) => serializeInline(c, false))
      .join('')
      .trim();
    const lines = raw.split(/\r?\n/);
    const out: string[] = [];
    let brokeOut = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!brokeOut && (/^(?:---+|\*\*\*+|___+)$/.test(trimmed) || /^```/.test(trimmed))) {
        brokeOut = true;
        if (out.length > 0 && out[out.length - 1] !== '') {
          out.push('');
        }
        out.push(line);
      } else if (brokeOut) {
        out.push(line);
      } else {
        out.push(`> ${line}`);
      }
    }
    return out.join('\n');
  }

  const parts: string[] = [];
  for (const child of Array.from(containerEl.childNodes)) {
    if (child.nodeType === 1) {
      const el = child as HTMLElement;
      if (isUiChromeElement(el)) {
        continue;
      }
      const tag = el.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        parts.push(serializeList(el, tag === 'ol'));
        continue;
      }
      if (tag === 'p' || tag === 'div') {
        const line = Array.from(el.childNodes)
          .map((c) => serializeInline(c, inTable))
          .join('');
        parts.push(line);
        continue;
      }
    }
    parts.push(serializeInline(child, inTable));
  }

  const joined = parts.join(inTable ? '<br>' : '\n').replace(/\n{3,}/g, '\n\n');
  return joined.trim();
}

/**
 * Parses a TSV clipboard string (e.g., from Excel) into a 2D array of cells.
 * Handles RFC-style quoted fields containing embedded newlines (mapped to `<br>`)
 * and escaped double-quotes (`""` -> `"`).
 */
export function parseTsvClipboard(tsv: string): string[][] {
  if (!tsv) return [];
  const normalized = tsv.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let atCellStart = true;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];

    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === '\n') {
        cell += '<br>';
      } else {
        cell += ch;
      }
      continue;
    }

    if (atCellStart && ch === '"') {
      inQuotes = true;
      atCellStart = false;
      continue;
    }

    if (ch === '\t') {
      row.push(cell);
      cell = '';
      atCellStart = true;
      continue;
    }

    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atCellStart = true;
      continue;
    }

    cell += ch;
    atCellStart = false;
  }

  if (row.length > 0 || cell.length > 0 || !atCellStart) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

/**
 * Serializes a 2D array of table cells into a TSV string for clipboard copy.
 */
export function toTsvClipboard(rows: string[][]): string {
  return rows.map((row) => row.join('\t')).join('\n');
}

function moveItem<T>(items: T[], fromIdx: number, toIdx: number): T[] {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= items.length ||
    toIdx >= items.length
  ) {
    return items.slice();
  }
  const next = items.slice();
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Moves a table row from `fromIdx` to `toIdx`, returning a new rows array.
 */
export function moveRow(rows: string[][], fromIdx: number, toIdx: number): string[][] {
  return moveItem(rows, fromIdx, toIdx);
}

/**
 * Moves a table column from `fromIdx` to `toIdx` across headers, alignments, and rows.
 */
export function moveColumn(
  headers: string[],
  alignments: Array<'left' | 'center' | 'right' | null>,
  rows: string[][],
  fromIdx: number,
  toIdx: number,
): {
  headers: string[];
  alignments: Array<'left' | 'center' | 'right' | null>;
  rows: string[][];
} {
  return {
    headers: moveItem(headers, fromIdx, toIdx),
    alignments: moveItem(alignments, fromIdx, toIdx),
    rows: rows.map((row) => moveItem(row, fromIdx, toIdx)),
  };
}

/**
 * Generates a blank GFM Markdown table with the given column and data row counts.
 */
export function createBlankTableMarkdown(cols = 3, rows = 2): string {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const header = `| ${Array.from({ length: safeCols }, (_, i) => `Column ${i + 1}`).join(' | ')} |`;
  const separator = `| ${Array.from({ length: safeCols }, () => '---').join(' | ')} |`;
  const dataRow = `| ${Array.from({ length: safeCols }, () => '').join(' | ')} |`;
  return [header, separator, ...Array.from({ length: safeRows }, () => dataRow)].join('\n');
}
