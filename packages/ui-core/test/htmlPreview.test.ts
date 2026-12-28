import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSourceLineMarkers,
  injectSandboxCsp,
  locateTextLines,
  mountHtmlPage,
  prepareSandboxedSrcdoc,
  rewriteCssUrls,
  rewriteLocalAssetUrls,
  SANDBOX_CSP_META,
  stampScriptNonce,
} from '../src/diagrams/htmlPreview.ts';
import { SANDBOX_COMPAT_SCRIPT } from '../src/diagrams/sandboxCompat.ts';

const SANDBOX_HEAD = SANDBOX_CSP_META + SANDBOX_COMPAT_SCRIPT;

const strip = (s: string) => s.replace(/ data-sb-line="\d+"/g, '');

test('addSourceLineMarkers: nested tags and line numbers', () => {
  const src = '<!DOCTYPE html>\n<html><head><title>t</title></head>\n<body>\n<div>\n<p>a <b>x</b></p>\n</div>\n</body></html>';
  const out = addSourceLineMarkers(src);
  assert.match(out, /<body data-sb-line="3">/);
  assert.match(out, /<div data-sb-line="4">/);
  assert.match(out, /<p data-sb-line="5">/);
  assert.match(out, /<b data-sb-line="5">/);
  assert.doesNotMatch(out, /<html data-sb-line/);
  assert.doesNotMatch(out, /<title data-sb-line/);
  assert.equal(strip(out), src);
});

test('addSourceLineMarkers: multi-line tag, quoted > in attribute, self-closing', () => {
  const src = '<body>\n<a\n  title="a > b"\n  href="x">l</a>\n<img src="a.png" />\n<br/>\n</body>';
  const out = addSourceLineMarkers(src);
  assert.match(out, /<a data-sb-line="2"\n  title="a > b"/);
  assert.match(out, /<img data-sb-line="5" src="a.png" \/>/);
  assert.match(out, /<br data-sb-line="6"\/>/);
  assert.equal(strip(out), src);
});

test('addSourceLineMarkers: raw text, comments, cdata untouched', () => {
  const src =
    '<body>\n<script>var a="<div>";</script>\n<style>p > a {}</style>\n<!-- <p>no</p> -->\n<textarea><b>x</b></textarea>\n<![CDATA[ <i> ]]>\n<p>ok</p>\n</body>';
  const out = addSourceLineMarkers(src);
  assert.match(out, /<script data-sb-line="2">var a="<div>";<\/script>/);
  assert.match(out, /<style data-sb-line="3">p > a \{\}<\/style>/);
  assert.match(out, /<!-- <p>no<\/p> -->/);
  assert.match(out, /<textarea data-sb-line="5"><b>x<\/b><\/textarea>/);
  assert.match(out, /<!\[CDATA\[ <i> \]\]>/);
  assert.match(out, /<p data-sb-line="7">ok/);
  assert.equal(strip(out), src);
});

test('addSourceLineMarkers: no body, CRLF, idempotent', () => {
  const frag = '<h1>T</h1>\r\n<p>x</p>';
  const out = addSourceLineMarkers(frag);
  assert.match(out, /<h1 data-sb-line="1">/);
  assert.match(out, /<p data-sb-line="2">/);
  assert.equal(strip(out), frag);
  assert.equal(addSourceLineMarkers(out), out);
  const headOnly = '<html><head></head>\n<p>x</p></html>';
  const o2 = addSourceLineMarkers(headOnly);
  assert.match(o2, /<p data-sb-line="2">/);
  assert.doesNotMatch(o2, /<html data-sb-line/);
});

test('rewriteLocalAssetUrls: rewrites assets, leaves links and absolutes', async () => {
  const calls: string[] = [];
  const resolve = async (p: string) => {
    calls.push(p);
    return p.includes('missing') ? null : `vsc://${p}`;
  };
  const html = [
    '<link rel="stylesheet" href="style.css">',
    '<script src="./app.js"></script>',
    '<img src="../img/a.png?v=1#x" srcset="a.png 1x, data:image/png;base64,AA,BB 2x, ../b.png 2x">',
    '<img src="missing.png">',
    '<video poster="p.jpg"></video>',
    '<div style="background:url(\'bg.png\')"></div>',
    '<style>.a{background:url(f.woff)} .b{background:url("g.png")}</style>',
    '<a href="page.html">l</a>',
    '<img src="https://x/y.png"><img src="data:image/png;base64,AAA"><img src="blob:abc"><img src="//cdn/x.png"><img src="#f">',
  ].join('\n');
  const out = await rewriteLocalAssetUrls(html, resolve);
  assert.match(out, /href="vsc:\/\/style\.css"/);
  assert.match(out, /src="vsc:\/\/\.\/app\.js"/);
  assert.match(out, /src="vsc:\/\/\.\.\/img\/a\.png\?v=1#x"/);
  assert.match(out, /srcset="vsc:\/\/a\.png 1x, data:image\/png;base64,AA,BB 2x, vsc:\/\/\.\.\/b\.png 2x"/);
  assert.match(out, /src="missing\.png"/);
  assert.match(out, /poster="vsc:\/\/p\.jpg"/);
  assert.match(out, /url\('vsc:\/\/bg\.png'\)/);
  assert.match(out, /url\(vsc:\/\/f\.woff\)/);
  assert.match(out, /url\("vsc:\/\/g\.png"\)/);
  assert.match(out, /<a href="page\.html">/);
  assert.match(out, /src="https:\/\/x\/y\.png"/);
  assert.match(out, /src="data:image\/png;base64,AAA"/);
  assert.match(out, /src="blob:abc"/);
  assert.match(out, /src="\/\/cdn\/x\.png"/);
  assert.match(out, /src="#f"/);
  assert.ok(!calls.includes('page.html'));
  assert.ok(calls.includes('../img/a.png'));
});

test('rewriteLocalAssetUrls: keeps resolver query/hash and escapes quotes', async () => {
  const out = await rewriteLocalAssetUrls('<img src="a.png?v=1"><img src="b.png">', async (p) =>
    p === 'a.png' ? 'u://a.png?tok=1' : 'u://b "x".png'
  );
  assert.match(out, /src="u:\/\/a\.png\?tok=1"/);
  assert.match(out, /src="u:\/\/b%20%22x%22\.png"/);
});

test('rewriteLocalAssetUrls: keeps a data address whole, with the hash but not the query', async () => {
  const out = await rewriteLocalAssetUrls('<img src="a.svg?v=1#icon" srcset="b.png 1x, b.png 2x">', async () => 'data:image/png;base64,AA==');
  assert.equal(
    out,
    '<img src="data:image/png;base64,AA==#icon" srcset="data:image/png;base64,AA== 1x, data:image/png;base64,AA== 2x">'
  );
});

test('rewriteCssUrls: url() and both forms of @import, in the order of the file', async () => {
  const css = '@import "a.css";\n@import url(b.css) print;\n.x{background:url("c.png")}\n@import \'https://x/d.css\';';
  assert.equal(
    await rewriteCssUrls(css, async (p) => `x://${p}`),
    '@import "x://a.css";\n@import url(x://b.css) print;\n.x{background:url("x://c.png")}\n@import \'https://x/d.css\';'
  );
});

test('locateTextLines', () => {
  const src = '<p>one\n  two   three</p>\n<p>four</p>\n<p>five</p>';
  assert.deepEqual(locateTextLines(src, 'four'), { startLine: 3, endLine: 3 });
  assert.deepEqual(locateTextLines(src, 'one two three'), { startLine: 1, endLine: 2 });
  assert.deepEqual(locateTextLines(src, 'four'), { startLine: 3, endLine: 3 });
  assert.equal(locateTextLines(src, 'nope'), null);
  assert.equal(locateTextLines(src, '   '), null);
});

/* ---- mountHtmlPage with a tiny DOM mock ---- */

class El {
  tagName: string;
  children: El[] = [];
  parentNode: El | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  hidden = false;
  className = '';
  type = '';
  srcdoc = '';
  innerHTML = '';
  textContent = '';
  contentWindow: { postMessage: (m: unknown, o: string) => void; sent: unknown[] } | null = null;
  classList = {
    toggle: (_c: string, _f?: boolean) => true,
  };
  ownerDocument: unknown;
  constructor(tag: string, doc: unknown) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    if (this.tagName === 'IFRAME') {
      const sent: unknown[] = [];
      this.contentWindow = { sent, postMessage: (m) => void sent.push(m) };
    }
  }
  setAttribute(n: string, v: string) {
    this.attributes.set(n, v);
  }
  getAttribute(n: string) {
    return this.attributes.get(n) ?? null;
  }
  appendChild(c: El) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  addEventListener(t: string, fn: (e: unknown) => void) {
    this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]);
  }
  removeEventListener(t: string, fn: (e: unknown) => void) {
    this.listeners.set(t, (this.listeners.get(t) ?? []).filter((f) => f !== fn));
  }
  fire(t: string) {
    for (const f of this.listeners.get(t) ?? []) f({});
  }
  getBoundingClientRect() {
    return { top: 100, left: 50, bottom: 600, right: 450, width: 400, height: 500 };
  }
  find(pred: (e: El) => boolean): El | undefined {
    if (pred(this)) return this;
    for (const c of this.children) {
      const r = c.find(pred);
      if (r) return r;
    }
    return undefined;
  }
}

function setup(over: Record<string, unknown> = {}) {
  const winListeners: Array<(e: unknown) => void> = [];
  const win = {
    addEventListener: (_t: string, fn: (e: unknown) => void) => void winListeners.push(fn),
    removeEventListener: (_t: string, fn: (e: unknown) => void) => {
      const i = winListeners.indexOf(fn);
      if (i >= 0) winListeners.splice(i, 1);
    },
  };
  const doc: Record<string, unknown> = { defaultView: win };
  doc.createElement = (t: string) => new El(t, doc);
  const container = new El('div', doc);
  const calls = { ext: [] as string[], local: [] as unknown[], ed: 0, picks: [] as any[] };
  const handle = mountHtmlPage(container as unknown as HTMLElement, {
    path: 'a/page.html',
    html: '<body>\n<p>hi</p>\n</body>',
    openInTextEditorLabel: 'View source',
    sourceMode: 'inline',
    renderSourceHtml: (t) => `<pre>${t.length}</pre>`,
    onOpenExternalLink: (u) => calls.ext.push(u),
    onOpenLocalLink: (p, h) => calls.local.push([p, h]),
    onOpenInTextEditor: () => void calls.ed++,
    onReviewPick: (p) => calls.picks.push(p),
    ...over,
  });
  const iframe = handle.getIframe() as unknown as El;
  const emit = (data: unknown, source: unknown) => winListeners.forEach((f) => f({ data, source }));
  return { handle, container, iframe, calls, emit, winListeners };
}

test('mountHtmlPage: sandbox, srcdoc markers and helper script', () => {
  const { handle, iframe } = setup();
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts');
  assert.match(iframe.srcdoc, /<p data-sb-line="2">hi/);
  assert.match(iframe.srcdoc, /data-sb-page-script/);
  assert.match(iframe.srcdoc, /data-sb-host-script/);
  assert.equal(handle.getCard().className, 'sb-html-page-card');
  assert.equal(iframe.className, 'sb-html-page-iframe');
});

test('mountHtmlPage: link messages are source-checked and classified', () => {
  const { iframe, calls, emit } = setup();
  emit({ type: 'sb-page-link', href: 'https://x.dev/a' }, { other: true });
  assert.equal(calls.ext.length, 0);
  emit({ type: 'sb-page-link', href: 'https://x.dev/a' }, iframe.contentWindow);
  emit({ type: 'sb-page-link', href: 'mailto:a@b.c' }, iframe.contentWindow);
  emit({ type: 'sb-page-link', href: '../b.html?x=1#sec' }, iframe.contentWindow);
  emit({ type: 'sb-page-link', href: 'javascript:alert(1)' }, iframe.contentWindow);
  assert.deepEqual(calls.ext, ['https://x.dev/a', 'mailto:a@b.c']);
  assert.deepEqual(calls.local, [['../b.html', 'sec']]);
});

test('mountHtmlPage: review pick adds frame offset and falls back to source lines', () => {
  const { handle, iframe, calls, emit } = setup();
  const rect = { top: 10, left: 5, bottom: 30, right: 25 };
  emit({ type: 'sb-review-pick', kind: 'block', startLine: 2, endLine: 2, text: 'hi', rect }, iframe.contentWindow);
  assert.equal(calls.picks.length, 0, 'ignored while review mode is off');
  handle.setReviewMode(true);
  emit({ type: 'sb-review-pick', kind: 'block', startLine: 2, endLine: 2, text: 'hi', rect }, { x: 1 });
  assert.equal(calls.picks.length, 0, 'foreign source ignored');
  emit({ type: 'sb-review-pick', kind: 'block', startLine: 2, endLine: 2, text: 'hi', rect }, iframe.contentWindow);
  assert.deepEqual(calls.picks[0].rect, { top: 110, left: 55, bottom: 130, right: 75 });
  assert.equal(calls.picks[0].startLine, 2);
  emit({ type: 'sb-review-pick', kind: 'text', text: 'hi', rect }, iframe.contentWindow);
  assert.equal(calls.picks[1].startLine, 2);
  assert.equal(calls.picks[1].endLine, 2);
  assert.deepEqual((iframe.contentWindow!.sent.at(-1) as any).type, 'sb-review-mode');
});

test('mountHtmlPage: snip button and shield follow review mode', () => {
  const { handle, container } = setup();
  const snip = container.find((e) => e.getAttribute('aria-label') === 'Snip')!;
  const shield = container.find((e) => e.className === 'sb-html-page-snip-shield')!;
  assert.equal(snip.hidden, true);
  handle.setReviewMode(true);
  assert.equal(snip.hidden, false);
  snip.fire('click');
  assert.equal(shield.hidden, false);
  handle.setReviewMode(false);
  assert.equal(shield.hidden, true);
  assert.equal(snip.hidden, true);
});

test('mountHtmlPage: inline source toggle and external mode', () => {
  const { container, iframe, calls } = setup();
  const btn = container.find((e) => e.getAttribute('aria-label') === 'View source')!;
  const src = container.find((e) => e.className === 'sb-html-page-source')!;
  btn.fire('click');
  assert.equal(iframe.hidden, true);
  assert.equal(src.hidden, false);
  assert.equal(src.innerHTML, '<pre>24</pre>');
  assert.equal(btn.textContent, 'Preview');
  btn.fire('click');
  assert.equal(iframe.hidden, false);
  assert.equal(btn.textContent, 'View source');
  assert.equal(calls.ed, 0);

  const ext = setup({ sourceMode: 'external', openInTextEditorLabel: 'Open in text editor' });
  ext.container.find((e) => e.getAttribute('aria-label') === 'Open in text editor')!.fire('click');
  assert.equal(ext.calls.ed, 1);
});

test('mountHtmlPage: highlights the source only while it shows', async () => {
  const highlighted: string[] = [];
  const { handle, container } = setup({
    renderSourceHtml: (text: string) => {
      highlighted.push(text);
      return text;
    },
  });
  const toggle = container.find((e) => e.getAttribute('aria-label') === 'View source')!;
  await handle.updateContent('<p>two</p>');
  assert.deepEqual(highlighted, []);
  toggle.fire('click');
  assert.deepEqual(highlighted, ['<p>two</p>']);
  await handle.updateContent('<p>three</p>');
  assert.deepEqual(highlighted, ['<p>two</p>', '<p>three</p>']);
  toggle.fire('click');
  await handle.updateContent('<p>four</p>');
  assert.equal(highlighted.length, 2);
  toggle.fire('click');
  assert.equal(highlighted[2], '<p>four</p>');
});

test('mountHtmlPage: updateContent re-renders and embeds assets', async () => {
  const { handle, iframe } = setup({ embedAssets: async (h: string) => h.replace('a.png', 'x://a.png') });
  await new Promise((r) => setTimeout(r, 0));
  assert.doesNotMatch(iframe.srcdoc, /nothing/);
  await handle.updateContent('<body><img src="a.png"></body>');
  assert.match(iframe.srcdoc, /src="x:\/\/a\.png"/);
  assert.match(iframe.srcdoc, /data-sb-line="1"/);
  assert.ok(iframe.srcdoc.includes(SANDBOX_CSP_META));
});

test('injectSandboxCsp: injects strict CSP meta and the compat script into head, html, doctype, and fragments', () => {
  assert.equal(
    injectSandboxCsp('<html><head><title>T</title></head><body>Hi</body></html>'),
    `<html><head>${SANDBOX_HEAD}<title>T</title></head><body>Hi</body></html>`
  );
  assert.equal(
    injectSandboxCsp('<html><body>Hi</body></html>'),
    `<html><head>${SANDBOX_HEAD}</head><body>Hi</body></html>`
  );
  assert.equal(
    injectSandboxCsp('<!DOCTYPE html>\n<body>Hi</body>'),
    `<!DOCTYPE html>${SANDBOX_HEAD}\n<body>Hi</body>`
  );
  assert.equal(injectSandboxCsp('<p>Hi</p>'), `${SANDBOX_HEAD}<p>Hi</p>`);
});

test('injectSandboxCsp: an Ultimate diagram page gets the CSP but no compat script', () => {
  const page = '<button id="btn-save"></button><script id="diagram-data" type="application/json">{}</script>';
  assert.equal(injectSandboxCsp(page), SANDBOX_CSP_META + page);
});

test('stampScriptNonce: stamps nonce on real script tags only and ignores unsafe values', () => {
  const html =
    '<!-- <script>ignored()</script> --><script>a()</script><script nonce="">b()</script><script nonce="keep">c()</script><script>var s="<script>nope";</script>';
  const stamped = stampScriptNonce(html, 'n123+=');
  assert.match(stamped, /^<!-- <script>ignored\(\)<\/script> --><script nonce="n123\+=">a\(\)<\/script>/);
  assert.ok(stamped.includes('<script nonce="n123+=">b()</script>'));
  assert.ok(stamped.includes('<script nonce="keep">c()</script>'));
  assert.ok(stamped.includes('<script nonce="n123+=">var s="<script>nope";</script>'));
  assert.equal(stampScriptNonce(html, 'bad"nonce'), html);
  assert.equal(stampScriptNonce(html, undefined), html);
});

test('stampScriptNonce: skips raw-text bodies, CDATA, and quoted > attributes while handling mixed case', () => {
  const html = [
    '<!DOCTYPE html>',
    '<head>',
    '<title><script>inTitle()</script></title>',
    '<STYLE>/* <script>inStyle()</script> */ .a > .b {}</STYLE>',
    '</head>',
    '<body>',
    '<!-- <SCRIPT>inComment()</SCRIPT> -->',
    '<![CDATA[ <script>inCdata()</script> ]]>',
    '<textarea><script>inTextarea()</script></textarea>',
    '<div title="a > <script>inAttr()</script>" data-x=\'1 > 2\'></div>',
    '<SCRIPT data-expr="a > b">one()</SCRIPT>',
    '<Script TYPE="module" NONCE="">two()</Script>',
    '<script nonce=\'keep-single\'>three()</script>',
    '</body>',
  ].join('\n');
  const stamped = stampScriptNonce(html, 'tok_99');
  assert.ok(stamped.includes('<title><script>inTitle()</script></title>'));
  assert.ok(stamped.includes('<STYLE>/* <script>inStyle()</script> */ .a > .b {}</STYLE>'));
  assert.ok(stamped.includes('<!-- <SCRIPT>inComment()</SCRIPT> -->'));
  assert.ok(stamped.includes('<![CDATA[ <script>inCdata()</script> ]]>'));
  assert.ok(stamped.includes('<textarea><script>inTextarea()</script></textarea>'));
  assert.ok(stamped.includes('<div title="a > <script>inAttr()</script>" data-x=\'1 > 2\'></div>'));
  assert.ok(stamped.includes('<SCRIPT nonce="tok_99" data-expr="a > b">one()</SCRIPT>'));
  assert.ok(stamped.includes('<Script TYPE="module" NONCE="tok_99">two()</Script>'));
  assert.ok(stamped.includes('<script nonce=\'keep-single\'>three()</script>'));
  // Returns original string reference when no edits are needed
  const alreadyNonced = '<script nonce="abc">ok()</script>';
  assert.equal(stampScriptNonce(alreadyNonced, 'tok_99'), alreadyNonced);
});

test('injectSandboxCsp skips HTML comments, CDATA, and attributes when finding <head>', () => {
  const commented = '<!-- <head> --><!DOCTYPE html><html><head><title>Real</title></head><body>Hi</body></html>';
  const out = injectSandboxCsp(commented);
  assert.ok(!out.includes(`<!-- <head>${SANDBOX_CSP_META}`));
  assert.ok(out.includes(`<head>${SANDBOX_HEAD}<title>Real</title>`));

  const attrTrick = '<!DOCTYPE html><div title="<head>"></div><head><title>X</title></head>';
  const outAttr = injectSandboxCsp(attrTrick);
  assert.ok(outAttr.includes(`<head>${SANDBOX_HEAD}<title>X</title>`));
});

test('mountHtmlPage: stamps host CSP nonce onto page script tags and helper scripts', () => {
  const win = { addEventListener() {}, removeEventListener() {} };
  const doc: Record<string, unknown> = {
    defaultView: win,
    querySelector: (sel: string) => (sel === 'script[nonce]' ? { nonce: 'host_nonce_1' } : null),
  };
  doc.createElement = (t: string) => new El(t, doc);
  const container = new El('div', doc);
  const handle = mountHtmlPage(container as unknown as HTMLElement, {
    path: 'report.html',
    html: '<!DOCTYPE html><html><head></head><body><div id="app"></div><script>app.textContent="ok"</script></body></html>',
    openInTextEditorLabel: 'Open in VS Code',
    sourceMode: 'external',
    renderSourceHtml: (t) => t,
  });
  const iframe = handle.getIframe() as unknown as El;
  assert.match(iframe.srcdoc, /<script nonce="host_nonce_1" data-sb-line="1">app\.textContent="ok"<\/script>/);
  assert.match(iframe.srcdoc, /<script data-sb-page-script nonce="host_nonce_1">/);
  assert.match(iframe.srcdoc, /<script data-sb-host-script nonce="host_nonce_1">/);
  const card = container.children[0];
  const toolbar = card.children[0];
  assert.equal(toolbar.children[0].hidden, true); // Open in VS Code
  assert.equal(toolbar.children[1].hidden, true); // Reload
  assert.equal(toolbar.children[2].hidden, true); // Snip (review mode only)
  handle.destroy();
});

test('prepareSandboxedSrcdoc: honors allowScripts flag and propagates host nonce to helper scripts', () => {
  const doc = {
    querySelector: (sel: string) => (sel === 'script[nonce]' ? { nonce: 'n_shared_42' } : null),
  } as unknown as Document;
  const html = '<!DOCTYPE html><html><head></head><body><script>run()</script></body></html>';

  const allowed = prepareSandboxedSrcdoc(html, {
    doc,
    allowScripts: true,
    transform: (body, nonce) => body.replace('</body>', `<script data-helper nonce="${nonce}"></script></body>`),
  });
  assert.ok(allowed.includes(SANDBOX_CSP_META));
  assert.ok(allowed.includes('<script nonce="n_shared_42">run()</script>'));
  assert.ok(allowed.includes('<script data-helper nonce="n_shared_42"></script>'));
  assert.match(allowed, /<script data-sb-host-script nonce="n_shared_42">/);

  const blocked = prepareSandboxedSrcdoc(html, { doc, allowScripts: false });
  assert.ok(blocked.includes(SANDBOX_CSP_META));
  assert.ok(blocked.includes('<script>run()</script>'));
  assert.match(blocked, /<script data-sb-host-script nonce="n_shared_42">/);
});


test('mountHtmlPage: a page script cannot open a link without a recent user action', () => {
  const { iframe, calls, emit, handle } = setup();
  const win = (handle.getCard().ownerDocument as unknown as { defaultView: Record<string, unknown> }).defaultView;
  const activation = { isActive: false };
  win.navigator = { userActivation: activation };
  emit({ type: 'sb-page-link', href: 'https://x.dev/a' }, iframe.contentWindow);
  emit({ type: 'sb-page-link', href: 'b.html' }, iframe.contentWindow);
  assert.deepEqual([calls.ext, calls.local], [[], []]);
  activation.isActive = true;
  emit({ type: 'sb-page-link', href: 'https://x.dev/a' }, iframe.contentWindow);
  assert.deepEqual(calls.ext, ['https://x.dev/a']);
});

test('mountHtmlPage: a host with sb-preview-frame sends the HTML to the static page instead of srcdoc', () => {
  const loaded: unknown[] = [];
  const winListeners: Array<(e: unknown) => void> = [];
  const win = {
    addEventListener: (_t: string, fn: (e: unknown) => void) => void winListeners.push(fn),
    removeEventListener: (_t: string, fn: (e: unknown) => void) => void winListeners.splice(winListeners.indexOf(fn), 1),
  };
  const doc: Record<string, unknown> = {
    defaultView: win,
    querySelector: (sel: string) =>
      sel === 'meta[name="sb-preview-frame"]' ? { getAttribute: () => './preview-frame.html' } : null,
  };
  doc.createElement = (t: string) =>
    Object.assign(new El(t, doc), {
      removeAttribute(this: El, n: string) {
        loaded.push(`removed ${n}`);
      },
    });
  const handle = mountHtmlPage(new El('div', doc) as unknown as HTMLElement, {
    path: 'p.html',
    html: '<p>hi</p>',
    openInTextEditorLabel: 'View source',
    sourceMode: 'inline',
    renderSourceHtml: (t) => t,
  });
  const iframe = handle.getIframe() as unknown as El & { src?: string };
  const emit = (data: unknown, source: unknown) => winListeners.forEach((f) => f({ data, source }));
  const sent = iframe.contentWindow!.sent as Array<{ type: string; html?: string }>;
  assert.equal(iframe.src, './preview-frame.html');
  assert.equal(iframe.srcdoc, '');
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts');

  emit({ type: 'sb-preview-ready' }, { other: true });
  assert.equal(sent.length, 0, 'foreign source ignored');
  emit({ type: 'sb-preview-ready' }, iframe.contentWindow);
  assert.equal(sent[0].type, 'sb-preview-html');
  assert.match(sent[0].html!, /data-sb-page-script/);

  iframe.fire('load'); // the static page itself: not the content
  assert.equal(sent.length, 1);
  emit({ type: 'sb-preview-written' }, iframe.contentWindow);
  assert.deepEqual(sent.slice(1).map((m) => m.type), ['sb-review-mode', 'sb-review-marks']);

  handle.destroy();
  assert.equal(winListeners.length, 0);
});
