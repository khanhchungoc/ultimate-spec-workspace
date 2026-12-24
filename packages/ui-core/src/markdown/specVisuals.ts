/** Finds the pictures of a spec: wireframes and diagrams in its text, and the diagrams, pages and images it links to. */
import { classifyDiagramEmbed, classifyDiagramFence } from '../diagrams/classifyDiagram.ts';
import { classifyPreviewFile, getFileBasename } from '../previews/previewTypes.ts';
import { isWireframeCodeBlock } from './asciiWireframe.ts';
import { parseLocalMarkdownLink } from './linkSlicer.ts';

export interface SpecVisual {
  /** The link text, or the heading above a drawing in the text. */
  name: string;
  /** 1-based line in the spec. */
  line: number;
  /** Workspace path of a linked file. Null for a drawing in the text of the spec. */
  path: string | null;
  /** The page of the spec already shows it. A plain link does not. */
  shown: boolean;
  /** Markdown that shows it. */
  source: string;
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/;
const LINK_RE = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)[^)\n]*\)/g;

const plain = (text: string): string =>
  text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*`[\]]/g, '').trim();

export function findSpecVisuals(markdown: string, specPath: string): SpecVisual[] {
  const lines = markdown.split(/\r?\n/);
  const found: SpecVisual[] = [];
  const names = new Map<string, number>();
  const paths = new Set<string>();
  const add = (visual: SpecVisual): void => {
    const n = (names.get(visual.name) ?? 0) + 1;
    names.set(visual.name, n);
    found.push(n > 1 ? { ...visual, name: `${visual.name} ${n}` } : visual);
  };

  let i = 0;
  if (lines[0] === '---') {
    const end = lines.findIndex((line, at) => at > 0 && /^(---|\.\.\.)\s*$/.test(line));
    if (end > 0) i = end + 1;
  }
  let heading = '';
  for (; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const start = i;
      const close = new RegExp(`^\\s*\\${fence[2][0]}{${fence[2].length},}\\s*$`);
      do i++; while (i < lines.length && !close.test(lines[i]));
      const code = lines.slice(start + 1, i).join('\n');
      // The page draws only blocks that are not inside a list.
      if (fence[1].length <= 3 && (classifyDiagramFence(fence[3], code) || isWireframeCodeBlock(code, fence[3]))) {
        const name = heading || (fence[3] && fence[3] !== 'text' ? 'Diagram' : 'Wireframe');
        add({ name, line: start + 1, path: null, shown: true, source: lines.slice(start, i + 1).join('\n') });
      }
      continue;
    }
    const title = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (title) heading = plain(title[1]);
    for (const [, embed, label, rawTarget] of line.replace(/(`+)(?!`).*?\1/g, '').matchAll(LINK_RE)) {
      const target = rawTarget.replace(/^<|>$/g, '');
      const { targetPath: path, isExternal } = parseLocalMarkdownLink(target.split('?')[0], specPath);
      if (isExternal || !path || /^data:/i.test(target) || paths.has(path)) continue;
      const isImage = classifyPreviewFile(path) === 'image';
      if (!isImage && !classifyDiagramEmbed(`![](${path.replace(/[()]/g, '')})`)) continue;
      paths.add(path);
      const name = plain(label) || getFileBasename(path);
      const shown = embed !== '' && (isImage || classifyDiagramEmbed(line) !== null);
      add({ name, line: i + 1, path, shown, source: `![${name}](${rawTarget})` });
    }
  }
  return found;
}

/** One page with all pictures, each below its name. */
export const visualsMarkdown = (visuals: readonly SpecVisual[]): string =>
  visuals.map(({ name, source }) => `### ${name}\n\n${source}\n`).join('\n');
