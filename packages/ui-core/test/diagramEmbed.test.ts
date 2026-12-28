import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmbedControls,
  embedFrameHeight,
  loadDiagramFont,
  mountFullscreenControl,
  parseEmbedSize,
  supportsEmbedView,
  supportsHostActions,
} from '../src/diagrams/diagramEmbed.ts';
import { injectDiagramHostScript } from '../src/diagrams/diagramInteraction.ts';
import { buildUltimateDiagramHtml } from '../src/diagrams/ultimateDiagram/renderer.ts';

const page = (meta: string) => `<!DOCTYPE html><html><head>${meta}</head><body></body></html>`;

test('supportsEmbedView reads the tag that the skill writes', () => {
  assert.equal(supportsEmbedView(page('<meta name="diagram-host-views" content="full embed">')), true);
  assert.equal(supportsEmbedView(page('<meta name="diagram-host-views" content="embed">')), true);
  assert.equal(supportsEmbedView(page('<meta name="diagram-host-views" content="full">')), false);
  assert.equal(supportsEmbedView(page('<meta name="diagram-host-views" content="full embedded">')), false);
  assert.equal(supportsEmbedView(page('')), false);
});

test('a page with the embed view is not switched to Present mode by the host script', async () => {
  const built = await buildUltimateDiagramHtml('flowchart', 'flowchart LR\n  A --> B');
  const embed = supportsEmbedView(built.html);
  assert.equal(injectDiagramHostScript(built.html, null, true).includes('if(true)return;'), embed);
  assert.equal(injectDiagramHostScript(page(''), null, true).includes('if(true)return;'), false);
});

test('parseEmbedSize refuses what is not a size', () => {
  const size = { width: 600, height: 200, padX: 16, padY: 16 };
  assert.deepEqual(parseEmbedSize({ type: 'diagram-size', ...size }), size);
  assert.deepEqual(parseEmbedSize({ ...size, width: null }), { ...size, width: null });
  for (const bad of [null, 'x', {}, { ...size, height: 0 }, { ...size, height: Infinity }, { ...size, width: undefined }, { ...size, padY: -1 }, { ...size, padX: '16' }]) {
    assert.equal(parseEmbedSize(bad), null);
  }
});

test('embedFrameHeight follows the drawing, never enlarges it, and stays inside the window', () => {
  const pad = { padX: 16, padY: 16 };
  assert.equal(embedFrameHeight({ width: 600, height: 200, ...pad }, 700), 216);
  assert.equal(embedFrameHeight({ width: 1368, height: 400, ...pad }, 700), 216);
  assert.equal(embedFrameHeight({ width: null, height: 341, padX: 0, padY: 0 }, 700), 341);
  assert.equal(embedFrameHeight({ width: 100, height: 20, ...pad }, 700), 80);
  assert.equal(embedFrameHeight({ width: 600, height: 5000, ...pad }, 700, 800), 720);
  assert.equal(embedFrameHeight({ width: 600, height: 5000, ...pad }, 700, 3000), 960);
});

test('loadDiagramFont sends the files of the app font, and nothing when one cannot be read', async () => {
  class CSSFontFaceRule {
    style: { getPropertyValue: (name: string) => string };
    constructor(values: Record<string, string>) {
      this.style = { getPropertyValue: (name) => values[name] ?? '' };
    }
  }
  const card = (family: string, rules: unknown[]) =>
    ({
      ownerDocument: {
        baseURI: 'https://app.test/',
        styleSheets: [{ href: 'https://app.test/css/app.css', cssRules: rules }, { get cssRules() { throw new Error('other origin'); } }],
        defaultView: { getComputedStyle: () => ({ getPropertyValue: () => `"${family}", sans-serif` }) },
      },
    }) as unknown as HTMLElement;
  const face = (family: string, extra = {}) =>
    new CSSFontFaceRule({ 'font-family': `"${family}"`, src: 'url("../fonts/a.woff2") format("woff2")', 'font-weight': '100 900', ...extra });
  const prevFetch = globalThis.fetch;
  const urls: string[] = [];
  let ok = true;
  globalThis.fetch = (async (url: URL) => {
    urls.push(String(url));
    return { ok, status: 404, arrayBuffer: async () => new ArrayBuffer(4) };
  }) as unknown as typeof fetch;
  try {
    const font = await loadDiagramFont(card('App One', [face('App One'), face('App One', { 'font-style': 'italic' }), face('Other')]));
    assert.deepEqual(urls, ['https://app.test/fonts/a.woff2']);
    assert.equal(font?.family, 'App One');
    assert.deepEqual(font?.faces.map((f) => [f.data.byteLength, f.weight, f.unicodeRange]), [[4, '100 900', 'U+0-10FFFF']]);
    ok = false;
    assert.equal(await loadDiagramFont(card('App Two', [face('App Two')])), null);
    assert.equal(await loadDiagramFont(card('Segoe UI', [])), null);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

function makeEmbedHarness() {
  class FakeClassList {
    private set = new Set<string>();
    add(...names: string[]) {
      for (const n of names) this.set.add(n);
    }
    remove(...names: string[]) {
      for (const n of names) this.set.delete(n);
    }
    toggle(name: string, force?: boolean) {
      if (force === undefined) {
        if (this.set.has(name)) {
          this.set.delete(name);
          return false;
        }
        this.set.add(name);
        return true;
      }
      if (force) this.set.add(name);
      else this.set.delete(name);
      return force;
    }
    contains(name: string) {
      return this.set.has(name);
    }
  }

  class FakeEl {
    tagName: string;
    ownerDocument: FakeDoc;
    parentElement: FakeEl | null = null;
    children: FakeEl[] = [];
    classList = new FakeClassList();
    attrs = new Map<string, string>();
    listeners = new Map<string, Array<(e?: unknown) => void>>();
    style: Record<string, string> = {};
    type = '';
    title = '';
    textContent = '';
    innerHTML = '';
    disabled = false;
    hidden = false;
    offsetHeight = 0;
    private _className = '';

    constructor(tagName: string, doc: FakeDoc) {
      this.tagName = tagName;
      this.ownerDocument = doc;
    }
    get className() {
      return this._className;
    }
    set className(val: string) {
      this._className = val;
      this.classList = new FakeClassList();
      for (const token of val.split(/\s+/).filter(Boolean)) {
        this.classList.add(token);
      }
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    addEventListener(type: string, cb: (e?: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    click() {
      for (const cb of this.listeners.get('click') ?? []) cb();
    }
    focus() {}
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
    appendChild(child: FakeEl) {
      child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes: FakeEl[]) {
      for (const n of nodes) this.appendChild(n);
    }
    prepend(...nodes: FakeEl[]) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        n.remove();
        n.parentElement = this;
        this.children.unshift(n);
      }
    }
    replaceChildren(...nodes: FakeEl[]) {
      for (const child of [...this.children]) child.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(target: FakeEl): boolean {
      if (target === this) return true;
      return this.children.some((c) => c.contains(target));
    }
    querySelector(): FakeEl | null {
      return null;
    }
  }

  class FakeDoc {
    fullscreenElement: FakeEl | null = null;
    defaultView = { requestAnimationFrame: (cb: () => void) => cb() };
    listeners = new Map<string, Array<(e?: unknown) => void>>();
    createElement(tag: string) {
      return new FakeEl(tag, this);
    }
    addEventListener(type: string, cb: (e?: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(cb);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, cb: (e?: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      this.listeners.set(
        type,
        list.filter((fn) => fn !== cb)
      );
    }
  }

  const doc = new FakeDoc();
  const card = new FakeEl('div', doc);
  const actionsEl = new FakeEl('div', doc);
  card.appendChild(actionsEl);
  const posted: Array<Record<string, unknown>> = [];
  const fullscreen = mountFullscreenControl(doc as unknown as Document, card as unknown as HTMLElement, false);
  const controls = createEmbedControls(card as unknown as HTMLElement, {
    actionsEl: actionsEl as unknown as HTMLElement,
    fullscreen,
    interaction: { activate() {}, resetSize() {} },
    post: (msg) => posted.push(msg),
    canEdit: () => true,
  });
  return { card, actionsEl, fullscreen, controls, posted };
}

test('supportsHostActions detects diagram-host-actions meta tag with done', () => {
  assert.equal(supportsHostActions(page('<meta name="diagram-host-actions" content="done cancel">')), true);
  assert.equal(supportsHostActions(page('<meta name="diagram-host-actions" content="done">')), true);
  assert.equal(supportsHostActions(page('<meta name="diagram-host-actions" content="cancel">')), false);
  assert.equal(supportsHostActions(page('<meta name="diagram-host-actions" content="undone">')), false);
  assert.equal(supportsHostActions(page('')), false);
});

test('createEmbedControls uses native host actions when supported and preserves fallback toolbar otherwise', async () => {
  const native = makeEmbedHarness();
  native.controls.render(true, true);

  let doneCount = 0;
  let cancelCount = 0;
  native.controls.enterEdit({
    onDone: () => {
      doneCount += 1;
    },
    onCancel: () => {
      cancelCount += 1;
    },
  });

  assert.equal(native.card.classList.contains('has-host-actions'), true);
  assert.equal(native.card.classList.contains('sb-diagram-fullscreen'), true);
  assert.equal(native.actionsEl.children.some((el) => el.classList.contains('sb-diagram-creator-actions')), false);
  assert.deepEqual(native.controls.host(true, 'light')?.actions, {
    done: true,
    cancel: true,
    busy: false,
  });
  assert.ok(
    native.posted.some(
      (msg) =>
        msg.type === 'diagram-set-view' &&
        msg.view === 'full' &&
        JSON.stringify(msg.actions) === JSON.stringify({ done: true, cancel: true, busy: false })
    )
  );

  native.controls.setCreationBusy(true);
  assert.deepEqual(native.posted[native.posted.length - 1], {
    type: 'diagram-set-actions',
    actions: { done: true, cancel: true, busy: true },
  });
  native.controls.handleHostAction('cancel');
  assert.equal(cancelCount, 0);

  native.controls.setCreationBusy(false);
  native.controls.handleHostAction('cancel');
  assert.equal(cancelCount, 1);

  native.controls.handleHostAction('done');
  assert.equal(doneCount, 1);

  native.controls.exitEdit();
  assert.equal(native.card.classList.contains('has-host-actions'), false);
  assert.deepEqual(native.controls.host(true)?.actions, {
    done: false,
    cancel: false,
    busy: false,
  });

  // Existing diagram edit mode (no creation callbacks): done exits fullscreen cleanly and cancel is false.
  native.controls.enterEdit();
  assert.deepEqual(native.controls.host(true)?.actions, {
    done: true,
    cancel: false,
    busy: false,
  });
  native.controls.handleHostAction('done');
  assert.equal(native.card.classList.contains('sb-diagram-fullscreen'), false);
  assert.equal(native.card.classList.contains('has-host-actions'), false);
  native.fullscreen.destroy();

  // Fallback top-bar behavior when supportsHostActions is false.
  const fallback = makeEmbedHarness();
  fallback.controls.render(true, false);
  let fallbackCancel = 0;
  fallback.controls.enterEdit({
    onDone: () => {},
    onCancel: () => {
      fallbackCancel += 1;
    },
  });
  assert.equal(fallback.card.classList.contains('has-host-actions'), false);
  assert.equal(fallback.controls.host(true)?.actions, undefined);
  const creatorActions = fallback.actionsEl.children.find((el) =>
    el.classList.contains('sb-diagram-creator-actions')
  );
  assert.ok(creatorActions, 'Fallback creator actions bar should be rendered in actionsEl');
  const cancelBtn = creatorActions?.children.find((el) => el.classList.contains('sb-diagram-cancel-btn'));
  assert.ok(cancelBtn, 'Fallback Cancel button should be present');
  cancelBtn?.click();
  assert.equal(fallbackCancel, 1);
  fallback.fullscreen.destroy();
});

