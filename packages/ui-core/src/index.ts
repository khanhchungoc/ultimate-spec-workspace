import './styles/spec-browser.css';
export type {
  ExternalChangeEvent,
  FileTreeNode,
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
