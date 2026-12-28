/**
 * Plain (non-diagram) HTML page preview with Cite to AI support.
 *
 * The file text is never modified: a preview copy is built with source-line
 * markers, its local files put in, and two injected helper scripts, then
 * shown in a sandboxed frame (`allow-scripts` only, so the page cannot reach the
 * host, the user's files or cookies).
 *
 * Line base: `data-sb-line` and every reported line are 1-based source lines, the
 * same base as `block.startLine` from `parseSpecBlocks` that Markdown review
 * notes use, so `@path:Lx` prints the human line number.
 */
import { getDocumentNonce, hasUserActivation, injectDiagramHostScript } from './diagramInteraction.ts';
import { SANDBOX_COMPAT_SCRIPT } from './sandboxCompat.ts';
import { isUltimateDiagramHtml } from './ultimateDiagram/detectHtml.ts';

export interface HtmlReviewPick {
  kind: 'text' | 'table' | 'block';
  startLine?: number; // 1-based source line (same base as Markdown review notes)
  endLine?: number;
  text: string;
  tableHeader?: string[];
  tableRow?: string[];
  /** In HOST viewport coordinates (frame offset already added). */
  rect: { top: number; left: number; bottom: number; right: number };
}
export interface HtmlReviewMark {
  kind: 'text' | 'table' | 'block' | 'snip';
  startLine?: number;
  endLine?: number;
  text: string;
}
export interface HtmlPageOptions {
  path: string;
  html: string;
  /** Puts the page's local files into the preview copy (`embedPageAssets`). Without it they do not show. */
  embedAssets?: (html: string) => Promise<string>;
  openInTextEditorLabel: string;
  sourceMode: 'external' | 'inline';
  renderSourceHtml: (text: string) => string;
  onOpenInTextEditor?: () => void;
  /** `hash` has no leading '#'. */
  onOpenLocalLink?: (relPath: string, hash: string | null) => void;
  onOpenExternalLink?: (url: string) => void;
  onReviewPick?: (pick: HtmlReviewPick) => void;
}
export interface HtmlPageHandle {
  updateContent(html: string): Promise<void>;
  setReviewMode(on: boolean): void;
  setReviewMarks(marks: HtmlReviewMark[]): void;
  setSnipMode(on: boolean): void;
  getCard(): HTMLElement;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/* Tag scanner (no DOM parser; honours quoted `>` inside attributes)   */
/* ------------------------------------------------------------------ */

interface Attr {
  name: string;
  value: string;
  valueStart: number; // absolute offsets of the value text (without quotes)
  valueEnd: number;
  quoted: boolean;
}
interface TagToken {
  type: 'tag';
  closing: boolean;
  name: string; // lower case
  start: number;
  nameEnd: number;
  end: number;
  attrs: Attr[];
}
interface RawToken {
  type: 'raw'; // contents of script/style/textarea/title
  name: string;
  start: number;
  end: number;
}
type Token = TagToken | RawToken;

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const isWs = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isAlpha = (c: string | undefined) => !!c && /[A-Za-z]/.test(c);

function parseTag(html: string, start: number): TagToken {
  const n = html.length;
  const closing = html[start + 1] === '/';
  let i = start + (closing ? 2 : 1);
  const nameStart = i;
  while (i < n && !isWs(html[i]) && html[i] !== '>' && html[i] !== '/') i++;
  const name = html.slice(nameStart, i).toLowerCase();
  const nameEnd = i;
  const attrs: Attr[] = [];
  while (i < n) {
    while (i < n && (isWs(html[i]) || html[i] === '/')) i++;
    if (i >= n) break;
    if (html[i] === '>') {
      i++;
      return { type: 'tag', closing, name, start, nameEnd, end: i, attrs };
    }
    const aStart = i;
    while (i < n && !isWs(html[i]) && html[i] !== '=' && html[i] !== '>' && html[i] !== '/') i++;
    if (i === aStart) {
      i++; // stray char such as '='
      continue;
    }
    const aName = html.slice(aStart, i).toLowerCase();
    let j = i;
    while (j < n && isWs(html[j])) j++;
    if (html[j] !== '=') {
      attrs.push({ name: aName, value: '', valueStart: i, valueEnd: i, quoted: false });
      continue;
    }
    j++;
    while (j < n && isWs(html[j])) j++;
    const q = html[j];
    if (q === '"' || q === "'") {
      const close = html.indexOf(q, j + 1);
      const vEnd = close < 0 ? n : close;
      attrs.push({ name: aName, value: html.slice(j + 1, vEnd), valueStart: j + 1, valueEnd: vEnd, quoted: true });
      i = close < 0 ? n : close + 1;
    } else {
      const vStart = j;
      while (j < n && !isWs(html[j]) && html[j] !== '>') j++;
      attrs.push({ name: aName, value: html.slice(vStart, j), valueStart: vStart, valueEnd: j, quoted: false });
      i = j;
    }
  }
  return { type: 'tag', closing, name, start, nameEnd, end: n, attrs };
}

function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (html.startsWith('<!--', i)) {
      const e = html.indexOf('-->', i + 4);
      i = e < 0 ? n : e + 3;
    } else if (html.startsWith('<![CDATA[', i)) {
      const e = html.indexOf(']]>', i + 9);
      i = e < 0 ? n : e + 3;
    } else if (html[i + 1] === '!' || html[i + 1] === '?') {
      const e = html.indexOf('>', i + 2);
      i = e < 0 ? n : e + 1;
    } else if (isAlpha(html[i + 1]) || (html[i + 1] === '/' && isAlpha(html[i + 2]))) {
      const tag = parseTag(html, i);
      tokens.push(tag);
      i = tag.end;
      if (!tag.closing && RAW_TEXT.has(tag.name)) {
        const re = new RegExp(`</${tag.name}(?=[\\s/>])`, 'ig');
        re.lastIndex = i;
        const m = re.exec(html);
        const rawEnd = m ? m.index : n;
        tokens.push({ type: 'raw', name: tag.name, start: i, end: rawEnd });
        i = rawEnd;
      }
    } else {
      i++;
    }
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Source line markers                                                 */
/* ------------------------------------------------------------------ */

function markTokens(html: string, mode: 'body' | 'afterhead' | 'all', tokens: Token[]): string | null {
  let marking = mode === 'all';
  let sawBody = false;
  let out = '';
  let last = 0;
  let line = 1;
  let counted = 0;
  for (const t of tokens) {
    if (t.type !== 'tag') continue;
    if (!t.closing && t.name === 'body') {
      sawBody = true;
      if (mode === 'body') marking = true;
    }
    if (t.closing && t.name === 'head' && mode === 'afterhead') {
      marking = true;
      continue;
    }
    if (t.closing || !marking) continue;
    for (let k = counted; k < t.start; k++) if (html.charCodeAt(k) === 10) line++;
    counted = t.start;
    if (html.slice(t.start, t.end).search(/\sdata-sb-line\s*=/i) >= 0) continue;
    out += html.slice(last, t.nameEnd) + ` data-sb-line="${line}"`;
    last = t.nameEnd;
  }
  if (mode === 'body' && !sawBody) return null;
  return out + html.slice(last);
}

/** Adds `data-sb-line="N"` (1-based) to every start tag in `<body>`; raw text, comments and doctype are skipped. */
export function addSourceLineMarkers(html: string): string {
  const tokens = tokenize(html);
  const viaBody = markTokens(html, 'body', tokens);
  if (viaBody !== null) return viaBody;
  const hasHead = tokens.some((t) => t.type === 'tag' && t.closing && t.name === 'head');
  return markTokens(html, hasHead ? 'afterhead' : 'all', tokens) ?? html;
}

/* ------------------------------------------------------------------ */
/* Local asset address rewriting                                       */
/* ------------------------------------------------------------------ */

interface UrlSpan {
  start: number;
  end: number;
  url: string;
}

function isRelativeUrl(u: string): boolean {
  const t = u.trim();
  if (!t || t.startsWith('#') || t.startsWith('//')) return false;
  return !/^[a-z][a-z0-9+.-]*:/i.test(t);
}

function cssUrlSpans(text: string, base: number, out: UrlSpan[]): void {
  // `url(a.png)`, and `@import "a.css"` without `url()`.
  for (const re of [/url\(\s*(["']?)(.*?)\1\s*\)/gi, /@import\s+(["'])(.*?)\1/gi]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (!isRelativeUrl(m[2])) continue;
      const start = base + m.index + m[0].indexOf(m[2], 4);
      out.push({ start, end: start + m[2].length, url: m[2] });
    }
  }
}

function srcsetSpans(value: string, base: number, out: UrlSpan[]): void {
  let i = 0;
  const n = value.length;
  while (i < n) {
    while (i < n && (isWs(value[i]) || value[i] === ',')) i++;
    const s = i;
    while (i < n && !isWs(value[i])) i++;
    let e = i;
    while (e > s && value[e - 1] === ',') e--; // no descriptor
    const url = value.slice(s, e);
    if (url && isRelativeUrl(url)) out.push({ start: base + s, end: base + e, url });
    if (e === i) {
      // skip descriptor up to the next comma
      while (i < n && value[i] !== ',') i++;
    }
  }
}

function collectUrlSpans(html: string): UrlSpan[] {
  const spans: UrlSpan[] = [];
  for (const t of tokenize(html)) {
    if (t.type === 'raw') {
      if (t.name === 'style') cssUrlSpans(html.slice(t.start, t.end), t.start, spans);
      continue;
    }
    if (t.closing) continue;
    for (const a of t.attrs) {
      const v = a.value;
      if (a.name === 'src' || a.name === 'poster' || (a.name === 'href' && t.name === 'link')) {
        if (isRelativeUrl(v)) spans.push({ start: a.valueStart, end: a.valueEnd, url: v });
      } else if (a.name === 'srcset') {
        srcsetSpans(v, a.valueStart, spans);
      } else if (a.name === 'style') {
        cssUrlSpans(v, a.valueStart, spans);
      }
    }
  }
  return spans;
}

function encodeForContext(u: string): string {
  // The comma of a `data:` address is part of its syntax.
  const unsafe = u.startsWith('data:') ? /["'<>()\s]/g : /["'<>()\s,]/g;
  return u.replace(unsafe, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}

type ResolveUrl = (relPath: string) => Promise<string | null>;
/** Characters that may still be added. Addresses that do not fit stay as written. */
export interface TextBudget {
  left: number;
}

async function replaceSpans(text: string, spans: UrlSpan[], resolve: ResolveUrl, budget?: TextBudget): Promise<string> {
  if (!spans.length) return text;
  const cache = new Map<string, Promise<string | null>>();
  const lookup = (url: string): Promise<string | null> => {
    let p = cache.get(url);
    if (!p) {
      const cut = url.search(/[?#]/);
      let path = cut < 0 ? url : url.slice(0, cut);
      const suffix = cut < 0 ? '' : url.slice(cut);
      try {
        path = decodeURIComponent(path);
      } catch {
        /* keep as written */
      }
      p = resolve(path)
        .then((r) => {
          if (r == null || /[?#]/.test(r)) return r;
          // A query would become part of the content of a `data:` address.
          return r + (r.startsWith('data:') ? suffix.replace(/^\?[^#]*/, '') : suffix);
        })
        .catch(() => null);
      cache.set(url, p);
    }
    return p;
  };
  const results = await Promise.all(spans.map((s) => lookup(s.url)));
  const edits = spans.map((s, idx) => ({ ...s, to: results[idx] })).sort((x, y) => x.start - y.start);
  let out = '';
  let last = 0;
  for (const e of edits) {
    if (e.to == null) continue;
    const to = encodeForContext(e.to);
    if (budget) {
      if (to.length > budget.left) continue;
      budget.left -= to.length;
    }
    out += text.slice(last, e.start) + to;
    last = e.end;
  }
  return out + text.slice(last);
}

/**
 * Rewrites relative asset addresses (never `<a href>`) using `resolve`; the input text is not changed.
 * `resolve` gets the address as written, without `?query#hash`. null = leave the address unchanged.
 */
export async function rewriteLocalAssetUrls(html: string, resolve: ResolveUrl, budget?: TextBudget): Promise<string> {
  return replaceSpans(html, collectUrlSpans(html), resolve, budget);
}

/** The same for the text of a style sheet: `url(...)` and `@import`. */
export async function rewriteCssUrls(css: string, resolve: ResolveUrl, budget?: TextBudget): Promise<string> {
  const spans: UrlSpan[] = [];
  cssUrlSpans(css, 0, spans);
  return replaceSpans(css, spans, resolve, budget);
}

/* ------------------------------------------------------------------ */
/* Locate quoted text in the source (fallback for lost markers)        */
/* ------------------------------------------------------------------ */

function collapseWs(s: string): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  let prevWs = true;
  for (let i = 0; i < s.length; i++) {
    if (/\s/.test(s[i])) {
      if (!prevWs) {
        text += ' ';
        map.push(i);
      }
      prevWs = true;
    } else {
      text += s[i];
      map.push(i);
      prevWs = false;
    }
  }
  if (text.endsWith(' ')) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

const lineAtOffset = (s: string, off: number) => {
  let line = 1;
  for (let i = 0; i < off && i < s.length; i++) if (s.charCodeAt(i) === 10) line++;
  return line;
};

/** 1-based line range where `text` first appears in `source` (whitespace differences ignored). */
export function locateTextLines(source: string, text: string): { startLine: number; endLine: number } | null {
  const needle = collapseWs(text).text;
  if (!needle) return null;
  const hay = collapseWs(source);
  const find = (n: string, from = 0) => hay.text.indexOf(n, from);
  const whole = find(needle);
  if (whole >= 0) {
    return {
      startLine: lineAtOffset(source, hay.map[whole]),
      endLine: lineAtOffset(source, hay.map[whole + needle.length - 1]),
    };
  }
  // Selections that cross inline tags: match the beginning and the end separately.
  if (needle.length > 80) {
    const head = find(needle.slice(0, 40));
    if (head < 0) return null;
    const tail = hay.text.indexOf(needle.slice(-40), head);
    if (tail < 0) return null;
    return {
      startLine: lineAtOffset(source, hay.map[head]),
      endLine: lineAtOffset(source, hay.map[tail + 39]),
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Frame-side helper script                                            */
/* ------------------------------------------------------------------ */

const PAGE_SCRIPT = `<script data-sb-page-script>(function(){
var s=document.currentScript;if(s)s.remove();
var p=window.parent,review=false,marks=[],hover=null,hl=null;
function post(m){try{p.postMessage(m,'*');}catch(e){}}
var st=document.createElement('style');
st.textContent='.sb-review-hover{outline:2px solid #2563eb!important;outline-offset:-2px!important;cursor:pointer!important}.sb-review-mark{outline:2px dashed #2563eb!important;outline-offset:-2px!important;background-image:linear-gradient(rgba(37,99,235,.08),rgba(37,99,235,.08))}::highlight(sb-review-text){background:rgba(37,99,235,.25)}';
(document.head||document.documentElement).appendChild(st);
function el(n){return n&&n.nodeType===1?n:(n&&n.parentElement)||null;}
function lineOf(n){var e=el(n),m=e&&e.closest&&e.closest('[data-sb-line]');return m?+m.getAttribute('data-sb-line'):undefined;}
function rc(r){return{top:r.top,left:r.left,bottom:r.bottom,right:r.right};}
function clean(t){return String(t||'').replace(/\\s+/g,' ').trim().slice(0,2000);}
var BLOCK='li,p,h1,h2,h3,h4,h5,h6,pre,blockquote,img,figure,dt,dd,summary,section,article,aside,header,footer,main,nav,div';
function cells(r){var o=[],i,c=r.cells||[];for(i=0;i<c.length;i++)o.push(clean(c[i].textContent));return o;}
function target(t){var e=el(t);if(!e||!e.closest)return null;
var tr=e.closest('tr');if(tr&&tr.closest('table'))return tr;
var b=e.closest(BLOCK);return b&&b!==document.body&&b!==document.documentElement?b:null;}
function lastLine(b){var l=b.getAttribute('data-sb-line'),m=l?+l:undefined,d=b.querySelectorAll('[data-sb-line]'),i,v;
for(i=0;i<d.length;i++){v=+d[i].getAttribute('data-sb-line');if(m===undefined||v>m)m=v;}return m;}
function pickEl(b){var l=b.getAttribute('data-sb-line'),sl=l?+l:undefined,m;
if(b.tagName==='TR'){var t=b.closest('table'),h=t.querySelector('thead tr'),f;
if(!h){f=t.querySelector('tr');if(f&&f.querySelector('th'))h=f;}
m={type:'sb-review-pick',kind:'table',startLine:sl,endLine:sl,text:cells(b).join(' | '),tableHeader:h?cells(h):undefined,tableRow:cells(b),rect:rc(b.getBoundingClientRect())};}
else{m={type:'sb-review-pick',kind:'block',startLine:sl,endLine:sl===undefined?undefined:lastLine(b),
text:b.tagName==='IMG'?clean(b.getAttribute('alt')):clean(b.innerText||b.textContent),rect:rc(b.getBoundingClientRect())};}
post(m);}
function clearHover(){if(hover){hover.classList.remove('sb-review-hover');hover=null;}}
document.addEventListener('mouseover',function(e){if(!review)return;var t=target(e.target);if(t===hover)return;clearHover();if(t){t.classList.add('sb-review-hover');hover=t;}},true);
document.addEventListener('mouseleave',clearHover,true);
document.addEventListener('mouseup',function(){if(!review)return;setTimeout(function(){
var sel=getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return;var text=clean(String(sel));if(!text)return;
var r=sel.getRangeAt(0),a=lineOf(r.startContainer),b=lineOf(r.endContainer);
if(a!==undefined&&(b===undefined||b<a))b=a;
post({type:'sb-review-pick',kind:'text',startLine:a,endLine:b,text:text,rect:rc(r.getBoundingClientRect())});},0);},true);
document.addEventListener('click',function(e){var e2=el(e.target);if(!e2)return;
if(review){e.preventDefault();e.stopPropagation();var sel=getSelection();if(sel&&!sel.isCollapsed&&String(sel).trim())return;
var b=target(e2);if(b)pickEl(b);return;}
var a=e2.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'';
if(!h||h.charAt(0)==='#')return;e.preventDefault();post({type:'sb-page-link',href:h});},true);
document.addEventListener('submit',function(e){e.preventDefault();},true);
function clearMarks(){var m=document.querySelectorAll('.sb-review-mark'),i;for(i=0;i<m.length;i++)m[i].classList.remove('sb-review-mark');
try{if(window.CSS&&CSS.highlights)CSS.highlights.delete('sb-review-text');}catch(x){}}
function norm(t){return String(t||'').replace(/\\s+/g,' ').trim();}
function markText(mk){var q=norm(mk.text).slice(0,200),w,n,i;
if(q){w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
while((n=w.nextNode())){i=n.nodeValue.indexOf(q);
if(i>=0&&window.CSS&&CSS.highlights&&window.Highlight){var r=document.createRange();r.setStart(n,i);r.setEnd(n,i+q.length);
hl=hl||[];hl.push(r);return true;}}}
var e=mk.startLine!==undefined&&document.querySelector('[data-sb-line="'+mk.startLine+'"]');
if(e){e.classList.add('sb-review-mark');return true;}return false;}
function applyMarks(){clearMarks();hl=null;if(!review||!marks.length)return;
var all=document.querySelectorAll('[data-sb-line]'),k,i,mk,v,pe,pv;
for(k=0;k<marks.length;k++){mk=marks[k];
if(mk.kind==='text'){markText(mk);continue;}
if(mk.startLine===undefined)continue;var a=mk.startLine,b=mk.endLine===undefined?a:mk.endLine;
for(i=0;i<all.length;i++){v=+all[i].getAttribute('data-sb-line');if(v<a||v>b)continue;
pe=all[i].parentElement&&all[i].parentElement.closest('[data-sb-line]');pv=pe?+pe.getAttribute('data-sb-line'):-1;
if(pe&&pv>=a&&pv<=b)continue;all[i].classList.add('sb-review-mark');}}
if(hl){try{CSS.highlights.set('sb-review-text',new (Function.prototype.bind.apply(Highlight,[null].concat(hl)))());}catch(x){}}}
addEventListener('message',function(e){if(e.source!==p)return;var d=e.data;if(!d)return;
if(d.type==='sb-review-mode'){review=!!d.on;if(!review)clearHover();applyMarks();}
else if(d.type==='sb-review-marks'){marks=Array.isArray(d.marks)?d.marks:[];applyMarks();}
else if(d.type==='sb-page-scroll-get'){post({type:'sb-page-scroll',x:scrollX,y:scrollY});}
else if(d.type==='sb-page-scroll-set'){scrollTo(+d.x||0,+d.y||0);}});
})();</script>`;

/**
 * No network. `data:` is for the page's own files, which `embedPageAssets` puts into the preview copy.
 * `preview-frame.html` of the web app and the page of the VS Code host must allow the same.
 */
export const SANDBOX_CSP_META =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data:; font-src data:;">`;

/**
 * Injects a strict sandbox CSP `<meta>` and `SANDBOX_COMPAT_SCRIPT` into the first real `<head>`, `<html>`, or
 * `<!doctype>` (ignoring comments and attributes). An Ultimate diagram page gets no script: it handles the frame
 * limits itself and can save itself.
 */
export function injectSandboxCsp(html: string): string {
  const head = SANDBOX_CSP_META + (isUltimateDiagramHtml(html) ? '' : SANDBOX_COMPAT_SCRIPT);
  const n = html.length;
  let firstHtmlEnd = -1;
  let firstDoctypeEnd = -1;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    const c1 = html.charCodeAt(i + 1);
    if (c1 === 33) {
      if (html.startsWith('<!--', i)) {
        const e = html.indexOf('-->', i + 4);
        i = e < 0 ? n : e + 3;
      } else if (html.startsWith('<![CDATA[', i)) {
        const e = html.indexOf(']]>', i + 9);
        i = e < 0 ? n : e + 3;
      } else {
        const e = html.indexOf('>', i + 2);
        const end = e < 0 ? n : e + 1;
        if (firstDoctypeEnd < 0 && /^<!doctype\b/i.test(html.slice(i, end))) {
          firstDoctypeEnd = end;
        }
        i = end;
      }
      continue;
    }
    if (c1 === 63) {
      const e = html.indexOf('>', i + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }
    if (c1 === 47) {
      if (isAsciiAlphaCode(html.charCodeAt(i + 2))) {
        let nameEnd = i + 3;
        while (nameEnd < n) {
          const ch = html.charCodeAt(nameEnd);
          if (isWsCode(ch) || ch === 62 || ch === 47) break;
          nameEnd++;
        }
        i = skipTagEnd(html, nameEnd);
      } else {
        i++;
      }
      continue;
    }
    if (!isAsciiAlphaCode(c1)) {
      i++;
      continue;
    }
    let nameEnd = i + 2;
    while (nameEnd < n) {
      const ch = html.charCodeAt(nameEnd);
      if (isWsCode(ch) || ch === 62 || ch === 47) break;
      nameEnd++;
    }
    const tagName = html.slice(i + 1, nameEnd).toLowerCase();
    const tagEnd = skipTagEnd(html, nameEnd);
    if (tagName === 'head') {
      return html.slice(0, tagEnd) + head + html.slice(tagEnd);
    }
    if (tagName === 'html' && firstHtmlEnd < 0) {
      firstHtmlEnd = tagEnd;
    }
    if (tagName === 'script' || tagName === 'style' || tagName === 'textarea' || tagName === 'title') {
      i = skipRawBody(html, tagEnd, tagName);
    } else {
      i = tagEnd;
    }
  }
  if (firstHtmlEnd >= 0) {
    return html.slice(0, firstHtmlEnd) + `<head>${head}</head>` + html.slice(firstHtmlEnd);
  }
  if (firstDoctypeEnd >= 0) {
    return html.slice(0, firstDoctypeEnd) + head + html.slice(firstDoctypeEnd);
  }
  return head + html;
}

const SAFE_NONCE = /^[A-Za-z0-9+/=_-]{1,128}$/;

const RAW_CLOSE_RE: Record<string, RegExp> = {
  script: /<\/script(?=[\s/>])/gi,
  style: /<\/style(?=[\s/>])/gi,
  textarea: /<\/textarea(?=[\s/>])/gi,
  title: /<\/title(?=[\s/>])/gi,
};

const isAsciiAlphaCode = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isWsCode = (c: number) => c === 32 || c === 10 || c === 9 || c === 13 || c === 12;

function skipTagEnd(html: string, i: number): number {
  const n = html.length;
  let afterEq = false;
  while (i < n) {
    const ch = html.charCodeAt(i);
    if (ch === 62) return i + 1;
    if (ch === 61) {
      afterEq = true;
      i++;
      continue;
    }
    if (afterEq) {
      if (ch === 34 || ch === 39) {
        const close = html.indexOf(ch === 34 ? '"' : "'", i + 1);
        if (close < 0) return n;
        i = close + 1;
        afterEq = false;
        continue;
      }
      if (!isWsCode(ch)) afterEq = false;
    }
    i++;
  }
  return n;
}

function skipRawBody(html: string, start: number, tagName: string): number {
  const re = RAW_CLOSE_RE[tagName];
  re.lastIndex = start;
  const m = re.exec(html);
  return m ? m.index : html.length;
}

/** Stamps a CSP `nonce` onto `<script>` tags in verified diagram HTML (skipping tags that already have a non-empty nonce). */
export function stampScriptNonce(html: string, nonce: string | undefined): string {
  if (!nonce || !SAFE_NONCE.test(nonce)) return html;
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    const c1 = html.charCodeAt(i + 1);
    if (c1 === 33) {
      if (html.startsWith('<!--', i)) {
        const e = html.indexOf('-->', i + 4);
        i = e < 0 ? n : e + 3;
      } else if (html.startsWith('<![CDATA[', i)) {
        const e = html.indexOf(']]>', i + 9);
        i = e < 0 ? n : e + 3;
      } else {
        const e = html.indexOf('>', i + 2);
        i = e < 0 ? n : e + 1;
      }
      continue;
    }
    if (c1 === 63) {
      const e = html.indexOf('>', i + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }
    if (c1 === 47) {
      if (isAsciiAlphaCode(html.charCodeAt(i + 2))) {
        let nameEnd = i + 3;
        while (nameEnd < n) {
          const ch = html.charCodeAt(nameEnd);
          if (isWsCode(ch) || ch === 62 || ch === 47) break;
          nameEnd++;
        }
        i = skipTagEnd(html, nameEnd);
      } else {
        i++;
      }
      continue;
    }
    if (!isAsciiAlphaCode(c1)) {
      i++;
      continue;
    }
    let nameEnd = i + 2;
    while (nameEnd < n) {
      const ch = html.charCodeAt(nameEnd);
      if (isWsCode(ch) || ch === 62 || ch === 47) break;
      nameEnd++;
    }
    const nameLen = nameEnd - (i + 1);
    if ((nameLen === 5 || nameLen === 6 || nameLen === 8) && (c1 === 83 || c1 === 115 || c1 === 84 || c1 === 116)) {
      const tagName = html.slice(i + 1, nameEnd).toLowerCase();
      if (tagName === 'script') {
        const tok = parseTag(html, i);
        const existing = tok.attrs.find((a) => a.name === 'nonce');
        if (existing) {
          if (existing.value.length === 0) {
            edits.push({ start: existing.valueStart, end: existing.valueEnd, text: nonce });
          }
        } else {
          edits.push({ start: tok.nameEnd, end: tok.nameEnd, text: ` nonce="${nonce}"` });
        }
        i = skipRawBody(html, tok.end, 'script');
        continue;
      }
      if (tagName === 'style' || tagName === 'textarea' || tagName === 'title') {
        i = skipRawBody(html, skipTagEnd(html, nameEnd), tagName);
        continue;
      }
    }
    i = skipTagEnd(html, nameEnd);
  }
  if (edits.length === 0) return html;
  let out = '';
  let last = 0;
  for (const e of edits) {
    out += html.slice(last, e.start) + e.text;
    last = e.end;
  }
  return out + html.slice(last);
}

function injectPageScript(html: string, nonce?: string): string {
  const script =
    nonce && SAFE_NONCE.test(nonce)
      ? PAGE_SCRIPT.replace('<script data-sb-page-script>', `<script data-sb-page-script nonce="${nonce}">`)
      : PAGE_SCRIPT;
  const idx = html.toLowerCase().lastIndexOf('</body>');
  return idx < 0 ? html + script : html.slice(0, idx) + script + html.slice(idx);
}

export interface SandboxedSrcdocOptions {
  /** Host document used to read the CSP script nonce. */
  doc: Document;
  /** Whether to stamp the host nonce onto inline `<script>` tags in `html`. */
  allowScripts: boolean;
  /** Optional canvas background injected by `injectDiagramHostScript`. */
  canvasBackground?: string | null;
  /** Whether the host script starts in presentation mode. */
  startInPresentation?: boolean;
  /** Optional transform run after CSP and nonce stamping, before host script injection. */
  transform?: (html: string, nonce: string | undefined) => string;
}

/**
 * Builds `srcdoc` HTML for a sandboxed iframe: injects strict CSP, optionally stamps the host CSP
 * nonce onto inline `<script>` tags, runs any page-helper transform, and appends the host script.
 */
export function prepareSandboxedSrcdoc(html: string, opts: SandboxedSrcdocOptions): string {
  const nonce = getDocumentNonce(opts.doc);
  const cspHtml = injectSandboxCsp(html);
  const nonced = opts.allowScripts ? stampScriptNonce(cspHtml, nonce) : cspHtml;
  const body = opts.transform ? opts.transform(nonced, nonce) : nonced;
  return injectDiagramHostScript(body, opts.canvasBackground ?? null, opts.startInPresentation ?? true, nonce);
}

export interface PreviewFrame {
  /** Shows `html` (from `prepareSandboxedSrcdoc`) in the frame. */
  set: (html: string) => void;
  /** Stops listening. The caller still blanks or removes the frame. */
  destroy: () => void;
}

/**
 * Loads a sandboxed preview frame. Default: `srcdoc`. A host whose own CSP blocks inline
 * scripts (the hosted web app, since `srcdoc` inherits it) names a static page with its own
 * strict CSP in `<meta name="sb-preview-frame">`; that page is loaded and sent the HTML.
 * `onContentLoad` runs each time the previewed HTML (not the static page) has loaded.
 */
export function connectPreviewFrame(doc: Document, iframe: HTMLIFrameElement, onContentLoad: () => void): PreviewFrame {
  const frameUrl = doc.querySelector?.('meta[name="sb-preview-frame"]')?.getAttribute?.('content');
  if (!frameUrl) {
    iframe.addEventListener('load', onContentLoad);
    return {
      set: (html) => {
        iframe.srcdoc = html;
      },
      destroy: () => iframe.removeEventListener('load', onContentLoad),
    };
  }
  const win = (doc.defaultView ?? window) as Window;
  let content = '';
  const onMessage = (e: MessageEvent) => {
    if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
    const type = (e.data as { type?: unknown } | null)?.type;
    // "ready" comes again whenever the browser reloads the frame (for example after a DOM move).
    if (type === 'sb-preview-ready') iframe.contentWindow.postMessage({ type: 'sb-preview-html', html: content }, '*');
    else if (type === 'sb-preview-written') onContentLoad();
  };
  win.addEventListener('message', onMessage);
  return {
    set: (html) => {
      content = html;
      iframe.removeAttribute('srcdoc');
      iframe.src = frameUrl;
    },
    destroy: () => win.removeEventListener('message', onMessage),
  };
}

/* ------------------------------------------------------------------ */
/* Host side                                                           */
/* ------------------------------------------------------------------ */

const SCROLL_TIMEOUT_MS = 300;

/** Splits a relative page link into path and hash (no leading '#'); null for links to ignore. */
function classifyLink(href: string): { external: string } | { path: string; hash: string | null } | null {
  const h = href.trim();
  if (/^(https?:|mailto:)/i.test(h)) return { external: h };
  if (!isRelativeUrl(h)) return null;
  const hashAt = h.indexOf('#');
  const hash = hashAt < 0 ? null : h.slice(hashAt + 1) || null;
  let path = hashAt < 0 ? h : h.slice(0, hashAt);
  const q = path.indexOf('?');
  if (q >= 0) path = path.slice(0, q);
  if (!path) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep as written */
  }
  return { path, hash };
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.map((x) => String(x)) : undefined;

export function mountHtmlPage(container: HTMLElement, opts: HtmlPageOptions): HtmlPageHandle {
  const doc = container.ownerDocument;
  const win = (doc.defaultView ?? window) as Window;

  const card = doc.createElement('div');
  card.className = 'sb-html-page-card';

  const toolbar = doc.createElement('div');
  toolbar.className = 'sb-html-page-toolbar';
  const mkBtn = (label: string) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'sb-btn sb-html-page-btn';
    b.textContent = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const setLabel = (b: HTMLButtonElement, label: string) => {
    b.textContent = label;
    b.setAttribute('aria-label', label);
  };
  const sourceBtn = mkBtn(opts.openInTextEditorLabel);
  const reloadBtn = mkBtn('Reload');
  if (opts.sourceMode === 'external') {
    sourceBtn.hidden = true;
    reloadBtn.hidden = true;
  }
  const snipBtn = mkBtn('Snip');
  snipBtn.hidden = true;
  snipBtn.setAttribute('aria-pressed', 'false');
  toolbar.appendChild(sourceBtn);
  toolbar.appendChild(reloadBtn);
  toolbar.appendChild(snipBtn);

  const stage = doc.createElement('div');
  stage.className = 'sb-html-page-stage';
  const iframe = doc.createElement('iframe') as HTMLIFrameElement;
  iframe.className = 'sb-html-page-iframe';
  // Only scripts: no same-origin, forms, popups, downloads or top navigation.
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('title', opts.path);
  // Inline source view keeps the frame alive but hidden, so page and review state survive the toggle.
  const sourceView = doc.createElement('div');
  sourceView.className = 'sb-html-page-source';
  sourceView.hidden = true;
  const shield = doc.createElement('div');
  shield.className = 'sb-html-page-snip-shield';
  shield.hidden = true;
  stage.appendChild(iframe);
  stage.appendChild(sourceView);
  stage.appendChild(shield);
  card.appendChild(toolbar);
  card.appendChild(stage);
  container.appendChild(card);

  let source = opts.html;
  let reviewOn = false;
  let snipOn = false;
  let showingSource = false;
  let marks: HtmlReviewMark[] = [];
  let loaded = false;
  let pendingScroll: { x: number; y: number } | null = null;
  let renderToken = 0;
  let scrollWaiter: ((p: { x: number; y: number } | null) => void) | null = null;

  const post = (msg: unknown) => {
    try {
      iframe.contentWindow?.postMessage(msg, '*');
    } catch {
      /* frame gone */
    }
  };

  let sourceInView: string | null = null;
  /** Only while it shows: highlighting the source of a large page takes longer than the preview itself. */
  function updateSourceView() {
    if (!showingSource || sourceInView === source) return;
    sourceInView = source;
    sourceView.innerHTML = opts.renderSourceHtml(source);
  }

  async function render(html: string): Promise<void> {
    const token = ++renderToken;
    source = html;
    updateSourceView();
    let processed = addSourceLineMarkers(html);
    if (opts.embedAssets) {
      processed = await opts.embedAssets(processed);
      if (token !== renderToken) return;
    }
    loaded = false;
    frame.set(
      prepareSandboxedSrcdoc(processed, {
        doc,
        allowScripts: true,
        startInPresentation: true,
        transform: injectPageScript,
      })
    );
  }

  function requestScroll(): Promise<{ x: number; y: number } | null> {
    if (!loaded) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), SCROLL_TIMEOUT_MS);
      const finish = (p: { x: number; y: number } | null) => {
        clearTimeout(timer);
        scrollWaiter = null;
        resolve(p);
      };
      scrollWaiter = finish;
      post({ type: 'sb-page-scroll-get' });
    });
  }

  async function updateContent(html: string): Promise<void> {
    const pos = await requestScroll();
    if (pos) pendingScroll = pos;
    await render(html);
  }

  function syncFrame() {
    post({ type: 'sb-review-mode', on: reviewOn });
    post({ type: 'sb-review-marks', marks });
  }

  function onFrameLoad() {
    loaded = true;
    syncFrame();
    if (pendingScroll) {
      post({ type: 'sb-page-scroll-set', x: pendingScroll.x, y: pendingScroll.y });
      pendingScroll = null;
    }
  }

  function onMessage(e: MessageEvent) {
    if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
    const d = e.data as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'sb-page-link' && typeof d.href === 'string') {
      if (!hasUserActivation(win)) return;
      const c = classifyLink(d.href);
      if (!c) return;
      if ('external' in c) opts.onOpenExternalLink?.(c.external);
      else opts.onOpenLocalLink?.(c.path, c.hash);
    } else if (d.type === 'sb-page-scroll') {
      scrollWaiter?.({ x: num(d.x) ?? 0, y: num(d.y) ?? 0 });
    } else if (d.type === 'sb-review-pick') {
      if (!reviewOn || !opts.onReviewPick) return;
      const kind = d.kind === 'table' || d.kind === 'block' || d.kind === 'text' ? d.kind : null;
      const r = d.rect as Record<string, unknown> | undefined;
      if (!kind || typeof d.text !== 'string' || !r) return;
      const off = iframe.getBoundingClientRect();
      let startLine = num(d.startLine);
      let endLine = num(d.endLine);
      if (startLine === undefined) {
        const found = locateTextLines(source, d.text);
        if (found) {
          startLine = found.startLine;
          endLine = found.endLine;
        }
      }
      opts.onReviewPick({
        kind,
        startLine,
        endLine: startLine === undefined ? undefined : Math.max(startLine, endLine ?? startLine),
        text: d.text,
        tableHeader: strList(d.tableHeader),
        tableRow: strList(d.tableRow),
        rect: {
          top: (num(r.top) ?? 0) + off.top,
          left: (num(r.left) ?? 0) + off.left,
          bottom: (num(r.bottom) ?? 0) + off.top,
          right: (num(r.right) ?? 0) + off.left,
        },
      });
    }
  }

  function setSnipMode(on: boolean) {
    snipOn = on && reviewOn;
    shield.hidden = !snipOn;
    snipBtn.setAttribute('aria-pressed', String(snipOn));
    snipBtn.classList.toggle('is-active', snipOn);
  }

  sourceBtn.addEventListener('click', () => {
    if (opts.sourceMode === 'external') {
      opts.onOpenInTextEditor?.();
      return;
    }
    showingSource = !showingSource;
    updateSourceView();
    sourceView.hidden = !showingSource;
    iframe.hidden = showingSource;
    setLabel(sourceBtn, showingSource ? 'Preview' : opts.openInTextEditorLabel);
  });
  reloadBtn.addEventListener('click', () => void updateContent(source));
  snipBtn.addEventListener('click', () => setSnipMode(!snipOn));
  const frame = connectPreviewFrame(doc, iframe, onFrameLoad);
  win.addEventListener('message', onMessage);

  void render(opts.html);

  return {
    updateContent,
    setReviewMode(on: boolean) {
      reviewOn = on;
      snipBtn.hidden = !on;
      if (!on) setSnipMode(false);
      post({ type: 'sb-review-mode', on });
    },
    setReviewMarks(next: HtmlReviewMark[]) {
      marks = next;
      post({ type: 'sb-review-marks', marks });
    },
    setSnipMode,
    getCard: () => card,
    getIframe: () => iframe,
    destroy() {
      renderToken++;
      win.removeEventListener('message', onMessage);
      frame.destroy();
      card.remove();
    },
  };
}
