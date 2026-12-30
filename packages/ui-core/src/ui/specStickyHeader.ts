/**
 * The two frozen lines of a spec page: the path with the title, and the tabs. CSS does the freezing (`board-page.css`).
 * This module makes line 1, publishes the height of the lines for everything that stops below them, and shortens a
 * frozen line 1 to one row. Every title and path is untrusted text.
 */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SpecItem } from '../specBoard.ts';
import { ALL_SPECS, ancestorsOf, specCrumbLabel, type SpecModel, type SpecNode } from '../specView.ts';
import { hidden } from './boardCardParts.ts';
import { iconSvg } from './icons.ts';
import { jumpBehavior } from './motion.ts';
import { renderSpecBreadcrumbHtml } from './specFileHeader.ts';

/** Shows on hover and on keyboard focus. The path starts at the workspace folder; an item without a file has the path of its folder. */
export function copyHtml(item: SpecItem | null): string {
  if (!item) return '';
  const path = escapeHtml(item.path ?? item.key);
  return `<button type="button" class="sb-bp-copy sb-icon-btn is-lg" data-bp-copy="${path}" title="Copy path: ${path}" aria-label="Copy path of ${escapeHtml(item.title)}">${iconSvg('copy', 14)}</button>`;
}

/** Line 1: the parents by ID, then the item itself, which is the page title. `change` is its change mark. */
export function specTrailHtml(model: SpecModel, node: SpecNode, change: string): string {
  const { item } = node;
  const parents = node.key === ALL_SPECS ? [] : [model.all, ...ancestorsOf(model, node.key)];
  const path = renderSpecBreadcrumbHtml(
    parents.map((n) => ({ scope: n.key, crumb: specCrumbLabel(n), title: n.title, current: false })),
    { scopeAttr: 'data-bp-scope', navClass: 'sb-bp-path', itemClass: 'sb-bp-crumb', iconSize: 14, trailingSep: true }
  );
  const icon = item ? `<span class="sb-bp-level" data-spec-tone="${item.level}">${iconSvg(`spec-${item.level}`, 18)}${hidden(item.level)}</span>` : '';
  const id = item?.id.trim() ? `<span class="sb-bp-h1-id">${escapeHtml(item.id.trim())}</span>` : '';
  const title = `<button type="button" class="sb-bp-title" data-bp-top title="${escapeHtml(node.title)}">${escapeHtml(node.title)}</button>`;
  return `<div class="sb-bp-trail">${path}<h1 class="sb-bp-h1">${icon}${id}${title}${copyHtml(item)}${change}</h1></div>`;
}

/** Reads and sets where the page is scrolled to. `containerOf` gives null if the window scrolls. */
export function createPageScroller(containerOf: () => HTMLElement | null): { scrollTop: number } {
  return {
    get scrollTop() {
      return containerOf()?.scrollTop ?? window.scrollY;
    },
    set scrollTop(top) {
      const container = containerOf();
      if (container) container.scrollTop = top;
      else window.scrollTo(0, top);
    },
  };
}

/** A click on the page title. */
export function scrollToPageTop(inside: Element): void {
  const top = inside.closest('#sb-doc') ?? inside;
  top.scrollIntoView({ behavior: jumpBehavior(top), block: 'start' });
}

/** Line 1 of a board or spec page, or of a file that only holds specs. */
const LINE_1 = '.sb-bp-trail, .sb-doc-top-accordions > .sb-spec-hdr';

/**
 * Keeps `--sb-frozen-height` (notice and both lines) and `--sb-frozen-notice` up to date on the page root.
 * `height()` is 0 on a page without frozen lines.
 */
export function watchSpecStickyHeader(docEl: HTMLElement, noticeEl: HTMLElement): { height(): number } {
  const doc = docEl.ownerDocument;
  const view = doc?.defaultView;
  if (!view?.ResizeObserver || !view.MutationObserver) return { height: () => 0 };
  let height = 0;
  let notice = 0;
  let frame = 0;

  /** A frozen line 1 is one row. A margin keeps its room, so the page below does not jump. */
  const freeze = (line: HTMLElement, again: boolean): void => {
    const stuck = line.getBoundingClientRect().top <= parseFloat(view.getComputedStyle(line).top) + 0.5;
    if (!again && stuck === line.classList.contains('is-stuck')) return;
    line.classList.remove('is-stuck');
    line.style.marginBottom = '';
    if (!stuck) return;
    // Nothing reads the layout between these two lines: the scroll anchoring of the browser would move the page.
    const room = line.offsetHeight - parseFloat(view.getComputedStyle(line).minHeight);
    line.classList.add('is-stuck');
    line.style.marginBottom = `${Math.max(0, room)}px`;
  };

  const sync = (again = false): void => {
    const found = docEl.querySelector<HTMLElement>(LINE_1);
    const line = found && found.getClientRects().length > 0 ? found : null;
    const nextNotice = line ? noticeEl.offsetHeight : 0;
    const next = line
      ? nextNotice + parseFloat(view.getComputedStyle(line).minHeight) + (docEl.querySelector<HTMLElement>('.sb-bp-tabrow')?.offsetHeight ?? 0)
      : 0;
    if (next !== height || nextNotice !== notice) {
      height = next;
      notice = nextNotice;
      doc.documentElement.style.setProperty('--sb-frozen-height', `${height}px`);
      doc.documentElement.style.setProperty('--sb-frozen-notice', `${notice}px`);
    }
    if (line) freeze(line, again);
  };

  doc.addEventListener('scroll', () => {
    frame ||= view.requestAnimationFrame(() => {
      frame = 0;
      sync();
    });
  }, { capture: true, passive: true });
  // A new width can change the rows of the title. At once, so a page that is drawn again does not flash.
  const sizes = new view.ResizeObserver(() => sync(true));
  sizes.observe(docEl);
  sizes.observe(noticeEl);
  new view.MutationObserver(() => sync()).observe(docEl, { childList: true, subtree: true });

  return {
    height() {
      sync();
      return height;
    },
  };
}
