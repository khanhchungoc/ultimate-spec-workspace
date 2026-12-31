/**
 * Reading aids of the link preview sheet: find in the shown content and the outline dots.
 * Both reuse the parts of the main page. They are made on first use.
 */
import { createFindBar, type FindController } from './findReplace.ts';
import { highlightElement, jumpBehavior } from './motion.ts';
import { createOutlineDots, type OutlineDots } from './outlineDots.ts';

/** How far below the top of the sheet body a heading still starts the current section. */
const CURRENT_SECTION_OFFSET_PX = 24;

export interface SheetTools {
  openFind(): void;
  /** A text or code file has its own search; it replaces the find bar until the next `reset`. */
  setSearch(open: () => void): void;
  /** Before other content lands in the sheet. */
  reset(): void;
  /** After rendered Markdown landed in the sheet. */
  showOutline(): void;
  destroy(): void;
}

export function createSheetTools(modal: HTMLElement): SheetTools {
  const doc = modal.ownerDocument;
  const body = modal.querySelector('.sb-link-modal-body') as HTMLElement;
  let find: FindController | null = null;
  let search: (() => void) | null = null;
  let dots: OutlineDots | null = null;
  let headings: HTMLElement[] = [];
  let resizeObserver: ResizeObserver | null = null;

  function markPlace(): void {
    if (!dots || headings.length < 2) return;
    const box = body.getBoundingClientRect();
    let currentId = '0';
    const visibleIds = new Set<string>();
    headings.forEach((heading, i) => {
      if (heading.checkVisibility?.() === false) return;
      const rect = heading.getBoundingClientRect();
      if (rect.top <= box.top + CURRENT_SECTION_OFFSET_PX) currentId = String(i);
      if (rect.bottom > box.top && rect.top < box.bottom) visibleIds.add(String(i));
    });
    dots.layout({ top: body.offsetTop, right: modal.clientWidth, height: body.clientHeight });
    dots.setPlace({ currentId, visibleIds });
  }

  /** Scrolls only the sheet body: `scrollIntoView` would also move the sheet itself. */
  function jump(id: string): void {
    const heading = headings[Number(id)];
    if (!heading) return;
    for (let d = heading.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    const top = body.scrollTop + heading.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTo({ top: Math.max(0, top - 8), behavior: jumpBehavior(heading) });
    highlightElement(heading);
  }

  function makeDots(): OutlineDots {
    const nav = doc.createElement('nav');
    nav.hidden = true;
    modal.appendChild(nav);
    body.addEventListener('scroll', markPlace, { passive: true });
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(markPlace);
      resizeObserver.observe(body);
    }
    return createOutlineDots(nav, jump);
  }

  function setHeadings(next: HTMLElement[]): void {
    headings = next;
    const shown = next.length > 1;
    if (shown) dots ??= makeDots();
    if (!dots) return;
    dots.setHeadings(next.map((h, i) => ({ id: String(i), depth: Number(h.tagName[1]), title: h.textContent?.trim() ?? '' })));
    dots.setEnabled(shown);
    modal.classList.toggle('has-dots', shown);
    markPlace();
  }

  return {
    openFind() {
      if (search) {
        search();
        return;
      }
      if (!find) {
        find = createFindBar(doc, {
          docEl: body,
          highlight: 'sb-find-sheet',
          readOnly: true,
          rawTextarea: () => null,
          canReplace: () => false,
          prepareReplace: () => '',
          applySource: () => {},
        });
        body.before(find.el);
      }
      find.open(false);
    },
    setSearch(open) {
      search = open;
    },
    reset() {
      find?.close();
      search = null;
      setHeadings([]);
    },
    showOutline() {
      setHeadings(Array.from(body.querySelectorAll?.<HTMLElement>('.spec-h1, .spec-h2, .spec-h3, .spec-h4') ?? []));
    },
    destroy() {
      find?.close();
      resizeObserver?.disconnect();
      dots?.destroy();
    },
  };
}
