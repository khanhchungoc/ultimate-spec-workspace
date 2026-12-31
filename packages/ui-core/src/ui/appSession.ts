import type { UserSettings } from '../adapter.ts';
import type { DiagramMountHandle } from '../diagrams/diagramRouter.ts';
import type { HtmlPageHandle } from '../diagrams/htmlPreview.ts';
import type { CompareSession } from '../diff/compareSession.ts';
import type { SpecBlock } from '../markdown/parser.ts';
import type { SpecLinks } from '../specLinks.ts';
import type { PreviewMountHandle } from '../previews/previewTypes.ts';
import type { EditorHandle } from './blockEditor.ts';

/**
 * The state that many parts of one spec browser share. It is a plain object: read a field when you
 * need it, because it can change during any `await`. Copy it to a `const` first to keep the old value.
 * State of one feature only stays in the module of that feature.
 */
export interface AppSession {
  /** The open file or special view ('' on Home). */
  activePath: string;
  /** Text of the open file, with unsaved edits. */
  currentText: string;
  /** Text of the open file on the disk, as last read or saved. */
  savedText: string;
  /** Text that outside changes are compared with. */
  lastReviewedText: string;
  isDirty: boolean;
  settings: UserSettings;

  /** The file list of the workspace. */
  knownFiles: string[];
  /** Files and folders, for a quick "does it exist". */
  knownPaths: Set<string>;
  /** Folders that are not read yet. */
  knownLazyDirs: string[];
  /** Symbolic links, and where they lead. */
  knownLinks: SpecLinks;
  /** The workspace has more than one folder. */
  multiRoot: boolean;
  /** The path prefixes of those folders. Empty with one folder. */
  rootFolders: readonly string[];

  /** The open inline editor, and the block it edits. */
  activeEditor: { el: HTMLElement; handle: EditorHandle } | null;
  activeEditorDirty: boolean;
  editingBlockId: string | null;
  /** A highlighted block shows plain while it is edited: set until the diff is drawn again. */
  diffPaused: boolean;

  /** What the page shows now. */
  renderedBlocks: SpecBlock[];
  diagramHandles: DiagramMountHandle[];
  /** Standalone plain HTML page preview (not an ultimate diagram). */
  activeHtmlPage: HtmlPageHandle | null;
  activePreviewHandle: PreviewMountHandle | null;

  isRawDocMode: boolean;
  /** Version History: the older version the document is compared with (null = normal view). */
  compareSession: CompareSession | null;
  /** Review mode: temporary notes for the agent chat. */
  reviewMode: boolean;
  /** The host can put text into its chat. */
  canSendToChat: boolean;
}

export function createAppSession(): AppSession {
  return {
    activePath: '',
    currentText: '',
    savedText: '',
    lastReviewedText: '',
    isDirty: false,
    settings: { fontSize: 'medium', theme: 'auto', diffMode: 'sticky', outsideChangeHighlights: false },
    knownFiles: [],
    knownPaths: new Set(['']),
    knownLazyDirs: [],
    knownLinks: new Map(),
    multiRoot: false,
    rootFolders: [],
    activeEditor: null,
    activeEditorDirty: false,
    editingBlockId: null,
    diffPaused: false,
    renderedBlocks: [],
    diagramHandles: [],
    activeHtmlPage: null,
    activePreviewHandle: null,
    isRawDocMode: false,
    compareSession: null,
    reviewMode: false,
    canSendToChat: false,
  };
}
