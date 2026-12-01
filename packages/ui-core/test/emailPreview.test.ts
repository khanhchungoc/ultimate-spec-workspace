import test from 'node:test';
import assert from 'node:assert/strict';
import { mountEmailMetadataCard } from '../src/previews/emailPreview.ts';
import { REPO_BLOAT_BYTES, type PreviewContext } from '../src/previews/previewTypes.ts';
import { escapeHtml } from '../src/markdown/renderer.ts';

class MockElement {
  readonly tagName: string;
  readonly ownerDocument: MockDocument;
  readonly children: Array<MockElement | MockTextNode> = [];
  readonly attrs: Record<string, string> = {};
  readonly listeners: Record<string, Array<() => void>> = {};
  type = '';

  constructor(tagName: string, ownerDocument: MockDocument) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
  }

  get className(): string {
    return this.attrs.class ?? '';
  }

  set className(value: string) {
    this.attrs.class = value;
  }

  get classList(): string[] {
    return (this.attrs.class ?? '').split(/\s+/).filter(Boolean);
  }

  get textContent(): string {
    return this.children
      .map((child) => (child instanceof MockTextNode ? child.text : child.textContent))
      .join('');
  }

  set textContent(value: string) {
    this.children.length = 0;
    if (value !== '') {
      this.children.push(new MockTextNode(value));
    }
  }

  get innerHTML(): string {
    return this.children
      .map((child) => (child instanceof MockTextNode ? escapeHtml(child.text) : child.outerHTML))
      .join('');
  }

  set innerHTML(html: string) {
    this.children.length = 0;
    if (!html) return;
    parseHtmlInto(html, this, this.ownerDocument);
  }

  get outerHTML(): string {
    const attrParts = Object.entries(this.attrs).map(
      ([k, v]) => `${k}="${escapeHtml(v)}"`
    );
    const attrsStr = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';
    return `<${this.tagName}${attrsStr}>${this.innerHTML}</${this.tagName}>`;
  }

  appendChild(child: MockElement): MockElement {
    this.children.push(child);
    return child;
  }

  addEventListener(event: string, listener: () => void): void {
    if (!this.listeners[event]) {
      this.listeners[event] = [];
    }
    this.listeners[event].push(listener);
  }

  click(): void {
    for (const fn of this.listeners.click ?? []) {
      fn();
    }
  }

  querySelectorAll(selector: string): MockElement[] {
    const matches: MockElement[] = [];
    const targetClass = selector.startsWith('.') ? selector.slice(1) : null;

    const walk = (el: MockElement): void => {
      for (const child of el.children) {
        if (child instanceof MockElement) {
          if (targetClass && child.classList.includes(targetClass)) {
            matches.push(child);
          } else if (!targetClass && child.tagName === selector.toLowerCase()) {
            matches.push(child);
          }
          walk(child);
        }
      }
    };
    walk(this);
    return matches;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MockTextNode {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

class MockDocument {
  createElement(tagName: string): MockElement {
    return new MockElement(tagName, this);
  }
}

function decodeEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseHtmlInto(html: string, root: MockElement, doc: MockDocument): void {
  const stack: MockElement[] = [root];
  const tokenRe = /(<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>)|([^<]+)/g;
  const voidTags = new Set(['br', 'img', 'hr', 'input']);

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const [, tagToken, textToken] = match;
    if (textToken !== undefined) {
      stack[stack.length - 1].children.push(new MockTextNode(decodeEntities(textToken)));
      continue;
    }

    if (tagToken.startsWith('</')) {
      const closeTag = tagToken.slice(2, -1).trim().toLowerCase();
      while (stack.length > 1) {
        const popped = stack.pop()!;
        if (popped.tagName === closeTag) break;
      }
      continue;
    }

    const inner = tagToken.slice(1, -1).trim();
    const selfClosing = inner.endsWith('/');
    const cleaned = selfClosing ? inner.slice(0, -1).trim() : inner;
    const spaceIdx = cleaned.search(/\s/);
    const tag = (spaceIdx === -1 ? cleaned : cleaned.slice(0, spaceIdx)).toLowerCase();
    const attrStr = spaceIdx === -1 ? '' : cleaned.slice(spaceIdx + 1);

    const el = new MockElement(tag, doc);
    const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrStr)) !== null) {
      el.attrs[attrMatch[1]] = decodeEntities(attrMatch[2]);
    }

    stack[stack.length - 1].children.push(el);
    if (!selfClosing && !voidTags.has(tag)) {
      stack.push(el);
    }
  }
}

function createContainer(): MockElement {
  const doc = new MockDocument();
  return doc.createElement('div');
}

function createSpyContext(overrides: Partial<PreviewContext> = {}): {
  ctx: PreviewContext;
  calls: { readBinary: number; readText: number; getAssetUrl: number; openExternal: number; quoteFile: number };
} {
  const calls = {
    readBinary: 0,
    readText: 0,
    getAssetUrl: 0,
    openExternal: 0,
    quoteFile: 0,
  };

  const ctx: PreviewContext = {
    relativePath: 'attachments/customer-inquiry.eml',
    readBinary: async () => {
      calls.readBinary += 1;
      throw new Error('readBinary must not be called for email metadata card');
    },
    readText: async () => {
      calls.readText += 1;
      throw new Error('readText must not be called for email metadata card');
    },
    getAssetUrl: async () => {
      calls.getAssetUrl += 1;
      throw new Error('getAssetUrl must not be called for email metadata card');
    },
    getFileInfo: async () => ({
      name: 'customer-inquiry.eml',
      size: 24576,
      modifiedAt: '2026-12-01T10:30:00Z',
    }),
    onOpenExternal: () => {
      calls.openExternal += 1;
    },
    onQuoteFile: () => {
      calls.quoteFile += 1;
    },
    ...overrides,
  };

  return { ctx, calls };
}

test('mountEmailMetadataCard renders .eml metadata card without reading email contents', async () => {
  const container = createContainer();
  const { ctx, calls } = createSpyContext();

  const handle = await mountEmailMetadataCard(container as unknown as HTMLElement, ctx);

  assert.equal(calls.readBinary, 0);
  assert.equal(calls.readText, 0);
  assert.equal(calls.getAssetUrl, 0);

  const header = container.querySelector('.sb-preview-header');
  assert.ok(header);
  assert.equal(header.querySelector('.sb-preview-badge')?.textContent, 'EML');
  assert.equal(header.querySelector('.sb-preview-title')?.textContent, 'customer-inquiry.eml');

  const card = container.querySelector('.sb-email-card');
  assert.ok(card);
  assert.equal(card.querySelector('.sb-email-badge')?.textContent, 'EML');
  assert.equal(card.querySelector('.sb-email-filename')?.textContent, 'customer-inquiry.eml');

  const html = container.innerHTML;
  assert.ok(html.includes('attachments/customer-inquiry.eml'));
  assert.ok(html.includes('Internet Email Message (.eml)'));
  assert.ok(html.includes('24.0 KB (24,576 bytes)'));
  assert.ok(html.includes('2026-12-01 10:30:00 UTC'));
  assert.ok(html.includes('title="2026-12-01T10:30:00Z"'));
  assert.ok(
    card.querySelector('.sb-email-note')?.textContent.includes('Email contents are not parsed inline')
  );

  const openButtons = container.querySelectorAll('.sb-open-external-btn');
  assert.equal(openButtons.length, 2);
  for (const btn of openButtons) {
    assert.equal(btn.textContent, 'Open in Native App');
    btn.click();
  }
  assert.equal(calls.openExternal, 2);

  const quoteButtons = container.querySelectorAll('.sb-preview-quote-btn');
  assert.equal(quoteButtons.length, 2);
  for (const btn of quoteButtons) {
    btn.click();
  }
  assert.equal(calls.quoteFile, 2);

  assert.equal(container.querySelector('.sb-bloat-banner'), null);

  handle.destroy();
  assert.equal(container.innerHTML, '');
});

test('mountEmailMetadataCard renders .msg metadata card and omits Quote button when absent', async () => {
  const container = createContainer();
  const { ctx, calls } = createSpyContext({
    relativePath: 'mail/approval.MSG',
    getFileInfo: async () => ({
      name: 'approval.MSG',
      size: 1024 * 1024,
      modifiedAt: '2026-11-15T08:00:00Z',
    }),
    onQuoteFile: undefined,
  });

  await mountEmailMetadataCard(container as unknown as HTMLElement, ctx);

  assert.equal(calls.readBinary, 0);
  assert.equal(calls.readText, 0);

  const card = container.querySelector('.sb-email-card');
  assert.ok(card);
  assert.equal(card.querySelector('.sb-email-badge')?.textContent, 'MSG');
  assert.equal(card.querySelector('.sb-email-filename')?.textContent, 'approval.MSG');
  assert.ok(container.innerHTML.includes('Outlook Message (.msg)'));
  assert.ok(container.innerHTML.includes('1.00 MB (1,048,576 bytes)'));
  assert.ok(container.innerHTML.includes('2026-11-15 08:00:00 UTC'));
  assert.equal(container.querySelectorAll('.sb-preview-quote-btn').length, 0);

  const openButtons = container.querySelectorAll('.sb-open-external-btn');
  assert.equal(openButtons.length, 2);
  openButtons[1].click();
  assert.equal(calls.openExternal, 1);
});

test('mountEmailMetadataCard escapes XSS characters in filename, path, and modifiedAt', async () => {
  const container = createContainer();
  const maliciousName = `<img src=x onerror="alert(1)"> & 'test'.eml`;
  const maliciousPath = `inbox/<script>alert("xss")</script>/${maliciousName}`;
  const maliciousDate = `" onmouseover="alert(2)`;

  const { ctx } = createSpyContext({
    relativePath: maliciousPath,
    getFileInfo: async () => ({
      name: maliciousName,
      size: 512,
      modifiedAt: maliciousDate,
    }),
  });

  await mountEmailMetadataCard(container as unknown as HTMLElement, ctx);

  const cardHtml = container.querySelector('.sb-email-card')!.innerHTML;
  assert.equal(cardHtml.includes('<script>'), false);
  assert.equal(cardHtml.includes('<img '), false);
  assert.ok(cardHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(cardHtml.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;test&#39;.eml'));
  assert.ok(cardHtml.includes('title="&quot; onmouseover=&quot;alert(2)"'));
  assert.equal(container.querySelector('.sb-email-filename')?.textContent, maliciousName);
});

test('mountEmailMetadataCard renders bloat guardrail only when file size exceeds 10 MB', async () => {
  const smallContainer = createContainer();
  const { ctx: smallCtx } = createSpyContext({
    getFileInfo: async () => ({
      name: 'exact-limit.eml',
      size: REPO_BLOAT_BYTES,
      modifiedAt: '2026-12-01T00:00:00Z',
    }),
  });
  await mountEmailMetadataCard(smallContainer as unknown as HTMLElement, smallCtx);
  assert.equal(smallContainer.querySelector('.sb-bloat-banner'), null);

  const largeContainer = createContainer();
  const { ctx: largeCtx } = createSpyContext({
    getFileInfo: async () => ({
      name: 'huge-thread.eml',
      size: REPO_BLOAT_BYTES + 1,
      modifiedAt: '2026-12-01T00:00:00Z',
    }),
  });
  await mountEmailMetadataCard(largeContainer as unknown as HTMLElement, largeCtx);
  const banner = largeContainer.querySelector('.sb-bloat-banner');
  assert.ok(banner);
  assert.ok(banner.textContent.includes('Large Binary'));
});

test('mountEmailMetadataCard degrades gracefully when getFileInfo fails', async () => {
  const container = createContainer();
  const { ctx, calls } = createSpyContext({
    relativePath: 'folder/broken-info.eml',
    getFileInfo: async () => {
      throw new Error('stat <failed>');
    },
  });

  await mountEmailMetadataCard(container as unknown as HTMLElement, ctx);

  assert.equal(calls.readBinary, 0);
  assert.equal(calls.readText, 0);

  const warning = container.querySelector('.sb-email-warning');
  assert.ok(warning);
  assert.ok(warning.textContent.includes('stat <failed>'));
  assert.equal(warning.innerHTML.includes('<failed>'), false);

  assert.equal(container.querySelector('.sb-email-filename')?.textContent, 'broken-info.eml');
  assert.ok(container.innerHTML.includes('Unknown'));

  const openButtons = container.querySelectorAll('.sb-open-external-btn');
  assert.equal(openButtons.length, 2);
  openButtons[0].click();
  assert.equal(calls.openExternal, 1);
});
