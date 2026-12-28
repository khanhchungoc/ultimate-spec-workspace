/**
 * Host side of the "embed" view of an Ultimate Diagram page (references/host-contract.md in the
 * skill): the page draws only the diagram, and this side draws the controls and sizes the frame.
 * Pages saved before the skill had this view do not name it, and keep the Present mode preview.
 */

import { iconSvg, type IconName } from '../ui/icons.ts';

/** The skill writes this tag into the head of each page that has the embed view. */
const HOST_VIEWS_META = /<meta name="diagram-host-views" content="(?:[^"]*\s)?embed(?:\s[^"]*)?">/;
const HOST_ACTIONS_META = /<meta name="diagram-host-actions" content="(?:[^"]*\s)?done(?:\s[^"]*)?">/;
const HEAD_CHARS = 16 * 1024;

export function supportsEmbedView(html: string): boolean {
  return HOST_VIEWS_META.test(html.slice(0, HEAD_CHARS));
}

export function supportsHostActions(html: string): boolean {
  return HOST_ACTIONS_META.test(html.slice(0, HEAD_CHARS));
}

export interface HostActionsPayload {
  done: boolean;
  cancel: boolean;
  busy: boolean;
}

/** Natural size of the drawing in px. `width: null` means that it fills the frame, and `height` is the full frame height. */
export interface EmbedSize {
  width: number | null;
  height: number;
  padX: number;
  padY: number;
}

/** Reads a `diagram-size` message. The frame is not trusted: a wrong number gives null. */
export function parseEmbedSize(data: unknown): EmbedSize | null {
  const { width, height, padX, padY } = (data ?? {}) as Record<string, unknown>;
  const ok = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min;
  if (!ok(height, 1) || !ok(padX, 0) || !ok(padY, 0)) return null;
  if (width !== null && !ok(width, 1)) return null;
  return { width, height, padX, padY };
}

export const MIN_EMBED_HEIGHT = 80;
const MAX_EMBED_HEIGHT = 960;
/** A diagram may use most of the window: a lower limit makes the text of tall flows too small to read. */
const EMBED_VIEWPORT_RATIO = 0.9;

/** Frame height that shows the whole drawing at the frame's width, never larger than 100%. */
export function embedFrameHeight(size: EmbedSize, frameWidth: number, viewportHeight?: number): number {
  const scale = size.width ? Math.min(1, Math.max(1, frameWidth - size.padX) / size.width) : 1;
  const cap = viewportHeight ? Math.min(MAX_EMBED_HEIGHT, Math.floor(viewportHeight * EMBED_VIEWPORT_RATIO)) : MAX_EMBED_HEIGHT;
  return Math.max(MIN_EMBED_HEIGHT, Math.min(cap, Math.ceil(size.height * scale + size.padY)));
}

export interface DiagramLook {
  background?: string;
  accent?: string;
  onAccent?: string;
}

/** Colours of the page around the card, so that the diagram looks like a part of it. */
export function readDiagramLook(card: HTMLElement): DiagramLook {
  const style = card.ownerDocument?.defaultView?.getComputedStyle?.(card);
  const read = (name: string) => style?.getPropertyValue(name).trim() || undefined;
  return { background: read('--sb-bg'), accent: read('--sb-accent'), onAccent: read('--sb-accent-fg') };
}

export interface DiagramFont {
  family: string;
  faces: { data: ArrayBuffer; weight: string; unicodeRange: string }[];
}

const fontCache = new Map<string, Promise<DiagramFont | null>>();
const cleanFamily = (name: string) => name.trim().replace(/^["']|["']$/g, '');

async function fetchFont(doc: Document, family: string): Promise<DiagramFont | null> {
  const faces: Promise<DiagramFont['faces'][number]>[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // a style sheet of another origin
    }
    for (const rule of Array.from(rules)) {
      if (rule.constructor.name !== 'CSSFontFaceRule') continue;
      const { style } = rule as CSSFontFaceRule;
      if (cleanFamily(style.getPropertyValue('font-family')) !== family) continue;
      if (/italic|oblique/.test(style.getPropertyValue('font-style'))) continue;
      const src = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(style.getPropertyValue('src'))?.[1];
      if (!src) continue;
      faces.push(
        fetch(new URL(src, sheet.href ?? doc.baseURI)).then(async (res) => {
          if (!res.ok) throw new Error(`Font ${res.status}`);
          return {
            data: await res.arrayBuffer(),
            weight: style.getPropertyValue('font-weight') || 'normal',
            unicodeRange: style.getPropertyValue('unicode-range') || 'U+0-10FFFF',
          };
        })
      );
    }
  }
  return faces.length ? { family, faces: await Promise.all(faces) } : null;
}

/** The app font as data: a sandboxed frame cannot load the font files itself. Null for a font of the system. */
export function loadDiagramFont(card: HTMLElement): Promise<DiagramFont | null> {
  const doc = card.ownerDocument;
  const stack = doc?.defaultView?.getComputedStyle?.(card).getPropertyValue('--sb-font-ui') ?? '';
  const family = cleanFamily(stack.split(',')[0] ?? '');
  if (!family || !doc.styleSheets) return Promise.resolve(null);
  let font = fontCache.get(family);
  if (!font) {
    font = fetchFont(doc, family).catch(() => {
      fontCache.delete(family);
      return null;
    });
    fontCache.set(family, font);
  }
  return font;
}

export interface FullscreenController {
  button: HTMLButtonElement;
  /** `native: false` fills the window without the browser's own full screen. */
  enter: (native?: boolean) => void;
  onChange: ((isFullscreen: boolean) => void) | null;
  /** Return false to cancel leaving fullscreen (for example while saving or confirming). */
  beforeExit: ((reason: 'button' | 'escape') => boolean) | null;
  toggle: () => void;
  exit: (reason?: 'button' | 'escape' | 'force') => void;
  destroy: () => void;
}

export function setupFullscreenControl(
  doc: Document,
  card: HTMLElement,
  fsBtn: HTMLButtonElement,
  startFullscreen = false
): FullscreenController {
  let nativeFsActive = false;

  const syncUi = (isFs: boolean) => {
    const label = isFs ? 'Exit Fullscreen' : 'Full screen';
    if (isFs) fsBtn.textContent = `\u2715 ${label}`;
    else fsBtn.innerHTML = iconSvg('maximize');
    fsBtn.title = label;
    fsBtn.setAttribute('aria-label', label);
    fsBtn.setAttribute('aria-pressed', String(isFs));
    if (!isFs && card.parentElement?.style) card.parentElement.style.minHeight = '';
    ctrl.onChange?.(isFs);
    const raf = doc.defaultView?.requestAnimationFrame ?? ((cb: () => void) => setTimeout(cb, 0));
    raf(() => {
      const iframe = card.querySelector?.('iframe.sb-diagram-ultimate-iframe') as HTMLIFrameElement | null;
      try {
        iframe?.contentWindow?.postMessage({ type: 'sb-diagram-refit' }, '*');
      } catch {
        // Frame gone or inaccessible; nothing to refit.
      }
    });
  };

  const exit = (reason: 'button' | 'escape' | 'force' = 'force') => {
    if (reason !== 'force' && ctrl.beforeExit && !ctrl.beforeExit(reason)) {
      return;
    }
    const isNativeFs = doc.fullscreenElement === card;
    nativeFsActive = false;
    card.classList.remove('sb-diagram-fullscreen');
    syncUi(false);
    if (isNativeFs && typeof doc.exitFullscreen === 'function') {
      void Promise.resolve(doc.exitFullscreen()).catch(() => {});
    }
  };

  const enter = (native = true) => {
    // Keeps the card's place in the page: without it a shorter page scrolls, and the card comes back somewhere else.
    const place = card.parentElement;
    if (place?.offsetHeight) place.style.minHeight = `${place.offsetHeight}px`;
    card.classList.add('sb-diagram-fullscreen');
    syncUi(true);
    if (native && typeof card.requestFullscreen === 'function') {
      void Promise.resolve(card.requestFullscreen()).catch(() => {
        // Keep CSS fullscreen class fallback active.
      });
    }
  };

  const toggle = () => {
    const isFs = doc.fullscreenElement === card || card.classList.contains('sb-diagram-fullscreen');
    if (isFs) {
      exit('button');
    } else {
      enter();
    }
  };

  const onFullscreenChange = () => {
    if (doc.fullscreenElement === card) {
      nativeFsActive = true;
      card.classList.add('sb-diagram-fullscreen');
      syncUi(true);
    } else if (nativeFsActive) {
      nativeFsActive = false;
      card.classList.remove('sb-diagram-fullscreen');
      syncUi(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (!card.classList.contains('sb-diagram-fullscreen') && doc.fullscreenElement !== card) return;
    event.preventDefault?.();
    exit('escape');
  };

  if (typeof doc.addEventListener === 'function') {
    doc.addEventListener('fullscreenchange', onFullscreenChange);
    doc.addEventListener('keydown', onKeyDown);
  }

  const ctrl: FullscreenController = {
    button: fsBtn,
    enter,
    onChange: null,
    beforeExit: null,
    toggle,
    exit,
    destroy() {
      if (card.classList.contains('sb-diagram-fullscreen') || doc.fullscreenElement === card) {
        exit('force');
      }
      if (typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('fullscreenchange', onFullscreenChange);
        doc.removeEventListener('keydown', onKeyDown);
      }
    },
  };
  if (startFullscreen) card.classList.add('sb-diagram-fullscreen');
  syncUi(startFullscreen);
  return ctrl;
}

/** Bottom-right corner button that toggles fullscreen for the card. */
export function mountFullscreenControl(doc: Document, card: HTMLElement, startFullscreen = false): FullscreenController {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'sb-diagram-fullscreen-btn';
  btn.addEventListener('click', () => ctrl.toggle());
  card.appendChild(btn);
  const ctrl = setupFullscreenControl(doc, card, btn, startFullscreen);
  const destroy = ctrl.destroy;
  ctrl.destroy = () => {
    destroy();
    btn.remove();
  };
  return ctrl;
}

export interface DiagramCreationUi {
  onDone: () => Promise<void> | void;
  onCancel: () => Promise<void> | void;
  onEscape?: () => Promise<void> | void;
}

export interface EmbedControlsOptions {
  actionsEl: HTMLElement;
  fullscreen: FullscreenController;
  interaction: { activate(): void; resetSize(): void };
  post: (msg: Record<string, unknown>) => void;
  canEdit: () => boolean;
}

export interface EmbedControls {
  /** Puts the buttons into the toolbar, or takes them out for a card without the embed view. */
  render(on: boolean, supportsActions?: boolean): void;
  /** Opens fullscreen edit mode immediately, optionally with new-diagram creation controls. */
  enterEdit(creation?: DiagramCreationUi): void;
  /** Exits fullscreen edit mode programmatically. */
  exitEdit(): void;
  /** Disables/enables creation controls while an async save is running. */
  setCreationBusy(busy: boolean): void;
  /** Handles native host actions (`done` / `cancel`) sent by the diagram frame. */
  handleHostAction(action: 'done' | 'cancel'): void;
  /** What a page that loads now must show. */
  host(
    on: boolean,
    theme?: 'light' | 'dark'
  ): { card: HTMLElement; view: 'embed' | 'full'; theme?: 'light' | 'dark'; actions?: HostActionsPayload } | null;
}

/** Edit, Fit and Full screen for a diagram in the embed view. Edit opens the skill's own editor over the window. */
export function createEmbedControls(card: HTMLElement, opts: EmbedControlsOptions): EmbedControls {
  const { actionsEl, fullscreen, interaction, post } = opts;
  const doc = card.ownerDocument;
  let editing = false;
  let hostActions = false;
  let creation: DiagramCreationUi | null = null;
  let creationBusy = false;

  /** Every control of the figure is a quiet icon with its name in a tooltip. */
  const toIcon = (btn: HTMLElement, icon: IconName, name: string, label: string) => {
    btn.className = `sb-icon-btn ${name}`;
    btn.innerHTML = iconSvg(icon);
    btn.title = label;
    btn.setAttribute('aria-label', label);
  };
  const createButton = (icon: IconName, name: string, label: string, onClick: () => void) => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    toIcon(btn, icon, name, label);
    btn.addEventListener('click', onClick);
    return btn;
  };

  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sb-btn sb-btn-compact sb-diagram-cancel-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.title = 'Cancel and remove diagram';
  cancelBtn.setAttribute('aria-label', 'Cancel new diagram');
  cancelBtn.addEventListener('click', () => {
    if (!creation || creationBusy) return;
    void creation.onCancel();
  });

  const creatorActionsEl = doc.createElement('div');
  creatorActionsEl.className = 'sb-diagram-creator-actions';

  const buildActionsPayload = (isEditing = editing): HostActionsPayload => ({
    done: isEditing,
    cancel: isEditing && Boolean(creation),
    busy: isEditing && Boolean(creation) && creationBusy,
  });

  const syncHostActionsClass = () => {
    card.classList.toggle('has-host-actions', editing && hostActions);
  };

  const syncCreatorUi = () => {
    const activeCreation = Boolean(creation && editing);
    card.classList.toggle('is-diagram-creating', activeCreation);
    syncHostActionsClass();
    if (!activeCreation) {
      creatorActionsEl.remove();
      fullscreen.button.disabled = false;
      return;
    }
    cancelBtn.disabled = creationBusy;
    fullscreen.button.disabled = creationBusy;
    fullscreen.button.textContent = creationBusy ? 'Saving…' : 'Done';
    if (hostActions) {
      post({ type: 'diagram-set-actions', actions: buildActionsPayload(true) });
    }
  };

  const applyDoneLabel = () => {
    fullscreen.button.textContent = creation && creationBusy ? 'Saving…' : 'Done';
    fullscreen.button.title = 'Close the editor';
    fullscreen.button.setAttribute('aria-label', 'Done: close the diagram editor');
  };

  const setEditing = (on: boolean) => {
    editing = on;
    card.classList.toggle('is-diagram-editing', on);
    syncHostActionsClass();
    editBtn.hidden = on || !opts.canEdit();
    fitBtn.hidden = on; // the editor has its own
    post({
      type: 'diagram-set-view',
      view: on ? 'full' : 'embed',
      ...(hostActions ? { actions: buildActionsPayload(on) } : {}),
    });
  };

  const editBtn = createButton('edit', 'sb-diagram-edit-btn', 'Edit diagram', () => {
    creation = null;
    creationBusy = false;
    setEditing(true);
    // Not the browser's own full screen: there, Escape would close the editor instead of an open menu or label.
    fullscreen.enter(false);
    interaction.activate();
  });
  // CSS shows it only while there is something to reset: a diagram in use, or a height set by hand.
  const fitBtn = createButton('fit-width', 'sb-diagram-fit-btn', 'Fit the whole diagram', () => {
    interaction.resetSize();
    post({ type: 'diagram-fit', animate: true });
  });

  fullscreen.beforeExit = (reason) => {
    if (!editing || !creation) return true;
    if (creationBusy) return false;
    if (reason === 'button') {
      void creation.onDone();
    } else {
      void (creation.onEscape ? creation.onEscape() : creation.onCancel());
    }
    return false;
  };

  fullscreen.onChange = (isFullscreen) => {
    if (!editing) return;
    if (isFullscreen) {
      applyDoneLabel();
      return;
    }
    creation = null;
    creationBusy = false;
    syncCreatorUi();
    setEditing(false);
    if (card.classList.contains('sb-diagram-embed')) {
      actionsEl.prepend(fitBtn, editBtn);
      actionsEl.append(fullscreen.button);
    }
    editBtn.focus({ preventScroll: true });
  };

  const renderToolbar = (on: boolean, supportsActions = hostActions, force = false) => {
    const nextHostActions = on && Boolean(supportsActions);
    const useFallbackCreatorBar = Boolean(editing && creation && !nextHostActions);
    const inToolbar = useFallbackCreatorBar
      ? creatorActionsEl.parentElement === actionsEl
      : fullscreen.button.parentElement === actionsEl;
    if (
      !force &&
      on === card.classList.contains('sb-diagram-embed') &&
      nextHostActions === hostActions &&
      on === inToolbar
    ) {
      return;
    }
    hostActions = nextHostActions;
    card.classList.toggle('sb-diagram-embed', on);
    syncHostActionsClass();
    if (!on) {
      for (const btn of [editBtn, fitBtn]) btn.remove();
      creatorActionsEl.remove();
      card.appendChild(fullscreen.button);
      actionsEl.hidden = !card.classList.contains('is-diagram-active');
      return;
    }
    editBtn.hidden = editing || !opts.canEdit();
    fitBtn.hidden = editing;
    const source = [...actionsEl.children].find((el) => el.classList.contains('sb-diagram-open-btn'));
    if (source) toIcon(source as HTMLElement, 'external', 'sb-diagram-open-btn', 'Open diagram source');
    if (useFallbackCreatorBar) {
      fitBtn.remove();
      editBtn.remove();
      creatorActionsEl.replaceChildren(cancelBtn, fullscreen.button);
      actionsEl.replaceChildren(creatorActionsEl);
      syncCreatorUi();
      applyDoneLabel();
    } else {
      creatorActionsEl.remove();
      actionsEl.prepend(fitBtn, editBtn);
      actionsEl.append(fullscreen.button);
      if (editing && hostActions) {
        post({ type: 'diagram-set-actions', actions: buildActionsPayload(true) });
      }
    }
    actionsEl.hidden = false;
  };

  return {
    render(on, supportsActions) {
      renderToolbar(on, supportsActions);
    },
    enterEdit(nextCreation) {
      creation = nextCreation ?? null;
      creationBusy = false;
      setEditing(true);
      fullscreen.enter(false);
      interaction.activate();
      syncCreatorUi();
      if (card.classList.contains('sb-diagram-embed')) {
        renderToolbar(true, hostActions, true);
      }
    },
    exitEdit() {
      creation = null;
      creationBusy = false;
      syncCreatorUi();
      fullscreen.exit('force');
    },
    setCreationBusy(busy) {
      creationBusy = busy;
      syncCreatorUi();
    },
    handleHostAction(action) {
      if (!editing) return;
      if (action === 'done') {
        if (creation) {
          fullscreen.exit('button');
        } else {
          fullscreen.exit('force');
        }
        return;
      }
      if (action === 'cancel' && creation && !creationBusy) {
        void creation.onCancel();
      }
    },
    host: (on, theme) =>
      on
        ? {
            card,
            view: editing ? 'full' : 'embed',
            theme,
            ...(hostActions ? { actions: buildActionsPayload() } : {}),
          }
        : null,
  };
}
