/**
 * A Markdown link with a line (`spec.md#L70`) from another extension calls `showTextDocument`, which
 * skips our custom editor. This moves such a new text tab into the spec viewer, at the same line.
 *
 * The proof of a link is a selection that a command set (kind `Command`). A cursor that VS Code puts
 * back for "Reopen Editor With", "Open With", split, move or our "Open in text editor" has no kind.
 */
import type * as vscode from 'vscode';

/** VS Code sets the selection shortly after the tab event, or just before it. */
const SETTLE_MS = 300;

export interface LineLinkHost {
  enabled(): boolean;
  /** Shows the file in the spec viewer at the 1-based line. */
  open(uri: vscode.Uri, line: number): PromiseLike<void>;
}

/** Only tabs that open after this call can move. Tabs that were open before stay as they are. */
export function createLineLinkRedirect(api: typeof vscode, host: LineLinkHost): vscode.Disposable {
  const keyOf = (uri: vscode.Uri) => (process.platform === 'win32' ? uri.fsPath.toLowerCase() : uri.fsPath);
  /** The last selection that a command set in each file. */
  const linked = new Map<string, { line: number; at: number }>();

  async function redirect(tab: vscode.Tab, uri: vscode.Uri, openedAt: number): Promise<void> {
    const selection = linked.get(keyOf(uri));
    if (!selection || selection.at < openedAt - SETTLE_MS || selection.line < 1) return;
    if (!host.enabled() || !tab.group.tabs.includes(tab) || !tab.isActive || tab.isDirty) return;
    await host.open(uri, selection.line + 1);
    if (tab.group.tabs.includes(tab) && !tab.isDirty) await api.window.tabGroups.close(tab, true);
  }

  const selections = api.window.onDidChangeTextEditorSelection((event) => {
    const uri = event.textEditor.document.uri;
    if (event.kind !== api.TextEditorSelectionChangeKind.Command || uri.scheme !== 'file') return;
    linked.set(keyOf(uri), { line: event.selections[0].start.line, at: Date.now() });
  });
  const tabs = api.window.tabGroups.onDidChangeTabs((event) => {
    const openedAt = Date.now();
    for (const tab of event.opened) {
      const input = tab.input;
      if (!(input instanceof api.TabInputText)) continue;
      if (input.uri.scheme !== 'file' || !/\.md$/i.test(input.uri.fsPath)) continue;
      setTimeout(() => void redirect(tab, input.uri, openedAt).catch((err) => console.error(err)), SETTLE_MS);
    }
  });
  return { dispose: () => (selections.dispose(), tabs.dispose()) };
}
