/** The pane under the toolbar that holds the folder columns when they are pinned. */
import type { UserSettings } from '../adapter.ts';
import type { AppSession } from './appSession.ts';
import { attachPaneResize, clampPaneHeight } from './paneResize.ts';

const DEFAULT_HEIGHT = 240;
/** The document keeps at least this much of the window. */
const DOCUMENT_MIN = 160;

export interface FolderPane {
  el: HTMLElement;
  button: HTMLButtonElement;
  pinned(): boolean;
  /** Saves the choice. The caller shows or hides the pane. */
  setPinned(pinned: boolean): void;
  show(shown: boolean): void;
  shown(): boolean;
  /** The toolbar and, when it is shown, the pane: what stays at the top of the window. */
  topRect(): { bottom: number; height: number };
  /** The settings were loaded or changed. */
  apply(): void;
}

/** The settings of the folder columns in `next`; one that it lacks stays as it is. */
export function folderColumnSettings(next: UserSettings, current: UserSettings) {
  return {
    folderPanePinned: next.folderPanePinned ?? current.folderPanePinned,
    folderPaneHeight: next.folderPaneHeight ?? current.folderPaneHeight,
    folderDropHeight: next.folderDropHeight ?? current.folderDropHeight,
  };
}

export function createFolderPane(
  session: AppSession,
  deps: {
    rootEl: HTMLElement;
    toolbarEl: HTMLElement;
    save(): void;
    /** The page under the pane moved. */
    moved(): void;
    /** Pinned or not: `toggle` for the button, `settings` when the saved value changed. */
    toggle(): void;
    settings(): void;
  }
): FolderPane {
  const { rootEl, toolbarEl } = deps;
  const doc = rootEl.ownerDocument;
  const win = doc.defaultView!;
  const el = doc.createElement('div');
  el.className = 'sb-folder-pane';
  el.hidden = true;
  el.innerHTML = `<div class="sb-folder-pane-resize" role="separator" aria-orientation="horizontal" aria-label="Height of the folder browser" tabindex="0" title="Drag to resize. Double-click to reset."></div>`;
  toolbarEl.after(el);
  const bar = el.firstElementChild as HTMLElement;
  const button = rootEl.querySelector<HTMLButtonElement>('#sb-folder-pane-btn')!;

  const available = (): number => win.innerHeight - toolbarEl.offsetHeight;
  const wanted = (): number => {
    const height = session.settings.folderPaneHeight;
    return typeof height === 'number' && Number.isFinite(height) ? height : DEFAULT_HEIGHT;
  };
  let height = DEFAULT_HEIGHT;

  function setHeight(next: number): void {
    height = next;
    rootEl.style.setProperty('--sb-folder-pane-height', `${next}px`);
    bar.setAttribute('aria-valuenow', String(next));
    deps.moved();
  }

  const fit = (): void => {
    const room = available();
    if (room > 0) setHeight(clampPaneHeight(wanted(), room, DOCUMENT_MIN));
  };

  function save(next: number): void {
    session.settings = { ...session.settings, folderPaneHeight: next };
    deps.save();
  }

  attachPaneResize(bar, el, {
    available,
    current: () => height,
    set: setHeight,
    done: () => save(height),
    listMin: () => DOCUMENT_MIN,
    bottomEdge: true,
  });
  bar.addEventListener('dblclick', () => {
    save(DEFAULT_HEIGHT);
    fit();
  });
  button.addEventListener('click', () => deps.toggle());
  win.addEventListener('resize', () => {
    if (!el.hidden) fit();
  });

  return {
    el,
    button,
    // A hidden button turns pinning off, so no one is left with a pane they cannot close.
    pinned: () => !button.hidden && session.settings.folderPanePinned === true,
    setPinned(pinned) {
      session.settings = { ...session.settings, folderPanePinned: pinned };
      button.setAttribute('aria-pressed', String(pinned));
      deps.save();
    },
    show(shown) {
      if (el.hidden === !shown) return;
      el.hidden = !shown;
      rootEl.classList.toggle('sb-folder-pane-open', shown);
      if (shown) fit();
      deps.moved();
    },
    shown: () => !el.hidden,
    topRect() {
      const top = toolbarEl.getBoundingClientRect();
      if (el.hidden) return { bottom: top.bottom, height: top.height };
      return { bottom: el.getBoundingClientRect().bottom, height: top.height + el.offsetHeight };
    },
    apply() {
      button.setAttribute('aria-pressed', String(session.settings.folderPanePinned === true));
      if (!el.hidden) fit();
      deps.settings();
    },
  };
}
