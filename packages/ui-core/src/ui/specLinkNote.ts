/** Below the picked folder of the Spec folders page: it lies outside the workspace, and the user can allow it. */

export interface SpecLinkNote {
  /** The workspace path of the link. */
  link: string;
  real: string;
  allowed?: boolean;
  /** The target holds the workspace. */
  around?: boolean;
}

export interface SpecLinkNoteOptions {
  note(): SpecLinkNote | null;
  allow?(link: string): Promise<void>;
  disallow?(link: string): Promise<void>;
}

/** Returns a function that draws the note again. */
export function mountSpecLinkNote(el: HTMLElement, req: SpecLinkNoteOptions): () => void {
  const doc = el.ownerDocument;
  const text = doc.createElement('span');
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'sb-btn sb-btn-compact';
  const error = doc.createElement('p');
  error.className = 'sb-sfp-slot-error';
  error.setAttribute('role', 'alert');
  el.append(text, button, error);
  let drawn: SpecLinkNote | null = null;

  function show(): void {
    const note = req.note();
    if (drawn?.link !== note?.link || drawn?.allowed !== note?.allowed) {
      error.textContent = '';
      button.removeAttribute('aria-disabled');
    }
    drawn = note;
    el.hidden = !note;
    if (!note) return;
    text.textContent = note.around
      ? `This folder cannot be used, because it contains your project: ${note.real}`
      : note.allowed
        ? `Outside your project: ${note.real}. Allowed on this computer.`
        : `This folder is outside your project: ${note.real}. Specs in it are read only if you allow it.`;
    button.textContent = note.allowed ? 'Remove access' : 'Allow';
    button.hidden = Boolean(note.around) || !(note.allowed ? req.disallow : req.allow);
  }

  button.addEventListener('click', () => {
    if (!drawn || button.getAttribute('aria-disabled') === 'true') return;
    const run = drawn.allowed ? req.disallow : req.allow;
    error.textContent = '';
    // Not `disabled`, which would drop the focus. The button stays the same element, with its new name.
    button.setAttribute('aria-disabled', 'true');
    run?.(drawn.link).catch((reason: unknown) => {
      button.removeAttribute('aria-disabled');
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    });
  });

  return show;
}
