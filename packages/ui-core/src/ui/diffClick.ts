import { caretRangeNearPoint } from './caretFromPoint.ts';

/** Where a click on a highlighted block lands in the current text. */
export interface DiffClick {
  /** Characters that are not spaces before the caret, in the current text of the block or cell. */
  offset: number;
  afterSpace: boolean;
  cell?: { row: number; col: number };
}

const REMOVED = 'del, .sb-diff-line.is-del, tr.sb-diff-row-removed, .sb-diff-col-removed';
const CONTROLS = 'button, input, summary, .sb-diff-header, .sb-diff-row-actions, .sb-diff-item-actions, .sb-diff-status';

function diffTextNodes(root: Node): Text[] {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

function solid(text: string): number {
  return text.replace(/\s+/g, '').length;
}

let pointerHeld = false;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => (pointerHeld = true), true);
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => (pointerHeld = false), true);
}

/** Runs `fn` when no click is under way: a render between press and release would lose the click. */
export function afterClick(fn: () => void): void {
  if (!pointerHeld) queueMicrotask(fn);
  else document.addEventListener('pointerup', () => setTimeout(fn), { capture: true, once: true });
}

/** Null when the click does nothing: on removed text, a removed row or item, or a control. */
export function resolveDiffClick(wrapper: HTMLElement, e: MouseEvent): DiffClick | null {
  const target = e.target as HTMLElement;
  if (target.closest(`${REMOVED}, ${CONTROLS}, a[data-spec-link="true"]`)) return null;
  if (target.closest('li')?.querySelector(':scope > .is-del, :scope > .spec-task-row > .is-del')) return null;
  if (window.getSelection()?.toString().trim()) return null;

  let scope: HTMLElement = wrapper;
  let cell: DiffClick['cell'];
  if (wrapper.querySelector('.sb-diff-table-wrap')) {
    const td = target.closest<HTMLTableCellElement>('th, td');
    const tr = td?.closest('tr');
    if (!td || !tr) return null;
    const kept = (els: Iterable<Element>, stop: Element, removed: string) => {
      const list = Array.from(els);
      return list.slice(0, list.indexOf(stop)).filter((el) => !el.matches(removed)).length;
    };
    const row = tr.parentElement!.tagName === 'THEAD' ? -1 : kept(tr.parentElement!.children, tr, '.sb-diff-row-removed');
    cell = { row, col: kept(tr.children, td, '.sb-diff-col-removed') };
    scope = td;
  }

  const hit = caretRangeNearPoint(scope, e.clientX, e.clientY);
  let before = '';
  for (const node of diffTextNodes(scope)) {
    const isArrow = node.data === ' → ' && node.previousSibling?.nodeName === 'DEL';
    const skipped = isArrow || node.parentElement?.closest(`${REMOVED}, ${CONTROLS}`);
    if (node === hit?.startContainer) {
      if (!skipped) before += node.data.slice(0, hit.startOffset);
      break;
    }
    if (hit && !(node.compareDocumentPosition(hit.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    if (!skipped) before += `${node.data}${node.parentElement?.closest('.sb-diff-line') ? '' : ' '}`;
  }
  return { offset: solid(before), afterSpace: /\s$/.test(before), cell };
}

/** Index in `text` of the caret that has `click.offset` non-space characters before it. */
function indexIn(text: string, click: DiffClick): number {
  let seen = 0;
  let i = 0;
  while (i < text.length && seen < click.offset) if (/\S/.test(text[i++])) seen++;
  if (click.afterSpace) while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

/** Puts the caret in the open editor at the clicked text, which may now be at another screen point. */
export function placeDiffCaret(editorEl: HTMLElement, click: DiffClick): void {
  const textarea = editorEl.querySelector('textarea');
  if (textarea) {
    const at = indexIn(textarea.value, click);
    textarea.setSelectionRange(at, at);
    return;
  }
  const editable = editorEl.querySelector<HTMLElement>('[contenteditable="true"]');
  if (!editable) return;
  const nodes = diffTextNodes(editable).filter((n) => !n.parentElement?.closest('button, [contenteditable="false"]'));
  let at = indexIn(nodes.map((n) => n.data).join(''), click);
  const node = nodes.find((n) => (at <= n.data.length ? true : ((at -= n.data.length), false)));
  if (node) window.getSelection()?.collapse(node, at);
}
