import { jumpBehavior } from '../ui/motion.ts';

export type OverviewKind = 'add' | 'del' | 'mod';
export interface OverviewMark { top: number; height: number; kind: OverviewKind; label: string }
export interface OverviewTick { top: number; height: number; kind: OverviewKind; label: string; index: number }

const MIN_TICK = 3;
const MERGE_GAP = 2;
const KIND_ORDER: Record<OverviewKind, number> = { mod: 0, add: 1, del: 2 };

/**
 * Map content-space marks onto a track. Scale is trackHeight / max(scrollHeight, trackHeight):
 * content shorter than the track keeps a 1:1 scale (ticks sit where the content is, never stretched).
 * Output is sorted by top, with 'mod' before add/del so it draws underneath.
 */
export function computeOverviewTicks(marks: OverviewMark[], scrollHeight: number, trackHeight: number): OverviewTick[] {
  if (!marks.length || !(trackHeight > 0) || !(scrollHeight > 0)) return [];
  const scale = trackHeight / Math.max(scrollHeight, trackHeight);
  const scaled = marks
    .map((m, index) => ({
      top: Math.max(0, m.top * scale),
      height: Math.max(MIN_TICK, m.height * scale),
      kind: m.kind,
      label: m.label,
      index,
    }))
    .sort((a, b) => a.top - b.top || a.index - b.index);

  const out: OverviewTick[] = [];
  const last = new Map<OverviewKind, OverviewTick>();
  for (const t of scaled) {
    const prev = last.get(t.kind);
    if (prev && t.top <= prev.top + prev.height + MERGE_GAP) {
      prev.height = Math.max(prev.height, t.top + t.height - prev.top);
      continue;
    }
    const tick = { ...t };
    last.set(t.kind, tick);
    out.push(tick);
  }
  for (const t of out) {
    if (t.top + t.height > trackHeight) t.top = Math.max(0, trackHeight - t.height);
  }
  return out.sort((a, b) => a.top - b.top || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

export interface OverviewStripLayout { top: number; height: number; left: number }

/**
 * Compute fixed strip coordinates from the scroller's viewport box.
 * Returns null when the viewport is hidden/collapsed (`height <= 0` or `right <= 0`).
 * Leaves a small clearance next to overlay scrollbars (where `rawScrollbarWidth === 0` while overflowing).
 */
export function computeOverviewStripLayout(opts: {
  top: number;
  height: number;
  right: number;
  scrollHeight: number;
  rawScrollbarWidth: number;
}): OverviewStripLayout | null {
  const { top, height, right, scrollHeight, rawScrollbarWidth } = opts;
  if (!(height > 0) || !(right > 0)) return null;
  const safeScrollbar = rawScrollbarWidth > 0 ? rawScrollbarWidth : scrollHeight > height ? 4 : 0;
  return {
    top,
    height,
    left: Math.max(0, right - safeScrollbar - 8),
  };
}

export interface DiffOverviewController { refresh(): void; destroy(): void }

const KIND_LABEL: Record<OverviewKind, string> = { add: 'Added', del: 'Removed', mod: 'Edited' };
const LINE_SEL = '.sb-diff-line.is-changed';
const ROW_SEL = 'tr.sb-diff-row-added, tr.sb-diff-row-removed, tr.sb-diff-row-modified';

function lineKind(el: Element): OverviewKind {
  if (el.classList.contains('is-add')) return 'add';
  if (el.classList.contains('is-del')) return 'del';
  return 'mod';
}
function rowKind(el: Element): OverviewKind {
  if (el.classList.contains('sb-diff-row-added')) return 'add';
  if (el.classList.contains('sb-diff-row-removed')) return 'del';
  return 'mod';
}
function blockKind(el: Element): OverviewKind {
  if (el.classList.contains('sb-diff-removed') || el.querySelector('.sb-diff-removed')) return 'del';
  if (el.querySelector('.sb-diff-added')) return 'add';
  return 'mod';
}
function makeLabel(kind: OverviewKind, el: Element): string {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const short = text.length > 60 ? `${text.slice(0, 60)}…` : text;
  return short ? `${KIND_LABEL[kind]}: ${short}` : KIND_LABEL[kind];
}

export function createDiffOverview(opts: {
  scrollEl: HTMLElement;
  contentEl: HTMLElement;
  onJump?: (el: HTMLElement) => void;
}): DiffOverviewController {
  const { scrollEl, contentEl, onJump } = opts;
  const doc = scrollEl.ownerDocument;
  const win = doc.defaultView ?? window;
  const strip = doc.createElement('nav');
  strip.className = 'sb-diff-overview';
  strip.setAttribute('aria-label', 'Changes in this file');
  strip.hidden = true;
  // Window-level scrolling: the page scrolls, so geometry comes from the viewport.
  const isWindow = scrollEl === doc.scrollingElement || scrollEl === doc.documentElement || scrollEl === doc.body;
  const mount = isWindow
    ? (contentEl.closest('.sb-root') ?? contentEl.parentElement ?? doc.body)
    : (scrollEl.parentElement ?? doc.body);
  mount.appendChild(strip);

  let elements: Element[] = [];
  let raf = 0;
  let destroyed = false;

  function collect(): { marks: OverviewMark[]; els: Element[] } {
    // content-space top = rect.top - base; window: rect.top + scrollY, element: rect.top - scrollerTop + scrollTop
    const base = isWindow ? -win.scrollY : scrollEl.getBoundingClientRect().top - scrollEl.scrollTop;
    const marks: OverviewMark[] = [];
    const els: Element[] = [];
    const coveredBlocks = new Set<Element>();
    const isCollapsedOrZero = (el: Element, r: DOMRect) =>
      Boolean(el.closest('.sb-section-hidden')) || (r.height <= 0 && r.width <= 0);
    const add = (el: Element, kind: OverviewKind, r: DOMRect) => {
      marks.push({ top: r.top - base, height: r.height, kind, label: makeLabel(kind, el) });
      els.push(el);
    };
    contentEl.querySelectorAll(LINE_SEL).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (isCollapsedOrZero(el, r)) return;
      add(el, lineKind(el), r);
      const blk = el.closest('.sb-block.sb-diff-block');
      if (blk) coveredBlocks.add(blk);
    });
    contentEl.querySelectorAll(ROW_SEL).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (isCollapsedOrZero(el, r)) return;
      add(el, rowKind(el), r);
      const blk = el.closest('.sb-block.sb-diff-block');
      if (blk) coveredBlocks.add(blk);
    });
    contentEl.querySelectorAll('.sb-block.sb-diff-block').forEach((el) => {
      if (el.parentElement?.closest('.sb-diff-block')) return;
      if (coveredBlocks.has(el)) return;
      const r = el.getBoundingClientRect();
      if (isCollapsedOrZero(el, r)) return;
      add(el, blockKind(el), r);
    });
    return { marks, els };
  }

  function refresh(): void {
    if (destroyed) return;
    const top = isWindow ? 0 : scrollEl.getBoundingClientRect().top;
    const height = isWindow ? win.innerHeight : scrollEl.getBoundingClientRect().height;
    const right = isWindow ? win.innerWidth : scrollEl.getBoundingClientRect().right;
    const scrollHeight = isWindow ? doc.documentElement.scrollHeight : scrollEl.scrollHeight;
    const rawScrollbarWidth = isWindow
      ? win.innerWidth - doc.documentElement.clientWidth
      : scrollEl.offsetWidth - scrollEl.clientWidth;
    const layout = computeOverviewStripLayout({ top, height, right, scrollHeight, rawScrollbarWidth });
    if (!layout) {
      elements = [];
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    const { marks, els } = collect();
    elements = els;
    if (!marks.length) {
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    strip.style.top = `${layout.top}px`;
    strip.style.height = `${layout.height}px`;
    strip.style.left = `${layout.left}px`;
    strip.hidden = false;
    const ticks = computeOverviewTicks(marks, scrollHeight, layout.height);
    strip.replaceChildren(
      ...ticks.map((t) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = `sb-diff-overview-tick is-${t.kind}`;
        b.style.top = `${t.top}px`;
        b.style.height = `${t.height}px`;
        b.title = t.label;
        b.setAttribute('aria-label', t.label);
        b.dataset.index = String(t.index);
        return b;
      }),
    );
  }

  function schedule(): void {
    if (destroyed || raf) return;
    raf = win.requestAnimationFrame(() => {
      raf = 0;
      refresh();
    });
  }

  function onClick(e: Event): void {
    const btn = (e.target as Element).closest<HTMLElement>('.sb-diff-overview-tick');
    const el = btn ? elements[Number(btn.dataset.index)] : undefined;
    if (!el) return;
    if (onJump) {
      onJump(el as HTMLElement);
    } else {
      el.scrollIntoView({ block: 'center', behavior: jumpBehavior(el) });
    }
  }

  strip.addEventListener('click', onClick);
  win.addEventListener('resize', schedule);
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
  ro?.observe(isWindow ? doc.documentElement : scrollEl);
  ro?.observe(contentEl);
  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      if (raf) win.cancelAnimationFrame(raf);
      ro?.disconnect();
      win.removeEventListener('resize', schedule);
      strip.removeEventListener('click', onClick);
      strip.remove();
    },
  };
}
