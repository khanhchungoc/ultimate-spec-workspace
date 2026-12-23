export interface SpecTabEntry {
  fsKey: string;
  relPath: string;
}

export interface SpecTabRegistry<TPanel> {
  register(panel: TPanel, fsKey?: string, relPath?: string): void;
  setFile(panel: TPanel, fsKey: string, relPath: string): void;
  clearFile(panel: TPanel): void;
  unregister(panel: TPanel): void;
  touch(panel: TPanel): void;
  getPanelsBeyondTopN(n: number): TPanel[];
  findByFile(fsKey: string): TPanel | undefined;
  getFile(panel: TPanel): SpecTabEntry | undefined;
  getAllPanels(): TPanel[];
  getId(panel: TPanel): string | undefined;
  findById(id: string): TPanel | undefined;
}

/**
 * Whether switching to a VS Code tab with this input works: documents, diffs and notebooks do;
 * terminals, other extensions' webviews and notebook diffs cannot be focused through the API.
 */
export function isFocusableTabInput(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  if ('uri' in input) return true;
  return 'original' in input && 'modified' in input && !('notebookType' in input);
}

/**
 * Tracks open spec webview panels and their currently displayed file (`fsKey`),
 * enabling O(1) lookup to reveal an already-open tab instead of opening a duplicate.
 */
export function createSpecTabRegistry<TPanel>(): SpecTabRegistry<TPanel> {
  const panelToFile = new Map<TPanel, SpecTabEntry>();
  const fileToPanel = new Map<string, TPanel>();
  const panelToId = new Map<TPanel, string>();
  const idToPanel = new Map<string, TPanel>();
  let nextId = 1;

  function ensureId(panel: TPanel): string {
    const existing = panelToId.get(panel);
    if (existing) return existing;
    const id = `spec-tab-${nextId++}`;
    panelToId.set(panel, id);
    idToPanel.set(id, panel);
    return id;
  }

  function deleteFileMapping(panel: TPanel): void {
    const existing = panelToFile.get(panel);
    if (!existing) return;
    if (fileToPanel.get(existing.fsKey) === panel) {
      fileToPanel.delete(existing.fsKey);
    }
    panelToFile.delete(panel);
  }

  return {
    register(panel: TPanel, fsKey?: string, relPath?: string): void {
      ensureId(panel);
      if (fsKey) {
        this.setFile(panel, fsKey, relPath ?? '');
      } else if (!panelToFile.has(panel)) {
        // Track panel existence without a file mapping so getAllPanels() includes Home tabs.
        panelToFile.set(panel, { fsKey: '', relPath: '' });
      }
    },

    setFile(panel: TPanel, fsKey: string, relPath: string): void {
      ensureId(panel);
      if (!fsKey) {
        this.clearFile(panel);
        return;
      }
      const prev = panelToFile.get(panel);
      if (prev && prev.fsKey && prev.fsKey !== fsKey && fileToPanel.get(prev.fsKey) === panel) {
        fileToPanel.delete(prev.fsKey);
      }
      panelToFile.set(panel, { fsKey, relPath });
      fileToPanel.set(fsKey, panel);
    },

    clearFile(panel: TPanel): void {
      ensureId(panel);
      deleteFileMapping(panel);
      panelToFile.set(panel, { fsKey: '', relPath: '' });
    },

    unregister(panel: TPanel): void {
      deleteFileMapping(panel);
      const id = panelToId.get(panel);
      if (id) {
        panelToId.delete(panel);
        idToPanel.delete(id);
      }
    },

    touch(panel: TPanel): void {
      const existing = panelToFile.get(panel);
      if (!existing) return;
      panelToFile.delete(panel);
      panelToFile.set(panel, existing);
    },

    getPanelsBeyondTopN(n: number): TPanel[] {
      const all = Array.from(panelToFile.keys());
      if (n <= 0) return all;
      const cutoff = all.length - n;
      return cutoff > 0 ? all.slice(0, cutoff) : [];
    },

    findByFile(fsKey: string): TPanel | undefined {
      if (!fsKey) return undefined;
      return fileToPanel.get(fsKey);
    },

    getFile(panel: TPanel): SpecTabEntry | undefined {
      const entry = panelToFile.get(panel);
      if (!entry || !entry.fsKey) return undefined;
      return entry;
    },

    getAllPanels(): TPanel[] {
      return Array.from(panelToFile.keys());
    },

    getId(panel: TPanel): string | undefined {
      return panelToId.get(panel);
    },

    findById(id: string): TPanel | undefined {
      if (!id) return undefined;
      return idToPanel.get(id);
    },
  };
}

export interface ReusablePanelOptions<TPanel> {
  standalonePanel?: TPanel;
  lastActivePanel?: TPanel;
  /** Returns true for custom-editor panels bound by VS Code to a fixed document URI. */
  isCustomEditor?: (panel: TPanel) => boolean;
  isAlive: (panel: TPanel) => boolean;
  getViewColumn: (panel: TPanel) => number | undefined;
  targetViewColumn: number | undefined;
  excludePanel?: TPanel;
}

/**
 * Picks a live non-custom-editor spec browser panel to reuse within `targetViewColumn`.
 * Never reuses a panel in another editor group (such as a floating window or split pane),
 * never reuses a custom-editor tab bound to a specific document URI,
 * and returns `undefined` when `targetViewColumn` is unknown.
 */
export function selectReusablePanel<TPanel>(opts: ReusablePanelOptions<TPanel>): TPanel | undefined {
  if (opts.targetViewColumn === undefined) return undefined;

  const canReuse = (panel: TPanel | undefined): panel is TPanel => {
    if (!panel || panel === opts.excludePanel) return false;
    if (opts.isCustomEditor?.(panel)) return false;
    if (!opts.isAlive(panel)) return false;
    return opts.getViewColumn(panel) === opts.targetViewColumn;
  };

  if (canReuse(opts.standalonePanel)) return opts.standalonePanel;
  if (canReuse(opts.lastActivePanel)) return opts.lastActivePanel;
  return undefined;
}

