import type { SpecBlockType } from './parser.js';

const UI_CHROME_CLASSES = [
  'sb-collapse-btn',
  'sb-left-tab',
  'sb-left-tab-grip',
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
      if (el.getAttribute('data-img-link') === '1') {
        const origSrc = el.getAttribute('data-img-src');
        const origAlt = el.getAttribute('data-img-alt') ?? '';
        const trimmedInner = inner.trim();
        let src = href;
        let alt = origAlt;
        if (origSrc !== null) {
          if (href === origSrc) {
            if (!trimmedInner) return '';
            src = trimmedInner;
          } else {
            src = href;
            if (trimmedInner && trimmedInner !== origSrc && trimmedInner !== href) {
              alt = trimmedInner;
            }
          }
        } else {
          alt = inner === href ? origAlt : inner;
        }
        if (el.getAttribute('data-img-html') === '1') {
          const attrs = [`src="${src}"`];
          if (alt) attrs.push(`alt="${alt}"`);
          const title = el.getAttribute('data-img-title');
          if (title) attrs.push(`title="${title}"`);
          const width = el.getAttribute('data-img-width');
          if (width) attrs.push(`width="${width}"`);
          const height = el.getAttribute('data-img-height');
          if (height) attrs.push(`height="${height}"`);
          return `<img ${attrs.join(' ')}>`;
        }
        return `![${alt}](${src})`;
      }
      return `[${inner || href}](${href})`;
    }
    case 'img': {
      const src = el.getAttribute('data-raw-src') ?? el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt') ?? '';
      if (el.getAttribute('data-img-html') === '1') {
        const attrs = [`src="${src}"`];
        if (alt) attrs.push(`alt="${alt}"`);
        const title = el.getAttribute('title');
        if (title) attrs.push(`title="${title}"`);
        const width = el.getAttribute('width');
        if (width) attrs.push(`width="${width}"`);
        const height = el.getAttribute('height');
        if (height) attrs.push(`height="${height}"`);
        return `<img ${attrs.join(' ')}>`;
      }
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

/**
 * Replaces inline `<img>` elements inside an editing container with editable
 * `<a data-img-link="1">` links so users can edit image labels and paths in
 * edit mode while preserving the original image syntax on save.
 */
export function replaceInlineImagesWithEditableLinks(container: ParentNode): void {
  const doc = (container as Node).ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof container.querySelectorAll !== 'function') return;
  const imgs = Array.from(container.querySelectorAll('img.spec-inline-img, img[data-raw-src]'));
  for (const node of imgs) {
    const img = node as HTMLElement;
    const parent = img.parentNode;
    if (!parent) continue;
    const src = img.getAttribute('data-raw-src') ?? img.getAttribute('src') ?? '';
    if (!src) continue;
    const alt = img.getAttribute('alt') ?? '';
    const a = doc.createElement('a');
    a.setAttribute('href', src);
    a.setAttribute('data-img-link', '1');
    a.setAttribute('data-img-src', src);
    if (alt) a.setAttribute('data-img-alt', alt);
    a.className = 'sb-edit-img-link';
    if (img.getAttribute('data-img-html') === '1') a.setAttribute('data-img-html', '1');
    const title = img.getAttribute('title');
    if (title) a.setAttribute('data-img-title', title);
    const width = img.getAttribute('width');
    if (width) a.setAttribute('data-img-width', width);
    const height = img.getAttribute('height');
    if (height) a.setAttribute('data-img-height', height);
    a.textContent = src;
    parent.insertBefore(a, img);
    parent.removeChild(img);
  }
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
