import test from 'node:test';
import assert from 'node:assert/strict';
import { embedFrameHeight, loadDiagramFont, parseEmbedSize, supportsEmbedView } from '../src/diagrams/diagramEmbed.ts';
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
