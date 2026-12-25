import { escapeHtml } from '../markdown/escapeHtml.ts';
import { classifyDiagramEmbed, classifyDiagramFence, type DiagramDescriptor, type DiagramKind } from './classifyDiagram.ts';
export { classifyDiagramEmbed, classifyDiagramFence, type DiagramDescriptor, type DiagramKind };
import { iconSvg } from '../ui/icons.ts';
import { LruCache } from '../ui/lruCache.ts';
import {
  attachDiagramInteraction,
  centerOffset,
  DEFAULT_DIAGRAM_ZOOM,
  scaledContentHeight,
  hideUntilReady,
} from './diagramInteraction.ts';
import { createEmbedControls, loadDiagramFont, readDiagramLook, supportsEmbedView } from './diagramEmbed.ts';
import { connectPreviewFrame, prepareSandboxedSrcdoc, type PreviewFrame } from './htmlPreview.ts';
import { isUltimateDiagramHtml } from './ultimateDiagram/detectHtml.ts';
import {
  buildUltimateDiagramHtml,
  detectUltimateDiagram,
  preloadUltimateDiagramRuntime,
  type UltimateDiagramKind,
} from './ultimateDiagram/renderer.ts';

export interface DiagramMountCallbacks {
  onOpenSource?: (relPath: string) => void;
  onSaveHtmlDiagram?: (relPath: string, html: string) => Promise<void> | void;
  onSaveMermaidDiagram?: (mermaid: string) => Promise<void> | void;
  onDownloadFile?: (filename: string, dataUrl: string) => Promise<boolean> | boolean | void;
  onCopyText?: (text: string) => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
  onEditSource?: () => void;
  /** Puts the local files of a plain HTML page into its preview copy (`embedPageAssets`). Without it they do not show. */
  embedAssets?: (html: string, pagePath: string) => Promise<string>;
  theme?: 'light' | 'dark';
  standalone?: boolean;
  /** The diagram is alone in a box with a fixed height, and takes all of it: no frame, margin or resize strip. */
  fill?: boolean;
}

export function isMermaidFile(relativePath: string): boolean {
  const clean = relativePath.split(/[?#]/)[0].toLowerCase();
  return clean.endsWith('.mmd') || clean.endsWith('.mermaid');
}

export interface PickedDiagramItem {
  kind: string;
  itemId: string;
  label: string;
}

export interface DiagramMountHandle {
  isDirty: () => boolean;
  isHosted: () => boolean;
  requestSave: () => Promise<boolean>;
  pickItemAt: (clientX: number, clientY: number) => Promise<PickedDiagramItem | null>;
  updateContent: (nextContent: string) => void;
  updateCallbacks: (nextCallbacks: DiagramMountCallbacks) => void;
  getCard: () => HTMLElement;
  getIframe: () => HTMLIFrameElement | null;
  destroy: () => void;
}

interface MermaidRuntime {
  initialize?: (config: {
    startOnLoad: boolean;
    securityLevel: 'strict';
    theme: 'light' | 'dark' | 'default';
  }) => void;
  render: (
    id: string,
    code: string,
    container?: Element
  ) => Promise<{ svg: string; bindFunctions?: (el: Element) => void }> | { svg: string };
}

const KIND_LABELS: Record<DiagramKind, string> = {
  html: 'HTML',
  mermaid: 'Mermaid',
  drawio: 'Draw.io',
  bpmn: 'BPMN',
  dmn: 'DMN',
};

const MAX_CACHED_SVG_CHARS = 256 * 1024;
const mermaidSvgCache = new LruCache<string, string>(25);

export function clearMermaidSvgCache(): void {
  mermaidSvgCache.clear();
}

let mermaidRenderSeq = 0;
let mermaidRuntimePromise: Promise<MermaidRuntime | null> | null = null;

async function loadMermaidRuntime(): Promise<MermaidRuntime | null> {
  const existing = getMermaidRuntime();
  if (existing) return existing;
  if (!mermaidRuntimePromise) {
    mermaidRuntimePromise = import('mermaid')
      .then((module) => {
        const candidate = (module as { default?: unknown }).default ?? module;
        if (
          candidate &&
          typeof candidate === 'object' &&
          typeof (candidate as MermaidRuntime).render === 'function'
        ) {
          return candidate as MermaidRuntime;
        }
        return null;
      })
      .catch(() => null);
  }
  return mermaidRuntimePromise;
}

/** Preloads requested diagram renderer bundles ahead of user scroll. */
export function preloadDiagramRuntimes(opts: {
  mermaid?: boolean;
  ultimateKinds?: readonly UltimateDiagramKind[];
}): void {
  if (opts.mermaid) {
    void loadMermaidRuntime();
  }
  if (opts.ultimateKinds) {
    for (const kind of new Set(opts.ultimateKinds)) {
      void preloadUltimateDiagramRuntime(kind);
    }
  }
}

function getMermaidRuntime(): MermaidRuntime | null {
  const candidate = (globalThis as Record<string, unknown>).mermaid;
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as MermaidRuntime).render === 'function'
  ) {
    return candidate as MermaidRuntime;
  }
  return null;
}

function createActionButton(
  doc: Document,
  label: string,
  extraClass: string,
  onClick: () => void,
  ariaLabel?: string
): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = extraClass ? `sb-btn sb-btn-compact ${extraClass}` : 'sb-btn sb-btn-compact';
  btn.textContent = label;
  btn.setAttribute('aria-label', ariaLabel ?? label);
  btn.addEventListener('click', onClick);
  return btn;
}

interface FullscreenController {
  button: HTMLButtonElement;
  /** `native: false` fills the window without the browser's own full screen. */
  enter: (native?: boolean) => void;
  onChange: ((isFullscreen: boolean) => void) | null;
  toggle: () => void;
  exit: () => void;
  destroy: () => void;
}

function setupFullscreenControl(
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

  const exit = () => {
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
      exit();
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
    exit();
  };

  if (typeof doc.addEventListener === 'function') {
    doc.addEventListener('fullscreenchange', onFullscreenChange);
    doc.addEventListener('keydown', onKeyDown);
  }

  const ctrl: FullscreenController = {
    button: fsBtn,
    enter,
    onChange: null,
    toggle,
    exit,
    destroy() {
      if (card.classList.contains('sb-diagram-fullscreen') || doc.fullscreenElement === card) {
        exit();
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
function mountFullscreenControl(doc: Document, card: HTMLElement, startFullscreen = false): FullscreenController {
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

function triggerBlobDownload(doc: Document, blob: Blob, filename: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  doc.body?.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function buildDiagramCardShell(
  doc: Document,
  descriptor: DiagramDescriptor
): { card: HTMLElement; actionsEl: HTMLElement } {
  const card = doc.createElement('div');
  card.className = `sb-diagram-card sb-diagram-kind-${descriptor.kind} sb-diagram-no-header`;
  card.setAttribute('data-diagram-kind', descriptor.kind);
  if (descriptor.path) {
    card.setAttribute('data-diagram-path', descriptor.path);
  }

  const actionsEl = doc.createElement('div');
  actionsEl.className = 'sb-diagram-floating-toolbar sb-diagram-actions';
  actionsEl.setAttribute('role', 'toolbar');
  actionsEl.setAttribute('aria-label', `${KIND_LABELS[descriptor.kind]} diagram actions`);
  actionsEl.hidden = true;
  card.appendChild(actionsEl);

  return { card, actionsEl };
}

function deriveDownloadName(descriptor: DiagramDescriptor, ext: 'svg'): string {
  const base = (descriptor.path ?? descriptor.title ?? 'diagram')
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-');
  return `${base || 'diagram'}.${ext}`;
}

/** Timeouts (ms) for host-contract round trips; mutable so tests can shorten them. */
export const DIAGRAM_HOST_TIMEOUTS = { save: 20_000, pick: 1_000 };

const MAX_HTML_SAVE_CHARS = 20 * 1024 * 1024;
const MAX_MERMAID_SAVE_CHARS = 2 * 1024 * 1024;

interface HostBridgeOptions {
  mode: 'html' | 'mermaid';
  getIframe: () => HTMLIFrameElement | null;
  /** Current true file text sent in the hello (html mode only). */
  getSource?: () => string;
  /** Returns the refusal text when the saved payload must be rejected. */
  validate: (text: unknown) => string | null;
  /** Undefined when saving is unavailable. */
  getSave: () => ((text: string) => Promise<void> | void) | undefined;
  /** Optional gate requiring active user interaction for unsolicited iframe-initiated saves. */
  canSave?: () => boolean;
  onSaved: (text: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** Set for a page that shows only its drawing (diagramEmbed.ts). Null for the page's own view. */
  getEmbed?: () => { card: HTMLElement; view: 'embed' | 'full'; theme?: 'light' | 'dark' } | null;
}

function cleanSvgText(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

function getSvgClassTokens(el: Element): string[] {
  const attr = typeof el.getAttribute === 'function' ? el.getAttribute('class') : null;
  if (typeof attr === 'string' && attr.trim()) {
    return attr.trim().split(/\s+/);
  }
  const rawClassName = (el as { className?: unknown }).className;
  if (typeof rawClassName === 'string' && rawClassName.trim()) {
    return rawClassName.trim().split(/\s+/);
  }
  return [];
}

function hasSvgClass(el: Element, cls: string): boolean {
  if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains(cls)) {
    return true;
  }
  return getSvgClassTokens(el).includes(cls);
}

function isSvgTag(el: Element, tag: string): boolean {
  return typeof el.tagName === 'string' && el.tagName.toLowerCase() === tag;
}

function classifyRegularMermaidElement(el: Element, roleDesc: string): string | null {
  if (hasSvgClass(el, 'statediagram-state')) return 'state';
  if (hasSvgClass(el, 'statediagram-cluster')) return 'group';
  if (roleDesc.includes('statediagram') && isSvgTag(el, 'g') && hasSvgClass(el, 'node')) return 'state';

  if (isSvgTag(el, 'g') && hasSvgClass(el, 'classGroup')) return 'class';
  if (roleDesc.includes('class') && isSvgTag(el, 'g') && hasSvgClass(el, 'node')) return 'class';

  if (
    hasSvgClass(el, 'pieCircle') ||
    hasSvgClass(el, 'legend') ||
    (isSvgTag(el, 'text') && hasSvgClass(el, 'slice'))
  ) {
    return 'slice';
  }

  if (hasSvgClass(el, 'edgeLabel') || hasSvgClass(el, 'edge-label') || hasSvgClass(el, 'messageText')) {
    return 'edge';
  }

  if (hasSvgClass(el, 'cluster')) return 'group';
  if (hasSvgClass(el, 'node') || hasSvgClass(el, 'mindmap-node')) return 'node';

  if (
    hasSvgClass(el, 'section') ||
    hasSvgClass(el, 'task') ||
    hasSvgClass(el, 'timeline-node') ||
    hasSvgClass(el, 'quadrant') ||
    hasSvgClass(el, 'kanban-card')
  ) {
    return 'item';
  }

  return null;
}

const REGULAR_MERMAID_CANDIDATE_SELECTOR = [
  '.statediagram-state',
  '.statediagram-cluster',
  'g.classGroup',
  '.pieCircle',
  '.legend',
  'text.slice',
  '.edgeLabel',
  '.edge-label',
  '.messageText',
  'g.cluster',
  '.cluster',
  'g.node',
  '.node',
  '.mindmap-node',
  '.section',
  '.task',
  '.timeline-node',
  '.quadrant',
  '.kanban-card',
].join(', ');

/** Normalizes picked diagram citation labels (separates Sequence step numbers and collapses whitespace). */
export function normalizePickedDiagramItem(item: PickedDiagramItem): PickedDiagramItem {
  let label = cleanSvgText(item.label);
  if (item.kind === 'msg') {
    label = label.replace(/^(\d+)([^\d\s.:)].*)$/, '$1: $2');
  }
  return {
    kind: item.kind,
    itemId: item.itemId,
    label,
  };
}

/** Picks an individual element from a standard Mermaid-rendered SVG at viewport coordinates `(clientX, clientY)`. */
export function pickRegularMermaidItemAt(
  svgEl: SVGSVGElement,
  clientX: number,
  clientY: number
): PickedDiagramItem | null {
  if (!svgEl) return null;
  const roleDesc = cleanSvgText(svgEl.getAttribute?.('aria-roledescription')).toLowerCase();
  const doc = svgEl.ownerDocument ?? (typeof document !== 'undefined' ? document : null);

  const hits: Element[] = [];
  if (doc && typeof doc.elementsFromPoint === 'function') {
    for (const el of doc.elementsFromPoint(clientX, clientY)) {
      if (el && el !== svgEl && (typeof svgEl.contains !== 'function' || svgEl.contains(el))) {
        hits.push(el);
      }
    }
  } else if (doc && typeof doc.elementFromPoint === 'function') {
    const el = doc.elementFromPoint(clientX, clientY);
    if (el && el !== svgEl && (typeof svgEl.contains !== 'function' || svgEl.contains(el))) {
      hits.push(el);
    }
  }

  let matched: Element | null = null;
  let kind: string | null = null;

  for (const hit of hits) {
    let cur: Element | null = hit;
    while (cur && cur !== svgEl) {
      const k = classifyRegularMermaidElement(cur, roleDesc);
      if (k) {
        matched = cur;
        kind = k;
        break;
      }
      cur = cur.parentElement ?? ((cur.parentNode as Element | null) ?? null);
    }
    if (matched) break;
  }

  if (!matched && typeof svgEl.querySelectorAll === 'function') {
    const candidates = Array.from(svgEl.querySelectorAll(REGULAR_MERMAID_CANDIDATE_SELECTOR));
    let bestArea = Infinity;
    for (const cand of candidates) {
      if (typeof cand.getBoundingClientRect !== 'function') continue;
      const r = cand.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue;
      const k = classifyRegularMermaidElement(cand, roleDesc);
      if (!k) continue;
      const area = r.width * r.height;
      if (area < bestArea) {
        bestArea = area;
        matched = cand;
        kind = k;
      }
    }
  }

  if (!matched || !kind) return null;

  const rawId = cleanSvgText(matched.getAttribute?.('data-id') || matched.getAttribute?.('id'));
  let label = '';
  let itemId = rawId;

  if (kind === 'slice') {
    const circles = typeof svgEl.querySelectorAll === 'function' ? Array.from(svgEl.querySelectorAll('.pieCircle')) : [];
    const legends = typeof svgEl.querySelectorAll === 'function' ? Array.from(svgEl.querySelectorAll('.legend')) : [];
    const sliceTexts = typeof svgEl.querySelectorAll === 'function' ? Array.from(svgEl.querySelectorAll('text.slice')) : [];

    let idx = -1;
    if (hasSvgClass(matched, 'pieCircle')) idx = circles.indexOf(matched);
    else if (hasSvgClass(matched, 'legend')) idx = legends.indexOf(matched);
    else idx = sliceTexts.indexOf(matched);

    const aria = cleanSvgText(matched.getAttribute?.('aria-label') || matched.getAttribute?.('data-label'));
    const legendText = idx >= 0 && legends[idx] ? cleanSvgText(legends[idx].textContent) : '';
    const pctText = idx >= 0 && sliceTexts[idx] ? cleanSvgText(sliceTexts[idx].textContent) : '';
    const ownText = cleanSvgText(matched.textContent);

    if (aria) {
      label = aria;
    } else if (legendText && pctText && !legendText.includes(pctText)) {
      label = `${legendText} (${pctText})`;
    } else {
      label = legendText || pctText || ownText;
    }
    if (!itemId) itemId = idx >= 0 ? `slice-${idx}` : 'slice';
  } else if (kind === 'class') {
    const titleEl = typeof matched.querySelector === 'function'
      ? matched.querySelector('.classTitle, .title')
      : null;
    label =
      cleanSvgText(matched.getAttribute?.('aria-label')) ||
      cleanSvgText(titleEl?.textContent) ||
      cleanSvgText(matched.textContent);
  } else {
    label = cleanSvgText(matched.getAttribute?.('aria-label')) || cleanSvgText(matched.textContent);
  }

  if (!label && !rawId) return null;
  if (!label) label = rawId;
  if (!itemId) itemId = label;

  return normalizePickedDiagramItem({ kind, itemId, label });
}

/** Host side of Host Contract v1 for one diagram iframe. */
function createHostBridge(opts: HostBridgeOptions) {
  let hosted = false;
  let dirty = false;
  let pickSeq = 0;
  const saveWaiters = new Set<(ok: boolean) => void>();
  const pickWaiters = new Map<string, (item: PickedDiagramItem | null) => void>();

  const post = (msg: Record<string, unknown>) => {
    opts.getIframe()?.contentWindow?.postMessage(msg, '*');
  };
  const settleSave = (ok: boolean) => {
    for (const w of [...saveWaiters]) w(ok);
  };

  const handleSave = async (text: unknown) => {
    const error = opts.validate(text);
    if (error !== null) {
      post({ type: 'save-failed', message: error });
      settleSave(false);
      return;
    }
    try {
      const save = opts.getSave();
      if (!save) throw new Error('Saving is not available here');
      await save(text as string);
      opts.onSaved(text as string);
      if (dirty) {
        dirty = false;
        opts.onDirtyChange(false);
      }
      post({ type: 'save-confirmed' });
      settleSave(true);
    } catch (err) {
      post({ type: 'save-failed', message: err instanceof Error ? err.message : String(err) });
      settleSave(false);
    }
  };

  return {
    post,
    /** Call on every iframe `load`. */
    onLoad() {
      hosted = false;
      if (dirty) {
        dirty = false;
        opts.onDirtyChange(false);
      }
      const hello: Record<string, unknown> = { type: 'diagram-host-hello', version: 1, mode: opts.mode };
      const embed = opts.getEmbed?.();
      const look = embed && readDiagramLook(embed.card);
      if (embed) Object.assign(hello, { view: embed.view, look });
      if (opts.mode === 'html') hello.source = opts.getSource?.() ?? '';
      post(hello);
      if (!embed) return;
      if (embed.theme) post({ type: 'set-theme', theme: embed.theme });
      void loadDiagramFont(embed.card).then((font) => {
        if (font) post({ type: 'diagram-set-look', look: { ...look, font } });
      });
    },
    onMessage(event: MessageEvent) {
      const iframe = opts.getIframe();
      if (!iframe || event.source !== iframe.contentWindow) return;
      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg.type !== 'string') return;
      switch (msg.type) {
        case 'diagram-host-ready':
          hosted = true;
          break;
        case 'diagram-dirty': {
          const next = msg.dirty === true;
          if (next !== dirty) {
            dirty = next;
            opts.onDirtyChange(next);
          }
          break;
        }
        case 'save-html-diagram':
          if (opts.mode === 'html') {
            if (saveWaiters.size === 0 && opts.canSave && !opts.canSave()) {
              post({ type: 'save-failed', message: 'Save requires active user interaction with the diagram' });
              break;
            }
            void handleSave(msg.html);
          }
          break;
        case 'save-mermaid-diagram':
          if (opts.mode === 'mermaid') void handleSave(msg.mermaid);
          break;
        case 'diagram-item-picked': {
          const done = pickWaiters.get(String(msg.id));
          if (!done) break;
          const item = msg.item as Partial<PickedDiagramItem> | null | undefined;
          done(
            item && typeof item.kind === 'string' && typeof item.itemId === 'string'
              ? normalizePickedDiagramItem({
                  kind: item.kind,
                  itemId: item.itemId,
                  label: String(item.label ?? ''),
                })
              : null
          );
          break;
        }
      }
    },
    isDirty: () => dirty,
    isHosted: () => hosted,
    requestSave(): Promise<boolean> {
      if (!hosted || !dirty) return Promise.resolve(!dirty);
      return new Promise((resolve) => {
        const finish = (ok: boolean) => {
          clearTimeout(timer);
          saveWaiters.delete(finish);
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), DIAGRAM_HOST_TIMEOUTS.save);
        saveWaiters.add(finish);
        post({ type: 'diagram-save-request' });
      });
    },
    pickItemAt(clientX: number, clientY: number): Promise<PickedDiagramItem | null> {
      const iframe = opts.getIframe();
      const rect = iframe?.getBoundingClientRect?.();
      if (!hosted || !iframe || !rect) return Promise.resolve(null);
      // A CSS-scaled frame reports a different rect than its layout size.
      const scale = iframe.clientWidth > 0 && rect.width > 0 ? rect.width / iframe.clientWidth : 1;
      const id = `pick-${++pickSeq}`;
      return new Promise((resolve) => {
        const finish = (item: PickedDiagramItem | null) => {
          clearTimeout(timer);
          pickWaiters.delete(id);
          resolve(item);
        };
        const timer = setTimeout(() => finish(null), DIAGRAM_HOST_TIMEOUTS.pick);
        pickWaiters.set(id, finish);
        post({
          type: 'diagram-pick-at',
          id,
          x: (clientX - rect.left) / scale,
          y: (clientY - rect.top) / scale,
        });
      });
    },
  };
}

function validateSavePayload(
  text: unknown,
  max: number,
  extra?: (t: string) => string | null
): string | null {
  if (typeof text !== 'string') return 'Invalid save payload';
  if (text.length > max) return 'Diagram is too large to save';
  return extra ? extra(text) : null;
}

function prepareDiagramSrcdoc(
  html: string,
  doc: Document,
  canvasBackground: string | null,
  startInPresentation: boolean,
  allowDiagramScripts: boolean
): string {
  return prepareSandboxedSrcdoc(html, {
    doc,
    allowScripts: allowDiagramScripts,
    canvasBackground,
    startInPresentation,
  });
}

function mountHtmlDiagram(
  doc: Document,
  card: HTMLElement,
  actionsEl: HTMLElement,
  descriptor: DiagramDescriptor,
  initialContent: string | undefined,
  callbacks: DiagramMountCallbacks
): DiagramMountHandle {
  let currentCallbacks = callbacks;
  let source = initialContent ?? '';
  const isUltimate = isUltimateDiagramHtml(source);
  const hasEmbedView = () => isUltimateDiagramHtml(source) && supportsEmbedView(source);
  const iframe = doc.createElement('iframe');
  // A plain page looks as it does in the full page view: on white, and with its own scripts. It stays in the sandbox, without network access.
  iframe.className = `sb-diagram-iframe ${isUltimate ? 'sb-diagram-ultimate-iframe' : 'sb-diagram-page-iframe'}`;
  // Enforce opaque origin sandbox; never include allow-same-origin.
  iframe.setAttribute('sandbox', 'allow-scripts allow-downloads');
  iframe.setAttribute('allow', 'clipboard-write');
  const frame = connectPreviewFrame(doc, iframe, () => bridge.onLoad());
  let showSeq = 0;
  const show = (html: string) => {
    const seq = ++showSeq;
    const set = (text: string) => frame.set(prepareDiagramSrcdoc(text, doc, null, !callbacks.standalone, true));
    const { embedAssets } = currentCallbacks;
    // A diagram is one file; only a plain page can have others.
    if (!html || !embedAssets || !descriptor.path || isUltimateDiagramHtml(html)) {
      set(html);
      return;
    }
    void embedAssets(html, descriptor.path)
      .catch(() => html)
      .then((full) => {
        if (seq === showSeq) set(full);
      });
  };
  // Not before there is text: in VS Code a frame can stay blank when a second page replaces the first while that still loads.
  if (source) show(source);
  if (!callbacks.standalone) hideUntilReady(iframe);

  const fsCtrl = callbacks.standalone ? null : mountFullscreenControl(doc, card, false);

  if (descriptor.path && !callbacks.standalone) {
    const relPath = descriptor.path;
    actionsEl.appendChild(
      createActionButton(
        doc,
        'Open Source',
        'sb-diagram-open-btn',
        () => {
          currentCallbacks.onOpenSource?.(relPath);
        },
        'Open diagram source'
      )
    );
  }

  card.appendChild(iframe);
  const interaction = attachDiagramInteraction(doc, card, () => iframe, {
    toolbar: actionsEl,
    fitFrame: !callbacks.standalone && !callbacks.fill,
    alwaysInteractive: callbacks.standalone,
    onFrameEscape: () => {
      if (fsCtrl && card.classList.contains('sb-diagram-fullscreen')) fsCtrl.exit();
    },
    onDownloadFile: callbacks.onDownloadFile
      ? (filename, dataUrl) => currentCallbacks.onDownloadFile?.(filename, dataUrl)
      : undefined,
    onCopyText: callbacks.onCopyText ? (text) => currentCallbacks.onCopyText?.(text) : undefined,
  });

  const USER_INTERACTION_WINDOW_MS = 10_000;
  let lastIframeInteractionAt = 0;
  const markIframeInteraction = () => {
    lastIframeInteractionAt = Date.now();
  };
  iframe.addEventListener('focus', markIframeInteraction);
  iframe.addEventListener('pointerdown', markIframeInteraction);

  const bridge = createHostBridge({
    mode: 'html',
    getIframe: () => iframe,
    getSource: () => source,
    getEmbed: () => controls?.host(hasEmbedView(), currentCallbacks.theme) ?? null,
    validate: (text) =>
      !descriptor.path
        ? 'Saving is not available here'
        : validateSavePayload(text, MAX_HTML_SAVE_CHARS, (t) =>
            isUltimateDiagramHtml(t) ? null : 'Not a valid Ultimate diagram'
          ),
    getSave: () => {
      const path = descriptor.path;
      const save = currentCallbacks.onSaveHtmlDiagram;
      return path && save ? (html) => save(path, html) : undefined;
    },
    canSave: () =>
      doc.activeElement === iframe ||
      (lastIframeInteractionAt > 0 && Date.now() - lastIframeInteractionAt <= USER_INTERACTION_WINDOW_MS),
    onSaved: (html) => {
      source = html;
    },
    onDirtyChange: (dirty) => currentCallbacks.onDirtyChange?.(dirty),
  });
  const controls = fsCtrl && createEmbedControls(card, {
    actionsEl,
    fullscreen: fsCtrl,
    interaction,
    post: bridge.post,
    canEdit: () => Boolean(descriptor.path && currentCallbacks.onSaveHtmlDiagram),
  });
  controls?.render(hasEmbedView());
  const onMessage = bridge.onMessage;

  const win = typeof window !== 'undefined' ? window : null;
  win?.addEventListener('message', onMessage);

  return {
    isDirty: bridge.isDirty,
    isHosted: bridge.isHosted,
    requestSave: bridge.requestSave,
    pickItemAt: bridge.pickItemAt,
    updateContent(nextContent: string) {
      source = nextContent;
      const nextUltimate = isUltimateDiagramHtml(nextContent);
      iframe.classList?.toggle?.('sb-diagram-ultimate-iframe', nextUltimate);
      iframe.classList?.toggle?.('sb-diagram-page-iframe', !nextUltimate);
      if (!nextUltimate) {
        card.style.maxWidth = '';
        card.classList?.remove?.('sb-diagram-fitted', 'sb-diagram-portrait');
        iframe.style.height = '';
      }
      controls?.render(hasEmbedView());
      if (!callbacks.standalone) hideUntilReady(iframe);
      show(nextContent);
    },
    updateCallbacks(nextCallbacks: DiagramMountCallbacks) {
      currentCallbacks = nextCallbacks;
    },
    getCard() {
      return card;
    },
    getIframe() {
      return iframe;
    },
    destroy() {
      showSeq++;
      interaction.destroy();
      fsCtrl?.destroy();
      win?.removeEventListener('message', onMessage);
      frame.destroy();
      iframe.removeEventListener('focus', markIframeInteraction);
      iframe.removeEventListener('pointerdown', markIframeInteraction);
      iframe.srcdoc = '';
      card.remove();
    },
  };
}

function copyTextWithFallback(doc: Document, text: string): void {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clip && typeof clip.writeText === 'function') {
    void clip.writeText(text).catch(() => {
      // Ignore clipboard permission errors.
    });
    return;
  }
  try {
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body?.appendChild(ta);
    ta.select();
    doc.execCommand?.('copy');
    ta.remove();
  } catch {
    // Ignore fallback copy errors in headless environments.
  }
}

function mountMermaidDiagram(
  doc: Document,
  card: HTMLElement,
  actionsEl: HTMLElement,
  descriptor: DiagramDescriptor,
  initialContent: string | undefined,
  callbacks: DiagramMountCallbacks
): DiagramMountHandle {
  let currentCallbacks = callbacks;
  let sourceCode = initialContent ?? descriptor.code ?? '';
  let renderedSvg = '';
  let destroyed = false;
  let renderSeq = 0;
  let ultimateIframe: HTMLIFrameElement | null = null;
  let ultimateFrame: PreviewFrame | null = null;
  let hasEmbedView = false;

  let scale = DEFAULT_DIAGRAM_ZOOM;
  let appliedScale = 1; // scale last written to the stage (none yet)
  let userAdjusted = false;
  let tx = 0;
  let ty = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let originTx = 0;
  let originTy = 0;

  const viewport = doc.createElement('div');
  viewport.className = 'sb-diagram-viewport';

  const stage = doc.createElement('div');
  stage.className = 'sb-diagram-stage';
  viewport.appendChild(stage);
  card.appendChild(viewport);

  const fsCtrl = callbacks.standalone ? null : mountFullscreenControl(doc, card, false);
  const interaction = attachDiagramInteraction(doc, card, () => ultimateIframe ?? viewport, {
    toolbar: actionsEl,
    fitFrame: !callbacks.standalone && !callbacks.fill,
    alwaysInteractive: callbacks.standalone,
    onFrameEscape: () => {
      if (fsCtrl && card.classList.contains('sb-diagram-fullscreen')) fsCtrl.exit();
    },
    onDownloadFile: callbacks.onDownloadFile
      ? (filename, dataUrl) => currentCallbacks.onDownloadFile?.(filename, dataUrl)
      : undefined,
    onCopyText: callbacks.onCopyText ? (text) => currentCallbacks.onCopyText?.(text) : undefined,
  });

  const bridge = createHostBridge({
    mode: 'mermaid',
    getIframe: () => ultimateIframe,
    getEmbed: () => controls?.host(hasEmbedView) ?? null,
    validate: (text) => validateSavePayload(text, MAX_MERMAID_SAVE_CHARS),
    getSave: () => currentCallbacks.onSaveMermaidDiagram,
    onSaved: (mermaid) => {
      sourceCode = mermaid;
    },
    onDirtyChange: (dirty) => currentCallbacks.onDirtyChange?.(dirty),
  });
  const controls = fsCtrl && createEmbedControls(card, {
    actionsEl,
    fullscreen: fsCtrl,
    interaction,
    post: bridge.post,
    canEdit: () => Boolean(currentCallbacks.onSaveMermaidDiagram),
  });
  const win = typeof window !== 'undefined' ? window : null;
  const onMessage = bridge.onMessage;
  win?.addEventListener('message', onMessage);

  const applyTransform = () => {
    appliedScale = scale;
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    stage.style.transformOrigin = '0 0';
  };

  const setZoom = (nextScale: number) => {
    userAdjusted = true;
    scale = Math.min(4, Math.max(0.25, Number(nextScale.toFixed(2))));
    applyTransform();
  };

  /** Default view: 80% zoom, centred, with the preview box sized to the diagram. */
  const resetView = () => {
    userAdjusted = false;
    scale = DEFAULT_DIAGRAM_ZOOM;
    tx = 0;
    ty = 0;
    const svg = renderedSvg ? (stage.firstElementChild as HTMLElement | null) : null;
    if (svg && typeof svg.getBoundingClientRect === 'function') {
      // Layout size is unaffected by the stage transform, so measure at the current scale.
      const rect = svg.getBoundingClientRect();
      const naturalW = rect.width / appliedScale;
      const naturalH = rect.height / appliedScale;
      if (naturalH > 0) {
        tx = centerOffset(viewport.clientWidth - viewportPadding(), naturalW, scale);
        // Padding comes from CSS; min-height and max-height there bound the box.
        viewport.style.height = `calc(${scaledContentHeight(naturalH, scale)}px + 2 * var(--space-16))`;
        ty = centerOffset(viewport.clientHeight - viewportPadding(), naturalH, scale);
      }
    } else {
      viewport.style.height = '';
    }
    applyTransform();
  };

  const viewportPadding = () => {
    const pad = parseFloat(win?.getComputedStyle?.(viewport).paddingLeft ?? '');
    return (Number.isFinite(pad) ? pad : 0) * 2;
  };

  // Re-fit when the column width changes (the SVG scales with it) unless the user took over.
  let lastWidth = 0;
  let viewportRo: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    try {
      viewportRo = new ResizeObserver(() => {
        const w = viewport.clientWidth;
        if (w === lastWidth) return;
        lastWidth = w;
        if (renderedSvg && !userAdjusted && !card.classList.contains('sb-diagram-fullscreen')) resetView();
      });
      viewportRo.observe(viewport);
    } catch {
      viewportRo = null;
    }
  }

  const onWheel = (event: WheelEvent) => {
    // Only a focused (clicked) diagram captures the wheel; otherwise the page scrolls.
    if (!renderedSvg || !interaction.isActive()) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    setZoom(scale * factor);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!renderedSvg || !interaction.isActive()) return;
    isDragging = true;
    userAdjusted = true;
    interaction.setDragging(true);
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    originTx = tx;
    originTy = ty;
    viewport.classList.add('is-dragging');
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!isDragging) return;
    tx = originTx + (event.clientX - dragStartX);
    ty = originTy + (event.clientY - dragStartY);
    applyTransform();
  };

  const onPointerUp = () => {
    if (!isDragging) return;
    isDragging = false;
    interaction.setDragging(false);
    viewport.classList.remove('is-dragging');
  };

  viewport.addEventListener('wheel', onWheel, { passive: false });
  viewport.addEventListener('pointerdown', onPointerDown);
  viewport.addEventListener('pointermove', onPointerMove);
  viewport.addEventListener('pointerup', onPointerUp);
  viewport.addEventListener('pointercancel', onPointerUp);

  const clearUltimateIframe = () => {
    if (ultimateIframe) {
      ultimateIframe.remove();
      ultimateIframe = null;
    }
    if (!viewport.parentNode) {
      card.appendChild(viewport);
    }
    interaction.sync();
  };

  const openSourceButton =
    descriptor.path && !callbacks.standalone
      ? createActionButton(
          doc,
          'Open Source',
          'sb-diagram-open-btn',
          () => {
            if (descriptor.path) currentCallbacks.onOpenSource?.(descriptor.path);
          },
          'Open diagram source'
        )
      : null;

  const appendSharedActions = () => {
    if (openSourceButton) actionsEl.appendChild(openSourceButton);
  };

  const renderActions = (hasSvg: boolean) => {
    actionsEl.innerHTML = '';
    controls?.render(false);

    if (hasSvg) {
      actionsEl.appendChild(
        createActionButton(doc, 'Zoom +', 'sb-diagram-zoom-in-btn', () => setZoom(scale + 0.2), 'Zoom in diagram')
      );
      actionsEl.appendChild(
        createActionButton(doc, 'Zoom -', 'sb-diagram-zoom-out-btn', () => setZoom(scale - 0.2), 'Zoom out diagram')
      );
      actionsEl.appendChild(
        createActionButton(doc, 'Reset', 'sb-diagram-zoom-reset-btn', resetView, 'Reset diagram zoom and position')
      );
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Export SVG',
          'sb-diagram-export-svg-btn',
          () => {
            if (!renderedSvg || typeof Blob === 'undefined') return;
            const blob = new Blob([renderedSvg], { type: 'image/svg+xml;charset=utf-8' });
            triggerBlobDownload(doc, blob, deriveDownloadName(descriptor, 'svg'));
          },
          'Export diagram as SVG'
        )
      );
    } else {
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Copy Mermaid',
          'sb-diagram-copy-btn',
          () => {
            copyTextWithFallback(doc, sourceCode);
          },
          'Copy Mermaid source'
        )
      );
    }

    appendSharedActions();
  };

  const renderUltimateActions = () => {
    actionsEl.innerHTML = '';
    appendSharedActions();
    controls?.render(hasEmbedView);
  };

  const renderOfflineFallback = (reason: string) => {
    clearUltimateIframe();
    renderedSvg = '';
    resetView();
    const editableClass = currentCallbacks.onEditSource ? ' is-editable' : '';
    stage.innerHTML = `<div class="sb-diagram-offline sb-diagram-mermaid-offline"><div class="sb-diagram-offline-note">${escapeHtml(reason)}</div><pre class="sb-diagram-source sb-diagram-fallback-code${editableClass}"><code>${escapeHtml(sourceCode)}</code></pre></div>`;
    if (currentCallbacks.onEditSource && typeof stage.querySelector === 'function') {
      const codeEl = stage.querySelector('.sb-diagram-fallback-code') as HTMLElement | null;
      if (codeEl) {
        codeEl.style.cursor = 'pointer';
        codeEl.setAttribute('role', 'button');
        codeEl.setAttribute('tabindex', '0');
        codeEl.setAttribute('title', 'Click to edit Mermaid source');
        codeEl.setAttribute('aria-label', 'Edit Mermaid source');
        const triggerEdit = () => {
          const sel =
            typeof doc.getSelection === 'function'
              ? doc.getSelection()
              : typeof window !== 'undefined' && typeof window.getSelection === 'function'
                ? window.getSelection()
                : null;
          if (sel && sel.toString().length > 0) return;
          currentCallbacks.onEditSource?.();
        };
        codeEl.addEventListener('click', triggerEdit);
        codeEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerEdit();
          }
        });
      }
    }
    renderActions(false);
  };

  const renderRegularMermaid = (seq: number) => {
    clearUltimateIframe();
    const themeMode = currentCallbacks.theme === 'dark' ? 'dark' : 'default';
    const svgCacheKey = `${themeMode}\0${sourceCode}`;
    const cachedSvg = mermaidSvgCache.get(svgCacheKey);
    if (cachedSvg) {
      renderedSvg = cachedSvg;
      stage.innerHTML = renderedSvg;
      resetView();
      renderActions(true);
      return;
    }

    const renderWith = (mermaidApi: MermaidRuntime | null) => {
      if (!mermaidApi) {
        renderOfflineFallback('Mermaid runtime unavailable — showing source');
        return;
      }

      const renderId = `sb-mermaid-${++mermaidRenderSeq}`;
      const sandbox = doc.createElement('div');
      sandbox.setAttribute('aria-hidden', 'true');
      sandbox.style.cssText =
        'position:fixed;left:-99999px;top:0;width:1px;height:1px;overflow:hidden;pointer-events:none;opacity:0;';
      doc.body?.appendChild(sandbox);
      const cleanupSandbox = () => {
        sandbox.remove();
        const stray = doc.getElementById?.(renderId);
        if (stray && !stage.contains(stray)) stray.remove();
        const strayD = doc.getElementById?.(`d${renderId}`);
        if (strayD && !stage.contains(strayD)) strayD.remove();
      };

      try {
        mermaidApi.initialize?.({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: themeMode,
        });
        Promise.resolve(mermaidApi.render(renderId, sourceCode, sandbox))
          .then((res) => {
            cleanupSandbox();
            if (destroyed || seq !== renderSeq) return;
            renderedSvg = res?.svg ?? '';
            if (!renderedSvg) {
              renderOfflineFallback('Mermaid returned empty diagram — showing source');
              return;
            }
            const hasBind = Boolean(res && 'bindFunctions' in res && typeof res.bindFunctions === 'function');
            if (!hasBind && renderedSvg.length <= MAX_CACHED_SVG_CHARS) {
              mermaidSvgCache.set(svgCacheKey, renderedSvg);
            }
            stage.innerHTML = renderedSvg;
            if (hasBind) {
              (res as { bindFunctions: (el: Element) => void }).bindFunctions(stage);
            }
            resetView();
            renderActions(true);
          })
          .catch(() => {
            cleanupSandbox();
            if (destroyed || seq !== renderSeq) return;
            renderOfflineFallback('Mermaid render failed — showing source');
          });
      } catch {
        cleanupSandbox();
        renderOfflineFallback('Mermaid render failed — showing source');
      }
    };

    const existing = getMermaidRuntime();
    if (existing) {
      renderWith(existing);
      return;
    }
    void loadMermaidRuntime().then((mermaidApi) => {
      if (destroyed || seq !== renderSeq) return;
      renderWith(mermaidApi);
    });
  };

  const mountUltimateIframe = (kind: UltimateDiagramKind, html: string) => {
    renderedSvg = '';
    if (viewport.parentNode) {
      viewport.remove();
    }
    if (!ultimateIframe) {
      ultimateIframe = doc.createElement('iframe');
      ultimateIframe.className = 'sb-diagram-iframe sb-diagram-ultimate-iframe';
      // Enforce opaque origin sandbox; never include allow-same-origin.
      ultimateIframe.setAttribute('sandbox', 'allow-scripts allow-downloads');
      ultimateIframe.setAttribute('allow', 'clipboard-write');
      ultimateFrame = connectPreviewFrame(doc, ultimateIframe, () => bridge.onLoad());
      card.appendChild(ultimateIframe);
    }
    ultimateIframe.setAttribute('data-ultimate-kind', kind);
    hasEmbedView = supportsEmbedView(html);
    hideUntilReady(ultimateIframe);
    const hostBg = win?.getComputedStyle?.(card).getPropertyValue('--sb-bg') ?? '';
    ultimateFrame?.set(prepareDiagramSrcdoc(html, doc, hostBg, !callbacks.standalone, true));
    interaction.sync();
    renderUltimateActions();
  };

  const renderCurrent = () => {
    const seq = ++renderSeq;
    const detected = detectUltimateDiagram(sourceCode);
    if (detected.kind) {
      const kind = detected.kind;
      const cleanText = detected.text;
      // Show regular fallback/loading immediately only if we don't already have an iframe mounted.
      if (!ultimateIframe && !getMermaidRuntime()) {
        renderOfflineFallback('Loading interactive diagram…');
      }
      void buildUltimateDiagramHtml(kind, cleanText, {
        title: descriptor.title,
        theme: currentCallbacks.theme,
      })
        .then((built) => {
          if (destroyed || seq !== renderSeq) return;
          mountUltimateIframe(kind, built.html);
        })
        .catch(() => {
          if (destroyed || seq !== renderSeq) return;
          renderRegularMermaid(seq);
        });
      return;
    }

    renderRegularMermaid(seq);
  };

  renderCurrent();

  return {
    isDirty: bridge.isDirty,
    isHosted: bridge.isHosted,
    requestSave: bridge.requestSave,
    pickItemAt(clientX: number, clientY: number): Promise<PickedDiagramItem | null> {
      if (ultimateIframe) {
        return bridge.pickItemAt(clientX, clientY);
      }
      if (!renderedSvg) return Promise.resolve(null);
      const svgEl = (stage.firstElementChild ?? stage.children?.[0] ?? null) as SVGSVGElement | null;
      return Promise.resolve(svgEl ? pickRegularMermaidItemAt(svgEl, clientX, clientY) : null);
    },
    updateContent(nextContent: string) {
      sourceCode = nextContent;
      renderCurrent();
    },
    updateCallbacks(nextCallbacks: DiagramMountCallbacks) {
      currentCallbacks = nextCallbacks;
    },
    getCard() {
      return card;
    },
    getIframe() {
      return ultimateIframe;
    },
    destroy() {
      destroyed = true;
      interaction.destroy();
      fsCtrl?.destroy();
      if (win) {
        win.removeEventListener('message', onMessage);
      }
      viewportRo?.disconnect();
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('pointermove', onPointerMove);
      viewport.removeEventListener('pointerup', onPointerUp);
      viewport.removeEventListener('pointercancel', onPointerUp);
      if (ultimateIframe) {
        ultimateFrame?.destroy();
        ultimateIframe.srcdoc = '';
      }
      renderedSvg = '';
      card.remove();
    },
  };
}

function renderOfflineCardHtml(
  descriptor: DiagramDescriptor,
  content: string | undefined
): string {
  const kindLabel = KIND_LABELS[descriptor.kind];
  const pathText = descriptor.path ?? 'Embedded file';
  const isDrawioSvg =
    descriptor.kind === 'drawio' &&
    Boolean(descriptor.path?.toLowerCase().split(/[?#]/)[0].endsWith('.drawio.svg')) &&
    Boolean(content && /<svg[\s>]/i.test(content));

  const previewHtml = isDrawioSvg && content
    ? `<div class="sb-diagram-offline-preview"><img class="sb-diagram-preview-img" alt="${escapeHtml(
        descriptor.title || kindLabel
      )}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}" /></div>`
    : '';

  const statsText =
    content === undefined
      ? 'File preview unavailable offline'
      : `${content.length} chars · ${content.split(/\r?\n/).length} lines`;

  return [
    '<div class="sb-diagram-offline">',
    `<div class="sb-diagram-offline-header">${escapeHtml(kindLabel)} Diagram</div>`,
    `<div class="sb-diagram-offline-meta"><span>File: ${escapeHtml(pathText)}</span><span>${escapeHtml(
      statsText
    )}</span></div>`,
    previewHtml,
    '<div class="sb-diagram-offline-note">Open in the IDE extension to view and edit this diagram interactively.</div>',
    '</div>',
  ].join('');
}

function mountOfflineDiagram(
  doc: Document,
  card: HTMLElement,
  actionsEl: HTMLElement,
  descriptor: DiagramDescriptor,
  initialContent: string | undefined,
  callbacks: DiagramMountCallbacks
): DiagramMountHandle {
  let currentCallbacks = callbacks;
  const body = doc.createElement('div');
  body.className = 'sb-diagram-offline-wrap';
  body.innerHTML = renderOfflineCardHtml(descriptor, initialContent);

  if (descriptor.path) {
    const relPath = descriptor.path;
    actionsEl.appendChild(
      createActionButton(
        doc,
        'Open in IDE Extension',
        'sb-diagram-open-ide-btn',
        () => {
          currentCallbacks.onOpenSource?.(relPath);
        },
        'Open diagram in IDE Extension'
      )
    );
  }

  card.appendChild(body);
  const interaction = attachDiagramInteraction(doc, card, () => body, { toolbar: actionsEl });

  return {
    isDirty: () => false,
    isHosted: () => false,
    requestSave: () => Promise.resolve(true),
    pickItemAt: () => Promise.resolve(null),
    updateContent(nextContent: string) {
      body.innerHTML = renderOfflineCardHtml(descriptor, nextContent);
      interaction.sync();
    },
    updateCallbacks(nextCallbacks: DiagramMountCallbacks) {
      currentCallbacks = nextCallbacks;
    },
    getCard() {
      return card;
    },
    getIframe() {
      return null;
    },
    destroy() {
      interaction.destroy();
      card.remove();
    },
  };
}

/** Mounts a diagram card into `hostEl` according to its `DiagramDescriptor` kind. */
export function mountDiagramCard(
  hostEl: HTMLElement,
  descriptor: DiagramDescriptor,
  content: string | undefined,
  callbacks: DiagramMountCallbacks = {}
): DiagramMountHandle {
  const doc = hostEl.ownerDocument ?? document;
  const { card, actionsEl } = buildDiagramCardShell(doc, descriptor);
  if (callbacks.standalone) {
    card.classList.add('sb-diagram-standalone');
  }
  if (callbacks.fill && (descriptor.kind === 'html' || descriptor.kind === 'mermaid')) card.classList.add('sb-diagram-fill');

  if (typeof hostEl.replaceChildren === 'function') {
    hostEl.replaceChildren(card);
  } else {
    hostEl.innerHTML = '';
    hostEl.appendChild(card);
  }

  switch (descriptor.kind) {
    case 'html':
      return mountHtmlDiagram(doc, card, actionsEl, descriptor, content, callbacks);
    case 'mermaid':
      return mountMermaidDiagram(doc, card, actionsEl, descriptor, content, callbacks);
    case 'drawio':
    case 'bpmn':
    case 'dmn':
      return mountOfflineDiagram(doc, card, actionsEl, descriptor, content, callbacks);
  }
}
