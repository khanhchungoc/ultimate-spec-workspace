/**
 * Convert a Markdown heading string into a GitHub-style anchor slug.
 */
export function slugifyHeading(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*|\*|`/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^-+|-+$/g, '');
}

/** Strip simple inline Markdown formatting for readable heading trails. */
export function stripSimpleMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/gi, '')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/(^|\W)__([^_]+)__(?=$|\W)/g, '$1$2')
    .replace(/(^|\W)_([^_]+)_(?=$|\W)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
