export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  children?: FileTreeNode[];
}

export interface UserSettings {
  fontSize: 'small' | 'medium' | 'large';
  theme?: 'auto' | 'light' | 'dark';
  diffMode?: 'sticky' | 'flash';
  ideTheme?: 'light' | 'dark';
}

export interface StorageCapabilities {
  gitHistory: boolean;
  gitFetch: boolean;
  gitPush: boolean;
}

export interface ExternalChangeEvent {
  path: string;
  content: string;
  htmlDiagrams?: Record<string, string>;
}

export interface StorageAdapter {
  readonly capabilities: StorageCapabilities;
  getActivePath(): Promise<string>;
  listTree(rootPath?: string): Promise<FileTreeNode[]>;
  readFile(relativePath: string): Promise<string>;
  readTextFile?(relativePath: string, docRelativePath?: string): Promise<string>;
  saveFile(relativePath: string, content: string): Promise<void>;
  openFile(relativePath: string): Promise<void>;
  openSourceFile?(relativePath: string, docRelativePath?: string): Promise<void>;
  readHtmlDiagrams(docRelativePath: string, paths: string[]): Promise<Record<string, string>>;
  saveHtmlDiagram(docRelativePath: string, relativePath: string, html: string): Promise<void>;
  copyToClipboard(text: string, label?: string): Promise<void>;
  openMergeEditor(relativePath: string): Promise<void>;
  getSettings(): Promise<UserSettings>;
  saveSettings(settings: UserSettings): Promise<void>;
  getTheme?(): Promise<'light' | 'dark'>;
  onExternalChange(callback: (event: ExternalChangeEvent) => void): () => void;
  onDiagramSaved?(callback: (relativePath: string) => void): () => void;
  onSwitchFile?(callback: (path: string) => void): () => void;
  onThemeChanged?(callback: (theme: 'light' | 'dark') => void): () => void;
}
