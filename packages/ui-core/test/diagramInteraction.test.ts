import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  attachDiagramInteraction,
  centerOffset,
  dataUrlToBlob,
  DEFAULT_DIAGRAM_ZOOM,
  getDocumentNonce,
  scaledContentHeight,
  INITIAL_FOCUS_STATE,
  iframeFitHeight,
  iframeFitSize,
  injectDiagramHostScript,
  maxDiagramFrameHeight,
  nextFocusState,
  type DiagramFocusEvent,
} from '../src/diagrams/diagramInteraction.ts';

const run = (...events: DiagramFocusEvent[]) =>
  events.reduce(nextFocusState, INITIAL_FOCUS_STATE);

test('starts inactive and activates on click', () => {
  assert.equal(INITIAL_FOCUS_STATE.active, false);
  assert.equal(run('pointer-enter', 'activate').active, true);
});

test('deactivates on outside click and Esc', () => {
  assert.equal(run('pointer-enter', 'activate', 'outside-click').active, false);
  assert.equal(run('pointer-enter', 'activate', 'escape').active, false);
});

test('stays active while pointer leaves but focus remains inside', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave').active, true);
});

test('deactivates when pointer left and focus moved elsewhere', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave', 'focus-out').active, false);
});

test('stays active while pointer is inside and focus moves', () => {
  assert.equal(run('pointer-enter', 'activate', 'focus-out').active, true);
});

test('never deactivates mid-drag, then releases after drag ends', () => {
  const s = run('pointer-enter', 'activate', 'drag-start', 'outside-click', 'pointer-leave');
  assert.equal(s.active, true);
  assert.equal(nextFocusState(s, 'drag-end').active, false);
});

test('injectDiagramHostScript inserts before the last closing body tag', () => {
  const out = injectDiagramHostScript('<html><body><p>x</p></body></html>');
  assert.match(out, /<p>x<\/p><script data-sb-host-script>[\s\S]*<\/script><\/body><\/html>$/);
  assert.ok(out.includes('btn-present'));
});

test('injectDiagramHostScript removes the exit toast right after the automatic Present switch', () => {
  const out = injectDiagramHostScript('<body></body>');
  assert.match(out, /b\.click\(\);document\.querySelectorAll\('\.toast'\)\.forEach\(function\(n\)\{n\.remove\(\);\}\)/);
});

test('injectDiagramHostScript appends when there is no body tag', () => {
  assert.ok(injectDiagramHostScript('<svg></svg>').startsWith('<svg></svg><script'));
});

test('standalone frames keep editor mode while embedded frames enter Present mode', () => {
  for (const [startInPresentation, expectedClicks] of [[false, 0], [true, 1]] as const) {
    let clicks = 0;
    const messages: unknown[] = [];
    const output = injectDiagramHostScript('<body></body>', null, startInPresentation);
    const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(script);
    runInNewContext(script, {
      document: {
        readyState: 'complete',
        body: { classList: { contains: () => false } },
        getElementById: (id: string) => id === 'btn-present' ? { click: () => clicks++ } : null,
        querySelectorAll: () => [],
      },
      window: { parent: { postMessage: (message: unknown) => messages.push(message) } },
      addEventListener: () => {},
      requestAnimationFrame: (callback: () => void) => callback(),
      setTimeout: (callback: () => void) => callback(),
    });
    assert.equal(clicks, expectedClicks);
    assert.equal(messages.some((message) => (message as { type: string }).type === 'sb-diagram-ready'), true);
  }
});

test('the automatic Present switch plays no animation, so the frame shows without a wait', () => {
  for (const [settled, readyBeforeTimers] of [['1', true], [undefined, false]] as const) {
    const dataset: Record<string, string> = settled ? { diagramSettled: settled } : {};
    const timers: Array<() => void> = [];
    const sent: string[] = [];
    let markAtClick: string | undefined = 'no click';
    const script = injectDiagramHostScript('<body></body>').match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)![1];
    runInNewContext(script, {
      document: {
        readyState: 'complete',
        documentElement: { dataset },
        body: { classList: { contains: () => false } },
        getElementById: (id: string) => (id === 'btn-present' ? { click: () => (markAtClick = dataset.diagramSettled) } : null),
        querySelectorAll: () => [],
      },
      window: { parent: { postMessage: (message: { type: string }) => sent.push(message.type) } },
      addEventListener: () => {},
      requestAnimationFrame: (callback: () => void) => callback(),
      setTimeout: (callback: () => void) => timers.push(callback),
    });
    assert.equal(markAtClick, undefined);
    assert.equal(sent.includes('sb-diagram-ready'), readyBeforeTimers);
    timers.forEach((run) => run());
    assert.deepEqual(sent.filter((type) => type === 'sb-diagram-ready'), ['sb-diagram-ready']);
    assert.equal(dataset.diagramSettled, settled, 'later animations of the user play');
  }
});

test('attachDiagramInteraction toggles selection classes and floating toolbar on click, outside click, and Escape', () => {
  class MiniClassList {
    private set = new Set<string>();
    add(...tokens: string[]) { for (const t of tokens) this.set.add(t); }
    remove(...tokens: string[]) { for (const t of tokens) this.set.delete(t); }
    toggle(token: string, force?: boolean) {
      if (force === true) { this.set.add(token); return true; }
      if (force === false) { this.set.delete(token); return false; }
      if (this.set.has(token)) { this.set.delete(token); return false; }
      this.set.add(token); return true;
    }
    contains(token: string) { return this.set.has(token); }
  }
  class MiniEl {
    tagName: string;
    children: MiniEl[] = [];
    parentNode: MiniEl | null = null;
    classList = new MiniClassList();
    style: Record<string, string> = {};
    hidden = false;
    tabIndex = 0;
    textContent = '';
    private _className = '';
    private listeners = new Map<string, Array<(e: unknown) => void>>();
    constructor(tag: string) { this.tagName = tag.toUpperCase(); }
    get className() { return this._className; }
    set className(v: string) {
      this._className = v;
      for (const t of v.split(/\s+/).filter(Boolean)) this.classList.add(t);
    }
    setAttribute() {}
    appendChild(c: MiniEl) { c.parentNode = this; this.children.push(c); return c; }
    contains(node: unknown): boolean {
      return this === node || this.children.some((c) => c.contains(node));
    }
    focus() {}
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
    }
    dispatch(type: string, ev: Record<string, unknown> = {}) {
      for (const fn of this.listeners.get(type) ?? []) fn({ preventDefault: () => {}, ...ev });
    }
  }
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const mockDoc = {
    defaultView: null,
    createElement: (tag: string) => new MiniEl(tag),
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      docListeners.set(type, (docListeners.get(type) ?? []).filter((f) => f !== fn));
    },
  };
  const dispatchDoc = (type: string, ev: Record<string, unknown> = {}) => {
    for (const fn of docListeners.get(type) ?? []) fn({ preventDefault: () => {}, ...ev });
  };

  const card = new MiniEl('div');
  const toolbar = new MiniEl('div');
  toolbar.className = 'sb-diagram-floating-toolbar';
  const target = new MiniEl('div');
  const outside = new MiniEl('p');
  card.appendChild(toolbar);
  card.appendChild(target);

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => target as unknown as HTMLElement,
    { toolbar: toolbar as unknown as HTMLElement }
  );

  assert.equal(toolbar.hidden, true);
  assert.equal(card.classList.contains('is-diagram-active'), false);
  assert.equal(card.classList.contains('is-diagram-selected'), false);

  const shield = card.children.find((c) => c.classList.contains('sb-diagram-shield'));
  assert.ok(shield);
  shield.dispatch('click');

  assert.equal(interaction.isActive(), true);
  assert.equal(toolbar.hidden, false);
  assert.equal(toolbar.classList.contains('is-visible'), true);
  assert.equal(card.classList.contains('is-diagram-active'), true);
  assert.equal(card.classList.contains('is-diagram-selected'), true);

  dispatchDoc('pointerdown', { target: outside });
  assert.equal(interaction.isActive(), false);
  assert.equal(toolbar.hidden, true);
  assert.equal(card.classList.contains('is-diagram-active'), false);
  assert.equal(card.classList.contains('is-diagram-selected'), false);

  shield.dispatch('click');
  assert.equal(toolbar.hidden, false);
  dispatchDoc('keydown', { key: 'Escape' });
  assert.equal(interaction.isActive(), false);
  assert.equal(toolbar.hidden, true);

  interaction.destroy();
});

test('scaledContentHeight scales the natural height and rounds up', () => {
  assert.equal(scaledContentHeight(100, DEFAULT_DIAGRAM_ZOOM), 80);
  assert.equal(scaledContentHeight(101, DEFAULT_DIAGRAM_ZOOM), 81);
  assert.equal(scaledContentHeight(-5, 0.8), 0);
});

test('centerOffset centres a scaled diagram and never goes negative', () => {
  assert.equal(centerOffset(500, 250, 0.8), 150);
  assert.equal(centerOffset(100, 400, 0.8), 0);
});

test("iframeFitHeight leaves room for the app padding and chrome around the 80% diagram", () => {
  assert.equal(iframeFitHeight(124, 54), Math.ceil(124 * 0.8 + 80 + 54));
  assert.equal(iframeFitHeight(100, 0, 1), 180);
});

test('attachDiagramInteraction posts sb-diagram-refit on fullscreen transitions', () => {
  const posted: unknown[] = [];
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const classSet = new Set<string>();
  const card = {
    classList: {
      add: (c: string) => classSet.add(c),
      remove: (c: string) => classSet.delete(c),
      toggle: (c: string, f?: boolean) => (f ? classSet.add(c) : classSet.delete(c)),
      contains: (c: string) => classSet.has(c),
    },
    appendChild: () => {},
    contains: () => false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const iframe = {
    parentNode: card,
    offsetTop: 0,
    offsetLeft: 0,
    offsetWidth: 400,
    offsetHeight: 300,
    style: {} as Record<string, string>,
    contentWindow: { postMessage: (msg: unknown) => posted.push(msg) },
  };
  const mockDoc = {
    defaultView: null,
    fullscreenElement: null as unknown,
    createElement: () => ({
      className: '',
      tabIndex: 0,
      style: {} as Record<string, string>,
      hidden: false,
      textContent: '',
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      appendChild: () => {},
      addEventListener: () => {},
    }),
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      docListeners.set(type, (docListeners.get(type) ?? []).filter((f) => f !== fn));
    },
  };

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => iframe as unknown as HTMLElement
  );
  classSet.add('sb-diagram-fullscreen');
  mockDoc.fullscreenElement = card;
  for (const fn of docListeners.get('fullscreenchange') ?? []) fn({});
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  posted.length = 0;
  classSet.delete('sb-diagram-fullscreen');
  mockDoc.fullscreenElement = null;
  for (const fn of docListeners.get('fullscreenchange') ?? []) fn({});
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  interaction.destroy();
});

test('getDocumentNonce and injectDiagramHostScript propagate valid host nonces', () => {
  const validDoc = { querySelector: () => ({ nonce: 'abc+123=' }) } as unknown as Document;
  const badDoc = { querySelector: () => ({ nonce: 'bad"quote' }) } as unknown as Document;
  assert.equal(getDocumentNonce(validDoc), 'abc+123=');
  assert.equal(getDocumentNonce(badDoc), undefined);
  assert.equal(getDocumentNonce(undefined), undefined);

  const out = injectDiagramHostScript('<body></body>', null, true, 'abc+123=');
  assert.match(out, /<script data-sb-host-script nonce="abc\+123=">/);
});

test('maxDiagramFrameHeight stays below viewport height across screen sizes', () => {
  assert.equal(maxDiagramFrameHeight(false, 1080), 540);
  assert.equal(maxDiagramFrameHeight(true, 1080), 720);
  assert.equal(maxDiagramFrameHeight(true, 700), 560);
  assert.equal(maxDiagramFrameHeight(true, 500), 400);
  assert.equal(maxDiagramFrameHeight(true, 300), 220);
  for (const vp of [60, 120, 250, 400, 600, 900, 1440]) {
    assert.ok(maxDiagramFrameHeight(true, vp) < vp);
    assert.ok(maxDiagramFrameHeight(false, vp) < vp);
  }
});

test('iframeFitSize sizes portrait diagrams into vertical containers and scales wide diagrams to column width', () => {
  // Tall narrow vertical diagram in a wide 900px column on a 900px tall viewport
  const tall = iframeFitSize(400, 1200, 0, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(tall.isPortrait, true);
  assert.equal(tall.height, 720);
  assert.equal(tall.width, 540);
  assert.ok(tall.width! < tall.height);

  // Medium vertical diagram keeps at least MIN_FRAME_WIDTH (540px) for balanced framing
  const mediumPortrait = iframeFitSize(500, 800, 0, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(mediumPortrait.isPortrait, true);
  assert.equal(mediumPortrait.width, 540);
  assert.equal(mediumPortrait.height, 720);

  // Wide horizontal diagram scales down to column width and trims unused height
  const wide = iframeFitSize(1400, 600, 0, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(wide.isPortrait, false);
  assert.equal(wide.width, 900);
  assert.equal(wide.height, 432);

  // Very wide shallow diagram keeps at least MIN_FRAME_HEIGHT (400px)
  const veryWide = iframeFitSize(1600, 180, 0, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(veryWide.isPortrait, false);
  assert.equal(veryWide.width, 900);
  assert.equal(veryWide.height, 400);

  // Small diagram uses balanced minimum dimensions (540x400)
  const small = iframeFitSize(200, 150, 0, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(small.isPortrait, false);
  assert.equal(small.width, 540);
  assert.equal(small.height, 400);

  // Small viewport clamps vertical diagram strictly below viewport height
  const smallVp = iframeFitSize(400, 1000, 0, { maxWidth: 600, viewportHeight: 450 });
  assert.equal(smallVp.isPortrait, true);
  assert.ok(smallVp.height < 450);
  assert.equal(smallVp.height, 360);

  // Missing width falls back cleanly to height-only fitting
  const legacy = iframeFitSize(undefined, 124, 54, { maxWidth: 900, viewportHeight: 900 });
  assert.equal(legacy.width, undefined);
  assert.equal(legacy.isPortrait, false);
  assert.equal(legacy.height, 400);
});

test('hostScript reports both contentW and contentH in sb-diagram-size', () => {
  const messages: Array<Record<string, unknown>> = [];
  const output = injectDiagramHostScript('<body></body>', null, false);
  const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  runInNewContext(script, {
    innerHeight: 600,
    document: {
      readyState: 'complete',
      body: { classList: { contains: () => false } },
      getElementById: (id: string) => {
        if (id === 'stage') {
          return {
            style: { transform: 'translate(0px, 0px) scale(0.8)' },
            firstElementChild: { offsetWidth: 420, offsetHeight: 980 },
          };
        }
        if (id === 'viewport') {
          return { getBoundingClientRect: () => ({ top: 0, bottom: 600, height: 600 }) };
        }
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { parent: { postMessage: (msg: Record<string, unknown>) => messages.push(msg) } },
    addEventListener: () => {},
    requestAnimationFrame: (cb: () => void) => cb(),
    setTimeout: (cb: () => void) => cb(),
  });
  const sizeMsg = messages.find((m) => m.type === 'sb-diagram-size');
  assert.deepEqual({ ...sizeMsg }, { type: 'sb-diagram-size', contentW: 420, contentH: 980, chrome: 0 });
});

test('attachDiagramInteraction fits portrait frame and clamps again on window resize', () => {
  const posted: unknown[] = [];
  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const classSet = new Set<string>();
  const mockWin = {
    innerHeight: 900,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      winListeners.set(type, (winListeners.get(type) ?? []).filter((f) => f !== fn));
    },
  };
  const card = {
    parentElement: { clientWidth: 900 },
    clientWidth: 900,
    style: {} as Record<string, string>,
    classList: {
      add: (c: string) => classSet.add(c),
      remove: (c: string) => classSet.delete(c),
      toggle: (c: string, f?: boolean) => (f ? classSet.add(c) : classSet.delete(c)),
      contains: (c: string) => classSet.has(c),
    },
    appendChild: () => {},
    contains: () => false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const frameWin = { postMessage: (msg: unknown) => posted.push(msg) };
  const iframe = {
    parentNode: card,
    offsetTop: 0,
    offsetLeft: 0,
    offsetWidth: 400,
    offsetHeight: 300,
    style: {} as Record<string, string>,
    contentWindow: frameWin,
  };
  const mockDoc = {
    defaultView: mockWin,
    documentElement: { clientHeight: 900 },
    fullscreenElement: null as unknown,
    createElement: () => ({
      className: '',
      tabIndex: 0,
      style: {} as Record<string, string>,
      hidden: false,
      textContent: '',
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      appendChild: () => {},
      addEventListener: () => {},
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => iframe as unknown as HTMLElement,
    { fitFrame: true }
  );

  for (const fn of winListeners.get('message') ?? []) {
    fn({ source: frameWin, data: { type: 'sb-diagram-size', contentW: 400, contentH: 1200, chrome: 0 } });
  }
  assert.equal(card.style.maxWidth, '540px');
  assert.equal(iframe.style.height, '720px');
  assert.equal(classSet.has('sb-diagram-fitted'), true);
  assert.equal(classSet.has('sb-diagram-portrait'), true);
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  // Shrink viewport height and trigger resize: iframe height must stay below new viewport height
  posted.length = 0;
  mockWin.innerHeight = 500;
  for (const fn of winListeners.get('resize') ?? []) fn({});
  assert.equal(iframe.style.height, '400px');
  assert.ok(parseInt(iframe.style.height, 10) < 500);
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  // Wide diagram on a normal viewport fills column width, clearing inline maxWidth
  mockWin.innerHeight = 900;
  for (const fn of winListeners.get('message') ?? []) {
    fn({ source: frameWin, data: { type: 'sb-diagram-size', contentW: 1400, contentH: 600, chrome: 0 } });
  }
  assert.equal(card.style.maxWidth, '');
  assert.equal(classSet.has('sb-diagram-fitted'), false);
  assert.equal(classSet.has('sb-diagram-portrait'), false);

  interaction.destroy();
});

test('dataUrlToBlob decodes valid base64 data URLs and rejects invalid inputs', async () => {
  const b64 = Buffer.from('<svg></svg>', 'utf8').toString('base64');
  const blob = dataUrlToBlob(`data:image/svg+xml;base64,${b64}`);
  assert.ok(blob);
  assert.equal(blob.type, 'image/svg+xml');
  assert.equal(await blob.text(), '<svg></svg>');

  assert.equal(dataUrlToBlob('https://example.com/a.png'), null);
  assert.equal(dataUrlToBlob('data:text/plain,not-base64'), null);
});

test('hostScript relays blob downloads and clipboard writeText/write to parent host', async () => {
  const messages: Array<Record<string, unknown>> = [];
  const msgListeners: Array<(e: unknown) => void> = [];
  const parentObj = { postMessage: (msg: Record<string, unknown>) => messages.push({ ...msg }) };
  let nativeClicks = 0;

  class MockAnchor {
    attrs = new Map<string, string>();
    hasAttribute(k: string) { return this.attrs.has(k); }
    getAttribute(k: string) { return this.attrs.get(k) ?? null; }
    click() { nativeClicks++; }
  }
  class MockFileReader {
    result = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(blob: { _dataUrl?: string }) {
      this.result = blob._dataUrl ?? 'data:image/png;base64,AAAA';
      this.onload?.();
    }
  }
  const nav: Record<string, unknown> = {};
  const urlApi = {
    createObjectURL: (_obj?: unknown) => 'blob:mock-1',
    revokeObjectURL: (_url?: string) => {},
  };

  const output = injectDiagramHostScript('<body></body>', null, false);
  const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  runInNewContext(script, {
    URL: urlApi,
    HTMLAnchorElement: MockAnchor,
    FileReader: MockFileReader,
    ClipboardItem: class {},
    navigator: nav,
    document: {
      readyState: 'complete',
      body: { classList: { contains: () => false } },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { parent: parentObj },
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      if (t === 'message') msgListeners.push(fn);
    },
    requestAnimationFrame: (cb: () => void) => cb(),
    setTimeout: (cb: () => void) => cb(),
    clearTimeout: () => {},
  });

  // Trigger blob download
  const blobUrl = urlApi.createObjectURL({ size: 12, _dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' } as unknown as Blob);
  const a = new MockAnchor();
  a.attrs.set('download', 'flow.svg');
  a.attrs.set('href', blobUrl);
  a.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(nativeClicks, 0);
  const dlMsg = messages.find((m) => m.type === 'sb-diagram-download');
  assert.deepEqual(dlMsg, {
    type: 'sb-diagram-download',
    filename: 'flow.svg',
    dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });

  // Trigger clipboard writeText
  const clip = nav.clipboard as { writeText: (t: string) => Promise<void>; write: (items: unknown[]) => Promise<void> };
  const pText = clip.writeText('flowchart TD\nA-->B');
  const textMsg = messages.find((m) => m.type === 'sb-diagram-copy' && m.kind === 'text');
  assert.ok(textMsg);
  assert.equal(textMsg.text, 'flowchart TD\nA-->B');
  for (const fn of msgListeners) fn({ source: parentObj, data: { type: 'sb-diagram-copy-result', id: textMsg.id, ok: true } });
  await pText;

  // Trigger clipboard write (PNG image)
  const pImg = clip.write([
    {
      types: ['image/png'],
      getType: async () => ({ size: 4, _dataUrl: 'data:image/png;base64,AQID' }),
    },
  ]);
  await new Promise((r) => setTimeout(r, 0));
  const imgMsg = messages.find((m) => m.type === 'sb-diagram-copy' && m.kind === 'image');
  assert.ok(imgMsg);
  assert.equal(imgMsg.mimeType, 'image/png');
  assert.equal(imgMsg.dataUrl, 'data:image/png;base64,AQID');
  for (const fn of msgListeners) fn({ source: parentObj, data: { type: 'sb-diagram-copy-result', id: imgMsg.id, ok: true } });
  await pImg;
});

test('attachDiagramInteraction handles sb-diagram-download and sb-diagram-copy on host', async () => {
  const posted: Array<Record<string, unknown>> = [];
  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const downloads: Array<{ filename: string; dataUrl: string }> = [];
  const copiedTexts: string[] = [];
  const copiedImages: Array<{ dataUrl: string; mimeType: string }> = [];

  const mockWin = {
    innerHeight: 900,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener: () => {},
  };
  const card = {
    style: {} as Record<string, string>,
    classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false },
    appendChild: () => {},
    contains: () => false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const frameWin = { postMessage: (msg: Record<string, unknown>) => posted.push(msg) };
  const iframe = {
    parentNode: card,
    offsetTop: 0,
    offsetLeft: 0,
    offsetWidth: 400,
    offsetHeight: 300,
    style: {} as Record<string, string>,
    contentWindow: frameWin,
  };
  const mockDoc = {
    defaultView: mockWin,
    documentElement: { clientHeight: 900 },
    fullscreenElement: null as unknown,
    createElement: () => ({
      className: '',
      tabIndex: 0,
      style: {} as Record<string, string>,
      hidden: false,
      textContent: '',
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      appendChild: () => {},
      addEventListener: () => {},
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => iframe as unknown as HTMLElement,
    {
      onDownloadFile: (filename, dataUrl) => {
        downloads.push({ filename, dataUrl });
        return true;
      },
      onCopyText: (text) => {
        copiedTexts.push(text);
      },
      onCopyImage: (dataUrl, mimeType) => {
        copiedImages.push({ dataUrl, mimeType });
      },
    }
  );

  const send = (data: Record<string, unknown>) => {
    for (const fn of winListeners.get('message') ?? []) fn({ source: frameWin, data });
  };

  send({ type: 'sb-diagram-download', filename: '../evil/flow.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' });
  send({ type: 'sb-diagram-download', filename: 'bad.svg', dataUrl: 'javascript:alert(1)' });
  assert.deepEqual(downloads, [{ filename: '.._evil_flow.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }]);

  send({ type: 'sb-diagram-copy', id: 'c-1', kind: 'text', text: '<svg/>' });
  send({ type: 'sb-diagram-copy', id: 'c-2', kind: 'image', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AQID' });
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(copiedTexts, ['<svg/>']);
  assert.deepEqual(copiedImages, [{ dataUrl: 'data:image/png;base64,AQID', mimeType: 'image/png' }]);
  assert.deepEqual(posted, [
    { type: 'sb-diagram-copy-result', id: 'c-1', ok: true },
    { type: 'sb-diagram-copy-result', id: 'c-2', ok: true },
  ]);

  interaction.destroy();
});

test('hostScript dispatches wheel and middle-button pointer pan events on #viewport', () => {
  const parentObj = { postMessage: () => {} };
  const msgListeners: Array<(e: unknown) => void> = [];
  const dispatched: Array<{ type: string; init: Record<string, unknown> }> = [];
  const viewport = {
    dispatchEvent: (ev: { type: string; init: Record<string, unknown> }) => {
      dispatched.push(ev);
      return true;
    },
  };
  class MockWheelEvent {
    type: string;
    init: Record<string, unknown>;
    constructor(type: string, init: Record<string, unknown>) {
      this.type = type;
      this.init = init;
    }
  }
  class MockPointerEvent {
    type: string;
    init: Record<string, unknown>;
    constructor(type: string, init: Record<string, unknown>) {
      this.type = type;
      this.init = init;
    }
  }

  const output = injectDiagramHostScript('<body></body>', null, false);
  const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  runInNewContext(script, {
    WheelEvent: MockWheelEvent,
    PointerEvent: MockPointerEvent,
    document: {
      readyState: 'complete',
      body: { classList: { contains: () => false } },
      getElementById: (id: string) => (id === 'viewport' ? viewport : null),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { parent: parentObj },
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      if (t === 'message') msgListeners.push(fn);
    },
    requestAnimationFrame: (cb: () => void) => cb(),
    setTimeout: (cb: () => void) => cb(),
    clearTimeout: () => {},
  });

  const send = (data: Record<string, unknown>) => {
    for (const fn of msgListeners) fn({ source: parentObj, data });
  };

  send({ type: 'sb-diagram-wheel', clientX: 120, clientY: 80, deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true });
  send({ type: 'sb-diagram-pan-start', clientX: 50, clientY: 60 });
  send({ type: 'sb-diagram-pan-move', clientX: 90, clientY: 75 });
  send({ type: 'sb-diagram-pan-end', clientX: 90, clientY: 75 });

  assert.equal(dispatched.length, 4);
  assert.equal(dispatched[0].type, 'wheel');
  assert.equal(dispatched[0].init.ctrlKey, true);
  assert.equal(dispatched[0].init.deltaY, -100);
  assert.equal(dispatched[1].type, 'pointerdown');
  assert.equal(dispatched[1].init.button, 1);
  assert.equal(dispatched[1].init.buttons, 4);
  assert.equal(dispatched[2].type, 'pointermove');
  assert.equal(dispatched[2].init.clientX, 90);
  assert.equal(dispatched[3].type, 'pointerup');
  assert.equal(dispatched[3].init.buttons, 0);
});

test('attachDiagramInteraction forwards Ctrl+wheel, middle-drag, and Space+drag on shield in review mode', () => {
  const posted: Array<Record<string, unknown>> = [];
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const cardListeners = new Map<string, Array<(e: unknown) => void>>();
  const shieldListeners = new Map<string, Array<(e: unknown) => void>>();
  const shieldClasses = new Set<string>();
  const cardClasses = new Set<string>();

  const card = {
    style: {} as Record<string, string>,
    classList: {
      add: (c: string) => cardClasses.add(c),
      remove: (c: string) => cardClasses.delete(c),
      toggle: (c: string, force?: boolean) => {
        const next = force ?? !cardClasses.has(c);
        if (next) cardClasses.add(c);
        else cardClasses.delete(c);
        return next;
      },
      contains: (c: string) => cardClasses.has(c),
    },
    closest: (sel: string) => (sel === '.sb-review-mode' ? ({} as Element) : null),
    appendChild: () => {},
    contains: () => false,
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      cardListeners.set(t, [...(cardListeners.get(t) ?? []), fn]);
    },
    removeEventListener: () => {},
  };
  const frameWin = { postMessage: (msg: Record<string, unknown>) => posted.push(msg) };
  const iframe = {
    tagName: 'IFRAME',
    parentNode: card,
    offsetTop: 0,
    offsetLeft: 0,
    offsetWidth: 400,
    offsetHeight: 300,
    style: {} as Record<string, string>,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 300 }),
    contentWindow: frameWin,
  };
  const mockDoc = {
    defaultView: { innerHeight: 900, addEventListener: () => {}, removeEventListener: () => {} },
    documentElement: { clientHeight: 900 },
    fullscreenElement: null as unknown,
    createElement: () => {
      const el = {
        className: '',
        tabIndex: 0,
        style: {} as Record<string, string>,
        hidden: false,
        textContent: '',
        classList: {
          add: (c: string) => { if (el.className === 'sb-diagram-shield') shieldClasses.add(c); },
          remove: (c: string) => { if (el.className === 'sb-diagram-shield') shieldClasses.delete(c); },
          toggle: (c: string, force?: boolean) => {
            if (el.className !== 'sb-diagram-shield') return false;
            const next = force ?? !shieldClasses.has(c);
            if (next) shieldClasses.add(c);
            else shieldClasses.delete(c);
            return next;
          },
          contains: (c: string) => shieldClasses.has(c),
        },
        setAttribute: () => {},
        appendChild: () => {},
        addEventListener: (t: string, fn: (e: unknown) => void) => {
          if (el.className === 'sb-diagram-shield') {
            shieldListeners.set(t, [...(shieldListeners.get(t) ?? []), fn]);
          }
        },
        removeEventListener: () => {},
      };
      return el;
    },
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      docListeners.set(t, [...(docListeners.get(t) ?? []), fn]);
    },
    removeEventListener: () => {},
  };

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => iframe as unknown as HTMLElement
  );

  // Plain wheel on inline diagram in review mode is NOT intercepted (keeps page scrolling).
  for (const fn of shieldListeners.get('wheel') ?? []) {
    fn({ clientX: 150, clientY: 100, deltaX: 0, deltaY: 120, deltaMode: 0, ctrlKey: false, metaKey: false });
  }
  assert.equal(posted.length, 0);

  // Ctrl+wheel forwards sb-diagram-wheel with iframe-relative coordinates.
  let prevented = false;
  for (const fn of shieldListeners.get('wheel') ?? []) {
    fn({
      clientX: 150,
      clientY: 100,
      deltaX: 0,
      deltaY: -100,
      deltaMode: 0,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => {},
    });
  }
  assert.equal(prevented, true);
  assert.equal(posted[0]?.type, 'sb-diagram-wheel');
  assert.equal(posted[0]?.clientX, 50);
  assert.equal(posted[0]?.clientY, 50);

  // Middle-mouse drag forwards pan start/move/end and toggles is-dragging.
  for (const fn of shieldListeners.get('mousedown') ?? []) {
    fn({ button: 1, clientX: 140, clientY: 90, preventDefault: () => {}, stopPropagation: () => {} });
  }
  assert.equal(shieldClasses.has('is-dragging'), true);
  for (const fn of docListeners.get('mousemove') ?? []) {
    fn({ clientX: 170, clientY: 110 });
  }
  for (const fn of docListeners.get('mouseup') ?? []) {
    fn({ clientX: 170, clientY: 110 });
  }
  assert.equal(shieldClasses.has('is-dragging'), false);
  assert.deepEqual(
    posted.slice(1).map((m) => [m.type, m.clientX, m.clientY]),
    [
      ['sb-diagram-pan-start', 40, 40],
      ['sb-diagram-pan-move', 70, 60],
      ['sb-diagram-pan-end', 70, 60],
    ]
  );

  // Space + left-drag when pointer is inside card toggles is-space-panning and forwards pan.
  for (const fn of cardListeners.get('pointerenter') ?? []) fn({});
  for (const fn of docListeners.get('keydown') ?? []) {
    fn({ code: 'Space', key: ' ', target: null, preventDefault: () => {} });
  }
  assert.equal(shieldClasses.has('is-space-panning'), true);
  for (const fn of shieldListeners.get('mousedown') ?? []) {
    fn({ button: 0, clientX: 120, clientY: 80, preventDefault: () => {}, stopPropagation: () => {} });
  }
  assert.equal(shieldClasses.has('is-dragging'), true);
  for (const fn of docListeners.get('mouseup') ?? []) {
    fn({ clientX: 130, clientY: 90 });
  }
  for (const fn of docListeners.get('keyup') ?? []) {
    fn({ code: 'Space', key: ' ' });
  }
  assert.equal(shieldClasses.has('is-space-panning'), false);
  assert.equal(shieldClasses.has('is-dragging'), false);

  interaction.destroy();
});




test('attachDiagramInteraction refuses sb-diagram-copy without a recent user action', async () => {
  const posted: Array<Record<string, unknown>> = [];
  const listeners: Array<(e: unknown) => void> = [];
  const copied: string[] = [];
  const activation = { isActive: false };
  const noop = () => {};
  const el = () => ({
    className: '', tabIndex: 0, hidden: false, textContent: '', style: {},
    classList: { add: noop, remove: noop, toggle: () => false, contains: () => false },
    setAttribute: noop, appendChild: noop, contains: () => false, addEventListener: noop, removeEventListener: noop,
  });
  const frameWin = { postMessage: (msg: Record<string, unknown>) => posted.push(msg) };
  const win = {
    navigator: { userActivation: activation },
    addEventListener: (type: string, fn: (e: unknown) => void) => void (type === 'message' && listeners.push(fn)),
    removeEventListener: noop,
  };
  const card = el();
  const iframe = { ...el(), parentNode: card, contentWindow: frameWin };
  const doc = { defaultView: win, documentElement: {}, createElement: el, addEventListener: noop, removeEventListener: noop };
  attachDiagramInteraction(doc as unknown as Document, card as unknown as HTMLElement, () => iframe as unknown as HTMLElement, {
    onCopyText: (text) => void copied.push(text),
  });
  const send = (id: string) => listeners.forEach((fn) => fn({ source: frameWin, data: { type: 'sb-diagram-copy', id, kind: 'text', text: id } }));
  send('script');
  activation.isActive = true;
  send('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(copied, ['click']);
  assert.deepEqual(posted.map((m) => [m.id, m.ok]), [['script', false], ['click', true]]);
});
