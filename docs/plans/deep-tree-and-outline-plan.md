# Plan: Deep File Trees and Outline Pane

Status: **Draft** (2026-12-04). Not started.
Packages: `packages/ui-core` only. The shared file list (`ui/fileBrowser.ts`) is used by both the browser version's left panel and the VS Code Spec Files sidebar (`fileBrowserView.ts`), so both get the changes.

## 1. Goal

- **Deep trees fit without sideways scrolling.** Spec folders are often 6–8 levels deep with long file names (for example `PolicyService/.agent-artifacts/api-specifications/policy-service-v2/apis/adjustment-proposals-mta/update-adjustment-proposal/update-adjustment-proposal-api-specification.md`). Today the tree scrolls sideways and the parent folders disappear off the left edge.
- **Headings get their own pane.** Document headings move out of the file tree into an Outline pane at the bottom of the panel, so they no longer inherit 5–7 levels of folder indent.

Out of scope (considered and rejected): sliding the tree on hover (moves under the mouse), hiding the repeated folder name inside file names (shows a name that is not the real one), a focus-folder button (needs a click), a flat list view, and on/off switches for each behaviour.

## 2. Part A — Deep trees

### 2.1 No sideways scrolling

- The tree no longer scrolls sideways. Rows are as wide as the panel; long names are shortened (2.4).
- Widening the panel (existing resizer) still shows more of each name.

### 2.2 Indent shrinks to fit (option A)

- Today every level steps in 16px (`TREE_INDENT` in `ui/icons.ts`).
- New: the tree finds its deepest **open** row and picks one step size for the whole tree, so that the deepest row still leaves at least 140px for its name. The step is between 8px and 16px. A shallow tree looks exactly as today.
- It is recalculated only when a folder is opened or closed, when the file list changes, or when the panel is resized. It never changes while scrolling or hovering.
- One function computes it (for example `treeIndentStep(maxDepth, panelWidth)` in `ui/icons.ts`), and `treeRowPadding()` uses it. The folder guide lines read the same value (a CSS variable set on the tree), so lines stay aligned with their folders.
- Folder guide lines are hidden until the pointer is over the files and folders, except the lines of every folder on the open file's path, which always show (its direct folder's line is darker). The open file and the outline's current heading are shown by a tint only, with no left accent bar.

### 2.3 Side scroll on hover, only when needed

- Decided by the hovered row alone (not its children or siblings). If its icon is visible and its whole name fits at the current position, nothing moves. A hidden folder arrow alone is no reason to move.
- Otherwise the tree scrolls sideways by whole folder levels, as little as needed, and never further than putting the hovered row's own level at the left edge, so folders one level up stay in view.
- A short pause (about 120ms) before moving, so sweeping the pointer across rows does not move anything.
- Moving the pointer off the files scrolls back to the start. Keyboard focus brings the focused row into view the same way.
- The frozen folder rows (2.5) scroll sideways with the list. Folders whose icon is scrolled off to the left get no frozen row.
- Users who ask the system for reduced motion get the change without easing.
- No sideways scrollbar ever appears.

### 2.4 Names cut at the end, scroll on hover

- File and folder names that do not fit are cut at the end with "…" (no middle cut). No tooltip.
- Hovering a cut name: after a short pause the name scrolls left to show its end; it returns on leave or scroll.

### 2.5 Frozen folder rows (replace the breadcrumb bar)

- The parent folders of the rows at the top of the list stay frozen above them as real rows at their own indent, so guide lines run up into them (for example `overview.md`'s line reaches the frozen `PolicyService` row).
- Every parent folder gets its own frozen row, up to 40% of the list's height. Past that, the top folder stays, the folders just below it fold into one "⋯ N more folders" row (click to show them all until the next scroll), and the folders nearest the list stay.
- Clicking a frozen row scrolls the list to that folder.
- Guide lines: hidden until the pointer is over the files and folders, except the lines of every folder on the open file's path, which always show (its direct folder's line is darker). Hovering a file highlights its folder's line.

## 3. Part B — Outline pane

### 3.1 Behaviour

- The panel becomes three parts, top to bottom: the search row and file tree; a thin drag bar; the **Outline** pane.
- The Outline shows the headings (H1–H3, the same rule as today, `extractHeadingsUpToH3`) of the file open in the viewer. Its header shows the file name.
- Headings always start at the pane's left edge and step in 12px per level, whatever the file's folder depth.
- Clicking a heading scrolls the viewer to it, as clicking a heading row in the tree does today. The heading currently in view is highlighted.
- **Collapsible like an accordion:** clicking the Outline header folds the pane down to its header only and gives the room back to the tree; clicking again opens it. Default: open.
- The drag bar sets the pane's height (default about a third of the panel, minimum about 60px, the tree keeps at least about 140px).
- Open/closed state and height are remembered in the user settings (the existing settings store, not new storage).
- No file open, or a file without headings (image, spreadsheet): the pane shows a short message such as "No headings in this file."

### 3.2 What goes away
- The Outline tab in the viewer's right panel. The tab is renamed **File info** and keeps the file metadata only. The narrow-window outline at the top of the document stays (the side panel is usually hidden there).

- Heading rows under files in the tree (`expandedHeadingFiles`, `treeHeadingPadding`, the heading guide lines, the expand arrow on Markdown files). Files become plain rows.
- Check first: anything else that relies on heading rows in the tree (tests, keyboard navigation, the review-mode note buttons) and move it to the Outline or remove it.

### 3.3 Where the code lives

- `ui/outlinePane.ts` (new): renders the pane, header, collapse and resize, and calls back to open a heading.
- `ui/fileBrowser.ts`: drops heading rows; hosts the outline pane under the tree; passes the active file and heading changes in.
- VS Code sidebar (`fileBrowserView.ts`): already receives the active file (`onActiveFile`) and reads files (`readFile`), so the same pane works there with no new host messages. The current heading needs one small addition if the viewer does not already report it.

## 4. Tests

- Unit: the indent step for shallow and deep trees and narrow and wide panels; when the slide-left fallback turns on and by how much (the shared-folder rule, never past the icon of the shallowest row on screen); one-span label (no middle cut); hover side scroll (only when needed, by whole levels, capped at the row's level); frozen rows (chain, off-left folders, fold past the cap); outline heading list and collapse state saved.
- Existing file browser and action bar tests updated for the removed heading rows and the new layout.
- Browser check (Playwright, folder faked): a 8-level tree in a 330px panel shows no sideways scrollbar, hovering a cut name scrolls it, hovering a deep row scrolls the tree sideways only when needed and back on leave, frozen folder rows appear and line up with the guide lines; the Outline pane shows the open file's headings, collapses, resizes and scrolls the viewer. Screenshots in light and dark.

## 5. Order and size

One PR, two steps:

1. **Part B — Outline pane.** Medium. Removing heading rows from the tree first makes Part A simpler.
2. **Part A — Deep trees.** Medium. 2.1, 2.2 and 2.4 first; 2.3 (side scroll on hover) and 2.5 (frozen folder rows) last, in the same PR.

## 6. Questions to settle while building

1. Should the Outline pane also exist in the VS Code sidebar? Planned: yes, same component.
2. Minimum name room of 140px and indent step range 8–16px: tune on the screenshot's real tree.
