import test from 'node:test';
import assert from 'node:assert/strict';
import { mountImagePreview, openImageLightbox } from '../src/previews/imagePreview.ts';
import { REPO_BLOAT_BYTES, type PreviewContext } from '../src/previews/previewTypes.ts';

class MockClassList {
  private set = new Set<string>();
  syncFromClassName(className: string): void {
    this.set = new Set(className.split(/\s+/).filter(Boolean));
  }
  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockElement {
  tagName: string;
  ownerDocument: MockDocument;
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  style: Record<string, string> = {};
  classList = new MockClassList();
  type = '';
  src = '';
  alt = '';
  draggable = true;
  naturalWidth = 0;
  naturalHeight = 0;
  private _className = '';
  private _textContent = '';
  private _innerHTML = '';

  constructor(tagName: string, doc: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }

  get className(): string {
    return this._className;
  }
  set className(val: string) {
    this._className = val;
    this.classList.syncFromClassName(val);
  }

  get textContent(): string {
    return this._textContent + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val: string) {
    this._textContent = val;
    this.children = [];
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: MockElement): MockElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((l) => l !== listener)
    );
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const fn of list) fn({ preventDefault: () => {}, ...event });
  }

  click(): void {
    this.dispatchEvent('click');
  }

  findAll(predicate: (el: MockElement) => boolean): MockElement[] {
    const out: MockElement[] = [];
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      out.push(...child.findAll(predicate));
    }
    return out;
  }
}

class MockDocument {
  body: MockElement;
  listeners = new Map<string, Array<(ev: unknown) => void>>();

  constructor() {
    this.body = new MockElement('body', this);
  }

  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }

  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((l) => l !== listener)
    );
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const fn of list) fn({ preventDefault: () => {}, ...event });
  }
}

function makeCtx(overrides: Partial<PreviewContext> = {}): PreviewContext {
  return {
    relativePath: 'assets/architecture.png',
    readBinary: async () => new Uint8Array(),
    readText: async () => '',
    getAssetUrl: async () => 'blob:mock-asset-url',
    getFileInfo: async () => ({
      name: 'architecture.png',
      size: 2048,
      modifiedAt: '2026-01-01T00:00:00Z',
    }),
    onOpenExternal: () => {},
    ...overrides,
  };
}

test('mountImagePreview renders .svg and .png via native <img> (never <svg> or <iframe>), inline zoom/pan, and floating open-in-tab button', async () => {
  for (const [relativePath, assetUrl] of [
    ['diagrams/logo.svg', 'https://asset.local/logo.svg'],
    ['assets/screen.png', 'https://asset.local/screen.png'],
  ] as const) {
    const doc = new MockDocument();
    const container = doc.createElement('div');
    let externalCalls = 0;
    let defaultTabCalls = 0;

    const handle = await mountImagePreview(
      container as unknown as HTMLElement,
      makeCtx({
        relativePath,
        getAssetUrl: async () => assetUrl,
        onOpenExternal: () => {
          externalCalls += 1;
        },
        onOpenInDefaultTab: () => {
          defaultTabCalls += 1;
        },
      })
    );

    const imgs = container.findAll((el) => el.tagName === 'IMG');
    assert.equal(imgs.length, 1);
    assert.equal(imgs[0].className, 'sb-image-preview-img');
    assert.equal(imgs[0].src, assetUrl);
    assert.equal(imgs[0].draggable, false);
    assert.equal(imgs[0].getAttribute('draggable'), 'false');

    assert.equal(container.findAll((el) => el.tagName === 'SVG').length, 0);
    assert.equal(container.findAll((el) => el.tagName === 'IFRAME').length, 0);
    assert.equal(container.innerHTML.includes('<svg'), false);
    assert.equal(container.innerHTML.includes('<iframe'), false);

    // Floating Open in VS Code button
    const openTabBtn = container.findAll((el) => el.classList.contains('sb-viewer-open-tab-btn'))[0];
    assert.ok(openTabBtn);
    assert.equal(openTabBtn.textContent, 'Open in VS Code');
    openTabBtn.click();
    assert.equal(defaultTabCalls, 1);
    assert.equal(externalCalls, 0);

    // Inline zoom/pan controls
    const zoomLabel = container.findAll((el) => el.classList.contains('sb-image-zoom-label'))[0];
    const zoomInBtn = container.findAll((el) => el.classList.contains('sb-image-zoom-in'))[0];
    const zoomOutBtn = container.findAll((el) => el.classList.contains('sb-image-zoom-out'))[0];
    const resetBtn = container.findAll((el) => el.classList.contains('sb-image-zoom-reset'))[0];
    const stage = container.findAll((el) => el.classList.contains('sb-image-stage'))[0];

    assert.equal(zoomLabel.textContent, '100%');
    assert.equal(imgs[0].style.transform, 'translate(0px, 0px) scale(1)');

    zoomInBtn.click();
    assert.equal(zoomLabel.textContent, '125%');
    assert.equal(imgs[0].style.transform, 'translate(0px, 0px) scale(1.25)');

    zoomOutBtn.click();
    assert.equal(zoomLabel.textContent, '100%');

    // Pan via pointer events on stage
    stage.dispatchEvent('pointerdown', { button: 0, clientX: 100, clientY: 100 });
    stage.dispatchEvent('pointermove', { clientX: 130, clientY: 115 });
    stage.dispatchEvent('pointerup', {});
    assert.equal(imgs[0].style.transform, 'translate(30px, 15px) scale(1)');

    // Plain scrollwheel pans vertically and horizontally (including Shift+wheel)
    stage.dispatchEvent('wheel', { deltaX: 20, deltaY: 10 });
    assert.equal(imgs[0].style.transform, 'translate(10px, 5px) scale(1)');
    stage.dispatchEvent('wheel', { deltaX: 0, deltaY: 15, shiftKey: true });
    assert.equal(imgs[0].style.transform, 'translate(-5px, 5px) scale(1)');

    // Ctrl+wheel zooms
    stage.dispatchEvent('wheel', { ctrlKey: true, deltaY: -100 });
    assert.equal(zoomLabel.textContent, '125%');

    // Review (citation) mode: plain left-drag does not pan (preserves snip-box)
    handle.setReviewMode?.(true);
    const transformBeforeReviewDrag = imgs[0].style.transform;
    stage.dispatchEvent('pointerdown', { button: 0, clientX: 10, clientY: 10 });
    stage.dispatchEvent('pointermove', { clientX: 50, clientY: 50 });
    stage.dispatchEvent('pointerup', {});
    assert.equal(imgs[0].style.transform, transformBeforeReviewDrag);

    // Review mode: scrollwheel pan & Ctrl+wheel zoom still work
    stage.dispatchEvent('wheel', { deltaX: -10, deltaY: -5 });
    assert.equal(imgs[0].style.transform, 'translate(5px, 10px) scale(1.25)');
    stage.dispatchEvent('wheel', { ctrlKey: true, deltaY: -100 });
    assert.equal(zoomLabel.textContent, '156%');

    // Review mode: Spacebar + mouse drag pans
    doc.dispatchEvent('keydown', { code: 'Space', key: ' ' });
    assert.equal(stage.classList.contains('is-space-panning'), true);
    stage.dispatchEvent('pointerdown', { button: 0, clientX: 10, clientY: 10 });
    stage.dispatchEvent('pointermove', { clientX: 35, clientY: 25 });
    stage.dispatchEvent('pointerup', {});
    doc.dispatchEvent('keyup', { code: 'Space', key: ' ' });
    assert.equal(stage.classList.contains('is-space-panning'), false);
    assert.equal(imgs[0].style.transform, 'translate(30px, 25px) scale(1.56)');

    // Reset restores zoom=1 and pan=(0,0)
    resetBtn.click();
    assert.equal(zoomLabel.textContent, '100%');
    assert.equal(imgs[0].style.transform, 'translate(0px, 0px) scale(1)');

    // Simulate image load updating dimensions alongside formatted file size
    imgs[0].naturalWidth = 1280;
    imgs[0].naturalHeight = 720;
    imgs[0].dispatchEvent('load');

    const meta = container.findAll((el) => el.classList.contains('sb-image-meta'))[0];
    assert.ok(meta);
    assert.ok(meta.textContent.includes('1280 × 720'));
    assert.ok(meta.textContent.includes('2.0 KB'));

    handle.destroy();
    assert.equal(container.children.length, 0);
    assert.equal(container.innerHTML, '');
  }
});

test('mountImagePreview displays bloat warning only when size > 10 MB', async () => {
  const doc = new MockDocument();
  const largeContainer = doc.createElement('div');
  const handleLarge = await mountImagePreview(
    largeContainer as unknown as HTMLElement,
    makeCtx({
      getFileInfo: async () => ({
        name: 'huge.png',
        size: REPO_BLOAT_BYTES + 1024,
        modifiedAt: '2026-01-01T00:00:00Z',
      }),
    })
  );

  const bloatWraps = largeContainer.findAll((el) => el.classList.contains('sb-bloat-banner-wrap'));
  assert.equal(bloatWraps.length, 1);
  assert.ok(bloatWraps[0].innerHTML.includes('sb-bloat-banner'));
  assert.ok(bloatWraps[0].innerHTML.includes('Large Binary'));
  handleLarge.destroy();

  const normalContainer = doc.createElement('div');
  const handleNormal = await mountImagePreview(
    normalContainer as unknown as HTMLElement,
    makeCtx({
      getFileInfo: async () => ({
        name: 'exact.png',
        size: REPO_BLOAT_BYTES,
        modifiedAt: '2026-01-01T00:00:00Z',
      }),
    })
  );
  assert.equal(normalContainer.findAll((el) => el.classList.contains('sb-bloat-banner-wrap')).length, 0);
  handleNormal.destroy();
});

test('mountImagePreview handles getFileInfo failure and empty/failing getAssetUrl gracefully', async () => {
  const doc = new MockDocument();

  // getFileInfo fails, getAssetUrl succeeds
  const c1 = doc.createElement('div');
  const h1 = await mountImagePreview(
    c1 as unknown as HTMLElement,
    makeCtx({
      getFileInfo: async () => {
        throw new Error('stat failed');
      },
    })
  );
  const imgs1 = c1.findAll((el) => el.tagName === 'IMG');
  assert.equal(imgs1.length, 1);
  imgs1[0].naturalWidth = 640;
  imgs1[0].naturalHeight = 480;
  imgs1[0].dispatchEvent('load');
  const meta1 = c1.findAll((el) => el.classList.contains('sb-image-meta'))[0];
  assert.ok(meta1);
  assert.equal(meta1.textContent, '640 × 480');
  h1.destroy();

  // getAssetUrl throws
  const c2 = doc.createElement('div');
  const h2 = await mountImagePreview(
    c2 as unknown as HTMLElement,
    makeCtx({
      getAssetUrl: async () => {
        throw new Error('asset missing');
      },
    })
  );
  assert.equal(c2.findAll((el) => el.tagName === 'IMG').length, 0);
  assert.equal(c2.findAll((el) => el.classList.contains('sb-preview-error')).length, 1);
  h2.destroy();
});

test('openImageLightbox supports zoom/pan/reset, Escape cleanup, and external open for inline images', async () => {
  const doc = new MockDocument();
  let externalCalls = 0;

  const close = openImageLightbox(doc as unknown as Document, {
    src: 'blob:flow-svg',
    title: 'diagrams/flow.svg',
    onOpenExternal: () => {
      externalCalls += 1;
    },
  });

  const backdrops = doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop'));
  assert.equal(backdrops.length, 1);
  const backdrop = backdrops[0];
  assert.equal(backdrop.getAttribute('role'), 'dialog');
  assert.equal(backdrop.getAttribute('aria-modal'), 'true');

  const lightboxImg = backdrop.findAll((el) => el.classList.contains('sb-lightbox-img'))[0];
  assert.ok(lightboxImg);
  assert.equal(lightboxImg.tagName, 'IMG');
  assert.equal(lightboxImg.src, 'blob:flow-svg');
  assert.equal(lightboxImg.draggable, false);
  assert.equal(lightboxImg.getAttribute('draggable'), 'false');
  assert.equal(backdrop.findAll((el) => el.tagName === 'SVG').length, 0);

  const zoomLabel = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-label'))[0];
  assert.equal(zoomLabel.textContent, '100%');
  assert.equal(lightboxImg.style.transform, 'translate(0px, 0px) scale(1)');

  const zoomInBtn = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-in'))[0];
  const zoomOutBtn = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-out'))[0];
  const resetBtn = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-reset'))[0];

  zoomInBtn.click();
  assert.equal(zoomLabel.textContent, '125%');
  assert.equal(lightboxImg.style.transform, 'translate(0px, 0px) scale(1.25)');

  zoomOutBtn.click();
  assert.equal(zoomLabel.textContent, '100%');
  assert.equal(lightboxImg.style.transform, 'translate(0px, 0px) scale(1)');

  zoomOutBtn.click();
  assert.equal(zoomLabel.textContent, '75%');
  assert.equal(lightboxImg.style.transform, 'translate(0px, 0px) scale(0.75)');

  // Pan via pointer events on stage
  const stage = backdrop.findAll((el) => el.classList.contains('sb-lightbox-stage'))[0];
  stage.dispatchEvent('pointerdown', { button: 0, clientX: 100, clientY: 100 });
  stage.dispatchEvent('pointermove', { clientX: 140, clientY: 125 });
  stage.dispatchEvent('pointerup', {});
  assert.equal(lightboxImg.style.transform, 'translate(40px, 25px) scale(0.75)');

  // Wheel pan (horizontal & vertical) and Ctrl+wheel zoom in
  stage.dispatchEvent('wheel', { deltaX: 10, deltaY: 5 });
  assert.equal(lightboxImg.style.transform, 'translate(30px, 20px) scale(0.75)');
  stage.dispatchEvent('wheel', { ctrlKey: true, deltaY: -100 });
  assert.equal(zoomLabel.textContent, '94%');

  // Reset restores zoom=1 and pan=(0,0)
  resetBtn.click();
  assert.equal(zoomLabel.textContent, '100%');
  assert.equal(lightboxImg.style.transform, 'translate(0px, 0px) scale(1)');

  // Open external inside lightbox
  const lbExternal = backdrop.findAll((el) => el.classList.contains('sb-open-external-btn'))[0];
  lbExternal.click();
  assert.equal(externalCalls, 1);

  // Escape closes, stops propagation, and cleans up document listeners
  let prevented = false;
  let stopped = false;
  doc.dispatchEvent('keydown', {
    key: 'Escape',
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => {
      stopped = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop')).length, 0);
  assert.equal(doc.listeners.get('keydown')?.length ?? 0, 0);
  close();
});

test('openImageLightbox clamps zoom to [0.25, 8] and closes on close button or backdrop click', () => {
  const doc = new MockDocument();
  const close = openImageLightbox(doc as unknown as Document, {
    src: 'blob:test',
    title: 'Sample',
  });

  const backdrop = doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop'))[0];
  const zoomInBtn = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-in'))[0];
  const zoomOutBtn = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-out'))[0];
  const zoomLabel = backdrop.findAll((el) => el.classList.contains('sb-lightbox-zoom-label'))[0];

  for (let i = 0; i < 40; i++) zoomInBtn.click();
  assert.equal(zoomLabel.textContent, '800%');

  for (let i = 0; i < 50; i++) zoomOutBtn.click();
  assert.equal(zoomLabel.textContent, '25%');

  // Clicking the image or a control does NOT dismiss
  const img = backdrop.findAll((el) => el.classList.contains('sb-lightbox-img'))[0];
  backdrop.dispatchEvent('click', { target: img });
  backdrop.dispatchEvent('click', { target: zoomInBtn });
  assert.equal(doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop')).length, 1);

  // Clicking backdrop directly dismisses it
  backdrop.dispatchEvent('click', { target: backdrop });
  assert.equal(doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop')).length, 0);

  // Reopen and close via Close button
  const close2 = openImageLightbox(doc as unknown as Document, { src: 'blob:test2' });
  const backdrop2 = doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop'))[0];
  const closeBtn = backdrop2.findAll((el) => el.classList.contains('sb-lightbox-close'))[0];
  closeBtn.click();
  assert.equal(doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop')).length, 0);

  // Calling returned close functions again is safe and idempotent
  close();
  close2();
});

test('openImageLightbox: a click on the dark area closes, a drag that ends there does not', () => {
  const doc = new MockDocument();
  const open = () => {
    openImageLightbox(doc as unknown as Document, { src: 'blob:test' });
    const backdrop = doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop'))[0];
    const part = (name: string) => backdrop.findAll((el) => el.classList.contains(name))[0];
    return { backdrop, img: part('sb-lightbox-img'), stage: part('sb-lightbox-stage'), bar: part('sb-lightbox-bar') };
  };
  const count = () => doc.body.findAll((el) => el.classList.contains('sb-lightbox-backdrop')).length;
  const press = (v: ReturnType<typeof open>, from: unknown, to: unknown, x: number) => {
    v.backdrop.dispatchEvent('pointerdown', { target: from, clientX: 10, clientY: 10 });
    v.backdrop.dispatchEvent('click', { target: to, clientX: x, clientY: 10 });
  };

  const viewer = open();
  press(viewer, viewer.img, viewer.stage, 10);
  assert.equal(count(), 1, 'pressed on the image, released on the dark area');
  press(viewer, viewer.stage, viewer.stage, 200);
  assert.equal(count(), 1, 'a drag over the dark area');
  press(viewer, viewer.stage, viewer.stage, 12);
  assert.equal(count(), 0, 'a click on the empty stage');

  const again = open();
  press(again, again.bar, again.bar, 10);
  assert.equal(count(), 0, 'a click on the empty bar');
});
