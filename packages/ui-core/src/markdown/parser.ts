import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { toString } from 'mdast-util-to-string';
import { parseTableConfigComment } from './tableCells.ts';
import { classifyDiagramEmbed, classifyDiagramFence, type DiagramDescriptor } from '../diagrams/diagramRouter.ts';

export type SpecBlockType =
  | 'heading'
  | 'paragraph'
  | 'table'
  | 'list'
  | 'blockquote'
  | 'code'
  | 'thematicBreak'
  | 'htmlComment'
  | 'htmlDiagram'
  | 'diagram';

export interface TableData {
  headers: string[];
  alignments: Array<'left' | 'center' | 'right' | null>;
  rows: string[][];
  freezeCols: number;
  colWidths?: number[];
}

export interface SpecBlock {
  id: string;
  type: SpecBlockType;
  startLine: number;
  endLine: number;
  raw: string;
  depth?: number;
  lang?: string;
  value?: string;
  diagramTitle?: string;
  diagramPath?: string;
  diagram?: DiagramDescriptor;
  table?: TableData;
}

export function detectMergeConflict(text: string): boolean {
  const lines = text.split(/\r?\n/);
  let hasStart = false;
  let hasMid = false;
  for (const line of lines) {
    if (line.startsWith('<<<<<<< ')) hasStart = true;
    else if (hasStart && line === '=======') hasMid = true;
    else if (hasStart && hasMid && line.startsWith('>>>>>>> ')) return true;
  }
  return false;
}

export function spliceBlockLines(
  originalText: string,
  startLine: number,
  endLine: number,
  replacement: string
): string {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalText.split(/\r?\n/);
  const repLines = replacement.replace(/\r\n/g, '\n').split('\n');
  const startIdx = Math.max(0, startLine - 1);
  const deleteCount = Math.max(0, endLine - startLine + 1);
  const next = [...lines.slice(0, startIdx), ...repLines, ...lines.slice(startIdx + deleteCount)];
  return next.join(eol);
}

export function deleteBlockLines(originalText: string, startLine: number, endLine: number): string {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalText.split(/\r?\n/);
  const startIdx = Math.max(0, startLine - 1);
  const deleteCount = Math.max(0, endLine - startLine + 1);
  const next = [...lines.slice(0, startIdx), ...lines.slice(startIdx + deleteCount)];
  // Collapse duplicate blank line left behind at the deletion boundary
  if (
    startIdx > 0 &&
    startIdx < next.length &&
    next[startIdx - 1].trim() === '' &&
    next[startIdx].trim() === ''
  ) {
    next.splice(startIdx, 1);
  }
  return next.join(eol);
}

export function moveBlockLines(
  originalText: string,
  startLine: number,
  endLine: number,
  targetAfterLine: number
): string {
  if (targetAfterLine >= startLine - 1 && targetAfterLine <= endLine) {
    return originalText;
  }
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalText.split(/\r?\n/);
  const startIdx = Math.max(0, startLine - 1);
  const count = Math.max(0, endLine - startLine + 1);
  const moved = lines.slice(startIdx, startIdx + count);

  const remaining = [...lines.slice(0, startIdx), ...lines.slice(startIdx + count)];
  let insertIdx = targetAfterLine > endLine ? targetAfterLine - count : targetAfterLine;
  insertIdx = Math.max(0, Math.min(remaining.length, insertIdx));

  const toInsert = insertIdx > 0 && remaining[insertIdx - 1]?.trim() !== '' ? ['', ...moved] : [...moved];
  const next = [...remaining.slice(0, insertIdx), ...toInsert, ...remaining.slice(insertIdx)];
  return next.join(eol);
}

export function serializeTableMarkdown(
  headers: string[],
  alignments: Array<'left' | 'center' | 'right' | null>,
  rows: string[][]
): string {
  const esc = (cell: string) => String(cell ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const headerLine = `| ${headers.map(esc).join(' | ')} |`;
  const sepLine = `| ${headers
    .map((_, i) => {
      const a = alignments[i] ?? 'left';
      if (a === 'center') return ':---:';
      if (a === 'right') return '---:';
      return ':---';
    })
    .join(' | ')} |`;
  const rowLines = rows.map((row) => `| ${headers.map((_, i) => esc(row[i] ?? '')).join(' | ')} |`);
  return [headerLine, sepLine, ...rowLines].join('\n');
}

export function formatQuoteForChat(
  relativePath: string,
  startLine: number,
  endLine: number,
  snippet: string,
  tableHeaderMd?: string
): string {
  const cleanPath = relativePath.replace(/\\/g, '/');
  const loc = `@${cleanPath}:L${startLine}-L${endLine}`;
  const trimmed = snippet.trim();
  if (tableHeaderMd) {
    return `${loc}\n${tableHeaderMd.trim()}\n${trimmed}`;
  }
  const quoted = trimmed
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n');
  return `${loc}\n${quoted}`;
}

export function extractRawTableRowCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  // Strip trailing unescaped pipe
  if (s.endsWith('|') && !/(^|[^\\])(\\\\)*\\\|$/.test(s)) {
    s = s.slice(0, -1);
  }

  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  let codeFenceLen = 0;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (i + run < s.length && s[i + run] === '`') run++;
      if (!inCode) {
        inCode = true;
        codeFenceLen = run;
      } else if (run === codeFenceLen) {
        inCode = false;
        codeFenceLen = 0;
      }
      cur += s.slice(i, i + run);
      i += run - 1;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim().replace(/\\\|/g, '|'));
      cur = '';
      continue;
    }
    cur += ch;
  }

  cells.push(cur.trim().replace(/\\\|/g, '|'));
  return cells;
}

export function parseSpecBlocks(text: string): SpecBlock[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const tree = unified().use(remarkParse).use(remarkGfm).parse(normalized) as any;

  const blocks: SpecBlock[] = [];
  let pendingFreezeCols: number | null = null;
  let pendingColWidths: number[] | null = null;

  for (let i = 0; i < (tree.children?.length ?? 0); i++) {
    const node = tree.children[i];
    if (!node.position) continue;
    const startLine: number = node.position.start.line;
    const endLine: number = node.position.end.line;
    const raw = lines.slice(startLine - 1, endLine).join('\n');
    const id = `block-${startLine}-${endLine}`;

    if (node.type === 'html') {
      const cfg = parseTableConfigComment(raw);
      if (cfg) {
        if (cfg.freezeCols !== undefined) pendingFreezeCols = cfg.freezeCols;
        if (cfg.colWidths !== undefined) pendingColWidths = cfg.colWidths;
      }
      blocks.push({ id, type: 'htmlComment', startLine, endLine, raw, value: raw });
      continue;
    }

    if (node.type === 'paragraph') {
      const diagram = classifyDiagramEmbed(raw);
      if (diagram) {
        pendingFreezeCols = null;
        pendingColWidths = null;
        if (diagram.kind === 'html') {
          blocks.push({
            id,
            type: 'htmlDiagram',
            startLine,
            endLine,
            raw,
            diagramTitle: diagram.title || diagram.path,
            diagramPath: diagram.path,
            diagram,
          });
        } else {
          blocks.push({
            id,
            type: 'diagram',
            startLine,
            endLine,
            raw,
            diagramTitle: diagram.title || diagram.path,
            diagramPath: diagram.path,
            diagram,
          });
        }
        continue;
      }
    }

    if (node.type === 'table') {
      const align = (node.align ?? []) as Array<'left' | 'center' | 'right' | null>;
      const colCount = Math.max(
        align.length,
        (node.children?.[0]?.children ?? []).length
      );
      const allRows: string[][] = (node.children ?? []).map((row: any) => {
        const rowLineIdx = row.position?.start?.line ? row.position.start.line - 1 : -1;
        if (rowLineIdx >= 0 && rowLineIdx < lines.length) {
          const rawCells = extractRawTableRowCells(lines[rowLineIdx]);
          if (colCount > 0) {
            return Array.from({ length: colCount }, (_, idx) => rawCells[idx] ?? '');
          }
          return rawCells;
        }
        return (row.children ?? []).map((cell: any) => toString(cell));
      });
      const headers = allRows[0] ?? [];
      const rows = allRows.slice(1);
      const freezeCols = pendingFreezeCols ?? 1;
      const colWidths = pendingColWidths ?? undefined;
      pendingFreezeCols = null;
      pendingColWidths = null;
      blocks.push({
        id,
        type: 'table',
        startLine,
        endLine,
        raw,
        table: { headers, alignments: align, rows, freezeCols, colWidths },
      });
      continue;
    }

    pendingFreezeCols = null;
    pendingColWidths = null;

    if (node.type === 'heading') {
      blocks.push({ id, type: 'heading', startLine, endLine, raw, depth: node.depth ?? 1 });
    } else if (node.type === 'code') {
      const fenceDiagram = classifyDiagramFence(node.lang ?? '', node.value ?? '');
      if (fenceDiagram) {
        blocks.push({
          id,
          type: 'diagram',
          startLine,
          endLine,
          raw,
          lang: node.lang ?? '',
          value: node.value ?? '',
          diagramTitle: fenceDiagram.title,
          diagram: fenceDiagram,
        });
      } else {
        blocks.push({ id, type: 'code', startLine, endLine, raw, lang: node.lang ?? '', value: node.value ?? '' });
      }
    } else if (node.type === 'blockquote') {
      blocks.push({ id, type: 'blockquote', startLine, endLine, raw });
    } else if (node.type === 'list') {
      blocks.push({ id, type: 'list', startLine, endLine, raw });
    } else if (node.type === 'thematicBreak') {
      blocks.push({ id, type: 'thematicBreak', startLine, endLine, raw });
    } else {
      blocks.push({ id, type: 'paragraph', startLine, endLine, raw });
    }
  }

  return blocks;
}
