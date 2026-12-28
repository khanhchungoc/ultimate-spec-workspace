# Spec header unification plan

Status: **Implemented** (2026-12-28, branch `feat/spec-header-unification`).

## Goal

Make the header the same in board view, full spec tab, and bottom sheet. Keep it short and calm.

## Decisions made with the user

### Board view
- Breadcrumb on its own top line: `All specs > spec ID (or file name if no ID)`. Every crumb opens a board view, never the spec file.
- Next line: spec title. Click opens the read-only bottom sheet. No extra icon next to the title for opening.
- Next line: progress (only if stories exist), status, priority, on one row.
- Keep the horizontal facts row (up to 5 facts), `View full spec`, and `Visuals`.

### Full spec tab (parent specs and stories)
- Remove the frozen breadcrumb bar. Show the same breadcrumb at the top of the page. It scrolls with the page.
- Show it for every spec that spec mode detects, no matter how the file was opened. Not in the bottom sheet.
- Header order: breadcrumb, title, status and priority, description, then a vertical key-value list.
- `id`, `title`, `status`, `priority`, `description` are shown above, so never repeat them in the list. Skip `type`.
- The list shows all remaining fields in original frontmatter order. There is no `Show more`.
- Hide the first body H1 when it repeats the title (with an optional leading ID). Do not change the file.
- Edit mode (Option A): header is read-only by default. An `Edit` button opens the existing editable Details panel (`Raw YAML`, `+ New field`). `Done` returns to read-only.
- Plain Markdown files outside spec mode keep the old `Details` accordion.

### Bottom sheet
- Same view as the full spec tab, but read-only: no breadcrumb, no `Edit`. `Open` still opens the full tab.

### Added after the preview review
- The description stays above the metadata list.
- A header value that points to a spec file shows "ID Title" (hint: the path) in the full tab, the bottom sheet and the board facts. Edit keeps the raw value.
- The full spec tab has the board's `Visuals` and `N files` buttons before `Edit`. Not in the bottom sheet.
- No `Show more` or `Show less`: the full tab and the bottom sheet show all metadata rows and the whole description.
- On the full spec tab, parent fields (`epic`, `epic-id`, `parent`, `parent-id`) are not shown when the breadcrumb shows the parent. They stay in `Edit`. The bottom sheet shows them.
- The board button `Read full spec` is now `View full spec`.

## What was built
- `packages/ui-core/src/ui/specFileHeader.ts`: the shared header, breadcrumb and metadata list.
- `packages/ui-core/src/ui/specHeaderExtras.ts`: spec names, visuals and files with data from the spec board.
- `packages/ui-core/src/styles/spec-file-header.css`.
- `Edit` shows on hover or keyboard focus, and always on touch screens and while editing.
- Tests: `packages/ui-core/test/specHeader.test.ts` and `e2e/spec-board.web.ts`.

## Open visual issues
- The type icon left of the title (board and full tab) is kept for now.
- Long values truncate in the horizontal facts row of the board view.
