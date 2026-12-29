import type { SpecPageSpot, SpecPageView } from '../../../shared/src/specs.ts';
import { isSpecialView } from '../accessHistory.ts';
import type { StorageAdapter } from '../adapter.ts';

export interface DeferredTabSwapTarget {
  path: string;
  headingSlug?: string | null;
  line?: number;
  boardScope?: string;
  view?: SpecPageView;
  from?: SpecPageSpot;
}

export interface DeferredTabSwapController {
  set(target: DeferredTabSwapTarget | null): void;
  updateHeading(path: string, headingSlug: string): void;
  flush(): void;
}

/**
 * Defers custom-editor tab replacement while the folder dropdown is open so
 * previewing files does not reload the webview and close the dropdown.
 */
export function createDeferredTabSwap(
  adapter: Pick<StorageAdapter, 'openFile'>,
  getActivePath: () => string
): DeferredTabSwapController {
  let pending: DeferredTabSwapTarget | null = null;

  return {
    set(target) {
      pending = target;
    },
    updateHeading(path, headingSlug) {
      if (pending && pending.path === path) {
        pending.headingSlug = headingSlug;
      }
    },
    flush() {
      const target = pending;
      if (!target) return;
      pending = null;
      const activePath = getActivePath();
      if (!activePath || activePath !== target.path || isSpecialView(activePath)) return;
      void adapter
        .openFile(target.path, {
          headingSlug: target.headingSlug,
          line: target.line,
          boardScope: target.boardScope,
          view: target.view,
          from: target.from,
        })
        .catch(() => {});
    },
  };
}
