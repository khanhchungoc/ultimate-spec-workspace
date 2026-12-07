import { escapeHtml, sanitizeLinkHref } from './renderer.ts';

/** Fence tags that get Gherkin rendering (colored keywords, wrapped lines hang under the text). */
export function isGherkinLang(lang: string | null | undefined): boolean {
  const key = (lang ?? '').trim().toLowerCase();
  return key === 'gherkin' || key === 'feature' || key === 'bdd' || key === 'cucumber';
}

const STRUCTURE =
  /^(\s*)(Feature|Background|Scenario Outline|Scenario Template|Scenario|Rule|Examples|Example|Acceptance Criteri(?:a|on)(?:[ \t]*[-#]?[ \t]*[\w.-]+)?|A\.?C\.?(?:[ \t]*[-#]?[ \t]*[\w.-]+)?)[ \t]*:[ \t]?/i;
const SECTION_START_KW = /^(?:background|scenario|rule|example(?!s$)|acceptance|a\.?c\.?)/i;
const STEP = /^(\s*)(Given|When|Then|And|But|\*)(?=\s|$)[ \t]?/;
const STEP_WORD = /^(\s*)(Given|When|Then|And|But)(?=\s|$)/;
const INLINE_TOKEN_RE =
  /\[([^\]\n]+)\]\(([^)\s]+)\)|https?:\/\/[^\s<>"'`)]+|<[A-Za-z_][\w .-]*>|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+(?:\.\d+)?%?/g;
const DOCSTRING_DELIM_RE = /^\s*"""/;
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;

/**
 * True when the block is tagged as Gherkin or is an unlabeled block with Gherkin structure + steps.
 */
export function isGherkinBlock(code: string, lang: string | null | undefined): boolean {
  if (isGherkinLang(lang)) return true;
  if ((lang ?? '').trim()) return false;
  const lines = code.split(/\r?\n/);
  const firstStruct = lines.findIndex((l) => STRUCTURE.test(l));
  return firstStruct >= 0 && lines.slice(firstStruct + 1).some((l) => STEP_WORD.test(l));
}

export type StepPhase = 'given' | 'when' | 'then' | null;

export interface GherkinLineMeta {
  indent: number;
  kwStart: number;
  kwEnd: number;
  kwClass: string | null;
  lineClass: 'gh-comment' | 'gh-tag-line' | 'gh-table-row' | 'gh-docstring' | null;
  isHeading: boolean;
  sectionStart: boolean;
  phase: StepPhase;
  inDocString: boolean;
}

/** Highlight inline Gherkin links, parameters (`<param>`), quoted strings (`"..."`), and numbers. */
export function highlightGherkinInline(text: string, enableLinks = true): string {
  if (!text) return '';
  let out = '';
  let last = 0;
  INLINE_TOKEN_RE.lastIndex = 0;
  for (let m = INLINE_TOKEN_RE.exec(text); m; m = INLINE_TOKEN_RE.exec(text)) {
    if (m.index > last) out += escapeHtml(text.slice(last, m.index));
    const tok = m[0];
    if (m[1] !== undefined && m[2] !== undefined) {
      if (enableLinks) {
        const href = escapeHtml(sanitizeLinkHref(m[2]));
        out += `<a class="gh-link" href="${href}" data-spec-link="true">${escapeHtml(m[1])}</a>`;
      } else {
        out += escapeHtml(tok);
      }
    } else if (/^https?:\/\//i.test(tok)) {
      if (enableLinks) {
        const href = escapeHtml(sanitizeLinkHref(tok));
        out += `<a class="gh-link" href="${href}" data-spec-link="true">${escapeHtml(tok)}</a>`;
      } else {
        out += escapeHtml(tok);
      }
    } else {
      const cls = tok.startsWith('<') ? 'gh-param' : tok.startsWith('"') || tok.startsWith("'") ? 'gh-str' : 'gh-num';
      out += `<span class="${cls}">${escapeHtml(tok)}</span>`;
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out += escapeHtml(text.slice(last));
  return out;
}

/** Analyze one plain-text Gherkin line for indentation, keyword span, section break, and step phase. */
export function analyzeGherkinLine(line: string, phase: StepPhase, inDocString = false): GherkinLineMeta {
  if (DOCSTRING_DELIM_RE.test(line)) {
    return {
      indent: 0,
      kwStart: 0,
      kwEnd: 0,
      kwClass: null,
      lineClass: 'gh-docstring',
      isHeading: false,
      sectionStart: false,
      phase,
      inDocString: !inDocString,
    };
  }
  if (inDocString) {
    return {
      indent: 0,
      kwStart: 0,
      kwEnd: 0,
      kwClass: null,
      lineClass: 'gh-docstring',
      isHeading: false,
      sectionStart: false,
      phase,
      inDocString: true,
    };
  }
  const structure = STRUCTURE.exec(line);
  const step = structure ? null : STEP.exec(line);
  if (structure || step) {
    const [whole, ws, kw] = (structure ?? step)!;
    const kwStart = ws.length;
    const kwEnd = structure ? whole.trimEnd().length : ws.length + kw.length;
    let cls = 'gh-kw';
    const isHeading = Boolean(structure);
    let sectionStart = false;
    if (structure) {
      phase = null;
      sectionStart = SECTION_START_KW.test(kw.trim());
    } else {
      if (kw === 'Given' || kw === 'When' || kw === 'Then') phase = kw.toLowerCase() as StepPhase;
      if (phase) cls += ` gh-${phase}`;
    }
    return { indent: whole.length, kwStart, kwEnd, kwClass: cls, lineClass: null, isHeading, sectionStart, phase, inDocString: false };
  }
  if (/^\s*#/.test(line)) {
    return { indent: 0, kwStart: 0, kwEnd: 0, kwClass: null, lineClass: 'gh-comment', isHeading: false, sectionStart: false, phase, inDocString: false };
  }
  if (/^\s*@/.test(line)) {
    return { indent: 0, kwStart: 0, kwEnd: 0, kwClass: null, lineClass: 'gh-tag-line', isHeading: false, sectionStart: false, phase, inDocString: false };
  }
  if (TABLE_ROW_RE.test(line)) {
    return { indent: 0, kwStart: 0, kwEnd: 0, kwClass: null, lineClass: 'gh-table-row', isHeading: false, sectionStart: false, phase, inDocString: false };
  }
  return { indent: 0, kwStart: 0, kwEnd: 0, kwClass: null, lineClass: null, isHeading: false, sectionStart: false, phase, inDocString: false };
}

/**
 * One line as HTML. `--gh-indent` is the width up to the text after the keyword; wrapped lines hang there.
 * Steps are coloured by phase: And / But / * take the colour of the Given, When or Then above them.
 */
export function gherkinLineInnerHtml(line: string, meta: GherkinLineMeta, enableLinks = true): string {
  if (meta.kwClass) {
    return (
      escapeHtml(line.slice(0, meta.kwStart)) +
      `<span class="${meta.kwClass}">${escapeHtml(line.slice(meta.kwStart, meta.kwEnd))}</span>` +
      highlightGherkinInline(line.slice(meta.kwEnd), enableLinks)
    );
  }
  if (meta.lineClass === 'gh-comment') return `<span class="gh-comment">${escapeHtml(line)}</span>`;
  if (meta.lineClass === 'gh-docstring') return `<span class="gh-docstring">${escapeHtml(line)}</span>`;
  if (meta.lineClass === 'gh-tag-line') {
    return line.replace(/(@[^\s]+)|([^@]+)/g, (_m, tag: string | undefined, rest: string | undefined) =>
      tag ? `<span class="gh-tag">${escapeHtml(tag)}</span>` : escapeHtml(rest ?? '')
    );
  }
  if (meta.lineClass === 'gh-table-row') {
    return line.replace(/(\|)|([^|]+)/g, (_m, pipe: string | undefined, cell: string | undefined) =>
      pipe ? '<span class="gh-pipe">|</span>' : highlightGherkinInline(cell ?? '', enableLinks)
    );
  }
  return highlightGherkinInline(line, enableLinks);
}

function lineHtml(
  line: string,
  phase: StepPhase,
  inDocString: boolean,
  enableLinks: boolean
): { html: string; phase: StepPhase; inDocString: boolean } {
  const meta = analyzeGherkinLine(line, phase, inDocString);
  const inner = gherkinLineInnerHtml(line, meta, enableLinks);
  const extraCls =
    (meta.isHeading ? ' gh-heading' : '') +
    (meta.sectionStart ? ' gh-section-start' : '') +
    (meta.lineClass === 'gh-table-row' ? ' gh-table-row' : '');
  return {
    html: `<div class="gh-line${extraCls}" style="--gh-indent:${meta.indent}ch">${inner || '<br>'}</div>`,
    phase: meta.phase,
    inDocString: meta.inDocString,
  };
}

function parseGherkinTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed;
  const body = inner.endsWith('|') && !inner.endsWith('\\|') ? inner.slice(0, -1) : inner;
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isMarkdownSeparatorCells(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function renderGherkinTableHtml(rawLines: readonly string[], enableLinks: boolean): string {
  const rows = rawLines.map(parseGherkinTableRow);
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const hasMdSep = rows.length >= 2 && isMarkdownSeparatorCells(rows[1]);
  const headerCells = hasMdSep ? (rows[0] ?? []) : [];
  const bodyRows = hasMdSep ? rows.slice(2) : rows;

  const padCells = (cells: readonly string[]) => {
    const out = cells.slice();
    while (out.length < colCount) out.push('');
    return out;
  };

  const thead = hasMdSep
    ? `<thead><tr>${padCells(headerCells)
        .map((c) => `<th>${highlightGherkinInline(c, enableLinks)}</th>`)
        .join('')}</tr></thead>`
    : '';
  const tbody = bodyRows.length
    ? `<tbody>${bodyRows
        .map(
          (r) =>
            `<tr>${padCells(r)
              .map((c) => `<td>${highlightGherkinInline(c, enableLinks)}</td>`)
              .join('')}</tr>`
        )
        .join('')}</tbody>`
    : '';
  const indent = (rawLines[0]?.match(/^([ \t]*)/)?.[1] ?? '').replace(/\t/g, '  ').length;
  const style = indent > 0 ? ` style="--gh-indent:${indent}ch"` : '';
  return `<div class="gh-table-wrap"${style}><table class="gh-table">${thead}${tbody}</table></div>`;
}

export function gherkinLinesHtml(code: string, opts?: { links?: boolean; tables?: boolean }): string {
  const enableLinks = opts?.links ?? true;
  const groupTables = opts?.tables ?? true;
  let phase: StepPhase = null;
  let inDocString = false;
  const lines = code.split(/\r?\n/);
  const parts: string[] = [];
  let tableBuf: string[] = [];

  const flushTable = () => {
    if (tableBuf.length === 0) return;
    parts.push(renderGherkinTableHtml(tableBuf, enableLinks));
    tableBuf = [];
  };

  for (const line of lines) {
    const meta = analyzeGherkinLine(line, phase, inDocString);
    phase = meta.phase;
    inDocString = meta.inDocString;
    if (groupTables && meta.lineClass === 'gh-table-row') {
      tableBuf.push(line);
      continue;
    }
    flushTable();
    const inner = gherkinLineInnerHtml(line, meta, enableLinks);
    const extraCls =
      (meta.isHeading ? ' gh-heading' : '') +
      (meta.sectionStart ? ' gh-section-start' : '') +
      (meta.lineClass === 'gh-table-row' ? ' gh-table-row' : '');
    parts.push(`<div class="gh-line${extraCls}" style="--gh-indent:${meta.indent}ch">${inner || '<br>'}</div>`);
  }
  flushTable();
  return parts.join('');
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
    el.innerHTML = gherkinLinesHtml(text, { links: false, tables: false });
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
  el.addEventListener('keydown', (e) => {
    if (composing || e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const pos = caretOffset();
    if (pos === null) return;
    e.preventDefault();
    const text = read();
    const lineStart = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
    const currentLine = text.slice(lineStart, pos);
    const leadingWs = currentLine.match(/^\s*/)?.[0] ?? '';
    const nextIndent = STRUCTURE.test(currentLine) ? `${leadingWs}  ` : leadingWs;
    const nextText = `${text.slice(0, pos)}\n${nextIndent}${text.slice(pos)}`;
    render(nextText);
    placeCaret(pos + 1 + nextIndent.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return el as unknown as HTMLTextAreaElement;
}
