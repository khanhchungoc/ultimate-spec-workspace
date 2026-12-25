/**
 * Click-to-focus behaviour for diagram previews.
 *
 * A transparent "shield" sits above each diagram so the page keeps scrolling
 * while the pointer hovers it. A click removes the shield and the diagram then
 * receives wheel, drag and pointer input. The shield returns when the user
 * clicks elsewhere, presses Esc, or leaves while focus is elsewhere.
 */

import { embedFrameHeight, MIN_EMBED_HEIGHT, parseEmbedSize, supportsEmbedView, type EmbedSize } from './diagramEmbed.ts';

export interface DiagramFocusState {
  active: boolean;
  dragging: boolean;
  pointerInside: boolean;
  focusInside: boolean;
}

export type DiagramFocusEvent =
  | 'activate'
  | 'outside-click'
  | 'escape'
  | 'pointer-enter'
  | 'pointer-leave'
  | 'focus-in'
  | 'focus-out'
  | 'drag-start'
  | 'drag-end';

export const INITIAL_FOCUS_STATE: DiagramFocusState = {
  active: false,
  dragging: false,
  pointerInside: false,
  focusInside: false,
};

/** Pure transition function; never deactivates while a drag is in progress. */
export function nextFocusState(
  state: DiagramFocusState,
  event: DiagramFocusEvent
): DiagramFocusState {
  const s = { ...state };
  switch (event) {
    case 'activate':
      s.active = true;
      s.focusInside = true;
      break;
    case 'outside-click':
    case 'escape':
      s.focusInside = false;
      if (!s.dragging) s.active = false;
      break;
    case 'pointer-enter':
      s.pointerInside = true;
      break;
    case 'pointer-leave':
      s.pointerInside = false;
      break;
    case 'focus-in':
      s.focusInside = true;
      break;
    case 'focus-out':
      s.focusInside = false;
      break;
    case 'drag-start':
      s.dragging = true;
      break;
    case 'drag-end':
      s.dragging = false;
      break;
  }
  // Pointer gone and focus elsewhere: give the page its wheel back.
  if (s.active && !s.dragging && !s.pointerInside && !s.focusInside) s.active = false;
  return s;
}

/**
 * Script added to diagram iframes (removes itself after running, so saved
 * HTML stays clean). It can open Ultimate Diagram previews in Present mode
 * (dropping the "Esc to exit" toast that switch raises, since the user did not
 * ask for it), tells the host when to reveal the frame, and reports Esc presses that did
 * not just leave Present mode.
 *
 * A diagram animates only while its `diagramSettled` mark is set. Without the mark, the switch and the
 * first fit take no time, so the frame shows at once. A diagram without the mark stays hidden for 320 ms.
 */
function hostScript(startInPresentation: boolean, nonce?: string, embed = false): string {
  const nonceAttr = nonce && SAFE_NONCE.test(nonce) ? ` nonce="${nonce}"` : '';
  return `<script data-sb-host-script${nonceAttr}>(function(){
var s=document.currentScript;if(s)s.remove();
var p=window.parent;function post(t){try{p.postMessage({type:t},'*');}catch(e){}}
var wasPresent=false;
addEventListener('keydown',function(e){if(e.key!=='Escape')return;
wasPresent=!!(document.body&&document.body.classList.contains('presentation'));
setTimeout(function(){if(!wasPresent)post('sb-diagram-escape');},0);},true);
function go(){if(${embed})return;
var b=document.getElementById('btn-present');
if(${startInPresentation}&&b&&document.body&&!document.body.classList.contains('presentation')){
var ds=(document.documentElement||{}).dataset,still=!!ds&&ds.diagramSettled==='1';
if(still)delete ds.diagramSettled;
b.click();document.querySelectorAll('.toast').forEach(function(n){n.remove();});
if(still)requestAnimationFrame(function(){requestAnimationFrame(function(){post('sb-diagram-ready');});});
setTimeout(function(){if(still)ds.diagramSettled='1';else post('sb-diagram-ready');},320);}
else post('sb-diagram-ready');}
function reply(id,u,err){try{p.postMessage({type:'sb-snip-result',id:id,dataUrl:u||null,error:err},'*');}catch(x){}}
function snip(d){try{
var de=document.documentElement,W=innerWidth,H=innerHeight,sx=scrollX,sy=scrollY,sc=d.scale||1,r=d.region;
var c=de.cloneNode(true),i,o,n;
var oc=de.querySelectorAll('canvas'),cc=c.querySelectorAll('canvas');
for(i=0;i<oc.length;i++){try{n=document.createElement('img');n.src=oc[i].toDataURL();n.style.cssText=oc[i].style.cssText;n.style.width=oc[i].clientWidth+'px';n.style.height=oc[i].clientHeight+'px';cc[i].parentNode.replaceChild(n,cc[i]);}catch(x){}}
var os=de.querySelectorAll('style'),cs=c.querySelectorAll('style');
for(i=0;i<os.length;i++){try{var t='',k,rl=os[i].sheet.cssRules;for(k=0;k<rl.length;k++)t+=rl[k].cssText+' ';if(t)cs[i].textContent=t;}catch(x){}}
c.querySelectorAll('script').forEach(function(e){e.remove();});
var b=c.querySelector('body'),bs=getComputedStyle(document.body),hs=getComputedStyle(de);
var bg=hs.backgroundColor;if(bg==='rgba(0, 0, 0, 0)'||bg==='transparent')bg=bs.backgroundColor;
if(bg==='rgba(0, 0, 0, 0)'||bg==='transparent')bg='#fff';
c.style.cssText='margin:0;width:'+W+'px;height:'+H+'px;overflow:hidden;background:'+bg;
if(b){b.style.transform='translate('+(-sx)+'px,'+(-sy)+'px)';b.style.transformOrigin='0 0';}
var x=new XMLSerializer().serializeToString(c);
var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject x="0" y="0" width="'+W+'" height="'+H+'">'+x+'</foreignObject></svg>';
var im=new Image();
im.onload=function(){try{
var cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(W*sc));cv.height=Math.max(1,Math.round(H*sc));
var g=cv.getContext('2d');g.drawImage(im,0,0,cv.width,cv.height);
var ox=Math.round(r.x*sc),oy=Math.round(r.y*sc),ow=Math.max(1,Math.round(r.width*sc)),oh=Math.max(1,Math.round(r.height*sc));
var o2=document.createElement('canvas');o2.width=ow;o2.height=oh;
o2.getContext('2d').drawImage(cv,ox,oy,ow,oh,0,0,ow,oh);
reply(d.id,o2.toDataURL('image/png'));
}catch(e2){reply(d.id,null,String(e2&&e2.message||e2));}};
im.onerror=function(){reply(d.id,null,'Frame could not be rendered to an image');};
im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}catch(e){reply(d.id,null,String(e&&e.message||e));}}
addEventListener('message',function(e){var d=e.data;if(!d||d.type!=='sb-snip-capture'||e.source!==p)return;snip(d);});
function size(){if(${embed})return;
try{var st=document.getElementById('stage'),k=st&&st.firstElementChild,v=document.getElementById('viewport');
if(!k||!v)return;
var vr=v.getBoundingClientRect(),d=document.querySelector('.dock-area'),band=0;
if(d&&typeof getComputedStyle==='function'&&getComputedStyle(d).display!=='none')band=Math.max(0,vr.bottom-d.getBoundingClientRect().top);
var vpChrome=Math.max(0,innerHeight-vr.height),w=0,h=0,ch=0,unscaled=false;
if(/scale\\(/.test(st.style.transform||'')){
if(!(k.offsetHeight>0))return;
w=k.offsetWidth;h=k.offsetHeight;ch=vpChrome+band;
}else{
unscaled=true;
var kr=typeof k.getBoundingClientRect==='function'?k.getBoundingClientRect():null;
var insetChrome=kr&&kr.height>0&&vr.height>0?Math.max(0,kr.top-vr.top)+Math.max(0,vr.bottom-kr.bottom):0;
ch=vpChrome+Math.max(band,insetChrome);
var gh=document.getElementById('gantt-header'),gb=document.getElementById('gantt-body'),tl=document.getElementById('gantt-timeline');
if(gb&&k.getAttribute&&k.getAttribute('data-mode')==='table'){
var tv=document.getElementById('gantt-table-view');
h=(tv&&tv.scrollHeight)||k.scrollHeight||k.offsetHeight||st.scrollHeight||0;
}else if(gb){
var bh=(gb.style&&parseFloat(gb.style.height))||0;
if(!(bh>0)){var rows=k.querySelectorAll?k.querySelectorAll('.gantt-tree-row'):[];if(rows&&rows.length)bh=rows.length*44;else bh=gb.scrollHeight||gb.offsetHeight||0;}
var hh=(gh&&gh.offsetHeight)||58,hs=(tl&&tl.scrollWidth>tl.clientWidth+1)?16:0;
h=hh+bh+hs;
}else{
h=Math.max(k.scrollHeight||0,k.offsetHeight||0,st.scrollHeight||0);
if(!(h>0)&&kr&&kr.height>0)h=kr.height;
}
if(!(h>0))return;
}
var msg={type:'sb-diagram-size',contentH:h,chrome:ch};
if(w>0)msg.contentW=w;
if(unscaled)msg.unscaled=true;
p.postMessage(msg,'*');}catch(e){}}
addEventListener('message',function(e){var d=e.data;if(!d||d.type!=='sb-diagram-refit'||e.source!==p)return;
document.dispatchEvent(new KeyboardEvent('keydown',{key:'0',ctrlKey:true,bubbles:true}));});
function panTarget(x,y){return document.getElementById('viewport')||(typeof document.elementFromPoint==='function'?document.elementFromPoint(x,y):null)||document.body;}
addEventListener('message',function(e){var d=e.data;if(!d||e.source!==p)return;
if(d.type==='sb-diagram-wheel'){var t=panTarget(d.clientX||0,d.clientY||0);if(!t)return;
t.dispatchEvent(new WheelEvent('wheel',{clientX:d.clientX||0,clientY:d.clientY||0,deltaX:d.deltaX||0,deltaY:d.deltaY||0,deltaMode:d.deltaMode||0,ctrlKey:!!d.ctrlKey,metaKey:!!d.metaKey,shiftKey:!!d.shiftKey,altKey:!!d.altKey,bubbles:true,cancelable:true}));return;}
if(d.type==='sb-diagram-pan-start'||d.type==='sb-diagram-pan-move'||d.type==='sb-diagram-pan-end'){
var t=panTarget(d.clientX||0,d.clientY||0);if(!t)return;
var evName=d.type==='sb-diagram-pan-start'?'pointerdown':d.type==='sb-diagram-pan-move'?'pointermove':'pointerup';
var btns=d.type==='sb-diagram-pan-end'?0:4;
var init={button:1,buttons:btns,pointerId:1,pointerType:'mouse',isPrimary:true,clientX:d.clientX||0,clientY:d.clientY||0,bubbles:true,cancelable:true};
var Ev=typeof PointerEvent==='function'?PointerEvent:MouseEvent;
t.dispatchEvent(new Ev(evName,init));}});
(function(){
var blobs=new Map(),cSeq=0,cWait=new Map();
function toDataUrl(b){return new Promise(function(res,rej){try{var fr=new FileReader();fr.onload=function(){res(String(fr.result||''));};fr.onerror=function(){rej(new Error('Failed to read exported data'));};fr.readAsDataURL(b);}catch(err){rej(err);}});}
if(typeof URL!=='undefined'&&typeof URL.createObjectURL==='function'){
var origCreate=URL.createObjectURL.bind(URL),origRevoke=typeof URL.revokeObjectURL==='function'?URL.revokeObjectURL.bind(URL):null;
URL.createObjectURL=function(obj){var u=origCreate(obj);try{if(obj&&typeof obj==='object'&&typeof obj.size==='number')blobs.set(u,obj);}catch(e){}return u;};
if(origRevoke){URL.revokeObjectURL=function(u){setTimeout(function(){blobs.delete(u);},5000);return origRevoke(u);};}
}
if(typeof HTMLAnchorElement!=='undefined'&&HTMLAnchorElement.prototype&&typeof HTMLAnchorElement.prototype.click==='function'){
var origClick=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){
try{
if(this.hasAttribute&&this.hasAttribute('download')){
var href=this.getAttribute('href')||'';
var fn=this.getAttribute('download')||'diagram';
if(href.indexOf('blob:')===0&&blobs.has(href)){
var b=blobs.get(href);
toDataUrl(b).then(function(dataUrl){p.postMessage({type:'sb-diagram-download',filename:fn,dataUrl:dataUrl},'*');},function(){});
return;
}
if(href.indexOf('data:')===0){
p.postMessage({type:'sb-diagram-download',filename:fn,dataUrl:href},'*');
return;
}
}
}catch(e){}
return origClick.apply(this,arguments);
};
}
addEventListener('message',function(e){var d=e.data;if(!d||d.type!=='sb-diagram-copy-result'||e.source!==p)return;
var w=cWait.get(d.id);if(!w)return;cWait.delete(d.id);
if(d.ok)w.res();else w.rej(new Error(d.error||'Copy failed'));});
function reqCopy(payload){return new Promise(function(res,rej){
var id='c-'+(++cSeq);
var timer=setTimeout(function(){if(cWait.has(id)){cWait.delete(id);rej(new Error('Copy timed out'));}},10000);
cWait.set(id,{res:function(){clearTimeout(timer);res();},rej:function(err){clearTimeout(timer);rej(err);}});
payload.type='sb-diagram-copy';payload.id=id;
try{p.postMessage(payload,'*');}catch(err){clearTimeout(timer);cWait.delete(id);rej(err);}
});}
var shim={
writeText:function(text){return reqCopy({kind:'text',text:String(text==null?'':text)});},
write:function(items){
return Promise.resolve().then(function(){
var item=items&&items[0];if(!item||typeof item.getType!=='function')throw new Error('Unsupported clipboard item');
var types=Array.isArray(item.types)?item.types:[];
var imgType=types.find(function(t){return t.indexOf('image/')===0;});
if(imgType){return Promise.resolve(item.getType(imgType)).then(toDataUrl).then(function(dataUrl){return reqCopy({kind:'image',mimeType:imgType,dataUrl:dataUrl});});}
var txtType=types.find(function(t){return t==='text/plain'||t==='image/svg+xml';})||types[0];
if(!txtType)throw new Error('Empty clipboard item');
return Promise.resolve(item.getType(txtType)).then(function(b){return typeof b.text==='function'?b.text():toDataUrl(b);}).then(function(text){return reqCopy({kind:'text',text:String(text)});});
});
}
};
try{if(typeof navigator!=='undefined'){Object.defineProperty(navigator,'clipboard',{configurable:true,value:shim});}}catch(e){
try{if(typeof navigator!=='undefined'&&navigator.clipboard){navigator.clipboard.writeText=shim.writeText;navigator.clipboard.write=shim.write;}}catch(e2){}
}
try{
document.querySelectorAll('[data-copy="svg"]').forEach(function(el){el.hidden=false;});
if(typeof ClipboardItem!=='undefined'){document.querySelectorAll('[data-copy="png"]').forEach(function(el){el.hidden=false;});}
}catch(e){}
})();
function start(){requestAnimationFrame(function(){requestAnimationFrame(function(){go();size();});});}
if(document.readyState==='complete')start();else addEventListener('load',start);
})();</script>`;
}

/** Only plain CSS colour syntax may reach the frame (it is written into a <style>). */
const SAFE_CSS_COLOR = /^[#a-z0-9(),.%\s-]{1,64}$/i;
const SAFE_NONCE = /^[A-Za-z0-9+/=_-]{1,128}$/;

/** Reads the host page's CSP script nonce (used so sandboxed srcdoc frames can run trusted scripts). */
export function getDocumentNonce(doc: Document | null | undefined): string | undefined {
  const el = doc?.querySelector?.('script[nonce]') as HTMLScriptElement | null | undefined;
  const nonce = el?.nonce?.trim();
  return nonce && SAFE_NONCE.test(nonce) ? nonce : undefined;
}

/**
 * False only when the host window knows there was no recent click or key press: framed page
 * scripts must not copy or open links on their own. True where the browser lacks the API.
 */
export function hasUserActivation(win?: Window | null): boolean {
  const activation = (win?.navigator ?? globalThis.navigator)?.userActivation;
  return !activation || activation.isActive;
}

/**
 * Style that paints the diagram canvas with the host editor background, so the
 * preview sits on the page like the rest of the document instead of in a second box.
 */
export function diagramCanvasStyle(background: string | null | undefined): string {
  const bg = (background ?? '').trim();
  if (!bg || !SAFE_CSS_COLOR.test(bg)) return '';
  const vars = ['--bg-page', '--bg-viewport', '--vignette-center', '--vignette-mid', '--vignette-edge']
    .map((name) => `${name}:${bg}!important`)
    .join(';');
  return `<style data-sb-host-style>:root,:root[data-theme]{${vars}}</style>`;
}

/** Adds the host script (and optional canvas style) just before the final `</body>` (or at the end). */
export function injectDiagramHostScript(
  html: string,
  canvasBackground?: string | null,
  startInPresentation = true,
  nonce?: string
): string {
  // A page with the embed view shows itself and reports its size by the host contract.
  const embed = startInPresentation && supportsEmbedView(html);
  const extra = diagramCanvasStyle(canvasBackground) + hostScript(startInPresentation, nonce, embed);
  const idx = html.toLowerCase().lastIndexOf('</body>');
  return idx < 0 ? html + extra : html.slice(0, idx) + extra + html.slice(idx);
}

/** Hides a freshly loaded frame until its host script reports ready (or a timeout passes). */
export function hideUntilReady(iframe: HTMLElement): void {
  iframe.style.visibility = 'hidden';
  setTimeout(() => {
    iframe.style.visibility = '';
  }, 2000);
}

/** Zoom an inline diagram preview opens at. */
export const DEFAULT_DIAGRAM_ZOOM = 0.8;

/** Height a diagram occupies once scaled; the box adds padding and CSS caps it at the max preview height. */
export function scaledContentHeight(naturalHeight: number, scale: number): number {
  return Math.max(0, Math.ceil(naturalHeight * scale));
}

/** Horizontal offset that centres a scaled diagram in its container (never negative). */
export function centerOffset(containerWidth: number, naturalWidth: number, scale: number): number {
  return Math.max(0, Math.round((containerWidth - naturalWidth * scale) / 2));
}

/** Room the Ultimate Diagram app keeps around the diagram when it fits it to the frame. */
const FIT_PADDING = 80;

/** Default height caps for inline Ultimate Diagram previews (always further clamped below viewport height). */
export const MAX_LANDSCAPE_FRAME_HEIGHT = 540;
export const MAX_PORTRAIT_FRAME_HEIGHT = 720;
export const MIN_FRAME_WIDTH = 540;
export const MIN_FRAME_HEIGHT = 400;
const VIEWPORT_HEIGHT_RATIO = 0.8;
const VIEWPORT_HEIGHT_MARGIN = 80;

export interface DiagramFitBounds {
  maxWidth?: number;
  viewportHeight?: number;
  zoom?: number;
  unscaled?: boolean;
}

export interface DiagramFitResult {
  width?: number;
  height: number;
  isPortrait: boolean;
}

/** Frame height that makes the app show a diagram of `contentH` at about `zoom` with no spare space. */
export function iframeFitHeight(contentH: number, chrome: number, zoom = DEFAULT_DIAGRAM_ZOOM): number {
  return Math.ceil(contentH * zoom + FIT_PADDING + chrome);
}

/** Max iframe height for the diagram orientation, always strictly below the viewport height. */
export function maxDiagramFrameHeight(isPortrait: boolean, viewportHeight?: number): number {
  const cap = isPortrait ? MAX_PORTRAIT_FRAME_HEIGHT : MAX_LANDSCAPE_FRAME_HEIGHT;
  if (typeof viewportHeight === 'number' && Number.isFinite(viewportHeight) && viewportHeight > 0) {
    const vpCap = Math.max(
      1,
      Math.min(
        Math.floor(viewportHeight * VIEWPORT_HEIGHT_RATIO),
        Math.max(1, Math.floor(viewportHeight - VIEWPORT_HEIGHT_MARGIN))
      )
    );
    return Math.min(cap, vpCap);
  }
  return cap;
}

/**
 * Computes fitted container dimensions for a diagram canvas `(contentW, contentH)`
 * while preserving orientation (vertical container for portrait diagrams) and
 * staying within column width and viewport height limits.
 */
export function iframeFitSize(
  contentW: number | undefined,
  contentH: number,
  chrome: number,
  bounds?: DiagramFitBounds
): DiagramFitResult {
  const zoom = bounds?.zoom ?? DEFAULT_DIAGRAM_ZOOM;
  const hasWidth = typeof contentW === 'number' && Number.isFinite(contentW) && contentW > 0;
  const isPortrait = hasWidth ? contentH > contentW : false;
  const maxH = maxDiagramFrameHeight(isPortrait, bounds?.viewportHeight);
  const minH = Math.min(MIN_FRAME_HEIGHT, maxH);

  if (!hasWidth) {
    const rawH = bounds?.unscaled
      ? Math.ceil(contentH + chrome)
      : iframeFitHeight(contentH, chrome, zoom);
    return {
      height: Math.max(minH, Math.min(maxH, rawH)),
      isPortrait: false,
    };
  }

  const maxW =
    typeof bounds?.maxWidth === 'number' && Number.isFinite(bounds.maxWidth) && bounds.maxWidth > 0
      ? Math.floor(bounds.maxWidth)
      : undefined;
  const minW = maxW !== undefined ? Math.min(MIN_FRAME_WIDTH, maxW) : MIN_FRAME_WIDTH;

  const availH = Math.max(1, maxH - FIT_PADDING - chrome);
  const scaleH = availH / contentH;
  const scaleW = maxW !== undefined ? Math.max(1, maxW - FIT_PADDING) / contentW : Infinity;
  const effectiveScale = Math.min(zoom, scaleH, scaleW);

  const rawW = Math.ceil(contentW * effectiveScale + FIT_PADDING);
  const rawH = Math.ceil(contentH * effectiveScale + FIT_PADDING + chrome);

  const width = maxW !== undefined ? Math.max(minW, Math.min(maxW, rawW)) : Math.max(minW, rawW);
  const height = Math.max(minH, Math.min(maxH, rawH));

  return { width, height, isPortrait };
}

export interface DiagramInteraction {
  isActive(): boolean;
  setDragging(dragging: boolean): void;
  /** Re-measure the shield after the target element changed or resized. */
  sync(): void;
  activate(): void;
  /** Forgets a height that the user set by hand and fits the frame to its diagram again. */
  resetSize(): void;
  destroy(): void;
}

const MAX_EXPORT_DATA_URL_CHARS = 24 * 1024 * 1024;

/** Converts a base64 `data:` URL into a `Blob` without using `fetch`. */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) return null;
  try {
    const mime = m[1];
    const bin = atob(m[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export interface DiagramInteractionOptions {
  toolbar?: HTMLElement;
  /** Size the frame to its diagram when the frame reports the diagram size. */
  fitFrame?: boolean;
  /** Standalone diagrams accept interaction without a click-to-focus shield. */
  alwaysInteractive?: boolean;
  onActiveChange?: (active: boolean) => void;
  onFrameEscape?: () => void;
  onDownloadFile?: (filename: string, dataUrl: string) => Promise<boolean> | boolean | void;
  onCopyText?: (text: string) => Promise<void> | void;
  onCopyImage?: (dataUrl: string, mimeType: string) => Promise<void> | void;
}

/** Wires the shield, focus states and iframe messages for one diagram card. */
export function attachDiagramInteraction(
  doc: Document,
  card: HTMLElement,
  getTarget: () => HTMLElement | null,
  options?: DiagramInteractionOptions
): DiagramInteraction {
  let state = INITIAL_FOCUS_STATE;
  const toolbar = options?.toolbar ?? null;
  if (toolbar) {
    toolbar.hidden = true;
    toolbar.classList.remove('is-visible');
  }

  const shield = doc.createElement('div');
  shield.className = 'sb-diagram-shield';
  shield.tabIndex = 0;
  shield.setAttribute('role', 'button');
  shield.setAttribute('aria-label', 'Interact with diagram');
  const hint = doc.createElement('span');
  hint.className = 'sb-diagram-shield-hint';
  hint.setAttribute('aria-hidden', 'true');
  hint.textContent = 'Click to interact';
  shield.appendChild(hint);
  card.appendChild(shield);

  const resizeHandle =
    !options?.alwaysInteractive && options?.fitFrame !== false
      ? doc.createElement('div')
      : null;
  if (resizeHandle) {
    resizeHandle.className = 'sb-diagram-resize-handle';
    resizeHandle.setAttribute('role', 'separator');
    resizeHandle.setAttribute('aria-orientation', 'horizontal');
    resizeHandle.setAttribute('aria-label', 'Resize diagram height');
    resizeHandle.setAttribute('title', 'Drag to resize height (double-click to reset)');
    resizeHandle.tabIndex = 0;
    card.appendChild(resizeHandle);
  }

  const win = doc.defaultView;
  let ro: ResizeObserver | null = null;
  let observed: HTMLElement | null = null;

  const sync = () => {
    const target = getTarget();
    if (target && target !== observed) {
      ro?.disconnect();
      observed = target;
      try {
        ro = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
        ro?.observe(target);
      } catch {
        ro = null;
      }
    }
    if (!target || !target.parentNode) {
      shield.hidden = true;
      return;
    }
    shield.hidden = false;
    shield.style.top = `${target.offsetTop}px`;
    shield.style.left = `${target.offsetLeft}px`;
    shield.style.width = `${target.offsetWidth}px`;
    shield.style.height = `${target.offsetHeight}px`;
  };

  const apply = (event: DiagramFocusEvent, focusTarget = true) => {
    const prev = state.active;
    state = nextFocusState(state, event);
    if (options?.alwaysInteractive) state.active = true;
    if (state.active === prev) return;
    card.classList.toggle('is-diagram-active', state.active);
    card.classList.toggle('is-diagram-selected', state.active);
    shield.classList.toggle('is-off', state.active);
    if (toolbar) {
      // The embed view shows its toolbar on hover and keyboard focus too, so that one is hidden by CSS only.
      toolbar.hidden = !state.active && !card.classList.contains('sb-diagram-embed');
      toolbar.classList.toggle('is-visible', state.active);
    }
    options?.onActiveChange?.(state.active);
    if (state.active && focusTarget) {
      const target = getTarget();
      try {
        target?.focus({ preventScroll: true });
        (target as HTMLIFrameElement | null)?.contentWindow?.focus();
      } catch {
        // Focus can be refused by sandboxed frames.
      }
    }
  };

  const isReviewMode = () => Boolean(card.closest?.('.sb-review-mode'));
  const isIframeTarget = (t: HTMLElement | null): t is HTMLIFrameElement =>
    Boolean(t && t.tagName === 'IFRAME');
  const toFrameCoords = (target: HTMLElement, clientX: number, clientY: number) => {
    const rect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
    return {
      clientX: clientX - (rect?.left ?? 0),
      clientY: clientY - (rect?.top ?? 0),
    };
  };
  const isSpaceKey = (ev: KeyboardEvent): boolean =>
    ev.code === 'Space' || ev.key === ' ' || ev.key === 'Spacebar';
  const isEditableTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(
      el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], button, a[href]')
    );
  };

  let spacePressed = false;
  let shieldPanning = false;

  const setSpacePressed = (next: boolean) => {
    const effective = next && isReviewMode();
    if (spacePressed === effective) return;
    spacePressed = effective;
    shield.classList.toggle('is-space-panning', spacePressed);
  };

  const postFrameMessage = (target: HTMLIFrameElement, msg: Record<string, unknown>) => {
    try {
      target.contentWindow?.postMessage(msg, '*');
    } catch {
      // Frame gone or inaccessible.
    }
  };

  const onShieldWheel = (ev: WheelEvent) => {
    if (!isReviewMode()) return;
    const target = getTarget();
    if (!isIframeTarget(target)) return;
    const isFullscreen = card.classList.contains('sb-diagram-fullscreen');
    if (!ev.ctrlKey && !ev.metaKey && !spacePressed && !isFullscreen) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const { clientX, clientY } = toFrameCoords(target, ev.clientX, ev.clientY);
    postFrameMessage(target, {
      type: 'sb-diagram-wheel',
      clientX,
      clientY,
      deltaX: ev.deltaX,
      deltaY: ev.deltaY,
      deltaMode: ev.deltaMode,
      ctrlKey: ev.ctrlKey,
      metaKey: ev.metaKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
    });
  };

  const onShieldMouseDown = (ev: MouseEvent) => {
    if (!isReviewMode()) return;
    const target = getTarget();
    if (!isIframeTarget(target)) return;
    const btn = typeof ev.button === 'number' ? ev.button : 0;
    const isMiddle = btn === 1;
    if (!isMiddle && !(btn === 0 && spacePressed)) return;
    if (shieldPanning) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    shieldPanning = true;
    shield.classList.add('is-dragging');
    const { clientX, clientY } = toFrameCoords(target, ev.clientX, ev.clientY);
    postFrameMessage(target, { type: 'sb-diagram-pan-start', clientX, clientY });
  };

  const onDocMouseMove = (ev: MouseEvent) => {
    if (!shieldPanning) return;
    const target = getTarget();
    if (!isIframeTarget(target)) return;
    const { clientX, clientY } = toFrameCoords(target, ev.clientX, ev.clientY);
    postFrameMessage(target, { type: 'sb-diagram-pan-move', clientX, clientY });
  };

  const endShieldPan = (ev?: MouseEvent) => {
    if (!shieldPanning) return;
    shieldPanning = false;
    shield.classList.remove('is-dragging');
    const target = getTarget();
    if (!isIframeTarget(target)) return;
    const { clientX, clientY } = toFrameCoords(target, ev?.clientX ?? 0, ev?.clientY ?? 0);
    postFrameMessage(target, { type: 'sb-diagram-pan-end', clientX, clientY });
  };

  const onShieldClick = () => {
    if (isReviewMode() && (spacePressed || shieldPanning)) return;
    apply('activate');
  };
  const onCardClick = (e: Event) => {
    if (
      !state.active &&
      !(toolbar && toolbar.contains(e.target as Node)) &&
      !(resizeHandle && resizeHandle.contains(e.target as Node))
    ) {
      apply('activate');
    }
  };
  const onShieldKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      apply('activate');
    }
  };
  const onDocPointerDown = (e: Event) => {
    if (state.active && !card.contains(e.target as Node)) apply('outside-click');
  };
  const onDocKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state.active) apply('escape');
    if (
      isSpaceKey(e) &&
      isReviewMode() &&
      (state.pointerInside || card.classList.contains('sb-diagram-fullscreen')) &&
      isIframeTarget(getTarget()) &&
      !isEditableTarget(e.target)
    ) {
      e.preventDefault?.();
      setSpacePressed(true);
    }
  };
  const onDocKeyUp = (e: KeyboardEvent) => {
    if (isSpaceKey(e)) setSpacePressed(false);
  };
  const onWinBlur = () => {
    setSpacePressed(false);
    endShieldPan();
  };
  const onFocusIn = (e: FocusEvent) => {
    if (card.contains(e.target as Node)) apply('focus-in');
    else if (state.active) apply('focus-out');
  };
  type FrameSize = { contentW?: number; contentH: number; chrome: number; unscaled?: boolean; embed?: EmbedSize };
  let lastSize: FrameSize | null = null;
  let userResized = false;

  const postRefit = (target: HTMLIFrameElement | null) => {
    try {
      target?.contentWindow?.postMessage({ type: lastSize?.embed ? 'diagram-fit' : 'sb-diagram-refit' }, '*');
    } catch {
      // Frame gone; nothing to refit.
    }
  };

  const applyFit = (size: FrameSize, target: HTMLIFrameElement): boolean => {
    if (card.classList.contains('sb-diagram-fullscreen')) return false;
    const parentWidth = card.parentElement?.clientWidth ?? 0;
    const maxWidth = (parentWidth > 0 ? parentWidth : card.clientWidth) || undefined;
    const viewportHeight = win?.innerHeight || doc.documentElement?.clientHeight || undefined;
    if (size.embed) {
      const height = `${embedFrameHeight(size.embed, target.clientWidth || maxWidth || MIN_FRAME_WIDTH, viewportHeight)}px`;
      if (userResized || target.style.height === height) return false;
      target.style.height = height;
      return true;
    }
    const fit = iframeFitSize(size.contentW, size.contentH, size.chrome, {
      maxWidth,
      viewportHeight,
      unscaled: size.unscaled,
    });
    const nextHeight = `${fit.height}px`;
    const nextMaxWidth =
      fit.width !== undefined && (maxWidth === undefined || fit.width < maxWidth) ? `${fit.width}px` : '';
    const heightChanged = !userResized && target.style.height !== nextHeight;
    const widthChanged = card.style.maxWidth !== nextMaxWidth;
    if (!userResized) {
      target.style.height = nextHeight;
    }
    card.style.maxWidth = nextMaxWidth;
    card.classList.toggle('sb-diagram-fitted', nextMaxWidth !== '');
    card.classList.toggle('sb-diagram-portrait', fit.isPortrait);
    return heightChanged || widthChanged;
  };

  const MIN_MANUAL_HEIGHT = 180;
  const maxManualHeight = () => {
    const vpH = win?.innerHeight || doc.documentElement?.clientHeight || 900;
    return Math.max(1200, Math.floor(vpH * 1.5));
  };
  const clampManualHeight = (h: number) =>
    Math.max(lastSize?.embed ? MIN_EMBED_HEIGHT : MIN_MANUAL_HEIGHT, Math.min(maxManualHeight(), Math.round(h)));
  const getCurrentHeight = (target: HTMLElement): number => {
    const inline = parseFloat(target.style.height || '');
    if (Number.isFinite(inline) && inline > 0) return inline;
    const rectH =
      typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect().height : 0;
    if (Number.isFinite(rectH) && rectH > 0) return rectH;
    if (typeof target.offsetHeight === 'number' && target.offsetHeight > 0) return target.offsetHeight;
    return MIN_FRAME_HEIGHT;
  };
  const applyManualHeight = (nextH: number) => {
    const target = getTarget();
    if (!target) return;
    target.style.height = `${clampManualHeight(nextH)}px`;
    target.style.maxHeight = 'none';
    userResized = true;
    card.classList.add('is-user-resized');
    sync();
  };
  const resetManualHeight = () => {
    userResized = false;
    card.classList.remove('is-user-resized');
    const target = getTarget() as HTMLIFrameElement | null;
    if (!target) return;
    target.style.maxHeight = '';
    if (options?.fitFrame && lastSize) {
      applyFit(lastSize, target);
      if (!state.active) postRefit(target);
    } else {
      target.style.height = '';
    }
    sync();
  };

  let resizeDrag: { pointerId: number; startY: number; startH: number } | null = null;
  const onResizePointerDown = (e: PointerEvent) => {
    if (e.button !== undefined && e.button !== 0) return;
    const target = getTarget();
    if (!target || card.classList.contains('sb-diagram-fullscreen')) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    resizeDrag = {
      pointerId: e.pointerId ?? 0,
      startY: e.clientY,
      startH: getCurrentHeight(target),
    };
    card.classList.add('is-resizing');
    try {
      resizeHandle?.setPointerCapture?.(resizeDrag.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId.
    }
  };
  const onResizePointerMove = (e: PointerEvent) => {
    if (!resizeDrag) return;
    if (e.pointerId !== undefined && e.pointerId !== resizeDrag.pointerId) return;
    applyManualHeight(resizeDrag.startH + (e.clientY - resizeDrag.startY));
  };
  const onResizePointerUp = (e: PointerEvent) => {
    if (!resizeDrag) return;
    if (e.pointerId !== undefined && e.pointerId !== resizeDrag.pointerId) return;
    const pid = resizeDrag.pointerId;
    resizeDrag = null;
    card.classList.remove('is-resizing');
    try {
      resizeHandle?.releasePointerCapture?.(pid);
    } catch {
      // Ignore if pointer capture is inactive.
    }
  };
  const onResizeDblClick = (e: Event) => {
    e.preventDefault?.();
    e.stopPropagation?.();
    resetManualHeight();
  };
  const onResizeKeyDown = (e: KeyboardEvent) => {
    const target = getTarget();
    if (!target || card.classList.contains('sb-diagram-fullscreen')) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault?.();
      e.stopPropagation?.();
      applyManualHeight(getCurrentHeight(target) + (e.shiftKey ? 80 : 24));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault?.();
      e.stopPropagation?.();
      applyManualHeight(getCurrentHeight(target) - (e.shiftKey ? 80 : 24));
    } else if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault?.();
      e.stopPropagation?.();
      resetManualHeight();
    }
  };

  const onMessage = (e: MessageEvent) => {
    const target = getTarget() as HTMLIFrameElement | null;
    if (!target || e.source !== target.contentWindow) return;
    const type = (e.data as { type?: string } | null)?.type;
    if (type === 'sb-diagram-escape' || type === 'diagram-escape') {
      if (card.classList.contains('is-diagram-editing')) return; // Escape belongs to the editor; Done closes it
      apply('escape');
      options?.onFrameEscape?.();
    }
    else if (type === 'sb-diagram-ready') target.style.visibility = '';
    else if (type === 'diagram-size' && options?.fitFrame) {
      const embed = parseEmbedSize(e.data);
      if (!embed) return;
      lastSize = { contentH: embed.height, chrome: 0, embed };
      applyFit(lastSize, target);
      sync();
      target.style.visibility = '';
    } else if (type === 'sb-diagram-size' && options?.fitFrame) {
      const { contentW, contentH, chrome, unscaled } = e.data as {
        contentW?: unknown;
        contentH?: unknown;
        chrome?: unknown;
        unscaled?: unknown;
      };
      if (typeof contentH !== 'number' || typeof chrome !== 'number') return;
      if (!(contentH > 0) || !(chrome >= 0) || !isFinite(contentH + chrome)) return;
      const validW = typeof contentW === 'number' && Number.isFinite(contentW) && contentW > 0 ? contentW : undefined;
      lastSize = { contentW: validW, contentH, chrome, unscaled: unscaled === true };
      applyFit(lastSize, target);
      if (!state.active) postRefit(target);
      sync();
    } else if (type === 'sb-diagram-download') {
      const { filename, dataUrl } = e.data as { filename?: unknown; dataUrl?: unknown };
      if (typeof filename !== 'string' || typeof dataUrl !== 'string') return;
      if (!dataUrl.startsWith('data:') || dataUrl.length > MAX_EXPORT_DATA_URL_CHARS) return;
      const safeName = filename.replace(/[\\/]+/g, '_').trim() || 'diagram';
      if (options?.onDownloadFile) {
        void Promise.resolve(options.onDownloadFile(safeName, dataUrl)).catch(() => {});
      } else {
        const blob = dataUrlToBlob(dataUrl);
        if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const url = URL.createObjectURL(blob);
          const a = doc.createElement('a');
          a.href = url;
          a.download = safeName;
          a.style.display = 'none';
          doc.body?.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }
      }
    } else if (type === 'sb-diagram-copy') {
      const { id, kind, text, dataUrl, mimeType } = e.data as {
        id?: unknown;
        kind?: unknown;
        text?: unknown;
        dataUrl?: unknown;
        mimeType?: unknown;
      };
      if (typeof id !== 'string') return;
      const replyCopy = (ok: boolean, error?: string) => {
        try {
          target.contentWindow?.postMessage(
            ok ? { type: 'sb-diagram-copy-result', id, ok: true } : { type: 'sb-diagram-copy-result', id, ok: false, error },
            '*'
          );
        } catch {
          // Frame gone.
        }
      };
      if (!hasUserActivation(win)) {
        replyCopy(false, 'Copy requires a click in the diagram');
      } else if (kind === 'text' && typeof text === 'string') {
        const task = options?.onCopyText
          ? Promise.resolve(options.onCopyText(text))
          : typeof navigator !== 'undefined' && navigator.clipboard?.writeText
            ? navigator.clipboard.writeText(text)
            : Promise.reject(new Error('Clipboard is not available'));
        void task.then(
          () => replyCopy(true),
          (err) => replyCopy(false, err instanceof Error ? err.message : String(err))
        );
      } else if (kind === 'image' && typeof dataUrl === 'string' && dataUrl.startsWith('data:') && dataUrl.length <= MAX_EXPORT_DATA_URL_CHARS) {
        const mime = typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/png';
        const task = options?.onCopyImage
          ? Promise.resolve(options.onCopyImage(dataUrl, mime))
          : Promise.resolve().then(() => {
              const blob = dataUrlToBlob(dataUrl);
              if (!blob) throw new Error('Invalid image data');
              if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
                throw new Error('Image clipboard is not available');
              }
              return navigator.clipboard.write([new ClipboardItem({ [mime]: blob })]);
            });
        void task.then(
          () => replyCopy(true),
          (err) => replyCopy(false, err instanceof Error ? err.message : String(err))
        );
      } else {
        replyCopy(false, 'Unsupported copy payload');
      }
    }
  };
  const onResize = () => {
    if (options?.fitFrame && lastSize) {
      const target = getTarget() as HTMLIFrameElement | null;
      if (target && applyFit(lastSize, target) && !state.active) {
        postRefit(target);
      }
    }
    sync();
  };
  const onPointerEnter = () => apply('pointer-enter');
  const onPointerLeave = () => apply('pointer-leave');

  let wasFullscreen = card.classList.contains('sb-diagram-fullscreen');
  const refitAfterFullscreenChange = () => {
    const isFs = card.classList.contains('sb-diagram-fullscreen') || doc.fullscreenElement === card;
    if (isFs === wasFullscreen) return;
    wasFullscreen = isFs;
    const run = () => {
      const target = getTarget() as HTMLIFrameElement | null;
      if (!isFs && options?.fitFrame && lastSize && target) {
        applyFit(lastSize, target);
      }
      sync();
      postRefit(target);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(run));
    } else {
      run();
    }
  };

  let classObserver: MutationObserver | null = null;
  try {
    if (typeof MutationObserver === 'function') {
      classObserver = new MutationObserver(refitAfterFullscreenChange);
      classObserver.observe(card, { attributes: true, attributeFilter: ['class'] });
    }
  } catch {
    classObserver = null;
  }

  shield.addEventListener('click', onShieldClick);
  shield.addEventListener('keydown', onShieldKey);
  shield.addEventListener('wheel', onShieldWheel as EventListener, { passive: false });
  shield.addEventListener('mousedown', onShieldMouseDown as EventListener);
  if (resizeHandle) {
    resizeHandle.addEventListener('pointerdown', onResizePointerDown as EventListener);
    resizeHandle.addEventListener('pointermove', onResizePointerMove as EventListener);
    resizeHandle.addEventListener('pointerup', onResizePointerUp as EventListener);
    resizeHandle.addEventListener('pointercancel', onResizePointerUp as EventListener);
    resizeHandle.addEventListener('dblclick', onResizeDblClick);
    resizeHandle.addEventListener('keydown', onResizeKeyDown as EventListener);
    doc.addEventListener('pointermove', onResizePointerMove as EventListener);
    doc.addEventListener('pointerup', onResizePointerUp as EventListener);
    doc.addEventListener('pointercancel', onResizePointerUp as EventListener);
  }
  card.addEventListener('click', onCardClick);
  card.addEventListener('pointerenter', onPointerEnter);
  card.addEventListener('pointerleave', onPointerLeave);
  doc.addEventListener('pointerdown', onDocPointerDown, true);
  doc.addEventListener('mousemove', onDocMouseMove as EventListener);
  doc.addEventListener('mouseup', endShieldPan as EventListener);
  doc.addEventListener('keydown', onDocKeyDown);
  doc.addEventListener('keyup', onDocKeyUp);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('fullscreenchange', refitAfterFullscreenChange);
  win?.addEventListener('message', onMessage);
  win?.addEventListener('resize', onResize);
  win?.addEventListener('blur', onWinBlur);
  if (options?.alwaysInteractive) apply('activate', false);
  sync();

  return {
    isActive: () => state.active,
    setDragging(dragging) {
      apply(dragging ? 'drag-start' : 'drag-end');
    },
    sync,
    activate: () => apply('activate'),
    resetSize: resetManualHeight,
    destroy() {
      ro?.disconnect();
      classObserver?.disconnect();
      card.classList.remove('is-resizing');
      setSpacePressed(false);
      endShieldPan();
      shield.removeEventListener?.('click', onShieldClick);
      shield.removeEventListener?.('keydown', onShieldKey);
      shield.removeEventListener?.('wheel', onShieldWheel as EventListener);
      shield.removeEventListener?.('mousedown', onShieldMouseDown as EventListener);
      if (resizeHandle) {
        resizeHandle.removeEventListener?.('pointerdown', onResizePointerDown as EventListener);
        resizeHandle.removeEventListener?.('pointermove', onResizePointerMove as EventListener);
        resizeHandle.removeEventListener?.('pointerup', onResizePointerUp as EventListener);
        resizeHandle.removeEventListener?.('pointercancel', onResizePointerUp as EventListener);
        resizeHandle.removeEventListener?.('dblclick', onResizeDblClick);
        resizeHandle.removeEventListener?.('keydown', onResizeKeyDown as EventListener);
        resizeHandle.remove?.();
        doc.removeEventListener('pointermove', onResizePointerMove as EventListener);
        doc.removeEventListener('pointerup', onResizePointerUp as EventListener);
        doc.removeEventListener('pointercancel', onResizePointerUp as EventListener);
      }
      card.removeEventListener('click', onCardClick);
      card.removeEventListener('pointerenter', onPointerEnter);
      card.removeEventListener('pointerleave', onPointerLeave);
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('mousemove', onDocMouseMove as EventListener);
      doc.removeEventListener('mouseup', endShieldPan as EventListener);
      doc.removeEventListener('keydown', onDocKeyDown);
      doc.removeEventListener('keyup', onDocKeyUp);
      doc.removeEventListener('focusin', onFocusIn);
      doc.removeEventListener('fullscreenchange', refitAfterFullscreenChange);
      win?.removeEventListener('message', onMessage);
      win?.removeEventListener('resize', onResize);
      win?.removeEventListener('blur', onWinBlur);
    },
  };
}
