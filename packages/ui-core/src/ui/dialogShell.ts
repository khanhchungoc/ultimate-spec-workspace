/** The frame of every window over a page: backdrop, title, keys, and focus. */

export type Make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => HTMLElementTagNameMap[K];

export interface DialogOptions {
  /** One window of each kind at a time: a new one cancels the old one. */
  kind: string;
  title: string;
  className?: string;
  role?: 'dialog' | 'alertdialog';
}

export interface DialogKeys {
  focus: HTMLElement;
  /** The Tab order. Tab stays in the window. */
  stops(): HTMLElement[];
  onKey?(event: KeyboardEvent): void;
  onClose?(): void;
  /** Escape also works when the focus is outside, for a window that covers only a part of the page. */
  escapeAnywhere?: boolean;
}

export interface Dialog<T> {
  uid: string;
  make: Make;
  box: HTMLElement;
  /** Not in the box yet, so that a caller can put it in a row with an icon. */
  title: HTMLElement;
  /** Null on Cancel, Escape, or a click on the backdrop. */
  answer: Promise<T | null>;
  closed(): boolean;
  close(answer: T | null): void;
  show(keys: DialogKeys): void;
}

let dialogCount = 0;
const cancelOpen = new Map<string, () => void>();

/** Prepares a window inside `container`. Fill `box`, then call `show`. */
export function createDialog<T>(container: HTMLElement, opts: DialogOptions): Dialog<T> {
  cancelOpen.get(opts.kind)?.();
  const doc = container.ownerDocument;
  const uid = `sb-${opts.kind}-${++dialogCount}`;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const make: Make = (tag, className, text = '') => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  // The backdrop is absolutely positioned, so the container must be a positioning context.
  const prevPosition = container.style.position;
  const needsPosition = (doc.defaultView?.getComputedStyle(container).position ?? 'static') === 'static';
  if (needsPosition) container.style.position = 'relative';

  const backdrop = make('div', 'sb-dialog-backdrop');
  const box = make('div', opts.className ? `sb-dialog ${opts.className}` : 'sb-dialog');
  box.setAttribute('role', opts.role ?? 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', `${uid}-title`);
  box.tabIndex = -1;
  const title = make('h2', 'sb-dialog-title', opts.title);
  title.id = `${uid}-title`;
  backdrop.appendChild(box);

  let keys: DialogKeys | null = null;
  let settled = false;
  let resolve!: (answer: T | null) => void;
  const answer = new Promise<T | null>((done) => (resolve = done));

  const close = (result: T | null): void => {
    if (settled) return;
    settled = true;
    if (cancelOpen.get(opts.kind) === cancel) cancelOpen.delete(opts.kind);
    if (keys?.escapeAnywhere) doc.removeEventListener('keydown', onEscape, true);
    keys?.onClose?.();
    backdrop.remove();
    if (needsPosition) container.style.position = prevPosition;
    if (previousFocus?.isConnected) previousFocus.focus();
    resolve(result);
  };
  const cancel = (): void => close(null);
  cancelOpen.set(opts.kind, cancel);

  const onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) cancel();
  });
  backdrop.addEventListener('keydown', (e) => {
    // Keys stay in the window.
    e.stopPropagation();
    onEscape(e);
    if (settled || !keys) return;
    keys.onKey?.(e);
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const stops = keys.stops();
    const i = stops.indexOf(doc.activeElement as HTMLElement);
    const step = e.shiftKey ? -1 : 1;
    stops[i < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (i + step + stops.length) % stops.length].focus();
  });

  return {
    uid,
    make,
    box,
    title,
    answer,
    closed: () => settled,
    close,
    show(next) {
      keys = next;
      if (next.escapeAnywhere) doc.addEventListener('keydown', onEscape, true);
      container.appendChild(backdrop);
      next.focus.focus();
    },
  };
}

/** A button for the last row. */
export function dialogButton(make: Make, label: string, kind: 'primary' | 'secondary', run?: () => void): HTMLButtonElement {
  const button = make('button', kind === 'primary' ? 'sb-dialog-btn is-primary' : 'sb-dialog-btn is-secondary', label);
  button.type = 'button';
  if (run) button.addEventListener('click', run);
  return button;
}
