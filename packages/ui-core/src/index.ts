import './styles/fonts.css';
import './styles/ultimate-tokens.css';
import './styles/spec-browser.css';
import './styles/review-mode.css';
import './styles/snip-capture.css';
import './styles/changes-list.css';
import './styles/diff-overview.css';
import './styles/html-preview.css';
export type {
  ExternalChangeEvent,
  FileMetadata,
  FileOp,
  FileOpResult,
  FileTreeNode,
  GitCommitInfo,
  GitHistoryAccess,
  GitLogResult,
  ReviewSyncState,
  StorageAdapter,
  StorageCapabilities,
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
