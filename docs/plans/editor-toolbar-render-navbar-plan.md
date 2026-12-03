# Plan: Edit-mode Toolbar, Render Speed, Scroll Stability, and Top Bar Polish

Status: **Proposed** (2026-12-03). Nothing in this plan is implemented yet.
Reference file for review: `test-artifacts/01-master-specification.md`.
Package: `packages/ui-core` (all paths below are relative to it).

## 1. Goal

Fix four reported problems in Markdown edit mode:

1. The floating formatting toolbar (action bar) behaves oddly: no hover menus, a `…`
   button with nothing useful in it, an over-long text-style menu, and an "H1 H1" label.
2. Clicking the `⠿` move handle on the left of a block sometimes scrolls the page.
3. Adding a block or changing a block's format has a visible delay.
4. The top bar (navbar) needs the same visual review the body and sidebar received.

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
- Hover timing is DOM behaviour; verify in the Playwright check (§7), not in unit tests.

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
- Playwright check (§7) for the real jump and timing.

## 5. Shared-interface contract (for parallel workers)

Work item 1 and work items 2+3 touch different files and can run in parallel:

- Worker A: `src/ui/actionBar.ts`, action-bar rules in `src/styles/spec-browser.css`,
  `test/actionBar.test.ts`.
- Worker B: `src/ui/app.ts` render path, new `src/ui/scrollAnchor.ts` + tests,
  diagram cache.
- Contract: callback names in `ActionBarCallbacks` stay as they are
  (`onClearFormatting`, `onEditBlock`, `onConvertSyntax`, `onInsertSyntax`). New action id
  `fmt:clear` is handled inside `actionBar.ts` by calling `onClearFormatting`; no
  `app.ts` change needed for it.
- Neither worker edits the top bar markup, `project-summary.md`, or `icons.ts`; the
  main agent owns those.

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

## 7. Verification

Fast checks (during work):

- `npm run build` in `packages/ui-core`.
- `node --experimental-strip-types --test test/*.test.ts`.

Playwright checks (scripts kept in the session scratchpad, not committed):

- Action bar: hover over the text-style dropdown opens it within ~200 ms without moving
  focus; moving into the menu keeps it open; leaving closes it. Screenshot light + dark.
- Text menu: paragraph shows H1–H3 + "More headings"; expanding shows H4–H6.
- Toolbar label: heading block shows a single H1 icon, no "H1" text.
- Scroll: edit a block at scrollY ≈ 1400, click another block's `⠿` handle: scrollY
  unchanged (±2 px).
- Speed: Paragraph → Heading 2 under 150 ms to next frame; diagram iframes not
  replaced when their content did not change.
- Top bar: screenshots light + dark, clean and dirty states, at 1280 px and 700 px.

Before merging to `main`: run the E2E suite for the changed areas plus a full build, per
the repository workflow.

## 8. Rollout order

1. Worker A (action bar) and Worker B (render path, Step A) in parallel.
2. Main agent: top bar changes, icons, integration, review of both workers' diffs.
3. Tests, Playwright checks, update `project-summary.md` (Editing and Look rows).
4. Decide on Step B only from the A3 measurements.

## 9. Out of scope

- Incremental rendering (Step B) unless measurements require it.
- Changing the body editor's interaction model.
- Using the VS Code icon pack.
