export interface SimpleMarkdownHeading {
  depth: number;
  text: string;
}

/**
 * Lightweight ATX heading extractor that avoids pulling unified/remark into the sidebar bundle.
 * Skips YAML frontmatter and fenced code blocks, and preserves source heading text.
 */
export function extractAtxHeadings(markdown: string, maxDepth = 6): SimpleMarkdownHeading[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  if (lines[0] === '---') {
    for (let j = 1; j < lines.length; j++) {
      if (lines[j] === '---' || lines[j] === '...') {
        i = j + 1;
        break;
      }
    }
  }

  const headings: SimpleMarkdownHeading[] = [];
  let fenceChar = '';
  let fenceLen = 0;

  for (; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(line)) {
        fenceChar = '';
        fenceLen = 0;
      }
      continue;
    }
    if (fenceChar) continue;

    const match = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (!match) continue;
    const depth = match[1].length;
    if (depth > maxDepth) continue;
    const text = match[2].trim();
    if (text) headings.push({ depth, text });
  }

  return headings;
}
