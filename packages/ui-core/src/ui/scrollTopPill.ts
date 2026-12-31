import { isSpecialView } from '../accessHistory.ts';
import type { AppSession } from './appSession.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import { iconSvg } from './icons.ts';
import { isMotionEnabled } from './motion.ts';

export interface ScrollTopVisibilityInput {
  activePath: string;
  isDocumentView: boolean;
  isReviewMode: boolean;
  scrollTop: number;
  viewportHeight: number;
}

/** True only when a Markdown document view is scrolled strictly past one full viewport height. */
export function shouldShowScrollTopButton(input: ScrollTopVisibilityInput): boolean {
  return (
    Boolean(input.activePath) &&
    !isSpecialView(input.activePath) &&
    isMarkdownFile(input.activePath) &&
    input.isDocumentView &&
    !input.isReviewMode &&
    input.viewportHeight > 0 &&
    input.scrollTop > input.viewportHeight
  );
}

export interface ScrollTopPillDeps {
  hostEl: HTMLElement;
  scrollerEl: HTMLElement | null;
  isDocumentView: () => boolean;
  isReviewMode: () => boolean;
  focusTarget?: HTMLElement;
}

export interface ScrollTopPillController {
  element: HTMLElement;
  syncVisibility(): void;
  destroy(): void;
}

/** Floating bottom-right "Scroll to top" button for long Markdown documents. */
export function createScrollTopPill(
  session: AppSession,
  deps: ScrollTopPillDeps
): ScrollTopPillController {
  const { hostEl, scrollerEl, isDocumentView, isReviewMode, focusTarget } = deps;
  const doc = hostEl.ownerDocument ?? document;
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  const pillEl = doc.createElement('div');
  pillEl.className = 'sb-scroll-top-pill';
  pillEl.hidden = true;
  pillEl.style.display = 'none';

  const actionBtn = doc.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'sb-scroll-top-action';
  actionBtn.setAttribute('aria-label', 'Scroll to top');
  actionBtn.title = 'Scroll to top';
  actionBtn.innerHTML = iconSvg('arrow-up', 14);

  pillEl.append(actionBtn);
  hostEl.appendChild(pillEl);

  const raf =
    typeof win?.requestAnimationFrame === 'function'
      ? (cb: FrameRequestCallback) => win.requestAnimationFrame(cb)
      : typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : null;
  const cancelRaf =
    typeof win?.cancelAnimationFrame === 'function'
      ? (id: number) => win.cancelAnimationFrame(id)
      : typeof cancelAnimationFrame === 'function'
        ? cancelAnimationFrame
        : null;
  let rafId: number | null = null;

  function readScrollMetrics(): { scrollTop: number; viewportHeight: number } {
    if (scrollerEl) {
      return {
        scrollTop: scrollerEl.scrollTop || 0,
        viewportHeight: scrollerEl.clientHeight || 0,
      };
    }
    return {
      scrollTop: win?.scrollY || doc.documentElement?.scrollTop || 0,
      viewportHeight: win?.innerHeight || doc.documentElement?.clientHeight || 0,
    };
  }

  function restoreFocusBeforeHide(): void {
    if (doc.activeElement !== actionBtn || !focusTarget) return;
    if (focusTarget.getAttribute('tabindex') === null) {
      focusTarget.setAttribute('tabindex', '-1');
      focusTarget.addEventListener(
        'blur',
        () => {
          if (focusTarget.getAttribute('tabindex') === '-1') {
            focusTarget.removeAttribute('tabindex');
          }
        },
        { once: true }
      );
    }
    focusTarget.focus?.({ preventScroll: true });
  }

  function syncVisibility(): void {
    if (rafId !== null) {
      cancelRaf?.(rafId);
      rafId = null;
    }
    const { scrollTop, viewportHeight } = readScrollMetrics();
    const show = shouldShowScrollTopButton({
      activePath: session.activePath,
      isDocumentView: isDocumentView(),
      isReviewMode: isReviewMode(),
      scrollTop,
      viewportHeight,
    });
    if (!show) {
      restoreFocusBeforeHide();
    }
    pillEl.hidden = !show;
    pillEl.style.display = show ? '' : 'none';
  }

  function scheduleSync(): void {
    if (!raf) {
      syncVisibility();
      return;
    }
    if (rafId !== null) return;
    rafId = raf(() => {
      rafId = null;
      syncVisibility();
    });
  }

  const onActionClick = () => {
    const behavior: ScrollBehavior = isMotionEnabled() ? 'smooth' : 'instant';
    if (scrollerEl) {
      if (typeof scrollerEl.scrollTo === 'function') {
        scrollerEl.scrollTo({ top: 0, behavior });
      } else {
        scrollerEl.scrollTop = 0;
      }
      return;
    }
    if (win && typeof win.scrollTo === 'function') {
      win.scrollTo({ top: 0, behavior });
      return;
    }
    if (doc.documentElement) {
      doc.documentElement.scrollTop = 0;
    }
  };

  const scrollTarget = scrollerEl ?? win;
  scrollTarget?.addEventListener('scroll', scheduleSync, { passive: true });
  win?.addEventListener('resize', scheduleSync, { passive: true });
  actionBtn.addEventListener('click', onActionClick);

  return {
    element: pillEl,
    syncVisibility,
    destroy() {
      if (rafId !== null) {
        cancelRaf?.(rafId);
        rafId = null;
      }
      scrollTarget?.removeEventListener('scroll', scheduleSync);
      win?.removeEventListener('resize', scheduleSync);
      actionBtn.removeEventListener('click', onActionClick);
      pillEl.remove();
    },
  };
}
