import test from 'node:test';
import assert from 'node:assert/strict';
import { mountLazyDiagramCard } from '../src/diagrams/lazyDiagram.ts';
import type { DiagramDescriptor } from '../src/diagrams/diagramRouter.ts';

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
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  classList = new MockClassList();
  attributes = new Map<string, string>();
  ownerDocument: MockDocument;
  private _className = '';
  private _innerHTML = '';
  private _textContent = '';

  constructor(tagName: string, ownerDocument: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  get className(): string {
    return this._className;
  }
  set className(value: string) {
    this._className = value;
    this.classList.syncFromClassName(value);
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(value: string) {
    this._innerHTML = value;
    if (value === '') {
      this.children = [];
    }
  }

  get textContent(): string {
    return this._textContent;
  }
  set textContent(value: string) {
    this._textContent = value;
  }

  appendChild(child: MockElement): MockElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'class') this.className = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  remove(): void {}

  querySelector(selector: string): MockElement | null {
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      if (this.classList.contains(cls)) return this;
    }
    for (const child of this.children) {
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}

class MockDocument {
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  remove(): void {}
}

interface MockIOInstance {
  callback: IntersectionObserverCallback;
  options?: IntersectionObserverInit;
  observed: Element[];
  disconnected: boolean;
  trigger: (isIntersecting: boolean) => void;
}

function installMockIO(): { instances: MockIOInstance[]; restore: () => void } {
  const prev = (globalThis as Record<string, unknown>).IntersectionObserver;
  const instances: MockIOInstance[] = [];

  class MockIntersectionObserver {
    callback: IntersectionObserverCallback;
    options?: IntersectionObserverInit;
    observed: Element[] = [];
    disconnected = false;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.callback = callback;
      this.options = options;
      instances.push(this);
    }
    observe(target: Element): void {
      this.observed.push(target);
    }
    unobserve(): void {}
    disconnect(): void {
      this.disconnected = true;
    }
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
    trigger(isIntersecting: boolean): void {
      this.callback(
        [{ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver
      );
    }
  }

  (globalThis as Record<string, unknown>).IntersectionObserver = MockIntersectionObserver;
  return {
    instances,
    restore: () => {
      if (prev === undefined) {
        delete (globalThis as Record<string, unknown>).IntersectionObserver;
      } else {
        (globalThis as Record<string, unknown>).IntersectionObserver = prev;
      }
    },
  };
}

const sampleDescriptor: DiagramDescriptor = {
  kind: 'html',
  source: 'embed',
  title: 'Architecture Diagram',
  path: 'diagrams/arch.html',
};

test('mountLazyDiagramCard defers mount until intersection and hydrates with latestContent', () => {
  const io = installMockIO();
  try {
    const doc = new MockDocument();
    const host = doc.createElement('div') as unknown as HTMLElement;

    const handle = mountLazyDiagramCard(host, sampleDescriptor, '<div>initial</div>');

    assert.equal(io.instances.length, 1);
    assert.equal(io.instances[0].options?.rootMargin, '1200px 0px');
    assert.equal(handle.getCard().classList.contains('sb-diagram-lazy-placeholder'), true);
    assert.equal(handle.getCard().style.minHeight, '240px');
    assert.equal(handle.getCard().style.containIntrinsicSize, 'auto none auto 240px');
    assert.equal(handle.isMounted(), false);
    assert.equal(handle.isEager(), false);
    assert.equal(handle.getIframe(), null);
    assert.equal(handle.isDirty(), false);
    assert.equal(handle.isHosted(), false);

    // Update content before mount
    handle.updateContent('<div>updated</div>');
    assert.equal(handle.getIframe(), null);

    // Trigger intersection -> mounts real diagram card
    io.instances[0].trigger(true);
    assert.equal(io.instances[0].disconnected, true);
    assert.equal(handle.isMounted(), true);
    assert.equal(handle.getCard().classList.contains('sb-diagram-lazy-placeholder'), false);
    assert.notEqual(handle.getIframe(), null);
    assert.equal(handle.getIframe()?.getAttribute('srcdoc') !== undefined, true);

    handle.destroy();
  } finally {
    io.restore();
  }
});

test('hibernate() unloads clean mounted diagram preserving measured height and re-observes', () => {
  const io = installMockIO();
  try {
    const doc = new MockDocument();
    const rawHost = doc.createElement('div');
    (rawHost as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
      ({ height: 612 }) as DOMRect;
    const host = rawHost as unknown as HTMLElement;

    const handle = mountLazyDiagramCard(host, sampleDescriptor, '<div>diagram</div>');
    // Not mounted yet -> hibernate returns false
    assert.equal(handle.hibernate(), false);

    // Mount via intersection
    io.instances[0].trigger(true);
    assert.notEqual(handle.getIframe(), null);

    // Hibernate clean diagram -> returns true, preserves height on placeholder, attaches new observer
    assert.equal(handle.hibernate(), true);
    assert.equal(handle.isMounted(), false);
    assert.equal(handle.getIframe(), null);
    assert.equal(handle.getCard().classList.contains('sb-diagram-lazy-placeholder'), true);
    assert.equal(handle.getCard().style.minHeight, '612px');
    assert.equal(handle.getCard().style.containIntrinsicSize, 'auto none auto 612px');
    assert.equal(io.instances.length, 2);
    assert.equal(io.instances[1].disconnected, false);

    // Re-hydrates when visible again
    io.instances[1].trigger(true);
    assert.notEqual(handle.getIframe(), null);

    handle.destroy();
    assert.equal(handle.hibernate(), false);
  } finally {
    io.restore();
  }
});

test('mountLazyDiagramCard mounts immediately when eager is true or IntersectionObserver is unavailable', () => {
  const io = installMockIO();
  try {
    const doc = new MockDocument();
    const hostEager = doc.createElement('div') as unknown as HTMLElement;
    const eagerHandle = mountLazyDiagramCard(hostEager, sampleDescriptor, '<div>eager</div>', undefined, {
      eager: true,
    });
    assert.equal(io.instances.length, 0);
    assert.equal(eagerHandle.isEager(), true);
    assert.equal(eagerHandle.isMounted(), true);
    assert.notEqual(eagerHandle.getIframe(), null);
    eagerHandle.destroy();
  } finally {
    io.restore();
  }

  // Without IntersectionObserver
  const prev = (globalThis as Record<string, unknown>).IntersectionObserver;
  delete (globalThis as Record<string, unknown>).IntersectionObserver;
  try {
    const doc = new MockDocument();
    const hostNoIo = doc.createElement('div') as unknown as HTMLElement;
    const noIoHandle = mountLazyDiagramCard(hostNoIo, sampleDescriptor, '<div>no-io</div>');
    assert.notEqual(noIoHandle.getIframe(), null);
    noIoHandle.destroy();
  } finally {
    if (prev !== undefined) {
      (globalThis as Record<string, unknown>).IntersectionObserver = prev;
    }
  }
});
