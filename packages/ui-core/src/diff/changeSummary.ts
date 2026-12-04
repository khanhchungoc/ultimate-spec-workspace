import { computeSpecDiff, type BlockDiffEntry } from './diffEngine.ts';
import { parseSpecBlocks, type SpecBlock } from '../markdown/parser.ts';

export type FileChangeStatus = 'changed' | 'added' | 'deleted';

export interface ChangeLine {
  /** Diff entry id from computeSpecDiff(copy, current). */
  entryId: string;
  kind: 'added' | 'modified' | 'removed';
  /** One-line summary shown in the list. */
  text: string;
}

export interface FileChangeSummary {
  path: string;
  status: FileChangeStatus;
  /** Number of change lines (= lines.length) for 'changed'; 0 for added/deleted. */
  changeCount: number;
  lines: ChangeLine[];
}

const MAX_QUOTE = 40;

function quote(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return `“${t.length > MAX_QUOTE ? t.slice(0, MAX_QUOTE) + '…' : t}”`;
}

function headingText(block: SpecBlock): string {
  const first = block.raw.split(/\r?\n/)[0] ?? '';
  return first.replace(/^\s{0,3}#+\s*/, '').replace(/\s+#+\s*$/, '').trim();
}

function nearestHeading(blocks: SpecBlock[], block: SpecBlock): string | undefined {
  let found: SpecBlock | undefined;
  for (const b of blocks) {
    if (b.type === 'heading' && b.startLine < block.startLine) found = b;
  }
  return found ? headingText(found) : undefined;
}

function kindLabel(type: SpecBlock['type']): string {
  switch (type) {
    case 'paragraph':
      return 'Paragraph';
    case 'list':
      return 'List';
    case 'code':
      return 'Code block';
    case 'blockquote':
      return 'Quote';
    default:
      return 'Block';
  }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function describeEntry(entry: BlockDiffEntry, oldBlocks: SpecBlock[], newBlocks: SpecBlock[]): ChangeLine {
  const block = (entry.status === 'removed' ? entry.oldBlock : entry.newBlock) ?? entry.newBlock ?? entry.oldBlock;
  const kind = entry.status;
  const line = (text: string): ChangeLine => ({ entryId: entry.id, kind, text });
  if (!block) return line('Block edited');
  const verb = kind === 'modified' ? 'edited' : kind;

  if (entry.isDiagram || block.diagram) {
    const name = block.diagramTitle || block.diagramPath || 'diagram';
    return line(`Diagram ${quote(name)} ${kind === 'modified' ? 'updated' : kind}`);
  }

  const heading = nearestHeading(entry.status === 'removed' ? oldBlocks : newBlocks, block);

  if (block.type === 'heading') {
    const t = quote(headingText(block));
    return line(kind === 'modified' ? `Heading renamed to ${t}` : `Heading ${t} ${kind}`);
  }

  if (block.type === 'table') {
    const base = heading ? `Table under ${quote(heading)}` : 'Table';
    if (kind !== 'modified') return line(`${base} ${kind}`);
    const rows = entry.tableDiff?.rows ?? [];
    const count = (k: string) => rows.filter((r) => r.kind === k).length;
    const parts: string[] = [];
    if (count('added')) parts.push(`${plural(count('added'), 'row')} added`);
    if (count('removed')) parts.push(`${plural(count('removed'), 'row')} removed`);
    if (count('modified')) parts.push(`${plural(count('modified'), 'row')} changed`);
    return line(parts.length ? `${base}: ${parts.join(', ')}` : `${base} edited`);
  }

  const label = kindLabel(block.type);
  return line(heading ? `${label} under ${quote(heading)} ${verb}` : `${label} ${verb}`);
}

/** null when there is nothing to review (texts equal, or both null). */
export function summarizeFileChanges(
  path: string,
  copy: string | null,
  current: string | null
): FileChangeSummary | null {
  if (copy === null && current === null) return null;
  if (copy === null) {
    return {
      path,
      status: 'added',
      changeCount: 0,
      lines: [],
    };
  }
  if (current === null) {
    return {
      path,
      status: 'deleted',
      changeCount: 0,
      lines: [],
    };
  }
  if (copy.replace(/\r\n/g, '\n') === current.replace(/\r\n/g, '\n')) return null;

  const c = copy.replace(/\r\n/g, '\n');
  const n = current.replace(/\r\n/g, '\n');
  const entries = computeSpecDiff(c, n);
  const oldBlocks = parseSpecBlocks(c);
  const newBlocks = parseSpecBlocks(n);
  const lines = entries.map((e) => describeEntry(e, oldBlocks, newBlocks));
  return {
    path,
    status: 'changed',
    changeCount: lines.length,
    lines,
  };
}
