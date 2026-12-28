/** Shared behaviour of the small menus: position, arrow keys, and what closes them. */

const EDGE = 8;
const GAP = 4;

/** Puts a fixed menu below its button, or above it when there is no room, always inside the window. */
export function placeBelow(menu: HTMLElement, anchor: HTMLElement, align: 'left' | 'right', fallback: { width: number; height: number }): void {
  const win = anchor.ownerDocument.defaultView;
  const at = anchor.getBoundingClientRect?.() ?? { left: 0, right: 0, top: 0, bottom: 0 };
  const viewW = win?.innerWidth ?? 1024;
  const viewH = win?.innerHeight ?? 768;
  const size = menu.getBoundingClientRect?.() ?? fallback;
  const width = size.width || fallback.width;
  const height = size.height || fallback.height;

  const wanted = align === 'left' ? at.left : at.right - width;
  const left = Math.max(EDGE, Math.min(wanted, viewW - EDGE - width));
  let top = at.bottom + GAP;
  if (top + height > viewH - EDGE) {
    const above = at.top - GAP - height;
    top = above >= EDGE ? above : Math.max(EDGE, viewH - EDGE - height);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

/** Up, Down, Home and End move between the rows of a menu. `current` is the row with the focus, or -1. */
export function moveMenuFocus(e: KeyboardEvent, items: readonly HTMLElement[], current: number): boolean {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || items.length === 0) return false;
  e.preventDefault();
  let next = 0;
  if (e.key === 'End') next = items.length - 1;
  else if (e.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
  else if (e.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1;
  items[next]?.focus?.();
  return true;
}

export interface PopupOptions {
  doc: Document;
  /** A press in one of these does not close the menu. */
  inside: readonly (HTMLElement | null)[];
  /** `restoreFocus`: Escape gives the focus back to the button. */
  close(restoreFocus: boolean): void;
  items(): HTMLElement[];
  /** The row that holds the focus. Default: the focused item itself. */
  current?(items: HTMLElement[]): number;
  /** Keys of one menu only. True when handled. */
  onKey?(e: KeyboardEvent): boolean;
  /** Also close when the focus or the window goes elsewhere. */
  closeOnLeave?: boolean;
  /** Presses on other things that must not close it, such as a dialog that it opened. */
  keepOpen?(target: Element): boolean;
  /** A panel with its own controls, not a menu: Tab moves between them. */
  keepOnTab?: boolean;
}

/** Closes an open menu on Escape, Tab, or a press outside, and moves the focus with the arrow keys. Returns the cleanup. */
export function watchPopup(opts: PopupOptions): () => void {
  const { doc, close } = opts;
  const win = doc.defaultView;
  const onLeave = (e: Event): void => {
    const target = e.target as Node | null;
    if (target && (opts.inside.some((el) => el?.contains?.(target)) || opts.keepOpen?.(target as Element))) return;
    close(false);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === 'Tab' && !opts.keepOnTab) {
      close(false);
      return;
    }
    // The button already handled this key press (it opened or entered the menu).
    if (e.defaultPrevented || opts.onKey?.(e)) return;
    const items = opts.items();
    moveMenuFocus(e, items, opts.current ? opts.current(items) : items.indexOf(doc.activeElement as HTMLElement));
  };
  const onBlur = (): void => close(false);
  // A press in a preview frame sends no event here: the window only loses the focus to the frame. A page
  // in a frame can also take the focus by script, so the pointer must be on it. Another window or tab
  // leaves the focus where it was.
  let frameCheck: ReturnType<typeof setTimeout> | undefined;
  const onFrameBlur = (): void => {
    frameCheck = setTimeout(() => {
      const frame = doc.activeElement;
      if (frame?.tagName === 'IFRAME' && frame.matches(':hover')) onLeave({ target: frame } as unknown as Event);
    });
  };

  doc.addEventListener('pointerdown', onLeave, true);
  doc.addEventListener('keydown', onKeyDown);
  if (opts.closeOnLeave) {
    doc.addEventListener('focusin', onLeave);
    win?.addEventListener('blur', onBlur);
  } else win?.addEventListener?.('blur', onFrameBlur);
  return () => {
    doc.removeEventListener('pointerdown', onLeave, true);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('focusin', onLeave);
    win?.removeEventListener('blur', onBlur);
    win?.removeEventListener?.('blur', onFrameBlur);
    clearTimeout(frameCheck);
  };
}
