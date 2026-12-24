import test from 'node:test';
import assert from 'node:assert/strict';
import { embedPageAssets, MAX_PAGE_ASSET_BYTES } from '../src/diagrams/pageAssets.ts';

function readerOf(files: Record<string, string>, sizes: Record<string, number> = {}) {
  const reads: string[] = [];
  return {
    reads,
    size: async (path: string) => {
      if (!(path in files)) throw new Error(`File not found: ${path}`);
      return sizes[path] ?? files[path].length;
    },
    read: async (path: string) => {
      reads.push(path);
      return new TextEncoder().encode(files[path]);
    },
  };
}

const data = (type: string, text: string) => `data:${type};base64,${Buffer.from(text).toString('base64')}`;
/** The text inside the first `data:` address of this type. */
const inside = (text: string, type: string) =>
  Buffer.from(new RegExp(`data:${type};base64,([A-Za-z0-9+/=]*)`).exec(text)![1], 'base64').toString();

test('embedPageAssets: puts local styles, scripts and images into the page', async () => {
  const reader = readerOf({ 'style.css': 'h1{color:red}', 'js/app.js': 'run("é")', '../logo.svg': '<svg/>' });
  const html =
    '<link rel="stylesheet" href="./style.css"><script defer src="js/app.js?v=2"></script>' +
    '<img src="../logo.svg#mark"><img src="missing.png"><img src="https://x.dev/a.png"><a href="style.css">css</a>';
  assert.equal(
    await embedPageAssets(html, reader),
    `<link rel="stylesheet" href="${data('text/css', 'h1{color:red}')}">` +
      `<script defer src="${data('text/javascript', 'run("é")')}"></script>` +
      `<img src="${data('image/svg+xml', '<svg/>')}#mark">` +
      '<img src="missing.png"><img src="https://x.dev/a.png"><a href="style.css">css</a>'
  );
});

test('embedPageAssets: files of a style sheet are found next to that sheet', async () => {
  const reader = readerOf({
    '../css/site.css': '@import "parts/base.css"; body{background:url(../img/bg.png)}',
    '../css/parts/base.css': '@font-face{src:url("../../fonts/a.woff2")}',
    '../img/bg.png': 'PNG',
    '../fonts/a.woff2': 'FONT',
  });
  const css = inside(await embedPageAssets('<link rel="stylesheet" href="../css/site.css">', reader), 'text/css');
  assert.ok(css.includes(`url(${data('image/png', 'PNG')})`));
  assert.ok(inside(css, 'text/css').includes(`url("${data('font/woff2', 'FONT')}")`));
});

test('embedPageAssets: a page inside another document finds its files from its own folder', async () => {
  const reader = readerOf({ '../assets/site.css': 'body{background:url(img/a.png)}', '../assets/img/a.png': 'PNG', '../pages/b.js': 'B' });
  const out = await embedPageAssets('<link href="../assets/site.css"><script src="b.js"></script>', reader, '../pages/report.html');
  assert.ok(inside(out, 'text/css').includes(data('image/png', 'PNG')));
  assert.ok(out.includes(data('text/javascript', 'B')));
});

test('embedPageAssets: style sheets that import each other end', async () => {
  const reader = readerOf({ 'a.css': '@import "b.css";', 'b.css': '@import "a.css";' });
  const out = await embedPageAssets('<link href="a.css"><link href="b.css">', reader);
  assert.equal(inside(inside(out, 'text/css'), 'text/css'), '@import "a.css";');
  assert.deepEqual([...reader.reads].sort(), ['a.css', 'b.css']);
});

test('embedPageAssets: never reads files that are not page assets', async () => {
  const reader = readerOf({ '.env': 'KEY=1', 'other.html': '<p>', 'notes.md': '# N', noext: 'x' });
  const html = '<img src=".env"><iframe src="other.html"></iframe><img src="notes.md"><img src="noext">';
  assert.equal(await embedPageAssets(html, reader), html);
  assert.deepEqual(reader.reads, []);
});

test('embedPageAssets: a file that does not fit is not read, and one file is read once', async () => {
  const reader = readerOf({ 'big.mp4': 'V', 'a.png': 'A' }, { 'big.mp4': MAX_PAGE_ASSET_BYTES + 1 });
  const out = await embedPageAssets('<video src="big.mp4"></video><img src="a.png"><img src="./a.png">', reader);
  assert.ok(out.includes('<video src="big.mp4">'));
  assert.equal(out.split(data('image/png', 'A')).length, 3);
  assert.deepEqual(reader.reads, ['a.png']);
});
