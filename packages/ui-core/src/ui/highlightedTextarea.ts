import { escapeHtml } from '../markdown/renderer.ts';

/** Above this size, re-colouring waits for a typing pause (until then the underlay shows plain text). */
const SYNC_LIMIT = 20000;
const PAUSE_MS = 150;

/** HTML for the colour layer. A trailing newline needs one more character or the last empty line is not drawn. */
export function underlayHtml(value: string, highlight: (code: string) => string | null): string {
  return (highlight(value) ?? escapeHtml(value)) + (value.endsWith('\n') ? ' ' : '');
}

/**
 * Live syntax colours for a plain textarea. The textarea keeps doing the editing (caret, undo, paste, IME)
 * with its text made invisible; a coloured copy of the text sits right behind it with identical metrics.
 * Returns the wrapper to put in the page in the textarea's place; the textarea stays the element to read
 * `.value` from, focus and listen on. Setting `.value` from code refreshes the colours too.
 */
export function wrapHighlighted(
  textarea: HTMLTextAreaElement,
  highlight: (code: string) => string | null,
  extraClass = ''
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `sb-hl-wrap ${extraClass}`.trim();
  const under = document.createElement('pre');
  under.className = 'sb-hl-under hljs';
  under.setAttribute('aria-hidden', 'true');
  textarea.spellcheck = false;
  textarea.classList.add('sb-hl-input');

  let timer: number | undefined;
  const paint = (value: string) => {
    under.innerHTML = underlayHtml(value, highlight);
  };
  const refresh = (value: string) => {
    window.clearTimeout(timer);
    if (value.length <= SYNC_LIMIT) {
      paint(value);
      return;
    }
    under.textContent = value + (value.endsWith('\n') ? ' ' : '');
    timer = window.setTimeout(() => paint(textarea.value), PAUSE_MS);
  };

  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!;
  Object.defineProperty(textarea, 'value', {
    get() {
      return proto.get!.call(textarea) as string;
    },
    set(v: string) {
      proto.set!.call(textarea, v);
      refresh(v);
    },
  });
  textarea.addEventListener('input', () => refresh(textarea.value));

  wrap.append(under, textarea);
  refresh(textarea.value);
  return wrap;
}
