/** Names and settings of the spec board that both hosts need. */

/** Highest first. An item's parent is always from an earlier level. */
export const SPEC_LEVELS = ['initiative', 'epic', 'feature', 'story'] as const;
export type SpecLevel = (typeof SPEC_LEVELS)[number];

export const MARKDOWN_RE = /\.(md|markdown)$/i;

/** The one list of these files. */
export const SPEC_SIDECAR_RE = /(^|\/)(intents\/intents\.json|backlog\.config\.yml|prd\.json|tickets\.toml|sprint-status\.yaml)$/i;

export const isSpecSidecar = (path: string): boolean => SPEC_SIDECAR_RE.test(path);

/** True for each file that the detector wants to read. */
export const isSpecInput = (path: string): boolean => MARKDOWN_RE.test(path) || isSpecSidecar(path);

/** Workspace-root config file that stores team-shared spec folder and template rules. */
export const SPEC_CONFIG_FILE = '.spec-explorer.yaml';

/** The config file at the top of a workspace folder. `folder` is its path prefix, '' for the only folder. */
export const specConfigPath = (folder: string): string => (folder ? `${folder}/${SPEC_CONFIG_FILE}` : SPEC_CONFIG_FILE);

/** True for a config file at the top of a workspace folder, never for a deeper one. `folders`: the prefixes, if several. */
export const isSpecConfigPath = (path: string, folders: readonly string[]): boolean =>
  folders.length ? folders.some((folder) => path === specConfigPath(folder)) : path === SPEC_CONFIG_FILE;

/** Matching clues extracted from a user-picked example file or folder. */
export type TemplateClueKind = 'folderPattern' | 'fileName' | 'frontmatterType' | 'frontmatterKeys' | 'headingPrefix';

/** Parent-child relationship rule inferred from two picked example files/folders. */
export interface LearnedParentRule {
  childLevel: SpecLevel;
  parentLevel: SpecLevel;
  kind: 'folderNesting' | 'field' | 'link' | 'idPrefix';
  /** Custom or standard field name when `kind === 'field'`. */
  fieldName?: string;
  /** Plain-English explanation shown in the UI and saved to `.spec-explorer.yaml`. */
  summary: string;
}

/** Template rule learned from one user-picked example file or folder. */
export interface SpecTemplateRule {
  examplePath: string;
  exampleKind: 'file' | 'folder';
  fileNamePattern?: string;
  folderPattern?: string;
  frontmatterType?: string;
  frontmatterKeys?: readonly string[];
  headingPrefix?: string;
  enabledClues?: readonly TemplateClueKind[];
  /** True when detection had weak or ambiguous signals and wants optional user fine-tuning. */
  unsure?: boolean;
  summary: string;
}

/** The user's own corrections. Every key is a folder path. */
export interface SpecFolderSetup {
  /** Folders the board shows. Empty or missing means everything. */
  roots?: readonly string[];
  levels?: Readonly<Record<string, SpecLevel | 'ignore'>>;
  /** Folder to the key of the parent item. */
  parents?: Readonly<Record<string, string>>;
  /** True (or omitted): use built-in automatic detection. False: use the example templates, and only `ignore` counts from `levels`. */
  autoDetect?: boolean;
  /** Example-file or example-folder template rules keyed by spec level. */
  templates?: Readonly<Partial<Record<SpecLevel, SpecTemplateRule>>>;
  /** Parent-child link rules inferred from the picked examples. */
  parentRules?: readonly LearnedParentRule[];
}

export const BOARD_COLUMNS = ['open', 'progress', 'closed'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** The user's own grouping: status key to column, or null for Uncategorized. */
export type StatusSetup = Readonly<Record<string, BoardColumn | null>>;

/** Virtual path of the board page, next to the Search and History pages. */
export const BOARD_VIEW_PATH = '__sb_board__';

/** Virtual path of the Spec Folders configuration page. */
export const SPEC_FOLDERS_VIEW_PATH = '__sb_spec_folders__';

/**
 * `ask` is for folders with weak clues. `setup` is for folders without any. `change` shows the saved choices,
 * and any folder can go back to automatic.
 */
export type SpecLevelsMode = 'ask' | 'setup' | 'change';

export const SPEC_SORTS = ['priority', 'id', 'title', 'updated', 'blocked'] as const;
export type SpecSort = (typeof SPEC_SORTS)[number];

export const SPEC_VIEWS = ['board', 'list'] as const;
export type SpecView = (typeof SPEC_VIEWS)[number];

/** A tab of the page of a spec. `auto` is the tab that a new open shows. */
export const SPEC_PAGE_VIEWS = ['auto', 'board', 'list', 'spec', 'files'] as const;
export type SpecPageView = (typeof SPEC_PAGE_VIEWS)[number];
/** A spec page to go back to. `headingSlug` names its item. */
export interface SpecPageSpot {
  path: string;
  headingSlug?: string | null;
  view?: SpecPageView;
}
