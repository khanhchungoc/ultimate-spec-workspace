# Plan: Web Version — In-Page File Tabs and Multiple Folders

Status: **Draft** (2026-12-03). Not started.
Packages: `packages/ui-core` (shared viewer), `packages/web` (browser host). `packages/ide-ext` is unchanged.
Builds on: the web version (`packages/web`) and the docked left file panel (`dockedFilePanel` capability).

## 1. Goal

Two improvements for the browser version only:

- **Item 4 — Tabs.** Files open as tabs inside the page, not in a new browser tab or as a download. Text files the viewer cannot show today (JSON, YAML, TXT, logs, code) open in the viewer as read-only, colour-highlighted code.
- **Item 5 — Folders menu.** Add a folder, open a different folder, or remove a folder from the workspace. The folder list is remembered between visits.

VS Code keeps its current behaviour: it has its own tabs and its own workspace folders.

## 2. Guiding rules (low maintenance)

- Features live in `ui-core`, switched on by a capability flag. `packages/web` only supplies file access and folder handles.
- Reuse existing parts: the code highlighter (`markdown/codeHighlight.ts`), the preview router (`previews/previewRouter.ts`), the file panel header slot (`fileBrowser.headerActionsEl`), and the multi-root path scheme that VS Code already uses (`<folder-name>/<path>`).
- No new libraries.

## 3. Item 4 — In-page tabs

### 3.1 Behaviour

- A tab strip sits under the top toolbar, to the right of the side panel.
- Picking a file in the file panel opens it in a tab, or switches to its tab if it is already open.
- **Preview tab:** a single click opens a tab that is replaced by the next single click, like VS Code. Editing the file or double-clicking keeps the tab. This stops the strip filling up while browsing.
- Links in a spec that today call `openInNewTab` open an in-page tab instead.
- Each tab remembers its scroll position and the heading it was opened at.
- Close a tab with its × button, a middle-click, or Ctrl+W (Ctrl+W only while focus is inside the viewer, since browsers reserve it in some cases). Closing the active tab shows the tab to its right, or else the one to its left.
- Back and forward (the browser buttons and the toolbar arrows) keep moving between files as today. The page address still shows the active file.

### 3.2 What each file type shows

| File type | Shown as |
|---|---|
| Markdown, Mermaid, HTML diagrams, images, `.xlsx`, `.csv` / `.tsv`, `.eml` / `.msg` | As today |
| Text and code: `.json`, `.yaml` / `.yml`, `.txt`, `.log`, `.xml`, `.sql`, `.ts` / `.js` / `.py`, and so on | **New:** read-only code view, highlighted by `highlightCode()`, with line numbers and Cite for Chat on selected lines |
| `.pdf` | **New:** the browser's own PDF viewer inside the tab, read-only |
| Word, PowerPoint, old Excel, other binary files | A card with the file name, size and a **Download** button; no automatic download |

A file counts as text when its extension is on a known text list, or when its first 8 KB contain no zero bytes. Files over 2 MB show the download card instead of the code view.

### 3.3 Unsaved changes

Only one document is rendered at a time; other tabs keep just their path and view state. Switching away from a tab with unsaved edits asks **Save / Discard / Cancel**, the same choice as switching files today. Check first: `loadFile()` currently resets `isDirty` without asking, so confirm where today's prompt lives and reuse it.

### 3.4 Code changes

- `adapter.ts`: add `inPageTabs?: boolean` to `StorageCapabilities`. The web adapter sets it.
- `previews/previewTypes.ts`: add the kinds `'text'` and `'pdf'` to `classifyPreviewFile`, plus a text-extension list (single source of truth). `isSpecBrowserFile` returns true for them only when the host can show them: pass the capability in, or split the function.
- `previews/textPreview.ts` (new): read-only code view built on `highlightCode`.
- `previews/pdfPreview.ts` (new): an `<iframe>` pointing at the file's asset address (`getAssetUrl`).
- `ui/tabStrip.ts` (new): renders the tabs and handles clicks, close and keyboard. It holds the tab list only and calls back into `app.ts` to load files.
- `ui/app.ts`: when `inPageTabs` is on, the file panel's `open` and the link handler go to the tab strip instead of `adapter.openInNewTab`. Keep a per-tab view state (scroll, heading).
- `packages/web/src/webAdapter.ts`: set `inPageTabs: true`. `openInNewTab` stays only for the explicit "Open in new browser tab" menu entry, if we keep one.

### 3.5 Tests

- Unit: tab list rules (open, preview replace, pin on edit, close order, no duplicates); the text and PDF classification; the 2 MB and binary-sniff rules.
- Browser (Playwright, folder faked with the browser's private storage): open three files, switch, close, edit then switch (prompt), JSON shows as code, PDF shows in the tab, `.docx` shows the download card, back and forward.

### 3.6 Size and risk

This is the largest item: medium to large. The main risk is `app.ts` assuming a single open file (`activePath`, `isDirty`, `pendingExternal`, outside-change notices). Tabs must not keep hidden state for background documents; reloading a tab's file from disk on switch keeps this simple.

## 4. Item 5 — Folders menu (multiple folders)

### 4.1 Behaviour

- A **Folders** button (folder-plus icon) in the file panel header opens a menu:
  - **Add folder…** — pick another folder; it joins the workspace.
  - **Open a different folder…** — pick a folder that replaces every open folder.
  - **Remove "<name>"** — one entry per open folder. Removing the last folder returns to the start screen.
- With one folder, the panel looks as today. With two or more, each folder is a top-level entry, the same layout VS Code uses for multi-folder workspaces.
- Paths become `<folder-name>/<path>` once there are two or more folders. That matches the VS Code host, so Cite for Chat, review notes and links produce the same paths in both. Two folders with the same name get ` (2)`, ` (3)` added to the display name.
- The folder list and its order are remembered between visits (IndexedDB). On return, the start screen offers **Reopen workspace (N folders)**. The browser asks permission once per folder.
- Files that are open from a removed folder close their tabs (item 4) or return to the empty state.

### 4.2 Code changes

- `ui/fileBrowser.ts` / `ui/app.ts`: a generic optional host hook, for example `adapter.workspaceMenu?(): Promise<{ label: string; run(): Promise<void> }[]>`, shown as a menu button in `headerActionsEl`. The shared viewer knows nothing about folders; any host can add menu items. After `run()` the host fires `onTreeChanged`.
- `packages/web/src/workspaceStore.ts` (new): wraps several `FolderStore`s as one. With one folder it passes through; with two or more it routes `<folder-name>/...` paths to the right store and lists the folders as top-level entries. `webAdapter.ts` stays unchanged apart from its menu items and folder events.
- `packages/web/src/savedFolder.ts`: store a list of handles instead of one (and read the old single-handle key once, so existing users keep their folder).
- `packages/web/src/main.ts`: start screen with "Reopen workspace"; Add / Replace / Remove call the browser folder picker and rebuild the workspace store.

### 4.3 Tests

- Unit (`workspaceStore`): path routing, top-level listing, duplicate names, removing a folder, the single-folder pass-through (paths unchanged), and outside-change checks across folders.
- Browser: add a second folder, check both trees and the path prefixes in Cite for Chat, remove one, reload and reopen the workspace.

### 4.4 Size and risk

Medium. The risk is the path change when going from one folder to two: open tabs, review notes and the page address use the old unprefixed paths. On a change of folder count, close the open tabs and clear review notes after a confirmation.

## 4b. File panel header (do together with item 5)

- Remove the "Workspace Files" title row from the shared file list (`ui/fileBrowser.ts`, `fileBrowserChrome.ts`).
- The search box becomes the panel's top row, made as tall as the top toolbar so the two line up in the docked browser layout.
- Collapse-all moves to the right of the search box. The Folders menu button (item 5) sits beside it, so item 5 needs no header.
- The change is in the shared component, so the VS Code Spec Files sidebar gets the same row. It already hides the title, so it changes little there. Check its spacing.
- Tests: the existing file browser tests still pass; browser screenshot of the docked panel showing the aligned top row.

## 5. Decisions needed

1. **Text files read-only or editable?** Recommended: read-only (this plan). Editing needs a code editor, which is much more work.
2. **Remember open tabs after a reload?** Recommended: no for the first version, but keep the active file in the page address as today.
3. **Preview tab (replaced by the next single click)?** Recommended: yes, to match VS Code.
4. **One PR for items 4 and 5, or two?** Recommended: two. Ship item 5 first (smaller, independent), then item 4.

## 6. Order

1. Item 5 with 4b: `workspaceStore` and its tests, the header-less search row with collapse-all and the Folders menu, saved folders, start screen.
2. Item 4: the text and PDF previews and classification, the tab strip, `app.ts` wiring, the unsaved-changes prompt.
3. A full test run, build and browser check per PR; README "Web version" section updated.
