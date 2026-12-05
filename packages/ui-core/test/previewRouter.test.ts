import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  classifyPreviewFile,
  formatByteSize,
  isBinaryOrReferencePreview,
  REPO_BLOAT_BYTES,
  renderBloatGuardrailHtml,
} from '../src/previews/previewTypes.ts';
import { mountBinaryPreview } from '../src/previews/previewRouter.ts';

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
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['ID', 'Status'],
    ['001', 'Approved'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Summary');
  const xlsxBytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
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
