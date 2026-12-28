/** The handle on the bottom edge of the folder dropdown, which sets its height. */
import type { AppSession } from './appSession.ts';
import { attachPaneResize, clampPaneHeight } from './paneResize.ts';

const MIN_HEIGHT = 180;
/** The tallest dropdown before a height is chosen. Below that it fits its content, see column-browser.css. */
const DEFAULT_MAX = 380;

export function attachDropResize(
  el: HTMLElement,
  session: AppSession,
  opts: {
    /** From the top of the dropdown to the bottom of the window. */
    room(): number;
    save(): void;
    /** Back to the height of the content. */
    reset(): void;
  }
): { apply(): void } {
  const handle = el.ownerDocument.createElement('div');
  handle.className = 'sb-colb-drop-resize';
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'horizontal');
  handle.setAttribute('aria-label', 'Height of the folder browser');
  handle.tabIndex = 0;
  handle.title = 'Drag to resize. Double-click to reset.';
  el.appendChild(handle);

  /** A chosen height, within what the window allows now. 0: fits its content. */
  function apply(): void {
    const room = opts.room();
    const chosen = session.settings.folderDropHeight;
    const height = chosen && Number.isFinite(chosen) ? Math.max(Math.min(MIN_HEIGHT, room), clampPaneHeight(chosen, room, 0)) : 0;
    el.style.height = height ? `${height}px` : '';
    el.style.setProperty('--sb-colb-room', `${height || Math.min(DEFAULT_MAX, room)}px`);
    handle.setAttribute('aria-valuenow', String(height || el.offsetHeight));
  }

  function choose(height: number): void {
    session.settings = { ...session.settings, folderDropHeight: height };
    apply();
  }

  // A press alone, also each one of a double-click, must not fix the height.
  let changed = false;
  attachPaneResize(handle, el, {
    available: opts.room,
    current: () => el.offsetHeight,
    set(height) {
      if (height === el.offsetHeight) return;
      changed = true;
      choose(height);
    },
    done() {
      if (changed) opts.save();
      changed = false;
    },
    listMin: () => 0,
    bottomEdge: true,
  });
  handle.addEventListener('dblclick', () => {
    opts.reset();
    choose(0);
    opts.save();
  });
  return { apply };
}
