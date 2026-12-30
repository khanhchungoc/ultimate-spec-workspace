import type { DiagramDescriptor } from './classifyDiagram.ts';
import {
  createEmbedControls,
  mountFullscreenControl,
  supportsEmbedView,
  supportsHostActions,
} from './diagramEmbed.ts';
import { attachDiagramInteraction, hideUntilReady } from './diagramInteraction.ts';
import {
  buildDiagramCardShell,
  copyTextWithFallback,
  createActionButton,
  createHostBridge,
  prepareDiagramSrcdoc,
  type DiagramMountCallbacks,
  type DiagramMountHandle,
} from './diagramRouter.ts';
import { connectPreviewFrame, type PreviewFrame } from './htmlPreview.ts';
import { buildUltimateBpmnHtml } from './ultimateDiagram/renderer.ts';

export interface BpmnDiagramEntry {
  descriptor?: DiagramDescriptor;
  title?: string;
  path?: string;
  content?: string;
}

export interface MountBpmnDiagramOptions {
  card?: HTMLElement;
  actionsEl?: HTMLElement;
}

function resolveBpmnDescriptor(entry: BpmnDiagramEntry): DiagramDescriptor {
  if (entry.descriptor) return entry.descriptor;
  return {
    kind: 'bpmn',
    source: 'embed',
    title: entry.title ?? 'BPMN Diagram',
    path: entry.path,
  };
}

function resolveBpmnShell(
  container: HTMLElement,
  doc: Document,
  descriptor: DiagramDescriptor,
  callbacks: DiagramMountCallbacks,
  options: MountBpmnDiagramOptions
): { card: HTMLElement; actionsEl: HTMLElement } {
  if (options.card && options.actionsEl) {
    return { card: options.card, actionsEl: options.actionsEl };
  }
  const shell = buildDiagramCardShell(doc, descriptor);
  if (callbacks.standalone) shell.card.classList.add('sb-diagram-standalone');
  if (callbacks.fill) shell.card.classList.add('sb-diagram-fill');
  if (typeof container.replaceChildren === 'function') {
    container.replaceChildren(shell.card);
  } else {
    container.innerHTML = '';
    container.appendChild(shell.card);
  }
  return shell;
}

function populateBpmnFallbackDom(
  doc: Document,
  fallbackBox: HTMLElement,
  message: string,
  xmlText: string | undefined
): void {
  const wrap = doc.createElement('div');
  wrap.className = 'sb-diagram-offline sb-diagram-bpmn-offline';

  const note = doc.createElement('div');
  note.className = 'sb-diagram-offline-note sb-diagram-bpmn-error';
  note.setAttribute('role', 'alert');
  note.textContent = message;
  wrap.appendChild(note);

  if (xmlText !== undefined) {
    const pre = doc.createElement('pre');
    pre.className = 'sb-diagram-source sb-diagram-fallback-code';
    const code = doc.createElement('code');
    code.textContent = xmlText;
    pre.appendChild(code);
    wrap.appendChild(pre);
  }

  if (typeof fallbackBox.replaceChildren === 'function') {
    fallbackBox.replaceChildren(wrap);
  } else {
    fallbackBox.innerHTML = '';
    fallbackBox.appendChild(wrap);
  }
}

/** Mounts a read-only interactive BPMN 2.0 preview card inside `container`. */
export function mountBpmnDiagram(
  container: HTMLElement,
  entry: BpmnDiagramEntry,
  callbacks: DiagramMountCallbacks = {},
  options: MountBpmnDiagramOptions = {}
): DiagramMountHandle {
  const doc = container.ownerDocument ?? document;
  const descriptor = resolveBpmnDescriptor(entry);
  const { card, actionsEl } = resolveBpmnShell(container, doc, descriptor, callbacks, options);

  let currentCallbacks = callbacks;
  let sourceXml = entry.content;
  let destroyed = false;
  let renderSeq = 0;
  let iframe: HTMLIFrameElement | null = null;
  let frame: PreviewFrame | null = null;
  let hasEmbedView = false;
  let hasHostActions = false;
  let showingError = false;

  const fallbackBox = doc.createElement('div');
  fallbackBox.className = 'sb-diagram-offline-wrap';

  const fsCtrl = callbacks.standalone ? null : mountFullscreenControl(doc, card, false);
  const interaction = attachDiagramInteraction(doc, card, () => iframe ?? fallbackBox, {
    toolbar: actionsEl,
    fitFrame: !callbacks.standalone && !callbacks.fill,
    alwaysInteractive: callbacks.standalone,
    onFrameEscape: () => {
      if (fsCtrl && card.classList.contains('sb-diagram-fullscreen')) fsCtrl.exit('escape');
    },
    onDownloadFile: callbacks.onDownloadFile
      ? (filename, dataUrl) => currentCallbacks.onDownloadFile?.(filename, dataUrl)
      : undefined,
    onCopyText: callbacks.onCopyText ? (text) => currentCallbacks.onCopyText?.(text) : undefined,
  });

  const bridge = createHostBridge({
    mode: 'mermaid',
    getIframe: () => iframe,
    getEmbed: () => controls?.host(hasEmbedView, currentCallbacks.theme) ?? null,
    onHostAction: (action) => controls?.handleHostAction(action),
    validate: () => 'BPMN preview is read-only',
    getSave: () => undefined,
    onSaved: () => {},
    onDirtyChange: (dirty) => currentCallbacks.onDirtyChange?.(dirty),
  });

  const controls = fsCtrl
    ? createEmbedControls(card, {
        actionsEl,
        fullscreen: fsCtrl,
        interaction,
        post: bridge.post,
        canEdit: () => false,
      })
    : null;

  const win = typeof window !== 'undefined' ? window : null;
  const onMessage = bridge.onMessage;
  win?.addEventListener('message', onMessage);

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

  const clearIframe = () => {
    if (frame) {
      frame.destroy();
      frame = null;
    }
    if (iframe) {
      iframe.srcdoc = '';
      iframe.remove();
      iframe = null;
    }
  };

  const showError = (message: string, xmlText: string | undefined) => {
    showingError = true;
    clearIframe();
    hasEmbedView = false;
    hasHostActions = false;
    controls?.render(false);
    actionsEl.innerHTML = '';
    if (xmlText !== undefined) {
      actionsEl.appendChild(
        createActionButton(
          doc,
          'Copy BPMN',
          'sb-diagram-copy-btn',
          () => copyTextWithFallback(doc, xmlText),
          'Copy BPMN XML source'
        )
      );
    }
    if (openSourceButton) actionsEl.appendChild(openSourceButton);
    populateBpmnFallbackDom(doc, fallbackBox, message, xmlText);
    if (!fallbackBox.parentNode) card.appendChild(fallbackBox);
    interaction.sync();
  };

  const showIframe = (html: string) => {
    showingError = false;
    fallbackBox.remove();
    if (!iframe) {
      iframe = doc.createElement('iframe');
      iframe.className = 'sb-diagram-iframe sb-diagram-ultimate-iframe';
      // Enforce opaque origin sandbox; never include allow-same-origin.
      iframe.setAttribute('sandbox', 'allow-scripts allow-downloads');
      iframe.setAttribute('allow', 'clipboard-write');
      frame = connectPreviewFrame(doc, iframe, () => bridge.onLoad());
      card.appendChild(iframe);
    }
    iframe.setAttribute('data-ultimate-kind', 'bpmn');
    hasEmbedView = supportsEmbedView(html);
    hasHostActions = supportsHostActions(html);
    if (!currentCallbacks.standalone) hideUntilReady(iframe);
    const hostBg = win?.getComputedStyle?.(card).getPropertyValue('--sb-bg') ?? '';
    frame?.set(prepareDiagramSrcdoc(html, doc, hostBg, !currentCallbacks.standalone, true));
    interaction.sync();
    actionsEl.innerHTML = '';
    if (openSourceButton) actionsEl.appendChild(openSourceButton);
    controls?.render(hasEmbedView, hasHostActions);
  };

  const renderCurrent = () => {
    const seq = ++renderSeq;
    if (sourceXml === undefined) {
      showError('BPMN diagram content is missing.', undefined);
      return;
    }
    const xmlSnapshot = sourceXml;
    void buildUltimateBpmnHtml(xmlSnapshot, {
      title: descriptor.title,
      theme: currentCallbacks.theme,
    })
      .then((built) => {
        if (destroyed || seq !== renderSeq) return;
        showIframe(built.html);
      })
      .catch((err) => {
        if (destroyed || seq !== renderSeq) return;
        const msg = err instanceof Error && err.message ? err.message : 'Unable to render BPMN diagram.';
        showError(msg, xmlSnapshot);
      });
  };

  const setTheme = (theme: 'light' | 'dark') => {
    currentCallbacks = { ...currentCallbacks, theme };
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage({ type: 'set-theme', theme }, '*');
    } else if (!showingError && sourceXml !== undefined) {
      renderCurrent();
    }
  };

  renderCurrent();

  return {
    isDirty: () => false,
    isHosted: bridge.isHosted,
    requestSave: () => Promise.resolve(true),
    pickItemAt: (clientX: number, clientY: number) =>
      iframe ? bridge.pickItemAt(clientX, clientY) : Promise.resolve(null),
    updateContent(nextXml: string) {
      sourceXml = nextXml;
      renderCurrent();
    },
    updateCallbacks(nextCallbacks: DiagramMountCallbacks) {
      const prevTheme = currentCallbacks.theme;
      currentCallbacks = nextCallbacks;
      if (nextCallbacks.theme && nextCallbacks.theme !== prevTheme) {
        setTheme(nextCallbacks.theme);
      }
    },
    setTheme,
    getCard() {
      return card;
    },
    getIframe() {
      return iframe;
    },
    destroy() {
      destroyed = true;
      interaction.destroy();
      fsCtrl?.destroy();
      win?.removeEventListener('message', onMessage);
      clearIframe();
      card.remove();
    },
  };
}
