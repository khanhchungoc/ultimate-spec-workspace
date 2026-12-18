import DOMPurify from 'dompurify';
import { isGherkinBlock } from './gherkin.ts';
import { escapeHtml } from './renderer.ts';

export const DEFAULT_WIREFRAME_THRESHOLD = 4;
export const WIREFRAME_MAX_ROWS = 300;
export const WIREFRAME_MAX_COLS = 300;
export const WIREFRAME_MAX_CELLS = 25_000;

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

export interface WireframeScreen {
  title: string;
  ascii: string;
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
  trackFill: string;
  barPrimaryFill: string;
  barSecondaryFill: string;
  shadowColor: string;
  shadowOpacity: string;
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

export interface RenderedWireframeScreen {
  title: string;
  svg: string;
  stats: WireframeStats;
}

export interface WireframeBlockResult {
  screens: RenderedWireframeScreen[];
  combinedSvg: string;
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
  trackFill: 'rgba(15, 23, 42, 0.08)',
  barPrimaryFill: '#475569',
  barSecondaryFill: 'rgba(15, 23, 42, 0.08)',
  shadowColor: '#000000',
  shadowOpacity: '0.09',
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
  trackFill: 'rgba(237, 237, 237, 0.12)',
  barPrimaryFill: '#a1a1a6',
  barSecondaryFill: 'rgba(237, 237, 237, 0.12)',
  shadowColor: '#000000',
  shadowOpacity: '0.28',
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
    trackFill: `var(--sb-badge-bg, ${fb.trackFill})`,
    barPrimaryFill: `var(--sb-secondary, ${fb.barPrimaryFill})`,
    barSecondaryFill: `var(--sb-badge-bg, ${fb.barSecondaryFill})`,
    shadowColor: fb.shadowColor,
    shadowOpacity: fb.shadowOpacity,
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
    trackFill: badgeBg,
    barPrimaryFill: secondary,
    barSecondaryFill: badgeBg,
    shadowColor: fb.shadowColor,
    shadowOpacity: fb.shadowOpacity,
    fontFamily: pick('--sb-font-mono', fb.fontFamily),
  };
}

// =========================================================================
// Detection & Screen Splitting
// =========================================================================

const DETECTION_PATTERNS = {
  horizontal: /^[ \t]*[+┌┬┐├┼┤└┴┘╔╦╗╠╬╣╚╩╝][-=─━═+┬┴┼╦╩╬]{3,}/m,
  vertical: /^\s*[|│┃║].*[|│┃║]\s*$/m,
  boxDrawing: /[┌┐└┘├┤┬┴┼─│╔╗╚╝═║]/,
  controls: /\[[^\]\n]{1,65}\]/g,
  columns: /^.*\|.*\|.*$/m,
  checks: /\[[ xX\-]\]|\([ oO*]\)/g,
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

/** Single-source guard deciding whether a Markdown fenced code block renders as a wireframe preview. */
export function isWireframeCodeBlock(code: string, lang: string | null | undefined): boolean {
  if (!isWireframeFenceLang(lang)) return false;
  if (!code || !code.trim()) return false;
  if (isGherkinBlock(code, lang)) return false;
  if (!isWithinWireframeLimits(code)) return false;
  return detectWireframe(code).isWireframe;
}

function isOuterHorizontalBorder(line: string): boolean {
  const t = line.trim();
  return /^[+┌┐└┘╔╗╚╝├┤][-─━═=┬┴┼╦╩╬+]{3,}[+┌┐└┘╔╗╚╝├┤]$/.test(t);
}

function isFramedLine(line: string): boolean {
  const t = line.trim();
  if (isOuterHorizontalBorder(t)) return true;
  return /^[|│┃║├╠].*[|│┃║┤╣]$/.test(t);
}

export function splitIntoScreens(rawText: string): WireframeScreen[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const screens: WireframeScreen[] = [];
  let currentLines: string[] = [];
  let pendingTitle = '';
  let insideOuterBox = false;

  const isTopBorder = (t: string): boolean => /^[+┌╔][-─━═=┬╦+]{3,}[+┐╗]$/.test(t);
  const isBottomBorder = (t: string): boolean => /^[+└╚][-─━═=┴╩+]{3,}[+┘╝]$/.test(t);

  const flush = () => {
    while (currentLines.length && !currentLines[0].trim()) currentLines.shift();
    while (currentLines.length && !currentLines[currentLines.length - 1].trim()) currentLines.pop();
    if (currentLines.length > 0) {
      screens.push({ title: pendingTitle, ascii: currentLines.join('\n') });
      currentLines = [];
      pendingTitle = '';
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      if (!insideOuterBox && currentLines.length > 0) {
        flush();
      } else if (insideOuterBox) {
        currentLines.push(line);
      }
      continue;
    }

    if (!insideOuterBox && !isFramedLine(trimmed)) {
      if (currentLines.length > 0) flush();
      pendingTitle = pendingTitle ? `${pendingTitle} — ${trimmed}` : trimmed;
      continue;
    }

    if (!insideOuterBox && isTopBorder(trimmed)) {
      insideOuterBox = true;
      currentLines.push(line);
      continue;
    }

    currentLines.push(line);

    if (insideOuterBox && isBottomBorder(trimmed)) {
      const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
      if (!nextLine || !isFramedLine(nextLine) || isTopBorder(nextLine)) {
        insideOuterBox = false;
        flush();
      }
    }
  }
  flush();

  if (screens.length === 0) {
    return [{ title: '', ascii: rawText.trim() }];
  }
  return screens;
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

const MAX_EDGE_DRIFT = 2;

/**
 * Hand-typed wireframes often leave a row's closing `|` a space or two off the box edge. Within a run of
 * consecutive rows that end on a border character, snap such outliers onto the column most rows agree on
 * by trimming or adding the blank space just before the `|`. Mutates `lines`.
 */
function alignRightEdges(lines: string[]): void {
  const cells = lines.map((l) => Array.from(l));
  const lastCol = cells.map((c) => {
    let e = c.length - 1;
    while (e >= 0 && c[e] === ' ') e--;
    return e;
  });
  const isEdge = (r: number): boolean => lastCol[r] >= 0 && EDGE_END_CHARS.has(cells[r][lastCol[r]]);

  let r = 0;
  while (r < lines.length) {
    if (!isEdge(r)) {
      r++;
      continue;
    }
    let end = r;
    while (end + 1 < lines.length && isEdge(end + 1)) end++;
    const runLen = end - r + 1;
    if (runLen >= 3) {
      // Corner rows (`+----+`) are the box's true edge; without two of them, go with the majority of rows.
      const rows = Array.from({ length: runLen }, (_, k) => r + k);
      const corners = rows.filter((k) => !V_SET.has(cells[k][lastCol[k]]));
      const mode = (ks: number[]): [number, number] => {
        const freq = new Map<number, number>();
        for (const k of ks) freq.set(lastCol[k], (freq.get(lastCol[k]) ?? 0) + 1);
        return [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
      };
      const [cornerCol, cornerCount] = corners.length >= 2 ? mode(corners) : [-1, 0];
      const [rowCol, rowCount] = mode(rows);
      const target = cornerCount >= 2 ? cornerCol : rowCount * 2 > runLen ? rowCol : -1;
      if (target >= 0) {
        for (const k of rows) {
          const e = lastCol[k];
          const drift = e - target;
          if (drift === 0 || Math.abs(drift) > MAX_EDGE_DRIFT || !V_SET.has(cells[k][e])) continue;
          if (drift > 0) {
            if (!cells[k].slice(e - drift, e).every((ch) => ch === ' ')) continue;
            cells[k].splice(e - drift, drift);
          } else {
            cells[k].splice(e, 0, ...Array<string>(-drift).fill(' '));
          }
          lines[k] = cells[k].join('');
        }
      }
    }
    r = end + 1;
  }
}

function sketchLinePath(x1: number, y1: number, x2: number, y2: number, amplitude: number): string {
  const rand = makeRand(hashSeed(x1, y1, x2, y2));
  const parts = [`M${fmt(x1)} ${fmt(y1)}`];
  appendSketchSegment(parts, x1, y1, x2, y2, amplitude, rand);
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

let filterIdCounter = 0;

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
/** Inline glyph tokens: group 1 = arrow (`->` `=>` `<-` `<=`); a lone ` *` after a label; a standalone `v` `^` `<` `>` (chevron, group 2); `x`/`X` is a close cross, but only inside a button. */
const GLYPH_TOKEN_RE = /(?<![-=<>])(->|=>|<-|<=)(?![-=<>])|(?<=\S )\*(?=\s|$|:)|(?<=^|\s)([v^<>xX])(?=\s|$)/g;
const V_SET = new Set(['|', '│', '┃', '║']);
const EDGE_END_CHARS = new Set([...V_SET, '+', '┐', '┘', '┤', '╗', '╝', '╣', '╮', '╯']);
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
]);

const LEFT_SET = new Set(['-', '=', '─', '━', '═', '+', '┐', '┘', '┤', '┬', '┴', '┼', '╗', '╝', '╣', '╦', '╩', '╬']);
const RIGHT_SET = new Set(['-', '=', '─', '━', '═', '+', '┌', '└', '├', '┬', '┴', '┼', '╔', '╚', '╠', '╦', '╩', '╬']);
const UP_SET = new Set(['|', '│', '┃', '║', '+', '└', '┘', '├', '┤', '┴', '┼', '╚', '╝', '╠', '╣', '╩', '╬']);
const DOWN_SET = new Set(['|', '│', '┃', '║', '+', '┌', '┐', '├', '┤', '┬', '┼', '╔', '╗', '╠', '╣', '╦', '╬']);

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
  const filterId = options.filterIdPrefix
    ? `${options.filterIdPrefix}`
    : `wf-shadow-${++filterIdCounter}`;

  const rawLines = ascii.replace(/\r\n/g, '\n').split('\n');
  while (rawLines.length && !rawLines[0].trim()) rawLines.shift();
  while (rawLines.length && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
  alignRightEdges(rawLines);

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

  const isGraphic = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const inBracket = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));

  // Step 0: Pre-pass for Sliders, Progress Bars, Charts & Bracket Protection
  const sliders: Array<{ r: number; c1: number; c2: number; thumbCol: number }> = [];
  const unicodeProgressBars: Array<{ r: number; c1: number; c2: number; filledLen: number; totalLen: number }> = [];
  const asciiProgressBars: Array<{ r: number; c1: number; c2: number; ratio: number }> = [];
  const sparklines: Array<{ r: number; c1: number; c2: number; heights: number[] }> = [];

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
  }

  // 0g. Vertical bar chart cells
  const isVBarCell = Array.from({ length: rows }, () => Array<'primary' | 'secondary' | null>(cols).fill(null));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isGraphic[r][c]) continue;
      const ch = grid[r][c];
      if (ch === '█' || ch === '░') {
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
          ((c > 0 && isH(r + 1, c - 1)) || (c < cols - 1 && isH(r + 1, c + 1)));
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

  const rawBoxes: WireBox[] = [];
  for (let r1 = 0; r1 < rows - 2; r1++) {
    for (let c1 = 0; c1 < cols - 2; c1++) {
      if (!linkR[r1][c1] || !linkD[r1][c1]) continue;
      for (let c2 = c1 + 2; c2 < cols; c2++) {
        if (!linkR[r1][c2 - 1]) break;
        if (!linkD[r1][c2]) continue;
        for (let r2 = r1 + 2; r2 < rows; r2++) {
          if (!linkD[r2 - 1][c1] || !linkD[r2 - 1][c2]) break;
          if (linkR[r2][c1] && linkR[r2][c2 - 1] && hasHPath(r2, c1, c2)) {
            rawBoxes.push({ r1, c1, r2, c2, area: (r2 - r1) * (c2 - c1), depth: 0, isFloating: false, parent: null });
          }
        }
      }
    }
  }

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

  // Step 3: Relaxed density metrics
  const cellW = 7.9;
  const cellH = 28;
  const fontSize = 12.5;
  const rectPadY = 3.5;
  const padX = 24;
  const padY = 24;
  const svgW = Math.round(cols * cellW + padX * 2);
  const svgH = Math.round(rows * cellH + padY * 2);
  const cx = (c: number): number => +(padX + c * cellW + cellW / 2).toFixed(1);
  const cy = (r: number): number => +(padY + r * cellH + cellH / 2).toFixed(1);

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

  const isSmallerOverlay = (box: WireBox): boolean =>
    box.isFloating &&
    rawBoxes.some(
      (o) =>
        o !== box &&
        box.area < o.area &&
        o.r1 < box.r2 &&
        o.r2 > box.r1 &&
        o.c1 < box.c2 &&
        o.c2 > box.c1 &&
        !(box.r1 >= o.r1 && box.c1 >= o.c1 && box.r2 <= o.r2 && box.c2 <= o.c2) &&
        !(o.r1 >= box.r1 && o.c1 >= box.c1 && o.r2 <= box.r2 && o.c2 <= box.c2)
    );

  const hasFloatingAncestor = (box: WireBox): boolean => {
    let p = box.parent;
    while (p) {
      if (p.isFloating) return true;
      p = p.parent;
    }
    return false;
  };

  const hasDirectFloatingChild = (parent: WireBox): boolean =>
    rawBoxes.some((b) => b.parent === parent && b.isFloating && !tableBoxes.has(b));

  const isTableHeaderCell = (box: WireBox): boolean => {
    let p = box.parent;
    while (p) {
      if (tableBoxes.has(p)) {
        return box.r1 === p.r1 && box.r2 < p.r2;
      }
      p = p.parent;
    }
    return false;
  };

  let hasAnyFloating = false;
  for (const b of rawBoxes) {
    const x = cx(b.c1);
    const y = cy(b.r1);
    const w = +(cx(b.c2) - x).toFixed(1);
    const h = +(cy(b.r2) - y).toFixed(1);

    let fill = palette.surfaceFill;
    let filterAttr = '';
    const shouldShadow = isSmallerOverlay(b) || (b.isFloating && !tableBoxes.has(b) && !hasFloatingAncestor(b));

    if (b.depth === 0 && hasDirectFloatingChild(b)) {
      fill = palette.backdropFill;
    } else if (shouldShadow) {
      fill = palette.surfaceFill;
      filterAttr = ` filter="url(#${filterId})"`;
      hasAnyFloating = true;
    } else if (isTableHeaderCell(b)) {
      fill = palette.insetFill;
    } else if (b.depth >= 2 && hasFloatingAncestor(b)) {
      fill = palette.insetFill;
    }

    boxParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${filterAttr} />`);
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
        const d = sketchLinePath(cx(start), cy(r), cx(c), cy(r), STRUCT_WOBBLE);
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
        const topY = V_SET.has(grid[start][c]) ? cy(start) - cellH / 2 : cy(start);
        const bottomY = r < rows && V_SET.has(grid[r][c]) ? cy(r) + cellH / 2 : cy(r);
        const d = sketchLinePath(cx(c), topY, cx(c), bottomY, STRUCT_WOBBLE);
        lineParts.push(
          `<path d="${d}" fill="none" stroke="${palette.stroke}" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />`
        );
      } else {
        r++;
      }
    }
  }

  // Layer 2b: Vector Charts, Progress Bars, Sparklines & Range Sliders
  const graphicParts: string[] = [];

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
    graphicParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3.5" fill="${palette.trackFill}" />`);
    if (fw > 0.5) {
      graphicParts.push(
        `<rect x="${x}" y="${y}" width="${fw}" height="${h}" rx="3.5" fill="${palette.barPrimaryFill}" />`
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
      const by = +(padY + r * cellH + 3).toFixed(1);
      const touchesAxisBelow = r2 + 1 < rows && isStruct[r2 + 1][c];
      const bottomY = touchesAxisBelow ? cy(r2 + 1) : padY + (r2 + 1) * cellH - 3;
      const bh = Math.max(4, +(bottomY - by).toFixed(1));
      const fill = kind === 'primary' ? palette.barPrimaryFill : palette.barSecondaryFill;
      graphicParts.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="2" fill="${fill}" />`);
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
      graphicParts.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="0.8" fill="${palette.barPrimaryFill}" />`);
    });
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
        const polyPts = points.map((p) => `${p.x},${p.y}`).join(' ');
        graphicParts.push(
          `<polyline points="${polyPts}" fill="none" stroke="${palette.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
      for (const p of points) {
        if (p.isDot) {
          graphicParts.push(
            `<circle cx="${p.x}" cy="${p.y}" r="3.6" fill="${palette.surfaceFill}" stroke="${palette.accent}" stroke-width="2" />`
          );
        }
      }
    }
  }

  // Layer 3: Text, Uniform [...] Wiggly Rectangles, Split Buttons, Toggles & Radios
  const contentParts: string[] = [];
  const CONTROL_WOBBLE = 0.5;

  const drawArrow = (tok: string, col: number, centerY: number, color: string) => {
    const x0 = padX + col * cellW + 1.5;
    const x1 = padX + (col + 2) * cellW - 1.5;
    const pointsRight = tok.endsWith('>');
    const tip = pointsRight ? x1 : x0;
    const tail = pointsRight ? x0 : x1;
    const back = pointsRight ? tip - 3.8 : tip + 3.8;
    const shafts = tok.includes('=') ? [centerY - 1.7, centerY + 1.7] : [centerY];
    const d =
      shafts.map((y) => `M${tail.toFixed(1)} ${y.toFixed(1)}H${(pointsRight ? tip - 1 : tip + 1).toFixed(1)}`).join('') +
      `M${back.toFixed(1)} ${(centerY - 3.4).toFixed(1)}L${tip.toFixed(1)} ${centerY.toFixed(1)}L${back.toFixed(1)} ${(centerY + 3.4).toFixed(1)}`;
    contentParts.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />`
    );
  };

  const drawCross = (col: number, centerY: number, color: string) => {
    const mx = padX + col * cellW + cellW / 2;
    const a = 3.4;
    const pt = (u: number, v: number) => `${(mx + u).toFixed(1)} ${(centerY + v).toFixed(1)}`;
    contentParts.push(
      `<path d="M${pt(-a, -a)}L${pt(a, a)}M${pt(a, -a)}L${pt(-a, a)}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />`
    );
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
    const chunkRe = /\S+(?: \S+)*/g;
    const fSize = customSize ?? fontSize;
    const sliceChars = Array.from(textSlice);
    const sliceMap = sliceChars.length !== textSlice.length ? buildUtf16ToColMap(sliceChars) : null;
    const offsetCol = (u16Idx: number): number => (sliceMap ? (sliceMap[u16Idx] ?? sliceChars.length) : u16Idx);

    // textLength pins text to the character grid so it lines up with the box lines and with glyphs drawn between pieces.
    const emitText = (txt: string, col: number, fill: string, w: number) => {
      const body = txt.trim();
      if (!body) return;
      const x = +(padX + (col + (txt.length - txt.trimStart().length)) * cellW).toFixed(1);
      const fitAttr = ` textLength="${+(Array.from(body).length * cellW).toFixed(1)}" lengthAdjust="spacing"`;
      contentParts.push(
        `<text x="${x}" y="${centerY}" dominant-baseline="central" fill="${fill}" font-family="${escapeHtml(palette.fontFamily)}" font-size="${fSize}" font-weight="${w}"${fitAttr}>${escapeHtml(body)}</text>`
      );
    };

    let cm: RegExpExecArray | null;
    while ((cm = chunkRe.exec(textSlice)) !== null) {
      const txt = cm[0];
      const isMuted = /^(\d+\/\d+|~.*~)$/i.test(txt);
      const fill = customColor || (isMuted ? palette.mutedText : palette.text);
      // Split the chunk around glyph tokens (arrows, required `*`, dropdown `v`); the rest stays plain text.
      const tokens = [...txt.matchAll(GLYPH_TOKEN_RE)].filter((m) => inButton || !/^[xX]$/.test(m[2] ?? ''));
      let last = 0;
      for (const tm of tokens) {
        const idx = tm.index ?? 0;
        emitText(txt.slice(last, idx), startCol + offsetCol(cm.index + last), fill, weight);
        const col = startCol + offsetCol(cm.index + idx);
        if (tm[1]) drawArrow(tm[1], col, centerY, fill);
        else if (tm[0] === '*') emitText('*', col, palette.danger, 700);
        else if (/^[xX]$/.test(tm[2])) drawCross(col, centerY, fill);
        else drawChevron(tm[2], col, centerY, fill);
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

  const drawBracketRect = (
    rawTok: string,
    tokCol: number,
    r: number,
    centerY: number,
    isNested: boolean,
    isActiveTab = false
  ) => {
    const inner = rawTok.slice(1, -1);
    const tokCols = cpLen(rawTok);
    const bx = +(padX + tokCol * cellW + 1).toFixed(1);
    const bw = +(tokCols * cellW - 2).toFixed(1);
    const padTop = isNested ? rectPadY + 2.5 : rectPadY;
    const by = +(padY + r * cellH + padTop).toFixed(1);
    const bh = +(cellH - padTop * 2).toFixed(1);
    const textSize = isNested ? +(fontSize - 1).toFixed(1) : fontSize;
    // Buttons/chips read semi-bold; inputs (`___` fill) and dropdowns (trailing `v`) stay regular.
    const textWeight = /_{2,}|\sv\s*$/.test(inner) ? 400 : 600;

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
    const fill = isActiveTab ? palette.chipFill : isNested ? palette.chipFill : palette.rectFill;
    const stroke = isActiveTab ? palette.accent : isNested ? palette.chipStroke : palette.rectStroke;
    const strokeW = isActiveTab ? '1.35' : '1.2';
    const rx = isNested ? 4 : 5;
    const rectPath = sketchRectPath(bx, by, bw, bh, rx, isNested ? 0.35 : CONTROL_WOBBLE);
    contentParts.push(
      `<path d="${rectPath}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round" />`
    );
    if (isActiveTab && r + 1 < rows) {
      const ruleY = cy(r + 1);
      contentParts.push(
        `<path d="${sketchLinePath(bx + 1, ruleY, bx + bw - 1, ruleY, 0.35)}" fill="none" stroke="${palette.accent}" stroke-width="2.6" stroke-linecap="round" />`
      );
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
    type: 'bracket' | 'radio' | 'parenToggle';
    index: number;
    raw: string;
  }

  const scanTokens = (seg: string): InlineToken[] => {
    const tokens: InlineToken[] = [];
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
        const radioM = sub.match(/^\([ oO*]\)/);
        if (radioM) {
          tokens.push({ type: 'radio', index: i, raw: radioM[0] });
          i += radioM[0].length;
          continue;
        }
        const toggleM = sub.match(/^\(\s+[oO0●]\s*\)|^\(\s*[oO0●]\s+\)/);
        if (toggleM && toggleM[0].length >= 5) {
          tokens.push({ type: 'parenToggle', index: i, raw: toggleM[0] });
          i += toggleM[0].length;
          continue;
        }
      }
      i++;
    }
    return tokens;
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

      const drawSegText = (slice: string, startCol: number) => {
        if (!isTabSegment || !slice.includes('|')) {
          drawPlainText(slice, startCol, centerY, isTabSegment ? palette.mutedText : undefined);
          return;
        }
        const chars = Array.from(slice);
        let runStart = 0;
        for (let k = 0; k <= chars.length; k++) {
          if (k === chars.length || chars[k] === '|') {
            if (k > runStart) {
              drawPlainText(chars.slice(runStart, k).join(''), startCol + runStart, centerY, palette.mutedText);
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
        } else if (tok.type === 'parenToggle') {
          const inner = tok.raw.slice(1, -1);
          const isOn = /^\s+[oO0●]/.test(inner);
          const bx = +(padX + tokCol * cellW + 1).toFixed(1);
          const bw = +(cpLen(tok.raw) * cellW - 2).toFixed(1);
          const by = +(padY + r * cellH + rectPadY).toFixed(1);
          drawToggle(bx, by, bw, cellH - rectPadY * 2, isOn);
        }
        cursor = tok.index + tok.raw.length;
      }
      if (cursor < seg.length) {
        drawSegText(seg.slice(cursor), segCol(cursor));
      }
    }
  }

  const defs = hasAnyFloating
    ? `\n  <defs>\n    <filter id="${filterId}" x="-25%" y="-25%" width="150%" height="150%">\n      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="${palette.shadowColor}" flood-opacity="${palette.shadowOpacity}" />\n    </filter>\n  </defs>`
    : '';

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" role="img" aria-label="ASCII wireframe preview" style="max-width:100%; height:auto; background:${palette.bg};">${defs}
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

export function renderWireframeBlock(
  rawCode: string,
  options: WireframeRenderOptions = {}
): WireframeBlockResult {
  const rawScreens = splitIntoScreens(rawCode);
  const screens: RenderedWireframeScreen[] = [];

  for (let i = 0; i < rawScreens.length; i++) {
    const sc = rawScreens[i];
    const screenOpts: WireframeRenderOptions = options.filterIdPrefix
      ? { ...options, filterIdPrefix: `${options.filterIdPrefix}-${i + 1}` }
      : options;
    const res = renderWireframeSvg(sc.ascii, screenOpts);
    if (res.svg) {
      screens.push({
        title: sc.title || (rawScreens.length > 1 ? `Screen ${i + 1}` : ''),
        svg: res.svg,
        stats: res.stats,
      });
    }
  }

  return {
    screens,
    combinedSvg: screens.map((s) => s.svg).join('\n\n'),
  };
}
