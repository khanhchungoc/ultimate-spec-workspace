import DOMPurify from 'dompurify';
import { isGherkinBlock } from './gherkin.ts';
import { escapeHtml } from './escapeHtml.ts';

export const DEFAULT_WIREFRAME_THRESHOLD = 4;
export const WIREFRAME_MAX_ROWS = 300;
export const WIREFRAME_MAX_COLS = 300;
export const WIREFRAME_MAX_CELLS = 25_000;
/** Every pair of rules in a grid closes another box, so box work needs a cap (a 30x10 grid has 25,000). */
const MAX_BOXES = 600;
/** Upper bound when only the smallest box at each corner is kept. */
const MAX_MINIMAL_BOXES = 2000;

export type WireframeTheme = 'light' | 'dark';

export interface WireframeSignals {
  horizontal: number;
  vertical: number;
  boxDrawing: number;
  controls: number;
  columns: number;
  checks: number;
}

export interface WireframeDetection {
  isWireframe: boolean;
  score: number;
  maxScore: number;
  threshold: number;
  signals: WireframeSignals;
}

export interface WireframePalette {
  bg: string;
  backdropFill: string;
  surfaceFill: string;
  insetFill: string;
  stroke: string;
  text: string;
  mutedText: string;
  rectFill: string;
  rectStroke: string;
  sepStroke: string;
  chipFill: string;
  chipStroke: string;
  accent: string;
  danger: string;
  success: string;
  warning: string;
  trackFill: string;
  barPrimaryFill: string;
  barSecondaryFill: string;
  fontFamily: string;
}

export interface WireframeRenderOptions {
  theme?: WireframeTheme;
  palette?: Partial<WireframePalette>;
  filterIdPrefix?: string;
}

export interface WireframeStats {
  rows: number;
  cols: number;
  boxes: number;
  floatingBoxes: number;
  lines: number;
  sliders: number;
  progressBars: number;
  sparklines: number;
}

export interface WireframeRenderResult {
  svg: string;
  stats: WireframeStats;
}

const DEFAULT_MONO_FONT =
  "'OpenMono', 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const LIGHT_FALLBACK_PALETTE: WireframePalette = {
  bg: '#ffffff',
  backdropFill: '#f1f5f9',
  surfaceFill: '#ffffff',
  insetFill: '#f8fafc',
  stroke: '#475569',
  text: '#0f172a',
  mutedText: '#475569',
  rectFill: '#ffffff',
  rectStroke: '#59677b',
  sepStroke: 'rgba(15, 23, 42, 0.22)',
  chipFill: 'rgba(37, 99, 235, 0.14)',
  chipStroke: 'rgba(37, 99, 235, 0.55)',
  accent: '#2563eb',
  danger: '#dc2626',
  success: '#16a34a',
  warning: '#d97706',
  trackFill: 'rgba(15, 23, 42, 0.08)',
  barPrimaryFill: '#475569',
  barSecondaryFill: 'rgba(15, 23, 42, 0.08)',
  fontFamily: DEFAULT_MONO_FONT,
};

const DARK_FALLBACK_PALETTE: WireframePalette = {
  bg: '#141415',
  backdropFill: '#232325',
  surfaceFill: '#141415',
  insetFill: '#19191b',
  stroke: '#a1a1a6',
  text: '#ededed',
  mutedText: '#a1a1a6',
  rectFill: '#141415',
  rectStroke: '#94949c',
  sepStroke: 'rgba(237, 237, 237, 0.28)',
  chipFill: 'rgba(96, 165, 250, 0.18)',
  chipStroke: 'rgba(96, 165, 250, 0.6)',
  accent: '#3b82f6',
  danger: '#f87171',
  success: '#4ade80',
  warning: '#fbbf24',
  trackFill: 'rgba(237, 237, 237, 0.12)',
  barPrimaryFill: '#a1a1a6',
  barSecondaryFill: 'rgba(237, 237, 237, 0.12)',
  fontFamily: DEFAULT_MONO_FONT,
};

function buildLiveTokenPalette(theme: WireframeTheme): WireframePalette {
  const fb = theme === 'dark' ? DARK_FALLBACK_PALETTE : LIGHT_FALLBACK_PALETTE;
  return {
    bg: `var(--sb-bg, ${fb.bg})`,
    backdropFill: `var(--sb-raised, ${fb.backdropFill})`,
    surfaceFill: `var(--sb-bg, ${fb.surfaceFill})`,
    insetFill: `var(--sb-surface, ${fb.insetFill})`,
    stroke: `var(--sb-secondary, ${fb.stroke})`,
    text: `var(--sb-fg, ${fb.text})`,
    mutedText: `var(--sb-secondary, ${fb.mutedText})`,
    rectFill: `var(--sb-bg, ${fb.rectFill})`,
    rectStroke: `var(--sb-muted, ${fb.rectStroke})`,
    sepStroke: `var(--sb-quote-border, ${fb.sepStroke})`,
    chipFill: `var(--sb-toggle-bg, ${fb.chipFill})`,
    chipStroke: `var(--sb-toggle-border, ${fb.chipStroke})`,
    accent: `var(--sb-accent, ${fb.accent})`,
    danger: `var(--sb-danger, ${fb.danger})`,
    success: `var(--sb-success, ${fb.success})`,
    warning: `var(--sb-warning, ${fb.warning})`,
    trackFill: `var(--sb-badge-bg, ${fb.trackFill})`,
    barPrimaryFill: `var(--sb-secondary, ${fb.barPrimaryFill})`,
    barSecondaryFill: `var(--sb-badge-bg, ${fb.barSecondaryFill})`,
    fontFamily: `var(--sb-font-mono, ${DEFAULT_MONO_FONT})`,
  };
}

function isPortableCssValue(value: string): boolean {
  return value.length > 0 && !value.includes('var(') && !value.includes('color-mix(');
}

/** Resolves concrete, standalone-safe colors matching the active theme for Copy SVG. */
export function resolveWireframePalette(
  theme: WireframeTheme,
  computed?: Pick<CSSStyleDeclaration, 'getPropertyValue'> | null
): WireframePalette {
  const fb = theme === 'dark' ? DARK_FALLBACK_PALETTE : LIGHT_FALLBACK_PALETTE;
  if (!computed) return { ...fb };

  const pick = (token: string, fallback: string): string => {
    const raw = computed.getPropertyValue(token).trim();
    return isPortableCssValue(raw) ? raw : fallback;
  };

  const bg = pick('--sb-bg', fb.bg);
  const secondary = pick('--sb-secondary', fb.stroke);
  const badgeBg = pick('--sb-badge-bg', fb.trackFill);

  return {
    bg,
    backdropFill: pick('--sb-raised', fb.backdropFill),
    surfaceFill: bg,
    insetFill: pick('--sb-surface', fb.insetFill),
    stroke: secondary,
    text: pick('--sb-fg', fb.text),
    mutedText: secondary,
    rectFill: bg,
    rectStroke: pick('--sb-muted', fb.rectStroke),
    sepStroke: pick('--sb-quote-border', fb.sepStroke),
    chipFill: pick('--sb-toggle-bg', fb.chipFill),
    chipStroke: pick('--sb-toggle-border', fb.chipStroke),
    accent: pick('--sb-accent', fb.accent),
    danger: pick('--sb-danger', fb.danger),
    success: pick('--sb-success', fb.success),
    warning: pick('--sb-warning', fb.warning),
    trackFill: badgeBg,
    barPrimaryFill: secondary,
    barSecondaryFill: badgeBg,
    fontFamily: pick('--sb-font-mono', fb.fontFamily),
  };
}

// =========================================================================
// Detection & Screen Splitting
// =========================================================================

const DETECTION_PATTERNS = {
  horizontal: /^[ \t]*[+┌┬┐├┼┤└┴┘╔╦╗╠╬╣╚╩╝╭╮╰╯][-=─━═+┬┴┼╦╩╬]{3,}/m,
  vertical: /^\s*[|│┃║].*[|│┃║]\s*$/m,
  boxDrawing: /[┌┐└┘├┤┬┴┼─│╔╗╚╝═║╭╮╰╯]/,
  controls: /\[[^\]\n]{1,65}\]/g,
  columns: /^.*\|.*\|.*$/m,
  checks: /\[[ xX\-]\]|\([ oO*●◉]\)/g,
};

/** Only untagged fences and `text` fences are eligible for wireframe auto-detection. */
export function isWireframeFenceLang(lang: string | null | undefined): boolean {
  const normalized = (lang ?? '').trim().toLowerCase();
  return normalized === '' || normalized === 'text';
}

export function isWithinWireframeLimits(text: string): boolean {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > WIREFRAME_MAX_ROWS) return false;
  let maxCols = 0;
  for (const line of lines) {
    const len = Array.from(line).length;
    if (len > WIREFRAME_MAX_COLS) return false;
    if (len > maxCols) maxCols = len;
  }
  return lines.length * maxCols <= WIREFRAME_MAX_CELLS;
}

export function detectWireframe(
  text: string,
  threshold: number = DEFAULT_WIREFRAME_THRESHOLD
): WireframeDetection {
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  const signals: WireframeSignals = {
    horizontal: DETECTION_PATTERNS.horizontal.test(text) ? 3 : 0,
    vertical: DETECTION_PATTERNS.vertical.test(text) ? 2 : 0,
    boxDrawing: DETECTION_PATTERNS.boxDrawing.test(text) ? 3 : 0,
    controls: (text.match(DETECTION_PATTERNS.controls) || []).length >= 1 ? 1 : 0,
    columns: DETECTION_PATTERNS.columns.test(text) ? 1 : 0,
    checks: (text.match(DETECTION_PATTERNS.checks) || []).length >= 1 ? 1 : 0,
  };
  const score =
    signals.horizontal +
    signals.vertical +
    signals.boxDrawing +
    signals.controls +
    signals.columns +
    signals.checks;

  return {
    isWireframe: lines.length >= 3 && score >= threshold,
    score,
    maxScore: 11,
    threshold,
    signals,
  };
}

/** Rows that begin and end on a curve stroke (`,-'` `;` `/` `\`), as in hand-drawn round shapes. */
const ART_ROW_RE = /^[\s]*[,.'`;/\\][^\n]*[,.'`;/\\]\s*$/;
const MAX_ART_ROW_SHARE = 0.25;

/** Free-form text art (dials, faces, maps) has no boxes to draw, so a wireframe preview would only scramble it. */
function isMostlyFreeFormArt(text: string): boolean {
  const rows = text.split('\n').filter((l) => l.trim());
  return rows.length > 0 && rows.filter((l) => ART_ROW_RE.test(l)).length / rows.length > MAX_ART_ROW_SHARE;
}

const GRID_RULE_RE = /^[+┌┬┐├┼┤└┴┘╔╦╗╠╬╣╚╩╝╭╮╰╯][-=─━═+┌┬┐├┼┤└┴┘╔╦╗╠╬╣╚╩╝╭╮╰╯]*$/;
const GRID_JOINT_RE = /[+┌┬┐├┼┤└┴┘╔╦╗╠╬╣╚╩╝╭╮╰╯]/;

/** A table-like grid (every rule and row shares the same columns) too large to be a screen sketch. */
function isPlainLargeGrid(text: string): boolean {
  const rows = text.split('\n').map((l) => Array.from(l.trim())).filter((l) => l.length > 0);
  let joints: number[] | null = null;
  let rules = 0;
  for (const row of rows) {
    if (!GRID_RULE_RE.test(row.join(''))) continue;
    const at = row.flatMap((ch, c) => (GRID_JOINT_RE.test(ch) ? [c] : []));
    joints ??= at;
    if (at.join() !== joints.join()) return false;
    rules++;
  }
  if (!joints || (rules * (rules - 1) * joints.length * (joints.length - 1)) / 4 <= MAX_BOXES) return false;
  const columns = joints;
  return rows.every((row) => GRID_RULE_RE.test(row.join('')) || columns.every((c) => /[|│┃║]/.test(row[c] ?? '')));
}

/** Single-source guard deciding whether a Markdown fenced code block renders as a wireframe preview. */
export function isWireframeCodeBlock(code: string, lang: string | null | undefined): boolean {
  if (!isWireframeFenceLang(lang)) return false;
  if (!code || !code.trim()) return false;
  if (isGherkinBlock(code, lang)) return false;
  if (!isWithinWireframeLimits(code)) return false;
  if (isMostlyFreeFormArt(code)) return false;
  if (isPlainLargeGrid(code)) return false;
  return detectWireframe(code).isWireframe;
}

// =========================================================================
// Deterministic Wiggly Sketch Path Helpers
// =========================================================================

const fmt = (n: number): string => String(+n.toFixed(1));

function hashSeed(a: number, b: number, c: number, d: number): number {
  let h = 2166136261 >>> 0;
  h = Math.imul(h ^ (Math.round(a * 10) | 0), 16777619);
  h = Math.imul(h ^ (Math.round(b * 10) | 0), 16777619);
  h = Math.imul(h ^ (Math.round(c * 10) | 0), 16777619);
  h = Math.imul(h ^ (Math.round(d * 10) | 0), 16777619);
  return h >>> 0;
}

function makeRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function appendSketchSegment(
  parts: string[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  amplitude: number,
  rand: () => number
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4 || amplitude <= 0) {
    parts.push(`L${fmt(x2)} ${fmt(y2)}`);
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  const segments = Math.max(1, Math.min(24, Math.round(len / 24)));
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const tm = (t0 + t1) / 2;
    const midOff = rand() * amplitude * 1.15;
    const endOff = i === segments - 1 ? 0 : rand() * amplitude * 0.55;
    const cpx = x1 + dx * tm + nx * midOff;
    const cpy = y1 + dy * tm + ny * midOff;
    const px = x1 + dx * t1 + nx * endOff;
    const py = y1 + dy * t1 + ny * endOff;
    parts.push(`Q${fmt(cpx)} ${fmt(cpy)} ${fmt(px)} ${fmt(py)}`);
  }
}

const MAX_MARKER_DRIFT = 3;
/** A row's closing edge may be this far off: it is fitted to the width of the row above. */
const MAX_CLOSING_DRIFT = 6;
/** Runs of these stretch or shrink like blank space (image placeholders, progress fills). */
const FILL_CHARS = new Set(['▒', '░', '▓', '█']);

/** `┌─ Title ──┐`: a border row that carries a label. Group 3 is the label with the spaces around it. */
const WIDE_EMOJI_RE = /\p{Emoji_Presentation}/u;

/**
 * Authors line text up as if a colour emoji fills two columns, but it is one character. Per block of lines, give
 * an emoji row a blank cell after each emoji when that makes the row as wide as the block's other rows.
 */
function widenEmojiRows(lines: string[]): void {
  const width = (l: string): number => Array.from(l.trimEnd()).length;
  let start = 0;
  for (let end = 0; end <= lines.length; end++) {
    if (end < lines.length && lines[end].trim()) continue;
    const rows = lines.slice(start, end).map((l, k) => ({ k: start + k, wide: WIDE_EMOJI_RE.test(l) }));
    const freq = new Map<number, number>();
    for (const { k, wide } of rows) if (!wide) freq.set(width(lines[k]), (freq.get(width(lines[k])) ?? 0) + 1);
    const target = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (target !== undefined) {
      for (const { k, wide } of rows) {
        if (!wide) continue;
        const spread = Array.from(lines[k]).flatMap((ch) => (WIDE_EMOJI_RE.test(ch) ? [ch, ' '] : [ch])).join('');
        if (Math.abs(width(spread) - target) <= Math.abs(width(lines[k]) - target)) lines[k] = spread;
      }
    }
    start = end + 1;
  }
}

const TITLED_BORDER_RE = /([┌└├╔╚╠╭╰+])([─━═-]+)( \S(?:[^\n]*?\S)? )([─━═-]+)([┐┘┤╗╝╣╮╯+])/g;

/** Column spans (c1..c2, spaces included) of the labels in titled borders on one row. */
function findTitledBorders(cells: string[]): Array<{ c1: number; c2: number }> {
  const line = cells.join('');
  const map = line.length !== cells.length ? buildUtf16ToColMap(cells) : null;
  const col = (i: number): number => (map ? map[i] : i);
  return [...line.matchAll(TITLED_BORDER_RE)].map((m) => {
    const start = (m.index ?? 0) + m[1].length + m[2].length;
    return { c1: col(start), c2: col(start + m[3].length) - 1 };
  });
}

/** Cells that are text, not structure: inside `[...]` and inside a border label. */
function protectedCols(cells: string[]): boolean[] {
  const out = Array<boolean>(cells.length).fill(false);
  let depth = 0;
  cells.forEach((ch, c) => {
    if (ch === '[') depth++;
    if (depth > 0) out[c] = true;
    if (ch === ']' && depth > 0) depth--;
  });
  for (const { c1, c2 } of findTitledBorders(cells)) for (let c = c1; c <= c2; c++) out[c] = true;
  return out;
}

/** Columns and characters of the box edges in one row (`|` `│` corners and junctions). */
function rowMarkers(cells: string[]): Array<{ c: number; ch: string }> {
  const skip = protectedCols(cells);
  let last = cells.length - 1;
  while (last >= 0 && cells[last] === ' ') last--;
  const first = cells.findIndex((ch) => ch !== ' ');
  const out: Array<{ c: number; ch: string }> = [];
  cells.forEach((ch, c) => {
    if (skip[c] || !(V_SET.has(ch) || J_SET.has(ch))) return;
    // A lone `+` inside text ("Total + tax") is not a border.
    if (ch === '+' && c !== first && c !== last && !H_SET.has(cells[c - 1]) && !H_SET.has(cells[c + 1])) return;
    out.push({ c, ch });
  });
  return out;
}

/** Moves the blank space (or `-` run on a border row) just left of column `c` so the cell at `c` lands `d` columns over. */
function shiftEdge(cells: string[], c: number, d: number, lo: number): boolean {
  const filler = H_SET.has(cells[c - 1]) || FILL_CHARS.has(cells[c - 1]) ? cells[c - 1] : ' ';
  if (d > 0) {
    cells.splice(c, 0, ...Array<string>(d).fill(filler));
    return true;
  }
  const need = -d;
  const skip = protectedCols(cells);
  let i = c - 1;
  while (i >= lo) {
    if (cells[i] !== filler || skip[i]) {
      i--;
      continue;
    }
    let j = i;
    while (j - 1 >= lo && cells[j - 1] === filler && !skip[j - 1]) j--;
    if (i - j + 1 >= need) {
      cells.splice(i - need + 1, need);
      return true;
    }
    i = j - 1;
  }
  return false;
}

/**
 * Hand-typed wireframes are often ragged: a row's `|` sits a space or three off the edge of the row above (emoji and
 * missing spaces cause this). Top to bottom, pair the edges that continue upward (`|`, `┘`, `┴` ...) with the edges
 * that leave the row above downward, nearest first and in order, and move each paired edge onto its partner by
 * trimming or adding blank space left of it. Edges that only start downward (`┌`, `┬`) stay put as the reference.
 * Mutates `lines`.
 */
function alignBorders(lines: string[]): void {
  const cells = lines.map((l) => Array.from(l));
  for (let r = 1; r < cells.length; r++) {
    const row = cells[r];
    const marks = rowMarkers(row);
    const ups = marks.filter((m) => UP_SET.has(m.ch));
    const refs = rowMarkers(cells[r - 1])
      .filter((m) => DOWN_SET.has(m.ch))
      .map((m) => m.c);
    if (ups.length === 0 || refs.length === 0) continue;

    // best[i][j]: best score using the first i edges and first j partners; more pairs, then closer pairs, score higher.
    const gain = (i: number, j: number): number => {
      const d = Math.abs(ups[i].c - refs[j]);
      // Every pair counts for more than any closeness, so pairing all edges beats one exact pair.
      return d <= MAX_MARKER_DRIFT ? 2 * MAX_MARKER_DRIFT + 2 - d : -Infinity;
    };
    const best = Array.from({ length: ups.length + 1 }, () => Array<number>(refs.length + 1).fill(0));
    for (let i = 1; i <= ups.length; i++) {
      for (let j = 1; j <= refs.length; j++) {
        best[i][j] = Math.max(best[i - 1][j], best[i][j - 1], best[i - 1][j - 1] + gain(i - 1, j - 1));
      }
    }
    const target = new Map<number, number>();
    for (let i = ups.length, j = refs.length; i > 0 && j > 0; ) {
      if (best[i][j] === best[i - 1][j]) i--;
      else if (best[i][j] === best[i][j - 1]) j--;
      else {
        target.set(ups[i - 1].c, refs[j - 1]);
        i--;
        j--;
      }
    }

    // The closing edge of a row (its last character) is fitted to the row above, even when it is far off.
    const lastUp = ups[ups.length - 1];
    const lastCol = (cs: string[]): number => cs.map((ch) => ch !== ' ').lastIndexOf(true);
    if (lastUp && lastUp.c === lastCol(row) && !target.has(lastUp.c)) {
      const above = cells[r - 1];
      const edge = lastCol(above);
      if (refs.includes(edge) && Math.abs(edge - lastUp.c) <= MAX_CLOSING_DRIFT && !ups.some((u) => target.get(u.c) === edge)) {
        target.set(lastUp.c, edge);
      }
    }

    let delta = 0;
    let lo = 0;
    for (const m of marks) {
      const want = target.get(m.c);
      const at = m.c + delta;
      if (want !== undefined && want !== at && shiftEdge(row, at, want - at, lo)) delta += want - at;
      lo = m.c + delta + 1;
    }
  }
  lines.forEach((_, r) => (lines[r] = cells[r].join('')));
}

function sketchLinePath(x1: number, y1: number, x2: number, y2: number, amplitude: number): string {
  const rand = makeRand(hashSeed(x1, y1, x2, y2));
  const parts = [`M${fmt(x1)} ${fmt(y1)}`];
  appendSketchSegment(parts, x1, y1, x2, y2, amplitude, rand);
  return parts.join(' ');
}

function sketchPolylinePath(pts: Array<{ x: number; y: number }>, amplitude: number): string {
  const rand = makeRand(hashSeed(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y));
  const parts = [`M${fmt(pts[0].x)} ${fmt(pts[0].y)}`];
  for (let i = 1; i < pts.length; i++) appendSketchSegment(parts, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, amplitude, rand);
  return parts.join(' ');
}

function sketchRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  amplitude: number
): string {
  const r = Math.max(0, Math.min(rx, w / 3, h / 3));
  const rand = makeRand(hashSeed(x, y, w, h));
  const parts = [`M${fmt(x + r)} ${fmt(y)}`];
  appendSketchSegment(parts, x + r, y, x + w - r, y, amplitude, rand);
  if (r > 0) parts.push(`Q${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + r)}`);
  appendSketchSegment(parts, x + w, y + r, x + w, y + h - r, amplitude, rand);
  if (r > 0) parts.push(`Q${fmt(x + w)} ${fmt(y + h)} ${fmt(x + w - r)} ${fmt(y + h)}`);
  appendSketchSegment(parts, x + w - r, y + h, x + r, y + h, amplitude, rand);
  if (r > 0) parts.push(`Q${fmt(x)} ${fmt(y + h)} ${fmt(x)} ${fmt(y + h - r)}`);
  appendSketchSegment(parts, x, y + h - r, x, y + r, amplitude, rand);
  if (r > 0) parts.push(`Q${fmt(x)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}`);
  parts.push('Z');
  return parts.join(' ');
}

function sketchCirclePath(cxPos: number, cyPos: number, r: number, amplitude: number): string {
  const steps = 10;
  const rand = makeRand(hashSeed(cxPos, cyPos, r, amplitude * 100));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const rr = r + rand() * amplitude;
    pts.push({ x: cxPos + Math.cos(angle) * rr, y: cyPos + Math.sin(angle) * rr });
  }
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const start = mid(pts[steps - 1], pts[0]);
  const parts = [`M${fmt(start.x)} ${fmt(start.y)}`];
  for (let i = 0; i < steps; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % steps];
    const m = mid(curr, next);
    parts.push(`Q${fmt(curr.x)} ${fmt(curr.y)} ${fmt(m.x)} ${fmt(m.y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

// =========================================================================
// SVG Sanitization & Grid-to-SVG Geometry Engine
// =========================================================================

function sanitizeSvg(rawSvg: string): string {
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    return DOMPurify.sanitize(rawSvg, { USE_PROFILES: { svg: true, svgFilters: true } });
  }
  return rawSvg;
}

const SPARK_MAP: Record<string, number> = {
  '▁': 1,
  '▂': 2,
  '▃': 3,
  '▄': 4,
  '▅': 5,
  '▆': 6,
  '▇': 7,
  '█': 8,
};

const H_SET = new Set(['-', '=', '─', '━', '═']);
/** Inline glyph tokens: a lone ` *` after a label; a standalone `v` `^` `<` `>` (chevron, group 1); `x`/`X` is a close cross, but only inside a button; group 2 = a trailing `(v)` dropdown mark; group 3 = an `(eye)`, `(cal)`, `(search)`, `(Q)`, `(bell)` or `(star)` field icon (the last two only inside a bracket). Arrows are handled earlier, in the grid pre-pass. */
const ICON_GLYPH_RE = /^[+\-−?!<>*]$/;
// Any tight one-character special bracket `[#]` `[=]` `[~]` is a minor button: it only sets the row height.
// Side length in px of an icon-only button; padded `[ ? ]` buttons stay full size.
const MINOR_SIDE = 16;
// Every one-character bracket (`[ ]` `[x]` `[*]`) gets the same small square, so a column of them lines up.
const SINGLE_CHAR_BRACKET_RE = /^[^[\](){}|]$/;
const MINOR_BRACKET_RE = /^[^\w\s[\](){}|_]$/;
const GLYPH_TOKEN_RE = /(?<=\S )\*(?=\s|$|:)|(?<=^|\s)([v^<>xX])(?=\s|$)|(?<=^|\s)\((v)\)$|(?<=^|\s)\((eye|cal|search|bell|star|Q)\)(?=\s|$)/g;
/** Pictograms and symbol glyphs (🔒 🗑 ⚠ ⚙ ⌂ ✓ ‹ ▸ ...), each drawn on its own grid cell: emoji as emoji, other symbols in the accent colour. */
const ICON_SPLIT_RE = /((?![©®™‼⁉])\p{Extended_Pictographic}|[⌂▤◎✓✔✕✗✘⤓⤒◈‹›▸▾▴◂])/u;
/** `{name}` or `{{name}}` placeholder (captured so `split` keeps it). */
const PLACEHOLDER_RE = /(\{\{[^{}\n]*\}\}|\{[^{}\n]*\})/;
/**
 * Button colour by wording, checked in this order. A keyword counts only as the first whole word of the label
 * (after an optional `+` or `x` icon), so "Del" matches but "Delivery date" does not. No match is neutral grey.
 */
type ButtonTone = 'negative' | 'warning' | 'positive' | 'neutral';
const BUTTON_TONES: Array<[Exclude<ButtonTone, 'neutral'>, RegExp]> = [
  ['negative', /^(?:delete|del|remove|reject|abort|withdraw|decline|discard|deny|revoke|terminate|disable)\b/i],
  ['warning', /^(?:warning|caution|retry|override|suspend|undo)\b/i],
  ['positive', /^(?:save|submit|confirm|create|add|new|approve|accept|launch|pay|continue|publish|send|apply|sign in|log in|login|make available|ok|done|finish|jump|start|enable)\b/i],
];
/** Explicit field marks: `___` fill, trailing `...`, trailing `v`, or a trailing icon mark such as `(v)`, `(cal)`, `(eye)`, `(Q)`. */
const FIELD_MARK_RE = /_{2,}|\.{2,}\s*$|…\s*$|\sv\s*$|\((?:v|cal|eye|date|time|q|search|bell|star)\)\s*$/i;
/** Left-aligned text padded with 3+ trailing spaces reads as a fixed-width box. */
const PADDED_FIELD_RE = /^ ?\S.*\s{3,}$/;
/** A row label such as "Buttons:" announces buttons, so the `Label: [ ... ]` field rule does not apply. */
const BUTTON_ROW_LABEL_RE = /\b(?:buttons?|actions?)\s*:\s*$/i;
function buttonLabel(inner: string): string {
  return inner.trim().replace(/^(?:[+>x×]\s+)+/i, '');
}
function hasButtonKeyword(inner: string): boolean {
  const label = buttonLabel(inner);
  return label === '!' || label === '?' || BUTTON_TONES.some(([, re]) => re.test(label));
}
/**
 * Decides whether a bracket is an input or dropdown rather than a button. Checked in order: explicit field marks,
 * then a button keyword (which wins over padding), then padding, then a `Label:` right before the bracket.
 */
function isFieldBracket(inner: string, textBefore: string): boolean {
  if (FIELD_MARK_RE.test(inner)) return true;
  if (inner.trim().length <= 1) return false; // `[x]`, `[ ]`, `[-]`: a checkbox or icon chip, never a text box
  if (hasButtonKeyword(inner)) return false;
  if (PADDED_FIELD_RE.test(inner)) return true;
  const before = textBefore.trimEnd();
  return before.endsWith(':') && !BUTTON_ROW_LABEL_RE.test(before);
}
function buttonTone(inner: string): ButtonTone {
  const label = buttonLabel(inner);
  if (label === '!' || label === '?') return 'warning';
  if (label.split(/\s+/).length > 4) return 'neutral'; // long text is a sentence or a field, not a verb label
  return BUTTON_TONES.find(([, re]) => re.test(label))?.[0] ?? 'neutral';
}
/** Rows holding a padded `( text )` or `{ text }` button, or a `~Disabled~` control, get the taller control height. */
const BUTTONISH_RE = /\(\s+[^()\s](?:[^()]*[^()\s])?\s+\)|\{\s+[^{}\s](?:[^{}]*[^{}\s])?\s+\}|(?:^|\s)~[^~\s]+~/;
const PILL_MAX_CHARS = 20;
/** Field icon words keep their own meaning; `(1,234.50)`, `($500)` and `(5%)` are usually negative amounts. */
const NOT_PILL_RE = /^(?:v|eye|cal|date|time|search|bell|star|q|(?!\d+$)[\p{Sc}\d.,%\s]+)$/iu;
/** Matches a short, tight `(Active)` or `(3)` at the start of `text`. The caller checks the space around it. */
function matchPill(text: string): string | null {
  const m = text.match(/^\(([^()\s](?:[^()]*[^()\s])?)\)/);
  return m && cpLen(m[1]) <= PILL_MAX_CHARS && !NOT_PILL_RE.test(m[1]) ? m[0] : null;
}
const V_SET = new Set(['|', '│', '┃', '║']);
const J_SET = new Set([
  '+',
  '┌',
  '┐',
  '└',
  '┘',
  '├',
  '┤',
  '┬',
  '┴',
  '┼',
  '╔',
  '╗',
  '╚',
  '╝',
  '╠',
  '╣',
  '╦',
  '╩',
  '╬',
  '╭',
  '╮',
  '╰',
  '╯',
]);

const LEFT_SET = new Set(['-', '=', '─', '━', '═', '+', '┐', '┘', '┤', '┬', '┴', '┼', '╗', '╝', '╣', '╦', '╩', '╬', '╮', '╯']);
const RIGHT_SET = new Set(['-', '=', '─', '━', '═', '+', '┌', '└', '├', '┬', '┴', '┼', '╔', '╚', '╠', '╦', '╩', '╬', '╭', '╰']);
const UP_SET = new Set(['|', '│', '┃', '║', '+', '└', '┘', '├', '┤', '┴', '┼', '╚', '╝', '╠', '╣', '╩', '╬', '╰', '╯']);
const DOWN_SET = new Set(['|', '│', '┃', '║', '+', '┌', '┐', '├', '┤', '┬', '┼', '╔', '╗', '╠', '╣', '╦', '╬', '╭', '╮']);

function buildUtf16ToColMap(chars: string[]): number[] {
  const map: number[] = [];
  for (let col = 0; col < chars.length; col++) {
    const units = chars[col].length;
    for (let u = 0; u < units; u++) {
      map.push(col);
    }
  }
  map.push(chars.length);
  return map;
}

const cpLen = (s: string): number => Array.from(s).length;

export function renderWireframeSvg(
  ascii: string,
  options: WireframeRenderOptions = {}
): WireframeRenderResult {
  const theme: WireframeTheme = options.theme ?? 'light';
  const palette: WireframePalette = {
    ...buildLiveTokenPalette(theme),
    ...(options.palette ?? {}),
  };


  const rawLines = ascii.replace(/\r\n/g, '\n').split('\n');
  while (rawLines.length && !rawLines[0].trim()) rawLines.shift();
  while (rawLines.length && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
  widenEmojiRows(rawLines);
  alignBorders(rawLines);

  const rows = rawLines.length;
  if (rows === 0) {
    return {
      svg: '',
      stats: { rows: 0, cols: 0, boxes: 0, floatingBoxes: 0, lines: 0, sliders: 0, progressBars: 0, sparklines: 0 },
    };
  }

  const cols = Math.max(1, ...rawLines.map((l) => Array.from(l).length));
  if (rows > WIREFRAME_MAX_ROWS || cols > WIREFRAME_MAX_COLS || rows * cols > WIREFRAME_MAX_CELLS) {
    return {
      svg: '',
      stats: { rows, cols, boxes: 0, floatingBoxes: 0, lines: 0, sliders: 0, progressBars: 0, sparklines: 0 },
    };
  }

  const grid: string[][] = rawLines.map((l) => {
    const chars = Array.from(l);
    while (chars.length < cols) chars.push(' ');
    return chars;
  });

  // Titled borders (`┌─ Title ─┐`): detect the box as if the label were more border, then draw the label as text.
  const borderLabels: Array<{ r: number; c1: number; c2: number; text: string[] }> = [];
  grid.forEach((row, r) => {
    for (const { c1, c2 } of findTitledBorders(row)) {
      borderLabels.push({ r, c1, c2, text: row.slice(c1, c2 + 1) });
      row.fill('─', c1, c2 + 1);
    }
  });

  const isGraphic = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const inBracket = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));

  // Step 0: Pre-pass for Sliders, Progress Bars, Charts & Bracket Protection
  const sliders: Array<{ r: number; c1: number; c2: number; thumbCol: number }> = [];
  const unicodeProgressBars: Array<{ r: number; c1: number; c2: number; filledLen: number; totalLen: number }> = [];
  const asciiProgressBars: Array<{ r: number; c1: number; c2: number; ratio: number }> = [];
  const sparklines: Array<{ r: number; c1: number; c2: number; heights: number[] }> = [];
  const arrows: Array<{ r: number; c1: number; c2: number; text: string }> = [];

  for (let r = 0; r < rows; r++) {
    const rowStr = grid[r].join('');
    const u16Map = rowStr.length !== cols ? buildUtf16ToColMap(grid[r]) : null;
    const toCol = (idx: number): number => (u16Map ? (u16Map[idx] ?? cols) : idx);

    // 0a. Unicode range sliders: ├─────────●──────────┤
    const uSliderRe = /[├|│]([─━═-]{2,})([●◉◆○])([─━═-]{2,})[┤|│]/g;
    let m: RegExpExecArray | null;
    while ((m = uSliderRe.exec(rowStr)) !== null) {
      const c1 = toCol(m.index);
      const c2 = toCol(m.index + m[0].length) - 1;
      const thumbCol = c1 + 1 + cpLen(m[1]);
      sliders.push({ r, c1, c2, thumbCol });
      for (let c = c1; c <= c2; c++) isGraphic[r][c] = true;
    }

    // 0b. Bracketed range sliders / audio scrubbers: [========(O)-------------] or [---o--]
    const bSliderRe = /\[\s*([=\-─]+)\s*(\([oO0●]\)|[oO0●◉◆])\s*([=\-─]+)\s*\]/g;
    while ((m = bSliderRe.exec(rowStr)) !== null) {
      const c1 = toCol(m.index);
      const c2 = toCol(m.index + m[0].length) - 1;
      if (isGraphic[r][c1]) continue;
      const thumbUtf16Offset = m[0].indexOf(m[2]);
      const thumbCol = toCol(m.index + thumbUtf16Offset) + Math.floor(cpLen(m[2]) / 2);
      sliders.push({ r, c1, c2, thumbCol });
      for (let c = c1; c <= c2; c++) isGraphic[r][c] = true;
    }

    // 0c. ASCII progress bars: [======--] or [========]
    const aBarRe = /\[([=]{2,})([-]{1,})\]|\[([=]{4,})\]/g;
    while ((m = aBarRe.exec(rowStr)) !== null) {
      const c1 = toCol(m.index);
      const c2 = toCol(m.index + m[0].length) - 1;
      if (isGraphic[r][c1]) continue;
      const ratio = m[3] ? 1 : m[1].length / (m[1].length + m[2].length);
      asciiProgressBars.push({ r, c1, c2, ratio });
      for (let c = c1; c <= c2; c++) isGraphic[r][c] = true;
    }

    // 0d. Unicode horizontal progress bars: ██████████░░░░
    const uBarRe = /([█▓▒]+)([░]+)/g;
    while ((m = uBarRe.exec(rowStr)) !== null) {
      const totalLen = cpLen(m[0]);
      if (totalLen >= 4) {
        const c1 = toCol(m.index);
        const c2 = toCol(m.index + m[0].length) - 1;
        unicodeProgressBars.push({ r, c1, c2, filledLen: cpLen(m[1]), totalLen });
        for (let c = c1; c <= c2; c++) isGraphic[r][c] = true;
      }
    }

    // 0e. Inline sparklines
    const sparkRe = /[▁▂▃▄▅▆▇█]{3,}/g;
    while ((m = sparkRe.exec(rowStr)) !== null) {
      if (/[▁▂▃▄▅▆▇]/.test(m[0])) {
        const c1 = toCol(m.index);
        const c2 = toCol(m.index + m[0].length) - 1;
        if (isGraphic[r][c1]) continue;
        const heights = Array.from(m[0]).map((ch) => SPARK_MAP[ch] || 1);
        sparklines.push({ r, c1, c2, heights });
        for (let c = c1; c <= c2; c++) isGraphic[r][c] = true;
      }
    }

    // 0f. Protect bracket interiors ([...], including 1-level nested)
    let c = 0;
    while (c < cols) {
      if (grid[r][c] === '[' && !isGraphic[r][c]) {
        let depth = 1;
        let k = c + 1;
        while (k < cols && depth > 0) {
          if (grid[r][k] === '[') depth++;
          else if (grid[r][k] === ']') depth--;
          k++;
        }
        if (depth === 0) {
          for (let x = c; x < k; x++) inBracket[r][x] = true;
          c = k;
          continue;
        }
      }
      c++;
    }

    // 0f2. Arrows of any length: `->`, `---->`, `====>`, `<--`, `<====`, `<-->`. An arrowhead is required, so plain
    // dash runs and box borders are not arrows. Inside a bracket only a short arrow after a space counts, so a
    // progress bar such as `[====>   ]` is left alone; its characters are blanked so the button text skips them.
    const arrowRe = /(?<![-=<>])(?:<(?:-+|=+)>?|(?:-+|=+)>)(?![-=<>])/g;
    let am: RegExpExecArray | null;
    while ((am = arrowRe.exec(rowStr)) !== null) {
      const c1 = toCol(am.index);
      const c2 = toCol(am.index + am[0].length) - 1;
      let inside = 0;
      let taken = false;
      for (let k = c1; k <= c2; k++) {
        if (inBracket[r][k]) inside++;
        if (isGraphic[r][k]) taken = true;
      }
      if (taken || (inside > 0 && (inside < c2 - c1 + 1 || am[0].length > 3 || grid[r][c1 - 1] !== ' '))) continue;
      arrows.push({ r, c1, c2, text: am[0] });
      for (let k = c1; k <= c2; k++) {
        if (inside > 0) grid[r][k] = ' ';
        else isGraphic[r][k] = true;
      }
    }
  }

  // 0g. Vertical bar chart cells
  const isVBarCell = Array.from({ length: rows }, () => Array<'primary' | 'secondary' | null>(cols).fill(null));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isGraphic[r][c]) continue;
      const ch = grid[r][c];
      if (ch === '█' || ch === '░' || ch === '▒') {
        isVBarCell[r][c] = ch === '█' ? 'primary' : 'secondary';
        isGraphic[r][c] = true;
      }
    }
  }

  // 0h. Connected line-chart glyphs (╱, ╲, and ● / ─ touching ╱ or ╲)
  const isChartGlyph = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isGraphic[r][c]) continue;
      if (grid[r][c] === '╱' || grid[r][c] === '╲') {
        isChartGlyph[r][c] = true;
        isGraphic[r][c] = true;
      }
    }
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (isChartGlyph[r][c] || isGraphic[r][c]) continue;
        const ch = grid[r][c];
        if (ch === '●' || ch === '─') {
          let touches = false;
          for (let dr = -1; dr <= 1 && !touches; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && isChartGlyph[nr][nc]) {
                touches = true;
                break;
              }
            }
          }
          if (touches) {
            isChartGlyph[r][c] = true;
            isGraphic[r][c] = true;
            expanded = true;
          }
        }
      }
    }
  }

  // Step 1: Structural Border Classification
  const isH = (r: number, c: number): boolean =>
    r >= 0 && r < rows && c >= 0 && c < cols && !isGraphic[r][c] && !inBracket[r][c] && H_SET.has(grid[r][c]);
  const isV = (r: number, c: number): boolean =>
    r >= 0 && r < rows && c >= 0 && c < cols && !isGraphic[r][c] && !inBracket[r][c] && V_SET.has(grid[r][c]);
  const isJ = (r: number, c: number): boolean =>
    r >= 0 && r < rows && c >= 0 && c < cols && !isGraphic[r][c] && !inBracket[r][c] && J_SET.has(grid[r][c]);

  const isStruct = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isGraphic[r][c] || inBracket[r][c]) continue;
      const ch = grid[r][c];

      if (H_SET.has(ch)) {
        let l = c;
        while (l > 0 && isH(r, l - 1)) l--;
        let rt = c;
        while (rt < cols - 1 && isH(r, rt + 1)) rt++;
        const runLen = rt - l + 1;

        const leftCorner = l > 0 && (isJ(r, l - 1) || isV(r, l - 1));
        const rightCorner = rt < cols - 1 && (isJ(r, rt + 1) || isV(r, rt + 1));

        const nextCh = rt + 1 < cols ? grid[r][rt + 1] : ' ';
        const prevCh = l - 1 >= 0 ? grid[r][l - 1] : ' ';
        const isCliFlag =
          ch === '-' && runLen === 2 && !leftCorner && !rightCorner && /[a-zA-Z0-9>]/.test(nextCh) && prevCh === ' ';

        if (!isCliFlag && (runLen >= 2 || leftCorner || rightCorner)) {
          isStruct[r][c] = true;
        }
      } else if (V_SET.has(ch)) {
        const hasUp = r > 0 && (isV(r - 1, c) || isJ(r - 1, c));
        const hasDownV = r < rows - 1 && isV(r + 1, c);
        const hasDownJ = r < rows - 1 && isJ(r + 1, c);
        const continuesPastDownJ = hasDownJ && (isV(r + 2, c) || isJ(r + 2, c));
        const hasSide = (c > 0 && isH(r, c - 1)) || (c < cols - 1 && isH(r, c + 1));
        const isTabStub =
          !hasUp &&
          !hasDownV &&
          !hasSide &&
          hasDownJ &&
          !continuesPastDownJ &&
          ((c > 0 && isH(r + 1, c - 1)) || (c < cols - 1 && isH(r + 1, c + 1))) &&
          // A row of nothing but bars is a connector between two shapes, not a tab edge beside tab text.
          !grid[r].every((x) => x === ' ' || V_SET.has(x));
        if ((hasUp || hasDownV || hasDownJ || hasSide) && !isTabStub) {
          isStruct[r][c] = true;
        }
      } else if (J_SET.has(ch)) {
        const nextCh = c + 1 < cols ? grid[r][c + 1] : ' ';
        const hasHNeighbor =
          (c > 0 && isH(r, c - 1) && LEFT_SET.has(ch)) || (c < cols - 1 && isH(r, c + 1) && RIGHT_SET.has(ch));
        if (ch === '+' && /\d/.test(nextCh) && !hasHNeighbor) {
          continue;
        }

        const hasVNeighbor =
          (r > 0 && (isV(r - 1, c) || isJ(r - 1, c)) && UP_SET.has(ch)) ||
          (r < rows - 1 && (isV(r + 1, c) || isJ(r + 1, c)) && DOWN_SET.has(ch));
        if (hasHNeighbor || hasVNeighbor) {
          isStruct[r][c] = true;
        }
      }
    }
  }

  // Step 2: 4-Way Connectivity & Closed Box Detection
  const linkR = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const linkD = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isStruct[r][c]) continue;
      const ch = grid[r][c];
      if (c + 1 < cols && isStruct[r][c + 1]) {
        const rch = grid[r][c + 1];
        const directH = RIGHT_SET.has(ch) && LEFT_SET.has(rch);
        const tWallH = (V_SET.has(ch) && H_SET.has(rch)) || (H_SET.has(ch) && V_SET.has(rch));
        if (directH || tWallH) linkR[r][c] = true;
      }
      if (r + 1 < rows && isStruct[r + 1][c]) {
        const dch = grid[r + 1][c];
        if (DOWN_SET.has(ch) && UP_SET.has(dch)) linkD[r][c] = true;
      }
    }
  }

  const hasHPath = (r: number, c1: number, c2: number): boolean => {
    for (let c = c1; c < c2; c++) if (!linkR[r][c]) return false;
    return true;
  };

  interface WireBox {
    r1: number;
    c1: number;
    r2: number;
    c2: number;
    area: number;
    depth: number;
    isFloating: boolean;
    parent: WireBox | null;
  }

  // `minimalOnly` keeps just the first (smallest) box at each top-left corner.
  const findBoxes = (minimalOnly: boolean, limit: number): WireBox[] => {
    const found: WireBox[] = [];
    for (let r1 = 0; r1 < rows - 2; r1++) {
      for (let c1 = 0; c1 < cols - 2; c1++) {
        if (!linkR[r1][c1] || !linkD[r1][c1]) continue;
        corner: for (let c2 = c1 + 2; c2 < cols; c2++) {
          if (!linkR[r1][c2 - 1]) break;
          if (!linkD[r1][c2]) continue;
          for (let r2 = r1 + 2; r2 < rows; r2++) {
            if (!linkD[r2 - 1][c1] || !linkD[r2 - 1][c2]) break;
            if (linkR[r2][c1] && linkR[r2][c2 - 1] && hasHPath(r2, c1, c2)) {
              found.push({ r1, c1, r2, c2, area: (r2 - r1) * (c2 - c1), depth: 0, isFloating: false, parent: null });
              if (found.length >= limit) return found;
              if (minimalOnly) break corner;
            }
          }
        }
      }
    }
    return found;
  };
  let rawBoxes = findBoxes(false, MAX_BOXES + 1);
  if (rawBoxes.length > MAX_BOXES) rawBoxes = findBoxes(true, MAX_MINIMAL_BOXES);

  rawBoxes.sort((a, b) => b.area - a.area);
  for (let i = 0; i < rawBoxes.length; i++) {
    const inner = rawBoxes[i];
    for (let j = i - 1; j >= 0; j--) {
      const outer = rawBoxes[j];
      if (
        outer.area > inner.area &&
        inner.r1 >= outer.r1 &&
        inner.c1 >= outer.c1 &&
        inner.r2 <= outer.r2 &&
        inner.c2 <= outer.c2
      ) {
        inner.parent = outer;
        inner.depth = outer.depth + 1;
        inner.isFloating =
          inner.r1 > outer.r1 && inner.c1 > outer.c1 && inner.r2 < outer.r2 && inner.c2 < outer.c2;
        break;
      }
    }
  }

  // Step 2b: T-abutment connector pass
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isStruct[r][c]) continue;
      const ch = grid[r][c];
      if (V_SET.has(ch)) {
        if (r > 0 && isStruct[r - 1][c] && H_SET.has(grid[r - 1][c])) linkD[r - 1][c] = true;
        if (r + 1 < rows && isStruct[r + 1][c] && H_SET.has(grid[r + 1][c])) linkD[r][c] = true;
      }
      if (H_SET.has(ch)) {
        if (c > 0 && isStruct[r][c - 1] && V_SET.has(grid[r][c - 1])) linkR[r][c - 1] = true;
        if (c + 1 < cols && isStruct[r][c + 1] && V_SET.has(grid[r][c + 1])) linkR[r][c] = true;
      }
    }
  }

  // Titled borders: give the label back as text and leave a gap in the line behind it.
  for (const { r, c1, c2, text } of borderLabels) {
    text.forEach((ch, k) => {
      grid[r][c1 + k] = ch;
      isStruct[r][c1 + k] = false;
    });
    for (let c = c1 - 1; c <= c2; c++) linkR[r][c] = false;
  }

  // Step 3: Relaxed density metrics
  const cellW = 7.9;
  const cellH = 28;
  const fontSize = 12.5;
  const rectPadY = 3.5;
  // Small margin: just enough that the hand-drawn wobble of the outer frame is not clipped.
  const padX = 12;
  const padY = 12;
  // Spacer rows (only blank space or border bars) are drawn short so wireframes with many blank lines stay compact.
  const blankCellH = 10;
  // Screen chrome: with a full-width divider under the first section, that section is the screen header; with two or
  // more dividers, the section under the last one is the footer. Both get bold text on a light fill.
  const outer = rawBoxes.find((b) => b.depth === 0 && b.r1 === 0 && b.r2 === rows - 1);
  const dividers: number[] = [];
  if (outer) {
    for (let r = 1; r < rows - 1; r++) {
      const ruled = grid[r].some((ch, c) => isStruct[r][c] && H_SET.has(ch));
      const borderOnly = grid[r].every((ch, c) => ch === ' ' || isStruct[r][c]);
      if (ruled && borderOnly && hasHPath(r, outer.c1, outer.c2)) dividers.push(r);
    }
  }
  const headerEnd = dividers.length >= 1 ? dividers[0] : -1;
  // A footer is a short last section: at most half as tall as the section above it.
  const lastDivider = dividers[dividers.length - 1];
  const footerRows = rows - 2 - lastDivider;
  const sectionAboveRows = lastDivider - dividers[dividers.length - 2] - 1;
  const footerStart = dividers.length >= 2 && footerRows * 2 <= sectionAboveRows ? lastDivider : rows;
  const isChromeRow = Array.from({ length: rows }, (_, r) => (r > 0 && r < headerEnd) || (r > footerStart && r < rows - 1));

  // Inner border-only rows (box top/bottom edges, table rules) are also short; the outermost first/last rows keep full height.
  const borderCellH = 16;
  const textCellH = 20;
  const controlCellH = 32;
  const rowH = grid.map((row, r) => {
    if (row.every((ch) => ch === ' ' || V_SET.has(ch))) return blankCellH;
    const borderOnly = row.every((ch, c) => ch === ' ' || isStruct[r][c]);
    if (borderOnly) return borderCellH;
    // Rows with a `[...]` button, input or chip get extra height so the control has room. Plain-text rows are tighter.
    // Minor icon buttons (`[+]` `(-)` `{>}`) are small, so a row with only those keeps the standard height.
    const minor = row.map(() => false);
    for (let c = 0; c + 2 < row.length; c++) {
      const isMinorGlyph = (row[c] === '[' && row[c + 2] === ']' && MINOR_BRACKET_RE.test(row[c + 1])) || (/[({]/.test(row[c]) && ICON_GLYPH_RE.test(row[c + 1]) && /[)}]/.test(row[c + 2]));
      if (isMinorGlyph && (c === 0 || row[c - 1] === ' ') && (c + 3 >= row.length || row[c + 3] === ' ')) {
        minor[c] = minor[c + 1] = minor[c + 2] = true;
        c += 2;
      }
    }
    const hasMinor = minor.some(Boolean);
    const rowStr = row.map((ch, c) => (minor[c] ? ' ' : ch)).join('');
    if (row.some((_, c) => inBracket[r][c] && !minor[c]) || BUTTONISH_RE.test(rowStr)) return controlCellH;
    if (hasMinor) return cellH;
    const text = row.map((ch, c) => (ch !== ' ' && !isStruct[r][c] ? c : -1)).filter((c) => c >= 0);
    const plain =
      text.length > 0 &&
      !row.some((_, c) => isGraphic[r][c] || inBracket[r][c]) &&
      !/\([ oO*0●]\)|\(\s+[oO0●]\s*\)/.test(row.join('')) &&
      !row.some((_, c) => c > text[0] && c < text[text.length - 1] && isStruct[r][c]);
    return plain ? textCellH : cellH;
  });
  // A short outer edge row would pull the frame inward, so the margin grows by the height it lost.
  const topPad = padY + (cellH - rowH[0]) / 2;
  const bottomPad = padY + (cellH - rowH[rows - 1]) / 2;
  const rowTop: number[] = [topPad];
  for (let r = 0; r < rows; r++) rowTop.push(rowTop[r] + rowH[r]);
  const svgW = Math.round(cols * cellW + padX * 2);
  const svgH = Math.round(rowTop[rows] + bottomPad);
  const cx = (c: number): number => +(padX + c * cellW + cellW / 2).toFixed(1);
  const cy = (r: number): number => +(rowTop[r] + rowH[r] / 2).toFixed(1);

  // Layer 1: Box Surfaces
  const boxParts: string[] = [];
  const tableBoxes = new Set<WireBox>();
  for (const box of rawBoxes) {
    if (box.depth === 0) continue;
    const topCols = new Set<number>();
    for (const child of rawBoxes) {
      if (child !== box && child.r1 === box.r1 && child.r2 < box.r2 && child.c1 >= box.c1 && child.c2 <= box.c2) {
        topCols.add(child.c1);
        if (topCols.size >= 2) {
          tableBoxes.add(box);
          break;
        }
      }
    }
  }

  const hasDirectFloatingChild = (parent: WireBox): boolean =>
    rawBoxes.some((b) => b.parent === parent && b.isFloating && !tableBoxes.has(b));

  const MAX_INSET_ROWS = 16;
  const SUBTLE_FILL_OPACITY = 0.5;
  // Rounded corners (`╭ ╮ ╰ ╯`) bend the border; they only count when both lines meeting at the corner exist.
  const ROUND_R = 7;
  const isRound = (r: number, c: number, ch: string): boolean => {
    if (grid[r][c] !== ch) return false;
    if (ch === '╭') return linkR[r][c] && linkD[r][c];
    if (ch === '╮') return c > 0 && linkR[r][c - 1] && linkD[r][c];
    if (ch === '╰') return r > 0 && linkR[r][c] && linkD[r - 1][c];
    return r > 0 && c > 0 && grid[r][c] === '╯' && linkR[r][c - 1] && linkD[r - 1][c];
  };
  const rectAt = (b: WireBox, fill: string, extra = ''): string => {
    const x = cx(b.c1);
    const y = cy(b.r1);
    const round =
      isRound(b.r1, b.c1, '╭') && isRound(b.r1, b.c2, '╮') && isRound(b.r2, b.c1, '╰') && isRound(b.r2, b.c2, '╯')
        ? ` rx="${ROUND_R}"`
        : '';
    return `<rect x="${x}" y="${y}" width="${+(cx(b.c2) - x).toFixed(1)}" height="${+(cy(b.r2) - y).toFixed(1)}"${round} fill="${fill}"${extra} />`;
  };
  // A frame that holds floating boxes and has no header/footer dividers is a modal backdrop and gets a tinted fill.
  const isBackdropFrame = (f: WireBox | null): boolean =>
    f !== null && f.depth === 0 && hasDirectFloatingChild(f) && !(f === outer && dividers.length > 0);
  for (const b of rawBoxes) {
    // Cards, modals, table cells and fields share one subtle fill. Pane-sized boxes and full-width bands stay plain.
    const isFullWidthBand = outer !== undefined && b !== outer && b.c1 === outer.c1 && b.c2 === outer.c2;
    const isSubtle = b.depth >= 1 && !isFullWidthBand && b.r2 - b.r1 <= MAX_INSET_ROWS;

    if (isBackdropFrame(b)) {
      // A modal-style backdrop tints the frame; a screen with header/footer dividers keeps a white body instead.
      boxParts.push(rectAt(b, palette.backdropFill));
    } else if (isSubtle) {
      boxParts.push(rectAt(b, palette.surfaceFill));
      boxParts.push(rectAt(b, palette.insetFill, ` fill-opacity="${SUBTLE_FILL_OPACITY}"`));
    } else {
      boxParts.push(rectAt(b, palette.surfaceFill));
    }
  }

  // Screen header and footer get a light fill, from the frame edge to the nearest divider line.
  if (outer) {
    const band = (y1: number, y2: number) =>
      boxParts.push(
        `<rect x="${cx(outer.c1)}" y="${y1}" width="${+(cx(outer.c2) - cx(outer.c1)).toFixed(1)}" height="${+(y2 - y1).toFixed(1)}" fill="${palette.insetFill}" />`
      );
    if (headerEnd > 0) band(cy(0), cy(headerEnd));
    if (footerStart < rows) band(cy(footerStart), cy(rows - 1));
  }

  // Layer 2a: Continuous Merged Structural Lines (wiggly sketch paths)
  const lineParts: string[] = [];
  const STRUCT_WOBBLE = 0.85;

  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      if (linkR[r][c]) {
        const start = c;
        while (c < cols && linkR[r][c]) c++;
        const x0 = cx(start) + (isRound(r, start, '╭') || isRound(r, start, '╰') ? ROUND_R : 0);
        const x1 = cx(c) - (isRound(r, c, '╮') || isRound(r, c, '╯') ? ROUND_R : 0);
        const d = sketchLinePath(x0, cy(r), x1, cy(r), STRUCT_WOBBLE);
        lineParts.push(
          `<path d="${d}" fill="none" stroke="${palette.stroke}" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />`
        );
      } else {
        c++;
      }
    }
  }
  for (let c = 0; c < cols; c++) {
    let r = 0;
    while (r < rows) {
      if (linkD[r][c]) {
        const start = r;
        while (r < rows && linkD[r][c]) r++;
        // A run ending on a plain `|` (not a corner/junction) should span the whole row, not stop at its centre.
        const topY = V_SET.has(grid[start][c])
          ? rowTop[start]
          : cy(start) + (isRound(start, c, '╭') || isRound(start, c, '╮') ? ROUND_R : 0);
        const bottomY =
          r < rows && V_SET.has(grid[r][c])
            ? rowTop[r + 1]
            : cy(r) - (r < rows && (isRound(r, c, '╰') || isRound(r, c, '╯')) ? ROUND_R : 0);
        const d = sketchLinePath(cx(c), topY, cx(c), bottomY, STRUCT_WOBBLE);
        lineParts.push(
          `<path d="${d}" fill="none" stroke="${palette.stroke}" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />`
        );
      } else {
        r++;
      }
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = grid[r][c];
      if (!isRound(r, c, ch)) continue;
      const sx = ch === '╭' || ch === '╰' ? 1 : -1;
      const sy = ch === '╭' || ch === '╮' ? 1 : -1;
      // From the point on the horizontal line, bending through the corner to the point on the vertical line.
      const d = `M${fmt(cx(c) + sx * ROUND_R)} ${fmt(cy(r))}Q${fmt(cx(c))} ${fmt(cy(r))} ${fmt(cx(c))} ${fmt(cy(r) + sy * ROUND_R)}`;
      lineParts.push(
        `<path d="${d}" fill="none" stroke="${palette.stroke}" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }
  }

  // Layer 2b: Vector Charts, Progress Bars, Sparklines & Range Sliders
  const graphicParts: string[] = [];

  // A box whose rows start and end on ▒ is one image placeholder: fill the whole row, text included, so it reads as one block.
  for (const b of rawBoxes) {
    for (let r = b.r1 + 1; r < b.r2; r++) {
      const l = b.c1 + 1;
      const rt = b.c2 - 1;
      if (rt <= l || grid[r][l] !== '▒' || grid[r][rt] !== '▒') continue;
      for (let c = l; c <= rt; c++) isVBarCell[r][c] ??= 'secondary';
    }
  }

  // A small box holding one action word (`Continue →`, `Pay £56.00`) is a primary button: accent border, tint and label.
  const primaryBoxes: WireBox[] = [];
  for (const b of rawBoxes) {
    if (b.r2 - b.r1 !== 2 || rawBoxes.some((o) => o.parent === b)) continue;
    const label = grid[b.r1 + 1].slice(b.c1 + 1, b.c2).join('').trim();
    if (!label || /[\[\]|]/.test(label) || buttonTone(label) !== 'positive') continue;
    primaryBoxes.push(b);
    const x = cx(b.c1);
    const y = cy(b.r1);
    graphicParts.push(
      `<path d="${sketchRectPath(x, y, +(cx(b.c2) - x).toFixed(1), +(cy(b.r2) - y).toFixed(1), 5, 0.5)}" fill="${palette.accent}" fill-opacity="0.12" stroke="${palette.accent}" stroke-width="2" stroke-linejoin="round" />`
    );
  }

  for (const s of sliders) {
    const x1 = +(padX + s.c1 * cellW + 4).toFixed(1);
    const x2 = +(padX + (s.c2 + 1) * cellW - 4).toFixed(1);
    const y = cy(s.r);
    const kx = cx(s.thumbCol);
    const trackH = 5;
    const trackY = +(y - trackH / 2).toFixed(1);
    const trackW = Math.max(8, +(x2 - x1).toFixed(1));
    const fillW = Math.max(4, Math.min(trackW, +(kx - x1).toFixed(1)));
    graphicParts.push(
      `<path d="${sketchRectPath(x1, trackY, trackW, trackH, 2.5, 0.45)}" fill="${palette.trackFill}" stroke="${palette.rectStroke}" stroke-width="1.1" stroke-linejoin="round" />`
    );
    graphicParts.push(
      `<path d="${sketchRectPath(x1, trackY, fillW, trackH, 2.5, 0.4)}" fill="${palette.chipFill}" stroke="${palette.accent}" stroke-width="1.15" stroke-linejoin="round" />`
    );
    graphicParts.push(
      `<path d="${sketchCirclePath(kx, y, 6.2, 0.48)}" fill="${palette.surfaceFill}" stroke="${palette.accent}" stroke-width="1.65" stroke-linejoin="round" />`
    );
  }

  const drawProgressBar = (r: number, c1: number, c2: number, ratio: number) => {
    const h = 10;
    const x = +(padX + c1 * cellW + 1).toFixed(1);
    const y = +(cy(r) - h / 2).toFixed(1);
    const w = +((c2 - c1 + 1) * cellW - 2).toFixed(1);
    const fw = +(w * Math.max(0, Math.min(1, ratio))).toFixed(1);
    graphicParts.push(`<path d="${sketchRectPath(x, y, w, h, 3.5, 0.45)}" fill="${palette.trackFill}" stroke="${palette.trackFill}" stroke-width="1" stroke-linejoin="round" />`);
    if (fw > 0.5) {
      graphicParts.push(
        `<path d="${sketchRectPath(x, y, fw, h, 3.5, 0.4)}" fill="${palette.accent}" stroke="${palette.accent}" stroke-width="1" stroke-linejoin="round" />`
      );
    }
  };
  for (const pb of unicodeProgressBars) drawProgressBar(pb.r, pb.c1, pb.c2, pb.filledLen / pb.totalLen);
  for (const ab of asciiProgressBars) drawProgressBar(ab.r, ab.c1, ab.c2, ab.ratio);

  const vBarVisited = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const kind = isVBarCell[r][c];
      if (!kind || vBarVisited[r][c]) continue;
      let c2 = c;
      while (c2 + 1 < cols && isVBarCell[r][c2 + 1] === kind && !vBarVisited[r][c2 + 1]) c2++;
      let r2 = r;
      while (r2 + 1 < rows) {
        let fullRow = true;
        for (let cc = c; cc <= c2; cc++) {
          if (isVBarCell[r2 + 1][cc] !== kind || vBarVisited[r2 + 1][cc]) {
            fullRow = false;
            break;
          }
        }
        if (!fullRow) break;
        r2++;
      }
      for (let rr = r; rr <= r2; rr++) {
        for (let cc = c; cc <= c2; cc++) vBarVisited[rr][cc] = true;
      }
      const bx = +(padX + c * cellW + 1).toFixed(1);
      const bw = +((c2 - c + 1) * cellW - 2).toFixed(1);
      const by = +(rowTop[r] + 3).toFixed(1);
      const touchesAxisBelow = r2 + 1 < rows && isStruct[r2 + 1][c];
      const bottomY = touchesAxisBelow ? cy(r2 + 1) : rowTop[r2 + 1] - 3;
      const bh = Math.max(4, +(bottomY - by).toFixed(1));
      const fill = kind === 'primary' ? palette.barPrimaryFill : palette.barSecondaryFill;
      graphicParts.push(`<path d="${sketchRectPath(bx, by, bw, bh, 2, 0.4)}" fill="${fill}" stroke="${fill}" stroke-width="1" stroke-linejoin="round" />`);
    }
  }

  for (const sp of sparklines) {
    const maxBarH = Math.min(16, cellH - 8);
    const baseBottom = cy(sp.r) + maxBarH / 2;
    sp.heights.forEach((lv, idx) => {
      const bh = Math.max(2, +((lv / 8) * maxBarH).toFixed(1));
      const bx = +(padX + (sp.c1 + idx) * cellW + 0.8).toFixed(1);
      const bw = +(cellW - 1.6).toFixed(1);
      const by = +(baseBottom - bh).toFixed(1);
      graphicParts.push(`<path d="${sketchRectPath(bx, by, bw, bh, 0.8, 0.3)}" fill="${palette.barPrimaryFill}" stroke="${palette.barPrimaryFill}" stroke-width="0.8" stroke-linejoin="round" />`);
    });
  }

  for (const a of arrows) {
    const x0 = padX + a.c1 * cellW + 1.5;
    const x1 = padX + (a.c2 + 1) * cellW - 1.5;
    const y = cy(a.r);
    const headRight = a.text.endsWith('>');
    const headLeft = a.text.startsWith('<');
    const shafts = a.text.includes('=') ? [y - 1.7, y + 1.7] : [y];
    const sx0 = headLeft ? x0 + 1 : x0;
    const sx1 = headRight ? x1 - 1 : x1;
    let d = shafts.map((sy) => `M${sx0.toFixed(1)} ${sy.toFixed(1)}H${sx1.toFixed(1)}`).join('');
    if (headRight) d += `M${(x1 - 3.8).toFixed(1)} ${(y - 3.4).toFixed(1)}L${x1.toFixed(1)} ${y.toFixed(1)}L${(x1 - 3.8).toFixed(1)} ${(y + 3.4).toFixed(1)}`;
    if (headLeft) d += `M${(x0 + 3.8).toFixed(1)} ${(y - 3.4).toFixed(1)}L${x0.toFixed(1)} ${y.toFixed(1)}L${(x0 + 3.8).toFixed(1)} ${(y + 3.4).toFixed(1)}`;
    graphicParts.push(
      `<path d="${d}" fill="none" stroke="${palette.text}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />`
    );
  }

  // Connected Line Charts grouped by connected component
  const chartVisited = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isChartGlyph[r][c] || chartVisited[r][c]) continue;
      const queue: Array<[number, number]> = [[r, c]];
      chartVisited[r][c] = true;
      const points: Array<{ x: number; y: number; isDot: boolean; col: number }> = [];

      while (queue.length > 0) {
        const [cr, cc] = queue.shift()!;
        const ch = grid[cr][cc];
        if (ch === '●' || ch === '╱' || ch === '╲') {
          points.push({ x: cx(cc), y: cy(cr), isDot: ch === '●', col: cc });
        }
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const nr = cr + dr;
            const nc = cc + dc;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && isChartGlyph[nr][nc] && !chartVisited[nr][nc]) {
              chartVisited[nr][nc] = true;
              queue.push([nr, nc]);
            }
          }
        }
      }

      if (points.length >= 2) {
        points.sort((a, b) => a.col - b.col);
        graphicParts.push(
          `<path d="${sketchPolylinePath(points, 0.7)}" fill="none" stroke="${palette.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
      for (const p of points) {
        if (p.isDot) {
          graphicParts.push(
            `<path d="${sketchCirclePath(p.x, p.y, 3.6, 0.35)}" fill="${palette.surfaceFill}" stroke="${palette.accent}" stroke-width="2" stroke-linejoin="round" />`
          );
        }
      }
    }
  }

  // Layer 3: Text, Uniform [...] Wiggly Rectangles, Split Buttons, Toggles & Radios
  const contentParts: string[] = [];
  const CONTROL_WOBBLE = 0.5;

  const drawCross = (col: number, centerY: number, color: string) => {
    const mx = padX + col * cellW + cellW / 2;
    const a = 3;
    const pt = (u: number, v: number) => `${(mx + u).toFixed(1)} ${(centerY + v).toFixed(1)}`;
    contentParts.push(
      `<path d="M${pt(-a, -a)}L${pt(a, a)}M${pt(a, -a)}L${pt(-a, a)}" fill="none" stroke="${color}" stroke-width="1.25" stroke-linecap="round" />`
    );
  };

  const drawFieldIcon = (kind: string, col: number, centerY: number, color: string) => {
    const mx = padX + (col + 2.5) * cellW;
    const pt = (u: number, v: number) => `${(mx + u).toFixed(1)} ${(centerY + v).toFixed(1)}`;
    if (kind === 'eye') {
      contentParts.push(
        `<path d="M${pt(-6.5, 0)}Q${pt(0, -7)} ${pt(6.5, 0)}Q${pt(0, 7)} ${pt(-6.5, 0)}Z" fill="none" stroke="${color}" stroke-width="1.2" stroke-linejoin="round" />`
      );
      contentParts.push(`<path d="${sketchCirclePath(mx, centerY, 1.9, 0.2)}" fill="${color}" />`);
    } else if (kind === 'search' || kind === 'Q') {
      contentParts.push(
        `<path d="${sketchCirclePath(mx - 1.5, centerY - 1.5, 4, 0.25)}" fill="none" stroke="${color}" stroke-width="1.3" stroke-linejoin="round" /><path d="M${pt(1.5, 1.5)}L${pt(5.5, 5.5)}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" />`
      );
    } else if (kind === 'bell') {
      contentParts.push(
        `<path d="M${pt(-5, 4)}H${(mx + 5).toFixed(1)}L${pt(3.5, 1)}V${(centerY - 1.5).toFixed(1)}Q${pt(3.5, -5.5)} ${pt(0, -5.5)}Q${pt(-3.5, -5.5)} ${pt(-3.5, -1.5)}V${(centerY + 1).toFixed(1)}ZM${pt(-1.5, 6)}H${(mx + 1.5).toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />`
      );
    } else if (kind === 'star') {
      const star = Array.from({ length: 10 }, (_, k) => {
        const rad = k % 2 === 0 ? 5.8 : 2.4;
        const ang = -Math.PI / 2 + (k * Math.PI) / 5;
        return pt(Math.cos(ang) * rad, Math.sin(ang) * rad);
      });
      contentParts.push(`<path d="M${star.join('L')}Z" fill="none" stroke="${color}" stroke-width="1.2" stroke-linejoin="round" />`);
    } else {
      contentParts.push(
        `<path d="M${pt(-5.5, -4)}H${pt(5.5, -4).split(' ')[0]}V${(centerY + 5.5).toFixed(1)}H${(mx - 5.5).toFixed(1)}ZM${pt(-5.5, -1)}H${(mx + 5.5).toFixed(1)}M${pt(-2.5, -6.5)}V${(centerY - 2.5).toFixed(1)}M${pt(2.5, -6.5)}V${(centerY - 2.5).toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }
  };

  const drawChevron = (dir: string, col: number, centerY: number, color: string) => {
    const mx = padX + col * cellW + cellW / 2;
    // Arm = half-width along the edge, depth = distance from the edge to the tip; `v` points down, `^` up, `>` right, `<` left.
    const arm = 3.6;
    const depth = 2;
    const sx = dir === '>' ? 1 : dir === '<' ? -1 : 0;
    const sy = dir === 'v' ? 1 : dir === '^' ? -1 : 0;
    const pt = (u: number, v: number) => `${(mx + u).toFixed(1)} ${(centerY + v).toFixed(1)}`;
    const d = sx
      ? `M${pt(-sx * depth * 0.9, -arm)}L${pt(sx * depth, 0)}L${pt(-sx * depth * 0.9, arm)}`
      : `M${pt(-arm, -sy * depth * 0.9)}L${pt(0, sy * depth)}L${pt(arm, -sy * depth * 0.9)}`;
    contentParts.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />`
    );
  };

  const drawPlainText = (
    textSlice: string,
    startCol: number,
    centerY: number,
    customColor?: string,
    customSize?: number,
    weight = 400,
    inButton = false
  ) => {
    // Inside a button, a run of `==` is a continuous line (skeleton placeholder), not text.
    if (inButton && /={2,}/.test(textSlice)) {
      for (const m of textSlice.matchAll(/={2,}/g)) {
        const lx0 = padX + (startCol + (m.index ?? 0)) * cellW + 1;
        const lx1 = padX + (startCol + (m.index ?? 0) + m[0].length) * cellW - 1;
        contentParts.push(
          `<path d="${sketchLinePath(lx0, centerY, lx1, centerY, 0.4)}" fill="none" stroke="${palette.mutedText}" stroke-width="1.6" stroke-linecap="round" />`
        );
      }
      textSlice = textSlice.replace(/={2,}/g, (m) => ' '.repeat(m.length));
    }
    const chunkRe = /\S+(?: \S+)*/g;
    const fSize = customSize ?? fontSize;
    const sliceChars = Array.from(textSlice);
    const sliceMap = sliceChars.length !== textSlice.length ? buildUtf16ToColMap(sliceChars) : null;
    const offsetCol = (u16Idx: number): number => (sliceMap ? (sliceMap[u16Idx] ?? sliceChars.length) : u16Idx);

    // textLength pins text to the character grid so it lines up with the box lines and with glyphs drawn between pieces.
    const emitPiece = (txt: string, col: number, fill: string, w: number, italic: boolean) => {
      const body = txt.trim();
      if (!body) return;
      const x = +(padX + (col + (txt.length - txt.trimStart().length)) * cellW).toFixed(1);
      const fitAttr = ` textLength="${+(Array.from(body).length * cellW).toFixed(1)}" lengthAdjust="spacing"`;
      const styleAttr = italic ? ' font-style="italic"' : '';
      contentParts.push(
        `<text x="${x}" y="${centerY}" dominant-baseline="central" fill="${fill}" font-family="${escapeHtml(palette.fontFamily)}" font-size="${fSize}" font-weight="${w}"${styleAttr}${fitAttr}>${escapeHtml(body)}</text>`
      );
    };
    // Placeholders such as {Scheme} and {{Part Name}} are drawn in italics; each piece keeps its own grid column.
    // Colour emoji stay emoji (`\uFE0F`). Other symbols use `\uFE0E`, the plain text shape, so the accent colour applies.
    const emitIcon = (ch: string, col: number) => {
      const x = +(padX + col * cellW).toFixed(1);
      if (WIDE_EMOJI_RE.test(ch) || (ch.codePointAt(0) ?? 0) > 0xffff) {
        contentParts.push(
          `<text x="${x}" y="${centerY}" dominant-baseline="central" font-family="'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif" font-size="${fSize}">${escapeHtml(ch)}\uFE0F</text>`
        );
        return;
      }
      contentParts.push(
        `<text x="${x}" y="${centerY}" dominant-baseline="central" fill="${palette.accent}" font-family="${escapeHtml(palette.fontFamily)}" font-size="${fSize}">${escapeHtml(ch)}\uFE0E</text>`
      );
    };
    const emitText = (txt: string, col: number, fill: string, w: number) => {
      let offset = 0;
      for (const part of txt.split(PLACEHOLDER_RE)) {
        const italic = PLACEHOLDER_RE.test(part) && /^\{/.test(part);
        let at = col + offset;
        part.split(ICON_SPLIT_RE).forEach((piece, i) => {
          if (i % 2 === 1) emitIcon(piece, at);
          else if (piece) emitPiece(piece, at, fill, w, italic);
          at += cpLen(piece);
        });
        offset += cpLen(part);
      }
    };

    let cm: RegExpExecArray | null;
    while ((cm = chunkRe.exec(textSlice)) !== null) {
      const txt = cm[0];
      const isMuted = /^(\d+\/\d+|~.*~)$/i.test(txt);
      const fill = customColor || (isMuted ? palette.mutedText : palette.text);
      // Split the chunk around glyph tokens (arrows, required `*`, dropdown `v`); the rest stays plain text.
      const tokens = [...txt.matchAll(GLYPH_TOKEN_RE)].filter((m) => inButton || (m[2] === undefined && m[3] === undefined && !/^[xX]$/.test(m[1] ?? '')));
      let last = 0;
      for (const tm of tokens) {
        const idx = tm.index ?? 0;
        emitText(txt.slice(last, idx), startCol + offsetCol(cm.index + last), fill, weight);
        const col = startCol + offsetCol(cm.index + idx);
        if (tm[0] === '*') emitText('*', col, palette.danger, 700);
        else if (tm[2]) drawChevron('v', col + 1, centerY, fill);
        else if (tm[3]) drawFieldIcon(tm[3], col, centerY, fill);
        else if (/^[xX]$/.test(tm[1])) drawCross(col, centerY, fill);
        else drawChevron(tm[1], col, centerY, fill);
        last = idx + tm[0].length;
      }
      emitText(txt.slice(last), startCol + offsetCol(cm.index + last), fill, weight);
    }
  };

  const drawToggle = (bx: number, by: number, bw: number, bh: number, isOn: boolean) => {
    const th = Math.min(18, bh - 2);
    const ty = +(by + (bh - th) / 2).toFixed(1);
    const tw = Math.max(30, Math.min(bw, 38));
    const tx = +(bx + (bw - tw) / 2).toFixed(1);
    const tr = +(th / 2).toFixed(1);
    const knobX = isOn ? +(tx + tw - tr).toFixed(1) : +(tx + tr).toFixed(1);
    const knobY = +(ty + tr).toFixed(1);
    const trackFill = isOn ? palette.chipFill : palette.trackFill;
    const trackStroke = isOn ? palette.accent : palette.rectStroke;
    const knobFill = isOn ? palette.accent : palette.surfaceFill;
    const knobStroke = isOn ? palette.accent : palette.rectStroke;
    contentParts.push(
      `<path d="${sketchRectPath(tx, ty, tw, th, tr, 0.52)}" fill="${trackFill}" stroke="${trackStroke}" stroke-width="1.3" stroke-linejoin="round" />`
    );
    contentParts.push(
      `<path d="${sketchCirclePath(knobX, knobY, tr - 2.6, 0.4)}" fill="${knobFill}" stroke="${knobStroke}" stroke-width="1.2" stroke-linejoin="round" />`
    );
  };

  // Icon glyph (+ - < > ? !) centred on a point: drawn as strokes, `?` and `!` as bold text.
  const drawIconGlyph = (g: string, icx: number, icy: number, centerY: number, col: number) => {
    const q = (u: number, v: number) => `${(icx + u).toFixed(1)} ${(icy + v).toFixed(1)}`;
    const glyphPath =
      g === '+' ? `M${q(-3, 0)}L${q(3, 0)}M${q(0, -3)}L${q(0, 3)}`
      : g === '<' ? `M${q(1.5, -3)}L${q(-1.5, 0)}L${q(1.5, 3)}`
      : g === '>' ? `M${q(-1.5, -3)}L${q(1.5, 0)}L${q(-1.5, 3)}`
      : g === '-' || g === '−' ? `M${q(-3, 0)}L${q(3, 0)}`
      : g === '*' ? `M${Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + (k * Math.PI) / 5; const rr = k % 2 ? 2 : 4.6; return q(rr * Math.cos(a), rr * Math.sin(a)); }).join('L')}Z`
      : '';
    if (glyphPath) {
      contentParts.push(`<path d="${glyphPath}" fill="${g === '*' ? palette.text : 'none'}" stroke="${palette.text}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />`);
    } else {
      drawPlainText(g, col, centerY, palette.text, undefined, 600);
    }
  };

  const drawBracketRect = (
    rawTok: string,
    tokCol: number,
    r: number,
    centerY: number,
    isNested: boolean,
    isActiveTab = false,
    outline = false
  ) => {
    const inner = rawTok.slice(1, -1);
    const tokCols = cpLen(rawTok);
    // A one-character special button (`[+]` `[#]`) is a square: its height shrinks to its width.
    const isMinor = !isNested && SINGLE_CHAR_BRACKET_RE.test(inner);
    let bx = +(padX + tokCol * cellW + 1).toFixed(1);
    let bw = +(tokCols * cellW - 2).toFixed(1);
    const padTop = isNested ? rectPadY + 2.5 : rectPadY;
    let by = +(rowTop[r] + padTop).toFixed(1);
    let bh = +(rowH[r] - padTop * 2).toFixed(1);
    // `[ ? ]` (one space each side) is a square; wider padding like `[    +   ]` stays a rectangle.
    const isPaddedMinor = !isNested && !isMinor && inner.length === 3 && inner[0] === ' ' && inner[2] === ' ' && MINOR_BRACKET_RE.test(inner[1]);
    if (isMinor || isPaddedMinor) {
      const side = isPaddedMinor ? bh : Math.min(bw, bh, MINOR_SIDE);
      by = +(by + (bh - side) / 2).toFixed(1);
      bx = +(bx + (bw - side) / 2).toFixed(1);
      bh = bw = side;
    }
    const textSize = isNested ? +(fontSize - 1).toFixed(1) : fontSize;
    // Buttons/chips read medium-weight; inputs (`___` fill) and dropdowns (trailing `v`) stay regular.
    const isButton = !isFieldBracket(inner, isNested ? '' : grid[r].slice(0, tokCol).join(''));
    const textWeight = isButton ? 500 : 400;

    // 1. Toggle pattern: [  |O] (ON) or [O|  ] (OFF)
    if (/^\s+\|?\s*[oO0●]\s*$/.test(inner) && (inner.includes('|') || inner.length >= 3)) {
      drawToggle(bx, by, bw, bh, true);
      return;
    }
    if (/^\s*[oO0●]\s*\|?\s+$/.test(inner) && (inner.includes('|') || inner.length >= 3)) {
      drawToggle(bx, by, bw, bh, false);
      return;
    }

    // 2. Nested brackets: [ [Hoverboard x] [Jacket x] + Add... ]
    if (!isNested && /\[[^\]\n]+\]/.test(inner)) {
      const outerPath = sketchRectPath(bx, by, bw, bh, 5, CONTROL_WOBBLE);
      contentParts.push(
        `<path d="${outerPath}" fill="${palette.rectFill}" stroke="${palette.rectStroke}" stroke-width="1.25" stroke-linejoin="round" />`
      );
      const subRe = /\[[^\]\n]+\]/g;
      let lastSub = 0;
      let subm: RegExpExecArray | null;
      while ((subm = subRe.exec(inner)) !== null) {
        if (subm.index > lastSub) {
          drawPlainText(inner.slice(lastSub, subm.index), tokCol + 1 + cpLen(inner.slice(0, lastSub)), centerY, palette.mutedText);
        }
        drawBracketRect(subm[0], tokCol + 1 + cpLen(inner.slice(0, subm.index)), r, centerY, true);
        lastSub = subm.index + subm[0].length;
      }
      if (lastSub < inner.length) {
        drawPlainText(inner.slice(lastSub), tokCol + 1 + cpLen(inner.slice(0, lastSub)), centerY, palette.mutedText);
      }
      return;
    }

    // 3. Uniform rounded wiggly rectangle (or highlighted active tab)
    // Buttons get a light tint: a colour from their wording, else neutral grey. Inputs and dropdowns stay untinted.
    const tone = isButton && !isActiveTab ? buttonTone(inner) : null;
    const toneColor = tone === 'negative' ? palette.danger : tone === 'warning' ? palette.warning : tone === 'positive' ? palette.success : palette.mutedText;
    const fill = outline ? palette.rectFill : tone ? toneColor : isActiveTab || isNested ? palette.chipFill : palette.rectFill;
    const stroke = tone ? toneColor : isActiveTab ? palette.accent : isNested ? palette.chipStroke : palette.rectStroke;
    const strokeW = isActiveTab ? '1.35' : '1.2';
    const fillOpacityAttr = tone && !outline ? ` fill-opacity="${tone === 'neutral' ? 0.08 : 0.12}"` : '';
    const strokeOpacityAttr = tone ? ' stroke-opacity="0.7"' : '';

    const rx = isNested ? 4 : 5;
    const rectPath = sketchRectPath(bx, by, bw, bh, rx, isNested ? 0.35 : CONTROL_WOBBLE);
    contentParts.push(
      `<path d="${rectPath}" fill="${fill}"${fillOpacityAttr} stroke="${stroke}"${strokeOpacityAttr} stroke-width="${strokeW}" stroke-linejoin="round" />`
    );
    if (isActiveTab && r + 1 < rows) {
      const ruleY = cy(r + 1);
      contentParts.push(
        `<path d="${sketchLinePath(bx + 1, ruleY, bx + bw - 1, ruleY, 0.35)}" fill="none" stroke="${palette.accent}" stroke-width="2.6" stroke-linecap="round" />`
      );
    }

    // Icon button `[+]` `[-]` `[<]` `[>]` `[?]` `[!]` `[*]`: same box as any button, with the glyph drawn as a shape.
    if (ICON_GLYPH_RE.test(inner)) {
      drawIconGlyph(inner, bx + bw / 2, centerY, centerY, tokCol + 1);
      return;
    }

    // 4. Internal vertical separator(s) `|`
    if (inner.includes('|')) {
      let segStart = 0;
      const innerChars = Array.from(inner);
      for (let k = 0; k <= innerChars.length; k++) {
        if (k === innerChars.length || innerChars[k] === '|') {
          if (k > segStart) {
            drawPlainText(innerChars.slice(segStart, k).join(''), tokCol + 1 + segStart, centerY, undefined, textSize, textWeight, true);
          }
          if (k < innerChars.length && innerChars[k] === '|') {
            const sx = cx(tokCol + 1 + k);
            const sepPath = sketchLinePath(sx, by, sx, by + bh, 0.3);
            contentParts.push(`<path d="${sepPath}" fill="none" stroke="${palette.sepStroke}" stroke-width="1.2" />`);
          }
          segStart = k + 1;
        }
      }
    } else {
      drawPlainText(inner, tokCol + 1, centerY, undefined, textSize, textWeight, true);
    }
  };

  interface InlineToken {
    type: 'bracket' | 'radio' | 'parenIcon' | 'parenToggle' | 'parenButton' | 'braceButton' | 'disabled' | 'pill';
    index: number;
    raw: string;
  }

  // A padded `( text )`, `{ text }` or `~text~` is a control only when it stands apart: at the edge of its cell or
  // with 2+ spaces on each side. Inline prose such as "see ( optional ) here" stays text.
  const standsApart = (seg: string, index: number, length: number): boolean =>
    /^\s*$|\s{2}$/.test(seg.slice(0, index)) && /^\s*$|^\s{2}/.test(seg.slice(index + length));

  // A 3-char icon token (`(+)`, `{-}`) counts only with a space or the line edge on both sides.
  const iconStandsAlone = (seg: string, i: number): boolean =>
    (i === 0 || /\s/.test(seg[i - 1])) && (i + 3 >= seg.length || /\s/.test(seg[i + 3]));

  const scanTokens = (seg: string): InlineToken[] => {
    const tokens: InlineToken[] = [];
    const candidates: InlineToken[] = [];
    let i = 0;
    while (i < seg.length) {
      if (seg[i] === '[') {
        let depth = 1;
        let k = i + 1;
        while (k < seg.length && depth > 0) {
          if (seg[k] === '[') depth++;
          else if (seg[k] === ']') depth--;
          k++;
        }
        if (depth === 0) {
          tokens.push({ type: 'bracket', index: i, raw: seg.slice(i, k) });
          i = k;
          continue;
        }
      }
      if (seg[i] === '(') {
        const sub = seg.slice(i);
        const radioM = sub.match(/^\([ oO*●◉]\)/);
        if (radioM) {
          tokens.push({ type: 'radio', index: i, raw: radioM[0] });
          i += radioM[0].length;
          continue;
        }
        // `(+)` `(-)` `(?)` `(!)` `(<)` `(>)` alone between spaces are round icon buttons. Prose like `f(x)` or `(i)` is not matched.
        const iconM = sub.match(/^\([+\-−?!<>]\)/);
        if (iconM && iconStandsAlone(seg, i)) {
          tokens.push({ type: 'parenIcon', index: i, raw: iconM[0] });
          i += iconM[0].length;
          continue;
        }
        const toggleM = sub.match(/^\(\s+[oO0●]\s*\)|^\(\s*[oO0●]\s+\)/);
        if (toggleM && toggleM[0].length >= 5) {
          tokens.push({ type: 'parenToggle', index: i, raw: toggleM[0] });
          i += toggleM[0].length;
          continue;
        }
        // A tight, short `(Active)` or `(3)` that stands apart is a status or count pill.
        const pill = matchPill(sub);
        if (pill && standsApart(seg, i, pill.length)) {
          tokens.push({ type: 'pill', index: i, raw: pill });
          i += pill.length;
          continue;
        }
        // A number next to a control, e.g. `(3) [Inbox]`, is a count pill; see the post-pass below.
        if (pill && /^\(\d+\)$/.test(pill)) candidates.push({ type: 'pill', index: i, raw: pill });
        // A tight `(Cancel)` directly next to another control (one space) is a secondary button; see the post-pass below.
        const tightParen = sub.match(/^\((?=[A-Za-z])[^()\s][^()]{2,}\)/);
        if (tightParen && !tokens.some((t) => t.index === i)) {
          candidates.push({ type: 'parenButton', index: i, raw: tightParen[0] });
        }
        // Padded parentheses `( Secondary )` are an outlined button.
        const parenBtn = sub.match(/^\(\s+[^()\s](?:[^()]*[^()\s])?\s+\)/);
        if (parenBtn && standsApart(seg, i, parenBtn[0].length)) {
          tokens.push({ type: 'parenButton', index: i, raw: parenBtn[0] });
          i += parenBtn[0].length;
          continue;
        }
      }
      // Padded braces `{ Save }` are a button; tight `{Scheme}` and `{{Name}}` are placeholders.
      if (seg[i] === '{') {
        const braceIcon = seg.slice(i).match(/^\{[+\-−?!<>*]\}/);
        if (braceIcon && iconStandsAlone(seg, i)) {
          tokens.push({ type: 'parenIcon', index: i, raw: braceIcon[0] });
          i += braceIcon[0].length;
          continue;
        }
        const braceBtn = seg.slice(i).match(/^\{\s+[^{}\s](?:[^{}]*[^{}\s])?\s+\}/);
        if (braceBtn && standsApart(seg, i, braceBtn[0].length)) {
          tokens.push({ type: 'braceButton', index: i, raw: braceBtn[0] });
          i += braceBtn[0].length;
          continue;
        }
      }
      // `~Disabled~` marks a disabled control.
      if (seg[i] === '~' && (i === 0 || seg[i - 1] === ' ')) {
        const disabled = seg.slice(i).match(/^~[^~\s]+~/);
        if (disabled && standsApart(seg, i, disabled[0].length)) {
          tokens.push({ type: 'disabled', index: i, raw: disabled[0] });
          i += disabled[0].length;
          continue;
        }
      }
      i++;
    }
    // Tight candidates become buttons (words) or pills (numbers) only when a real control touches them, e.g. `(Cancel) [Confirm]`.
    const controls = tokens.filter((t) => t.type === 'bracket' || t.type === 'parenButton' || t.type === 'braceButton');
    const touches = (cand: InlineToken): boolean =>
      controls.some((t) => {
        const gap = t.index >= cand.index + cand.raw.length ? seg.slice(cand.index + cand.raw.length, t.index) : seg.slice(t.index + t.raw.length, cand.index);
        return gap.length <= 1 && /^\s*$/.test(gap) && (t.index >= cand.index + cand.raw.length || t.index + t.raw.length <= cand.index);
      });
    for (const cand of candidates) if (touches(cand)) tokens.push(cand);
    return tokens.sort((a, b) => a.index - b.index);
  };

  for (let r = 0; r < rows; r++) {
    let c = 0;
    const centerY = cy(r);
    while (c < cols) {
      if (isStruct[r][c] || isGraphic[r][c]) {
        c++;
        continue;
      }
      const segStart = c;
      while (c < cols && !isStruct[r][c] && !isGraphic[r][c]) c++;
      const seg = grid[r].slice(segStart, c).join('');
      if (!seg.trim()) continue;

      const segChars = Array.from(seg);
      const segMap = segChars.length !== seg.length ? buildUtf16ToColMap(segChars) : null;
      const segCol = (u16Idx: number): number => segStart + (segMap ? (segMap[u16Idx] ?? segChars.length) : u16Idx);

      const tokens = scanTokens(seg);
      const hasRuleBelow = (() => {
        if (r + 1 >= rows) return false;
        const firstNonSpace = segChars.findIndex((ch) => ch !== ' ');
        let lastNonSpace = segChars.length - 1;
        while (lastNonSpace >= 0 && segChars[lastNonSpace] === ' ') lastNonSpace--;
        const span = lastNonSpace - firstNonSpace + 1;
        if (span < 6) return false;
        let linked = 0;
        for (let k = firstNonSpace; k < lastNonSpace; k++) {
          if (linkR[r + 1][segStart + k]) linked++;
        }
        return linked / Math.max(1, span - 1) >= 0.7;
      })();
      // A `|` at the very edge of the segment is a stray/misaligned border, not a tab separator.
      const hasInnerPipe = seg.trim().replace(/^\||\|$/g, '').includes('|');
      const isTabSegment =
        hasRuleBelow && hasInnerPipe && tokens.some((t) => t.type === 'bracket');

      const headerWeight = isChromeRow[r] ? 600 : 400;
      const drawSegText = (slice: string, startCol: number) => {
        if (!isTabSegment || !slice.includes('|')) {
          const primary = primaryBoxes.some((pb) => pb.r1 + 1 === r && segStart > pb.c1 && segStart < pb.c2);
          drawPlainText(slice, startCol, centerY, isTabSegment ? palette.mutedText : primary ? palette.accent : undefined, undefined, primary ? 600 : headerWeight);
          return;
        }
        const chars = Array.from(slice);
        let runStart = 0;
        for (let k = 0; k <= chars.length; k++) {
          if (k === chars.length || chars[k] === '|') {
            if (k > runStart) {
              drawPlainText(chars.slice(runStart, k).join(''), startCol + runStart, centerY, palette.mutedText, undefined, headerWeight);
            }
            if (k < chars.length && chars[k] === '|') {
              const tx = cx(startCol + k);
              contentParts.push(
                `<path d="${sketchLinePath(tx, centerY - 6, tx, centerY + 6, 0.25)}" fill="none" stroke="${palette.sepStroke}" stroke-width="1.2" stroke-linecap="round" />`
              );
            }
            runStart = k + 1;
          }
        }
      };

      let cursor = 0;
      for (const tok of tokens) {
        if (tok.index > cursor) {
          drawSegText(seg.slice(cursor, tok.index), segCol(cursor));
        }
        const tokCol = segCol(tok.index);

        if (tok.type === 'bracket') {
          drawBracketRect(tok.raw, tokCol, r, centerY, false, isTabSegment);
        } else if (tok.type === 'radio') {
          const selected = tok.raw !== '( )';
          const rcx = cx(tokCol + 1);
          const rcy = cy(r);
          contentParts.push(
            `<path d="${sketchCirclePath(rcx, rcy, 6.5, 0.45)}" fill="${palette.surfaceFill}" stroke="${selected ? palette.accent : palette.rectStroke}" stroke-width="1.45" stroke-linejoin="round" />`
          );
          if (selected) {
            contentParts.push(`<path d="${sketchCirclePath(rcx, rcy, 3.2, 0.32)}" fill="${palette.accent}" />`);
          }
        } else if (tok.type === 'parenIcon') {
          const g = tok.raw[1];
          const icx = cx(tokCol + 1);
          const icy = cy(r);
          // Same height as a `[+]` button. `(+)` is round, `{+}` is an outlined box.
          const ibw = cpLen(tok.raw) * cellW - 2;
          const ibh = rowH[r] - rectPadY * 2;
          const side = Math.min(ibw, ibh, MINOR_SIDE); // same square as `[+]`
          const iconColor = g === '?' || g === '!' ? palette.warning : palette.mutedText;
          const shape = tok.raw[0] === '('
            ? sketchCirclePath(icx, icy, side / 2, 0.45)
            : sketchRectPath(icx - side / 2, icy - side / 2, side, side, 4, 0.35);
          contentParts.push(
            `<path d="${shape}" fill="${iconColor}" fill-opacity="${g === '?' || g === '!' ? 0.12 : 0.08}" stroke="${iconColor}" stroke-opacity="0.7" stroke-width="1.2" stroke-linejoin="round" />`
          );
          drawIconGlyph(g, icx, icy, centerY, tokCol + 1);
        } else if (tok.type === 'braceButton' || tok.type === 'parenButton') {
          drawBracketRect(`[${tok.raw.slice(1, -1)}]`, tokCol, r, centerY, false, false, tok.type === 'parenButton');
        } else if (tok.type === 'pill') {
          const ph = Math.min(18, rowH[r] - 4);
          const px = +(padX + tokCol * cellW + 1).toFixed(1);
          const pw = +(cpLen(tok.raw) * cellW - 2).toFixed(1);
          contentParts.push(
            `<rect class="wf-pill" x="${px}" y="${+(centerY - ph / 2).toFixed(1)}" width="${pw}" height="${ph}" rx="${ph / 2}" fill="${palette.mutedText}" fill-opacity="0.14" stroke="none" />`
          );
          drawPlainText(tok.raw.slice(1, -1), tokCol + 1, centerY, undefined, fontSize - 1, 500);
        } else if (tok.type === 'disabled') {
          const dx = +(padX + tokCol * cellW + 1).toFixed(1);
          const dw = +(cpLen(tok.raw) * cellW - 2).toFixed(1);
          const dy = +(rowTop[r] + rectPadY).toFixed(1);
          contentParts.push(
            `<path d="${sketchRectPath(dx, dy, dw, +(rowH[r] - rectPadY * 2).toFixed(1), 5, CONTROL_WOBBLE)}" fill="none" stroke="${palette.mutedText}" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="3 2.5" stroke-linejoin="round" />`
          );
          drawPlainText(tok.raw.slice(1, -1), tokCol + 1, centerY, palette.mutedText);
        } else if (tok.type === 'parenToggle') {
          const inner = tok.raw.slice(1, -1);
          const isOn = /^\s+[oO0●]/.test(inner);
          const bx = +(padX + tokCol * cellW + 1).toFixed(1);
          const bw = +(cpLen(tok.raw) * cellW - 2).toFixed(1);
          const by = +(rowTop[r] + rectPadY).toFixed(1);
          drawToggle(bx, by, bw, rowH[r] - rectPadY * 2, isOn);
        }
        cursor = tok.index + tok.raw.length;
      }
      if (cursor < seg.length) {
        drawSegText(seg.slice(cursor), segCol(cursor));
      }
    }
  }

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" role="img" aria-label="ASCII wireframe preview" style="max-width:100%; height:auto; background:${palette.bg};">
  <rect width="${svgW}" height="${svgH}" fill="${palette.bg}" />
  <g class="wf-boxes">${boxParts.join('\n    ')}</g>
  <g class="wf-lines">${lineParts.join('\n    ')}</g>
  <g class="wf-graphics">${graphicParts.join('\n    ')}</g>
  <g class="wf-content">${contentParts.join('\n    ')}</g>
</svg>`;

  return {
    svg: sanitizeSvg(rawSvg),
    stats: {
      rows,
      cols,
      boxes: rawBoxes.length,
      floatingBoxes: rawBoxes.filter((b) => b.isFloating).length,
      lines: lineParts.length,
      sliders: sliders.length,
      progressBars: unicodeProgressBars.length + asciiProgressBars.length,
      sparklines: sparklines.length,
    },
  };
}
