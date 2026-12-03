import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { normalizeListIndentationForParsing } from './parser.ts';

/**
 * 1-based line ranges (relative to `raw`) of every list item, in document order.
 * The order matches `querySelectorAll('li')` over the rendered block.
 */
export function listItemLineRanges(raw: string): Array<{ start: number; end: number }> {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(normalizeListIndentationForParsing(raw)) as any;
  const out: Array<{ start: number; end: number }> = [];
  const walk = (node: any): void => {
    if (node.type === 'listItem' && node.position) {
      out.push({ start: node.position.start.line, end: node.position.end.line });
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree);
  return out;
}

/** Document line range and source text of the `index`-th list item of a block, or null if unknown. */
export function locateListItem(
  raw: string,
  blockStartLine: number,
  index: number,
  liCount: number
): { startLine: number; endLine: number; snippet: string } | null {
  const ranges = listItemLineRanges(raw);
  if (ranges.length !== liCount || index < 0 || index >= ranges.length) return null;
  const { start, end } = ranges[index];
  const lines = raw.replace(/\r\n/g, '\n').split('\n').slice(start - 1, end);
  return { startLine: blockStartLine + start - 1, endLine: blockStartLine + end - 1, snippet: lines.join('\n') };
}
