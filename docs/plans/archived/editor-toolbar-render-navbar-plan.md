# Plan: Edit-mode Toolbar, Render Speed, Scroll Stability, Top Bar, and Sidebar Menus

Status: **Implemented** (2026-12-03, branch `feat/editor-toolbar-sidebar-polish`).
Reference file for review: `test-artifacts/01-master-specification.md`.
Packages: `packages/ui-core` (work items 1–4, plus sidebar hook in 5.1) and `packages/ide-ext` (work items 5–6).

## 1. Goal

Fix seven reported problems across Markdown edit mode and the VS Code Spec Files sidebar:

1. The floating formatting toolbar (action bar) behaves oddly: no hover menus, a `…`
   button with nothing useful in it, an over-long text-style menu, and an "H1 H1" label.
2. Clicking the `⠿` move handle on the left of a block sometimes scrolls the page.
3. Adding a block or changing a block's format has a visible delay.
4. The top bar (navbar) needs the same visual review the body and sidebar received.
5. In the VS Code Spec Files sidebar, the right-click menu and the move/delete confirmation
   popup are trapped inside the narrow sidebar panel instead of expanding outside it.
6. Moving a folder or file with a common name (e.g. `docs/references`) flags unrelated
   files across the workspace under "Also mentioned in" because the scanner searches for
   the bare word `"references"` as a raw substring.
7. Horizontally scrollable tables show a white feathering/fade smear on the right edge and
   beside frozen columns, washing out cell text, header tint, and cell borders.

## 2. Root causes (verified)

Measured with Playwright against the built bundle (`dist/`), 1280×900 viewport, using
the reference file (5 diagrams).

| # | Symptom | Root cause | Evidence |
|---|---|---|---|
| 1.1 | Dropdowns do not open on hover | `src/ui/actionBar.ts` wires only `click` on toolbar buttons; no hover listener exists. | Code read. |
| 1.2 | `…` adds nothing | In text-selection mode the overflow menu holds only "Clear formatting" and "Edit block". "Edit block" is redundant because the user is already editing. | `openSubmenu('submenu:overflow')` in `actionBar.ts`. |
| 1.3 | Text menu too long | `getBlockMenuItems().textAndHeadings` always lists Heading 1–6. | Code read. |
| 1.4 | "H1 H1" label | `getBlockTypeGroup()` sets the icon to `heading-1` **and** the text label to `H1`, so the same thing shows twice. | Code read + screenshot. |
| 2 | Move handle scrolls the page | `openBlockActions()` in `src/ui/app.ts` first calls `activeEditor.handle.commit()`. The commit runs `renderDocument()`, which empties the document (`docEl.innerHTML = ''`) and rebuilds it. While empty, the page is short, so the browser clamps the scroll position to 0. Nothing restores it. It only happens when a block was being edited, hence "sometimes". | Edit a block at scrollY 1394, click another block's handle: scrollY becomes **0**. Without an open editor: stays 1394. |
| 3 | Delay when adding / changing format | Every structural change (insert block, change block type, move, commit an edit) calls `renderDocument()`, which re-parses the file, rebuilds every block, and **destroys and recreates every diagram iframe**. Inline formatting (bold, italic) inside an open editor does not re-render and is fast. | Paragraph → Heading 2: **~830 ms** to next frame, longest blocking task **~950 ms**, all diagram iframes replaced. Bold: **~25 ms**, no long task. |
| 4 | Top bar inconsistencies | See §6 (measured sizes and styles). | Metrics script + light/dark screenshots. |
| 5.1 | Sidebar right-click menu clipped/flipped inside narrow panel | `baSpecBrowser.files` is a VS Code `WebviewView` iframe clipped to sidebar bounds; `fileManage.ts` draws an HTML menu inside it (`placeMenu` flips/clamps to keep it inside). | `specFilesView.ts` + `fileManage.ts` (`openMenu`). |
| 5.2 | Move/delete confirmation popup squeezed inside sidebar | `specFilesView.ts` passes `confirmInWebview` to `fileOp`, rendering `showConfirmDialog` inside the narrow sidebar instead of a VS Code modal. | `specFilesView.ts` line 105 + screenshot of moving `docs/references`. |
| 6 | Generic word `"references"` flags 22 unrelated files on folder move | `searchNeedles()` in `packages/ide-ext/src/linkScan.ts` takes only the last segment (`"references"`) and `scanForLinks()` runs `haystack.includes(n)` across all text files, matching ordinary prose and JS code/bundles. | `linkScan.ts` lines 34–86 + screenshot of moving `docs/references`. |
| 7 | Feathering smear on table right edge and frozen pane | `bindTableOverflowFade()` (`src/ui/tableEditor.ts` lines 68–84) sets `has-overflow-left` / `has-overflow-right`, and `spec-browser.css` lines 2975–2999 paint 28 px opaque `linear-gradient(..., var(--sb-bg))` overlays over the table cells, borders, and `<thead>` surface—even though `.freeze-col` already draws `--sb-shadow-col`. | `spec-browser.css` lines 2975–2999 + `tableEditor.ts` lines 68–84 + user screenshots. |

Issues 2 and 3 share one root cause: the full rebuild in `renderDocument()`.

## 3. Work item 1 — Action bar (edit mode)

Files: `src/ui/actionBar.ts`, `src/styles/spec-browser.css` (action bar section),
`test/actionBar.test.ts`.

### 1.1 Open menus on hover

- Add `pointerenter` / `pointerleave` handling to dropdown triggers
  (`[aria-haspopup="menu"]`) and to the popover (`.sb-actionbar-popover`).
- Open after **150 ms** of hover (avoids flicker when the pointer crosses the bar).
- Close **250 ms** after the pointer has left both the trigger and the open menu
  (grace period so the user can move diagonally into the menu).
- If a menu is already open, hovering another dropdown trigger switches immediately
  (no delay), like a desktop menu bar.
- Hover-open must **not** move keyboard focus (pass `autoFocus = false` to
  `openSubmenu`), so typing in the editor is not interrupted.
- Only for mouse/pen: ignore `pointerType === 'touch'`.
- Click and keyboard behaviour stay unchanged. Clicking a hover-opened menu's trigger
  keeps it open rather than toggling it shut (pin on click).
- Non-dropdown items (Comment form, Freeze form) stay click-only: they contain inputs.

### 1.2 Remove the useless `…` in text-selection mode

- Add a **Clear formatting** icon button (`fmt:clear`, icon `clear-format`) as the last
  item of the inline formatting group, so it is one click away. Route it to the
  existing `callbacks.onClearFormatting`.
- Remove the `edit-block` entry from the overflow menu and its handler branch.
  Keep `callbacks.onEditBlock` itself: it is still used by `block:edit`
  ("Edit source" for code and diagram blocks).
- In `selection` mode (single block and multi-block), stop adding the `overflow` group.
- `block` mode (opened from the `⠿` handle) keeps `…` with "Add below" and "Delete block".
- `insert` mode: check what its overflow shows. If it is empty, remove it there too.

### 1.3 Text menu: Heading 1–3 by default, "More headings" for 4–6

- In `renderBlockMenu()`, when rendering the `submenu:block-type` dropdown without a
  filter, show Paragraph and Heading 1–3, then a **More headings** row
  (`data-menu-more="headings"`, chevron icon).
- Clicking (or pressing Enter on) **More headings** reveals Heading 4–6 in place and moves
  focus to Heading 4. No re-positioning jump: re-run `positionSubPopover` after expanding.
- Show 4–6 immediately (no "More" row) when:
  - the current block is Heading 4, 5 or 6 (so the check mark is visible), or
  - a filter is typed (slash command), or
  - the menu is the insert menu (`submenu:insert-block`) and a filter is typed.
- Keep the list of options in one place (`getBlockMenuItems`); add a `secondary: true`
  flag on Heading 4–6 rather than a second list.

### 1.4 Fix "H1 H1"

- Make the text-style dropdown icon-only with a caret (`compactDropdown: true`), the
  same as the List and Block dropdowns beside it. The icon already shows the state
  (T for paragraph, H1–H6 for headings).
- Tooltip and `aria-label` read "Text style: Heading 1" (already built by
  `getBlockTypeLabel`).
- Remove the now-unused `textLabel` logic.

### Tests (`test/actionBar.test.ts`)

- Update the group-order assertions: selection mode no longer contains `overflow`.
- New: text-style group includes `fmt:clear` in selection mode for text blocks.
- New: block-type dropdown item is `compactDropdown` and has no visible text label.
- New: block menu for a paragraph lists Heading 1–3 plus the "More headings" row; for a
  Heading 5 target it lists 1–6 with no "More" row; with a filter it lists matches from 4–6.
- Hover timing is DOM behaviour; verify in the Playwright check (§10), not in unit tests.

## 4. Work items 2 + 3 — Stop the page jump and the delay

Files: `src/ui/app.ts` (`renderDocument`, diagram mounting), possibly
`src/diagrams/diagramRouter.ts` (only if a handle needs an update method).

### Step A (this change)

**A1. Keep the scroll position across every re-render.**

- Inside `renderDocument()`, before emptying `docEl`, record the first block whose top
  edge is visible (its `data-block-id`) and its offset from the top of the viewport.
- After rebuilding, find the block with the same id (or the nearest following block if
  it was removed) and scroll so it sits at the same offset. Fall back to restoring the
  raw scroll value.
- Do this once in `renderDocument()`, the single shared place, so every caller (move
  handle, insert, convert, undo/redo, external change) benefits. Remove the ad-hoc
  scroll restore around line 1449 if it becomes redundant.
- Also lock the document's height during the rebuild (`min-height` set to the old
  height, cleared next frame), so the browser never sees a short page and never clamps.

**A2. Reuse unchanged diagrams instead of reloading them.**

- Before emptying `docEl`, detach existing diagram cards into a cache keyed by
  **diagram source + content** (e.g. `descriptor.source + path + content` string). Do not
  call `destroy()` on them yet.
- When rebuilding, if a diagram block's key matches a cached card, move that existing
  card node into the new block wrapper instead of calling `mountDiagramCard`.
- Destroy only the cached cards that were not reused.
- Risk: the diagram handle's callbacks (save, edit source, quote) capture the block
  index and text from the render that created them. Fix by making those callbacks look
  the block up by id from `currentText` at call time, or by adding an
  `updateCallbacks()` method to the handle. Pick whichever is smaller after reading
  `mountDiagramCard`.
- Risk: moving an iframe in the DOM reloads it in browsers. Use a placeholder approach
  instead: keep the card in place where possible, or, if moving is unavoidable, measure
  whether a reloaded cached iframe is still faster (it skips re-parsing). Profile before
  choosing.

**A3. Measure.**

- Before coding, profile the 950 ms task in Chromium DevTools format
  (`page.tracing` / CDP) to confirm how much time is diagram iframes versus block
  rebuild versus `computeSpecDiff`.
- Target after Step A: Paragraph → Heading 2 under **150 ms** to next frame on the
  reference file; scroll position unchanged (±2 px) after clicking the move handle with an
  open editor.

### Step B (only if Step A misses the target)

Incremental rendering: rebuild only the blocks whose id or content changed, keyed by
block id. This is a large rewrite of `renderDocument()` (a 5,500-line file) with wide
impact (comments, review notes, diffs, collapsed headings, sticky headers), so it is out
of scope unless A3 shows the remaining time is in the block rebuild itself.

### Tests

- Extract the "find anchor block + offset" and "find restore target" logic into a small
  pure helper (e.g. `src/ui/scrollAnchor.ts`) and unit-test it: same block present,
  block removed (falls back to next), document empty.
- Extract the diagram cache key function and unit-test it (same content → same key;
  changed content → different key).
- Playwright check (§10) for the real jump and timing.

## 5. Shared-interface contract (for parallel workers)

Work items 1, 2+3, 5+6, and 7 touch largely disjoint files and can run in parallel:

- Worker A (`packages/ui-core`): `src/ui/actionBar.ts`, action-bar rules in `src/styles/spec-browser.css`,
  `test/actionBar.test.ts` (and table edge-fade rule removal in `src/styles/spec-browser.css`
  lines 2975–2999, or keep Work item 7 with Worker B / main agent since `app.ts` calls `bindTableOverflowFade`).
- Worker B (`packages/ui-core`): `src/ui/app.ts` render path, new `src/ui/scrollAnchor.ts` + tests,
  diagram cache.
- Worker C (`packages/ide-ext` + `ui-core` sidebar hook): `packages/ui-core/src/ui/fileManage.ts`,
  `fileBrowser.ts`, `fileBrowserView.ts` (`nativeContextMenu` + `runMenuAction`), plus
  `packages/ide-ext/src/specFilesView.ts`, `extension.ts`, `package.json`, `linkScan.ts`,
  `fileOps.ts`, and `packages/ide-ext/test/linkScan.test.ts`.
- Contract:
  - Callback names in `ActionBarCallbacks` stay as they are
    (`onClearFormatting`, `onEditBlock`, `onConvertSyntax`, `onInsertSyntax`). New action id
    `fmt:clear` is handled inside `actionBar.ts` by calling `onClearFormatting`; no
    `app.ts` change needed for it.
  - `FileBrowserViewHost` adds optional `nativeContextMenu?: boolean`, and `FileBrowserController`
    exposes `runMenuAction(action: FileMenuAction, targetPath?: string | null): void` so
    `specFilesView.ts` delegates native menu commands without duplicating file-op logic.
- Workers A and B do not edit `fileManage.ts`, `fileBrowser*.ts`, `packages/ide-ext/*`,
  the top bar markup, `project-summary.md`, or `icons.ts`; the main agent owns the top bar,
  `icons.ts`, and final integration/build (`copy-ui.mjs`).

## 6. Work item 4 — Top bar (navbar) review

Measured (light theme): bar height 44 px, items:

| Item | Size | Icon | Weight |
|---|---|---|---|
| Files, Review, Raw, Panel, Settings | 26×26 | 16 px | 500 |
| Back, Forward, Undo, Redo | 30×26 | 14 px | 600 |
| Save (when dirty) | 72×26, filled accent | 15 px | 500 |
| Cancel (when dirty) | 62×26, text | — | 500 |
| "Unsaved" | red pill | — | — |

Findings and fixes, in priority order:

1. **Three signals for one state.** A filled Save button, a Cancel button and a red
   "Unsaved" pill all say "you have unsaved changes". Red normally means an error.
   - Remove the "Unsaved" pill text. Keep the `role="status"` element for screen readers
     (visually hidden text "Unsaved changes").
   - Show a small accent dot on the Save button when dirty.
   - Rename Cancel to **Discard** (clearer about what it does) and keep it a quiet ghost
     button. Keep the existing confirm behaviour.
2. **Layout shift.** Save/Cancel appear and disappear next to the file name, so the
   undo/redo buttons jump sideways every time the file becomes dirty or clean.
   - Move Undo, Redo, Discard and Save into one **edit cluster on the right**, before the
     view tools. The file name keeps a stable position.
   - In the cluster, hidden buttons should not shift their neighbours: order them
     Undo, Redo | Discard, Save, so items appear at the outer edge.
3. **Inconsistent sizes.** Make every top-bar icon button 26×26 with a 16 px icon and
   the same font weight. Drop the `sb-btn-compact` 30 px width for nav/undo/redo
   (use `sb-btn-icon`).
4. **No grouping.** Every gap is the same 8 px, so navigation, file, edit and view tools
   blur together. Add the existing faint vertical separator (`.sb-toolbar-sep`, already
   used for the edit host) between: navigation | file name … edit cluster | view tools |
   settings.
5. **Heavy pressed state.** The pressed panel toggle has an accent fill plus a 1 px
   accent ring. Use the lighter accent tint used in the sidebar (no ring), matching VS
   Code's toggled title-bar buttons.
6. **Unclear icons.**
   - Review mode uses `cite` (speech bubble), which reads as "comments". Use a distinct
     review icon (e.g. a pen-on-page or check-in-bubble glyph) added to `icons.ts`.
   - The outline/comments panel toggle uses `list-ul`. Use a "right panel" icon (rectangle
     with a right-side column), like VS Code's secondary sidebar toggle.
7. **Long paths.** Check narrow windows (600–800 px): the folder part of the path must
   shrink first and the file name must stay readable, with the full path in the tooltip.
   Fix the CSS if it does not.
8. **Height.** 44 px is taller than VS Code's 35 px bars. Keep 44 px for now (enough room
   for touch and the Save button); revisit only if the user wants it denser.

Files: `src/ui/app.ts` (toolbar markup and `updateSaveUi`), `src/styles/spec-browser.css`
(toolbar section), `src/ui/icons.ts` (two icons). Tests: extend any existing toolbar test,
or add a small test for `updateSaveUi` state (dirty → Save dot + Discard visible,
clean → hidden, status text set).

## 7. Work item 5 — VS Code sidebar native right-click menu & modal popup

Files: `packages/ui-core/src/ui/fileManage.ts`, `fileBrowser.ts`, `fileBrowserView.ts`;
`packages/ide-ext/package.json`, `src/specFilesView.ts`, `src/extension.ts`.

### 5.1 Native right-click menu (`webview/context` + `data-vscode-context`)

An HTML menu inside a `WebviewView` cannot cross the sidebar iframe boundary. To make the
menu open outside the sidebar with its top-left (or bottom-left near the bottom of the
screen) anchored to the cursor, use VS Code's native `webview/context` menu for the
sidebar only (the in-editor Files drawer keeps its HTML menu).

- **In `packages/ui-core` (`fileManage.ts`, `fileBrowser.ts`, `fileBrowserView.ts`):**
  - Add `nativeContextMenu?: boolean` to `FileBrowserViewHost`, `FileBrowserHost`, and
    `FileManageContext`.
  - When `nativeContextMenu` is true:
    - Set `treeEl.dataset.vscodeContext = JSON.stringify({ webviewSection: 'empty', preventDefaultContextMenuItems: true })`
      so right-clicking empty space exposes `New File…`, `New Folder…`, `Add Files…`, `Paste`.
    - On right-click `mousedown` (`e.button === 2`) before `contextmenu` fires, update
      `selection` (just like `openMenu` does today: if the clicked row is not in `selection`,
      select `[row.path]`; if empty space, clear selection) and stamp `row.el.dataset.vscodeContext`
      with `{ webviewSection: 'row', targetPath: row.path, isDir: row.isDir, multiSelect: selection.size > 1, preventDefaultContextMenuItems: true }`.
    - On `contextmenu` (unless `editing` is true): do **not** call `e.preventDefault()` and
      do **not** open `menuEl`, letting VS Code handle the event and show its native menu.
  - Expose `runMenuAction(action, targetPath)` on `FileManageController` and
    `FileBrowserController` to invoke the existing `actions.*` map (`newFile`, `newFolder`,
    `addFiles`, `cut`, `copy`, `paste`, `duplicate`, `copyPath`, `copyRelativePath`,
    `reveal`, `rename`, `delete`) so inline `Rename…`, `New File…`, `New Folder…`,
    selection sync, folder auto-expand, and reload stay in one place (SSOT).
- **In `packages/ide-ext` (`package.json`, `specFilesView.ts`, `extension.ts`):**
  - Pass `nativeContextMenu: true` in `specFilesView.ts` when mounting `mountFileBrowserView`.
  - Declare `baSpecBrowser.ctx.*` commands and `menus.webview/context` entries in
    `package.json` gated by `when: "webview == 'baSpecBrowser.files'"`, `webviewSection`,
    and `!multiSelect` (matching the existing `fileManage.ts` groups and items).
  - Note on VS Code API constraint: `webview/context` item labels are static in
    `package.json`, so `Delete 3 Items` uses a static label such as `Delete` (or two
    separate commands toggled by `multiSelect`).
  - When VS Code invokes a `baSpecBrowser.ctx.*` command, its callback receives the merged
    `data-vscode-context` object (`{ targetPath, ... }`) and posts
    `{ type: 'menuAction', action, targetPath }` to the `baSpecBrowser.files` webview,
    which calls `browser.runMenuAction(msg.action, msg.targetPath)`.

### 5.2 Native modal dialog for sidebar confirmations

- In `packages/ide-ext/src/specFilesView.ts`, replace `confirmInWebview(webviewView.webview, req)`
  in the `fileOp` handler with a VS Code native modal (`confirmInVsCodeModal(req)`):
  - Call `vscode.window.showWarningMessage(req.message, { modal: true, detail }, ...items)`
    where `detail` formats `req.sections` (e.g. `Files with affected links` and
    `Also mentioned in (not changed)`).
  - Map the chosen `vscode.MessageItem` back to its `button.id`, or `null` when dismissed.
  - Keep `confirmInWebview` / `showConfirmDialog` for full-width editor `WebviewPanel`s.

## 8. Work item 6 — Fix generic-word false positives in `linkScan.ts`

Files: `packages/ide-ext/src/linkScan.ts`, `packages/ide-ext/src/fileOps.ts`,
`packages/ide-ext/test/linkScan.test.ts`.

### Root cause & fix

- Currently `searchNeedles()` takes only the last path segment (`"references"` from
  `docs/references`) and `scanForLinks()` tests `haystack.includes(n)` across all workspace
  files. Moving a folder or file with a common English or code name floods "Also mentioned
  in" with unrelated files (including compiled bundles in `packages/ide-ext/media/*.js` and
  source code).
- Fix `linkScan.ts` so candidate detection respects path and token boundaries:
  - Pass whether each move is a directory (`isDir?: boolean`, or detect folder moves via
    `fileOps.ts` `isDir(m.from)` / trailing path context).
  - **Folder moves:** match only path-like references to the folder—e.g. `references/`,
    `references\`, `/references` followed by a path delimiter/quote/whitespace/end (and
    URI-encoded equivalents, or the workspace-relative path such as `docs/references`).
    Never match the bare word `"references"` inside prose (`"API references"`) or inside
    identifiers (`hasReferences`).
  - **File moves:** require token/path boundaries around the filename (preceded by `/`, `\`,
    whitespace, quote, `(`, `[`, `<`, `=`, or line start; not part of a longer identifier),
    especially for extensionless or common names.
  - Keep `rewriteLinks` (which already verifies `opts.exists(absPath)` before editing any
    `.md`/`.html` link) as the exact rewriter.
- Tests (`packages/ide-ext/test/linkScan.test.ts`):
  - Moving folder `docs/references` does **not** report prose (`"see references below"`) or
    code (`"const references = []; hasReferences()"`) in `mentioned`, while still catching
    `docs/references/a.md`, `./references/orders.sql`, and `[refs](docs/references)`.
  - Moving a file with a common name does not match substrings inside longer identifiers.

## 9. Work item 7 — Remove table edge-feathering smear (right edge & frozen pane)

Files: `packages/ui-core/src/styles/spec-browser.css` (lines 2975–2999),
`packages/ui-core/src/ui/tableEditor.ts` (`bindTableOverflowFade` and line 243),
`packages/ui-core/src/ui/app.ts` (line 2140), `packages/ui-core/src/ui/tableSelection.ts`
(`overflowFadeState`), and `packages/ui-core/test/tableSelection.test.ts`.

### Root cause & fix

- `bindTableOverflowFade()` toggles `has-overflow-left` and `has-overflow-right`, and
  `.sb-table-editor.has-overflow-left::before` / `.has-overflow-right::after` paint a 28 px
  opaque `linear-gradient(..., var(--sb-bg))` overlay across the table.
- That white-out fade blurs readable text, erases the header's `--sb-surface` tint and outer
  borders on the right edge, and cuts through scrolled columns beside `.freeze-col` (which
  already separates cleanly via `box-shadow: var(--sb-shadow-col)`).
- **Fix:** Remove the opaque `--sb-bg` feathering pseudo-elements (`.has-overflow-left::before`,
  `.has-overflow-right::after`) and their `--sb-fade-*` / `--sb-freeze-w` geometry sync in
  `bindTableOverflowFade()` (delete `bindTableOverflowFade` + unused `overflowFadeState` and
  its callers, or keep a clean `box-shadow` divider on `.freeze-col` only).
- **Verify:** Scroll a wide table (both read mode and edit mode, with and without frozen
  columns, light and dark themes): text, borders, selection outlines, and header backgrounds
  stay crisp with no white feathering smear on the right edge or next to frozen columns.

## 10. Verification

Fast checks (during work):

- `npm run build` in `packages/ui-core` and `packages/ide-ext` (includes `copy-ui.mjs`).
- `npm test` (runs unit tests in both `packages/ui-core` and `packages/ide-ext`).

Playwright & VS Code checks (scripts kept in the session scratchpad, not committed):

- Action bar: hover over the text-style dropdown opens it within ~200 ms without moving
  focus; moving into the menu keeps it open; leaving closes it. Screenshot light + dark.
- Text menu: paragraph shows H1–H3 + "More headings"; expanding shows H4–H6.
- Toolbar label: heading block shows a single H1 icon, no "H1" text.
- Scroll: edit a block at scrollY ≈ 1400, click another block's `⠿` handle: scrollY
  unchanged (±2 px).
- Speed: Paragraph → Heading 2 under 150 ms to next frame; diagram iframes not
  replaced when their content did not change.
- Top bar: screenshots light + dark, clean and dirty states, at 1280 px and 700 px.
- Table scroll & frozen columns: screenshots of wide table in read + edit mode, scrolled
  left/right with frozen column, verifying no feathering smear on right edge or beside
  frozen columns.
- VS Code Extension Host manual check (to test Work items 5 & 6):
  - Right-click a file, folder, multi-selection, and empty space near the right edge of the
    Spec Files sidebar: native menu opens anchored to the cursor and overflows outside the
    sidebar panel; all actions (including inline `Rename…` and `New File…`) work.
  - Drag `docs/references` to another folder: no false-positive 22-file mention popup; when a
    real reference/mention exists, VS Code's native modal dialog opens centered over the
    window instead of squeezed inside the sidebar.

Before merging to `main`: run the E2E suite for the changed areas plus a full build, per
the repository workflow.

## 11. Rollout order

1. Worker A (action bar), Worker B (render path, Step A + table edge-fade removal in `app.ts`/`tableEditor.ts`), and Worker C (sidebar native
   menu/modal + `linkScan.ts` fix) in parallel.
2. Main agent: top bar changes, icons, table CSS cleanup, integration, `packages/ide-ext` build (`copy-ui.mjs`),
   and review of all workers' diffs.
3. Tests, Playwright checks, VS Code Extension Host check for sidebar menu/modal, update
   `project-summary.md` (Editing, Look, and File Management rows).
4. Decide on Step B only from the A3 measurements.

## 12. Out of scope

- Incremental rendering (Step B) unless measurements require it.
- Changing the body editor's interaction model.
- Using the VS Code icon pack in the editor body/top bar (the VS Code sidebar native
  context menu uses VS Code's built-in menu UI by design).
