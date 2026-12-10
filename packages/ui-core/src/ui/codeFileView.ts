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
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { unifiedMergeView } from '@codemirror/merge';
import { classHighlighter } from '@lezer/highlight';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { xml } from '@codemirror/lang-xml';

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
  /** Re-indents JSON; returns false when the text is not valid JSON. */
  format(): boolean;
  selection(): CodeSelection | null;
  undo(): void;
  redo(): void;
  destroy(): void;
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

function languageFor(ext: string): Extension | LanguageSupport | null {
  if (ext === '.json') return json();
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
        syntaxHighlighting(classHighlighter),
        keymap.of([{ key: 'Shift-Alt-f', run: () => (api.format(), true) }, ...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, indentWithTab]),
        ...(lang ? [lang] : []),
        diffSlot.of(diffExt(opts.baseline)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !applyingExternal) opts.onChange(u.state.doc.toString());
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
    getText: () => view.state.doc.toString(),
    setText(text) {
      if (text === view.state.doc.toString()) return;
      applyingExternal = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      applyingExternal = false;
    },
    setBaseline(baseline) {
      view.dispatch({ effects: diffSlot.reconfigure(diffExt(baseline)) });
    },
    lineCount: () => view.state.doc.lines,
    selectRange(from: number, to: number) {
      const len = view.state.doc.length;
      const anchor = Math.max(0, Math.min(len, from));
      const head = Math.max(anchor, Math.min(len, to));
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
