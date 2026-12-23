import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  classifyPreviewFile,
  formatByteSize,
  isBinaryOrReferencePreview,
  loadBinaryPreviewBytes,
  MAX_BINARY_PREVIEW_BYTES,
  PreviewFileTooLargeError,
  REPO_BLOAT_BYTES,
  renderBloatGuardrailHtml,
} from '../src/previews/previewTypes.ts';
import { mountBinaryPreview, mountCurrentBinaryPreview } from '../src/previews/previewRouter.ts';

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
    src = '';
    alt = '';
    draggable = false;
    naturalWidth = 0;
    naturalHeight = 0;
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
    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      }
    }
    addEventListener(type: string, cb: (ev: any) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, cb: (ev: any) => void) {
      const list = this.listeners.get(type) ?? [];
      this.listeners.set(
        type,
        list.filter((fn) => fn !== cb)
      );
    }
    querySelector(sel: string): SimpleEl | null {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      const walk = (el: SimpleEl): SimpleEl | null => {
        for (const c of el.children) {
          if (cls && c.className.split(/\s+/).includes(cls)) return c;
          const nested = walk(c);
          if (nested) return nested;
        }
        return null;
      };
      return walk(this);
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
    body: null as any,
    listeners: new Map<string, Array<(ev: any) => void>>(),
    createElement(tag: string) {
      return new SimpleEl(tag, doc);
    },
    addEventListener(type: string, cb: (ev: any) => void) {
      const list = doc.listeners.get(type) ?? [];
      list.push(cb);
      doc.listeners.set(type, list);
    },
    removeEventListener(type: string, cb: (ev: any) => void) {
      const list = doc.listeners.get(type) ?? [];
      doc.listeners.set(
        type,
        list.filter((fn: any) => fn !== cb)
      );
    },
  };
  doc.body = new SimpleEl('body', doc);
  return doc;
}

test('classifyPreviewFile classifies images, spreadsheets, delimited data, emails, office files, and markdown', () => {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp', '.ico']) {
    assert.equal(classifyPreviewFile(`assets/diagram${ext}`), 'image');
    assert.equal(isBinaryOrReferencePreview(`assets/diagram${ext}`), true);
  }
  assert.equal(classifyPreviewFile('data/budget.xlsx'), 'spreadsheet');
  assert.equal(classifyPreviewFile('data/export.csv'), 'delimited');
  assert.equal(classifyPreviewFile('data/export.tsv'), 'delimited');
  assert.equal(classifyPreviewFile('mail/signoff.eml'), 'email');
  assert.equal(classifyPreviewFile('mail/signoff.msg'), 'email');
  assert.equal(classifyPreviewFile('docs/requirements.pdf'), 'pdf');
  assert.equal(classifyPreviewFile('docs/brief.docx'), 'docx');
  assert.equal(classifyPreviewFile('docs/brief.pptx'), 'pptx');
  assert.equal(classifyPreviewFile('specs/payment.md'), 'markdown');
  assert.equal(isBinaryOrReferencePreview('specs/payment.md'), false);
});

test('formatByteSize and renderBloatGuardrailHtml enforce 10 MB guardrail', () => {
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(renderBloatGuardrailHtml(REPO_BLOAT_BYTES), '');
  const banner = renderBloatGuardrailHtml(REPO_BLOAT_BYTES + 1024);
  assert.match(banner, /sb-bloat-banner/);
  assert.match(banner, /Git LFS/);
});

test('mountBinaryPreview lazy-routes images, xlsx, and emails and falls back with Open in Native App on error', async () => {
  const doc = createSimpleDoc();
  const container = doc.createElement('div');
  let opened = 0;

  // 1. Image route
  const imgHandle = await mountBinaryPreview(container, {
    relativePath: 'assets/flow.png',
    readBinary: async () => new Uint8Array(),
    readText: async () => '',
    getAssetUrl: async () => 'https://webview/flow.png',
    getFileInfo: async () => ({ name: 'flow.png', size: 1024, modifiedAt: '2026-01-01T00:00:00Z' }),
    onOpenExternal: () => {
      opened++;
    },
  });
  assert.equal(container.querySelectorAll('img').length, 1);
  imgHandle.destroy();

  // 2. XLSX route
  const zip = new JSZip();
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>'
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c><c r="B1" t="inlineStr"><is><t>Status</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>001</t></is></c><c r="B2" t="inlineStr"><is><t>Approved</t></is></c></row></sheetData></worksheet>'
  );
  const xlsxBytes = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
  const xlsxHandle = await mountBinaryPreview(container, {
    relativePath: 'data/plan.xlsx',
    readBinary: async () => xlsxBytes,
    readText: async () => '',
    getAssetUrl: async () => '',
    getFileInfo: async () => ({ name: 'plan.xlsx', size: xlsxBytes.length, modifiedAt: '2026-01-01T00:00:00Z' }),
    onOpenExternal: () => {
      opened++;
    },
  });
  assert.equal(container.querySelectorAll('.sb-sheet-tab').length, 1);
  xlsxHandle.destroy();

  // 3. Email route
  const emailHandle = await mountBinaryPreview(container, {
    relativePath: 'mail/approval.msg',
    readBinary: async () => new Uint8Array(),
    readText: async () => '',
    getAssetUrl: async () => '',
    getFileInfo: async () => ({ name: 'approval.msg', size: 4096, modifiedAt: '2026-01-02T03:04:05Z' }),
    onOpenExternal: () => {
      opened++;
    },
  });
  assert.ok(container.querySelector('.sb-email-card'));
  emailHandle.destroy();

  // 4. Error fallback keeps Open in Native App button
  const errHandle = await mountBinaryPreview(container, {
    relativePath: 'data/broken.csv',
    readBinary: async () => new Uint8Array(),
    readText: async () => {
      throw new Error('Disk read error');
    },
    getAssetUrl: async () => '',
    getFileInfo: async () => ({ name: 'broken.csv', size: 0, modifiedAt: '' }),
    onOpenExternal: () => {
      opened++;
    },
  });
  const extBtn = container.querySelector('.sb-open-external-btn');
  assert.ok(extBtn);
  extBtn.listeners.get('click')?.[0]({});
  assert.equal(opened, 1);
  errHandle.destroy();
});

test('mountBinaryPreview blocks files exceeding maxPreviewBytes without calling readBinary or getAssetUrl', async () => {
  const doc = createSimpleDoc();
  const container = doc.createElement('div');
  let readBinaryCalls = 0;
  let getAssetUrlCalls = 0;
  let openExternalCalls = 0;

  assert.equal(MAX_BINARY_PREVIEW_BYTES, 50 * 1024 * 1024);

  const handle = await mountBinaryPreview(container, {
    relativePath: 'docs/huge-spec.pdf',
    maxPreviewBytes: 1024,
    readBinary: async () => {
      readBinaryCalls++;
      return new Uint8Array(2048);
    },
    readText: async () => '',
    getAssetUrl: async () => {
      getAssetUrlCalls++;
      return 'https://webview/huge-spec.pdf';
    },
    getFileInfo: async () => ({
      name: 'huge-spec.pdf',
      size: 2048,
      modifiedAt: '2026-01-01T00:00:00Z',
    }),
    onOpenExternal: () => {
      openExternalCalls++;
    },
  });

  assert.equal(readBinaryCalls, 0);
  assert.equal(getAssetUrlCalls, 0);
  assert.match(container.textContent, /Too large to preview/);
  assert.match(container.textContent, /2\.0 KB/);
  assert.match(container.textContent, /1\.0 KB/);

  const openBtn = container.querySelector('.sb-preview-open-external');
  assert.ok(openBtn);
  assert.equal(openBtn.textContent, 'Open in default app');
  openBtn.listeners.get('click')?.[0]({});
  assert.equal(openExternalCalls, 1);

  handle.destroy();
  assert.equal(container.innerHTML, '');
});

test('mountBinaryPreview catches PreviewFileTooLargeError when getFileInfo is unavailable', async () => {
  const doc = createSimpleDoc();
  const container = doc.createElement('div');
  let openExternalCalls = 0;

  const handle = await mountBinaryPreview(container, {
    relativePath: 'data/oversized.xlsx',
    maxPreviewBytes: 512,
    readBinary: async () => new Uint8Array(1024),
    readText: async () => '',
    getAssetUrl: async () => '',
    getFileInfo: async () => {
      throw new Error('stat unavailable');
    },
    onOpenExternal: () => {
      openExternalCalls++;
    },
  });

  assert.match(container.textContent, /Too large to preview/);
  assert.match(container.textContent, /1\.0 KB/);
  assert.match(container.textContent, /512 B/);

  const openBtn = container.querySelector('.sb-preview-open-external');
  assert.ok(openBtn);
  openBtn.listeners.get('click')?.[0]({});
  assert.equal(openExternalCalls, 1);
  handle.destroy();
});

test('loadBinaryPreviewBytes prefers getAssetUrl + fetch, falls back to readBinary, and enforces maxPreviewBytes', async () => {
  const originalFetch = globalThis.fetch;

  try {
    // 1. Prefers getAssetUrl + fetch when available
    let readBinaryCalls = 0;
    const expected = new Uint8Array([1, 2, 3, 4]);
    globalThis.fetch = (async () => ({
      ok: true,
      headers: new Headers({ 'content-length': String(expected.byteLength) }),
      arrayBuffer: async () => expected.buffer,
    })) as unknown as typeof fetch;

    const fetched = await loadBinaryPreviewBytes({
      relativePath: 'docs/a.pdf',
      getAssetUrl: async () => 'https://webview/a.pdf',
      readBinary: async () => {
        readBinaryCalls++;
        return new Uint8Array([9]);
      },
      readText: async () => '',
      getFileInfo: async () => ({ name: 'a.pdf', size: 4, modifiedAt: '' }),
      onOpenExternal: () => {},
    });
    assert.deepEqual(Array.from(fetched), [1, 2, 3, 4]);
    assert.equal(readBinaryCalls, 0);

    // 2. Throws PreviewFileTooLargeError on Content-Length exceeding maxPreviewBytes (no fallback)
    let arrayBufferCalled = false;
    globalThis.fetch = (async () => ({
      ok: true,
      headers: new Headers({ 'content-length': '2048' }),
      arrayBuffer: async () => {
        arrayBufferCalled = true;
        return new Uint8Array(2048).buffer;
      },
    })) as unknown as typeof fetch;

    await assert.rejects(
      () =>
        loadBinaryPreviewBytes({
          relativePath: 'docs/big.pdf',
          maxPreviewBytes: 1024,
          getAssetUrl: async () => 'https://webview/big.pdf',
          readBinary: async () => {
            readBinaryCalls++;
            return new Uint8Array([1]);
          },
          readText: async () => '',
          getFileInfo: async () => ({ name: 'big.pdf', size: 2048, modifiedAt: '' }),
          onOpenExternal: () => {},
        }),
      (err: unknown) =>
        err instanceof PreviewFileTooLargeError && err.sizeBytes === 2048 && err.maxBytes === 1024
    );
    assert.equal(arrayBufferCalled, false);
    assert.equal(readBinaryCalls, 0);

    // 3. Falls back to readBinary when fetch throws
    globalThis.fetch = (async () => {
      throw new Error('network blocked');
    }) as unknown as typeof fetch;

    const fallbackBytes = await loadBinaryPreviewBytes({
      relativePath: 'docs/fallback.pdf',
      getAssetUrl: async () => 'https://webview/fallback.pdf',
      readBinary: async () => {
        readBinaryCalls++;
        return new Uint8Array([7, 8]);
      },
      readText: async () => '',
      getFileInfo: async () => ({ name: 'fallback.pdf', size: 2, modifiedAt: '' }),
      onOpenExternal: () => {},
    });
    assert.deepEqual(Array.from(fallbackBytes), [7, 8]);
    assert.equal(readBinaryCalls, 1);

    // 4. Throws PreviewFileTooLargeError when readBinary bytes exceed maxPreviewBytes
    await assert.rejects(
      () =>
        loadBinaryPreviewBytes({
          relativePath: 'docs/too-big-fallback.pdf',
          maxPreviewBytes: 4,
          getAssetUrl: async () => '',
          readBinary: async () => new Uint8Array(8),
          readText: async () => '',
          getFileInfo: async () => ({ name: 'too-big-fallback.pdf', size: 8, modifiedAt: '' }),
          onOpenExternal: () => {},
        }),
      (err: unknown) =>
        err instanceof PreviewFileTooLargeError && err.sizeBytes === 8 && err.maxBytes === 4
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mountCurrentBinaryPreview: a stale preview leaves the newer document alone', async () => {
  const makeEl = (): any => ({
    childNodes: [] as any[],
    parent: null as any,
    ownerDocument: { createElement: () => makeEl() },
    addEventListener() {},
    set innerHTML(_v: string) {
      this.childNodes = [];
    },
    appendChild(child: any) {
      child.parent = this;
      this.childNodes.push(child);
      return child;
    },
    remove() {
      if (this.parent) this.parent.childNodes = this.parent.childNodes.filter((c: any) => c !== this);
    },
    replaceWith(...nodes: any[]) {
      const at = this.parent.childNodes.indexOf(this);
      if (at < 0) return;
      nodes.forEach((n) => (n.parent = this.parent));
      this.parent.childNodes.splice(at, 1, ...nodes);
    },
  });
  const docEl = makeEl();
  const newer = makeEl();
  let release: (info: any) => void = () => {};
  // Too large on purpose: the router then draws its own panel, with no preview module involved.
  const ctx = {
    relativePath: 'big.pdf',
    maxPreviewBytes: 1,
    getFileInfo: () => new Promise((resolve) => (release = resolve)),
    onOpenExternal: () => {},
  } as any;
  let current = true;
  const pending = mountCurrentBinaryPreview(docEl, ctx, () => current);
  // The user opens another document while the preview is still loading.
  current = false;
  docEl.innerHTML = '';
  docEl.appendChild(newer);
  ctx.maxPreviewBytes = 1;
  release({ name: 'big.pdf', size: 10, modifiedAt: '' });
  assert.equal(await pending, null);
  assert.deepEqual(docEl.childNodes, [newer]);
});
