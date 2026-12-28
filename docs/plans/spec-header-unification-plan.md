# Spec header unification plan

Status: In progress (visual preview stage, tests not written yet)

Branch: `feat/spec-header-unification` (from `origin/main`). Worktree path used so far: `ultimate-spec-workspace-spec-header`.

## Goal

Make the header the same in board view, full spec tab, and bottom sheet. Keep it short and calm.

## Decisions made with the user

### Board view
- Breadcrumb on its own top line: `All specs > spec ID (or file name if no ID)`. Every crumb opens a board view, never the spec file.
- Next line: spec title. Click opens the read-only bottom sheet. No extra icon next to the title for opening.
- Next line: progress (only if stories exist), status, priority, on one row.
- Keep the horizontal facts row (up to 5 facts), `Read full spec`, and `Visuals`.

### Full spec tab (parent specs and stories)
- Remove the frozen breadcrumb bar. Show the same breadcrumb at the top of the page. It scrolls with the page.
- Show it for every spec that spec mode detects, no matter how the file was opened. Not in the bottom sheet.
- Header order: breadcrumb, title, status and priority, description, then a vertical key-value list.
- `id`, `title`, `status`, `priority`, `description` are shown above, so never repeat them in the list. Skip `type`.
- The list shows the first 3 remaining fields in original frontmatter order. `Show more` reveals the rest (read-only).
- Hide the first body H1 when it repeats the title (with an optional leading ID). Do not change the file.
- Edit mode (Option A): header is read-only by default. An `Edit` button opens the existing editable Details panel (`Raw YAML`, `+ New field`). `Done` returns to read-only.
- Plain Markdown files outside spec mode keep the old `Details` accordion.

### Bottom sheet
- Same view as the full spec tab, but read-only: no breadcrumb, no `Edit`. `Open` still opens the full tab.

## Done so far (commit on this branch)
- New module `packages/ui-core/src/ui/specFileHeader.ts`, new CSS `packages/ui-core/src/styles/spec-file-header.css`.
- Board header, full tab header, bottom sheet, duplicate-heading hiding, Edit/Done, breadcrumb gap fix.
- `npm run check`, `npm run typecheck`, `npm run build` passed. Browser preview checked with the demo workspace (`packages/web`, `npx vite preview --port 4173`, open `/demo/`).

## Remaining work

1. **Styling (latest user feedback):**
   - Metadata text must be small, the same size as the description above it.
   - Reduce the gap between key and value.
   - Align `Show more` vertically with the key column.
   - Hide parent fields (`epic`, `epic-id`, `parent`, `parent-id`) from the top 3 when the breadcrumb already shows the parent. Keep them under `Show more` and `Edit`. Reason: the `Epic` row repeated the breadcrumb.
   - Open question for the user: show `Show more` always (muted) and `Edit` on hover only (recommended), or both always, or both on hover. Do not use hover only for `Show more`: keyboard and touch users cannot find it.
2. Open visual issues: the type icon left of the title (board and full tab) is kept for now. Long `After:` paths truncate in the horizontal facts row on board view.
3. After the user approves the preview:
   - Update tests that break: `packages/ui-core/test/boardPage.test.ts` (around line 519, checks `.sb-bp-id` in the `<h1>`), `e2e/spec-board.web.ts` (uses removed `#sb-spec-path`).
   - Add tests: metadata extraction order and dedupe, `isDuplicateTitleHeading`, parent-field skip, Edit/Done, bottom sheet read-only.
   - Run `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`.
4. Ask the user to confirm, then load the `merge-and-release` skill for the merge.

## Notes for the next agent
- Follow `AGENTS.md` in the repo: never read `app.ts` whole, keep new code out of oversized files, use design tokens.
- Workflow rules: present the plan first, subagents implement, no tests before the user approves the preview.
- Demo console shows 403 errors for `/assets/*` under the preview server. These come from the sandbox, not from this change.
