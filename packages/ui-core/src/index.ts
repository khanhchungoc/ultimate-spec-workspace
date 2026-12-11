import './styles/fonts.css';
import './styles/tokens/primitives.css';
import './styles/tokens/layout.css';
import './styles/tokens/vscode-bridge.css';
import './styles/tokens/semantic.css';
import './styles/spec-browser.css';
import './styles/review-mode.css';
import './styles/snip-capture.css';
import './styles/changes-list.css';
import './styles/diff-overview.css';
import './styles/html-preview.css';
import './styles/bookmarks-nav.css';
import './styles/access-history.css';
export type {
  AccessHistoryEntry,
  ClearHistoryRange,
  HistoryDateGroup,
} from './accessHistory.js';
export { HISTORY_VIEW_PATH } from './accessHistory.js';
export type {
  Bookmark,
  BookmarkAnchor,
  BookmarkFolder,
  BookmarkResolution,
  BookmarkTreeNode,
  DeleteFolderMode,
} from './bookmarks.js';
export type {
  FuzzyMatch,
  SearchHeading,
  SuggestGroup,
  SuggestGroupKind,
  SuggestInput,
  SuggestItem,
  TextHit,
} from './search.js';
export { EXCLUDED_CODE_EXTENSIONS, isExcludedCodeFile } from './search.js';
export type {
  ExternalChangeEvent,
  FileActivityEvent,
  FileMetadata,
  FileOp,
  FileOpResult,
  FileTreeNode,
  GitChangeStatus,
  GitCommitAndPushResult,
  GitCommitInfo,
  GitDiscardResult,
  GitHistoryAccess,
  GitLogResult,
  GitSetupFolder,
  GitSetupState,
  GitWorkingChange,
  ReviewSyncState,
  StorageAdapter,
  StorageCapabilities,
  UndoHistorySnapshot,
  UserSettings,
} from './adapter.js';
export {
  detectMergeConflict,
  formatQuoteForChat,
  parseSpecBlocks,
  serializeTableMarkdown,
  spliceBlockLines,
} from './markdown/parser.js';
export { mountSpecBrowser } from './ui/app.js';
export { mountFileBrowserView } from './ui/fileBrowserView.js';
export { showConfirmDialog } from './ui/confirmDialog.js';
export type { ConfirmDialogRequest } from './ui/confirmDialog.js';
export type { FileBrowserViewHost, ActivityLogEntry } from './ui/fileBrowserView.js';
export {
  buildSavedHtmlFilename,
  computeDocFingerprint,
  extractBaseFileName,
  formatAuthoredText,
  parseAuthoredText,
} from './export/exportTypes.js';
export type { ExportedComment, ExportedDocumentPayload, ExportedReply } from './export/exportTypes.js';
export { collectLoadedDocumentCss, exportMarkdownToHtml } from './export/htmlExporter.js';
export type { ExportMarkdownOptions, ExportMarkdownResult } from './export/htmlExporter.js';
export {
  applyHtmlCommentImport,
  checkImportSourceMatch,
  extractExportPayloadFromHtml,
  formatImportedCommentsForChat,
  planHtmlCommentImport,
} from './export/htmlCommentImport.js';
export type {
  ApplyHtmlCommentImportResult,
  ExtractPayloadResult,
  HtmlCommentImportPlan,
  ImportedChatItem,
  ImportSourceMatch,
} from './export/htmlCommentImport.js';
