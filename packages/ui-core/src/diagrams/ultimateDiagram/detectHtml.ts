const SCRIPT_TAG = /<script\b[^>]*>/gi;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** True for a saved Ultimate diagram page: a `diagram-data` JSON script element plus a `btn-save` element. */
export function isUltimateDiagramHtml(text: string): boolean {
  const hasData = (text.match(SCRIPT_TAG) ?? []).some(
    (tag) => attr(tag, 'id') === 'diagram-data' && attr(tag, 'type')?.toLowerCase() === 'application/json'
  );
  return hasData && /<[a-z][^>]*\sid\s*=\s*(?:"btn-save"|'btn-save'|btn-save(?=[\s>]))/i.test(text);
}
