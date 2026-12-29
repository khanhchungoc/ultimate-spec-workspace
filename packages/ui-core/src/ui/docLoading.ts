import type { StorageAdapter } from '../adapter.ts';
import type { mountCurrentBinaryPreview } from '../previews/previewRouter.ts';
import { getFileBasename } from '../previews/previewTypes.ts';
import { mountDiagramCard, type DiagramMountCallbacks, type DiagramMountHandle } from '../diagrams/diagramRouter.ts';
import type { SpecBlock } from '../markdown/parser.ts';

type PreviewContext = Parameters<typeof mountCurrentBinaryPreview>[1];

const LOADING_CLASS = 'sb-spec-doc-loading';
const SWITCHING_CLASS = 'is-switching';
const DEFAULT_SWITCH_DELAY_MS = 120;

export interface DocLoadingController {
  start(loadSeq: number): void;
  clear(loadSeq?: number): void;
  destroy(): void;
}

/**
 * Manages the document loading spinner: shown immediately when `#sb-doc` is empty,
 * or after a short debounce when switching away from an already-rendered document.
 */
export function createDocLoadingIndicator(
  docEl: HTMLElement,
  delayMs = DEFAULT_SWITCH_DELAY_MS
): DocLoadingController {
  let activeSeq: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loadingEl: HTMLElement | null = null;

  const doc = docEl.ownerDocument ?? document;

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const removeElement = () => {
    loadingEl?.remove?.();
    loadingEl = null;
    docEl.querySelector?.(`.${LOADING_CLASS}`)?.remove();
  };

  const mount = (switching: boolean) => {
    if (!loadingEl) {
      const el = doc.createElement('div');
      el.setAttribute?.('role', 'status');
      el.setAttribute?.('aria-live', 'polite');
      el.innerHTML = '<span class="sb-search-spinner" aria-hidden="true"></span><span>Loading spec…</span>';
      loadingEl = el;
    }
    loadingEl.className = switching ? `${LOADING_CLASS} ${SWITCHING_CLASS}` : LOADING_CLASS;
    if (switching) {
      if (typeof docEl.prepend === 'function') docEl.prepend(loadingEl);
      else docEl.appendChild(loadingEl);
    } else if (!loadingEl.parentElement) {
      docEl.appendChild(loadingEl);
    }
  };

  const hasRenderedContent = () => {
    const raw = docEl.children && typeof (docEl.children as HTMLCollection).item === 'function'
      ? docEl.children
      : docEl.childNodes ?? [];
    return Array.from(raw).some(
      (node) =>
        typeof (node as Element)?.classList?.contains === 'function' &&
        !(node as Element).classList.contains(LOADING_CLASS)
    );
  };

  return {
    start(loadSeq) {
      cancelTimer();
      activeSeq = loadSeq;
      if (!hasRenderedContent()) {
        mount(false);
        return;
      }
      removeElement();
      timer = setTimeout(() => {
        timer = null;
        if (activeSeq !== loadSeq) return;
        mount(true);
      }, delayMs);
    },
    clear(loadSeq) {
      if (loadSeq !== undefined && loadSeq !== activeSeq) return;
      activeSeq = null;
      cancelTimer();
      removeElement();
    },
    destroy() {
      activeSeq = null;
      cancelTimer();
      removeElement();
    },
  };
}

export async function fetchDocOpenBatch(opts: {
  openFile: () => Promise<void>;
  readFile: () => Promise<string>;
  loadReviewedCopy: () => Promise<string | null>;
}): Promise<{ openError: unknown; text?: string; reviewedCopy?: string | null; readFailed: boolean }> {
  const [openOutcome, readOutcome] = await Promise.all([
    opts.openFile().then(
      () => ({ ok: true as const }),
      (err: unknown) => ({ ok: false as const, err })
    ),
    Promise.all([opts.readFile(), opts.loadReviewedCopy()]).then(
      ([text, reviewedCopy]) => ({ ok: true as const, text, reviewedCopy }),
      () => ({ ok: false as const })
    ),
  ]);
  if (!openOutcome.ok) return { openError: openOutcome.err, readFailed: !readOutcome.ok };
  if (!readOutcome.ok) return { openError: null, readFailed: true };
  return {
    openError: null,
    text: readOutcome.text,
    reviewedCopy: readOutcome.reviewedCopy,
    readFailed: false,
  };
}

export function buildBinaryPreviewContext(
  relPath: string,
  adapter: StorageAdapter,
  initialReviewMode: boolean,
  onTableRendered: () => void
): PreviewContext {
  return {
    relativePath: relPath,
    readBinary: () =>
      adapter.readBinary
        ? adapter.readBinary(relPath)
        : Promise.reject(new Error('Binary file reading is not supported by this adapter.')),
    readText: () => (adapter.readTextFile ? adapter.readTextFile(relPath) : adapter.readFile(relPath)),
    getAssetUrl: () => (adapter.getAssetUrl ? adapter.getAssetUrl(relPath) : Promise.resolve('')),
    getFileInfo: () =>
      adapter.getFileInfo
        ? adapter.getFileInfo(relPath)
        : Promise.resolve({ name: getFileBasename(relPath), size: 0, modifiedAt: '' }),
    onOpenExternal: () => {
      if (adapter.openExternal) void adapter.openExternal(relPath);
      else void adapter.openSourceFile?.(relPath);
    },
    onOpenInDefaultTab: adapter.openSourceFile ? () => void adapter.openSourceFile!(relPath, relPath) : undefined,
    initialReviewMode,
    onQuoteFile: (suffix?: string) => {
      const isAnchor = suffix?.startsWith('page=') || suffix?.startsWith('section=') || suffix?.startsWith('slide=');
      const ref = isAnchor ? `@${relPath}#${suffix}` : suffix ? `@${relPath} (Sheet: ${suffix})` : `@${relPath}`;
      void adapter.copyToClipboard(ref, isAnchor ? `${relPath} [${suffix}]` : suffix ? `${relPath} [${suffix}]` : relPath);
    },
    onTableRendered,
  };
}

export function collectDiagramAssetPaths(blocks: readonly SpecBlock[]): {
  diagramPaths: string[];
  embedDiagramPaths: string[];
} {
  const diagramPaths = blocks
    .filter((b) => b.type === 'htmlDiagram' && b.diagramPath)
    .map((b) => b.diagramPath as string);
  const embedDiagramPaths = Array.from(
    new Set(
      blocks
        .filter(
          (b) =>
            b.type === 'diagram' &&
            b.diagram?.source === 'embed' &&
            b.diagram.kind !== 'mermaid' &&
            Boolean(b.diagramPath)
        )
        .map((b) => b.diagramPath as string)
    )
  );
  return { diagramPaths, embedDiagramPaths };
}

export function mountStandaloneMermaidDoc(
  docEl: HTMLElement,
  relPath: string,
  text: string,
  callbacks: DiagramMountCallbacks
): DiagramMountHandle {
  const doc = docEl.ownerDocument ?? document;
  docEl.innerHTML = '';
  const host = doc.createElement('div');
  host.className = 'sb-standalone-diagram-host';
  docEl.appendChild(host);
  return mountDiagramCard(
    host,
    { kind: 'mermaid', source: 'embed', title: getFileBasename(relPath), path: relPath },
    text,
    callbacks
  );
}
