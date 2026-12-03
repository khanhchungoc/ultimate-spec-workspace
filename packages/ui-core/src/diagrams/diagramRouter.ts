import { escapeHtml } from '../markdown/renderer.ts';
import {
  attachDiagramInteraction,
  hideUntilReady,
  injectDiagramHostScript,
} from './diagramInteraction.ts';
import {
  buildUltimateDiagramHtml,
  detectUltimateDiagram,
  type UltimateDiagramKind,
} from './ultimateDiagram/renderer.ts';

export type DiagramKind = 'html' | 'mermaid' | 'drawio' | 'bpmn' | 'dmn';

export interface DiagramDescriptor {
  kind: DiagramKind;
  source: 'fence' | 'embed';
  title: string;
  path?: string;
  code?: string;
}

export interface DiagramMountCallbacks {
  onOpenSource?: (relPath: string) => void;
  onSaveHtmlDiagram?: (relPath: string, html: string) => void;
  onSaveMermaidDiagram?: (mermaid: string) => void;
  onQuoteDiagram?: (relPath: string, title: string) => void;
  onEditSource?: () => void;
  theme?: 'light' | 'dark';
  standalone?: boolean;
}

export function isMermaidFile(relativePath: string): boolean {
  const clean = relativePath.split(/[?#]/)[0].toLowerCase();
  return clean.endsWith('.mmd') || clean.endsWith('.mermaid');
}

export interface DiagramMountHandle {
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
    code: string
  ) => Promise<{ svg: string; bindFunctions?: (el: Element) => void }> | { svg: string };
}

// Match compound extensions like .drawio.svg before shorter suffixes.
const EMBED_EXTENSIONS: ReadonlyArray<readonly [string, DiagramKind]> = [
  ['.drawio.svg', 'drawio'],
  ['.drawio', 'drawio'],
  ['.dio', 'drawio'],
  ['.html', 'html'],
  ['.mermaid', 'mermaid'],
  ['.mmd', 'mermaid'],
  ['.bpmn', 'bpmn'],
  ['.dmn', 'dmn'],
];

const KIND_LABELS: Record<DiagramKind, string> = {
  html: 'HTML',
  mermaid: 'Mermaid',
  drawio: 'Draw.io',
  bpmn: 'BPMN',
  dmn: 'DMN',
};

let mermaidRenderSeq = 0;

function stripTargetDecorators(rawTarget: string): string {
  let target = rawTarget.trim();
  if (target.startsWith('<') && target.endsWith('>')) {
    target = target.slice(1, -1).trim();
  }
  const titleMatch = target.match(/^(.*?)\s+(?:"[^"]*"|'[^']*')$/);
  if (titleMatch) {
    target = titleMatch[1].trim();
  }
  return target;
}

/** Classifies a single-line Markdown image embed into a supported diagram descriptor. */
export function classifyDiagramEmbed(rawParagraph: string): DiagramDescriptor | null {
  const trimmed = rawParagraph.trim();
  const match = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if (!match) return null;

  const title = match[1].trim();
  const path = stripTargetDecorators(match[2]);
  if (!path) return null;

  const cleanPath = path.split(/[?#]/)[0].toLowerCase();
  for (const [ext, kind] of EMBED_EXTENSIONS) {
    if (cleanPath.endsWith(ext)) {
      return {
        kind,
        source: 'embed',
        title,
        path,
      };
    }
  }

  return null;
}

/** Classifies a fenced code block language into a diagram descriptor when supported. */
export function classifyDiagramFence(lang: string | undefined, value: string): DiagramDescriptor | null {
  const normalized = (lang ?? '').trim().toLowerCase();
  if (normalized === 'mermaid' || normalized === 'mmd') {
    return {
      kind: 'mermaid',
      source: 'fence',
      title: 'Mermaid Diagram',
      code: value,
    };
  }
  return null;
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
  toggle: () => void;
  destroy: () => void;
}

function setupFullscreenControl(
  doc: Document,
  card: HTMLElement,
  fsBtn?: HTMLButtonElement
): FullscreenController {
  let nativeFsActive = false;

  const syncUi = (isFs: boolean) => {
    if (!fsBtn) return;
    const label = isFs ? 'Exit Fullscreen' : 'Fullscreen';
    fsBtn.textContent = label;
    fsBtn.setAttribute('aria-label', label);
    fsBtn.setAttribute('aria-pressed', String(isFs));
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

  const enter = () => {
    card.classList.add('sb-diagram-fullscreen');
    syncUi(true);
    if (typeof card.requestFullscreen === 'function') {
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

  syncUi(false);

  return {
    toggle,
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

function exportSvgToPng(doc: Document, svgMarkup: string, filename: string): void {
  try {
    if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return;
    }
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = doc.createElement('canvas');
        const width = img.naturalWidth || img.width || 800;
        const height = img.naturalHeight || img.height || 600;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((pngBlob) => {
              if (pngBlob) triggerBlobDownload(doc, pngBlob, filename);
              URL.revokeObjectURL(url);
            }, 'image/png');
            return;
          }
        }
      } catch {
        // Ignore export failures in restricted environments.
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch {
    // Fallback cleanly in non-browser environments.
  }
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

function deriveDownloadName(descriptor: DiagramDescriptor, ext: 'svg' | 'png'): string {
  const base = (descriptor.path ?? descriptor.title ?? 'diagram')
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-');
  return `${base || 'diagram'}.${ext}`;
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
  const iframe = doc.createElement('iframe');
  iframe.className = 'sb-diagram-iframe';
  // Enforce opaque origin sandbox; never include allow-same-origin.
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.srcdoc = injectDiagramHostScript(initialContent ?? '');
  hideUntilReady(iframe);

  const fsBtn = createActionButton(doc, 'Fullscreen', 'sb-diagram-fullscreen-btn', () => {
    fsCtrl.toggle();
  });
  const fsCtrl = setupFullscreenControl(doc, card, fsBtn);
  actionsEl.appendChild(fsBtn);

  if (descriptor.path) {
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

  actionsEl.appendChild(
    createActionButton(
      doc,
      'Export PNG',
      'sb-diagram-export-png-btn',
      () => {
        try {
          iframe.contentWindow?.postMessage({ type: 'export-png' }, '*');
        } catch {
          // Clean no-op fallback if cross-frame messaging is unavailable.
        }
      },
      'Export diagram as PNG'
    )
  );

  actionsEl.appendChild(
    createActionButton(
      doc,
      'Quote',
      'sb-diagram-quote-btn',
      () => {
        currentCallbacks.onQuoteDiagram?.(
          descriptor.path ?? '',
          descriptor.title || descriptor.path || 'HTML Diagram'
        );
      },
      'Quote diagram reference'
    )
  );

  card.appendChild(iframe);
  const interaction = attachDiagramInteraction(doc, card, () => iframe, { toolbar: actionsEl });

  const onMessage = (event: MessageEvent) => {
    const msg = event.data as { type?: string; html?: unknown } | null;
    if (
      msg &&
      msg.type === 'save-html-diagram' &&
      descriptor.path &&
      event.source === iframe.contentWindow
    ) {
      currentCallbacks.onSaveHtmlDiagram?.(descriptor.path, String(msg.html ?? ''));
    }
  };

  const win = typeof window !== 'undefined' ? window : null;
  if (win && descriptor.path) {
    win.addEventListener('message', onMessage);
  }

  return {
    updateContent(nextContent: string) {
      hideUntilReady(iframe);
      iframe.srcdoc = injectDiagramHostScript(nextContent);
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
      interaction.destroy();
      fsCtrl.destroy();
      if (win && descriptor.path) {
        win.removeEventListener('message', onMessage);
      }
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

  let scale = 1;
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

  const fsCtrl = setupFullscreenControl(doc, card);
  const interaction = attachDiagramInteraction(doc, card, () => ultimateIframe ?? viewport, { toolbar: actionsEl });

  const win = typeof window !== 'undefined' ? window : null;
  const onMessage = (event: MessageEvent) => {
    const msg = event.data as { type?: string; mermaid?: unknown } | null;
    if (
      msg &&
      msg.type === 'save-mermaid-diagram' &&
      ultimateIframe &&
      event.source === ultimateIframe.contentWindow
    ) {
      const nextMermaid = String(msg.mermaid ?? '');
      sourceCode = nextMermaid;
      currentCallbacks.onSaveMermaidDiagram?.(nextMermaid);
    }
  };
  if (win) {
    win.addEventListener('message', onMessage);
  }

  const applyTransform = () => {
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    stage.style.transformOrigin = '0 0';
  };

  const setZoom = (nextScale: number) => {
    scale = Math.min(4, Math.max(0.25, Number(nextScale.toFixed(2))));
    applyTransform();
  };

  const resetView = () => {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  };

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

  const appendSharedActions = (opts: { includeFullscreen?: boolean; includeExportPng?: boolean } = {}) => {
    if (opts.includeFullscreen) {
      const fsBtn = createActionButton(doc, 'Fullscreen', 'sb-diagram-fullscreen-btn', () => {
        fsCtrl.toggle();
      });
      actionsEl.appendChild(fsBtn);
    }

    if (opts.includeExportPng && ultimateIframe) {
      const targetIframe = ultimateIframe;
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Export PNG',
          'sb-diagram-export-png-btn',
          () => {
            try {
              targetIframe.contentWindow?.postMessage({ type: 'export-png' }, '*');
            } catch {
              // Clean no-op fallback if cross-frame messaging is unavailable.
            }
          },
          'Export diagram as PNG'
        )
      );
    }

    if (currentCallbacks.onEditSource) {
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Edit Source',
          'sb-diagram-edit-btn',
          () => {
            currentCallbacks.onEditSource?.();
          },
          'Edit Mermaid source'
        )
      );
    }

    if (descriptor.path) {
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

    if (currentCallbacks.onQuoteDiagram) {
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Quote',
          'sb-diagram-quote-btn',
          () => {
            currentCallbacks.onQuoteDiagram?.(
              descriptor.path ?? '',
              descriptor.title || descriptor.path || 'Mermaid Diagram'
            );
          },
          'Quote diagram reference'
        )
      );
    }
  };

  const renderActions = (hasSvg: boolean) => {
    actionsEl.innerHTML = '';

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
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Export PNG',
          'sb-diagram-export-png-btn',
          () => {
            if (!renderedSvg) return;
            exportSvgToPng(doc, renderedSvg, deriveDownloadName(descriptor, 'png'));
          },
          'Export diagram as PNG'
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
    appendSharedActions({ includeFullscreen: true, includeExportPng: true });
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
    const mermaidApi = getMermaidRuntime();
    if (!mermaidApi) {
      renderOfflineFallback('Mermaid runtime unavailable — showing source');
      return;
    }

    try {
      mermaidApi.initialize?.({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: currentCallbacks.theme === 'dark' ? 'dark' : 'default',
      });
      const renderId = `sb-mermaid-${++mermaidRenderSeq}`;
      Promise.resolve(mermaidApi.render(renderId, sourceCode))
        .then((res) => {
          if (destroyed || seq !== renderSeq) return;
          renderedSvg = res?.svg ?? '';
          if (!renderedSvg) {
            renderOfflineFallback('Mermaid returned empty diagram — showing source');
            return;
          }
          stage.innerHTML = renderedSvg;
          if (res && 'bindFunctions' in res && typeof res.bindFunctions === 'function') {
            res.bindFunctions(stage);
          }
          applyTransform();
          renderActions(true);
        })
        .catch(() => {
          if (destroyed || seq !== renderSeq) return;
          renderOfflineFallback('Mermaid render failed — showing source');
        });
    } catch {
      renderOfflineFallback('Mermaid render failed — showing source');
    }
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
      ultimateIframe.setAttribute('sandbox', 'allow-scripts');
      card.appendChild(ultimateIframe);
    }
    ultimateIframe.setAttribute('data-ultimate-kind', kind);
    hideUntilReady(ultimateIframe);
    const hostBg = win?.getComputedStyle?.(card).getPropertyValue('--sb-bg') ?? '';
    ultimateIframe.srcdoc = injectDiagramHostScript(html, hostBg);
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
      fsCtrl.destroy();
      if (win) {
        win.removeEventListener('message', onMessage);
      }
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('pointermove', onPointerMove);
      viewport.removeEventListener('pointerup', onPointerUp);
      viewport.removeEventListener('pointercancel', onPointerUp);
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

  actionsEl.appendChild(
    createActionButton(
      doc,
      'Quote',
      'sb-diagram-quote-btn',
      () => {
        currentCallbacks.onQuoteDiagram?.(
          descriptor.path ?? '',
          descriptor.title || descriptor.path || `${KIND_LABELS[descriptor.kind]} Diagram`
        );
      },
      'Quote diagram reference'
    )
  );

  card.appendChild(body);
  const interaction = attachDiagramInteraction(doc, card, () => body, { toolbar: actionsEl });

  return {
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
