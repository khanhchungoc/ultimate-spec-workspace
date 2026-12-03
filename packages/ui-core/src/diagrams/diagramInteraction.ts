/**
 * Click-to-focus behaviour for diagram previews.
 *
 * A transparent "shield" sits above each diagram so the page keeps scrolling
 * while the pointer hovers it. A click removes the shield and the diagram then
 * receives wheel, drag and pointer input. The shield returns when the user
 * clicks elsewhere, presses Esc, or leaves while focus is elsewhere.
 */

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
 * HTML stays clean). It opens Ultimate Diagram previews in Present mode
 * (dropping the "Esc to exit" toast that switch raises, since the user did not
 * ask for it), tells the host when to reveal the frame, and reports Esc presses that did
 * not just leave Present mode.
 */
const HOST_SCRIPT = `<script data-sb-host-script>(function(){
var s=document.currentScript;if(s)s.remove();
var p=window.parent;function post(t){try{p.postMessage({type:t},'*');}catch(e){}}
var wasPresent=false;
addEventListener('keydown',function(e){if(e.key!=='Escape')return;
wasPresent=!!(document.body&&document.body.classList.contains('presentation'));
setTimeout(function(){if(!wasPresent)post('sb-diagram-escape');},0);},true);
function go(){var b=document.getElementById('btn-present');
if(b&&document.body&&!document.body.classList.contains('presentation')){b.click();document.querySelectorAll('.toast').forEach(function(n){n.remove();});setTimeout(function(){post('sb-diagram-ready');},320);}
else post('sb-diagram-ready');}
function start(){requestAnimationFrame(function(){requestAnimationFrame(go);});}
if(document.readyState==='complete')start();else addEventListener('load',start);
})();</script>`;

/** Only plain CSS colour syntax may reach the frame (it is written into a <style>). */
const SAFE_CSS_COLOR = /^[#a-z0-9(),.%\s-]{1,64}$/i;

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
export function injectDiagramHostScript(html: string, canvasBackground?: string | null): string {
  const extra = diagramCanvasStyle(canvasBackground) + HOST_SCRIPT;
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

export interface DiagramInteraction {
  isActive(): boolean;
  setDragging(dragging: boolean): void;
  /** Re-measure the shield after the target element changed or resized. */
  sync(): void;
  destroy(): void;
}

/** Wires the shield, focus states and iframe messages for one diagram card. */
export function attachDiagramInteraction(
  doc: Document,
  card: HTMLElement,
  getTarget: () => HTMLElement | null
): DiagramInteraction {
  let state = INITIAL_FOCUS_STATE;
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

  const apply = (event: DiagramFocusEvent) => {
    const prev = state.active;
    state = nextFocusState(state, event);
    if (state.active === prev) return;
    card.classList.toggle('is-diagram-active', state.active);
    shield.classList.toggle('is-off', state.active);
    if (state.active) {
      const target = getTarget();
      try {
        target?.focus({ preventScroll: true });
        (target as HTMLIFrameElement | null)?.contentWindow?.focus();
      } catch {
        // Focus can be refused by sandboxed frames.
      }
    }
  };

  const onShieldClick = () => apply('activate');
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
  };
  const onFocusIn = (e: FocusEvent) => {
    if (card.contains(e.target as Node)) apply('focus-in');
    else if (state.active) apply('focus-out');
  };
  const onMessage = (e: MessageEvent) => {
    const target = getTarget() as HTMLIFrameElement | null;
    if (!target || e.source !== target.contentWindow) return;
    const type = (e.data as { type?: string } | null)?.type;
    if (type === 'sb-diagram-escape') apply('escape');
    else if (type === 'sb-diagram-ready') target.style.visibility = '';
  };
  const onPointerEnter = () => apply('pointer-enter');
  const onPointerLeave = () => apply('pointer-leave');

  shield.addEventListener('click', onShieldClick);
  shield.addEventListener('keydown', onShieldKey);
  card.addEventListener('pointerenter', onPointerEnter);
  card.addEventListener('pointerleave', onPointerLeave);
  doc.addEventListener('pointerdown', onDocPointerDown, true);
  doc.addEventListener('keydown', onDocKeyDown);
  doc.addEventListener('focusin', onFocusIn);
  win?.addEventListener('message', onMessage);
  win?.addEventListener('resize', sync);
  sync();

  return {
    isActive: () => state.active,
    setDragging(dragging) {
      apply(dragging ? 'drag-start' : 'drag-end');
    },
    sync,
    destroy() {
      ro?.disconnect();
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('keydown', onDocKeyDown);
      doc.removeEventListener('focusin', onFocusIn);
      win?.removeEventListener('message', onMessage);
      win?.removeEventListener('resize', sync);
    },
  };
}
