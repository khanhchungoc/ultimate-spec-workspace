# Plan: Notion / Confluence Interaction Patterns for the Spec Browser

Status: **Proposed** (2026-12-03). Only item 8 (click-to-edit page details, plus add / delete field) is implemented; the rest is not.
Reference file for review: `test-artifacts/01-master-specification.md`.

## 1. Goal

Make buttons, the action bar, layout, and hover / click / edit behaviour feel like
Notion and Confluence, while staying visually native inside VS Code (theme tokens,
no box-in-box, icon-only title-bar actions — see the "Fit the spec browser into the
VS Code UI" change that precedes this plan).

## 2. Reference patterns

### Notion

- **Buttons:** almost all are ghost (text or icon, no fill). Hover adds a light grey
  wash. Only one filled primary action at a time.
- **Top bar:** breadcrumb on the left; Share, comments, and a `•••` page menu on the
  right. Page options (full width, small text, lock page) live in `•••`.
- **Block hover:** `+` (add) and `⋮⋮` (drag handle) fade in, side by side, aligned with
  the block's first line. Clicking `⋮⋮` opens the block menu (Turn into, Duplicate,
  Delete, Copy link, Comment, Move to). Dragging it reorders the block.
- **Heading hover:** a fold chevron for toggle headings.
- **Click:** one click places the caret. There is no separate edit mode and no box.
- **Text selection:** a floating bar centred just above the selection: Turn into ▾,
  B / I / U / S, code, link, comment, `•••`.
- **Insert:** typing `/` opens the block menu; `+` opens the same menu.
- **Tables:** hovering a row shows a handle; `+` bars appear on the bottom and right
  edges to add rows / columns.
- **Embeds:** click selects the embed (blue outline) and shows a small floating toolbar.
- **Page properties:** rows under the title; each row highlights on hover and the value
  is edited in place by clicking it.

### Confluence (Atlassian Design System)

- **Buttons:** three appearances — default (subtle grey fill), primary (blue), subtle
  (transparent, used in toolbars).
- **View mode top bar:** Edit (pencil), Share, watch / star, `•••` page actions.
- **Edit mode top bar:** one full formatting toolbar plus a blue **Publish / Update**
  button and a Close-draft action.
- **Heading hover:** a link icon that copies a link to the heading.
- **Text selection:** a floating comment button / inline toolbar above the selection.
- **Insert:** `/` commands and a `+` insert menu.
- **Tables:** clicking a cell shows a floating table toolbar under the table; `+` dots
  between rows and between columns insert at that position.
- **Macros / embeds:** click selects (blue border) and shows a floating toolbar with
  width (layout) options, edit, and delete.

## 3. Current state and gaps (from the review)

| Area | Spec Browser today | Gap |
|---|---|---|
| Buttons | Toolbar actions are ghost; popover / panel buttons are filled secondary | Mixed styles outside the toolbar |
| Top bar | Changes in edit mode (Edit as Markdown, Fit, TSV); gear opens Settings | Settings is closer to Notion's `•••` page menu |
| Block hover | Three stacked controls: move, add, block actions | **Bug:** on one-line blocks the stack overlaps the next block's gutter, so "Block actions" cannot be clicked. "Block actions" duplicates what the move handle could open |
| Heading hover | Fold chevron only | No copy-link-to-section |
| Click to edit | One click edits, margin bar marks the block | Matches Notion — keep |
| Text selection | Floating bar (Text ▾, B I U S, code, link, Comment, Cite, `•••`) anchored at the block's left edge | Covers the line above; filled buttons; not centred on the selection |
| Insert | `+` in the gutter | No `/` command |
| Tables | Row handle + blue cell outline; table actions in the top bar | No in-place "insert here" markers between rows / columns |
| Diagrams / embeds | Card header actions (HTML) or in-diagram buttons; "Click to interact" hint | Actions always visible; no select-to-show floating toolbar |
| Page details | Details section with a separate Edit button that switches to raw YAML | No click-to-edit per value |

## 4. Work items

### Phase 1 — small, low risk (recommended now)

1. **Two-control block gutter (fixes the overlap bug).**
   - Show `+` and `⋮⋮` side by side, vertically centred on the block's first line.
   - Click `⋮⋮` opens the existing block-actions menu; drag `⋮⋮` keeps today's move.
   - Remove the separate "Block actions" (`•••`) gutter button.
   - Files: `ui/leftMoveTab.ts`, gutter rendering in `ui/app.ts`, gutter CSS in
     `styles/spec-browser.css`.
   - Tests: gutter has exactly two buttons; click on `⋮⋮` opens the menu; drag still
     moves; a one-line block's controls do not overlap the next block's controls.
2. **Selection toolbar centred above the selection.**
   - Position from the selection's bounding rectangle (flip below when there is no
     room above; clamp to the viewport).
   - Ghost buttons (transparent, VS Code toolbar hover token).
   - Files: `ui/actionBar.ts`, `ui/blockEditor.ts` (`positionFloatingToolbar`), CSS.
   - Tests: position helper unit test (above / flipped / clamped).
3. **Copy link to section on heading hover.**
   - A link icon next to the heading on hover copies `@path#heading-slug` (reuse the
     existing heading-slug and clipboard adapter).
   - Files: `markdown/renderer.ts` (`renderHeading`), `ui/app.ts`, CSS.
4. **`/` opens the insert menu.**
   - Typing `/` at the start of an empty block (or after a space) opens the same menu as
     the gutter `+`; filtering by typed text; Esc closes and keeps the `/`.
   - Files: `ui/actionBar.ts` (`getBlockMenuItems`), `ui/blockEditor.ts`.
5. **Ghost buttons in popovers and panels** (Settings choices, Details Edit, review tray),
   keeping filled primary only for Save / Add note.

### Phase 2 — medium

6. **Table insert markers.** On hover, show a `+` marker on the row / column border
   nearest the pointer; click inserts a row / column at that position. Reuse the
   existing table insert actions in `ui/tableEditor.ts`.
7. **Select-to-show diagram toolbar.** Clicking a diagram card selects it (focus ring)
   and shows a floating toolbar (Fullscreen, Open source, Export, Quote, Edit source);
   the HTML card header row goes away. Files: `diagrams/diagramRouter.ts`,
   `diagrams/diagramInteraction.ts`.

### Phase 3 — larger, needs care

8. **Click-to-edit page details.** Each frontmatter value becomes editable in place.
   Risk: today's raw-YAML editing guarantees the frontmatter is written back
   byte-for-byte; per-value editing must splice only the changed line (same surgical
   rule as blocks) and fall back to raw YAML for nested / multi-line values.
9. **Settings → `•••` page menu.** Rename the gear to a page menu holding font size,
   theme, content width, and change-highlight mode.

## 5. Out of scope

- Real-time collaboration, page permissions, and Confluence-style Publish drafts (files
  save straight to disk; Git is the review step).
- Changing the bundled Ultimate Diagram internals (Present / fit buttons inside the
  diagram frame).

## 6. Verification

- Unit tests for each new helper (gutter layout, toolbar positioning, `/` trigger,
  table marker hit-testing, frontmatter line splice).
- Screenshot pass with the VS Code Dark Modern and Light Modern token harness on
  `01-master-specification.md`, at full width and at 700 px.
- No-op save check: opening and closing every edit mode on the reference file leaves
  `git diff` empty.

## 7. Known issue to fix separately

`test-artifacts/01-master-specification.md` section 4.6 has a doubled `---`, a
duplicated block of lines, and a missing closing code fence, so the flowchart never
renders and sections 4.7–6.1 are swallowed into it.
