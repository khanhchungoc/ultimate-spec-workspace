import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { toString } from 'mdast-util-to-string';
import { parseTableConfigComment } from './tableCells.ts';
import { classifyDiagramEmbed, classifyDiagramFence, type DiagramDescriptor } from '../diagrams/diagramRouter.ts';

const markdownParser = unified().use(remarkParse).use(remarkGfm);

export interface MarkdownHeading {
  depth: number;
  text: string;
}

export type SpecBlockType =
  | 'frontmatter'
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
  freezeRows?: number;
  colWidths?: number[];
}

export type LinkDefinitions = Record<string, { url: string; title?: string }>;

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
  linkDefinitions?: LinkDefinitions;
  isLinkDefinition?: boolean;
  /**
   * Raw-HTML accordion parts (`<details>` / `<summary>` / `</details>` on their own lines):
   * `open` starts one (with `summary`, `detailsEndLine` = line of its `</details>`, `startsOpen`),
   * `summary` is a `<summary>` line already folded into the block before, `close` ends one.
   */
  details?: 'open' | 'summary' | 'close';
  summary?: string;
  detailsEndLine?: number;
  startsOpen?: boolean;
}

export function detectMergeConflict(text: string): boolean {
  if (!text.includes('<<<<<<< ') || !text.includes('=======') || !text.includes('>>>>>>> ')) return false;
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

export function replaceFencedBlockContent(
  originalText: string,
  startLine: number,
  endLine: number,
  nextContent: string
): { text: string; endLine: number } {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalText.split(/\r?\n/);
  const startIdx = Math.max(0, startLine - 1);
  const endIdx = Math.max(startIdx, endLine - 1);
  const openLine = lines[startIdx] ?? '```mermaid';
  const closeLine = lines[endIdx] ?? '```';
  const codeLines = nextContent.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const next = [
    ...lines.slice(0, startIdx),
    openLine,
    ...codeLines,
    closeLine,
    ...lines.slice(endIdx + 1),
  ];
  return {
    text: next.join(eol),
    endLine: startIdx + 1 + codeLines.length + 1,
  };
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

  if (startIdx === 0 && remaining.length > 0 && remaining[0]?.trim() === '') {
    remaining.shift();
    if (targetAfterLine > endLine) {
      insertIdx -= 1;
    }
  } else if (
    startIdx > 0 &&
    startIdx < remaining.length &&
    remaining[startIdx - 1]?.trim() === '' &&
    remaining[startIdx]?.trim() === ''
  ) {
    remaining.splice(startIdx, 1);
    if (targetAfterLine > endLine) {
      insertIdx -= 1;
    }
  } else if (
    startIdx >= remaining.length &&
    remaining.length > 0 &&
    remaining[remaining.length - 1]?.trim() === '' &&
    lines[lines.length - 1]?.trim() !== ''
  ) {
    remaining.pop();
  }

  insertIdx = Math.max(0, Math.min(remaining.length, insertIdx));

  const needsLeadingBlank = insertIdx > 0 && remaining[insertIdx - 1]?.trim() !== '';
  const needsTrailingBlank =
    insertIdx < remaining.length &&
    remaining[insertIdx]?.trim() !== '' &&
    moved[moved.length - 1]?.trim() !== '';

  const toInsert = [
    ...(needsLeadingBlank ? [''] : []),
    ...moved,
    ...(needsTrailingBlank ? [''] : []),
  ];
  const next = [...remaining.slice(0, insertIdx), ...toInsert, ...remaining.slice(insertIdx)];
  return next.join(eol);
}

/**
 * Moves a single body row inside a Markdown table while keeping untouched lines byte-for-byte identical.
 */
export function moveTableRowLines(
  originalText: string,
  tableStartLine: number,
  tableEndLine: number,
  fromRowIdx: number,
  toRowIdx: number
): string {
  if (fromRowIdx === toRowIdx || fromRowIdx < 0 || toRowIdx < 0) {
    return originalText;
  }
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalText.split(/\r?\n/);
  const bodyStartIdx = tableStartLine + 1; // 0-based index of first body row (after header + separator)
  const bodyEndExclusive = Math.min(lines.length, tableEndLine);
  const bodyCount = bodyEndExclusive - bodyStartIdx;
  if (bodyCount <= 1 || fromRowIdx >= bodyCount || toRowIdx >= bodyCount) {
    return originalText;
  }
  const bodyLines = lines.slice(bodyStartIdx, bodyEndExclusive);
  const [moved] = bodyLines.splice(fromRowIdx, 1);
  bodyLines.splice(toRowIdx, 0, moved);
  const next = [...lines.slice(0, bodyStartIdx), ...bodyLines, ...lines.slice(bodyEndExclusive)];
  return next.join(eol);
}

function isTableConfigForNextBlock(blocks: SpecBlock[], idx: number): boolean {
  const block = blocks[idx];
  const next = blocks[idx + 1];
  return Boolean(
    block &&
      next &&
      block.type === 'htmlComment' &&
      next.type === 'table' &&
      block.endLine === next.startLine - 1 &&
      /table-config:/i.test(block.raw)
  );
}

/**
 * Returns the full 1-based line range for a block, or for a heading's entire section
 * (the heading plus all subordinate blocks until the next heading of same or shallower depth).
 */
export function getSectionLineRange(
  blocks: SpecBlock[],
  idx: number
): { startLine: number; endLine: number; firstBlockIdx: number; lastBlockIdx: number } {
  const block = blocks[idx];
  if (!block) {
    return { startLine: 1, endLine: 1, firstBlockIdx: idx, lastBlockIdx: idx };
  }
  if (block.type === 'table') {
    const hasPrevConfig = idx > 0 && isTableConfigForNextBlock(blocks, idx - 1);
    const firstBlockIdx = hasPrevConfig ? idx - 1 : idx;
    return {
      startLine: blocks[firstBlockIdx].startLine,
      endLine: block.endLine,
      firstBlockIdx,
      lastBlockIdx: idx,
    };
  }
  if (block.type === 'heading') {
    const depth = block.depth ?? 1;
    let lastIdx = idx;
    for (let j = idx + 1; j < blocks.length; j++) {
      const candidate = blocks[j];
      if (candidate.type === 'heading' && (candidate.depth ?? 1) <= depth) {
        break;
      }
      lastIdx = j;
    }
    return {
      startLine: block.startLine,
      endLine: blocks[lastIdx].endLine,
      firstBlockIdx: idx,
      lastBlockIdx: lastIdx,
    };
  }
  return {
    startLine: block.startLine,
    endLine: block.endLine,
    firstBlockIdx: idx,
    lastBlockIdx: idx,
  };
}

/**
 * Computes valid targetAfterLine values for moving a block or heading section one step up or down.
 */
export function getSectionMoveTargets(
  blocks: SpecBlock[],
  idx: number
): { upAfterLine: number | null; downAfterLine: number | null } {
  const block = blocks[idx];
  if (!block) return { upAfterLine: null, downAfterLine: null };

  const range = getSectionLineRange(blocks, idx);
  let upAfterLine: number | null = null;
  if (range.firstBlockIdx > 0) {
    const prevIdx = range.firstBlockIdx - 1;
    let targetIdx = prevIdx;
    if (block.type === 'heading') {
      const myDepth = block.depth ?? 1;
      for (let k = prevIdx; k >= 0; k--) {
        if (blocks[k].type === 'heading') {
          const kDepth = blocks[k].depth ?? 1;
          if (kDepth === myDepth) {
            targetIdx = k;
          }
          if (kDepth <= myDepth) break;
        }
      }
    }
    if (targetIdx > 0 && blocks[targetIdx].type === 'table' && isTableConfigForNextBlock(blocks, targetIdx - 1)) {
      targetIdx -= 1;
    }
    upAfterLine = targetIdx === 0 ? 0 : blocks[targetIdx].startLine - 1;
  }

  let downAfterLine: number | null = null;
  const nextIdx = range.lastBlockIdx + 1;
  if (nextIdx < blocks.length) {
    const nextBlock = blocks[nextIdx];
    if (block.type === 'heading' && nextBlock.type === 'heading' && (nextBlock.depth ?? 1) === (block.depth ?? 1)) {
      downAfterLine = getSectionLineRange(blocks, nextIdx).endLine;
    } else if (isTableConfigForNextBlock(blocks, nextIdx)) {
      downAfterLine = blocks[nextIdx + 1].endLine;
    } else {
      downAfterLine = nextBlock.endLine;
    }
  }

  return { upAfterLine, downAfterLine };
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
    return `${loc}\n${trimmed}`;
  }
  const quoted = trimmed
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n');
  return `${loc}\n${quoted}`;
}

export function parseTableAstNode(
  node: any,
  lines: string[]
): { headers: string[]; alignments: Array<'left' | 'center' | 'right' | null>; rows: string[][] } {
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
  return {
    headers: allRows[0] ?? [],
    alignments: align,
    rows: allRows.slice(1),
  };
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

function extractYamlFrontmatter(lines: string[]): { endIdx: number; raw: string; value: string } | null {
  const firstLine = (lines[0] ?? '').replace(/^\uFEFF/, '');
  if (!/^---[ \t]*$/.test(firstLine)) return null;

  let closingIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
      closingIdx = i;
      break;
    }
  }
  if (closingIdx === -1) return null;

  const value = lines.slice(1, closingIdx).join('\n');
  const trimmed = value.trim();
  // Guard against a leading thematic break `---` followed later by another `---`
  if (trimmed !== '' && !/^[A-Za-z0-9_."'-][^:\n]*:/m.test(value)) {
    return null;
  }

  return {
    endIdx: closingIdx,
    raw: lines.slice(0, closingIdx + 1).join('\n'),
    value,
  };
}

function measureIndentSpaces(ws: string): number {
  let width = 0;
  for (const ch of ws) {
    width += ch === '\t' ? 4 : 1;
  }
  return width;
}

/**
 * Pads under-indented nested list items (e.g. 2 spaces under `1. `) so
 * CommonMark/remark nests them under the parent list item without altering
 * line numbers or the raw document text.
 */
export function normalizeListIndentationForParsing(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let activeFence: { ch: string; len: number } | null = null;
  let blankRun = 0;
  const stack: Array<{ rawBase: number; padBase: number; padContent: number; extraPad: number }> = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^[ \t]*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!activeFence) {
        activeFence = { ch: marker[0], len: marker.length };
        stack.length = 0;
      } else if (marker[0] === activeFence.ch && marker.length >= activeFence.len) {
        activeFence = null;
      }
      blankRun = 0;
      out.push(line);
      continue;
    }
    if (activeFence) {
      out.push(line);
      continue;
    }

    if (line.trim() === '') {
      blankRun++;
      if (blankRun >= 2) {
        stack.length = 0;
      }
      out.push(line);
      continue;
    }

    const listMatch = line.match(/^([ \t]*)(\d+[.)]|[-*+])([ \t]+)(.*)$/);
    if (listMatch) {
      blankRun = 0;
      const rawIndent = measureIndentSpaces(listMatch[1]);
      const markerWidth = listMatch[2].length + Math.max(1, measureIndentSpaces(listMatch[3]));

      while (stack.length > 0 && rawIndent < stack[stack.length - 1].rawBase) {
        stack.pop();
      }

      let extraPad = 0;
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (rawIndent === top.rawBase) {
          extraPad = top.extraPad;
          stack[stack.length - 1] = {
            rawBase: rawIndent,
            padBase: rawIndent + extraPad,
            padContent: rawIndent + extraPad + markerWidth,
            extraPad,
          };
        } else {
          const minNeeded = top.padContent;
          const candidatePad = top.extraPad;
          extraPad = rawIndent + candidatePad < minNeeded ? minNeeded - rawIndent : candidatePad;
          stack.push({
            rawBase: rawIndent,
            padBase: rawIndent + extraPad,
            padContent: rawIndent + extraPad + markerWidth,
            extraPad,
          });
        }
      } else {
        stack.push({
          rawBase: rawIndent,
          padBase: rawIndent,
          padContent: rawIndent + markerWidth,
          extraPad: 0,
        });
      }

      out.push(extraPad > 0 ? `${' '.repeat(extraPad)}${line}` : line);
      continue;
    }

    const leadingIndent = measureIndentSpaces(line.match(/^([ \t]*)/)?.[1] ?? '');
    if (stack.length > 0 && leadingIndent > stack[stack.length - 1].rawBase && blankRun === 0) {
      const top = stack[stack.length - 1];
      out.push(top.extraPad > 0 ? `${' '.repeat(top.extraPad)}${line}` : line);
    } else {
      stack.length = 0;
      out.push(line);
    }
    blankRun = 0;
  }

  return out.join('\n');
}

export function extractMarkdownHeadings(text: string, maxDepth = 6): MarkdownHeading[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const frontmatter = extractYamlFrontmatter(lines);
  const source = frontmatter
    ? [...lines.slice(0, frontmatter.endIdx + 1).map(() => ''), ...lines.slice(frontmatter.endIdx + 1)].join('\n')
    : normalized;
  const tree = markdownParser.parse(normalizeListIndentationForParsing(source)) as any;
  return (tree.children ?? [])
    .filter((node: any) => node.type === 'heading' && node.depth <= maxDepth)
    .map((node: any) => {
      const startLine = node.position?.start?.line ?? 1;
      const endLine = node.position?.end?.line ?? startLine;
      const raw = lines.slice(startLine - 1, endLine).join('\n');
      return {
        depth: node.depth,
        // Keep existing outline semantics: use source text, not rendered inline text.
        text: raw.replace(/^#{1,6}\s+/, '').trim(),
      };
    });
}

export function parseSpecBlocks(text: string): SpecBlock[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const frontmatter = extractYamlFrontmatter(lines);
  const baseSource = frontmatter
    ? [...lines.slice(0, frontmatter.endIdx + 1).map(() => ''), ...lines.slice(frontmatter.endIdx + 1)].join('\n')
    : normalized;
  const parseSource = normalizeListIndentationForParsing(baseSource);
  const tree = markdownParser.parse(parseSource) as any;

  const blocks: SpecBlock[] = [];
  if (frontmatter) {
    const endLine = frontmatter.endIdx + 1;
    blocks.push({
      id: `block-1-${endLine}`,
      type: 'frontmatter',
      startLine: 1,
      endLine,
      raw: frontmatter.raw,
      value: frontmatter.value,
    });
  }
  const linkDefinitions: LinkDefinitions = Object.create(null);
  for (const node of tree.children ?? []) {
    if (node.type === 'definition') {
      const key = String(node.identifier ?? '').trim().toLowerCase();
      const url = typeof node.url === 'string' ? node.url : '';
      if (key && url && !Object.hasOwn(linkDefinitions, key)) {
        linkDefinitions[key] = node.title ? { url, title: String(node.title) } : { url };
      }
    }
  }
  const hasLinkDefinitions = Object.keys(linkDefinitions).length > 0;

  let pendingFreezeCols: number | null = null;
  let pendingFreezeRows: number | null = null;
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
        if (cfg.freezeRows !== undefined) pendingFreezeRows = cfg.freezeRows;
        if (cfg.colWidths !== undefined) pendingColWidths = cfg.colWidths;
      }
      blocks.push({ id, type: 'htmlComment', startLine, endLine, raw, value: raw });
      continue;
    }

    if (node.type === 'paragraph') {
      const diagram = classifyDiagramEmbed(raw);
      if (diagram) {
        pendingFreezeCols = null;
        pendingFreezeRows = null;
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
      const { headers, alignments: align, rows } = parseTableAstNode(node, lines);
      const freezeCols = pendingFreezeCols ?? 1;
      const freezeRows = pendingFreezeRows ?? undefined;
      const colWidths = pendingColWidths ?? undefined;
      pendingFreezeCols = null;
      pendingFreezeRows = null;
      pendingColWidths = null;
      blocks.push({
        id,
        type: 'table',
        startLine,
        endLine,
        raw,
        table: { headers, alignments: align, rows, freezeCols, freezeRows, colWidths },
      });
      continue;
    }

    pendingFreezeCols = null;
    pendingFreezeRows = null;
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
    } else if (node.type === 'definition') {
      blocks.push({ id, type: 'paragraph', startLine, endLine, raw, isLinkDefinition: true });
    } else {
      blocks.push({ id, type: 'paragraph', startLine, endLine, raw });
    }
  }

  if (hasLinkDefinitions) {
    for (const block of blocks) {
      block.linkDefinitions = linkDefinitions;
    }
  }

  markDetailsBlocks(blocks);
  return blocks;
}

/** A lone open or close layout tag (`<div align="center">`, `</div>`): wraps blocks, shows nothing itself. */
export function isLayoutWrapperRaw(raw: string): boolean {
  return /^\s*<\/?(div|center|section|article|header|footer|main|span)(\s[^>]*)?>\s*$/i.test(raw);
}

const RENDERABLE_HTML_TAG_RE =
  /^\s*<(?:img|picture|figure|figcaption|video|audio|source|table|thead|tbody|tr|th|td|blockquote|pre|code|ul|ol|li|dl|dt|dd|h[1-6]|p|hr|br|kbd|sub|sup|mark|del|ins|a|strong|em|b|i|u|s)(?=[\s/>])/i;

/**
 * Allowlist for `htmlComment` blocks that carry visible content in the document body.
 * Plain HTML comments (`<!-- ... -->`) and structural/layout tags return false and stay hidden.
 */
export function isRenderableHtmlBlock(raw: string): boolean {
  return RENDERABLE_HTML_TAG_RE.test(raw);
}

const DETAILS_OPEN_RE = /^<details(\s[^>]*)?>/i;
const SUMMARY_RE = /<summary[^>]*>([\s\S]*?)<\/summary>/i;

function summaryText(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/** Marks `<details>` accordions so they render as a toggle row instead of raw-HTML pills. */
function markDetailsBlocks(blocks: SpecBlock[]): void {
  const stack: SpecBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'htmlComment') continue;
    const text = block.raw.trim();
    const open = DETAILS_OPEN_RE.exec(text);
    if (open) {
      const rest = text.slice(open[0].length).trim();
      const summary = SUMMARY_RE.exec(rest);
      // Only `<details>` with an optional `<summary>`: anything else stays a raw-HTML block.
      if (rest && (!summary || rest.replace(SUMMARY_RE, '').trim())) continue;
      block.details = 'open';
      block.summary = summary ? summaryText(summary[1]) : 'Details';
      block.startsOpen = /\sopen\b/i.test(open[1] ?? '');
      stack.push(block);
      continue;
    }
    const top = stack[stack.length - 1];
    if (top && /^<\/details>$/i.test(text)) {
      block.details = 'close';
      top.detailsEndLine = block.startLine;
      stack.pop();
      continue;
    }
    const lone = SUMMARY_RE.exec(text);
    if (top && lone && text.replace(SUMMARY_RE, '').trim() === '' && blocks[i - 1] === top) {
      block.details = 'summary';
      top.summary = summaryText(lone[1]);
    }
  }
  // An accordion without `</details>` runs to the end of the file.
  for (const open of stack) open.detailsEndLine = Number.POSITIVE_INFINITY;
}
