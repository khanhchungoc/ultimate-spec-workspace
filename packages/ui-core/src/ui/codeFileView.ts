/**
 * Plain text files (.txt, .log, .json, .yaml, .xml...) in the spec browser: a CodeMirror 6 editor
 * with line numbers, fold / unfold, find, colour-coding and an inline Git diff against a baseline.
 * The host owns saving; this view only reports edits and selections.
 */
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import {
  StreamLanguage,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  type LanguageSupport,
  type StreamParser,
} from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap, openSearchPanel, search } from '@codemirror/search';
import { unifiedMergeView } from '@codemirror/merge';
import { classHighlighter } from '@lezer/highlight';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { xml } from '@codemirror/lang-xml';
import { gherkin } from '@codemirror/legacy-modes/mode/gherkin';
import { json as jsonLines } from '@codemirror/legacy-modes/mode/javascript';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { toml } from '@codemirror/legacy-modes/mode/toml';

export interface CodeSelection {
  startLine: number; // 0-based, like review notes
  endLine: number;
  text: string;
  rect: { top: number; left: number; bottom: number; right: number };
}

export interface CodeFileViewOptions {
  text: string;
  /** File extension with the dot, lower case. */
  ext: string;
  /** What the file looked like at the last commit; shown as an inline diff. */
  baseline?: string | null;
  /** Shows the file without letting it be changed (previews). */
  readOnly?: boolean;
  onChange: (text: string) => void;
  /** Fires when a non-empty selection is made with the mouse or keyboard. */
  onSelect?: (sel: CodeSelection) => void;
}

export interface CodeFileView {
  getText(): string;
  setText(text: string): void;
  setBaseline(baseline: string | null): void;
  lineCount(): number;
  selectRange(from: number, to: number): void;
  /** Opens the search panel of the editor. */
  openSearch(): void;
  /** Re-indents JSON; returns false when the text is not valid JSON. */
  format(): boolean;
  selection(): CodeSelection | null;
  undo(): void;
  redo(): void;
  destroy(): void;
}

const LINE_BREAK_RE = /(\r\n|\r|\n)/;

/** The line ending most lines of `text` use ('\n' when it has no line break). */
export function dominantLineEnding(text: string): string {
  const counts = new Map<string, number>();
  text.split(LINE_BREAK_RE).forEach((part, i) => {
    if (i % 2 === 1) counts.set(part, (counts.get(part) ?? 0) + 1);
  });
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\n';
}

/**
 * The editor only knows '\n'. Gives `next` (the editor's text) the line endings of `previous`:
 * unchanged lines keep theirs, new lines get `fallback`.
 */
export function keepLineEndings(previous: string, next: string, fallback = dominantLineEnding(previous)): string {
  if (!previous.includes('\r') && fallback === '\n') return next;
  const parts = previous.split(LINE_BREAK_RE);
  const oldLines = parts.filter((_, i) => i % 2 === 0);
  const oldEnds = parts.filter((_, i) => i % 2 === 1);
  const lines = next.split('\n');
  const limit = Math.min(lines.length, oldLines.length);
  let head = 0;
  while (head < limit && lines[head] === oldLines[head]) head++;
  let tail = 0;
  while (tail < limit - head && lines[lines.length - 1 - tail] === oldLines[oldLines.length - 1 - tail]) tail++;
  const shift = oldLines.length - lines.length;
  return lines
    .map((line, i) => {
      if (i === lines.length - 1) return line;
      // Same line count means lines were edited in place, so each keeps its own ending.
      const j = i < head || shift === 0 ? i : i >= lines.length - tail ? i + shift : -1;
      return line + (oldEnds[j] ?? fallback);
    })
    .join('');
}

interface MarkdownStreamState {
  inFence: boolean;
  inComment: boolean;
}

const markdownStreamParser: StreamParser<MarkdownStreamState> = {
  startState: () => ({ inFence: false, inComment: false }),
  token(stream, state) {
    if (state.inComment) {
      if (stream.match(/.*?-->/)) state.inComment = false;
      else stream.skipToEnd();
      return 'comment';
    }
    if (stream.sol()) {
      if (stream.match(/^\s*```.*$/)) {
        state.inFence = !state.inFence;
        return 'meta';
      }
      if (state.inFence) {
        stream.skipToEnd();
        return 'monospace';
      }
      if (stream.match(/^\s*#{1,6}\s+.*$/)) return 'heading';
      if (stream.match(/^\s*>\s?/)) return 'meta';
      if (stream.match(/^\s*(?:[-*+]|\d+\.)\s+/)) return 'keyword';
      if (stream.match(/^\s*(?:---+|===+|\*\*\*+)\s*$/)) return 'meta';
    }
    if (state.inFence) {
      stream.skipToEnd();
      return 'monospace';
    }
    if (stream.match(/<!--/)) {
      if (!stream.match(/.*?-->/)) state.inComment = true;
      return 'comment';
    }
    if (stream.match(/`[^`]+`/)) return 'monospace';
    if (stream.match(/\[[^\]]+\]\([^)]+\)/)) return 'link';
    if (stream.match(/\*\*[^*]+\*\*|__[^_]+__/)) return 'strong';
    if (stream.match(/\*[^*\s][^*]*\*/)) return 'emphasis';
    if (stream.eat('|')) return 'punctuation';
    stream.next();
    return null;
  },
};

const markdownStreamLanguage = StreamLanguage.define(markdownStreamParser);

export function languageFor(ext: string): Extension | LanguageSupport | null {
  if (ext === '.json') return json();
  // The strict JSON grammar allows one value and no comments, so these use the line-by-line one.
  if (ext === '.jsonl' || ext === '.ndjson' || ext === '.jsonc') return StreamLanguage.define(jsonLines);
  if (ext === '.toml') return StreamLanguage.define(toml);
  if (ext === '.ini') return StreamLanguage.define(properties);
  if (ext === '.feature') return StreamLanguage.define(gherkin);
  if (ext === '.sql') return StreamLanguage.define(standardSQL);
  if (ext === '.yaml' || ext === '.yml') return yaml();
  if (ext === '.xml') return xml();
  if (ext === '.md' || ext === '.markdown') return markdownStreamLanguage;
  return null;
}

export function mountCodeFileView(host: HTMLElement, opts: CodeFileViewOptions): CodeFileView {
  const diffSlot = new Compartment();
  const diffExt = (baseline: string | null | undefined): Extension =>
    baseline == null
      ? []
      : unifiedMergeView({ original: baseline, mergeControls: false, gutter: true, highlightChanges: true });

  let applyingExternal = false;
  let pendingSelect = false;
  const lang = languageFor(opts.ext);
  // The text with the file's own line endings; `loaded` is it as last given by the caller.
  let loaded = opts.text;
  let current = opts.text;
  let eol = dominantLineEnding(opts.text);
  const asEditorText = (text: string) => text.split(/\r\n|\r|\n/).join('\n');
  let loadedAsEditorText = asEditorText(loaded);

  const selection = (): CodeSelection | null => {
    const { from, to } = view.state.selection.main;
    if (from === to) return null;
    const doc = view.state.doc;
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    const a = start ?? end;
    const b = end ?? start;
    if (!a || !b) return null;
    return {
      startLine: doc.lineAt(from).number - 1,
      endLine: doc.lineAt(to).number - 1,
      text: doc.sliceString(from, to),
      rect: { top: a.top, left: Math.min(a.left, b.left), bottom: b.bottom, right: Math.max(a.right, b.right) },
    };
  };

  const view: EditorView = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: opts.text,
      extensions: [
        ...(opts.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
        EditorView.editorAttributes.of({ class: 'sb-code-file-cm' }),
        lineNumbers(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        // In a preview the search panel is at the top: at the bottom it lands in the middle of the sheet.
        search({ top: Boolean(opts.readOnly) }),
        syntaxHighlighting(classHighlighter),
        keymap.of([{ key: 'Shift-Alt-f', run: () => (api.format(), true) }, ...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, indentWithTab]),
        ...(lang ? [lang] : []),
        diffSlot.of(diffExt(opts.baseline)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !applyingExternal) {
            const next = u.state.doc.toString();
            // Undoing back to the loaded text also brings back its exact line endings.
            current = next === loadedAsEditorText ? loaded : keepLineEndings(current, next, eol);
            opts.onChange(current);
          }
          // Mouse or keyboard selection finished: tell the host once the pointer is released.
          if (u.selectionSet && !u.docChanged && !u.state.selection.main.empty) pendingSelect = true;
        }),
      ],
    }),
  });

  const fireSelect = () => {
    if (!pendingSelect) return;
    pendingSelect = false;
    const sel = selection();
    if (sel) opts.onSelect?.(sel);
  };
  view.dom.addEventListener('mouseup', () => requestAnimationFrame(fireSelect));
  view.dom.addEventListener('keyup', (e) => {
    if (e.shiftKey || e.key.startsWith('Arrow')) fireSelect();
    else pendingSelect = false;
  });

  const api: CodeFileView = {
    getText: () => current,
    setText(text) {
      if (text === current) return;
      loaded = current = text;
      eol = dominantLineEnding(text);
      loadedAsEditorText = asEditorText(text);
      if (loadedAsEditorText === view.state.doc.toString()) return;
      applyingExternal = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      applyingExternal = false;
    },
    setBaseline(baseline) {
      view.dispatch({ effects: diffSlot.reconfigure(diffExt(baseline)) });
    },
    lineCount: () => view.state.doc.lines,
    openSearch: () => void openSearchPanel(view),
    selectRange(from: number, to: number) {
      // Offsets count from getText(); the editor counts every line break as one character.
      const inEditor = (offset: number) => asEditorText(current.slice(0, Math.max(0, offset))).length;
      const len = view.state.doc.length;
      const anchor = Math.min(len, inEditor(from));
      const head = Math.max(anchor, Math.min(len, inEditor(to)));
      view.dispatch({
        selection: { anchor, head },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
    },
    format() {
      try {
        const next = `${JSON.stringify(JSON.parse(view.state.doc.toString()), null, 2)}\n`;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
        return true;
      } catch {
        return false;
      }
    },
    selection,
    undo: () => void undo(view),
    redo: () => void redo(view),
    destroy: () => view.destroy(),
  };
  return api;
}
