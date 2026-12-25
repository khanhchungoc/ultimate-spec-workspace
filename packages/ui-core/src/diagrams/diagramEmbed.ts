/**
 * Host side of the "embed" view of an Ultimate Diagram page (references/host-contract.md in the
 * skill): the page draws only the diagram, and this side draws the controls and sizes the frame.
 * Pages saved before the skill had this view do not name it, and keep the Present mode preview.
 */

import { iconSvg, type IconName } from '../ui/icons.ts';

/** The skill writes this tag into the head of each page that has the embed view. */
const HOST_VIEWS_META = /<meta name="diagram-host-views" content="(?:[^"]*\s)?embed(?:\s[^"]*)?">/;
const HEAD_CHARS = 16 * 1024;

export function supportsEmbedView(html: string): boolean {
  return HOST_VIEWS_META.test(html.slice(0, HEAD_CHARS));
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

export interface EmbedControlsOptions {
  actionsEl: HTMLElement;
  fullscreen: {
    button: HTMLButtonElement;
    enter: (native?: boolean) => void;
    onChange: ((isFullscreen: boolean) => void) | null;
  };
  interaction: { activate(): void; resetSize(): void };
  post: (msg: Record<string, unknown>) => void;
  canEdit: () => boolean;
}

export interface EmbedControls {
  /** Puts the buttons into the toolbar, or takes them out for a card without the embed view. */
  render(on: boolean): void;
  /** What a page that loads now must show. */
  host(on: boolean, theme?: 'light' | 'dark'): { card: HTMLElement; view: 'embed' | 'full'; theme?: 'light' | 'dark' } | null;
}

/** Edit, Fit and Full screen for a diagram in the embed view. Edit opens the skill's own editor over the window. */
export function createEmbedControls(card: HTMLElement, opts: EmbedControlsOptions): EmbedControls {
  const { actionsEl, fullscreen, interaction, post } = opts;
  let editing = false;

  /** Every control of the figure is a quiet icon with its name in a tooltip. */
  const toIcon = (btn: HTMLElement, icon: IconName, name: string, label: string) => {
    btn.className = `sb-icon-btn is-lg ${name}`;
    btn.innerHTML = iconSvg(icon);
    btn.title = label;
    btn.setAttribute('aria-label', label);
  };
  const createButton = (icon: IconName, name: string, label: string, onClick: () => void) => {
    const btn = card.ownerDocument.createElement('button');
    btn.type = 'button';
    toIcon(btn, icon, name, label);
    btn.addEventListener('click', onClick);
    return btn;
  };

  const setEditing = (on: boolean) => {
    editing = on;
    card.classList.toggle('is-diagram-editing', on);
    editBtn.hidden = on || !opts.canEdit();
    fitBtn.hidden = on; // the editor has its own
    post({ type: 'diagram-set-view', view: on ? 'full' : 'embed' });
  };

  const editBtn = createButton('edit', 'sb-diagram-edit-btn', 'Edit diagram', () => {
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

  fullscreen.onChange = (isFullscreen) => {
    if (!editing) return;
    if (isFullscreen) {
      fullscreen.button.textContent = 'Done';
      fullscreen.button.title = 'Close the editor';
      fullscreen.button.setAttribute('aria-label', 'Done: close the diagram editor');
      return;
    }
    setEditing(false);
    editBtn.focus({ preventScroll: true });
  };

  return {
    render(on) {
      if (on === card.classList.contains('sb-diagram-embed') && on === (fullscreen.button.parentNode === actionsEl)) return;
      card.classList.toggle('sb-diagram-embed', on);
      if (!on) {
        for (const btn of [editBtn, fitBtn]) btn.remove();
        card.appendChild(fullscreen.button);
        actionsEl.hidden = !card.classList.contains('is-diagram-active');
        return;
      }
      editBtn.hidden = editing || !opts.canEdit();
      const source = [...actionsEl.children].find((el) => el.classList.contains('sb-diagram-open-btn'));
      if (source) toIcon(source as HTMLElement, 'external', 'sb-diagram-open-btn', 'Open diagram source');
      actionsEl.prepend(fitBtn, editBtn);
      actionsEl.append(fullscreen.button);
      actionsEl.hidden = false;
    },
    host: (on, theme) => (on ? { card, view: editing ? 'full' : 'embed', theme } : null),
  };
}
