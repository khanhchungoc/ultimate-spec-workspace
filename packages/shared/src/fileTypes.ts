/** The file types the spec browser shows. All in lower case, with the dot. */

export const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.bmp',
  '.ico',
] as const;

export const SPREADSHEET_EXTENSIONS = ['.xlsx'] as const;
export const DELIMITED_EXTENSIONS = ['.csv', '.tsv'] as const;
export const EMAIL_EXTENSIONS = ['.eml', '.msg'] as const;
export const PDF_EXTENSIONS = ['.pdf'] as const;
export const DOCX_EXTENSIONS = ['.docx'] as const;
export const PPTX_EXTENSIONS = ['.pptx'] as const;

/** Plain text files the spec browser opens in its text editor (colour-coded where it knows the format). */
export const PLAIN_TEXT_EXTENSIONS = [
  '.txt', '.text', '.log', '.json', '.yaml', '.yml', '.xml',
  '.jsonl', '.ndjson', '.jsonc', '.toml', '.ini', '.feature', '.sql',
] as const;

/** Text files the spec browser renders itself (Markdown, Mermaid, HTML diagrams, plain text). */
export const SPEC_TEXT_EXTENSIONS = ['.md', '.markdown', '.mmd', '.mermaid', '.html', '.bpmn', ...PLAIN_TEXT_EXTENSIONS] as const;

/** Every file the spec browser opens itself. */
export const PREVIEWABLE_EXTENSIONS = [
  ...SPEC_TEXT_EXTENSIONS, ...IMAGE_EXTENSIONS, ...SPREADSHEET_EXTENSIONS, ...DELIMITED_EXTENSIONS,
  ...EMAIL_EXTENSIONS, ...PDF_EXTENSIONS, ...DOCX_EXTENSIONS, ...PPTX_EXTENSIONS,
] as const;
