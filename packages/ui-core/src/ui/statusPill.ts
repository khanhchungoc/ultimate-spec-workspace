import { fadeOut, pulseElement } from './motion.ts';

export interface StatusPill {
  /** Shows a short message instead of the current one. Returns a function that removes this message early. */
  show(content: readonly (string | Node)[], durationMs: number): () => void;
}

/** The short messages at the top of the page, such as "Saved". CSS slides the first one in. */
export function createStatusPill(el: HTMLElement): StatusPill {
  let current = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let leaving: Animation | null = null;

  return {
    show(content, durationMs) {
      const id = ++current;
      clearTimeout(timer);
      leaving?.cancel();
      leaving = null;
      const replaces = Boolean(el.textContent);
      el.classList.remove('dirty');
      el.replaceChildren(...content);
      // A new message is already in motion. Only a changed one needs its own signal.
      if (replaces) pulseElement(el);
      const shown = el.textContent;
      const dismiss = () => {
        // A newer message, also one that other code wrote here, stays.
        if (id !== current || el.textContent !== shown) return;
        current++;
        clearTimeout(timer);
        leaving = fadeOut(el, () => el.replaceChildren());
      };
      timer = setTimeout(dismiss, durationMs);
      return dismiss;
    },
  };
}
