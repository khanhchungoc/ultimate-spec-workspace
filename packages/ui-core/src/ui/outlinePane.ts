import { escapeHtml } from '../markdown/escapeHtml.ts';
import { extractAtxHeadings } from '../markdown/headings.ts';
import { slugifyHeading } from '../markdown/linkSlicer.ts';
import { iconSvg } from './icons.ts';

/**
 * Outline section at the top of the right panel's File info tab: the headings (H1-H3) of the open file.
 */

export interface OutlineHeading {
  depth: number;
  text: string;
  slug: string;
}

export interface OutlineState {
  open: boolean;
  /** Largest section height in px; unset until the user drags the bar (then a quarter of the viewport). */
  height?: number;
}

export interface OutlineHost {
  /** Scroll the open file to this heading. */
  open(slug: string): void;
  /** Open/closed or height changed: persist it. */
  save(state: OutlineState): void;
}

export const OUTLINE_MIN_HEIGHT = 60;
/** The file details below keep at least this much room. Keep in step with `.sb-fb-outline` in the CSS. */
export const OUTLINE_BELOW_MIN = 140;
export const OUTLINE_INDENT = 12;
const OUTLINE_KEY_STEP = 16;

export function extractHeadingsUpToH3(md: string): OutlineHeading[] {
  return extractAtxHeadings(md, 3).map(({ depth, text }) => ({
    depth,
    text,
    slug: slugifyHeading(text),
  }));
}

/** Keeps the section at least 60px tall while the content below keeps at least 140px of `available`. */
export function clampOutlineHeight(height: number, available: number): number {
  const max = available > 0 ? Math.max(OUTLINE_MIN_HEIGHT, available - OUTLINE_BELOW_MIN) : Infinity;
  return Math.round(Math.min(max, Math.max(OUTLINE_MIN_HEIGHT, height)));
}

/** Headings always start at the section's left edge, 12px per level. */
export function outlineListHtml(headings: readonly OutlineHeading[], activeSlug = ''): string {
  const rows = headings.map((h) => {
    const active = h.slug === activeSlug;
    return `<li><button type="button" class="sb-fb-outline-item${active ? ' is-active' : ''}" data-outline-slug="${escapeHtml(h.slug)}"${active ? ' aria-current="location"' : ''} data-depth="${Math.max(1, h.depth)}" style="padding-left:${8 + (Math.max(1, h.depth) - 1) * OUTLINE_INDENT}px">${escapeHtml(h.text)}</button></li>`;
  });
  return `<ul class="sb-fb-outline-list">${rows.join('')}</ul>`;
}

export interface OutlinePaneController {
  readonly el: HTMLElement;
  /** The open file's name and headings. Without headings the section is hidden. */
  setFile(name: string, headings: readonly OutlineHeading[], fileKey?: string): void;
  /** Highlight the heading in view ('' for none). */
  setActive(slug: string): void;
  setState(state: Partial<OutlineState> | undefined): void;
}

export function createOutlinePane(doc: Document, host: OutlineHost): OutlinePaneController {
  const el = doc.createElement('section');
  el.className = 'sb-fb-outline';
  el.setAttribute('aria-label', 'Outline');
  el.hidden = true;
  el.innerHTML = `
    <button type="button" class="sb-fb-outline-head" aria-expanded="true">
      <span class="sb-fb-outline-chevron" aria-hidden="true">${iconSvg('chevron-down', 14)}</span>
      <span class="sb-fb-outline-title">Outline</span>
      <span class="sb-fb-outline-file"></span>
    </button>
    <div class="sb-fb-outline-body"></div>
    <div class="sb-fb-outline-bar" role="separator" aria-orientation="horizontal" aria-label="Resize outline" tabindex="0"></div>`;
  const barEl = el.querySelector('.sb-fb-outline-bar') as HTMLElement;
  const headEl = el.querySelector('.sb-fb-outline-head') as HTMLButtonElement;
  const chevronEl = el.querySelector('.sb-fb-outline-chevron') as HTMLElement;
  const fileEl = el.querySelector('.sb-fb-outline-file') as HTMLElement;
  const bodyEl = el.querySelector('.sb-fb-outline-body') as HTMLElement;

  let open = true;
  let preferredOpen = true;
  let currentFileKey: string | null = null;
  let manualOverrideForFile = false;
  let height: number | undefined;
  let headings: readonly OutlineHeading[] = [];
  let activeSlug = '';
  /** The list loses its scroll position when the panel around it is rebuilt. */
  let scrollTop = 0;

  const save = () =>
    host.save({
      open: currentFileKey !== null && headings.length <= 1 ? preferredOpen : open,
      height,
    });

  function applyHeight() {
    if (height === undefined) return;
    el.style.setProperty('--sb-outline-height', `${height}px`);
    barEl.setAttribute('aria-valuenow', String(height));
  }

  function applyOpen() {
    el.classList.toggle('is-collapsed', !open);
    headEl.setAttribute('aria-expanded', String(open));
    chevronEl.innerHTML = iconSvg(open ? 'chevron-down' : 'chevron-right', 14);
    bodyEl.hidden = !open;
    barEl.hidden = !open;
  }

  headEl.addEventListener('click', () => {
    open = !open;
    if (!open) {
      preferredOpen = false;
      manualOverrideForFile = false;
    } else if (currentFileKey !== null && headings.length <= 1) {
      manualOverrideForFile = true;
    } else {
      preferredOpen = true;
    }
    applyOpen();
    save();
  });

  bodyEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-outline-slug]') as HTMLElement | null;
    if (btn?.dataset.outlineSlug) host.open(btn.dataset.outlineSlug);
  });
  bodyEl.addEventListener('scroll', () => {
    scrollTop = bodyEl.scrollTop;
  });

  function setHeight(next: number) {
    height = clampOutlineHeight(next, el.parentElement?.clientHeight ?? 0);
    applyHeight();
  }

  barEl.addEventListener('pointerdown', (e) => {
    const ev = e as PointerEvent;
    if (ev.button !== 0) return;
    ev.preventDefault();
    const startY = ev.clientY;
    const startH = el.getBoundingClientRect().height;
    barEl.setPointerCapture?.(ev.pointerId);
    el.classList.add('is-resizing');
    const move = (m: Event) => setHeight(startH + ((m as PointerEvent).clientY - startY));
    const up = () => {
      barEl.removeEventListener('pointermove', move);
      barEl.removeEventListener('pointerup', up);
      barEl.removeEventListener('pointercancel', up);
      el.classList.remove('is-resizing');
      save();
    };
    barEl.addEventListener('pointermove', move);
    barEl.addEventListener('pointerup', up);
    barEl.addEventListener('pointercancel', up);
  });

  barEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setHeight(el.getBoundingClientRect().height + (e.key === 'ArrowDown' ? OUTLINE_KEY_STEP : -OUTLINE_KEY_STEP));
    save();
  });

  applyOpen();

  return {
    el,
    setFile(name, next, fileKey = name) {
      if (fileKey !== currentFileKey) {
        currentFileKey = fileKey;
        manualOverrideForFile = false;
        scrollTop = 0;
      }
      headings = next;
      el.hidden = next.length === 0;
      fileEl.textContent = name;
      fileEl.title = name;
      if (!manualOverrideForFile) {
        const nextOpen = next.length <= 1 ? false : preferredOpen;
        if (nextOpen !== open) {
          open = nextOpen;
          applyOpen();
        }
      }
      bodyEl.innerHTML = outlineListHtml(headings, activeSlug);
      bodyEl.scrollTop = scrollTop;
    },
    setActive(slug) {
      if (slug === activeSlug) return;
      activeSlug = slug;
      bodyEl.querySelectorAll('.sb-fb-outline-item').forEach((item) => {
        const on = (item as HTMLElement).dataset.outlineSlug === slug;
        item.classList.toggle('is-active', on);
        if (on) item.setAttribute('aria-current', 'location');
        else item.removeAttribute('aria-current');
      });
    },
    setState(state) {
      if (typeof state?.open === 'boolean') {
        preferredOpen = state.open;
        if (currentFileKey === null || headings.length > 1) {
          open = state.open;
        }
      }
      if (typeof state?.height === 'number' && Number.isFinite(state.height)) height = state.height;
      applyHeight();
      applyOpen();
    },
  };
}
