import { escapeHtml } from './renderer.ts';

/** Fence tags that get Gherkin rendering (colored keywords, wrapped lines hang under the text). */
export function isGherkinLang(lang: string | null | undefined): boolean {
  const key = (lang ?? '').trim().toLowerCase();
  return key === 'gherkin' || key === 'feature' || key === 'bdd' || key === 'cucumber';
}

const STRUCTURE = /^(\s*)(Feature|Background|Scenario Outline|Scenario Template|Scenario|Rule|Examples|Example):[ \t]?/;
const STEP = /^(\s*)(Given|When|Then|And|But|\*)(?=\s|$)[ \t]?/;
const STEP_WORD = /^(\s*)(Given|When|Then|And|But)(?=\s|$)/;

/**
 * True when the block is tagged as Gherkin or is an unlabeled block with Gherkin structure + steps.
 */
export function isGherkinBlock(code: string, lang: string | null | undefined): boolean {
  if (isGherkinLang(lang)) return true;
  if ((lang ?? '').trim()) return false;
  const lines = code.split(/\r?\n/);
  return lines.some((l) => STRUCTURE.test(l)) && lines.some((l) => STEP_WORD.test(l));
}

type StepPhase = 'given' | 'when' | 'then' | null;

/**
 * One line as HTML. `--gh-indent` is the width up to the text after the keyword; wrapped lines hang there.
 * Steps are coloured by phase: And / But / * take the colour of the Given, When or Then above them.
 */
function lineHtml(line: string, phase: StepPhase): { html: string; phase: StepPhase } {
  const structure = STRUCTURE.exec(line);
  const step = structure ? null : STEP.exec(line);
  let inner = escapeHtml(line);
  let indent = 0;
  if (structure || step) {
    const [whole, ws, kw] = (structure ?? step)!;
    const kwEnd = ws.length + kw.length + (structure ? 1 : 0);
    indent = whole.length;
    let cls = 'gh-kw';
    if (structure) {
      phase = null;
    } else {
      if (kw === 'Given' || kw === 'When' || kw === 'Then') phase = kw.toLowerCase() as StepPhase;
      if (phase) cls += ` gh-${phase}`;
    }
    inner =
      escapeHtml(ws) +
      `<span class="${cls}">${escapeHtml(line.slice(ws.length, kwEnd))}</span>` +
      escapeHtml(line.slice(kwEnd));
  } else if (/^\s*#/.test(line)) {
    inner = `<span class="gh-comment">${inner}</span>`;
  } else if (/^\s*@/.test(line)) {
    inner = `<span class="gh-tag">${inner}</span>`;
  }
  return { html: `<div class="gh-line" style="--gh-indent:${indent}ch">${inner || '<br>'}</div>`, phase };
}

export function gherkinLinesHtml(code: string): string {
  let phase: StepPhase = null;
  return code
    .split(/\r?\n/)
    .map((line) => {
      const out = lineHtml(line, phase);
      phase = out.phase;
      return out.html;
    })
    .join('');
}

/** Contenteditable stand-in for a textarea (same `value`, `focus`, `input` surface) that keeps Gherkin colors and hanging wraps while typing. */
export function createGherkinEditor(initial: string): HTMLTextAreaElement {
  const el = document.createElement('div');
  el.setAttribute('contenteditable', 'plaintext-only');
  el.setAttribute('role', 'textbox');
  el.setAttribute('aria-multiline', 'true');
  el.spellcheck = false;
  el.className = 'sb-raw-textarea sb-code-edit-textarea sb-gherkin-edit';

  const lines = () => Array.from(el.children) as HTMLElement[];
  const read = () => lines().map((l) => l.textContent ?? '').join('\n');

  const caretOffset = (): number | null => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return null;
    const all = lines();
    const idx = all.findIndex((l) => l.contains(sel.anchorNode));
    if (idx < 0) return null;
    const r = document.createRange();
    r.selectNodeContents(all[idx]);
    r.setEnd(sel.anchorNode as Node, sel.anchorOffset);
    let off = r.toString().length;
    for (let i = 0; i < idx; i++) off += (all[i].textContent ?? '').length + 1;
    return off;
  };

  const placeCaret = (offset: number) => {
    const sel = window.getSelection();
    if (!sel) return;
    for (const l of lines()) {
      const len = (l.textContent ?? '').length;
      if (offset > len) {
        offset -= len + 1;
        continue;
      }
      const walker = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = (n as Text).length;
        if (offset <= t) {
          sel.collapse(n, offset);
          return;
        }
        offset -= t;
      }
      sel.collapse(l, 0);
      return;
    }
  };

  const render = (text: string) => {
    el.innerHTML = gherkinLinesHtml(text);
  };
  render(initial);

  Object.defineProperty(el, 'value', {
    get: read,
    set: (v: string) => render(v),
  });

  let composing = false;
  const refresh = () => {
    const pos = caretOffset();
    render(read());
    if (pos !== null) placeCaret(pos);
  };
  el.addEventListener('compositionstart', () => (composing = true));
  el.addEventListener('compositionend', () => {
    composing = false;
    refresh();
  });
  // Registered before the editor's own listener, so `value` is already normalised when it reads.
  el.addEventListener('input', () => {
    if (!composing) refresh();
  });
  return el as unknown as HTMLTextAreaElement;
}
