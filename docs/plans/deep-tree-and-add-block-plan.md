# Plan: Deep File Trees, Outline Pane and a Compact Add Block Menu

Status: **Draft** (2026-12-04). Not started.
Packages: `packages/ui-core` only. The shared file list (`ui/fileBrowser.ts`) is used by both the browser version's left panel and the VS Code Spec Files sidebar (`fileBrowserView.ts`), so both get the changes.

## 1. Goal

- **Deep trees fit without sideways scrolling.** Spec folders are often 6–8 levels deep with long file names (for example `PolicyService/.agent-artifacts/api-specifications/policy-service-v2/apis/adjustment-proposals-mta/update-adjustment-proposal/update-adjustment-proposal-api-specification.md`). Today the tree scrolls sideways and the parent folders disappear off the left edge.
- **Headings get their own pane.** Document headings move out of the file tree into an Outline pane at the bottom of the panel, so they no longer inherit 5–7 levels of folder indent.
- **The Add block menu is half as tall** and reads top to bottom.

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

### 2.3 Tree slides left after scrolling (option B, fallback only)

- Only when the shrunk indent from 2.2 still does not fit (the deepest open row would get less than 140px).
- When scrolling stops (about 150ms after the last scroll), the tree finds the folders shared by every row on screen. If moving those levels off-screen gives the rows more room, the tree slides left by that amount, with a short ease (about 150ms). Scrolling back to shallower rows slides it back.
- **Limit:** the tree never slides further than the file or folder icon of the shallowest row on screen. That icon stays at the panel's left edge (with the normal small gap), so no visible row ever loses its icon or the start of its name. If a name is still longer than the room left after the full slide, it is cut in the middle (2.4) instead of sliding further.
- Those shared folders are already listed in the breadcrumb bar at the top (`sb-tree-breadcrumbs`), so you still see where you are, and clicking a breadcrumb goes there as today.
- Rows never move during scrolling or hovering, only after scrolling stops. Users who ask the system for reduced motion get the change without the ease.
- The breadcrumb bar shows one extra cue while the tree is slid: the first visible level is marked, so it is clear that levels to the left are hidden.

### 2.4 Names cut in the middle, full name on hover

- File and folder names that do not fit keep their start and their last ~12 characters, so the ending and the file type stay visible: `update-adjust…ification.md`.
- No measuring code: the label is split into a part that shrinks with "…" and an end part that does not.
- Hovering (or keyboard focus on) a row whose name is not fully shown (cut in the middle, or partly off-screen) shows a tooltip straight away, with no delay and no layout shift. It holds two lines:
  - the **full name**, e.g. `update-adjustment-proposal-api-specification.md`;
  - the **folder path relative to the opened folder**, e.g. `PolicyService/.agent-artifacts/api-specifications/policy-service-v2/apis/adjustment-proposals-mta/update-adjustment-proposal/`. If the path is wider than the screen it wraps onto more lines; it is never cut.
- The tooltip sits just below the row (above it near the bottom of the screen) and stays inside the window. It hides on mouse leave or scroll. Rows whose name is fully shown show no tooltip.
- The full name stays in the accessible label for screen readers.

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

- Heading rows under files in the tree (`expandedHeadingFiles`, `treeHeadingPadding`, the heading guide lines, the expand arrow on Markdown files). Files become plain rows.
- Check first: anything else that relies on heading rows in the tree (tests, keyboard navigation, the review-mode note buttons) and move it to the Outline or remove it.

### 3.3 Where the code lives

- `ui/outlinePane.ts` (new): renders the pane, header, collapse and resize, and calls back to open a heading.
- `ui/fileBrowser.ts`: drops heading rows; hosts the outline pane under the tree; passes the active file and heading changes in.
- VS Code sidebar (`fileBrowserView.ts`): already receives the active file (`onActiveFile`) and reads files (`readFile`), so the same pane works there with no new host messages. The current heading needs one small addition if the viewer does not already report it.

## 4. Part C — Add block menu

### 4.1 Layout

```
┌───────────────────────────────────────┐
│ TEXT & HEADINGS                       │
│ [ T ] [ H1 ] [ H2 ] [ H3 ] [ ⋯ ]      │   ⋯ shows H4 H5 H6 in the same row
├───────────────────────────────────────┤
│ LISTS                                 │
│ Bullet list      Numbered list        │
│ Task list                             │
├───────────────────────────────────────┤
│ BLOCKS                                │
│ Table            Code block           │
│ Callout          Quote                │
│ Mermaid diagram  Divider              │
│ Accordion                             │
├───────────────────────────────────────┤
│ [ Type to filter…            Enter ]  │
└───────────────────────────────────────┘
  [ + Add block ]
```

- About 310px wide. Text and headings become one row of small buttons; lists and blocks become two columns.
- **Always top-to-bottom order**, also when the menu opens upward. Remove the reversal (the function that reverses groups and items when the menu opens up, `actionBar.ts` around line 680).
- **Filter box** at the edge nearest the Add block button (bottom when the menu opens upward, top when it opens downward). It gets focus when the menu opens. Typing filters all sections live by label and keywords (the existing `filterBlockMenuOptions`); Enter inserts the first match (`pickFirstMenuItem`); Escape or a click outside closes.
- Typing `/` in the document keeps working: it opens the same menu with the filter already filled in.
- **Shortcut hints** on the right of each item only where typing that text in the editor really creates the block (check the editor's Markdown typing shortcuts first, for example `-`, `1.`, `>`, ```` ``` ````, `---`). No hint for items without a real shortcut. No invented hints (`!`, `mmd`, `[]`).
- Keep every block that exists today, including **Accordion**. The same list (`getBlockMenuItems`) stays the single source; only the layout changes.
- The "Turn into" dropdown on an existing block uses the same layout for the sections it shows.

### 4.2 Keyboard and accessibility

- Arrow keys move through items in reading order (left to right, then down), including between the heading buttons and the grids.
- Items keep their labels for screen readers; the heading buttons say "Heading 1" and so on, not just "H1".

## 5. Tests

- Unit: the indent step for shallow and deep trees and narrow and wide panels; when the slide-left fallback turns on and by how much (the shared-folder rule, never past the icon of the shallowest row on screen); middle-cut splitting (short names untouched, long names keep the ending); the tooltip shows only for rows not fully shown and holds the full name plus the relative folder path; outline heading list and collapse state saved; menu order no longer reversed when opening up; filter and first-match pick; hints only where defined.
- Existing file browser and action bar tests updated for the removed heading rows and the new layout.
- Browser check (Playwright, folder faked): a 8-level tree in a 330px panel shows no sideways scrollbar, the deep file name ends with its file type, hover shows the full name and its folder path, scrolling into the deep area slides the tree and the breadcrumb shows the hidden levels; the Outline pane shows the open file's headings, collapses, resizes and scrolls the viewer; the Add block menu opens upward in top-to-bottom order, filters, and inserts on Enter. Screenshots in light and dark.

## 6. Order and size

Three PRs, each shippable alone:

1. **Part C — Add block menu.** Small to medium, independent.
2. **Part B — Outline pane.** Medium. Removing heading rows from the tree first makes Part A simpler.
3. **Part A — Deep trees.** Medium. 2.1, 2.2 and 2.4 first; 2.3 (slide left) last, in the same PR.

## 7. Questions to settle while building

1. Should the Outline pane also exist in the VS Code sidebar? Planned: yes, same component.
2. Minimum name room of 140px and indent step range 8–16px: tune on the screenshot's real tree.
