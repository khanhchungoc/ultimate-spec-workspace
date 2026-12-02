import { parseSpecBlocks, type SpecBlock } from './parser.ts';
import { parseTableConfigComment, renderTableCellHtml } from './tableCells.ts';
import { iconSvg } from '../ui/icons.ts';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderInlineMarkdown(text: string, allowLineBreakTag = false): string {
  const codeSpans: string[] = [];
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, (_, inner: string) => {
    const idx = codeSpans.push(`<code>${inner}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  if (allowLineBreakTag) {
    out = out.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  }
  out = out.replace(/&lt;u&gt;/gi, '<u>').replace(/&lt;\/u&gt;/gi, '</u>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" class="spec-inline-img" />');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" data-spec-link="true">$1</a>');
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeSpans[Number(idx)] ?? '');
  return out;
}

function renderHeading(block: SpecBlock): string {
  const depth = Math.min(6, Math.max(1, block.depth ?? 1));
  const text = block.raw.replace(/^#{1,6}\s+/, '');
  const collapseBtn = `<button class="sb-collapse-btn" type="button" aria-expanded="true" aria-label="Collapse or expand section" title="Collapse/Expand section">${iconSvg('chevron-down', 14)}</button>`;
  return `<div class="sb-heading-row">${collapseBtn}<h${depth} class="spec-h${depth}">${renderInlineMarkdown(text)}</h${depth}></div>`;
}

function renderBlockquote(block: SpecBlock): string {
  const lines = block.raw.split(/\r?\n/).map((l) => l.replace(/^>\s?/, ''));
  const firstLine = lines[0] ?? '';

  let kind: string | null = null;
  let alertStyle: 'gh' | 'inline' = 'gh';
  let bodyLines: string[] = [];

  const ghAlertMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s*<br\s*\/?>\s*(.*))?$/i);
  const inlineAlertMatch = firstLine.match(/^(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\s*<br\s*\/?>\s*(.*)$/i);

  if (ghAlertMatch) {
    kind = ghAlertMatch[1].toUpperCase();
    alertStyle = 'gh';
    const rest = ghAlertMatch[2]?.trim();
    bodyLines = rest ? [rest, ...lines.slice(1)] : lines.slice(1);
  } else if (inlineAlertMatch) {
    kind = inlineAlertMatch[1].toUpperCase();
    alertStyle = 'inline';
    const rest = inlineAlertMatch[2]?.trim();
    bodyLines = rest ? [rest, ...lines.slice(1)] : lines.slice(1);
  }

  if (kind) {
    const body = bodyLines.map((l) => renderInlineMarkdown(l, true)).join('<br>');
    return `<div class="spec-alert spec-alert-${kind.toLowerCase()}" data-alert-kind="${kind}" data-alert-style="${alertStyle}"><div class="spec-alert-title">${kind}</div><div>${body}</div></div>`;
  }

  return `<blockquote>${lines.map((l) => renderInlineMarkdown(l)).join('<br>')}</blockquote>`;
}

function renderList(block: SpecBlock): string {
  const lines = block.raw.split(/\r?\n/);
  const isOrdered = /^\s*\d+\.\s+/.test(lines[0] ?? '');
  const tag = isOrdered ? 'ol' : 'ul';
  const firstBulletMatch = (lines[0] ?? '').match(/^\s*([-*+])\s+/);
  const listBullet = !isOrdered && firstBulletMatch ? firstBulletMatch[1] : '-';
  const ulAttr = !isOrdered && (listBullet === '*' || listBullet === '+') ? ` data-bullet="${listBullet}"` : '';

  const items = lines.map((line) => {
    const lineBulletMatch = line.match(/^\s*([-*+])\s+/);
    const itemBullet = lineBulletMatch?.[1];
    const itemAttr =
      !isOrdered && itemBullet && itemBullet !== listBullet
        ? ` data-bullet="${itemBullet}"`
        : '';
    const taskMatch = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x' ? 'checked' : '';
      return `<li class="spec-task"${itemAttr}><input type="checkbox" disabled ${checked} /> <span>${renderInlineMarkdown(taskMatch[2])}</span></li>`;
    }
    const stripped = line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '');
    return `<li${itemAttr}>${renderInlineMarkdown(stripped)}</li>`;
  });
  return `<${tag}${ulAttr}>${items.join('')}</${tag}>`;
}

function renderTable(block: SpecBlock): string {
  const t = block.table;
  if (!t) return '';
  const hasWidths = Boolean(t.colWidths?.length);
  const colgroupHtml = hasWidths
    ? `<colgroup>${t.headers
        .map((_, i) => {
          const w = t.colWidths?.[i];
          return w && w > 0 ? `<col style="width:${w}px;min-width:${w}px;">` : '<col>';
        })
        .join('')}</colgroup>`
    : '';
  const ths = t.headers
    .map((h, i) => {
      const cls = i < t.freezeCols ? ` class="freeze-col" data-freeze-idx="${i}"` : '';
      const w = t.colWidths?.[i];
      const style = w && w > 0 ? ` style="width:${w}px;min-width:${w}px;"` : '';
      return `<th${cls}${style}>${renderTableCellHtml(h, renderInlineMarkdown)}</th>`;
    })
    .join('');

  const trs = t.rows
    .map((row, rowIdx) => {
      const lineNum = block.startLine + 2 + rowIdx;
      const tds = t.headers
        .map((_, i) => {
          const cls = i < t.freezeCols ? ` class="freeze-col" data-freeze-idx="${i}"` : '';
          return `<td${cls}>${renderTableCellHtml(row[i] ?? '', renderInlineMarkdown)}</td>`;
        })
        .join('');
      return `<tr data-line="${lineNum}">${tds}</tr>`;
    })
    .join('');

  const freezeRows = t.freezeRows ?? 1;
  const totalWidth = hasWidths
    ? t.headers.reduce((sum, _, i) => {
        const w = t.colWidths?.[i];
        return sum + (w && w > 0 ? w : 140);
      }, 0)
    : 0;
  const tableStyle = hasWidths ? ` style="table-layout:fixed;width:${totalWidth}px;"` : '';
  return `<div class="spec-table-wrap" data-freeze-cols="${t.freezeCols}" data-freeze-rows="${freezeRows}" tabindex="0" role="region" aria-label="Specification table"><table${tableStyle}>${colgroupHtml}<thead><tr data-line="${block.startLine}">${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

function renderParagraph(block: SpecBlock): string {
  const trimmed = block.raw.trim();
  const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)\r\n]+)\)$/);
  if (imgMatch) {
    const alt = imgMatch[1].trim();
    const src = escapeHtml(imgMatch[2].trim());
    const escapedAlt = escapeHtml(alt);
    const caption = alt ? `<figcaption class="spec-image-caption">${escapedAlt}</figcaption>` : '';
    return `<figure class="spec-image-figure"><img src="${src}" alt="${escapedAlt}" class="spec-inline-img" loading="lazy" />${caption}</figure>`;
  }
  return `<p>${renderInlineMarkdown(block.raw)}</p>`;
}

function formatCommentPillLabel(raw: string): string {
  const tableCfg = parseTableConfigComment(raw);
  if (tableCfg) {
    const parts: string[] = [];
    if (tableCfg.freezeCols !== undefined) parts.push(`freeze=${tableCfg.freezeCols}`);
    if (tableCfg.freezeRows !== undefined) parts.push(`rows=${tableCfg.freezeRows}`);
    if (tableCfg.colWidths?.length) parts.push(`widths=${tableCfg.colWidths.join(',')}`);
    return parts.length > 0 ? `Table config: ${parts.join(' ')}` : 'Table config';
  }
  if (/table-config:/i.test(raw)) {
    return 'Table config';
  }
  const commentMatch = raw.match(/^\s*<!--\s*@comment\[(open|resolved)\]:\s*([\s\S]*?)\s*-->\s*$/i);
  if (commentMatch) {
    const status = commentMatch[1].toLowerCase() === 'resolved' ? 'Resolved' : 'Comment';
    const body = commentMatch[2].replace(/\s+/g, ' ').trim();
    return body ? `${status}: ${body}` : status;
  }
  return 'Comment';
}

function isTableConfigComment(raw: string): boolean {
  return Boolean(parseTableConfigComment(raw)) || /table-config:/i.test(raw);
}

export interface FrontmatterEntry {
  key: string;
  items?: string[];
  text?: string;
  multiline?: boolean;
}

export interface ParsedFrontmatter {
  entries: FrontmatterEntry[];
  isPurePairs: boolean;
}

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

export function parseYamlFrontmatter(yaml: string): ParsedFrontmatter {
  const lines = yaml.replace(/\r\n/g, '\n').split('\n');
  const entries: FrontmatterEntry[] = [];
  let hasNonPairLine = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;

    const match = line.match(/^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:(?:\s+(.*))?$/);
    if (!match) {
      hasNonPairLine = true;
      continue;
    }

    const key = unquoteYamlScalar(match[1]);
    const rest = (match[2] ?? '').trim();

    if (rest && rest !== '|' && rest !== '>') {
      if (rest.startsWith('[') && rest.endsWith(']')) {
        const inner = rest.slice(1, -1).trim();
        const items = inner
          ? inner.split(',').map((part) => unquoteYamlScalar(part)).filter(Boolean)
          : [];
        entries.push({ key, items });
      } else {
        entries.push({ key, text: unquoteYamlScalar(rest) });
      }
      continue;
    }

    const childLines: string[] = [];
    while (i + 1 < lines.length) {
      const next = lines[i + 1];
      if (!next.trim()) {
        childLines.push('');
        i++;
        continue;
      }
      if (/^(?:\s+|-\s+)/.test(next)) {
        childLines.push(next);
        i++;
        continue;
      }
      break;
    }

    const nonEmpty = childLines.filter((l) => l.trim() !== '');
    if (nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*-\s+/.test(l))) {
      const items = nonEmpty.map((l) => unquoteYamlScalar(l.replace(/^\s*-\s+/, '')));
      entries.push({ key, items });
    } else if (nonEmpty.length > 0) {
      entries.push({ key, text: childLines.join('\n').trim(), multiline: true });
    } else {
      entries.push({ key, text: '' });
    }
  }

  const isPurePairs =
    entries.length > 0 && !hasNonPairLine && entries.every((entry) => !entry.multiline);

  return { entries, isPurePairs };
}

export function renderFrontmatterGridHtml(entries: FrontmatterEntry[]): string {
  const rows = entries
    .map((entry) => {
      let valHtml: string;
      if (entry.items) {
        valHtml =
          entry.items.length > 0
            ? `<span class="spec-frontmatter-tags">${entry.items
                .map((item) => `<span class="spec-frontmatter-tag">${escapeHtml(item)}</span>`)
                .join('')}</span>`
            : '<span class="spec-frontmatter-empty">—</span>';
      } else if (entry.multiline) {
        valHtml = `<pre class="spec-frontmatter-nested">${escapeHtml(entry.text ?? '')}</pre>`;
      } else {
        valHtml = entry.text ? escapeHtml(entry.text) : '<span class="spec-frontmatter-empty">—</span>';
      }
      return `<dt class="spec-frontmatter-key">${escapeHtml(entry.key)}</dt><dd class="spec-frontmatter-val">${valHtml}</dd>`;
    })
    .join('');
  return `<dl class="spec-frontmatter-grid">${rows}</dl>`;
}

function renderFrontmatter(block: SpecBlock): string {
  const rawYaml = block.value ?? '';
  const { entries } = parseYamlFrontmatter(rawYaml);

  let bodyHtml: string;
  if (entries.length > 0) {
    bodyHtml = renderFrontmatterGridHtml(entries);
  } else if (rawYaml.trim()) {
    bodyHtml = `<pre class="spec-frontmatter-raw"><code>${escapeHtml(rawYaml)}</code></pre>`;
  } else {
    bodyHtml = '<div class="spec-frontmatter-empty">Empty front matter</div>';
  }

  return `<div class="spec-frontmatter"><div class="spec-frontmatter-body">${bodyHtml}</div></div>`;
}

export function renderBlockHtml(block: SpecBlock): string {
  switch (block.type) {
    case 'frontmatter':
      return renderFrontmatter(block);
    case 'heading':
      return renderHeading(block);
    case 'paragraph':
      return renderParagraph(block);
    case 'blockquote':
      return renderBlockquote(block);
    case 'list':
      return renderList(block);
    case 'code':
      return `<pre class="spec-code" data-lang="${escapeHtml(block.lang ?? '')}"><code>${escapeHtml(block.value ?? '')}</code></pre>`;
    case 'thematicBreak':
      return '<hr />';
    case 'htmlComment':
      if (isTableConfigComment(block.raw)) return '';
      return `<div class="spec-comment-pill" title="${escapeHtml(block.raw)}">${escapeHtml(formatCommentPillLabel(block.raw))}</div>`;
    case 'table':
      return renderTable(block);
    case 'htmlDiagram':
    case 'diagram':
      return `<div class="spec-diagram-placeholder" data-diagram-path="${escapeHtml(block.diagramPath ?? '')}">${escapeHtml(block.diagramTitle ?? block.diagramPath ?? 'Diagram')}</div>`;
  }
}

export function renderMarkdownDocument(markdown: string): string {
  return parseSpecBlocks(markdown)
    .map((block) => `<div class="sb-block">${renderBlockHtml(block)}</div>`)
    .join('');
}
