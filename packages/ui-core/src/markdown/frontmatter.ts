export interface FrontmatterLineMeta {
  key: string;
  /** 0-based line index in the markdown document. */
  lineIndex: number;
  scalarEditable: boolean;
  rawValue: string;
}

interface LineSegment {
  text: string;
  eol: string;
}

const KEY_LINE_RE = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')(\s*:)(.*)$/;

function splitLineSegments(markdown: string): LineSegment[] {
  const segments: LineSegment[] = [];
  const re = /\r\n|\n/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(markdown)) !== null) {
    segments.push({
      text: markdown.slice(lastIndex, match.index),
      eol: match[0],
    });
    lastIndex = match.index + match[0].length;
  }

  segments.push({
    text: markdown.slice(lastIndex),
    eol: '',
  });

  return segments;
}

function unquoteYamlScalar(value: string): string {
  const s = value.trim();
  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function findFrontmatterBounds(lines: string[]): { startIdx: number; endIdx: number } | null {
  const firstLine = (lines[0] ?? '').replace(/^\uFEFF/, '');
  if (!/^---[ \t]*$/.test(firstLine)) return null;

  let closingIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
      closingIdx = i;
      break;
    }
  }
  if (closingIdx === -1) return null;

  const value = lines.slice(1, closingIdx).join('\n');
  const trimmed = value.trim();
  // Guard against a leading thematic break `---` followed later by another `---`
  if (trimmed !== '' && !/^[A-Za-z0-9_."'-][^:\n]*:/m.test(value)) {
    return null;
  }

  return { startIdx: 1, endIdx: closingIdx };
}

/**
 * Splits the portion after `key:` into leading whitespace, raw value token,
 * and any trailing whitespace + inline `# comment`.
 */
function splitValueAndComment(afterColon: string): {
  leadingWs: string;
  rawValue: string;
  trailing: string;
} {
  const wsMatch = afterColon.match(/^([ \t]*)(.*)$/);
  const leadingWs = wsMatch ? wsMatch[1] : '';
  const body = wsMatch ? wsMatch[2] : '';

  if (!body) {
    return { leadingWs, rawValue: '', trailing: '' };
  }

  if (body.startsWith('"') || body.startsWith("'")) {
    const quote = body[0];
    let i = 1;
    while (i < body.length) {
      const ch = body[i];
      if (quote === '"' && ch === '\\') {
        i += 2;
        continue;
      }
      if (quote === "'" && ch === "'" && body[i + 1] === "'") {
        i += 2;
        continue;
      }
      if (ch === quote) {
        i++;
        break;
      }
      i++;
    }
    const rawValue = body.slice(0, i);
    const trailing = body.slice(i);
    return { leadingWs, rawValue, trailing };
  }

  if (body.startsWith('#')) {
    return { leadingWs, rawValue: '', trailing: body };
  }

  const commentMatch = body.match(/^([\s\S]*?)([ \t]+#.*)$/);
  if (commentMatch) {
    return {
      leadingWs,
      rawValue: commentMatch[1].trimEnd(),
      trailing: commentMatch[2],
    };
  }

  const trailWsMatch = body.match(/^([\s\S]*?)([ \t]*)$/);
  return {
    leadingWs,
    rawValue: trailWsMatch ? trailWsMatch[1] : body,
    trailing: trailWsMatch ? trailWsMatch[2] : '',
  };
}

function formatYamlScalar(value: string): string {
  if (value === '') return '""';
  const needsQuotes =
    value.includes(': ') ||
    value.endsWith(':') ||
    value.includes('#') ||
    /^\s|\s$/.test(value) ||
    /[\r\n]/.test(value) ||
    /^["'[\]{}&*!%@`|>?-]/.test(value);

  if (!needsQuotes) return value;

  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
  return `"${escaped}"`;
}

export function parseFrontmatterLineMeta(markdown: string): FrontmatterLineMeta[] {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  if (!bounds) return [];

  const result: FrontmatterLineMeta[] = [];

  for (let i = bounds.startIdx; i < bounds.endIdx; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;

    const match = line.match(KEY_LINE_RE);
    if (!match) continue;

    const key = unquoteYamlScalar(match[1]);
    const { rawValue } = splitValueAndComment(match[3]);
    const isBlockScalar = /^[|>][+-]?$/.test(rawValue);
    const isInlineList = rawValue.startsWith('[') && rawValue.endsWith(']');

    if (rawValue && !isBlockScalar) {
      result.push({
        key,
        lineIndex: i,
        scalarEditable: !isInlineList,
        rawValue,
      });
      continue;
    }

    const keyLineIndex = i;
    let hasChildLines = false;
    while (i + 1 < bounds.endIdx) {
      const next = lines[i + 1];
      if (!next.trim()) {
        i++;
        continue;
      }
      if (/^(?:\s+|-\s+)/.test(next)) {
        hasChildLines = true;
        i++;
        continue;
      }
      break;
    }

    result.push({
      key,
      lineIndex: keyLineIndex,
      scalarEditable: !isBlockScalar && !hasChildLines,
      rawValue,
    });
  }

  return result;
}

export function spliceFrontmatterValue(
  markdown: string,
  key: string,
  newValue: string
): string | null {
  const metas = parseFrontmatterLineMeta(markdown);
  const meta = metas.find((m) => m.key === key);
  if (!meta || !meta.scalarEditable) return null;

  const segments = splitLineSegments(markdown);
  const targetSegment = segments[meta.lineIndex];
  const match = targetSegment.text.match(KEY_LINE_RE);
  if (!match) return null;

  const [, rawKey, colonPart, afterColon] = match;
  const { leadingWs, rawValue, trailing } = splitValueAndComment(afterColon);

  const formatted = formatYamlScalar(newValue);
  if (rawValue === formatted || (rawValue !== '' && unquoteYamlScalar(rawValue) === newValue)) {
    return markdown;
  }
  if (rawValue === '' && newValue === '') {
    return markdown;
  }

  const effectiveLeadingWs = leadingWs || ' ';
  const needsSpaceBeforeComment = trailing.startsWith('#') ? ' ' : '';
  targetSegment.text = `${rawKey}${colonPart}${effectiveLeadingWs}${formatted}${needsSpaceBeforeComment}${trailing}`;

  return segments.map((s) => s.text + s.eol).join('');
}

function findFieldEnd(lines: string[], start: number, end: number): number {
  // Blank lines count only when more child lines follow, so the gap before the next key stays.
  let last = start;
  for (let i = start + 1; i < end; i++) {
    if (!lines[i].trim()) continue;
    if (/^(?:\s+|-\s+)/.test(lines[i])) last = i;
    else break;
  }
  return last;
}

/** Adds `key: value`. With `beforeKey`, inserts above that field (and the comment lines directly above it); otherwise at the end. */
export function addFrontmatterField(
  markdown: string,
  key: string,
  value: string,
  beforeKey: string | null = null
): string | null {
  if (!/^[A-Za-z0-9_.-]+$/.test(key.trim())) return null;
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  const formatted = formatYamlScalar(value);

  if (!bounds) {
    const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
    const bom = markdown.startsWith('\uFEFF') ? '\uFEFF' : '';
    const prefix = `---${eol}${key.trim()}: ${formatted}${eol}---${eol}${eol}`;
    return bom + prefix + markdown.slice(bom.length);
  }
  if (parseFrontmatterLineMeta(markdown).some((meta) => meta.key === key.trim())) return null;

  let insertAt = bounds.endIdx;
  const before = beforeKey === null ? undefined : parseFrontmatterLineMeta(markdown).find((m) => m.key === beforeKey);
  if (before) {
    insertAt = before.lineIndex;
    while (insertAt - 1 >= bounds.startIdx && /^\s*#/.test(lines[insertAt - 1])) insertAt--;
  }
  const next = [...segments];
  const eol = segments[Math.max(0, insertAt - 1)]?.eol || (markdown.includes('\r\n') ? '\r\n' : '\n');
  next.splice(insertAt, 0, { text: `${key.trim()}: ${formatted}`, eol });
  return next.map((s) => s.text + s.eol).join('');
}

/** Comment lines directly above a field belong to it, so they move with it. */
function fieldStartWithComments(lines: string[], keyLine: number, firstLine: number): number {
  let start = keyLine;
  while (start - 1 >= firstLine && /^\s*#/.test(lines[start - 1])) start--;
  return start;
}

/** Moves a field (with its list items and the comments above it) above `beforeKey`, or to the end when null. */
export function moveFrontmatterField(markdown: string, key: string, beforeKey: string | null): string | null {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  if (!bounds) return null;
  const metas = parseFrontmatterLineMeta(markdown);
  const meta = metas.find((m) => m.key === key);
  if (!meta) return null;
  const start = fieldStartWithComments(lines, meta.lineIndex, bounds.startIdx);
  const end = findFieldEnd(lines, meta.lineIndex, bounds.endIdx);
  let insertAt = bounds.endIdx;
  if (beforeKey !== null) {
    const before = metas.find((m) => m.key === beforeKey);
    if (!before) return null;
    insertAt = fieldStartWithComments(lines, before.lineIndex, bounds.startIdx);
  }
  if (insertAt >= start && insertAt <= end + 1) return markdown;
  const block = segments.slice(start, end + 1);
  const rest = [...segments.slice(0, start), ...segments.slice(end + 1)];
  rest.splice(insertAt > end ? insertAt - block.length : insertAt, 0, ...block);
  return rest.map((s) => s.text + s.eol).join('');
}

/** List items need quotes where a bare word would split or confuse the list. */
function formatListItem(value: string): string {
  const formatted = formatYamlScalar(value);
  return formatted === value && /[,[\]{}]/.test(value) ? `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : formatted;
}

/** Replaces the items of a list field, keeping its style: `[a, b]` stays inline, `- a` lines stay a block. */
export function spliceFrontmatterList(markdown: string, key: string, items: string[]): string | null {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  const meta = parseFrontmatterLineMeta(markdown).find((m) => m.key === key);
  if (!bounds || !meta) return null;
  const match = lines[meta.lineIndex].match(KEY_LINE_RE);
  if (!match) return null;
  const [, rawKey, colon, afterColon] = match;
  const { leadingWs, rawValue, trailing } = splitValueAndComment(afterColon);
  const end = findFieldEnd(lines, meta.lineIndex, bounds.endIdx);
  const eol = segments[meta.lineIndex].eol;
  const clean = items.map((item) => item.trim()).filter(Boolean);
  const isBlock = !rawValue.startsWith('[');
  let replacement: string[];
  if (isBlock && clean.length > 0) {
    const indent = lines.slice(meta.lineIndex + 1, end + 1).map((l) => l.match(/^(\s*)-\s/)).find(Boolean)?.[1] ?? '  ';
    replacement = [`${rawKey}${colon}${afterColon}`, ...clean.map((item) => `${indent}- ${formatYamlScalar(item)}`)];
  } else {
    const comment = trailing.startsWith('#') ? ` ${trailing}` : trailing;
    replacement = [`${rawKey}${colon}${leadingWs || ' '}[${clean.map(formatListItem).join(', ')}]${comment}`];
  }
  const next = [...segments];
  next.splice(meta.lineIndex, end - meta.lineIndex + 1, ...replacement.map((text) => ({ text, eol })));
  return next.map((s) => s.text + s.eol).join('');
}

/** Replaces a nested YAML object or multiline block scalar field, preserving indentation. */
export function spliceFrontmatterMultiline(markdown: string, key: string, body: string): string | null {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  const meta = parseFrontmatterLineMeta(markdown).find((m) => m.key === key);
  if (!bounds || !meta) return null;
  const match = lines[meta.lineIndex].match(KEY_LINE_RE);
  if (!match) return null;
  const [, rawKey, colon, afterColon] = match;
  const { leadingWs, rawValue, trailing } = splitValueAndComment(afterColon);
  const end = findFieldEnd(lines, meta.lineIndex, bounds.endIdx);
  const eol = segments[meta.lineIndex].eol;

  const normalized = body.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!normalized.trim()) {
    const comment = trailing.startsWith('#') ? ` ${trailing}` : trailing;
    const next = [...segments];
    next.splice(meta.lineIndex, end - meta.lineIndex + 1, {
      text: `${rawKey}${colon}${leadingWs || ' '}""${comment}`,
      eol,
    });
    return next.map((s) => s.text + s.eol).join('');
  }

  const existingIndents = lines
    .slice(meta.lineIndex + 1, end + 1)
    .filter((l) => l.trim() !== '')
    .map((l) => l.match(/^(\s*)/)?.[1].length ?? 2);
  const baseIndentLen = existingIndents.length > 0 ? Math.min(...existingIndents) : 2;
  const baseIndent = ' '.repeat(Math.max(2, baseIndentLen));

  const isBlockScalar = /^[|>][+-]?$/.test(rawValue);
  const headerLine = isBlockScalar
    ? `${rawKey}${colon}${afterColon}`
    : `${rawKey}${colon}${trailing.startsWith('#') ? ` ${trailing}` : trailing}`;
  const bodyLines = normalized.split('\n').map((l) => (l.trim() === '' ? '' : `${baseIndent}${l}`));
  const replacement = [headerLine, ...bodyLines];

  const next = [...segments];
  next.splice(meta.lineIndex, end - meta.lineIndex + 1, ...replacement.map((text) => ({ text, eol })));
  return next.map((s) => s.text + s.eol).join('');
}

export function deleteFrontmatterField(markdown: string, key: string): string | null {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  if (!bounds) return null;
  const meta = parseFrontmatterLineMeta(markdown).find((item) => item.key === key);
  if (!meta) return null;

  const end = findFieldEnd(lines, meta.lineIndex, bounds.endIdx);
  const next = segments.slice();
  next.splice(meta.lineIndex, end - meta.lineIndex + 1);
  return next.map((s) => s.text + s.eol).join('');
}

/** Returns the exact raw YAML lines (including indented child lines) for a frontmatter field. */
export function extractFrontmatterFieldLines(markdown: string, key: string): string[] | null {
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const bounds = findFrontmatterBounds(lines);
  if (!bounds) return null;
  const meta = parseFrontmatterLineMeta(markdown).find((item) => item.key === key);
  if (!meta) return null;
  const end = findFieldEnd(lines, meta.lineIndex, bounds.endIdx);
  return lines.slice(meta.lineIndex, end + 1);
}

/**
 * Replaces an existing frontmatter field with raw YAML lines, or inserts raw YAML lines
 * before `beforeKey` (or at the end of frontmatter, creating a new frontmatter block if needed).
 */
export function upsertFrontmatterFieldLines(
  markdown: string,
  targetKey: string | null,
  rawLines: string[],
  beforeKey: string | null = null
): string {
  if (rawLines.length === 0) return markdown;
  const segments = splitLineSegments(markdown);
  const lines = segments.map((s) => s.text);
  const eol = segments.find((s) => s.eol)?.eol ?? '\n';
  const bounds = findFrontmatterBounds(lines);

  if (!bounds) {
    const block = `---${eol}${rawLines.join(eol)}${eol}---`;
    if (!markdown.trim()) return `${block}${eol}`;
    return `${block}${eol}${eol}${markdown}`;
  }

  const metas = parseFrontmatterLineMeta(markdown);
  const inserted = rawLines.map((text) => ({ text, eol }));

  if (targetKey) {
    const existing = metas.find((m) => m.key === targetKey);
    if (existing) {
      const end = findFieldEnd(lines, existing.lineIndex, bounds.endIdx);
      const next = segments.slice();
      next.splice(existing.lineIndex, end - existing.lineIndex + 1, ...inserted);
      return next.map((s) => s.text + s.eol).join('');
    }
  }

  const anchor = beforeKey ? metas.find((m) => m.key === beforeKey) : undefined;
  const insertIdx = anchor ? anchor.lineIndex : bounds.endIdx;
  const next = segments.slice();
  next.splice(insertIdx, 0, ...inserted);
  return next.map((s) => s.text + s.eol).join('');
}

/** Renames a frontmatter field key in place, keeping its value, inline comment, and child lines intact. */
export function renameFrontmatterField(markdown: string, oldKey: string, newKey: string): string | null {
  const cleanNew = newKey.trim();
  if (!/^[A-Za-z0-9_.-]+$/.test(cleanNew)) return null;
  if (cleanNew === oldKey) return markdown;
  const metas = parseFrontmatterLineMeta(markdown);
  const meta = metas.find((m) => m.key === oldKey);
  if (!meta || metas.some((m) => m.key === cleanNew)) return null;

  const segments = splitLineSegments(markdown);
  const target = segments[meta.lineIndex];
  const match = target.text.match(KEY_LINE_RE);
  if (!match) return null;
  target.text = `${cleanNew}${match[2]}${match[3]}`;
  return segments.map((s) => s.text + s.eol).join('');
}

export interface DateValue {
  /** Which native picker fits the value. */
  input: 'date' | 'datetime-local';
  /** The value in the picker's own format (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`). */
  pickerValue: string;
  /** Separator between date and time in the file (`T` or a space). */
  sep: 'T' | ' ';
  /** Date portion (`YYYY-MM-DD`). */
  datePart: string;
  /** Time portion without separator (`HH:mm`, `HH:mm:ss`, `HH:mm:ssZ`, etc.), if present. */
  timePart?: string;
  /** Trailing seconds / fractional seconds / timezone suffix preserved when picking a new date/time. */
  suffix?: string;
}

/**
 * Recognises an ISO 8601 date (`2026-12-31`) or date and time (`2026-12-31T14:30`,
 * `2026-12-31 14:30`, with optional `:ss`, `.sss`, and `Z` / `±HH:MM` zone).
 * Anything else, or an impossible date/time, returns null.
 */
export function parseDateValue(text: string): DateValue | null {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:([T ])(\d{2}):(\d{2})((?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):?(\d{2}))?))?$/.exec(
      text.trim()
    );
  if (!m) return null;
  const [, y, mo, d, sep, h, mi, suffix = '', sec, tzH, tzM] = m;
  const probe = new Date(Date.UTC(+y, +mo - 1, +d));
  if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d) return null;
  const datePart = `${y}-${mo}-${d}`;
  if (sep === undefined) return { input: 'date', pickerValue: datePart, sep: 'T', datePart };
  if (+h > 23 || +mi > 59) return null;
  if (sec !== undefined && +sec > 59) return null;
  if (tzH !== undefined && (+tzH > 23 || +tzM > 59)) return null;
  const out: DateValue = {
    input: 'datetime-local',
    pickerValue: `${datePart}T${h}:${mi}`,
    sep: sep as 'T' | ' ',
    datePart,
    timePart: `${h}:${mi}${suffix}`,
  };
  if (suffix) out.suffix = suffix;
  return out;
}

/** Turns a picker value back into file text, keeping the separator and any seconds/zone suffix the file used. */
export function formatPickedDate(picked: string, sep: 'T' | ' ', suffix = ''): string {
  return picked.replace('T', sep) + suffix;
}
