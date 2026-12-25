import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mountPdfDocument,
  startPdfWorker,
  type PdfDocument,
  type PdfPage,
  type PdfRenderTask,
} from '../src/previews/pdfPreview.ts';
import type { PreviewContext } from '../src/previews/previewTypes.ts';

function createSimpleDoc() {
  class SimpleEl {
    tagName: string;
    ownerDocument: any;
    children: SimpleEl[] = [];
    parentNode: SimpleEl | null = null;
    attributes = new Map<string, string>();
    listeners = new Map<string, Array<(ev: any) => void>>();
    style: Record<string, string> = {};
    className = '';
    type = '';
    title = '';
    width = 0;
    height = 0;
    private _text = '';
    private _html = '';

    constructor(tagName: string, doc: any) {
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = doc;
    }
    get textContent(): string {
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v: string) {
      this._text = v;
      this.children = [];
    }
    get innerHTML(): string {
      return this._html;
    }
    set innerHTML(v: string) {
      this._html = v;
      this.children = [];
    }
    setAttribute(k: string, v: string) {
      this.attributes.set(k, v);
    }
    getAttribute(k: string) {
      return this.attributes.get(k) ?? null;
    }
    appendChild(child: SimpleEl) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    addEventListener(type: string, cb: (ev: any) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    getContext(_kind: string) {
      return {};
    }
    querySelectorAll(sel: string): SimpleEl[] {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      const tag = !cls ? sel.toUpperCase() : '';
      const out: SimpleEl[] = [];
      const walk = (el: SimpleEl) => {
        for (const c of el.children) {
          if ((cls && c.className.split(/\s+/).includes(cls)) || (tag && c.tagName === tag)) {
            out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  }

  const doc: any = {
    defaultView: null,
    createElement(tag: string) {
      return new SimpleEl(tag, doc);
    },
  };
  return doc;
}

function createPreviewContext(): PreviewContext {
  return {
    relativePath: 'docs/architecture.pdf',
    readBinary: async () => new Uint8Array(),
    readText: async () => '',
    getAssetUrl: async () => '',
    getFileInfo: async () => ({ name: 'architecture.pdf', size: 2048, modifiedAt: '2026-01-01T00:00:00Z' }),
    onOpenExternal: () => {},
  };
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

test('mountPdfDocument renders only initial pages lazily with IntersectionObserver and cleans up on destroy', async () => {
  const originalIO = globalThis.IntersectionObserver;
  const observerState: {
    callback: ((entries: Array<{ isIntersecting: boolean; target: Element }>) => void) | null;
    options: IntersectionObserverInit | undefined;
  } = {
    callback: null,
    options: undefined,
  };
  const observedTargets = new Set<Element>();
  let disconnected = 0;

  class MockIntersectionObserver {
    constructor(
      cb: (entries: Array<{ isIntersecting: boolean; target: Element }>) => void,
      options?: IntersectionObserverInit
    ) {
      observerState.callback = cb;
      observerState.options = options;
    }
    observe(target: Element) {
      observedTargets.add(target);
    }
    unobserve(target: Element) {
      observedTargets.delete(target);
    }
    disconnect() {
      disconnected++;
      observedTargets.clear();
    }
  }

  (globalThis as any).IntersectionObserver = MockIntersectionObserver;

  try {
    const doc = createSimpleDoc();
    const container = doc.createElement('div');
    const requestedPages: number[] = [];
    const renderedPages: number[] = [];
    const cleanedPages: number[] = [];
    let pdfDestroyCalls = 0;

    const pdf: PdfDocument = {
      numPages: 6,
      getPage: async (pageNumber: number): Promise<PdfPage> => {
        requestedPages.push(pageNumber);
        return {
          getViewport: ({ scale }) => ({ width: 400 * scale, height: 600 * scale }),
          render: (): PdfRenderTask => {
            renderedPages.push(pageNumber);
            return { promise: Promise.resolve(), cancel: () => {} };
          },
          cleanup: () => {
            cleanedPages.push(pageNumber);
          },
        };
      },
      destroy: async () => {
        pdfDestroyCalls++;
      },
    };

    const handle = mountPdfDocument(container, createPreviewContext(), pdf, { size: 2048 });

    // Handle returns synchronously with placeholder slots for all 6 pages before canvases finish rendering.
    const slots = container.querySelectorAll('.sb-pdf-page-slot');
    assert.equal(slots.length, 6);
    assert.deepEqual(
      slots.map((slot: any) => slot.getAttribute('data-page')),
      ['1', '2', '3', '4', '5', '6']
    );
    assert.equal(observerState.options?.rootMargin, '400px');
    assert.equal(observedTargets.size, 4); // Pages 3..6 observed lazily

    await flushMicrotasks();

    // Only eager pages 1-2 rendered; pages 3-6 remain unrendered.
    assert.deepEqual(requestedPages, [1, 2]);
    assert.deepEqual(renderedPages, [1, 2]);
    assert.deepEqual(cleanedPages, [1, 2]);
    assert.equal(container.querySelectorAll('canvas').length, 2);

    // Non-intersecting entry does nothing.
    observerState.callback?.([{ isIntersecting: false, target: slots[4] }]);
    await flushMicrotasks();
    assert.deepEqual(renderedPages, [1, 2]);

    // Scrolling page 5 into view renders only page 5.
    observerState.callback?.([{ isIntersecting: true, target: slots[4] }]);
    await flushMicrotasks();
    assert.deepEqual(requestedPages, [1, 2, 5]);
    assert.deepEqual(renderedPages, [1, 2, 5]);
    assert.deepEqual(cleanedPages, [1, 2, 5]);
    assert.equal(container.querySelectorAll('canvas').length, 3);

    // The page is only the drawing: no page strip, card, or buttons.
    assert.equal(slots[4].children.length, 1);
    assert.equal(slots[4].children[0].getAttribute('aria-label'), 'Page 5');
    assert.equal(container.querySelectorAll('button').length, 0);

    // Scrolling page 5 away frees its canvas; scrolling back draws it again.
    assert.equal(observedTargets.has(slots[4]), true);
    observerState.callback?.([{ isIntersecting: false, target: slots[4] }]);
    assert.equal(container.querySelectorAll('canvas').length, 2);
    observerState.callback?.([{ isIntersecting: true, target: slots[4] }]);
    await flushMicrotasks();
    assert.deepEqual(renderedPages, [1, 2, 5, 5]);
    assert.equal(container.querySelectorAll('canvas').length, 3);

    // Destroy disconnects observer, destroys PDF document once, and clears container.
    handle.destroy();
    handle.destroy();
    assert.equal(disconnected, 1);
    assert.equal(pdfDestroyCalls, 1);
    assert.equal(container.innerHTML, '');
  } finally {
    (globalThis as any).IntersectionObserver = originalIO;
  }
});

test('mountPdfDocument cancels in-flight render and stops remaining pages when destroyed mid-render', async () => {
  const originalIO = globalThis.IntersectionObserver;
  (globalThis as any).IntersectionObserver = undefined;

  try {
    const doc = createSimpleDoc();
    const container = doc.createElement('div');
    const requestedPages: number[] = [];
    const cancelledPages: number[] = [];
    const cleanedPages: number[] = [];
    let pdfDestroyCalls = 0;

    let resolveStarted!: () => void;
    const page1RenderStarted = new Promise<void>((r) => {
      resolveStarted = r;
    });
    let rejectPage1Render: ((err: Error) => void) | null = null;

    const pdf: PdfDocument = {
      numPages: 5,
      getPage: async (pageNumber: number): Promise<PdfPage> => {
        requestedPages.push(pageNumber);
        return {
          getViewport: ({ scale }) => ({ width: 300 * scale, height: 500 * scale }),
          render: (): PdfRenderTask => {
            if (pageNumber === 1) {
              resolveStarted();
              return {
                promise: new Promise<void>((_resolve, reject) => {
                  rejectPage1Render = reject;
                }),
                cancel: () => {
                  cancelledPages.push(pageNumber);
                  rejectPage1Render?.(new Error('RenderingCancelledException'));
                },
              };
            }
            return { promise: Promise.resolve(), cancel: () => cancelledPages.push(pageNumber) };
          },
          cleanup: () => {
            cleanedPages.push(pageNumber);
          },
        };
      },
      destroy: async () => {
        pdfDestroyCalls++;
        throw new Error('worker already terminated');
      },
    };

    const handle = mountPdfDocument(container, createPreviewContext(), pdf, { size: 4096 });
    await page1RenderStarted;
    handle.destroy();
    await flushMicrotasks(10);

    assert.deepEqual(requestedPages, [1]);
    assert.deepEqual(cancelledPages, [1]);
    assert.deepEqual(cleanedPages, [1]);
    assert.equal(pdfDestroyCalls, 1);
    assert.equal(container.innerHTML, '');
  } finally {
    (globalThis as any).IntersectionObserver = originalIO;
  }
});

test('mountPdfDocument puts a text layer over each drawn page, fits it to the panel, and keeps selected pages', async () => {
  const originalIO = globalThis.IntersectionObserver;
  let onIntersect!: (entries: Array<{ isIntersecting: boolean; target: unknown }>) => void;
  let onResize!: () => void;
  (globalThis as any).IntersectionObserver = class {
    constructor(cb: typeof onIntersect) {
      onIntersect = cb;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    const doc = createSimpleDoc();
    let resizeStopped = 0;
    let selected: unknown = null;
    doc.defaultView = {
      ResizeObserver: class {
        constructor(cb: () => void) {
          onResize = cb;
        }
        observe() {}
        disconnect() {
          resizeStopped++;
        }
      },
    };
    doc.getSelection = () => ({ containsNode: (node: unknown) => node === selected });
    const container = doc.createElement('div');
    const scales: Record<number, string> = {};
    const cancelled: number[] = [];
    let made = 0;
    const pdf: PdfDocument = {
      numPages: 2,
      getPage: async () => ({
        getViewport: ({ scale }) => ({ width: 400 * scale, height: 600 * scale }),
        render: () => ({ promise: Promise.resolve() }),
      }),
    };
    const handle = mountPdfDocument(container, createPreviewContext(), pdf, undefined, () => {
      const id = ++made;
      const div = doc.createElement('div');
      div.className = 'textLayer';
      div.style = { setProperty: (name: string, value: string) => name === '--total-scale-factor' && (scales[id] = value) };
      return {
        div,
        // Page 2 has unreadable text: its drawing must stay.
        render: () => (id === 2 ? Promise.reject(new Error('bad text')) : Promise.resolve()),
        cancel: () => cancelled.push(id),
      };
    });
    const slots = container.querySelectorAll('.sb-pdf-page-slot');
    for (const slot of slots) slot.clientWidth = 800;
    await flushMicrotasks(20);

    assert.equal(container.querySelectorAll('.textLayer').length, 2);
    assert.equal(container.querySelectorAll('canvas').length, 2);
    assert.deepEqual(scales, { 1: '2', 2: '2' });

    for (const slot of slots) slot.clientWidth = 600;
    onResize();
    assert.deepEqual(scales, { 1: '1.5', 2: '1.5' });

    // Scrolled away: the page in the selection stays, the other one is released.
    selected = slots[0];
    onIntersect(slots.map((target: unknown) => ({ isIntersecting: false, target })));
    assert.deepEqual(cancelled, [2]);
    assert.equal(slots[0].children.length, 2);
    assert.equal(slots[1].children.length, 0);

    handle.destroy();
    assert.deepEqual(cancelled, [2, 1]);
    assert.equal(resizeStopped, 1);
  } finally {
    (globalThis as any).IntersectionObserver = originalIO;
  }
});

test('startPdfWorker runs fetched code from a blob and gives up cleanly when the worker cannot start', async () => {
  const original = { fetch: globalThis.fetch, Worker: (globalThis as any).Worker };
  let outcome: 'message' | 'error' = 'message';
  const urls: string[] = [];
  let terminated = 0;
  (globalThis as any).Worker = class extends EventTarget {
    constructor(url: string) {
      super();
      urls.push(url);
      setTimeout(() => this.dispatchEvent(new Event(outcome)));
    }
    terminate() {
      terminated++;
    }
  };
  try {
    globalThis.fetch = (async () => new Response('/* worker */')) as typeof fetch;
    assert.ok(await startPdfWorker('https://host/pdf.worker.min.mjs'));
    assert.match(urls[0], /^blob:/);
    assert.equal(terminated, 0);

    outcome = 'error';
    assert.equal(await startPdfWorker('https://host/pdf.worker.min.mjs'), null);
    assert.equal(terminated, 1);

    globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
    assert.equal(await startPdfWorker('https://host/pdf.worker.min.mjs'), null);
    assert.equal(urls.length, 2);
  } finally {
    globalThis.fetch = original.fetch;
    (globalThis as any).Worker = original.Worker;
  }
});
