/** Leaf module (no imports): which Markdown embeds and fences are diagrams. */

export type DiagramKind = 'html' | 'mermaid' | 'drawio' | 'bpmn' | 'dmn';

export interface DiagramDescriptor {
  kind: DiagramKind;
  source: 'fence' | 'embed';
  title: string;
  path?: string;
  code?: string;
}

// Match compound extensions like .drawio.svg before shorter suffixes.
const EMBED_EXTENSIONS: ReadonlyArray<readonly [string, DiagramKind]> = [
  ['.drawio.svg', 'drawio'],
  ['.drawio', 'drawio'],
  ['.dio', 'drawio'],
  ['.html', 'html'],
  ['.mermaid', 'mermaid'],
  ['.mmd', 'mermaid'],
  ['.bpmn', 'bpmn'],
  ['.dmn', 'dmn'],
];

function stripTargetDecorators(rawTarget: string): string {
  let target = rawTarget.trim();
  if (target.startsWith('<') && target.endsWith('>')) {
    target = target.slice(1, -1).trim();
  }
  const titleMatch = target.match(/^(.*?)\s+(?:"[^"]*"|'[^']*')$/);
  if (titleMatch) {
    target = titleMatch[1].trim();
  }
  return target;
}

/** Classifies a single-line Markdown image embed into a supported diagram descriptor. */
export function classifyDiagramEmbed(rawParagraph: string): DiagramDescriptor | null {
  const trimmed = rawParagraph.trim();
  const match = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if (!match) return null;

  const title = match[1].trim();
  const path = stripTargetDecorators(match[2]);
  if (!path) return null;

  const cleanPath = path.split(/[?#]/)[0].toLowerCase();
  for (const [ext, kind] of EMBED_EXTENSIONS) {
    if (cleanPath.endsWith(ext)) {
      return {
        kind,
        source: 'embed',
        title,
        path,
      };
    }
  }

  return null;
}

/** Classifies a fenced code block language into a diagram descriptor when supported. */
export function classifyDiagramFence(lang: string | undefined, value: string): DiagramDescriptor | null {
  const normalized = (lang ?? '').trim().toLowerCase();
  if (normalized === 'mermaid' || normalized === 'mmd') {
    return {
      kind: 'mermaid',
      source: 'fence',
      title: 'Mermaid Diagram',
      code: value,
    };
  }
  return null;
}
