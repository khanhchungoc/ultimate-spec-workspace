import { serializeTableMarkdown, spliceBlockLines, type SpecBlock } from './parser.ts';
import { serializeTableConfigComment } from './tableCells.ts';

/** Lines of `next`, where each line that did not change keeps its text from the file (`raw`). */
function keepUnchangedLines(canonical: string[], raw: string[], next: string[]): string[] {
  if (canonical.length !== raw.length) return next;
  // Longest common subsequence of `canonical` and `next`.
  const size = canonical.map(() => new Array<number>(next.length + 1).fill(0));
  size.push(new Array<number>(next.length + 1).fill(0));
  for (let i = canonical.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      size[i][j] = canonical[i] === next[j] ? size[i + 1][j + 1] + 1 : Math.max(size[i + 1][j], size[i][j + 1]);
    }
  }
  const out = [...next];
  for (let i = 0, j = 0; i < canonical.length && j < next.length; ) {
    if (canonical[i] === next[j]) out[j++] = raw[i++];
    else if (size[i + 1][j] >= size[i][j + 1]) i++;
    else j++;
  }
  return out;
}

/**
 * Writes new versions of one table into the text, over and over: it remembers how long the table now is.
 * `md` is the whole serialized table; rows that did not change keep their line in the file.
 */
export function createTableSplice(originalText: string, blocks: SpecBlock[], blockIdx: number) {
  const block = blocks[blockIdx];
  const prev = blockIdx > 0 ? blocks[blockIdx - 1] : null;
  const hasPrevConfig =
    prev?.type === 'htmlComment' && prev.endLine === block.startLine - 1 && /table-config:/i.test(prev.raw);
  const startLine = hasPrevConfig ? prev!.startLine : block.startLine;
  const lines = originalText.split(/\r?\n/);
  const configLines = lines.slice(startLine - 1, block.startLine - 1);
  const raw = lines.slice(block.startLine - 1, block.endLine);
  const table = block.table;
  const canonical = table ? serializeTableMarkdown(table.headers, table.alignments, table.rows).split('\n') : [];
  const freezeCols = Math.max(1, Math.min(table?.freezeCols ?? 1, table?.headers.length ?? 1));
  const freezeRows = Math.max(1, Math.min(table?.freezeRows ?? 1, (table?.rows.length ?? 0) + 1));
  let endLine = block.endLine;

  return (text: string, md: string, freeze?: { freezeCols: number; freezeRows: number }): string => {
    // The config line is only touched when freeze changed; widths are personal and never written.
    let head = configLines;
    if (freeze && (freeze.freezeCols !== freezeCols || freeze.freezeRows !== freezeRows)) {
      const configLine = serializeTableConfigComment(freeze);
      head = configLine ? [configLine] : [];
    }
    const replacement = [...head, ...keepUnchangedLines(canonical, raw, md.split('\n'))];
    const nextText = spliceBlockLines(text, startLine, endLine, replacement.join('\n'));
    endLine = startLine + replacement.length - 1;
    return nextText;
  };
}
