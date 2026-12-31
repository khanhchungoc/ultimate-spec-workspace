/**
 * Find and replace inside the open file (Ctrl/⌘+F, Ctrl+H / ⌘+⌥+F).
 *
 * Reading view: matches are found in the text people see and painted with the CSS Custom
 * Highlight API (the page itself is never changed). Replacing rewrites the Markdown source
 * of the block a match sits in, so untouched lines stay byte-for-byte the same. A match is
 * only replaced when the block's source holds exactly as many matches as the screen shows;
 * otherwise (text split by formatting, or the word also inside a link address) it is skipped
 * and reported, never guessed.
 *
 * Raw view: the textarea text is the source, so every match can be replaced.
 */
import type { WorkbookView } from '../previews/previewTypes.ts';
import { iconSvg } from './icons.ts';

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface TextMatch {
  start: number;
  end: number;
}

const WORD_CHAR = '[\\p{L}\\p{N}_]';

/** Regex for a plain-text query (no regex syntax), or null for an empty query. */
export function buildFindRegex(query: string, opts: FindOptions): RegExp | null {
  if (!query) return null;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = opts.wholeWord ? `(?<!${WORD_CHAR})${escaped}(?!${WORD_CHAR})` : escaped;
  return new RegExp(body, opts.caseSensitive ? 'gu' : 'giu');
}

export function findTextMatches(text: string, query: string, opts: FindOptions): TextMatch[] {
  const re = buildFindRegex(query, opts);
  if (!re) return [];
  const out: TextMatch[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** Character offsets of 1-based inclusive lines [startLine, endLine] (line breaks kept outside). */
function lineRangeOffsets(source: string, startLine: number, endLine: number): { from: number; to: number } | null {
  const starts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  if (startLine < 1 || startLine > endLine || endLine > starts.length) return null;
  const from = starts[startLine - 1];
  if (endLine === starts.length) return { from, to: source.length };
  const nl = starts[endLine] - 1;
  return { from, to: nl > 0 && source[nl - 1] === '\r' ? nl - 1 : nl };
}

/**
 * Replaces matches inside source lines [startLine, endLine] (1-based, inclusive).
 * `occurrence` is the 0-based match to replace, or 'all'. Returns null when the lines hold a
 * different number of matches than `expectedCount` (what the reader sees), so nothing hidden
 * such as a link address is changed by mistake.
 */
export function replaceInLineRange(
  source: string,
  startLine: number,
  endLine: number,
  query: string,
  opts: FindOptions,
  replacement: string,
  occurrence: number | 'all',
  expectedCount: number
): string | null {
  const range = lineRangeOffsets(source, startLine, endLine);
  if (!range) return null;
  const slice = source.slice(range.from, range.to);
  const matches = findTextMatches(slice, query, opts);
  if (matches.length === 0 || matches.length !== expectedCount) return null;
  const picked = occurrence === 'all' ? matches : matches[occurrence] ? [matches[occurrence]] : [];
  if (picked.length === 0) return null;
  let next = slice;
  for (let i = picked.length - 1; i >= 0; i--) {
    next = next.slice(0, picked[i].start) + replacement + next.slice(picked[i].end);
  }
  return source.slice(0, range.from) + next + source.slice(range.to);
}

/** Replaces every match in plain text (raw view). Returns the new text and how many changed. */
export function replaceAllInText(
  text: string,
  query: string,
  opts: FindOptions,
  replacement: string
): { text: string; count: number } {
  const re = buildFindRegex(query, opts);
  if (!re) return { text, count: 0 };
  let count = 0;
  const next = text.replace(re, () => {
    count++;
    return replacement;
  });
  return { text: next, count };
}

export function formatMatchCount(current: number, total: number, query: string): string {
  if (!query) return '';
  if (total === 0) return 'No results';
  return `${current + 1} of ${total}`;
}

// ── DOM controller ──────────────────────────────────────────────────────────

export interface RawCodeViewTarget {
  getText(): string;
  selectRange(from: number, to: number): void;
}

export interface FindHost {
  /** The document area that is searched. */
  docEl: HTMLElement;
  /** Raw Markdown textarea when the raw view is on. */
  rawTextarea(): HTMLTextAreaElement | null;
  /** CodeMirror-backed raw Markdown editor when active. */
  rawCodeView?: () => RawCodeViewTarget | null;
  /** The open workbook. It searches all sheets itself, because the page only holds part of one. */
  workbook?: () => WorkbookView | null;
  /** True when the open file's Markdown source can be rewritten. */
  canReplace(): boolean;
  /** Finishes any open block editor and returns the current Markdown source. */
  prepareReplace(): string;
  /** Applies new Markdown source (one undo step) and re-renders. */
  applySource(next: string): void;
  /** Prefix of the highlight names. A second find bar needs its own, so the two do not erase each other. */
  highlight?: string;
  /** Find only: no replace controls. */
  readOnly?: boolean;
}

export interface FindController {
  el: HTMLElement;
  open(withReplace: boolean): void;
  close(): void;
  isOpen(): boolean;
}

interface DomMatch {
  range: Range;
  blockEl: HTMLElement | null;
  indexInBlock: number;
}

const SKIP_TEXT =
  'button, svg, script, style, textarea, input, select, [aria-hidden="true"], .sb-block-gutter, .sb-floating-bar, .sb-actionbar, .spec-alert-label, .sb-sheet-row-num, .sb-sheet-row-num-head, .sb-sheet-toolbar, .sb-sheet-bar';
/** In a shadow root, such as the pages of a Word file. Text boxes are inside an SVG there. */
const SKIP_SHADOW_TEXT = 'script, style, [aria-hidden="true"]';
const BLOCK_SEL = '.sb-block[data-start-line][data-end-line]';
const TEXT_BOX = 'td, th, li, p, h1, h2, h3, h4, h5, h6, pre, dt, dd';

type HighlightRegistry = Map<string, unknown>;
type HighlightCtor = new (...ranges: Range[]) => unknown;

function highlightApi(): { registry: HighlightRegistry; Ctor: HighlightCtor } | null {
  const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS;
  const Ctor = (globalThis as { Highlight?: HighlightCtor }).Highlight;
  return css?.highlights && Ctor ? { registry: css.highlights, Ctor } : null;
}

/** The text nodes in reading order. A tree walker does not enter shadow roots, so each one gets its own. */
function* textNodes(root: Node): Generator<Text> {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) yield n as Text;
    else if ((n as Element).shadowRoot) yield* textNodes((n as Element).shadowRoot!);
  }
}

function collectDomMatches(root: HTMLElement, query: string, opts: FindOptions): DomMatch[] {
  const re = buildFindRegex(query, opts);
  if (!re) return [];
  const doc = root.ownerDocument;
  const visible = new Map<Element, boolean>();
  const isVisible = (el: Element): boolean => {
    let v = visible.get(el);
    if (v === undefined) {
      const skip = el.getRootNode() === root.getRootNode() ? SKIP_TEXT : SKIP_SHADOW_TEXT;
      v = !el.closest(skip) && (el as HTMLElement).checkVisibility?.() !== false;
      visible.set(el, v);
    }
    return v;
  };
  // Runs of text nodes that share a block, searched as one string so matches can cross formatting.
  const runs: { box: Element | null; blockEl: HTMLElement | null; nodes: Text[] }[] = [];
  for (const n of textNodes(root)) {
    const parent = n.parentElement;
    if (!parent || !n.data || !isVisible(parent)) continue;
    const blockEl = parent.closest(BLOCK_SEL) as HTMLElement | null;
    // Table cells, list items and paragraphs are separate runs, so a match never joins two cells.
    const box = parent.closest(TEXT_BOX) ?? blockEl;
    const last = runs[runs.length - 1];
    if (last && last.box === box) last.nodes.push(n);
    else runs.push({ box, blockEl, nodes: [n] });
  }
  const perBlock = new Map<HTMLElement, number>();
  const out: DomMatch[] = [];
  for (const run of runs) {
    const starts: number[] = [];
    let text = '';
    for (const node of run.nodes) {
      starts.push(text.length);
      text += node.data;
    }
    const locate = (offset: number, isEnd: boolean): [Text, number] => {
      // Last node starting at/before offset (for an end offset, strictly before, so it stays in the match's node).
      let i = starts.length - 1;
      while (i > 0 && (isEnd ? starts[i] >= offset : starts[i] > offset)) i--;
      return [run.nodes[i], offset - starts[i]];
    };
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      const range = doc.createRange();
      range.setStart(...locate(start, false));
      range.setEnd(...locate(end, true));
      const idx = run.blockEl ? perBlock.get(run.blockEl) ?? 0 : 0;
      if (run.blockEl) perBlock.set(run.blockEl, idx + 1);
      out.push({ range, blockEl: run.blockEl, indexInBlock: idx });
    }
  }
  return out;
}

function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return (el.ownerDocument.scrollingElement as HTMLElement) ?? el.ownerDocument.documentElement;
}

export function createFindBar(doc: Document, host: FindHost): FindController {
  const hlAll = host.highlight ?? 'sb-find';
  const hlCurrent = `${hlAll}-current`;
  const el = doc.createElement('div');
  el.className = 'sb-find-bar';
  el.setAttribute('role', 'search');
  el.setAttribute('aria-label', host.readOnly ? 'Find in preview' : 'Find and replace in this file');
  el.hidden = true;
  el.innerHTML = `
    <button class="sb-btn sb-btn-compact sb-find-toggle-replace" type="button" aria-expanded="false" aria-label="Show replace" title="Show replace (Ctrl+H)">${iconSvg('chevron-right', 14)}</button>
    <div class="sb-find-rows">
      <div class="sb-find-row">
        <input class="sb-find-input" type="text" placeholder="Find" aria-label="Find" spellcheck="false" />
        <button class="sb-btn sb-btn-compact sb-find-opt" data-find-opt="case" type="button" aria-pressed="false" aria-label="Match case" title="Match case">Aa</button>
        <button class="sb-btn sb-btn-compact sb-find-opt" data-find-opt="word" type="button" aria-pressed="false" aria-label="Match whole word" title="Match whole word"><u>ab</u></button>
        <span class="sb-find-count" role="status" aria-live="polite"></span>
        <button class="sb-btn sb-btn-compact" data-find-act="prev" type="button" aria-label="Previous match" title="Previous match (Shift+Enter)">${iconSvg('arrow-up', 14)}</button>
        <button class="sb-btn sb-btn-compact" data-find-act="next" type="button" aria-label="Next match" title="Next match (Enter)">${iconSvg('arrow-down', 14)}</button>
        <button class="sb-btn sb-btn-compact" data-find-act="close" type="button" aria-label="Close find" title="Close (Esc)">${iconSvg('close', 14)}</button>
      </div>
      <div class="sb-find-row sb-find-replace-row" hidden>
        <input class="sb-find-replace-input" type="text" placeholder="Replace" aria-label="Replace" spellcheck="false" />
        <button class="sb-btn sb-btn-compact" data-find-act="replace" type="button" title="Replace this match (Enter)">Replace</button>
        <button class="sb-btn sb-btn-compact" data-find-act="replace-all" type="button" title="Replace all matches (Ctrl+Alt+Enter)">All</button>
      </div>
      <div class="sb-find-note" role="status" aria-live="polite" hidden></div>
    </div>
  `;
  const findInput = el.querySelector('.sb-find-input') as HTMLInputElement;
  const replaceInput = el.querySelector('.sb-find-replace-input') as HTMLInputElement;
  const replaceRow = el.querySelector('.sb-find-replace-row') as HTMLElement;
  const toggleReplaceBtn = el.querySelector('.sb-find-toggle-replace') as HTMLButtonElement;
  const countEl = el.querySelector('.sb-find-count') as HTMLElement;
  const noteEl = el.querySelector('.sb-find-note') as HTMLElement;
  const replaceBtns = el.querySelectorAll<HTMLButtonElement>('[data-find-act="replace"], [data-find-act="replace-all"]');

  if (host.readOnly) toggleReplaceBtn.remove();

  const opts: FindOptions = { caseSensitive: false, wholeWord: false };
  let domMatches: DomMatch[] = [];
  let rawMatches: TextMatch[] = [];
  /** Matches in an open workbook; null for every other file. */
  let workbookMatches: { count: number; start: number } | null = null;
  let current = 0;
  let observer: MutationObserver | null = null;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  const activeRawText = (): { text: string; select(from: number, to: number): void } | null => {
    const cm = host.rawCodeView?.();
    if (cm) {
      return { text: cm.getText(), select: (from, to) => cm.selectRange(from, to) };
    }
    const raw = host.rawTextarea();
    if (!raw) return null;
    return {
      text: raw.value,
      select(from, to) {
        raw.setSelectionRange(from, to);
        const lineIdx = raw.value.slice(0, from).split('\n').length - 1;
        const lineHeight = parseFloat(getComputedStyle(raw).lineHeight) || 20;
        const scroller = scrollParent(raw);
        const y = raw.getBoundingClientRect().top + lineIdx * lineHeight;
        const viewTop = scroller === doc.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
        scroller.scrollBy({ top: y - viewTop - scroller.clientHeight / 2 });
      },
    };
  };

  const total = () => workbookMatches?.count ?? (activeRawText() ? rawMatches.length : domMatches.length);

  function setNote(text: string) {
    noteEl.textContent = text;
    noteEl.hidden = !text;
  }

  function paint() {
    const api = highlightApi();
    if (!api) return;
    if (domMatches.length === 0) {
      api.registry.delete(hlAll);
      api.registry.delete(hlCurrent);
      return;
    }
    api.registry.set(hlAll, new api.Ctor(...domMatches.map((m) => m.range)));
    // A workbook marks the current cell itself.
    if (workbookMatches) api.registry.delete(hlCurrent);
    else api.registry.set(hlCurrent, new api.Ctor(domMatches[current].range));
  }

  function updateUi() {
    const n = total();
    countEl.textContent = formatMatchCount(current, n, findInput.value);
    countEl.classList.toggle('is-empty', Boolean(findInput.value) && n === 0);
    const replaceable = host.canReplace();
    replaceBtns.forEach((b) => {
      b.disabled = !replaceable || n === 0;
    });
    replaceInput.disabled = !replaceable;
    replaceInput.placeholder = replaceable ? 'Replace' : 'Replace works in Markdown files';
  }

  function refresh() {
    const query = findInput.value;
    const raw = activeRawText();
    workbookMatches = (!raw && host.workbook?.()?.find(buildFindRegex(query, opts))) || null;
    if (raw) {
      domMatches = [];
      rawMatches = findTextMatches(raw.text, query, opts);
    } else {
      rawMatches = [];
      domMatches = collectDomMatches(host.docEl, query, opts);
    }
    current = Math.min(current, Math.max(0, total() - 1));
    paint();
    updateUi();
  }

  function reveal() {
    if (workbookMatches) {
      host.workbook?.()?.revealMatch(current);
      return;
    }
    const raw = activeRawText();
    if (raw) {
      const m = rawMatches[current];
      if (!m) return;
      raw.select(m.start, m.end);
      return;
    }
    const m = domMatches[current];
    if (!m) return;
    const target = m.range.startContainer.parentElement;
    target?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  function step(delta: number) {
    refresh();
    const n = total();
    if (n === 0) return;
    current = (current + delta + n) % n;
    paint();
    updateUi();
    reveal();
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (!el.hidden) refresh();
    }, 120);
  }

  function replaceCurrent() {
    setNote('');
    if (!host.canReplace()) return;
    const query = findInput.value;
    const replacement = replaceInput.value;
    const raw = activeRawText();
    if (raw) {
      refresh();
      const m = rawMatches[current];
      if (!m) return;
      host.applySource(raw.text.slice(0, m.start) + replacement + raw.text.slice(m.end));
      refresh();
      reveal();
      return;
    }
    const source = host.prepareReplace();
    refresh();
    const m = domMatches[current];
    if (!m) return;
    const blockCount = m.blockEl ? domMatches.filter((d) => d.blockEl === m.blockEl).length : 0;
    const next = m.blockEl
      ? replaceInLineRange(
          source,
          Number(m.blockEl.dataset.startLine),
          Number(m.blockEl.dataset.endLine),
          query,
          opts,
          replacement,
          m.indexInBlock,
          blockCount
        )
      : null;
    if (next === null) {
      setNote("This match can't be replaced here (it sits inside formatting, a link or a diagram). Use the raw view to change it.");
      step(1);
      return;
    }
    host.applySource(next);
    refresh();
    reveal();
  }

  function replaceAll() {
    setNote('');
    if (!host.canReplace()) return;
    const query = findInput.value;
    const replacement = replaceInput.value;
    const raw = activeRawText();
    if (raw) {
      const res = replaceAllInText(raw.text, query, opts, replacement);
      if (res.count > 0) host.applySource(res.text);
      refresh();
      setNote(`Replaced ${res.count}.`);
      return;
    }
    let source = host.prepareReplace();
    refresh();
    const byBlock = new Map<HTMLElement, number>();
    let skipped = 0;
    for (const m of domMatches) {
      if (m.blockEl) byBlock.set(m.blockEl, (byBlock.get(m.blockEl) ?? 0) + 1);
      else skipped++;
    }
    // Bottom-up, so earlier line numbers stay valid while later blocks change.
    const blocks = [...byBlock.entries()].sort(
      (a, b) => Number(b[0].dataset.startLine) - Number(a[0].dataset.startLine)
    );
    let replaced = 0;
    const seen = new Set<string>();
    for (const [blockEl, count] of blocks) {
      const key = `${blockEl.dataset.startLine}-${blockEl.dataset.endLine}`;
      if (seen.has(key)) {
        skipped += count;
        continue;
      }
      seen.add(key);
      const next = replaceInLineRange(
        source,
        Number(blockEl.dataset.startLine),
        Number(blockEl.dataset.endLine),
        query,
        opts,
        replacement,
        'all',
        count
      );
      if (next === null) skipped += count;
      else {
        source = next;
        replaced += count;
      }
    }
    if (replaced > 0) host.applySource(source);
    refresh();
    setNote(
      skipped > 0
        ? `Replaced ${replaced}. Skipped ${skipped} inside formatting, links or diagrams (use the raw view for those).`
        : `Replaced ${replaced}.`
    );
  }

  function setReplaceVisible(on: boolean) {
    replaceRow.hidden = !on;
    toggleReplaceBtn.setAttribute('aria-expanded', String(on));
    toggleReplaceBtn.setAttribute('aria-label', on ? 'Hide replace' : 'Show replace');
    toggleReplaceBtn.innerHTML = iconSvg(on ? 'chevron-down' : 'chevron-right', 14);
  }

  function open(replaceAsked: boolean) {
    const withReplace = replaceAsked && !host.readOnly;
    const selected = doc.getSelection()?.toString() ?? '';
    if (selected && !selected.includes('\n') && selected.length <= 200 && !el.contains(doc.activeElement)) {
      findInput.value = selected;
    }
    if (el.hidden) {
      el.hidden = false;
      observer = new MutationObserver(scheduleRefresh);
      observer.observe(host.docEl, { childList: true, subtree: true, characterData: true });
      host.docEl.addEventListener('input', scheduleRefresh);
    }
    if (withReplace) setReplaceVisible(true);
    setNote('');
    refresh();
    reveal();
    const focusEl = withReplace && findInput.value ? replaceInput : findInput;
    focusEl.focus();
    focusEl.select();
  }

  function close() {
    if (el.hidden) return;
    el.hidden = true;
    observer?.disconnect();
    observer = null;
    host.docEl.removeEventListener('input', scheduleRefresh);
    if (refreshTimer) clearTimeout(refreshTimer);
    domMatches = [];
    rawMatches = [];
    workbookMatches = null;
    paint();
    setNote('');
  }

  findInput.addEventListener('input', () => {
    current = 0;
    setNote('');
    refresh();
    if (workbookMatches) {
      current = workbookMatches.start;
      updateUi();
    }
    reveal();
  });
  toggleReplaceBtn.addEventListener('click', () => setReplaceVisible(Boolean(replaceRow.hidden)));
  el.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    const opt = btn.dataset.findOpt;
    if (opt) {
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(on));
      if (opt === 'case') opts.caseSensitive = on;
      else opts.wholeWord = on;
      refresh();
      return;
    }
    const act = btn.dataset.findAct;
    if (act === 'next') step(1);
    else if (act === 'prev') step(-1);
    else if (act === 'close') close();
    else if (act === 'replace') replaceCurrent();
    else if (act === 'replace-all') replaceAll();
  });
  el.addEventListener('keydown', (e) => {
    // Keys typed in the bar never reach the document shortcuts (Esc, Ctrl+Z on the doc, ...).
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.altKey) {
      e.preventDefault();
      replaceAll();
    } else if (e.key === 'Enter' && e.target === replaceInput) {
      e.preventDefault();
      replaceCurrent();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      findInput.focus();
      findInput.select();
    } else if ((e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h') || (e.metaKey && e.altKey && e.code === 'KeyF')) {
      e.preventDefault();
      open(true);
    }
  });

  return { el, open, close, isOpen: () => !el.hidden };
}
