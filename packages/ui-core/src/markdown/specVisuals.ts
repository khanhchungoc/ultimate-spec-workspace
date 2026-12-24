/** Finds the pictures of a spec: wireframes and diagrams in its text, and the wireframes, diagrams, pages and images it links to. */
import { classifyDiagramEmbed, classifyDiagramFence } from '../diagrams/classifyDiagram.ts';
import { classifyPreviewFile, getFileBasename } from '../previews/previewTypes.ts';
import { isWireframeCodeBlock } from './asciiWireframe.ts';
import { parseLocalMarkdownLink, slugifyHeading } from './linkSlicer.ts';

export interface SpecVisual {
  /** The link text, or the heading above a drawing in the text. */
  name: string;
  /** 1-based line in the spec. */
  line: number;
  /** Workspace path of a linked file. Null for a drawing in the text of the spec. */
  path: string | null;
  /** Anchor of the heading above a drawing in the text. Missing if there is none. */
  heading?: string;
  /** An ASCII wireframe in the text of the spec. */
  wireframe?: boolean;
  /** The page of the spec already shows it. A plain link does not. */
  shown: boolean;
  /** Markdown that shows it. */
  source: string;
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/;
const LINK_RE = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)[^)\n]*\)/g;

/** The text without links, tags and emphasis marks. */
export const plainText = (text: string): string =>
  text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*`[\]]/g, '').trim();

/**
 * `linkedWireframes` gives the Markdown of the wireframes in a linked Markdown file, or '' if it has none.
 * Without it, links to Markdown files do not count.
 */
export function findSpecVisuals(markdown: string, specPath: string, linkedWireframes?: (path: string) => string): SpecVisual[] {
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
      const wireframe = !classifyDiagramFence(fence[3], code);
      if (fence[1].length <= 3 && (!wireframe || isWireframeCodeBlock(code, fence[3]))) {
        const name = heading || (fence[3] && fence[3] !== 'text' ? 'Diagram' : 'Wireframe');
        add({ name, line: start + 1, path: null, ...(heading ? { heading: slugifyHeading(heading) } : {}), wireframe, shown: true, source: lines.slice(start, i + 1).join('\n') });
      }
      continue;
    }
    const title = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (title) heading = plainText(title[1]);
    for (const [, embed, label, rawTarget] of line.replace(/(`+)(?!`).*?\1/g, '').matchAll(LINK_RE)) {
      const target = rawTarget.replace(/^<|>$/g, '');
      const { targetPath: path, isExternal, isMarkdown, isSameFile } = parseLocalMarkdownLink(target.split('?')[0], specPath);
      if (isExternal || !path || /^data:/i.test(target) || paths.has(path)) continue;
      if (isMarkdown) {
        const source = isSameFile ? '' : linkedWireframes?.(path);
        if (!source) continue;
        paths.add(path);
        add({ name: plainText(label) || getFileBasename(path), line: i + 1, path, shown: false, source });
        continue;
      }
      const isImage = classifyPreviewFile(path) === 'image';
      if (!isImage && !classifyDiagramEmbed(`![](${path.replace(/[()]/g, '')})`)) continue;
      paths.add(path);
      const name = plainText(label) || getFileBasename(path);
      const shown = embed !== '' && (isImage || classifyDiagramEmbed(line) !== null);
      add({ name, line: i + 1, path, shown, source: `![${name}](${rawTarget})` });
    }
  }
  return found;
}

/** The ASCII wireframes in the text of a Markdown file, each below its name if there are several. */
export function wireframesMarkdown(markdown: string, path: string): string {
  const found = findSpecVisuals(markdown, path).filter((visual) => visual.wireframe);
  return found.length === 1 ? found[0].source : found.map(({ name, source }) => `#### ${name}\n\n${source}`).join('\n\n');
}

/** One page with all pictures, each below its name. */
export const visualsMarkdown = (visuals: readonly SpecVisual[]): string =>
  visuals.map(({ name, source }) => `### ${name}\n\n${source}\n`).join('\n');
