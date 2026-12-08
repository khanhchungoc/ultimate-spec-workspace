/**
 * Changes list wiring: keeps one summary per Markdown file that differs from its last
 * reviewed copy, and turns list actions into reviewed-copy / file writes. The open file
 * goes through the page (hooks), so unsaved edits are never lost.
 */
import type { StorageAdapter } from '../adapter.ts';
import { summarizeFileChanges } from '../diff/changeSummary.ts';
import { createChangesList, type ChangesListController } from './changesList.ts';
import { createChangesTracker } from './changesTracker.ts';
import { showConfirmDialog } from './confirmDialog.ts';

export interface ChangesPageHooks {
  /** Active file's Markdown text and reviewed baseline, or null (none, or not Markdown). */
  activeFile(): { path: string; reviewed: string | null; current: string } | null;
  /** Open a file in this tab; resolves once it is shown. */
  openFile(path: string): Promise<void>;
  /** Scroll the open file to a change (no-op when not found). */
  jumpTo(entryId: string): void;
  /** Accept one change (or all, entryId null) of the open file through the page. */
  acceptInPage(entryId: string | null): void;
  /** Reject all changes of the open file through the page. */
  rejectAllInPage(): void;
  /** Left edge (px) the floating label must stay right of (file drawer). */
  leftOffset(): number;
}

export interface ChangesController {
  /** The open file's texts changed (debounced internally). */
  activeChanged(): void;
  /** Re-read the drawer position. */
  layout(): void;
  /** Enable or disable outside-change tracking at runtime. */
  setEnabled(enabled: boolean): void;
  /** Temporarily hide the bottom-left Changes popup while Version History compare mode is active. */
  setSuspended(suspended: boolean): void;
  /** Start: scan every file once (call after the first file is shown). */
  start(): void;
  toggle(): void;
  nextFile(dir: 1 | -1): void;
  /** Files moved / renamed by a file list. */
  move(from: string, to: string): void;
}

const isMarkdown = (p: string) => p.toLowerCase().endsWith('.md');
const REFRESH_DEBOUNCE_MS = 300;

export function createChangesController(
  adapter: StorageAdapter,
  rootEl: HTMLElement,
  hooks: ChangesPageHooks
): ChangesController | null {
  if (!adapter.getReviewedCopy || !adapter.saveReviewedCopy) return null;
  const tracker = createChangesTracker();
  /** Files created while watched: with no copy they are "new", not untracked. */
  const created = new Set<string>();
  const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Last file seen as open: once left, its entry is rebuilt from the copy and the disk. */
  let lastActive = '';
  let enabled = true;

  const activePath = () => hooks.activeFile()?.path ?? '';

  const list: ChangesListController = createChangesList(rootEl.ownerDocument, {
    onOpenFile: (path) => void open(path),
    onAcceptFile: (path) => void acceptFile(path),
    onRejectFile: (path) => void rejectFiles([path]),
    onAcceptAll: () => void acceptAll(),
    onRejectAll: () => void rejectFiles(tracker.list([]).map((i) => i.summary.path)),
    onPrevFile: () => nextFile(-1),
    onNextFile: () => nextFile(1),
  });
  rootEl.appendChild(list.el);

  function render() {
    const active = activePath();
    list.render({ items: tracker.list(active ? [active] : []), activePath: active });
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = null;
    const at = tracker.nextSettleAt();
    if (at !== null) settleTimer = setTimeout(render, Math.max(50, at - Date.now() + 20));
  }

  async function readDisk(path: string): Promise<string | null> {
    try {
      return await adapter.readFile(path);
    } catch {
      return null; // gone
    }
  }

  async function refresh(path: string) {
    if (!isMarkdown(path)) return;
    const active = hooks.activeFile();
    if (active && active.path === path) {
      if (active.reviewed === null && !created.has(path) && tracker.get(path)?.status !== 'added') {
        tracker.update(path, null);
      } else {
        tracker.update(path, summarizeFileChanges(path, active.reviewed, active.current));
      }
      render();
      return;
    }
    const [copy, current] = await Promise.all([
      adapter.getReviewedCopy!(path).catch(() => null),
      readDisk(path),
    ]);
    // No copy and not created while watched: untracked (copy limit), nothing to compare with.
    if (copy === null && !created.has(path)) tracker.update(path, null);
    else tracker.update(path, summarizeFileChanges(path, copy, current));
    if (copy !== null || current === null) created.delete(path);
    render();
  }

  function scheduleRefresh(path: string) {
    const t = refreshTimers.get(path);
    if (t) clearTimeout(t);
    refreshTimers.set(
      path,
      setTimeout(() => {
        refreshTimers.delete(path);
        void refresh(path);
      }, REFRESH_DEBOUNCE_MS)
    );
  }

  async function open(path: string, entryId?: string) {
    if (activePath() !== path) await hooks.openFile(path);
    const first = entryId ?? tracker.get(path)?.lines[0]?.entryId;
    if (first) requestAnimationFrame(() => hooks.jumpTo(first));
  }

  function nextFile(dir: 1 | -1) {
    const items = tracker.list([]);
    if (items.length === 0) return;
    const idx = items.findIndex((i) => i.summary.path === activePath());
    const next = idx === -1 ? (dir === 1 ? 0 : items.length - 1) : (idx + dir + items.length) % items.length;
    void open(items[next].summary.path);
  }

  async function confirm(title: string, message: string, label: string, danger = false): Promise<boolean> {
    const choice = await showConfirmDialog(rootEl, {
      title,
      message,
      buttons: [
        { id: 'cancel', label: 'Cancel' },
        { id: 'ok', label, primary: !danger, danger },
      ],
    });
    return choice === 'ok';
  }

  async function acceptFile(path: string, asked = false) {
    if (!asked && tracker.isChanging(path)) {
      const ok = await confirm('Still being changed', `${path} is still being changed. Accept what's there now?`, 'Accept');
      if (!ok) return;
    }
    if (path === activePath()) {
      hooks.acceptInPage(null);
      return;
    }
    const current = await readDisk(path);
    if (current === null) await adapter.deleteReviewedCopy?.(path);
    else await adapter.saveReviewedCopy!(path, current);
    created.delete(path);
    await refresh(path);
  }

  async function acceptAll() {
    const items = tracker.list([]);
    const changing = items.filter((i) => i.changing).length;
    if (changing > 0) {
      const files = changing === 1 ? '1 file is' : `${changing} files are`;
      const ok = await confirm('Still being changed', `${files} still being changed. Accept what's there now?`, 'Accept all');
      if (!ok) return;
    }
    for (const item of items) await acceptFile(item.summary.path, true);
  }

  /** Reject whole files (settled ones only), after one confirmation, with a 5 s Undo. */
  async function rejectFiles(paths: string[]) {
    const items = paths.map((p) => tracker.get(p)).filter((s) => !!s && !tracker.isChanging(s.path));
    if (items.length === 0) return;
    const newFiles = items.filter((s) => s!.status === 'added').length;
    const what = items.length === 1 ? items[0]!.path : `${items.length} files`;
    const message =
      newFiles > 0
        ? `Reject all changes in ${what}? ${newFiles === 1 ? '1 new file' : `${newFiles} new files`} will be deleted.`
        : `Reject all changes in ${what}?`;
    if (!(await confirm('Reject changes', message, 'Reject', true))) return;

    const undo: Array<() => Promise<void>> = [];
    for (const s of items) {
      const path = s!.path;
      try {
        if (path === activePath()) {
          hooks.rejectAllInPage();
          continue;
        }
        const before = await readDisk(path);
        if (s!.status === 'added') {
          if (before === null || !adapter.fileOp) continue;
          await adapter.fileOp({ op: 'delete', paths: [path] });
          created.delete(path);
          undo.push(async () => {
            await adapter.saveFile(path, before);
            created.add(path);
          });
        } else {
          const copy = await adapter.getReviewedCopy!(path);
          if (copy === null) continue;
          await adapter.saveFile(path, copy);
          undo.push(async () => {
            if (before === null) await adapter.fileOp?.({ op: 'delete', paths: [path] });
            else await adapter.saveFile(path, before);
          });
        }
      } catch {
        // Leave this file in the list; the next refresh shows its real state.
      }
      await refresh(path);
    }
    if (undo.length > 0) {
      list.showUndo(
        undo.length === 1 ? 'Changes rejected' : `Changes rejected in ${undo.length} files`,
        () => {
          void (async () => {
            for (const u of undo) await u().catch(() => undefined);
            for (const s of items) await refresh(s!.path);
          })();
        },
        5000
      );
    }
  }

  if (adapter.onFileActivityBatch) {
    adapter.onFileActivityBatch((events) => {
      if (!enabled) return;
      let touched = false;
      for (const { path, kind } of events) {
        if (!isMarkdown(path)) continue;
        if (kind === 'created') created.add(path);
        tracker.noteWrite(path);
        scheduleRefresh(path);
        touched = true;
      }
      if (touched) render();
    });
  } else {
    adapter.onFileActivity?.((path, kind = 'changed') => {
      if (!enabled) return;
      if (!isMarkdown(path)) return;
      if (kind === 'created') created.add(path);
      tracker.noteWrite(path);
      render();
      scheduleRefresh(path);
    });
  }
  adapter.onReviewedCopyChanged?.((path) => {
    if (enabled) scheduleRefresh(path);
  });

  const controller: ChangesController = {
    activeChanged() {
      if (!enabled) return;
      if (activeTimer) clearTimeout(activeTimer);
      activeTimer = setTimeout(() => {
        activeTimer = null;
        if (!enabled) return;
        const path = activePath();
        if (lastActive && lastActive !== path) void refresh(lastActive);
        lastActive = path;
        if (path) void refresh(path);
        else render();
      }, 200);
    },
    layout() {
      list.setLeftOffset(hooks.leftOffset());
    },
    setEnabled(next: boolean) {
      if (enabled === next) return;
      enabled = next;
      if (!enabled) {
        if (activeTimer) {
          clearTimeout(activeTimer);
          activeTimer = null;
        }
        if (settleTimer) {
          clearTimeout(settleTimer);
          settleTimer = null;
        }
        for (const t of refreshTimers.values()) clearTimeout(t);
        refreshTimers.clear();
        created.clear();
        tracker.clear();
        lastActive = '';
        list.close();
        list.render({ items: [], activePath: '' });
        return;
      }
      controller.activeChanged();
      controller.start();
    },
    setSuspended(suspended: boolean) {
      list.setSuspended(suspended);
    },
    start() {
      if (!enabled || !adapter.scanReviewedCopies) return;
      void adapter
        .scanReviewedCopies()
        .then(async (result) => {
          if (!enabled) return;
          for (const path of [...result.changed, ...result.deleted]) await refresh(path);
        })
        .catch(() => undefined);
    },
    toggle() {
      if (enabled && tracker.count() > 0) list.toggle();
    },
    nextFile(dir: 1 | -1) {
      if (enabled) nextFile(dir);
    },
    move(from, to) {
      if (!enabled) return;
      tracker.move(from, to);
      render();
    },
  };
  return controller;
}
