import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';

/**
 * Outline of the open document: one dot per heading beside the page scrollbar. The dots show the place in
 * the document. The list of headings covers the dots and the text to their left on hover, click or a key.
 */

/** Deepest heading in the outline. */
export const OUTLINE_MAX_DEPTH = 4;
/** With too many headings for the height, only the headings down to this depth have a dot. */
const FEW_DOTS_DEPTH = 2;
/** Room for one dot, in px. */
const DOT_PITCH = 14;
const DOT_PITCH_MIN = 9;
const OPEN_DELAY_MS = 100;
const CLOSE_DELAY_MS = 220;
const VISUAL_ICON = `<span class="sb-dots-visual" role="img" aria-label="Has visuals" title="This section has a wireframe, diagram or image">${iconSvg('diagram', 14)}</span>`;

export interface OutlineHeading {
  id: string;
  depth: number;
  title: string;
  /** The section has a wireframe, diagram or image. */
  hasVisual?: boolean;
}

/** The headings on screen, and the heading of the section at the top of the screen. */
export interface OutlinePlace {
  currentId: string;
  /** Block IDs of the headings that are on screen now. */
  visibleIds: ReadonlySet<string>;
}

/** Marks the heading above each visual. A visual below a heading that is too deep marks the last heading in the outline before it. */
export function markVisuals(headings: readonly (OutlineHeading & { line: number })[], visualLines: readonly number[]): OutlineHeading[] {
  const list = headings.filter((h) => h.depth <= OUTLINE_MAX_DEPTH);
  const marked = new Set(visualLines.map((line) => list.filter((h) => h.line <= line).at(-1)?.id));
  return list.map(({ id, depth, title }) => ({ id, depth, title, hasVisual: marked.has(id) }));
}

/** The headings that get a dot in a rail of this height, and the room for each dot. */
export function planDots(headings: readonly OutlineHeading[], height: number): { shown: readonly OutlineHeading[]; pitch: number } {
  const fits = (list: readonly OutlineHeading[]) => list.length * DOT_PITCH_MIN <= height;
  const main = headings.filter((h) => h.depth <= FEW_DOTS_DEPTH);
  const shown = fits(headings) || main.length === 0 ? headings : main;
  return { shown, pitch: Math.min(DOT_PITCH, height / Math.max(1, shown.length)) };
}

/** The dot for a heading: its own, or the one of the last shown heading before it. */
export function dotFor(headings: readonly OutlineHeading[], shown: readonly OutlineHeading[], id: string): string {
  const ids = new Set(shown.map((h) => h.id));
  for (let i = headings.findIndex((h) => h.id === id); i >= 0; i--) if (ids.has(headings[i].id)) return headings[i].id;
  return '';
}

export interface OutlineDots {
  setHeadings(headings: readonly OutlineHeading[]): void;
  setPlace(place: OutlinePlace): void;
  /** Where the rail goes, in px of the window. "right" is the right edge of the page area, scrollbar included. */
  layout(box: { top: number; right: number; height: number }): void;
  /** False hides it, for example in the source view. */
  setEnabled(on: boolean): void;
  /** Removes the page listener, for outline dots that go away with their host. */
  destroy(): void;
}

/** The page and the preview sheet each have outline dots, so each list needs its own ID. */
let panelCount = 0;

export function createOutlineDots(el: HTMLElement, onOpen: (id: string) => void): OutlineDots {
  el.classList.add('sb-dots');
  el.setAttribute('aria-label', 'Outline');
  const panelId = `sb-dots-panel-${++panelCount}`;
  el.innerHTML =
    `<button type="button" class="sb-dots-rail" aria-expanded="false" aria-controls="${panelId}" aria-label="Outline"></button>` +
    `<div class="sb-dots-panel" id="${panelId}"></div>`;
  const railEl = el.querySelector('.sb-dots-rail') as HTMLButtonElement;
  const panelEl = el.querySelector('.sb-dots-panel') as HTMLElement;

  let headings: readonly OutlineHeading[] = [];
  let shown: readonly OutlineHeading[] = [];
  let place: OutlinePlace = { currentId: '', visibleIds: new Set() };
  let height = 0;
  let enabled = false;
  let open = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  function setOpen(on: boolean) {
    cancelTimer();
    if (open === on) return;
    open = on;
    el.classList.toggle('is-open', on);
    railEl.setAttribute('aria-expanded', String(on));
    if (on) panelEl.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' });
  }

  const setOpenSoon = (on: boolean) => {
    cancelTimer();
    timer = setTimeout(() => setOpen(on), on ? OPEN_DELAY_MS : CLOSE_DELAY_MS);
  };

  function drawDots() {
    const plan = planDots(headings, height);
    shown = plan.shown;
    railEl.style.setProperty('--sb-dot-pitch', `${plan.pitch}px`);
    railEl.innerHTML = shown.map((h) => `<i data-dot="${escapeHtml(h.id)}" data-depth="${h.depth}"></i>`).join('');
    markPlace();
  }

  function markPlace() {
    const current = dotFor(headings, shown, place.currentId);
    for (const dot of railEl.querySelectorAll<HTMLElement>('[data-dot]')) {
      dot.classList.toggle('is-current', dot.dataset.dot === current);
      dot.classList.toggle('is-visible', place.visibleIds.has(dot.dataset.dot!));
    }
    for (const item of panelEl.querySelectorAll<HTMLElement>('[data-heading]')) {
      const isCurrent = item.dataset.heading === place.currentId;
      item.classList.toggle('is-current', isCurrent);
      item.classList.toggle('is-visible', place.visibleIds.has(item.dataset.heading!));
      if (isCurrent) item.setAttribute('aria-current', 'location');
      else item.removeAttribute('aria-current');
    }
  }

  function syncShown() {
    // One heading is only the title, so there is nothing to choose.
    el.hidden = !enabled || headings.length < 2;
    if (el.hidden) setOpen(false);
  }

  el.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') setOpenSoon(true);
  });
  el.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') setOpenSoon(false);
  });
  // A mouse already opened the list by hover, so its click only keeps it open.
  let pressedWith = '';
  railEl.addEventListener('pointerdown', (event) => { pressedWith = event.pointerType; });
  railEl.addEventListener('click', () => {
    setOpen(pressedWith === 'mouse' ? true : !open);
    // The list covers the button, so a key press moves the focus to the list, where the user can see it.
    if (open && !pressedWith) (panelEl.querySelector<HTMLElement>('.is-current') ?? panelEl.querySelector<HTMLElement>('[data-heading]'))?.focus();
    pressedWith = '';
  });
  panelEl.addEventListener('click', (event) => {
    const id = (event.target as HTMLElement).closest<HTMLElement>('[data-heading]')?.dataset.heading;
    if (!id) return;
    onOpen(id);
    // With a mouse the list stays until the pointer leaves, so the user can try several places.
    if (!el.matches(':hover') || event.detail === 0) {
      railEl.focus({ preventScroll: true });
      setOpen(false);
    }
  });
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      railEl.focus({ preventScroll: true });
      setOpen(false);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(true);
    const items = [...panelEl.querySelectorAll<HTMLElement>('[data-heading]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const from = at >= 0 ? at + (event.key === 'ArrowDown' ? 1 : -1) : items.findIndex((item) => item.classList.contains('is-current'));
    items[Math.max(0, Math.min(items.length - 1, from))]?.focus();
  });
  el.addEventListener('focusout', (event) => {
    if (!el.contains(event.relatedTarget as Node | null) && !el.matches(':hover')) setOpen(false);
  });
  // A tap next to the list closes it.
  const onPagePointerDown = (event: Event) => {
    if (open && !el.contains(event.target as Node)) setOpen(false);
  };
  document.addEventListener('pointerdown', onPagePointerDown);

  syncShown();
  return {
    setHeadings(next) {
      const list = next.filter((h) => h.depth <= OUTLINE_MAX_DEPTH);
      if (JSON.stringify(list) === JSON.stringify(headings)) return;
      headings = list;
      const top = Math.min(...headings.map((h) => h.depth));
      panelEl.innerHTML = `<ul>${headings
        .map((h) => `<li><button type="button" class="sb-dots-item" data-heading="${escapeHtml(h.id)}" data-depth="${h.depth}" style="--sb-level:${h.depth - top}" title="${escapeHtml(h.title)}"><span>${escapeHtml(h.title)}</span>${h.hasVisual ? VISUAL_ICON : ''}</button></li>`)
        .join('')}</ul>`;
      syncShown();
      drawDots();
    },
    setPlace(next) {
      const same = next.currentId === place.currentId && next.visibleIds.size === place.visibleIds.size &&
        [...next.visibleIds].every((id) => place.visibleIds.has(id));
      if (same) return;
      place = next;
      markPlace();
    },
    layout(box) {
      el.style.setProperty('--sb-dots-top', `${box.top}px`);
      el.style.setProperty('--sb-dots-right', `${box.right}px`);
      el.style.setProperty('--sb-dots-height', `${box.height}px`);
      if (Math.abs(box.height - height) < 1) return;
      height = box.height;
      drawDots();
    },
    setEnabled(on) {
      if (enabled === on) return;
      enabled = on;
      syncShown();
    },
    destroy() {
      cancelTimer();
      document.removeEventListener('pointerdown', onPagePointerDown);
    },
  };
}
